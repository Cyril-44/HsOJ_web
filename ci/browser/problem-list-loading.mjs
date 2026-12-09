// Local fixtures only: no Google requests, real accounts or business writes.
import assert from 'node:assert/strict'
import { chromium } from 'playwright'

const base = process.env.SMOKE_URL
assert(base)
const user = { id: '00000000-0000-4000-8000-000000000001', displayName: 'Reader', role: 'admin', isActive: true }
const bank = { id: '00000000-0000-4000-8000-000000000002', slug: 'main', displayName: 'Main', isEnabled: true, isPrimary: true }
const token = `header.${Buffer.from(JSON.stringify({ sub: user.id, exp: 1999999999 })).toString('base64url')}.signature`
const catalog = [
  { operationId: 'problem_list', family: 'search', method: 'GET', path: '/problems', captcha: { version: 3, action: 'search', defaultEnabled: true, availability: 'enabled' } },
  { operationId: 'bank_catalog', family: 'read', method: 'GET', path: '/problems/catalog/banks', captcha: { version: 3, action: 'read', defaultEnabled: false, availability: 'enabled' } },
  { operationId: 'tag_catalog', family: 'read', method: 'GET', path: '/problems/catalog/tags', captcha: { version: 3, action: 'read', defaultEnabled: false, availability: 'enabled' } },
]
let enabled = false
const settings = () => ({ revision: { revisionNo: enabled ? 2 : 3, enabled: { problem_list: enabled, bank_catalog: false, tag_catalog: false } }, catalog, groups: ['search', 'read'], deploymentEnabled: true })
const requests = [], errors = []
let scripts = 0
const browser = await chromium.launch({ headless: true })
try {
  const context = await browser.newContext()
  await context.addInitScript(({ token }) => {
    localStorage.setItem('oj.accessToken', token)
    localStorage.setItem('oj.locale', 'zh-CN')
    window.__captchaCalls = []
    window.grecaptcha = {
      ready: callback => callback(),
      render: () => 0,
      execute: async (_key, { action }) => { window.__captchaCalls.push(action); return 'fixture-token' },
    }
  }, { token })
  await context.route('https://www.recaptcha.net/recaptcha/api.js*', route => {
    scripts++
    return route.fulfill({ contentType: 'application/javascript', body: 'window.__hsojRecaptchaOnload()' })
  })
  await context.route(/\/api\//, async route => {
    const request = route.request(), url = new URL(request.url()), path = url.pathname.slice(4)
    if (!url.pathname.startsWith('/api/')) return route.continue()
    requests.push({ path, query: url.searchParams, headers: request.headers() })
    let data = { items: [] }
    if (path === '/auth/me') data = user
    else if (path === '/domains/0') data = { id: '0', name: 'HsOJ', kind: 'root' }
    else if (path === '/domains/0/me') data = { domainId: '0', userId: user.id, role: 'member', allowPermissions: [], denyPermissions: [] }
    else if (path === '/auth/recaptcha-policy') data = settings()
    else if (path === '/auth/recaptcha/search') {
      assert.equal(request.method(), 'POST')
      assert.equal(request.postData(), null)
      assert.equal(request.headers()['x-recaptcha-token'], 'fixture-token')
      data = { proof: 'fixture-proof', expiresIn: 60 }
    } else if (['/problems', '/problems/catalog/banks', '/problems/catalog/tags'].includes(path)) {
      if (path === '/problems' && enabled && request.headers()['x-recaptcha-proof'] !== 'fixture-proof') {
        return route.fulfill({ status: 403, contentType: 'application/json', body: JSON.stringify({ error: { code: 'recaptcha_required' } }) })
      }
      if (path === '/problems/catalog/banks') data = { items: [bank] }
      if (path === '/problems') data = { total: 2, items: [{ id: 'p', slug: 'directory-fixture', bank, ownerId: user.id, tags: [], accessSummary: { sitewide: false, teams: ['00000000-0000-4000-8000-000000000009'], userCount: 2, hasDenials: true }, currentRevision: { branches: [{ branch: 'Default', title: 'Directory fixture' }], typeCode: 'traditional' } }, { id: 'p2', slug: 'private-fixture', bank, ownerId: user.id, tags: [], accessSummary: { sitewide: false, teams: [], userCount: 0, hasDenials: false }, currentRevision: { branches: [{ branch: 'Default', title: 'Private fixture' }], typeCode: 'traditional' } }] }
      if (path === '/problems/catalog/tags') {
        const query = url.searchParams.get('q') || ''
        const tag = name => ({ name, usageCount: name === 'rare-tag' ? 1 : 10 })
        if (query.toLowerCase() === 'rare-tag') data = { items: [tag('rare-tag')], hasMore: false }
        else {
          const page = Number(url.searchParams.get('page') || 1)
          data = {
            items: page === 1
              ? Array.from({ length: 50 }, (_, index) => tag(`common-${index + 1}`))
              : [tag('rare-tag')],
            hasMore: page === 1,
          }
        }
      }
    }
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ data }) })
  })
  const page = await context.newPage()
  page.setDefaultTimeout(12000)
  page.on('pageerror', error => errors.push(error.message))
  await page.goto(`${base}/problems`)
  await page.getByText('Directory fixture', { exact: true }).waitFor()
  await page.getByText('团队 ×1', { exact: true }).waitFor()
  await page.getByText('指定用户 ×2', { exact: true }).waitFor()
  await page.getByText('仅作者', { exact: true }).waitFor()
  assert.equal(scripts, 0, 'disabled reads must not load Google scripts')
  assert.deepEqual(await page.evaluate(() => window.__captchaCalls), [])
  const directory = requests.filter(r => ['/problems', '/problems/catalog/banks', '/problems/catalog/tags'].includes(r.path))
  assert(directory.length >= 2)
  assert(directory.every(r => !r.headers['x-recaptcha-token'] && !r.headers['x-recaptcha-proof']))

  // Picker searches the full server dictionary and can reach tags beyond page one.
  const firstTagPage = page.waitForResponse(response => {
    const u = new URL(response.url())
    return u.pathname === '/api/problems/catalog/tags' && u.searchParams.get('page') === '1' && response.status() === 200
  })
  await page.getByRole('button', { name: /select tags|选择标签/i }).click()
  const tagModal = page.locator('dialog.tag-modal')
  const tagSearch = tagModal.locator('input[type=search]')
  await firstTagPage
  assert.equal(await tagModal.getByRole('button', { name: /rare-tag/ }).count(), 0)
  const rareSearchResponse = page.waitForResponse(response => {
    const u = new URL(response.url())
    return u.pathname === '/api/problems/catalog/tags' && u.searchParams.get('q') === 'rare-tag' && response.status() === 200
  })
  await tagSearch.fill('rare-tag')
  await rareSearchResponse
  await tagModal.getByRole('button', { name: /rare-tag/ }).waitFor()
  await tagModal.getByRole('button', { name: /rare-tag/ }).click()
  await tagModal.getByRole('button', { name: '应用' }).click()
  await page.getByRole('button', { name: /rare-tag/ }).waitFor()

  await page.getByRole('button', { name: /select tags|选择标签/i }).click()
  const pageTwoResponse = page.waitForResponse(response => {
    const u = new URL(response.url())
    return u.pathname === '/api/problems/catalog/tags' && u.searchParams.get('page') === '2' && response.status() === 200
  })
  await page.locator('dialog.tag-modal').getByRole('button', { name: '加载更多' }).click()
  await pageTwoResponse
  await page.locator('dialog.tag-modal').getByRole('button', { name: /rare-tag/ }).waitFor()
  await page.locator('dialog.tag-modal').getByRole('button', { name: '关闭' }).click()

  // Simulate an old enabled selection in this tab after another tab disabled it.
  await page.evaluate(async settings => {
    const { setRecaptchaSettings } =
      window.__hsojCiHooks ??
      (await import('/src/shared/domain/recaptcha-settings.ts'))
    settings.revision.enabled.problem_list = true
    setRecaptchaSettings(settings)
  }, settings())
  const search = page.locator('form.filter-bar input[type=search]')
  const waitForList = query => page.waitForResponse(response => {
    const u = new URL(response.url())
    return u.pathname === '/api/problems' && u.searchParams.get('q') === query && response.status() === 200
  })
  const searchFor = query => Promise.all([waitForList(query), search.fill(query)])
  await searchFor('disabled-in-another-tab')
  assert.equal(scripts, 0, 'a stale enabled policy must be refreshed before acquiring a token')

  enabled = true
  await searchFor('enabled-on-server')
  assert.deepEqual(await page.evaluate(() => window.__captchaCalls), ['search'])
  assert.equal(requests.filter(r => r.path === '/auth/recaptcha/search').length, 1)

  enabled = false
  await searchFor('disabled-again')
  const last = requests.filter(r => r.path === '/problems').at(-1)
  assert(!last.headers['x-recaptcha-token'] && !last.headers['x-recaptcha-proof'], 'disabling must also skip cached proofs')
  assert.deepEqual(await page.evaluate(() => window.__captchaCalls), ['search'])
  const requestCountBeforeGrant = requests.filter(r => r.path === '/problems').length
  user.role = 'moderator'
  user.siteAllowPermissions = ['problem.manage_all']
  user.siteDenyPermissions = []
  const defaultPage = await context.newPage()
  defaultPage.setDefaultTimeout(12000)
  const defaultListResponse = defaultPage.waitForResponse(response =>
    new URL(response.url()).pathname === '/api/problems' && response.status() === 200,
  )
  await defaultPage.goto(`${base}/problems`)
  await defaultListResponse
  await defaultPage.waitForFunction(() => document.querySelector('.scope-filter select')?.value === 'all')
  const grantedListRequests = requests.filter(r => r.path === '/problems').slice(requestCountBeforeGrant)
  assert.equal(grantedListRequests.length, 1, 'permission hydration does not trigger a duplicate list request')
  assert(grantedListRequests.every(r => !r.query.has('scope')), 'default list requests let the server resolve the site grant without hydration-triggered scoped reloads')
  user.role = 'user'
  const ordinaryPage = await context.newPage()
  ordinaryPage.setDefaultTimeout(12000)
  const ordinaryListResponse = ordinaryPage.waitForResponse(response =>
    new URL(response.url()).pathname === '/api/problems' && response.status() === 200,
  )
  await ordinaryPage.goto(`${base}/problems`)
  await ordinaryListResponse
  await ordinaryPage.waitForFunction(() => document.querySelector('.scope-filter select')?.value === 'public')
  assert.deepEqual(errors, [])
  console.log('Problem directory: tag picker searches the full dictionary and paginates; disabled reads acquire no tokens/scripts/proofs; stale enabled selections refresh first; server enable verifies once; later disable skips cached proofs')
} finally {
  await browser.close()
}
