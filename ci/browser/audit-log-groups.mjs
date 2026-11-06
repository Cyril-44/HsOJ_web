// Isolated audit group/filter/IP-location regression; all APIs are fixtures.
import { chromium } from 'playwright'
import assert from 'node:assert/strict'

const base = process.env.SMOKE_URL
assert(base)
const id = (suffix) =>
  `00000000-0000-4000-8000-${String(suffix).padStart(12, '0')}`
const actor = {
  id: id(1),
  email: 'admin@example.com',
  displayName: 'Administrator',
  role: 'admin',
  isActive: true,
  preferredLocale: 'zh-CN',
}
const token = `header.${Buffer.from(JSON.stringify({ sub: actor.id, exp: 1999999999 })).toString('base64url')}.signature`
const event = (
  suffix,
  source,
  action,
  summary,
  detail = {},
  ipLocation,
  occurredAt = '2026-10-25T00:00:00Z',
) => ({
  id: id(suffix),
  source,
  action,
  actorId: actor.id,
  summary,
  targetId: id(200),
  reason: 'Fixture reason',
  detail,
  ...(ipLocation ? { ipLocation } : {}),
  occurredAt,
})
const audit = [
  ...Array.from({ length: 60 }, (_, index) =>
    event(
      600 + index,
      'problem',
      index % 2 ? 'file_delete' : 'file_upload',
      `Problem file event ${index + 1}`,
    ),
  ),
  event(
    40,
    'auth',
    'login_success',
    'Foreign login',
    { ip: '8.8.4.4' },
    {
      kind: 'location',
      countryCode: 'US',
      region: 'California',
      city: 'Mountain View',
      isp: 'Fixture ISP',
    },
  ),
  event(
    41,
    'auth',
    'login_failure',
    'Private login attempt',
    { ip: '192.0.2.10' },
    { kind: 'private' },
  ),
  event(
    42,
    'auth',
    'access_token',
    'Unknown location token',
    { ip: '198.51.100.7' },
    { kind: 'unknown' },
  ),
  event(43, 'user', 'profile_update', 'Profile update', { flow: 'settings' }),
  event(
    44,
    'user',
    'email_change',
    'China login',
    { ip: '203.0.113.20' },
    {
      kind: 'location',
      countryCode: 'CN',
      region: '北京市',
      city: '北京市',
      isp: 'Fixture Net',
    },
  ),
  event(
    45,
    'user',
    'drivex_not_prefix',
    'Literal-prefix account event',
    { ip: '203.0.113.21' },
    { kind: 'location', country: 'Fixture Country', countryCode: '0' },
  ),
  event(
    46,
    'auth',
    'legacy_date',
    'Date exclusion event',
    { ip: '203.0.113.22' },
    undefined,
    '2026-10-26T00:00:00Z',
  ),
  event(
    50,
    'user',
    'drive_upload',
    'Drive upload',
    { ip: '203.0.113.30' },
    {
      kind: 'location',
      countryCode: 'DE',
      region: 'Berlin',
      city: 'Berlin',
      isp: 'Fixture Berlin Net',
    },
  ),
  event(51, 'user', 'drive_download', 'Drive download'),
  event(52, 'user', 'drive_restore', 'Drive restore'),
]
const operations = [
  {
    id: id(300),
    sources: ['problem'],
    action: 'file_upload',
    actorId: actor.id,
    reason: 'Problem operation',
    rows: 1,
    occurredAt: '2026-10-25T00:00:00Z',
  },
  {
    id: id(301),
    sources: ['user'],
    action: 'profile_update',
    actorId: actor.id,
    reason: 'Account operation',
    rows: 1,
    occurredAt: '2026-10-25T00:00:00Z',
  },
]
const reads = []
const errors = []
const browser = await chromium.launch({ headless: true })
try {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 960 },
  })
  await context.addInitScript((accessToken) => {
    localStorage.setItem('oj.accessToken', accessToken)
    localStorage.setItem('oj.locale', 'zh-CN')
    localStorage.setItem('oj.theme', 'dark')
  }, token)
  await context.route(/\/api\//, async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    if (!url.pathname.startsWith('/api/')) return route.continue()
    const path = url.pathname.slice(4)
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
      const groups = url.searchParams.get('groups')?.split(',') ?? []
      const sources = url.searchParams.get('sources')?.split(',') ?? []
      const actions = url.searchParams.get('actions')?.split(',') ?? []
      const actors = url.searchParams.get('actorIds')?.split(',') ?? []
      const from = url.searchParams.get('from')
      const to = url.searchParams.get('to')
      reads.push({
        path,
        page: url.searchParams.get('page'),
        pageSize: url.searchParams.get('pageSize'),
        groups: url.searchParams.get('groups'),
        sources: url.searchParams.get('sources'),
        actions: url.searchParams.get('actions'),
        actorIds: url.searchParams.get('actorIds'),
        from,
        to,
      })
      if (path === '/admin/operations' && groups.length) {
        return route.fulfill({
          status: 400,
          contentType: 'application/json',
          body: JSON.stringify({ error: { code: 'invalid_filter' } }),
        })
      }
      const all = path.endsWith('/operations') ? operations : audit
      const accountSecurity = (item) => {
        const source = item.source ?? 'user'
        return (
          source === 'auth' ||
          (source === 'user' && !item.action.startsWith('drive_'))
        )
      }
      const driveOperations = (item) =>
        item.source === 'user' && item.action.startsWith('drive_')
      const items = all.filter((item) => {
        const sourceList = item.sources ?? [item.source]
        const typeMatch =
          (!groups.length && !sources.length && !actions.length) ||
          groups.some((group) =>
            group === 'account_security'
              ? accountSecurity(item)
              : group === 'drive_operations'
                ? driveOperations(item)
                : false,
          ) ||
          sourceList.some((source) => sources.includes(source)) ||
          sourceList.some((source) =>
            actions.includes(`${source}:${item.action}`),
          )
        return (
          typeMatch &&
          (!actors.length || actors.includes(item.actorId)) &&
          (!from || new Date(item.occurredAt) >= new Date(from)) &&
          (!to || new Date(item.occurredAt) < new Date(to))
        )
      })
      const page = Number(url.searchParams.get('page') || 1)
      const pageSize = Number(url.searchParams.get('pageSize') || 10)
      const catalogue = all.flatMap((item) =>
        (item.sources ?? [item.source]).map((source) => ({
          source,
          action: item.action,
        })),
      )
      data = {
        items: items.slice((page - 1) * pageSize, page * pageSize),
        total: items.length,
        page,
        pageSize,
        availableSources: [
          ...new Set(all.flatMap((item) => item.sources ?? [item.source])),
        ],
        availableActions: [
          ...new Map(
            catalogue.map((item) => [`${item.source}:${item.action}`, item]),
          ).values(),
        ],
        availableGroups: ['account_security', 'drive_operations'],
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
  const auditPanel = page.getByRole('tabpanel', {
    name: '审计日志',
    exact: true,
  })
  const summary = (text) =>
    auditPanel.locator('.log-summary-main').filter({
      hasText: new RegExp(`^${text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`),
    })
  await summary('Problem file event 1').waitFor()
  assert.equal(
    await page.locator('.log-type-menu').count(),
    0,
    'log-type choices must start closed',
  )
  assert.equal(
    await page.locator('.n-tree-select-menu').count(),
    0,
    'audit filters must not use an expanded tree',
  )
  assert.equal(
    await auditPanel
      .getByRole('columnheader', { name: 'IP 地址', exact: true })
      .count(),
    0,
  )
  assert.equal(await auditPanel.locator('.log-ip').count(), 0)

  const menu = page.locator('.log-type-menu:visible')
  const trigger = auditPanel.locator('.log-type-trigger')
  const option = (label) =>
    page
      .locator('.log-type-option')
      .filter({
        has: page.locator('.log-option-label', { hasText: label }),
      })
      .first()
  const openTypes = async () => {
    if ((await trigger.getAttribute('aria-expanded')) !== 'true') {
      await menu.waitFor({ state: 'hidden' })
      await trigger.click()
    }
    await menu.waitFor()
  }
  const waitForPopoverEntered = async () => {
    await page.waitForFunction(() => {
      const popover = document
        .querySelector('.log-type-menu')
        ?.closest('.n-popover-shared')
      return (
        popover &&
        Number(getComputedStyle(popover).opacity) >= 0.99 &&
        popover.getBoundingClientRect().width > 0
      )
    })
  }
  const assertPopoverContained = async (maxWidth) => {
    const bounds = await menu.evaluate((node) => {
      const popover = node.closest('.n-popover-shared')
      const rect = popover.getBoundingClientRect()
      return {
        left: rect.left,
        right: rect.right,
        width: rect.width,
        opacity: Number(getComputedStyle(popover).opacity),
        trigger: document
          .querySelector('.log-type-trigger')
          .getBoundingClientRect()
          .toJSON(),
      }
    })
    assert(bounds.opacity >= 0.99, 'popover enter transition has completed')
    assert(
      bounds.left >= 0,
      `popover starts inside the viewport: ${JSON.stringify(bounds)}`,
    )
    assert(
      bounds.right <= page.viewportSize().width,
      `popover ends inside the viewport: ${bounds.right}`,
    )
    assert(
      bounds.width <= maxWidth,
      `popover width is bounded: ${bounds.width}`,
    )
  }
  const selectOption = async (label) => {
    if ((await trigger.getAttribute('aria-expanded')) !== 'true')
      await openTypes()
    await option(label).click()
  }
  await openTypes()
  await waitForPopoverEntered()
  await assertPopoverContained(1000)
  const categoryColumns = menu.locator('.log-type-category')
  assert(
    (await categoryColumns.count()) >= 3,
    'major categories and other sources appear as separate columns',
  )
  const accountColumn = categoryColumns.filter({ hasText: '账号安全' }).first()
  const groupHeading = accountColumn.locator('.log-type-heading')
  const firstChild = accountColumn.locator('.log-type-child').first()
  const secondChild = accountColumn.locator('.log-type-child').nth(1)
  const [headingBox, firstChildBox, secondChildBox, driveBox] =
    await Promise.all([
      groupHeading.boundingBox(),
      firstChild.boundingBox(),
      secondChild.boundingBox(),
      categoryColumns.filter({ hasText: '云盘操作' }).first().boundingBox(),
    ])
  assert(headingBox && firstChildBox && secondChildBox && driveBox)
  assert(firstChildBox.y > headingBox.y && secondChildBox.y > firstChildBox.y)
  assert(driveBox.x > headingBox.x, 'categories lay out horizontally')
  await menu.screenshot({
    path: '/tmp/hsoj-logs-columns-desktop.png',
    animations: 'disabled',
  })
  await page.keyboard.press('Escape')
  await menu.waitFor({ state: 'hidden' })
  assert.equal(await trigger.getAttribute('aria-expanded'), 'false')
  assert.equal(
    await page.evaluate(() =>
      document.activeElement?.classList.contains('n-button'),
    ),
    true,
    'Escape returns focus to the dropdown trigger',
  )

  await Promise.all([
    page.waitForResponse(
      (response) =>
        new URL(response.url()).searchParams.get('groups') ===
        'account_security',
    ),
    selectOption('账号安全'),
  ])
  await summary('Foreign login').waitFor()
  assert.equal(reads.at(-1).page, '1')
  assert.equal(reads.at(-1).pageSize, '50')
  const logTypeCells = auditPanel.locator('tbody tr .log-type')
  assert((await logTypeCells.filter({ hasText: '账号安全' }).count()) >= 5)
  assert.equal(await logTypeCells.filter({ hasText: '云盘操作' }).count(), 0)
  assert.equal(await logTypeCells.filter({ hasText: '题目编辑' }).count(), 0)
  assert.equal(
    await auditPanel
      .locator('.log-type .mono')
      .filter({ hasText: 'drivex_not_prefix' })
      .count(),
    1,
  )
  assert(
    (await auditPanel
      .getByText('8.8.4.4 · 美国 · California · Mountain View (Fixture ISP)', {
        exact: true,
      })
      .count()) > 0,
  )
  assert(
    (await auditPanel
      .getByText('192.0.2.10 · 内网地址', { exact: true })
      .count()) > 0,
  )
  assert(
    (await auditPanel
      .getByText('198.51.100.7 · 位置未知', { exact: true })
      .count()) > 0,
  )
  assert(
    (await auditPanel
      .getByText('203.0.113.20 · 北京市 (Fixture Net)', { exact: true })
      .count()) > 0,
  )
  assert(
    (await auditPanel
      .getByText('203.0.113.21 · Fixture Country', { exact: true })
      .count()) > 0,
  )
  assert.equal(
    await auditPanel
      .locator('.log-meta')
      .filter({ hasText: 'Profile update' })
      .count(),
    0,
  )
  await openTypes()
  const accountMenuColumn = menu
    .locator('.log-type-category')
    .filter({ has: page.locator('.log-option-label', { hasText: '账号安全' }) })
    .first()
  await Promise.all([
    page.waitForResponse((response) => {
      const params = new URL(response.url()).searchParams
      return (
        params.has('actions') &&
        params.get('actions')?.includes('user:email_change') === true &&
        !params.has('groups')
      )
    }),
    accountMenuColumn
      .locator('.log-type-child')
      .filter({
        has: page.locator('.log-option-label', { hasText: 'profile_update' }),
      })
      .click(),
  ])
  assert(
    await accountMenuColumn
      .locator('.log-type-heading')
      .evaluate((node) => node.classList.contains('n-checkbox--indeterminate')),
    'parent becomes indeterminate when one child is excluded from a broad group',
  )
  assert.equal(reads.at(-1).actions.includes('user:profile_update'), false)
  assert.equal(reads.at(-1).actions.includes('user:email_change'), true)
  await auditPanel
    .getByRole('button', { name: '清除筛选', exact: true })
    .click()
  await summary('Problem file event 1').waitFor()
  assert.equal(
    await page.evaluate(
      () => document.body.textContent?.includes('secret-value') ?? false,
    ),
    false,
  )

  await auditPanel
    .getByRole('button', { name: '清除筛选', exact: true })
    .click()
  await summary('Problem file event 1').waitFor()
  await Promise.all([
    page.waitForResponse(
      (response) =>
        new URL(response.url()).searchParams.get('groups') ===
        'drive_operations',
    ),
    selectOption('云盘操作'),
  ])
  await summary('Drive upload').waitFor()
  assert.equal(
    await auditPanel
      .getByText('Literal-prefix account event', { exact: true })
      .count(),
    0,
  )
  assert.equal(
    await auditPanel.getByText('drivexfoo', { exact: true }).count(),
    0,
  )
  assert.equal(reads.at(-1).sources, null)

  await auditPanel
    .getByRole('button', { name: '清除筛选', exact: true })
    .click()
  await summary('Problem file event 1').waitFor()
  await openTypes()
  await menu.getByPlaceholder('搜索日志类型或操作').fill('drivex_not_prefix')
  await Promise.all([
    page.waitForResponse(
      (response) =>
        new URL(response.url()).searchParams.get('actions') ===
        'user:drivex_not_prefix',
    ),
    option('drivex_not_prefix').click(),
  ])
  await summary('Literal-prefix account event').waitFor()
  assert.equal(
    await auditPanel.getByText('Drive upload', { exact: true }).count(),
    0,
  )

  await auditPanel
    .getByRole('button', { name: '清除筛选', exact: true })
    .click()
  await summary('Problem file event 1').waitFor()
  await selectOption('云盘操作')
  await selectOption('题目编辑')
  await summary('Problem file event 1').waitFor()
  await auditPanel.getByRole('button', { name: '下一页', exact: true }).click()
  await summary('Drive upload').waitFor()
  assert((await summary('Drive upload').count()) > 0)
  assert.equal(reads.at(-1).groups, 'drive_operations')
  assert.equal(reads.at(-1).sources, 'problem')
  assert.equal(reads.at(-1).page, '2')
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
  assert.equal(reads.at(-1).actorIds, actor.id)
  assert(new Date(reads.at(-1).to) > new Date(reads.at(-1).from))
  assert.equal(
    await auditPanel.getByText('Date exclusion event', { exact: true }).count(),
    0,
  )
  assert(
    reads.every((read) => read.page && read.pageSize),
    'all list requests remain server-paged',
  )

  const operationsTab = page.getByRole('tab', {
    name: '操作历史与回滚',
    exact: true,
  })
  await operationsTab.click()
  const operationPanel = page.getByRole('tabpanel', {
    name: '操作历史与回滚',
    exact: true,
  })
  await operationPanel.getByText('Problem operation', { exact: true }).waitFor()
  await operationPanel.locator('.log-type-trigger').click()
  const operationMenu = page.locator('.log-type-menu:visible')
  await operationMenu.waitFor()
  assert.equal(
    await operationMenu.getByText('云盘操作', { exact: true }).count(),
    0,
    'operation mode must not expose audit groups',
  )
  await operationMenu
    .locator('.log-type-option')
    .filter({ has: page.locator('.log-option-label', { hasText: '题目编辑' }) })
    .click()
  await operationPanel.getByText('Problem operation', { exact: true }).waitFor()
  assert.equal(reads.at(-1).path, '/admin/operations')
  assert.equal(reads.at(-1).groups, null)
  assert.equal(reads.at(-1).sources, 'problem')

  await page.getByRole('button', { name: '切换明暗主题', exact: true }).click()
  await page.setViewportSize({ width: 390, height: 844 })
  await page.getByRole('tab', { name: '审计日志', exact: true }).click()
  await auditPanel
    .getByRole('button', { name: '清除筛选', exact: true })
    .click()
  await summary('Problem file event 1').waitFor()
  await openTypes()
  await waitForPopoverEntered()
  await assertPopoverContained(366)
  assert.equal(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
    true,
    'phone layout overflows',
  )
  await menu.screenshot({
    path: '/tmp/hsoj-logs-columns-mobile.png',
    animations: 'disabled',
  })
  await page.locator('.page-heading').click()
  await menu.waitFor({ state: 'hidden' })
  assert.equal(await trigger.getAttribute('aria-expanded'), 'false')
  await page.screenshot({
    path: '/tmp/hsoj-audit-log-groups-mobile.png',
    fullPage: true,
  })
  assert.deepEqual(errors, [])
  console.log(
    'Audit log groups: grouped closed filter; account/Drive OR union; exact action and actor/date paging; summary locations; raw operations; keyboard/themes/mobile',
  )
} finally {
  await browser.close()
}
