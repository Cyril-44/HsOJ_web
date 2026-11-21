// Run with VITE_API_BASE_URL=/api. API responses are intercepted; no real
// account, site setting or database record is changed.
import { chromium } from 'playwright'
import assert from 'node:assert/strict'

const base = process.env.SMOKE_URL || 'http://localhost:5177'
const user = {
  id: '00000000-0000-4000-8000-000000000001', email: 'smoke@example.com',
  displayName: 'Session smoke', role: 'admin', isActive: true,
  preferredLocale: 'zh-CN', defaultCodeOpen: false,
}
const jwt = (expires) => [
  Buffer.from('{"alg":"HS256"}').toString('base64url'),
  Buffer.from(JSON.stringify({ sub: user.id, exp: expires })).toString('base64url'),
  'signature',
].join('.')
const expired = jwt(Math.floor(Date.now() / 1000) - 60)
const fresh = jwt(Math.floor(Date.now() / 1000) + 3600)
let refreshes = 0
const requests = []
let unavailable = false
let revisions = [{ id: 'initial', revisionNo: 1, persistenceDays: 30, registrationEnabled: true, changedBy: user.id, reason: 'initial configuration', createdAt: new Date().toISOString() }]

const browser = await chromium.launch({ headless: true })
try {
  const context = await browser.newContext()
  await context.addCookies([{ name: 'refresh_token', value: 'persistent-cookie', url: base, httpOnly: true, expires: Math.floor(Date.now() / 1000) + 30 * 86400 }])
  await context.route(/\/api\//, async (route) => {
    const request = route.request()
    if (!new URL(request.url()).pathname.startsWith('/api/')) return route.continue()
    const path = new URL(request.url()).pathname.replace(/^\/api/, '')
    requests.push(path)
    let data = { items: [] }
    let headers = {}
    if (path === '/auth/recaptcha-policy') {
      data = { deploymentEnabled: false, revision: { revisionNo: 1, enabled: {} }, catalog: [] }
    } else if (path === '/auth/refresh') {
      assert(request.headers().cookie?.includes('refresh_token=persistent-cookie'), 'browser omitted persistent cookie on /api/auth/refresh')
      if (unavailable) return route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: { code: 'unavailable' } }) })
      refreshes++
      data = { user, accessToken: fresh }
      headers = { 'Set-Cookie': 'refresh_token=persistent-cookie; Path=/; HttpOnly; Max-Age=2592000; SameSite=Lax' }
    } else if (path === '/auth/me') {
      assert.equal(request.headers().authorization, `Bearer ${fresh}`)
      data = user
    } else if (path === '/admin/auth/settings' && request.method() === 'PATCH') {
      const payload = request.postDataJSON()
      assert(payload.reason.trim()); assert.equal(payload.expectedRevision,revisions.at(-1).revisionNo)
      revisions.push({ ...revisions[0], id: `revision-${revisions.length + 1}`, revisionNo: revisions.length + 1, persistenceDays: payload.persistenceDays, registrationEnabled: payload.registrationEnabled, reason: payload.reason })
      data = revisions.at(-1)
    } else if (path === '/admin/auth/settings') {
      data = revisions.at(-1)
    } else if (path.endsWith('/raw')) {
      assert.equal(request.headers().authorization, `Bearer ${fresh}`)
      return route.fulfill({ status: 200, body: 'asset bytes', contentType: 'text/plain' })
    } else if (path === '/admin/llm') {
      data = { provider: 'codex', model: 'test', baseUrl: '', apiKey: '' }
    } else if (path === '/auth/logout') {
      headers = { 'Set-Cookie': 'refresh_token=; Path=/; Max-Age=0; HttpOnly' }
      data = { loggedOut: true }
    }
    await route.fulfill({ status: 200, contentType: 'application/json', headers, body: JSON.stringify({ data }) })
  })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.addInitScript(({ expired }) => {
    localStorage.setItem('oj.accessToken', expired)
    localStorage.setItem('oj.locale', 'zh-CN')
  }, { expired })
  await page.goto(`${base}/admin`)
  const panel = page.locator('.platform-settings').filter({ has: page.getByRole('heading', { name: '登录持久化', exact: true }) })
  const loginSettings = panel.locator('.login-settings')
  try { await panel.getByRole('spinbutton').waitFor({ timeout: 10_000 }) }
  catch (error) {
    console.error({ url: page.url(), requests, errors, body: (await page.locator('body').innerText()).slice(0, 1400) })
    throw error
  }
  await page.waitForFunction(() => document.querySelector('input[type="number"]')?.value === '30')
  assert.equal(refreshes, 1, 'expired access token did not renew once')
  assert.equal(await panel.locator('.platform-settings-section').count(), 2, 'platform settings are not connected in one panel')
  assert.equal(await panel.getByText('配置历史', { exact: true }).count(), 0)
  assert.equal(await page.getByRole('button', { name: /重试|Retry/ }).count(), 0)
  assert((await panel.getByRole('spinbutton').boundingBox()).width <= 100, 'persistence days input is still needlessly wide')
  await panel.getByRole('spinbutton').fill('7')
  await panel.getByRole('checkbox', { name: '允许新用户注册' }).uncheck()
  const saveResponse = page.waitForRequest(request => new URL(request.url()).pathname.endsWith('/admin/auth/settings') && request.method() === 'PATCH')
  await loginSettings.getByRole('button', { name: '保存', exact: true }).click()
  const reasonPanel = page.getByRole('dialog', { name: '操作原因' })
  await reasonPanel.getByRole('button', { name: '确认操作', exact: true }).click()
  await saveResponse
  await page.waitForFunction(() => document.querySelector('input[type="number"]')?.value === '7' && !document.querySelector('input[type="number"]')?.disabled)
  assert.deepEqual(revisions.map((item) => item.persistenceDays), [30, 7])
  assert.equal(revisions.at(-1).registrationEnabled, false)
  assert(!requests.includes('/admin/auth/settings/revisions'), 'removed settings history was still requested')

  const result = await page.evaluate(async (expired) => {
    localStorage.setItem('oj.accessToken', expired)
    const { fileApi } = await import('/src/features/file/api.ts')
    const blob = await fileApi.blob('00000000-0000-4000-8000-000000000002', 'assets')
    return { text: await blob.text(), token: localStorage.getItem('oj.accessToken') }
  }, expired)
  assert.equal(result.text, 'asset bytes')
  assert.equal(result.token, fresh)

  unavailable = true
  await page.evaluate(async (expired) => {
    localStorage.setItem('oj.accessToken', expired)
    const { http } = await import('/src/shared/api/http.ts')
    try { await http.get('/auth/me') } catch { /* transient failure */ }
  }, expired)
  assert.equal(await page.evaluate(() => localStorage.getItem('oj.accessToken')), expired, 'temporary failure erased login')
  unavailable = false

  // This page has no bootstrap init script: it must restore from the cookie.
  await page.evaluate(() => localStorage.removeItem('oj.accessToken'))
  const restored = await context.newPage()
  await restored.goto(`${base}/admin`)
  await restored.getByRole('heading', { name: '登录持久化', exact: true }).waitFor()
  assert.equal(await restored.evaluate(() => localStorage.getItem('oj.accessToken')), fresh)
  assert((await context.cookies()).some((cookie) => cookie.name === 'refresh_token' && cookie.expires > Date.now() / 1000 + 29 * 86400))
  assert.deepEqual(errors, [])
  console.log('PASS: compact connected platform settings, persistent cookie, admin save, file download, transient failure and cookie bootstrap')
} finally {
  await browser.close()
}
