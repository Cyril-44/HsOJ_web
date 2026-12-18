// Isolated API fixtures: validate ACL writes, conflicts and paged subject selection.
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { mkdir } from 'node:fs/promises'
const base = process.env.SMOKE_URL
assert(base)
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const user = { id: id(1), displayName: '出题人', role: 'admin', isActive: true }
const token = `header.${Buffer.from(JSON.stringify({ sub: user.id, exp: 1999999999 })).toString('base64url')}.signature`
const bank = { id: id(2), slug: 'main', displayName: '主题库', isPrimary: true, isEnabled: true }
const revision = { id: id(3), revisionNo: 1, typeCode: 'traditional', typeConfig: {}, state: 'draft', branches: [{ branch: 'Default', language: 'zh-CN', title: '权限面板测试', statementMode: 'markdown', statement: 'Text' }] }
const problem = { id: id(4), slug: 'grants-fixture', ownerId: user.id, bank, bankId: bank.id, currentRevision: revision, currentRevisionId: revision.id, permissions: { edit: true, assignPermissions: true } }
const rule = (n, subjectKind, subjectId, permission, effect = 'allow', extra = {}) => ({ id: id(n), subjectKind, ...(subjectId ? { subjectId } : {}), permission, effect, expiresAt: null, teamRoles: [], ...extra })
let acl = [rule(101, 'sitewide', undefined, 'view'), rule(102, 'sitewide', undefined, 'edit'), rule(103, 'user', id(11), 'view'), rule(104, 'user', id(12), 'edit', 'deny'), rule(105, 'user', id(13), 'view', 'allow', { expiresAt: '2020-01-01T00:00:00Z' }), rule(106, 'team', id(51), 'edit', 'allow', { teamRoles: ['admin'] })]
let aclVersion = 1, serial = 200, conflict = false, failWrite = false, failTeamSearch = true, testdataDownloadsEnabled = false
const transfers = [], writes = [], settingsWrites = [], reads = [], errors = []
let startOld, releaseOld
const oldStarted = new Promise(resolve => { startOld = resolve })
const oldGate = new Promise(resolve => { releaseOld = resolve })
const browser = await chromium.launch({ headless: true })
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
  await context.addInitScript(token => { localStorage.setItem('oj.accessToken', token); localStorage.setItem('oj.locale', 'zh-CN'); localStorage.setItem('oj.theme', 'dark') }, token)
  await context.route(/\/api\//, async route => {
    const request = route.request(), url = new URL(request.url()), path = url.pathname.slice(4), method = request.method()
    if (!url.pathname.startsWith('/api/')) return route.continue()
    reads.push({ path, method, query: Object.fromEntries(url.searchParams) })
    const fail = (status, code) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify({ error: { code } }) })
    let data = { items: [] }
    if (path === '/auth/me') data = user
    else if (path === '/domains/0') data = { id: '0', name: 'HsOJ', kind: 'root' }
    else if (path.startsWith('/teams/')) data = { id: path.split('/')[2], name: '算法团队', kind: 'team' }
    else if (path.startsWith('/users/') && path.endsWith('/profile')) data = { id: path.split('/')[2], displayName: `协作者 ${Number(path.split('/')[2].slice(-12))}` }
    else if (path === '/auth/recaptcha-policy') data = { revision: { revisionNo: 1, enabled: { fixture: false } }, catalog: [{ operationId: 'fixture', family: 'read', method: 'GET', path: '/problems/{slug}', captcha: { version: 3, action: 'read', defaultEnabled: false, availability: 'enabled' } }], groups: ['read'], deploymentEnabled: false }
    else if (path === '/problems/catalog/banks') data = { items: [bank] }
    else if (path === '/problems/catalog/types') data = { items: [{ code: 'traditional', displayName: '传统题', isEnabled: true }] }
    else if (path === '/problems/catalog/languages') data = { items: [] }
    else if (path === '/problems/grants-fixture/editor') data = problem
    else if (path === '/problems/grants-fixture/owner' && method === 'PATCH') {
      const body = request.postDataJSON()
      assert(request.headers()['idempotency-key'])
      assert.equal(body.expectedProblemId, problem.id)
      assert.equal(body.expectedOwnerId, problem.ownerId)
      assert.equal(body.expectedRevision, aclVersion)
      assert.equal(body.newOwnerId, id(15))
      assert.ok(body.reason.trim())
      transfers.push(body)
      if (transfers.length === 1) { aclVersion++; return fail(409, 'revision_conflict') }
      data = { revision: ++aclVersion, items: acl, testdataDownloadsEnabled, previousOwnerId: problem.ownerId, newOwnerId: body.newOwnerId }
      problem.ownerId = body.newOwnerId
    }
    else if (path === '/problems/grants-fixture/acl/settings' && method === 'PATCH') {
      const body = request.postDataJSON()
      settingsWrites.push(body)
      assert.equal(body.expectedRevision, aclVersion)
      assert.equal(body.testdataDownloadsEnabled, true)
      assert.equal(body.reason, '开启测试数据下载')
      testdataDownloadsEnabled = body.testdataDownloadsEnabled
      aclVersion++
      data = { revision: aclVersion, items: acl, testdataDownloadsEnabled }
    } else if (path === '/problems/grants-fixture/acl') {
      if (method === 'POST') {
        const body = request.postDataJSON()
        writes.push(body)
        assert.equal(body.expectedRevision, aclVersion)
        if (conflict) { conflict = false; aclVersion++; return fail(409, 'revision_conflict') }
        if (failWrite) { failWrite = false; return fail(503, 'service_unavailable') }
        if (body.revokeIds) {
          assert(!body.subjects && !body.permissions, 'Revocation must be a single independent batch')
          acl = acl.filter(item => !body.revokeIds.includes(item.id))
        } else {
          for (const subject of body.subjects) for (const permission of body.permissions) {
            acl = acl.filter(item => !(item.subjectKind === subject.kind && item.subjectId === subject.id && item.permission === permission && JSON.stringify(item.teamRoles) === JSON.stringify(subject.kind === 'team' ? body.teamRoles || [] : [])))
            acl.push(rule(serial++, subject.kind, subject.id, permission, body.effect, { teamRoles: subject.kind === 'team' ? body.teamRoles || [] : [], expiresAt: body.expiresAt || null }))
          }
        }
        aclVersion++
      }
      data = { revision: aclVersion, items: acl, testdataDownloadsEnabled }
    } else if (path === '/admin/users' && url.searchParams.get('active') === 'true') {
      data = { items: [user, ...[14, 15].map(n => ({ id: id(n), displayName: '协作者 ' + n }))], total: 3 }
    } else if (path === '/admin/users' || path === '/users') {
      const q = url.searchParams.get('q') || '', page = Number(url.searchParams.get('page') || 1), size = Number(url.searchParams.get('pageSize'))
      assert.equal(size, 10)
      if (q === 'old') { startOld(); await oldGate; data = { items: [{ id: id(99), displayName: '过期搜索结果' }], total: 1 } }
      else if (q === 'fresh') data = { items: [{ id: id(14), displayName: '候选用户 14' }], total: 1 }
      else data = { items: Array.from({ length: Math.min(size, 21 - (page - 1) * size) }, (_, i) => ({ id: id(14 + (page - 1) * size + i), displayName: `候选用户 ${14 + (page - 1) * size + i}` })), total: 21 }
    } else if (path === '/teams') {
      assert.equal(url.searchParams.get('pageSize'), '10')
      if (url.searchParams.get('q') === 'Review' && failTeamSearch) { failTeamSearch = false; return fail(503, 'service_unavailable') }
      data = { items: [{ id: id(52), name: 'Review team' }], total: 1 }
    }
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ data }) })
  })
  const page = await context.newPage()
  page.setDefaultTimeout(12000)
  page.on('pageerror', error => errors.push(error.message))
  await page.goto(`${base}/problems/grants-fixture/edit?tab=grants`)
  const panel = page.locator('.problem-grants-panel'), tables = panel.locator('.grant-group'), scope = panel.locator('button.sitewide-button').first()
  await tables.nth(1).getByText('算法团队', { exact: true }).waitFor()
  assert.equal(await scope.innerText(), '停用全站访问')
  assert.equal(await panel.locator('.owner-summary strong').innerText(), user.displayName)
  assert.equal(await panel.locator('.transfer-toggle').count(), 0, 'Other administrators have no transfer button')
  assert.equal(await panel.locator('.owner-summary input, .owner-summary select').count(), 0)
  assert.equal(await scope.evaluate(button => button.classList.contains('sitewide-enabled')), true)
  assert.equal(await scope.getAttribute('aria-pressed'), 'true')
  const testdataButton = panel.getByRole('button', { name: '开启测试数据下载', exact: true })
  assert.equal(await testdataButton.innerText(), '开启测试数据下载')
  const scopeBounds = await scope.boundingBox(), testdataBounds = await testdataButton.boundingBox()
  assert(scopeBounds && testdataBounds)
  assert.equal(testdataBounds.y, scopeBounds.y)
  assert.equal(testdataBounds.height, scopeBounds.height)
  assert.equal(await panel.getByText(/允许已授权的查看者下载测试数据|需要同时拥有题目和提交记录的查看权限/).count(), 0)
  const settingMutation = page.waitForResponse(response => new URL(response.url()).pathname.endsWith('/acl/settings') && response.request().method() === 'PATCH')
  await testdataButton.click()
  assert.equal(await page.locator('.reason-panel:visible').count(), 0)
  await settingMutation
  assert.equal(settingsWrites.length, 1)
  assert(settingsWrites[0].reason.trim().length > 0)
  assert.equal(testdataDownloadsEnabled, true)
  await panel.getByRole('button', { name: /关闭测试数据下载$/, pressed: true }).waitFor()
  assert.equal(await tables.count(), 2)
  assert.equal(await panel.locator('.grants-form').count(), 0)
  assert.equal(reads.some(item => ['/teams', '/users', '/admin/users'].includes(item.path)), false, 'Search directories load only when the add panel is used')
  await tables.first().getByRole('checkbox', { name: '选择全部个人协作规则', exact: true }).check()
  assert.equal(await tables.first().locator('tbody input:checked').count(), 3)
  assert.equal(await tables.nth(1).locator('tbody input:checked').count(), 0, 'Table select-all must not cross into team rules')
  await tables.first().getByRole('checkbox', { name: '选择全部个人协作规则', exact: true }).uncheck()

  const scopeMutation = page.waitForResponse(response => new URL(response.url()).pathname.endsWith('/acl') && response.request().method() === 'POST')
  await scope.click()
  assert.equal(await page.locator('.reason-panel:visible').count(), 0)
  await scopeMutation
  assert.deepEqual(writes[0].revokeIds.sort(), [id(101), id(102)])
  assert(writes[0].reason.trim().length > 0)
  assert.equal(writes.length, 1, 'Turning off must revoke both sitewide grants in one request')
  assert.equal(acl.length, 4)
  assert(acl.some(item => item.id === id(104) && item.effect === 'deny'))
  assert.equal(await scope.evaluate(button => button.classList.contains('sitewide-enabled')), false)
  assert.equal(await scope.getByText('启用全站访问').count(), 1)

  conflict = true
  await scope.click()
  const pendingAction = panel.locator('.pending-access-action')
  await pendingAction.getByRole('alert').waitFor()
  assert(writes.at(-1).reason.trim().length > 0)
  const conflictedWriteCount = writes.length
  await pendingAction.getByRole('button', { name: '重新加载规则', exact: true }).click()
  await pendingAction.getByRole('alert').waitFor({ state: 'detached' })
  assert.equal(writes.length, conflictedWriteCount, 'refresh does not auto-apply the pending action')
  const retriedMutation = page.waitForResponse(response => new URL(response.url()).pathname.endsWith('/acl') && response.request().method() === 'POST')
  await pendingAction.getByRole('button', { name: '重试', exact: true }).click()
  await retriedMutation
  assert.equal(await scope.evaluate(button => button.classList.contains('sitewide-enabled')), true)
  assert.deepEqual(writes.at(-1).subjects, [{ kind: 'sitewide' }])
  assert.deepEqual(writes.at(-1).permissions, ['view'])
  assert.equal(writes.at(-1).effect, 'allow')
  assert.equal(acl.filter(item => item.subjectKind === 'sitewide').length, 1)
  assert(acl.some(item => item.id === id(104)), 'Global controls must retain individual denials')

  await panel.getByRole('button', { name: '添加权限规则', exact: true }).click()
  let search = panel.getByRole('searchbox', { name: '搜索用户名称', exact: true })
  await search.focus()
  await panel.locator('.subject-option').first().waitFor()
  assert.equal(await panel.locator('.subject-option').count(), 10)
  await panel.locator('.subject-option').filter({ hasText: '候选用户 14' }).locator('input').check()
  await panel.locator('.subject-results .page-btn').getByText('2', { exact: true }).click()
  await panel.locator('.subject-option').filter({ hasText: '候选用户 24' }).locator('input').check()
  await search.fill('old')
  await oldStarted
  await search.fill('fresh')
  await panel.locator('.subject-option').filter({ hasText: '候选用户 14' }).waitFor()
  const stale = page.waitForResponse(response => new URL(response.url()).searchParams.get('q') === 'old')
  releaseOld()
  await stale
  assert.equal(await panel.getByText('过期搜索结果', { exact: true }).count(), 0)
  await panel.locator('.rule-target-row select').selectOption('team')
  search = panel.getByRole('searchbox', { name: '搜索团队名称', exact: true })
  await search.focus()
  await search.fill('Review')
  await panel.locator('.subject-results [role=alert]').waitFor()
  await panel.locator('.subject-results').getByRole('button', { name: '重试', exact: true }).click()
  await panel.locator('.subject-option').filter({ hasText: 'Review team' }).locator('input').check()
  assert((await panel.locator('.target-summary').innerText()).includes('2 位用户、1 个团队'))
  await panel.locator('.permission-pill').filter({ hasText: '编辑' }).click()
  await panel.locator('.team-role-field .n-base-selection').click()
  await page.locator('.n-base-select-option').getByText('普通成员', { exact: true }).click()
  await page.keyboard.press('Escape')
  failWrite = true
  await panel.getByRole('button', { name: '应用变更', exact: true }).click()
  await panel.locator(':scope > [role=alert]').waitFor()
  assert(writes.at(-1).reason.trim().length > 0)
  await panel.getByRole('button', { name: '应用变更', exact: true }).click()
  await panel.locator('.grants-form').waitFor({ state: 'hidden' })
  assert.deepEqual(writes.at(-1).subjects, [{ kind: 'user', id: id(14) }, { kind: 'user', id: id(24) }, { kind: 'team', id: id(52) }])
  assert.deepEqual(writes.at(-1).permissions, ['view', 'edit'])
  assert.deepEqual(writes.at(-1).teamRoles, ['member'])
  assert(reads.filter(item => item.path === '/admin/users' && item.query.q === 'fresh').every(item => item.query.page === '1'))
  const revokeButton = tables.first().locator('tbody tr').filter({ hasText: '协作者 11' }).getByRole('button', { name: '撤销', exact: true })
  const writesBeforeCancel = writes.length
  await revokeButton.click()
  const reasonPopover = page.locator('.reason-panel')
  await reasonPopover.waitFor()
  await reasonPopover.getByRole('button', { name: '取消', exact: true }).click()
  await reasonPopover.waitFor({ state: 'hidden' })
  assert.equal(writes.length, writesBeforeCancel, 'cancelling danger revoke leaves ACL unchanged')
  await revokeButton.click()
  await reasonPopover.locator('input').fill('结束个人协作')
  const revokeMutation = page.waitForResponse(response => new URL(response.url()).pathname.endsWith('/acl') && response.request().method() === 'POST')
  await reasonPopover.locator('input').press('Enter')
  await revokeMutation
  assert.deepEqual(writes.at(-1).revokeIds, [id(103)])
  assert.equal(writes.at(-1).reason, '结束个人协作')
  assert(!acl.some(item => item.id === id(103)))

  const captureDir = process.env.GRANTS_SCREENSHOT_DIR || '/tmp/hsoj-grants-captures'
  await mkdir(captureDir, { recursive: true })
  await page.locator('.notification-close').evaluateAll(buttons => buttons.forEach(button => button.click()))
  await page.waitForTimeout(250)
  await page.evaluate(() => window.scrollTo(0, 0))
  await page.screenshot({ path: `${captureDir}/grants-dark.png`, fullPage: true })
  await panel.getByRole('button', { name: '添加权限规则', exact: true }).click()
  await panel.getByRole('searchbox', { name: '搜索团队名称', exact: true }).focus()
  await panel.locator('.subject-option').first().waitFor()
  await page.screenshot({ path: `${captureDir}/grants-adding-dark.png`, fullPage: true })
  await page.getByRole('button', { name: '切换明暗主题', exact: true }).click()
  await page.waitForTimeout(300)
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'light')
  await page.screenshot({ path: `${captureDir}/grants-light.png`, fullPage: true })
  await page.setViewportSize({ width: 390, height: 844 })
  const box = await panel.boundingBox()
  assert(box.x + box.width <= 390, 'Tables and selectors must scroll inside the panel on narrow screens')
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Rules must not create document-level horizontal scrolling')
  await page.evaluate(() => window.scrollTo(0, 0))
  await page.screenshot({ path: `${captureDir}/grants-mobile.png`, fullPage: true })
  user.role = 'user'
  const beforePublicSearch = reads.length
  await page.reload()
  await panel.getByRole('button', { name: '添加权限规则', exact: true }).click()
  await panel.getByRole('searchbox', { name: '搜索用户名称', exact: true }).focus()
  await panel.locator('.subject-option').first().waitFor()
  assert(reads.slice(beforePublicSearch).some(item => item.path === '/users'), 'A non-admin owner must use the ordinary user directory')
  assert(!reads.slice(beforePublicSearch).some(item => item.path === '/admin/users'))
  assert.equal(await panel.locator('.transfer-toggle').count(), 0, 'Authors have no transfer button')
  user.role = 'admin'
  user.isSiteOwner = true
  await page.reload()
  await panel.locator('.transfer-toggle').click()
  const form = panel.locator('.owner-transfer')
  await form.getByRole('searchbox').focus()
  const options = form.locator('.subject-option')
  await options.last().waitFor()
  assert(await options.first().getByRole('radio').isDisabled())
  await options.nth(1).click()
  await form.getByRole('searchbox').focus()
  await options.nth(2).click()
  assert.equal(await form.locator('.subject-chips button').count(), 1)
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  const transfer = form.getByRole('button', { name: '转移所有权', exact: true })
  await transfer.click()
  const confirm = page.locator('.confirm-popover')
  await confirm.getByText(/协作者 15/).waitFor()
  await confirm.locator('.cancel').click()
  assert.equal(transfers.length, 0)
  await transfer.click()
  await confirm.locator('.confirm').click()
  const alert = panel.locator(':scope > [role=alert]')
  await alert.waitFor()
  assert.equal(await panel.locator('.owner-summary strong').innerText(), user.displayName)
  await alert.getByRole('button').click()
  await alert.waitFor({ state: 'hidden' })
  await transfer.click()
  await confirm.locator('.confirm').click()
  await form.waitFor({ state: 'hidden' })
  assert.equal(transfers.length, 2)
  await panel.locator('.owner-summary strong').filter({ hasText: '协作者 15' }).waitFor()
  await page.setViewportSize({ width: 1440, height: 1000 })
  await page.screenshot({ path: `${captureDir}/grants-transferred.png`, fullPage: true })
  assert.deepEqual(errors, [])
  console.log('Problem grants: Site Owner only transfer, confirmation and revision conflicts; separate individual/team tables and selection; lazy paged search; stale response isolation; bulk mixed subjects; failures preserve drafts; one-batch sitewide changes preserve denials; 409 preserves intent through explicit refresh and retry; anchored reason confirmation; dark/mobile layout')
} finally { releaseOld(); await browser.close() }
