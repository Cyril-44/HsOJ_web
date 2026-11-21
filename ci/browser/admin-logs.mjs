// Isolated audit/history fixtures: no live operations or database access.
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
const operations = Array.from({ length: 53 }, (_, index) => ({
  id: id(index + 100),
  sources: ['problem'],
  action: 'UpdateProblem',
  actorId: actor.id,
  reason: `Operation reason ${index + 1}`,
  rows: index + 1,
  occurredAt: '2026-10-25T00:00:00Z',
  restorable: false,
}))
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
  event.type = event.source ?? 'user'
  const operation = operationCatalog.find((item) => item.operationId === event.operationId)
  event.detail = { ...(event.detail ?? {}), method: operation.method, path: event.summary, outcome: 'success' }
}
let failAudit = false,
  failOperations = false,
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
    else if (path === '/domains/0')
      data = { id: '0', name: 'HsOJ', kind: 'root' }
    else if (path === '/domains/0/me')
      data = {
        domainId: '0',
        userId: actor.id,
        role: 'owner',
        allowPermissions: [],
        denyPermissions: [],
      }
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
    } else if (path === '/admin/logs' || path === '/admin/operations') {
      reads.push({
        ...Object.fromEntries(url.searchParams),
        path,
        page: Number(url.searchParams.get('page')),
      })
      if (
        (path.endsWith('/logs') && failAudit) ||
        (path.endsWith('/operations') && failOperations)
      )
        return route.fulfill({
          status: 500,
          contentType: 'application/json',
          body: JSON.stringify({ error: { code: 'database_error' } }),
        })
      const operationIds = url.searchParams.get('operationIds')?.split(',') ?? []
      const sources = url.searchParams.get('sources')?.split(',') ?? []
      const actions = url.searchParams.get('actions')?.split(',') ?? []
      const actors = url.searchParams.get('actorIds')?.split(',') ?? []
      const all = path.endsWith('/operations') ? operations : audit
      const from = url.searchParams.get('from'),
        to = url.searchParams.get('to')
      const items = all.filter((event) => {
        return (
          ((!operationIds.length && !sources.length && !actions.length) ||
            operationIds.includes(event.operationId) ||
            (event.sources ?? [event.source]).some((source) => sources.includes(source)) ||
            (event.sources ?? [event.source]).some((source) => actions.includes(`${source}:${event.action}`))) &&
          (!actors.length || actors.includes(event.actorId)) &&
          (!from || new Date(event.occurredAt) >= new Date(from)) &&
          (!to || new Date(event.occurredAt) < new Date(to))
        )
      })
      const page = Number(url.searchParams.get('page') || 1),
        size = Number(url.searchParams.get('pageSize') || 50)
      data = {
        items: items.slice((page - 1) * size, page * size),
        total: items.length,
        availableSources: ['problem', 'permissions', 'blog', 'auth', 'user'],
        availableActions: [],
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
  const auditTab = page.getByRole('tab', { name: '审计日志', exact: true })
  const operationsTab = page.getByRole('tab', {
    name: '操作记录',
    exact: true,
  })
  const auditPanel = page.getByRole('tabpanel', {
    name: '审计日志',
    exact: true,
  })
  const operationPanel = page.getByRole('tabpanel', {
    name: '操作记录',
    exact: true,
  })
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
    .locator('.log-summary')
    .filter({ hasText: /^Audit entry 1\b/ })
    .waitFor()
  const legacyRow = auditPanel.locator('tbody tr').first()
  assert.equal(await legacyRow.locator('.log-meta').count(), 0)
  assert.equal(
    reads.filter((read) => read.path.endsWith('/operations')).length,
    0,
    'history loads when its tab is first opened',
  )
  assert.equal(await page.locator('.admin-log-table:visible').count(), 1)
  const auditPadding = await auditPanel
    .locator('td')
    .first()
    .evaluate((node) => getComputedStyle(node).padding)
  await auditPanel.getByRole('button', { name: '下一页', exact: true }).click()
  await auditPanel
    .locator('.log-summary')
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
  await auditPanel.locator('.log-summary-main').filter({ hasText: /^Login audit entry\b/ }).waitFor()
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
  await auditPanel.locator('.log-summary').filter({ hasText: /^Audit entry 1\b/ }).waitFor()
  await auditPanel.getByRole('button', { name: '下一页', exact: true }).click()
  await auditPanel
    .locator('.log-summary')
    .filter({ hasText: /^Audit entry 53\b/ })
    .waitFor()
  await operationsTab.click()
  await operationPanel
    .getByText('Operation reason 1', { exact: true })
    .waitFor()
  assert.equal(await page.locator('.admin-log-table:visible').count(), 1)
  assert.equal(
    await operationPanel
      .locator('td')
      .first()
      .evaluate((node) => getComputedStyle(node).padding),
    auditPadding,
  )
  await operationPanel
    .getByRole('button', { name: '下一页', exact: true })
    .click()
  await operationPanel
    .getByText('Operation reason 53', { exact: true })
    .waitFor()
  await auditTab.click()
  await auditPanel
    .locator('.log-summary')
    .filter({ hasText: /^Audit entry 53\b/ })
    .waitFor()
  await selectOperation('permission_batch')
  await auditPanel.locator('.log-summary').filter({ hasText: /^Audit entry 2\b/ }).waitFor()
  assert.equal(reads.at(-1).page, 1)
  assert.equal(reads.at(-1).operationIds, 'permission_batch')
  await operationsTab.click()
  await operationPanel
    .getByText('Operation reason 53', { exact: true })
    .waitFor()
  await operationPanel
    .getByRole('button', { name: '上一页', exact: true })
    .click()
  await operationPanel
    .getByText('Operation reason 1', { exact: true })
    .waitFor()
  assert.equal(await operationPanel.getByRole('button', { name: /回滚/ }).count(), 0, 'operation history has no rollback action')
  assert.equal(writes.some((write) => write.path.endsWith('/rollback')), false)
  failOperations = true
  await operationPanel
    .getByRole('button', { name: '下一页', exact: true })
    .click()
  await operationPanel.getByRole('alert').waitFor()
  failOperations = false
  await operationPanel
    .getByRole('button', { name: '重试', exact: true })
    .click()
  await operationPanel.getByText('Operation reason 53', { exact: true }).waitFor()
  await operationPanel
    .getByRole('button', { name: '上一页', exact: true })
    .click()
  await operationPanel.getByText('Operation reason 1', { exact: true }).waitFor()
  await auditTab.click()
  await page.locator('.log-type-menu:visible').waitFor({ state: 'hidden' })
  await auditPanel.waitFor({ state: 'visible' })
  assert.equal(await operationPanel.isVisible(), false)
  await selectOperation('unmatched_method')
  await auditPanel.getByText('暂无数据', { exact: true }).waitFor()
  await clearOperations()
  await auditPanel
    .locator('.log-summary')
    .filter({ hasText: /^Audit entry 1\b/ })
    .waitFor()
  failAudit = true
  await auditPanel.getByRole('button', { name: '下一页', exact: true }).click()
  await auditPanel.getByRole('alert').waitFor()
  failAudit = false
  await auditPanel.getByRole('button', { name: '重试', exact: true }).click()
  await auditPanel
    .locator('.log-summary')
    .filter({ hasText: /^Audit entry 53\b/ })
    .waitFor()
  await auditPanel.getByRole('button', { name: '上一页', exact: true }).click()
  await auditPanel
    .locator('.log-summary')
    .filter({ hasText: /^Audit entry 1\b/ })
    .waitFor()
  // Select one operation by its exact method/path catalog id, then combine date/operator filters.
  await Promise.all([
    page.waitForResponse((response) => new URL(response.url()).searchParams.get('operationIds') === 'problem_update'),
    selectOperation('problem_update'),
  ])
  await auditPanel.locator('.log-summary').filter({ hasText: /^Audit entry 1\b/ }).waitFor()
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
    .locator('.log-summary')
    .filter({ hasText: /^Audit entry 1\b/ })
    .waitFor()
  await operationsTab.click()
  await operationPanel.getByPlaceholder('开始日期').fill('2026-10-26')
  await operationPanel
    .locator('.log-state')
    .filter({ hasText: '暂无数据' })
    .waitFor()
  await operationPanel
    .getByRole('button', { name: '清除筛选', exact: true })
    .click()
  await operationPanel.getByText('Operation reason 1', { exact: true }).waitFor()
  await auditTab.click()
  await auditTab.focus()
  await page.keyboard.press('ArrowRight')
  await page.waitForFunction(
    () =>
      document.activeElement?.getAttribute('aria-selected') === 'true' &&
      document.activeElement?.textContent.includes('操作记录'),
  )
  await page.screenshot({ path: '/tmp/hsoj-logs-desktop.png', fullPage: true })
  await page.getByRole('button', { name: '切换明暗主题', exact: true }).click()
  await page.setViewportSize({ width: 390, height: 844 })
  for (const tab of [auditTab, operationsTab]) {
    await tab.click()
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      'log panel overflows the viewport',
    )
    await page.screenshot({
      path: `/tmp/hsoj-logs-mobile-${tab === auditTab ? 'audit' : 'operations'}.png`,
      fullPage: true,
    })
  }
  actor = { ...actor, role: 'user' }
  const readCount = reads.length
  await page.reload()
  await page
    .getByText('仅平台管理员可查看站点日志。', { exact: true })
    .waitFor()
  assert.equal(
    reads.length,
    readCount,
    'non-admin view must not request logs or operations',
  )
  assert.deepEqual(errors, [])
  console.log(
    'Compact logs: exclusive tabs; exact method/path operation tree filter with search, multi-select and tags; preserved pages and actor/time filters; loading, empty and retry states; no rollback action; keyboard, themes, mobile and admin boundary',
  )
} finally {
  await browser.close()
}
