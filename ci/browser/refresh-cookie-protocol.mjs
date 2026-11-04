// Started by api/internal/api/auth_cookie_browser_test.go. Native browser
// requests reach real isolated API fixtures; no auth response or cookie is mocked.
import assert from 'node:assert/strict'
import { chromium } from 'playwright'

const fixtures = JSON.parse(process.env.HSOJ_COOKIE_FIXTURES || '[]')
assert.equal(fixtures.length, 3, 'run from the API browser-session test harness')
const browser = await chromium.launch({
  headless: true,
  args: [
    '--host-resolver-rules=MAP http.hsoj-cookie.test 127.0.0.1,MAP https.hsoj-cookie.test 127.0.0.1,MAP proxy.hsoj-cookie.test 127.0.0.1',
    // The test inherits CI proxy variables; .test hosts must reach local servers.
    '--proxy-server=direct://',
    '--proxy-bypass-list=*',
  ],
})

async function request(page, path, body, token) {
  return page.evaluate(async ({ path, body, token }) => {
    const headers = { 'Content-Type': 'application/json' }
    if (token) headers.Authorization = `Bearer ${token}`
    const response = await fetch(`/api/auth/${path}`, {
      method: path === 'me' ? 'GET' : 'POST',
      credentials: 'include',
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    const raw = await response.text()
    let payload
    try {
      payload = JSON.parse(raw)
    } catch {
      throw new Error(`${path} from ${window.location.origin} returned non-JSON response: status=${response.status} content-type=${response.headers.get('content-type') || 'missing'} body-bytes=${raw.length}`)
    }
    return { status: response.status, data: payload.data }
  }, { path, body, token })
}

async function cookie(context, secure) {
  const cookies = await context.cookies()
  const refresh = cookies.find((item) => item.name === 'refresh_token')
  assert(refresh, 'browser discarded the refresh cookie')
  assert.equal(refresh.secure, secure)
  assert.equal(refresh.httpOnly, true)
  assert.equal(refresh.path, '/')
  assert.equal(refresh.sameSite, 'Lax')
  assert(refresh.expires > Date.now() / 1000 + 29 * 86400, 'cookie lost its 30-day persistence')
  assert.equal(cookies.filter((item) => item.name === 'refresh_token').length, 1)
  return refresh.value
}

try {
  for (const fixture of fixtures) {
    let context = await browser.newContext({ ignoreHTTPSErrors: true })
    try {
      let page = await context.newPage()
      const pageResponse = await page.goto(fixture.url)
      assert.equal(pageResponse?.status(), 200, `${fixture.name} fixture did not reach its local HTTP server`)
      assert.equal(await page.title(), 'Isolated login persistence fixture')
      assert.equal(await page.evaluate(() => window.isSecureContext), fixture.name !== 'http', 'HTTP fixture must not use the localhost Secure-cookie exception')
      const credentials = { email: `${fixture.name}@example.test`, password: 'browser-password-12345' }
      assert.equal((await request(page, 'register', { ...credentials, displayName: 'Browser fixture' })).status, 201)
      await cookie(context, fixture.name !== 'http')
      const login = await request(page, 'login', credentials)
      assert.equal(login.status, 200)
      const original = await cookie(context, fixture.name !== 'http')
      assert.equal(await page.evaluate(() => document.cookie.includes('refresh_token')), false)

      // A short real access-token TTL keeps this independent of frontend mocks.
      await page.waitForTimeout(2200)
      assert.equal((await request(page, 'me', undefined, login.data.accessToken)).status, 401)
      const refreshed = await request(page, 'refresh')
      assert.equal(refreshed.status, 200, 'expired access token could not refresh')
      assert.equal((await request(page, 'me', undefined, refreshed.data.accessToken)).status, 200)
      const replacement = await cookie(context, fixture.name !== 'http')
      assert(replacement !== original, 'refresh did not rotate the browser cookie')

      // Close the complete browser context and restore its persisted state.
      // No cookie is fabricated or preseeded: this is the browser's own state.
      const state = await context.storageState()
      await context.close()
      context = await browser.newContext({ ignoreHTTPSErrors: true, storageState: state })
      page = await context.newPage()
      await page.goto(fixture.url)
      assert.equal((await request(page, 'refresh')).status, 200, 'persisted cookie did not survive browser restore')
      await cookie(context, fixture.name !== 'http')
      assert.equal((await request(page, 'logout')).status, 200)
      assert(!(await context.cookies()).some((item) => item.name === 'refresh_token'), 'logout left the browser cookie behind')
      assert.equal((await request(page, 'refresh')).status, 401)
      console.log(`PASS: production ${fixture.name}: real login, persistent cookie, expired access, rotation, browser restore and logout`)
    } finally {
      await context.close()
    }
  }
} finally {
  await browser.close()
}
