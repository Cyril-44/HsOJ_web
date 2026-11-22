// Request audit fixtures. All responses are local.
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
const base = process.env.SMOKE_URL
assert(base)
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
let actor = {
  id: id(1),
  email: 'admin@example.com',
  displayName: 'Administrator',
  role: 'admin',
  isActive: true,
  preferredLocale: 'zh-CN',
}
const token = `header.${Buffer.from(JSON.stringify({ sub: actor.id, exp: 1999999999 })).toString('base64url')}.signature`
const audit = Array.from({ length: 53 }, (_, index) => ({
  id: id(index + 10),
  source: index % 2 ? 'permissions' : 'problem',
  action:
    index % 2
      ? 'BatchUpdatePermissions'
      : index % 4
        ? 'DeleteProblem'
        : 'UpdateProblem',
  actorId: actor.id,
  summary: `Audit entry ${index + 1}`,
  targetId: id(100),
  reason: 'Compact audit reason',
  occurredAt: '2026-10-25T00:00:00Z',
}))
audit.push({
  id: id(999),
  source: 'auth',
  action: 'login_success',
  actorId: actor.id,
  summary: 'Login audit entry',
  detail: { ip: '203.0.113.9', flow: 'login' },
  ipLocation: {
    kind: 'location',
    countryCode: 'CN',
    region: '北京市',
    city: '北京市',
    isp: 'Fixture Net',
  },
  occurredAt: '2026-10-25T00:00:00Z',
})
audit.push({
  id: id(998),
  source: 'auth',
  action: 'login_failure',
  actorId: '00000000-0000-0000-0000-000000000000',
  summary: 'Rejected login',
  detail: { ip: '2001:db8::20', flow: 'login' },
  ipLocation: { kind: 'private' },
  occurredAt: '2026-10-25T00:00:00Z',
})
audit.push({
  id: id(997),
  source: 'user',
  action: 'profile_update',
  actorId: actor.id,
  summary: 'User account event',
  detail: { ip: '198.51.100.7', flow: 'settings' },
  ipLocation: { kind: 'unknown' },
  occurredAt: '2026-10-25T00:00:00Z',
})
audit.push({
  id: id(996),
  source: 'user',
  action: 'drive_upload',
  actorId: actor.id,
  summary: 'User Drive event',
  detail: { ip: '8.8.4.4' },
  ipLocation: {
    kind: 'location',
    countryCode: 'US',
    region: 'California',
    city: 'Mountain View',
    isp: 'Fixture ISP',
  },
  occurredAt: '2026-10-25T00:00:00Z',
})
audit.push({
  id: id(995),
  source: 'user',
  action: 'drivexfoo',
  actorId: actor.id,
  summary: 'Literal prefix event',
  detail: { ip: '203.0.113.30' },
  ipLocation: {
    kind: 'location',
    country: 'Fixture Country',
    countryCode: '0',
  },
  occurredAt: '2026-10-25T00:00:00Z',
})
const operationCatalog = [
  { operationId: 'problem_update', method: 'PATCH', path: '/problems/{slug}', family: 'problems' },
  { operationId: 'permission_batch', method: 'POST', path: '/admin/users/permissions', family: 'admin' },
  { operationId: 'auth_login', method: 'POST', path: '/auth/login', family: 'account' },
  { operationId: 'auth_login_failed', method: 'POST', path: '/auth/login', family: 'account' },
  { operationId: 'profile_update', method: 'PATCH', path: '/personal/profile', family: 'account' },
  { operationId: 'drive_upload', method: 'POST', path: '/personal/drive/entries', family: 'files' },
  { operationId: 'drive_other', method: 'POST', path: '/personal/drive/other', family: 'files' },
  { operationId: 'unmatched_method', method: 'DELETE', path: '/fixture/empty', family: 'other' },
]
for (const event of audit) {
  event.operationId = event.source === 'problem' ? 'problem_update'
    : event.source === 'permissions' ? 'permission_batch'
      : event.action === 'login_failure' ? 'auth_login_failed'
        : event.action === 'login_success' ? 'auth_login'
          : event.action === 'profile_update' ? 'profile_update'
            : event.action === 'drive_upload' ? 'drive_upload' : 'drive_other'
  const operation = operationCatalog.find((item) => item.operationId === event.operationId)
  event.type = `${operation.method} ${operation.path}`
  event.statusCode =
    event.action === 'login_failure'
      ? 401
      : event.action === 'profile_update'
        ? 400
        : event.action === 'drivexfoo'
          ? 500
          : 200
  event.detail = {
    ...(event.detail ?? {}),
    method: operation.method,
    path: operation.path,
    outcome:
      event.statusCode >= 500
        ? 'server_error'
        : event.statusCode >= 400
          ? 'client_error'
          : 'success',
    reason: event.summary,
  }
}
let failAudit = false,
  settingsRevision = 1,
  settingsEnabled = Object.fromEntries(operationCatalog.map((item) => [item.operationId, true]))
const reads = [],
  writes = [],
  errors = []
const browser = await chromium.launch({ headless: true })
try {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
  })
  await context.addInitScript((token) => {
    localStorage.setItem('oj.accessToken', token)
    localStorage.setItem('oj.locale', 'zh-CN')
    localStorage.setItem('oj.theme', 'dark')
  }, token)
  await context.route(/\/api\//, async (route) => {
    const request = route.request(),
      url = new URL(request.url()),
      path = url.pathname.slice(4),
      method = request.method()
    if (!url.pathname.startsWith('/api/')) return route.continue()
    let data = { items: [] }
    if (path === '/auth/me') data = actor
    else if (path === '/auth/refresh')
      data = { user: actor, accessToken: token }
    else if (path === '/auth/recaptcha-policy') data = { deploymentEnabled: false, groups: [], revision: { revisionNo: 1, enabled: {} }, catalog: [] }
    else if (path === `/users/${actor.id}/profile`) data = actor
    else if (path === '/admin/logs/settings') {
      if (method === 'PUT') {
        const body = request.postDataJSON()
        writes.push({ path, body })
        assert.equal(body.revisionNo, settingsRevision)
        assert.deepEqual(body.catalog, operationCatalog)
        settingsRevision++
        settingsEnabled = { ...body.enabled }
      }
      data = { catalog: operationCatalog, enabled: settingsEnabled, revisionNo: settingsRevision }
    } else if (path === '/admin/logs') {
      reads.push({
        ...Object.fromEntries(url.searchParams),
        path,
        page: Number(url.searchParams.get('page')),
      })
      if (failAudit)
        return route.fulfill({
          status: 500,
          contentType: 'application/json',
          body: JSON.stringify({ error: { code: 'database_error' } }),
        })
      const operationIds = url.searchParams.get('operationIds')?.split(',') ?? []
      const actors = url.searchParams.get('actorIds')?.split(',') ?? []
      const statusTokens =
        url.searchParams.get('statusCodes')?.split(',').filter(Boolean) ?? []
      const from = url.searchParams.get('from'),
        to = url.searchParams.get('to')
      const matchesStatus = (code) => {
        if (!statusTokens.length) return true
        if (typeof code !== 'number') return false
        return statusTokens.some((token) =>
          token.endsWith('xx')
            ? Math.floor(code / 100) === Number(token[0])
            : Number(token) === code,
        )
      }
      const items = audit.filter((event) => {
        return (
          (!operationIds.length || operationIds.includes(event.operationId)) &&
          (!actors.length || actors.includes(event.actorId)) &&
          matchesStatus(event.statusCode) &&
          (!from || new Date(event.occurredAt) >= new Date(from)) &&
          (!to || new Date(event.occurredAt) < new Date(to))
        )
      })
      const page = Number(url.searchParams.get('page') || 1),
        size = Number(url.searchParams.get('pageSize') || 50)
      data = {
        items: items.slice((page - 1) * size, page * size),
        total: items.length,
        catalog: operationCatalog,
      }
    } else if (path === '/admin/users') data = { items: [actor], total: 1 }
    await route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({ data }),
    })
  })
  const page = await context.newPage()
  page.setDefaultTimeout(12000)
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto(`${base}/admin/logs`)
  const settings = page.locator('.audit-settings')
  assert.equal(await page.locator('.page-heading.admin-toolbar').count(), 0, 'logs page has no top retry toolbar')
  await settings.locator('summary').click()
  const settingChip = settings.locator('[data-operation-id="problem_update"]')
  await settingChip.waitFor()
  assert.equal(await settingChip.getAttribute('aria-label'), 'PATCH /problems/{slug} · problem_update')
  await settingChip.click()
  assert.equal(await settingChip.getAttribute('aria-pressed'), 'false')
  const settingsSave = page.waitForRequest((request) => new URL(request.url()).pathname === '/api/admin/logs/settings' && request.method() === 'PUT')
  await settings.getByRole('button', { name: '保存', exact: true }).click()
  await settingsSave
  await page.locator('.notification-success').filter({ hasText: '审计记录设置已保存' }).waitFor()
  assert.equal(writes.at(-1).path, '/admin/logs/settings')
  assert.deepEqual(writes.at(-1).body, { catalog: operationCatalog, enabled: { ...settingsEnabled }, revisionNo: 1 })
  assert.equal(settingsEnabled.problem_update, false, 'audit settings update is saved by operation ID')
  const adminNav = page.getByRole('navigation', { name: '管理后台导航' })
  await adminNav.getByRole('link', { name: '日志' }).waitFor()
  assert(
    await page.evaluate(() => {
      const nav = document.querySelector('.admin-tabs').getBoundingClientRect()
      const body = document.querySelector('.admin-content').getBoundingClientRect()
      return nav.left === body.left && nav.width === body.width
    }),
    'navigation and content share their placement on the logs tab',
  )
  const auditPanel = page.locator('.audit-log-content')
  const operationFilter = auditPanel.locator('.operation-filter')
  const operationSearch = operationFilter.getByPlaceholder('搜索路径、方法或操作 ID')
  const openOperationFilter = async () => {
    if (!(await operationFilter.evaluate((element) => element.open)))
      await operationFilter.locator('summary').click()
    await operationFilter.locator('.op-tree').waitFor()
  }
  const clearOperations = async () => {
    await openOperationFilter()
    const clear = operationFilter.locator('.op-tree-toolbar').getByRole('button', { name: '清空', exact: true })
    if (await clear.isEnabled()) await clear.click()
  }
  // Search narrows the tree; the method button after the path toggles the exact operation.
  const selectOperation = async (operationId) => {
    await clearOperations()
    await operationSearch.fill(operationId)
    await operationFilter.locator(`[data-operation-id="${operationId}"]`).click()
    await operationSearch.fill('')
  }
  await auditPanel
    .locator('.log-summary-reason')
    .filter({ hasText: /^Audit entry 1\b/ })
    .waitFor()
  const firstRow = auditPanel.locator('tbody tr').first()
  assert.equal(await firstRow.locator('.log-meta').count(), 0)
  assert.equal((await firstRow.locator('.log-type').textContent()).trim(), 'PATCH /problems/{slug}')
  assert.equal((await firstRow.locator('.log-method.method-patch').textContent()).trim(), 'PATCH')
  assert.match((await firstRow.locator('.log-summary-main').textContent()).trim(), /^success\s*·\s*HTTP 200$/)
  assert.equal((await firstRow.locator('.log-status-badge.log-status--success').textContent()).trim(), 'HTTP 200')
  const secondRow = auditPanel.locator('tbody tr').nth(1)
  assert.equal((await secondRow.locator('.log-method.method-post').textContent()).trim(), 'POST')
  const [patchColor, postColor] = await Promise.all([
    firstRow.locator('.log-method').evaluate((el) => getComputedStyle(el).color),
    secondRow.locator('.log-method').evaluate((el) => getComputedStyle(el).color),
  ])
  assert.notEqual(patchColor, postColor, 'distinct HTTP methods must render with distinct colors')
  assert.equal(await page.getByRole('tab', { name: '操作记录' }).count(), 0)
  assert.equal(await page.locator('.admin-log-table:visible').count(), 1)
  await auditPanel.getByRole('button', { name: '下一页', exact: true }).click()
  await auditPanel
    .locator('.log-summary-reason')
    .filter({ hasText: /^Audit entry 53\b/ })
    .waitFor()
  const authRow = auditPanel
    .locator('tbody tr')
    .filter({ hasText: 'Login audit entry' })
  await authRow.waitFor()
  assert.equal(
    (await authRow.locator('.log-meta').textContent()).trim(),
    '203.0.113.9 · 北京市 (Fixture Net)',
  )
  const rejectedLoginRow = auditPanel
    .locator('tbody tr')
    .filter({ hasText: 'Rejected login' })
  await rejectedLoginRow.waitFor()
  assert(
    await rejectedLoginRow.evaluate((el) => el.classList.contains('log-row--client-error')),
    'client_error rows must carry the highlighted row class',
  )
  assert.equal(
    (await rejectedLoginRow.locator('.log-status-badge.log-status--client-error').textContent()).trim(),
    'HTTP 401',
  )
  const [okBg, clientErrorBg] = await Promise.all([
    authRow.locator('.log-status-badge').evaluate((el) => getComputedStyle(el).backgroundColor),
    rejectedLoginRow.locator('.log-status-badge').evaluate((el) => getComputedStyle(el).backgroundColor),
  ])
  assert.notEqual(okBg, clientErrorBg, 'client_error status badge must visually stand out from HTTP 200')
  const serverErrorRow = auditPanel
    .locator('tbody tr')
    .filter({ hasText: 'Literal prefix event' })
  await serverErrorRow.waitFor()
  assert(
    await serverErrorRow.evaluate((el) => el.classList.contains('log-row--server-error')),
    'server_error rows must carry the server-error class',
  )
  assert.equal(
    (await serverErrorRow.locator('.log-status-badge.log-status--server-error').textContent()).trim(),
    'HTTP 500',
  )
  await page.screenshot({ path: '/tmp/hsoj-logs-dark-errors.png', fullPage: true })
  assert.equal(
    (await rejectedLoginRow.locator('.log-meta').textContent()).trim(),
    '2001:db8::20 · 内网地址',
  )
  assert.equal(await auditPanel.locator('.log-ip').count(), 0)
  assert.equal(
    await auditPanel
      .getByRole('columnheader', { name: 'IP 地址', exact: true })
      .count(),
    0,
  )
  assert.equal(
    (await rejectedLoginRow.locator('.log-actor').textContent()).trim(),
    '未认证用户',
  )
  await Promise.all([
    page.waitForResponse((response) => new URL(response.url()).searchParams.get('operationIds') === 'auth_login'),
    selectOperation('auth_login'),
  ])
  await auditPanel.locator('.log-summary-reason').filter({ hasText: /^Login audit entry\b/ }).waitFor()
  assert.equal(reads.at(-1).operationIds, 'auth_login')
  assert.equal(await auditPanel.getByText('User Drive event', { exact: true }).count(), 0)
  assert.equal(await auditPanel.getByText('User account event', { exact: true }).count(), 0)
  assert.equal(await auditPanel.getByText('Literal prefix event', { exact: true }).count(), 0)
  // Same method/path operations stay distinguishable and multi-select in catalog order.
  assert.match(await operationFilter.locator('[data-operation-id="auth_login_failed"]').textContent(), /POST\s*auth_login_failed/)
  await Promise.all([
    page.waitForResponse((response) => new URL(response.url()).searchParams.get('operationIds') === 'auth_login,auth_login_failed'),
    operationFilter.locator('[data-operation-id="auth_login_failed"]').click(),
  ])
  assert.equal(await operationFilter.locator('.op-tag').count(), 2, 'selected operations are shown as removable tags')
  assert.equal(await operationFilter.locator('.operation-filter-count').textContent(), '已选 2 项')
  await Promise.all([
    page.waitForResponse((response) => new URL(response.url()).searchParams.get('operationIds') === 'auth_login'),
    operationFilter.getByRole('button', { name: '移除 POST /auth/login · auth_login_failed', exact: true }).click(),
  ])
  await clearOperations()
  await auditPanel.locator('.log-summary-reason').filter({ hasText: /^Audit entry 1\b/ }).waitFor()
  await auditPanel.getByRole('button', { name: '下一页', exact: true }).click()
  await auditPanel
    .locator('.log-summary-reason')
    .filter({ hasText: /^Audit entry 53\b/ })
    .waitFor()
  await selectOperation('permission_batch')
  await auditPanel.locator('.log-summary-reason').filter({ hasText: /^Audit entry 2\b/ }).waitFor()
  assert.equal(reads.at(-1).page, 1)
  assert.equal(reads.at(-1).operationIds, 'permission_batch')
  await selectOperation('unmatched_method')
  await auditPanel.getByText('暂无数据', { exact: true }).waitFor()
  await clearOperations()
  await auditPanel
    .locator('.log-summary-reason')
    .filter({ hasText: /^Audit entry 1\b/ })
    .waitFor()
  failAudit = true
  await auditPanel.getByRole('button', { name: '下一页', exact: true }).click()
  await auditPanel.getByRole('alert').waitFor()
  failAudit = false
  await auditPanel.getByRole('button', { name: '重试', exact: true }).click()
  await auditPanel
    .locator('.log-summary-reason')
    .filter({ hasText: /^Audit entry 53\b/ })
    .waitFor()
  await auditPanel.getByRole('button', { name: '上一页', exact: true }).click()
  await auditPanel
    .locator('.log-summary-reason')
    .filter({ hasText: /^Audit entry 1\b/ })
    .waitFor()
  // Select one operation by its exact method/path catalog id, then combine date/operator filters.
  await Promise.all([
    page.waitForResponse((response) => new URL(response.url()).searchParams.get('operationIds') === 'problem_update'),
    selectOperation('problem_update'),
  ])
  await auditPanel.locator('.log-summary-reason').filter({ hasText: /^Audit entry 1\b/ }).waitFor()
  assert.equal(reads.at(-1).operationIds, 'problem_update')
  assert(await auditPanel.locator('.log-type').filter({ hasText: 'problem' }).count() > 0)
  await auditPanel.getByPlaceholder('开始日期').fill('2026-10-25')
  await auditPanel.getByPlaceholder('结束日期').fill('2026-10-25')
  await auditPanel.locator('.actor-select').click()
  await Promise.all([
    page.waitForResponse(
      (response) =>
        response.url().includes('/admin/logs?') &&
        response.url().includes('actorIds='),
    ),
    page
      .locator('.n-base-select-menu:visible')
      .getByText('Administrator', { exact: true })
      .click(),
  ])
  await page.keyboard.press('Escape')
  assert.equal(reads.at(-1).actorIds, actor.id)
  assert(new Date(reads.at(-1).to) > new Date(reads.at(-1).from))
  await auditPanel.getByPlaceholder('开始日期').fill('2026-10-27')
  await auditPanel
    .getByRole('alert')
    .filter({ hasText: '开始日期不能晚于结束日期' })
    .waitFor()
  await auditPanel
    .getByRole('button', { name: '清除筛选', exact: true })
    .click()
  await auditPanel
    .locator('.log-summary-reason')
    .filter({ hasText: /^Audit entry 1\b/ })
    .waitFor()
  // Filter by HTTP status class (4xx) and exact status code (500).
  await auditPanel.locator('.status-select').click()
  await Promise.all([
    page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === '/api/admin/logs' &&
        new URL(response.url()).searchParams.get('statusCodes') === '4xx',
    ),
    page
      .locator('.n-base-select-menu:visible')
      .getByText('4xx 客户端错误', { exact: true })
      .click(),
  ])
  await page.keyboard.press('Escape')
  assert.equal(reads.at(-1).statusCodes, '4xx')
  await auditPanel
    .locator('.log-summary-reason')
    .filter({ hasText: /^Rejected login\b/ })
    .waitFor()
  await auditPanel
    .locator('.log-summary-reason')
    .filter({ hasText: /^User account event\b/ })
    .waitFor()
  assert.equal(
    await auditPanel.locator('tbody tr').count(),
    2,
    '4xx filter shows only client_error events',
  )
  await page.screenshot({ path: '/tmp/hsoj-logs-desktop.png', fullPage: true })
  await page.getByRole('button', { name: '切换明暗主题', exact: true }).click()
  await page.screenshot({ path: '/tmp/hsoj-logs-light-errors.png', fullPage: true })
  await auditPanel
    .getByRole('button', { name: '清除筛选', exact: true })
    .click()
  await auditPanel
    .locator('.log-summary-reason')
    .filter({ hasText: /^Audit entry 1\b/ })
    .waitFor()
  await page.setViewportSize({ width: 390, height: 844 })
  assert(
    await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    'log panel overflows the viewport',
  )
  await page.screenshot({ path: '/tmp/hsoj-logs-mobile-audit.png', fullPage: true })
  actor = { ...actor, role: 'user' }
  const readCount = reads.length
  await page.reload()
  await page
    .getByText('仅平台管理员可查看站点日志。', { exact: true })
    .waitFor()
  assert.equal(
    reads.length,
    readCount,
    'non-admin view must not request logs',
  )
  assert.deepEqual(errors, [])
  console.log(
    'Request audit displays method and path in Type and outcome/status in Detail. Operation tree search, actor/date filters, retry, paging, themes and admin boundary verified.',
  )
} finally {
  await browser.close()
}
