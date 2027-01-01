// Exercise the unified directory and permission actions with local API fixtures.
import { chromium } from 'playwright'
import assert from 'node:assert/strict'

const base = process.env.SMOKE_URL
assert(base)
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const account = (n, displayName, role = 'user') => ({ id: id(n), displayName, email: `user${n}@example.com`, role, tags: [], isActive: true, createdAt: '2026-10-24T00:00:00Z', allowPermissions: [], denyPermissions: [] })
const actor = { ...account(1, 'Current administrator', 'admin'), preferredLocale: 'zh-CN' }
const reader = { ...account(2, 'Reader'), allowPermissions: ['contest.create'], denyPermissions: ['blog.create'], defaultPermissions: ['problem.create', 'blog.create'] }
const fresh = account(3, 'Fresh result')
const users = [actor, reader, fresh, account(4, 'Peer administrator', 'admin'), ...Array.from({ length: 49 }, (_, i) => account(i + 5, `Directory user ${i + 5}`))]
const token = `header.${Buffer.from(JSON.stringify({ sub: actor.id, exp: 1999999999 })).toString('base64url')}.signature`
const writes = [], reads = []
let releaseSlow, slowStarted
const slowReady = new Promise(resolve => { slowStarted = resolve })
const slowResponse = new Promise(resolve => { releaseSlow = resolve })
const browser = await chromium.launch({ headless: true })
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1100 } })
  await context.addInitScript(token => { localStorage.setItem('oj.accessToken', token); localStorage.setItem('oj.locale', 'zh-CN'); localStorage.setItem('oj.theme', 'dark') }, token)
  await context.route(/\/api\//, async route => {
    const request = route.request(), url = new URL(request.url())
    if (!url.pathname.startsWith('/api/')) return route.continue()
    const path = url.pathname.slice(4), method = request.method()
    let data = { items: [] }
    if (path === '/auth/recaptcha-policy') data = { deploymentEnabled: false, revision: { revisionNo: 1, enabled: {} }, catalog: [] }
    else if (path === '/auth/me') data = actor
    else if (path === '/auth/refresh') data = { user: actor, accessToken: token }
    else if (path === '/domains/0') data = { id: '0', name: 'HsOJ', kind: 'global' }
    else if (path === '/domains/0/me') data = { domainId: '0', userId: actor.id, role: 'super_admin', allowPermissions: [], denyPermissions: [] }
    else if (path === '/admin/users' && method === 'GET') {
      const q = url.searchParams.get('q') || '', page = Number(url.searchParams.get('page') || 1)
      reads.push({ q, page })
      if (q === 'slow') { slowStarted(); await slowResponse }
      const filtered = users.filter(user => (!q || `${user.displayName} ${user.email}`.toLowerCase().includes(q.toLowerCase())) &&
        (!url.searchParams.has('role') || user.role === url.searchParams.get('role')) &&
        (!url.searchParams.has('active') || user.isActive === (url.searchParams.get('active') === 'true')))
      data = { items: filtered.slice((page - 1) * 50, page * 50), total: filtered.length, page, pageSize: 50 }
    } else if (path.endsWith('/tags') && method === 'PUT') {
      const body = request.postDataJSON(), targetId = path.split('/')[3]
      const user = users.find(u => u.id === targetId)
      assert(user && body.reason.trim())
      writes.push({ path, body })
      user.tags = [...(body.tags || [])]
      data = { userId: user.id, tags: user.tags }
    } else if (path.endsWith('/password') && method === 'PATCH') {
      const body=request.postDataJSON();assert.equal(body.newPassword,'new-password-fixture');assert(body.reason.trim());writes.push({path,body});data={passwordChanged:true}
    } else if (path.startsWith('/admin/users/') && method === 'PATCH') {
      const body = request.postDataJSON(), user = users.find(user => path.endsWith(user.id))
      assert(user && user.id !== actor.id)
      assert(body.reason.trim())
      assert.notEqual(body.role !== undefined, body.isActive !== undefined, 'account actions must stay separate')
      writes.push({ path, body })
      Object.assign(user, body.role !== undefined ? { role: body.role } : { isActive: body.isActive })
      data = user
    } else if (path === '/admin/users/permissions' && method === 'POST') {
      const body = request.postDataJSON()
      writes.push({ path, body })
      data = { items: body.updates.map(update => {
        const user = users.find(user => user.id === update.userId)
        assert(user && user.id !== actor.id && user.role !== 'admin')
        const changed = new Set([...(update.clear || []), ...(update.allow || []), ...(update.deny || [])])
        user.allowPermissions = [...user.allowPermissions.filter(code => !changed.has(code)), ...(update.allow || [])]
        user.denyPermissions = [...user.denyPermissions.filter(code => !changed.has(code)), ...(update.deny || [])]
        return { userId: user.id, allowPermissions: user.allowPermissions, denyPermissions: user.denyPermissions }
      }) }
    }
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ data }) }).catch(error => { if (url.searchParams.get('q') !== 'slow') throw error })
  })
  const page = await context.newPage(), errors = []
  page.setDefaultTimeout(12000)
  page.setDefaultNavigationTimeout(12000)
  page.on('pageerror', error => errors.push(error.message))
  await page.goto(`${base}/admin/users`)
  const adminTabs = page.getByRole('navigation', { name: '管理后台导航' })
  await adminTabs.getByRole('link', { name: '用户管理' }).waitFor()
  const platformTab = adminTabs.getByRole('link', { name: '平台设置' })
  assert.equal(await platformTab.getAttribute('aria-current'), null)
  assert.equal((await platformTab.getAttribute('class') || '').includes('router-link-active'), false)
  await platformTab.click()
  await page.waitForURL('**/admin')
  assert.equal(await platformTab.getAttribute('aria-current'), 'page')
  assert((await platformTab.getAttribute('class') || '').includes('router-link-active'))
  await adminTabs.getByRole('link', { name: '用户管理' }).click()
  await page.waitForURL('**/admin/users')
  assert.equal(await page.locator('.admin-content h1').count(), 0, 'admin pages use the shared navigation title instead of large page headings')
  const shellPositions = await page.evaluate(() => {
    const nav = document.querySelector('.admin-tabs').getBoundingClientRect()
    const body = document.querySelector('.admin-content').getBoundingClientRect()
    return { navLeft: nav.left, bodyLeft: body.left, navWidth: nav.width, bodyWidth: body.width }
  })
  assert.equal(shellPositions.navLeft, shellPositions.bodyLeft, 'admin navigation and content share a left edge')
  assert.equal(shellPositions.navWidth, shellPositions.bodyWidth, 'admin navigation and content share a width')
  const panel = page.locator('.user-permission-management')
  const row = name => panel.getByRole('row').filter({ hasText: name }).last()
  const search = panel.getByRole('searchbox')
  await row('Reader').waitFor()
  assert.equal(
    await page.locator('.admin-users .user-permission-management').count(),
    1,
    'directory, filters and permissions must share one panel',
  )
  assert.equal(
    await panel.locator('.search-panel').count(),
    1,
    'the server search belongs inside the shared management panel',
  )
  assert.equal(await page.locator('.admin-user-grid').count(), 0)
  assert(await row('Reader').getByText(reader.email, { exact: true }).isVisible())
  assert(await row(actor.displayName).getByRole('button', { name: '封禁', exact: true }).isDisabled())
  const selfSelection = row(actor.displayName).getByRole('checkbox')
  assert(await selfSelection.evaluate(node => Boolean(node.closest('.n-checkbox--disabled'))))
  await selfSelection.click({ force: true })
  assert.equal(await selfSelection.getAttribute('aria-checked'), 'false')
  assert.equal(await row('Peer administrator').getByRole('button', { name: '调整权限', exact: true }).isDisabled(), false, 'platform admin can edit tags on peer admin')
  await row('Peer administrator').getByRole('button', { name: '调整权限', exact: true }).click()
  const peerDialog = page.locator('.permission-dialog')
  await peerDialog.waitFor()
  assert.equal(await peerDialog.locator('.permission-groups').count(), 0, 'peer admin adjust shows tags-only without permission groups')
  await peerDialog.locator('.user-tags-input-row input').fill('出题人')
  await peerDialog.locator('.user-tags-input-row button').click()
  await peerDialog.getByRole('button', { name: '应用变更', exact: true }).click()
  await peerDialog.waitFor({ state: 'hidden' })
  assert.equal(writes.filter(w => w.path.endsWith('/tags')).length, 1)
  writes.length = 0
  await row('Peer administrator').locator('.user-custom-tag', { hasText: '出题人' }).waitFor()

  // A cancelled group change cannot change the cell or send a write.
  await row('Reader').locator('.n-base-selection').click()
  await page.locator('.n-base-select-option').filter({ hasText: /^协管员$/ }).click()
  const accountDialog = page.locator('.admin-dialog')
  await accountDialog.waitFor()
  await accountDialog.getByRole('button', { name: '取消', exact: true }).click()
  await accountDialog.waitFor({ state: 'hidden' })
  assert.equal(await row('Reader').locator('.n-base-selection-label').innerText(), '普通用户')
  assert.equal(writes.length, 0)
  await row('Reader').getByRole('checkbox').click()
  await panel.getByRole('button', { name: '批量调整权限', exact: true }).click()
  const preview = page.locator('.permission-dialog')
  await preview.waitFor()
  assert.equal(await preview.locator('.permission-item-row').filter({ hasText: '全站查看' }).count(), 0, 'ordinary site users cannot receive site-wide view overrides')
  const sliderFor = text => preview.locator('.permission-item-row').filter({ has: page.locator('.permission-item-name', { hasText: text }) }).locator('.permission-tri-toggle')
  assert.equal(await sliderFor('创建').first().getAttribute('data-state'), 'default')
  assert.equal(await sliderFor('创建').first().getAttribute('data-unchanged'), 'true')
  assert(await sliderFor('创建').first().evaluate(el => el.classList.contains('pos-right')), 'default allow places knob right')
  await sliderFor('创建').first().click()
  assert.equal(await sliderFor('创建').first().getAttribute('data-state'), 'deny', 'Option B merges allow with allow-default: click toggles default(right) directly to deny(left)')
  assert.equal(await sliderFor('创建').first().getAttribute('data-unchanged'), 'false')
  await sliderFor('创建').first().locator('..').locator('.tri-reset-btn').click()
  assert.equal(await sliderFor('创建').first().getAttribute('data-state'), 'default', 'reset button reverts back to unchanged')
  assert.equal(await sliderFor('创建').first().getAttribute('data-unchanged'), 'true')
  assert.equal(await sliderFor('发帖').first().getAttribute('data-state'), 'default')
  assert(await sliderFor('发帖').first().evaluate(el => el.classList.contains('pos-left')), 'default deny places knob left')
  assert.equal(await sliderFor('创建').nth(1).getAttribute('data-state'), 'allow', 'explicit allow shows green right')
  assert.equal(await sliderFor('发布').first().getAttribute('data-state'), 'deny', 'explicit deny shows red left')
  await preview.getByRole('button', { name: '取消', exact: true }).click()
  await preview.waitFor({ state: 'hidden' })
  await row('Reader').getByRole('checkbox').click()
  await row('Reader').locator('.n-base-selection').click()
  await page.locator('.n-base-select-option').filter({ hasText: /^协管员$/ }).click()
  await accountDialog.getByRole('button', { name: '确定', exact: true }).click()
  assert.equal(await page.locator('.reason-panel:visible').count(), 0)
  await accountDialog.waitFor({ state: 'hidden' })
  await row('Reader').locator('.n-base-selection-label').filter({ hasText: /^协管员$/ }).waitFor()
  assert.equal(writes[0].body.role, 'moderator')
  assert(writes[0].body.reason.trim().length > 0)
  await row('Reader').locator('.n-base-selection').click()
  assert.equal(await page.locator('.n-base-select-menu:visible').getByText('管理员', { exact: true }).count(), 0, 'Administrator cannot be assigned')
  await page.keyboard.press('Escape')
  await row('Reader').getByRole('checkbox').click()
  await panel.getByRole('button', { name: '批量调整权限', exact: true }).click()
  const moderatorMatrix = page.locator('.permission-dialog')
  await moderatorMatrix.waitFor()
  const auditPermission = moderatorMatrix.locator('.admin-capabilities-card .permission-item-row').filter({ hasText: '查看审计日志' }).locator('.permission-tri-toggle')
  const siteProblemAdmin = moderatorMatrix.locator('.permission-item-row').filter({ hasText: '题目管理员' }).locator('.permission-tri-toggle')
  const siteContestAdmin = moderatorMatrix.locator('.permission-item-row').filter({ hasText: '比赛管理员' }).locator('.permission-tri-toggle')
  assert.equal(await siteProblemAdmin.count(), 1, 'problem administrator is independently grantable to a Moderator')
  assert.equal(await siteContestAdmin.count(), 1, 'contest administrator is independently grantable to a Moderator')
  await siteProblemAdmin.click()
  assert.equal(await siteProblemAdmin.getAttribute('data-state'), 'allow')
  await auditPermission.click()
  assert.equal(await auditPermission.getAttribute('data-state'), 'allow')
  const trashPermission = moderatorMatrix.locator('.admin-capabilities-card .permission-item-row').filter({ hasText: '管理回收站' }).locator('.permission-tri-toggle')
  await trashPermission.click()
  assert.equal(await trashPermission.getAttribute('data-state'), 'allow')
  await trashPermission.click()
  assert.equal(await trashPermission.getAttribute('data-state'), 'default', 'Option B merges deny with deny-default')
  await moderatorMatrix.getByRole('button', { name: '应用变更', exact: true }).click()
  await moderatorMatrix.waitFor({ state: 'hidden' })
  const moderatorPermissionWrite = writes.filter(write => write.path === '/admin/users/permissions').at(-1)
  assert.deepEqual(new Set(moderatorPermissionWrite.body.updates[0].allow), new Set(['admin.logs.view', 'problem.manage_all']))
  assert.deepEqual(moderatorPermissionWrite.body.updates[0].deny, [])
  await row('Reader').getByRole('button', { name: '封禁', exact: true }).click()
  await accountDialog.getByText('封禁会立即踢下线该用户的所有会话。', { exact: true }).waitFor()
  await accountDialog.getByRole('button', { name: '确定', exact: true }).click()
  const reasonAction = page.locator('.reason-panel')
  await reasonAction.waitFor()
  assert.equal(await reasonAction.locator('input').inputValue(), '')
  await reasonAction.locator('.reason-submit').click()
  assert.equal(writes.length, 2, 'blank reason must not submit for danger suspend')
  await reasonAction.locator('input').fill('Suspend this fixture account')
  await reasonAction.locator('.reason-submit').click()
  await accountDialog.waitFor({ state: 'hidden' })
  await row('Reader').getByRole('button', { name: '解封', exact: true }).waitFor()
  assert.equal(writes.find(write => write.path.endsWith(reader.id) && write.body.isActive !== undefined).body.isActive, false)
  await row('Reader').getByRole('button', { name: '解封', exact: true }).click()
  await accountDialog.getByRole('button', { name: '确定', exact: true }).click()
  await accountDialog.waitFor({ state: 'hidden' })

  await row('Reader').getByRole('button',{name:'修改密码',exact:true}).click()
  await accountDialog.getByLabel('新密码',{exact:true}).fill('new-password-fixture')
  await accountDialog.getByLabel('确认新密码',{exact:true}).fill('does-not-match')
  assert(await accountDialog.getByRole('button',{name:'确定',exact:true}).isDisabled())
  await accountDialog.getByRole('alert').filter({hasText:'两次输入的密码不一致'}).waitFor()
  await accountDialog.getByLabel('确认新密码',{exact:true}).fill('new-password-fixture')
  await accountDialog.getByRole('button',{name:'确定',exact:true}).click()
  assert.equal(await page.locator('.reason-panel:visible').count(), 0)
  await accountDialog.waitFor({state:'hidden'})
  assert.equal(writes.filter(write=>write.path.endsWith('/password')).length,1)

  // Reset is a prepared draft requiring confirmation, followed by a refreshed row.
  await row('Reader').getByRole('checkbox').click()
  await panel.getByRole('button', { name: '重置为默认权限', exact: true }).click()
  const matrix = page.locator('.permission-dialog')
  await matrix.waitFor()
  assert.equal(
    await matrix.locator('.permission-item-row').first().locator('.permission-tri-toggle').getAttribute('data-state'),
    'default',
  )
  assert.equal(
    await matrix.locator('.permission-item-row').nth(1).locator('.permission-tri-toggle').getAttribute('data-state'),
    'default',
  )
  assert.equal(await matrix.locator('.admin-capabilities-card .permission-item-row').filter({ hasText: '查看审计日志' }).locator('.permission-tri-toggle').getAttribute('data-state'), 'default')
  assert(await page.locator('.n-modal-mask').evaluate(node => getComputedStyle(node).backgroundColor.includes('0.6')))
  await sliderFor('发帖').first().click()
  await matrix.getByRole('button', { name: '应用变更', exact: true }).click()
  assert.equal(await page.locator('.reason-panel:visible').count(), 0)
  await matrix.waitFor({ state: 'hidden' })
  const reset = writes.filter(write => write.path === '/admin/users/permissions').at(-1)
  assert(reset.body.reason.trim().length > 0)
  assert(reset.body.updates[0].allow.includes('discussion.create'))
  assert.deepEqual(reset.body.updates.map(update => update.userId), [reader.id])
  assert.deepEqual(new Set(reset.body.updates[0].clear), new Set(['contest.create', 'blog.create', 'admin.logs.view', 'problem.manage_all']))
  assert(await panel.getByRole('button', { name: '批量调整权限', exact: true }).isDisabled())

  // Pagination and new results discard selections from rows no longer visible.
  await row('Reader').getByRole('checkbox').click()
  await panel.getByRole('button', { name: '下一页', exact: true }).click()
  await row('Directory user 53').waitFor()
  assert(await panel.getByRole('button', { name: '批量调整权限', exact: true }).isDisabled())
  await search.fill('Fresh')
  await row('Fresh result').waitFor()
  assert.deepEqual(reads.at(-1), { q: 'Fresh', page: 1 })
  await search.fill('slow')
  await slowReady
  const latestSearch = page.waitForResponse(response => new URL(response.url()).pathname === '/api/admin/users' && new URL(response.url()).searchParams.get('q') === 'Fresh')
  await search.fill('Fresh')
  await latestSearch
  await row('Fresh result').waitFor()
  releaseSlow()
  await page.waitForFunction(() => !document.querySelector('.n-data-table--loading'))
  assert.equal(await panel.locator('.permission-user-cell').count(), 1)
  assert(await row('Fresh result').isVisible())
  await search.fill('')
  await row('Reader').waitFor()
  await page.screenshot({ path: '/tmp/hsoj-unified-users-desktop.png', fullPage: true })
  await page.getByRole('button', { name: '切换明暗主题', exact: true }).click()
  await page.waitForFunction(() => document.documentElement.dataset.theme === 'light')
  await page.setViewportSize({ width: 390, height: 844 })
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'unified user panel overflows the viewport')
  assert(await page.evaluate(() => document.querySelector('.admin-tabs').scrollWidth >= document.querySelector('.admin-tabs').clientWidth), 'admin navigation remains horizontally scrollable on mobile')
  await page.screenshot({ path: '/tmp/hsoj-unified-users-mobile.png', fullPage: true })
  assert.deepEqual(errors, [])
  console.log('Unified users: one panel; email, groups, account status; cancel and confirmed changes; self/rank restrictions; batch reset, pagination, superseded searches and mobile layout passed')
} finally { releaseSlow(); await browser.close() }
