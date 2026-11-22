// Audit detail, location privacy, exact endpoint filtering and paging fixtures.
import { chromium } from 'playwright'
import assert from 'node:assert/strict'

const base = process.env.SMOKE_URL
assert(base)
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const actor = {
  id: id(1), email: 'admin@example.com', displayName: 'Administrator',
  role: 'admin', isActive: true, preferredLocale: 'zh-CN',
  siteAllowPermissions: [], siteDenyPermissions: [],
}
const token = `header.${Buffer.from(JSON.stringify({ sub: actor.id, exp: 1999999999 })).toString('base64url')}.signature`
const catalog = [
  { operationId: 'problem_file', method: 'POST', path: '/problems/{slug}/files', family: 'problems' },
  { operationId: 'auth_login', method: 'POST', path: '/auth/login', family: 'auth' },
  { operationId: 'user_profile', method: 'PATCH', path: '/personal/profile', family: 'account' },
  { operationId: 'drive_upload', method: 'POST', path: '/personal/drive/entries', family: 'files' },
]
const events = Array.from({ length: 60 }, (_, i) => ({
  id: id(600 + i), operationId: 'problem_file', type: 'problem',
  actorId: actor.id, detail: { method: 'POST', path: `Problem file event ${i + 1}`, outcome: 'success' },
  occurredAt: '2026-10-25T00:00:00Z', requestId: `req-${i + 1}`,
}))
events.push(
  { id: id(40), operationId: 'auth_login', type: 'auth', actorId: actor.id, detail: { method: 'POST', path: 'Foreign login', outcome: 'success', ip: '8.8.4.4' }, ipLocation: { kind: 'location', countryCode: 'US', region: 'California', city: 'Mountain View', isp: 'Fixture ISP' }, occurredAt: '2026-10-25T00:00:00Z' },
  { id: id(41), operationId: 'auth_login', type: 'auth', actorId: actor.id, detail: { method: 'POST', path: 'Private login attempt', outcome: 'denied', ip: '192.0.2.10' }, ipLocation: { kind: 'private' }, occurredAt: '2026-10-25T00:00:00Z' },
  { id: id(42), operationId: 'auth_login', type: 'auth', actorId: actor.id, detail: { method: 'POST', path: 'Unknown location token', outcome: 'success', ip: '198.51.100.7' }, ipLocation: { kind: 'unknown' }, occurredAt: '2026-10-25T00:00:00Z' },
  { id: id(43), operationId: 'user_profile', type: 'user', actorId: actor.id, detail: { method: 'PATCH', path: 'Profile update', outcome: 'success' }, occurredAt: '2026-10-25T00:00:00Z' },
  { id: id(44), operationId: 'user_profile', type: 'user', actorId: actor.id, detail: { method: 'PATCH', path: 'China login', outcome: 'success', ip: '203.0.113.20' }, ipLocation: { kind: 'location', countryCode: 'CN', region: '北京市', city: '北京市', isp: 'Fixture Net' }, occurredAt: '2026-10-25T00:00:00Z' },
  { id: id(45), operationId: 'user_profile', type: 'user', actorId: actor.id, detail: { method: 'PATCH', path: 'Literal-prefix account event', outcome: 'success', ip: '203.0.113.21' }, ipLocation: { kind: 'location', country: 'Fixture Country', countryCode: '0' }, occurredAt: '2026-10-25T00:00:00Z' },
  { id: id(46), operationId: 'auth_login', type: 'auth', actorId: actor.id, detail: { method: 'POST', path: 'Date exclusion event', outcome: 'success' }, occurredAt: '2026-10-26T00:00:00Z' },
  { id: id(50), operationId: 'drive_upload', type: 'user', actorId: actor.id, detail: { method: 'POST', path: 'Drive upload', outcome: 'success', ip: '203.0.113.30' }, ipLocation: { kind: 'location', countryCode: 'DE', region: 'Berlin', city: 'Berlin', isp: 'Fixture Berlin Net' }, occurredAt: '2026-10-25T00:00:00Z' },
)
for (const event of events) {
  const operation = catalog.find((item) => item.operationId === event.operationId)
  event.type = `${operation.method} ${operation.path}`
  event.detail = { ...event.detail, reason: event.detail.path, path: operation.path }
}
const reads = []
const browser = await chromium.launch({ headless: true })
try {
  const context = await browser.newContext({ viewport: { width: 1280, height: 960 } })
  await context.addInitScript((accessToken) => {
    localStorage.setItem('oj.accessToken', accessToken)
    localStorage.setItem('oj.locale', 'zh-CN')
    localStorage.setItem('oj.theme', 'dark')
  }, token)
  await context.route(/\/api\//, async (route) => {
    const request = route.request(), url = new URL(request.url()), path = url.pathname.slice(4)
    if (!url.pathname.startsWith('/api/')) return route.continue()
    let data = { items: [] }
    if (path === '/auth/me') data = actor
    else if (path === '/auth/refresh') data = { user: actor, accessToken: token }
    else if (path === '/auth/recaptcha-policy') data = { deploymentEnabled: false, revision: { revisionNo: 1, enabled: {} }, catalog: [] }
    else if (path === '/admin/logs/settings') data = { revisionNo: 1, enabled: {}, catalog }
    else if (path === '/admin/logs') {
      const params = Object.fromEntries(url.searchParams)
      reads.push({ ...params, path })
      const selected = params.operationIds?.split(',') ?? []
      const actors = params.actorIds?.split(',') ?? []
      const from = params.from && new Date(params.from), to = params.to && new Date(params.to)
      const filtered = events.filter((event) =>
        (!selected.length || selected.includes(event.operationId)) &&
        (!actors.length || actors.includes(event.actorId)) &&
        (!from || new Date(event.occurredAt) >= from) &&
        (!to || new Date(event.occurredAt) < to))
      const page = Number(params.page || 1), pageSize = Number(params.pageSize || 50)
      data = { items: filtered.slice((page - 1) * pageSize, page * pageSize), total: filtered.length, page, pageSize, catalog }
    } else if (path === '/admin/users') data = { items: [actor], total: 1 }
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ data }) })
  })
  const page = await context.newPage()
  page.setDefaultTimeout(12000)
  await page.goto(`${base}/admin/logs`)
  const audit = page.locator('.audit-log-content')
  const summary = (text) => audit.locator('.log-summary-reason').filter({ hasText: text }).first()
  await summary('Problem file event 1').waitFor()
  assert.equal(await audit.getByRole('columnheader', { name: 'IP 地址', exact: true }).count(), 0)
  assert.equal(await audit.locator('.log-ip').count(), 0, 'raw IP is never exposed in its own column')
  assert.equal(await page.locator('.audit-settings').count(), 1)
  const operationFilter = audit.locator('.operation-filter')
  await operationFilter.locator('summary').click()
  const operationChip = (id) => operationFilter.locator(`[data-operation-id="${id}"]`)
  const clearOperations = () => operationFilter.locator('.op-tree-toolbar').getByRole('button', { name: '清空', exact: true }).click()
  assert.equal(await operationChip('problem_file').getAttribute('aria-label'), 'POST /problems/{slug}/files · problem_file')
  await Promise.all([
    page.waitForResponse((response) => new URL(response.url()).searchParams.get('operationIds') === 'auth_login'),
    operationChip('auth_login').click(),
  ])
  await summary('Foreign login').waitFor()
  assert.equal(reads.at(-1).operationIds, 'auth_login')
  assert.equal(await audit.getByText('Problem file event 1', { exact: true }).count(), 0)
  for (const text of [
    '8.8.4.4 · 美国 · California · Mountain View (Fixture ISP)',
    '192.0.2.10 · 内网地址',
    '198.51.100.7 · 位置未知',
  ]) await audit.getByText(text, { exact: true }).first().waitFor()
  await clearOperations()
  await summary('Problem file event 1').waitFor()
  await operationChip('user_profile').click()
  await summary('Profile update').waitFor()
  await audit.getByText('203.0.113.20 · 北京市 (Fixture Net)', { exact: true }).waitFor()
  await audit.getByText('203.0.113.21 · Fixture Country', { exact: true }).waitFor()
  await clearOperations()
  await summary('Problem file event 1').waitFor()
  await audit.getByRole('button', { name: '下一页', exact: true }).click()
  await summary('Problem file event 60').waitFor()
  await audit.getByPlaceholder('开始日期').fill('2026-10-25')
  await audit.getByPlaceholder('结束日期').fill('2026-10-25')
  await audit.locator('.actor-select').click()
  await Promise.all([
    page.waitForResponse((response) => response.url().includes('/admin/logs?') && response.url().includes('actorIds=')),
    page.locator('.n-base-select-menu:visible').getByText('Administrator', { exact: true }).click(),
  ])
  assert.equal(reads.at(-1).actorIds, actor.id)
  assert(new Date(reads.at(-1).to) > new Date(reads.at(-1).from))
  assert.equal(await audit.getByText('Date exclusion event', { exact: true }).count(), 0)
  assert(reads.every((read) => read.page && read.pageSize), 'all audit requests remain server paginated')
  assert.equal(await page.evaluate(() => document.body.textContent?.includes('secret-value') ?? false), false)
  console.log('Audit detail: method/path catalog filtering; localized/private/unknown IP display; actor/date filters; server pagination; no raw IP column')
} finally {
  await browser.close()
}
