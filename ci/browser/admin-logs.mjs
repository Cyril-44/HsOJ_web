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
}))
let failAudit = false,
  failOperations = false,
  conflict = false,
  rollbackGate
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
    else if (path === '/admin/logs' || path === '/admin/operations') {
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
      const groups = url.searchParams.get('groups')?.split(',') ?? []
      const sources = url.searchParams.get('sources')?.split(',') ?? []
      const actions = url.searchParams.get('actions')?.split(',') ?? []
      const actors = url.searchParams.get('actorIds')?.split(',') ?? []
      const all = path.endsWith('/operations') ? operations : audit
      const from = url.searchParams.get('from'),
        to = url.searchParams.get('to')
      const items = all.filter((event) => {
        const eventSources = event.sources ?? [event.source]
        const accountSecurity =
          eventSources.some((source) => source === 'auth') ||
          (event.source === 'user' && !event.action.startsWith('drive_'))
        const driveOperations =
          event.source === 'user' && event.action.startsWith('drive_')
        return (
          ((!groups.length && !sources.length && !actions.length) ||
            groups.some((group) =>
              group === 'account_security'
                ? accountSecurity
                : group === 'drive_operations'
                  ? driveOperations
                  : false,
            ) ||
            eventSources.some(
              (source) =>
                sources.includes(source) ||
                actions.includes(`${source}:${event.action}`),
            )) &&
          (!actors.length || actors.includes(event.actorId)) &&
          (!from || new Date(event.occurredAt) >= new Date(from)) &&
          (!to || new Date(event.occurredAt) < new Date(to))
        )
      })
      const page = Number(url.searchParams.get('page') || 1),
        size = Number(url.searchParams.get('pageSize') || 50)
      const availableActions = [
        ...new Map(
          all.flatMap((event) =>
            (event.sources ?? [event.source]).map((source) => [
              `${source}:${event.action}`,
              { source, action: event.action },
            ]),
          ),
        ).values(),
      ]
      data = {
        items: items.slice((page - 1) * size, page * size),
        total: items.length,
        availableSources: ['problem', 'permissions', 'blog', 'auth', 'user'],
        availableActions,
        availableGroups: ['account_security', 'drive_operations'],
      }
    } else if (path === '/admin/users') data = { items: [actor], total: 1 }
    else if (path.endsWith('/rollback') && method === 'POST') {
      const body = request.postDataJSON()
      assert(body.reason.trim())
      writes.push({ path, body })
      if (rollbackGate) await rollbackGate
      if (conflict)
        return route.fulfill({
          status: 409,
          contentType: 'application/json',
          body: JSON.stringify({
            error: {
              code: 'history_conflict',
              message: 'Data changed after this operation',
            },
          }),
        })
      // Model the backend's immutable history: append a new record, keep the old one.
      operations.unshift({
        ...operations[0],
        id: id(999),
        reason: 'New rollback record',
      })
      data = { restored: true }
    }
    await route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({ data }),
    })
  })
  const page = await context.newPage()
  page.setDefaultTimeout(12000)
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto(`${base}/admin/logs`)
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
    name: '操作历史与回滚',
    exact: true,
  })
  const auditPanel = page.getByRole('tabpanel', {
    name: '审计日志',
    exact: true,
  })
  const operationPanel = page.getByRole('tabpanel', {
    name: '操作历史与回滚',
    exact: true,
  })
  const toggleLogOption = async (panel, label) => {
    const menu = page.locator('.log-type-menu:visible')
    const trigger = panel.locator('.log-type-trigger')
    if ((await trigger.getAttribute('aria-expanded')) !== 'true') {
      await menu.waitFor({ state: 'hidden' })
      await trigger.click()
      await menu.waitFor()
    }
    await page
      .locator('.log-type-option')
      .filter({
        has: page.locator('.log-option-label').filter({ hasText: label }),
      })
      .first()
      .click()
    await page.keyboard.press('Escape')
    await menu.waitFor({ state: 'hidden' })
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
    page.waitForResponse(
      (response) =>
        new URL(response.url()).searchParams.get('groups') ===
        'account_security',
    ),
    toggleLogOption(auditPanel, '账号安全'),
  ])
  await auditPanel
    .locator('.log-summary-main')
    .filter({ hasText: /^Login audit entry\b/ })
    .waitFor()
  assert.equal(reads.at(-1).groups, 'account_security')
  assert.equal(reads.at(-1).sources, undefined)
  assert.equal(
    await auditPanel.getByText('User Drive event', { exact: true }).count(),
    0,
  )
  assert.equal(
    await auditPanel.getByText('User account event', { exact: true }).count(),
    1,
  )
  assert.equal(
    await auditPanel.getByText('Literal prefix event', { exact: true }).count(),
    1,
  )
  await toggleLogOption(auditPanel, '账号安全')
  await auditPanel
    .locator('.log-summary')
    .filter({ hasText: /^Audit entry 1\b/ })
    .waitFor()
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
  await toggleLogOption(auditPanel, '权限变更')
  await auditPanel
    .locator('.log-summary')
    .filter({ hasText: /^Audit entry 2\b/ })
    .waitFor()
  assert.equal(reads.at(-1).page, 1)
  assert.equal(reads.at(-1).sources, 'permissions')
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
  let releaseRollback
  rollbackGate = new Promise((resolve) => {
    releaseRollback = resolve
  })
  const rollbackButton = operationPanel
    .getByRole('button', { name: '回滚此操作', exact: true })
    .first()
  await rollbackButton.click()
  const reasonPanel = page.getByRole('dialog', { name: '操作原因' })
  await reasonPanel.waitFor()
  assert.equal(writes.length, 0, 'first activation must only open reason entry')
  await page.keyboard.press('Escape')
  await reasonPanel.waitFor({ state: 'hidden' })
  assert.equal(writes.length, 0, 'Escape must cancel without running the action')
  await rollbackButton.click()
  const reasonEntry = page.getByRole('dialog', { name: '操作原因' })
  await reasonEntry.locator('input').fill('Fixture rollback reason')
  const rollbackStarted = page.waitForRequest((request) =>
    request.url().endsWith('/rollback'),
  )
  await page.keyboard.press('Enter')
  await rollbackStarted
  assert(
    await operationPanel
      .getByRole('button', { name: '回滚此操作', exact: true })
      .first()
      .isDisabled(),
  )
  releaseRollback()
  await operationPanel
    .getByText('New rollback record', { exact: true })
    .waitFor()
  assert.equal(writes.length, 1)
  assert(
    await operationPanel
      .getByText('Operation reason 1', { exact: true })
      .isVisible(),
  )
  conflict = true
  await operationPanel
    .getByRole('button', { name: '回滚此操作', exact: true })
    .first()
    .click()
  await page.getByRole('dialog', { name: '操作原因' }).locator('input').fill('Fixture conflict reason')
  await page.keyboard.press('Enter')
  await page
    .locator('.notification-error')
    .filter({ hasText: /后续|历史|Data changed/ })
    .waitFor()
  assert(
    await operationPanel
      .getByText('New rollback record', { exact: true })
      .isVisible(),
  )
  conflict = false
  failOperations = true
  await page
    .locator('.admin-toolbar')
    .getByRole('button', { name: '重试', exact: true })
    .click()
  await operationPanel.getByRole('alert').waitFor()
  failOperations = false
  await operationPanel
    .getByRole('button', { name: '重试', exact: true })
    .click()
  await operationPanel
    .getByText('New rollback record', { exact: true })
    .waitFor()
  await auditTab.click()
  await page.locator('.log-type-menu:visible').waitFor({ state: 'hidden' })
  await auditPanel.waitFor({ state: 'visible' })
  assert.equal(await operationPanel.isVisible(), false)
  await toggleLogOption(auditPanel, '权限变更')
  await toggleLogOption(auditPanel, '博客操作')
  await auditPanel.getByText('暂无数据', { exact: true }).waitFor()
  await toggleLogOption(auditPanel, '博客操作')
  await auditPanel
    .locator('.log-summary')
    .filter({ hasText: /^Audit entry 1\b/ })
    .waitFor()
  failAudit = true
  await page
    .locator('.admin-toolbar')
    .getByRole('button', { name: '重试', exact: true })
    .click()
  await auditPanel.getByRole('alert').waitFor()
  failAudit = false
  await auditPanel.getByRole('button', { name: '重试', exact: true }).click()
  await auditPanel
    .locator('.log-summary')
    .filter({ hasText: /^Audit entry 1\b/ })
    .waitFor()
  // Select one child, combine date/operator filters, and keep codes untranslated.
  await Promise.all([
    page.waitForResponse(
      (response) =>
        new URL(response.url()).searchParams.get('actions') ===
        'problem:UpdateProblem',
    ),
    toggleLogOption(auditPanel, 'UpdateProblem'),
  ])
  await auditPanel
    .locator('.log-summary')
    .filter({ hasText: /^Audit entry 1\b/ })
    .waitFor()
  assert.equal(reads.at(-1).actions, 'problem:UpdateProblem')
  assert.equal(
    await auditPanel
      .locator('.log-type')
      .filter({ hasText: 'UpdateProblem' })
      .count(),
    14,
  )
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
  await operationPanel
    .getByText('New rollback record', { exact: true })
    .waitFor()
  await auditTab.click()
  await auditTab.focus()
  await page.keyboard.press('ArrowRight')
  await page.waitForFunction(
    () =>
      document.activeElement?.getAttribute('aria-selected') === 'true' &&
      document.activeElement?.textContent.includes('操作历史'),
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
    'Compact logs: exclusive tabs; shared table style; preserved filters/pages; loading, empty and retry states; immutable rollback and conflict handling; keyboard, themes, mobile and admin boundary',
  )
} finally {
  await browser.close()
}
