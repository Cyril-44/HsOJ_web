// Isolated API fixtures: validate ACL writes, conflicts and paged subject selection.
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { mkdir } from 'node:fs/promises'
const base = process.env.SMOKE_URL
assert(base)
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const rootId = '00000000-0000-0000-0000-000000000000'
const user = { id: id(1), displayName: '出题人', role: 'admin', isActive: true }
const token = `header.${Buffer.from(JSON.stringify({ sub: user.id, exp: 1999999999 })).toString('base64url')}.signature`
const bank = { id: id(2), slug: 'main', displayName: '主题库', isPrimary: true, isEnabled: true }
const revision = { id: id(3), revisionNo: 1, typeCode: 'traditional', typeConfig: {}, state: 'draft', branches: [{ branch: 'Default', language: 'zh-CN', title: '权限面板测试', statementMode: 'markdown', statement: 'Text' }] }
const problem = { id: id(4), slug: 'grants-fixture', ownerId: user.id, bank, bankId: bank.id, currentRevision: revision, currentRevisionId: revision.id, permissions: { edit: true, assignPermissions: true } }
const rule = (n, subjectKind, subjectId, permission, effect = 'allow', extra = {}) => ({ id: id(n), subjectKind, subjectId, permission, effect, expiresAt: null, domainRoles: [], ...extra })
let acl = [rule(101, 'domain', rootId, 'view'), rule(102, 'domain', rootId, 'edit'), rule(103, 'user', id(11), 'view'), rule(104, 'user', id(12), 'edit', 'deny'), rule(105, 'user', id(13), 'view', 'allow', { expiresAt: '2020-01-01T00:00:00Z' }), rule(106, 'domain', id(51), 'edit', 'allow', { domainRoles: ['admin'] })]
let aclVersion = 1, serial = 200, conflict = false, failWrite = false, failTeamSearch = true
const writes = [], reads = [], errors = []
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
    else if (path.startsWith('/domains/')) data = { id: path.split('/')[2], name: '算法团队', kind: 'team' }
    else if (path.startsWith('/users/') && path.endsWith('/profile')) data = { id: path.split('/')[2], displayName: `协作者 ${Number(path.split('/')[2].slice(-12))}` }
    else if (path === '/security/recaptcha-policy') data = { revision: { revisionNo: 1, enabled: { fixture: false } }, catalog: [{ id: 'fixture', group: 'read', action: 'read', version: 3, methods: ['GET'], pattern: '^/.*$', defaultEnabled: false }], groups: ['read'], deploymentEnabled: false }
    else if (path === '/problem-banks') data = { items: [bank] }
    else if (path === '/problem-types') data = { items: [{ code: 'traditional', displayName: '传统题', isEnabled: true }] }
    else if (path === '/languages') data = { items: [] }
    else if (path === '/problems/grants-fixture/editor') data = problem
    else if (path === '/problems/grants-fixture/acl') {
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
            acl = acl.filter(item => !(item.subjectKind === subject.kind && item.subjectId === subject.id && item.permission === permission && JSON.stringify(item.domainRoles) === JSON.stringify(subject.kind === 'domain' ? body.domainRoles || [] : [])))
            acl.push(rule(serial++, subject.kind, subject.id, permission, body.effect, { domainRoles: subject.kind === 'domain' ? body.domainRoles || [] : [], expiresAt: body.expiresAt || null }))
          }
        }
        aclVersion++
      }
      data = { revision: aclVersion, items: acl }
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
  const panel = page.locator('.problem-grants-panel'), tables = panel.locator('.grant-group'), scope = panel.getByRole('button', { name: '全站公开', exact: true })
  await tables.nth(1).getByText('算法团队', { exact: true }).waitFor()
  assert.equal(await panel.locator('.owner-summary strong').innerText(), user.displayName)
  assert.equal(await panel.locator('.owner-summary input, .owner-summary select').count(), 0)
  assert.equal(await scope.getAttribute('aria-pressed'), 'true')
  assert.equal(await tables.count(), 2)
  assert.equal(await panel.locator('.grants-form').count(), 0)
  assert.equal(reads.some(item => ['/teams', '/users', '/admin/users'].includes(item.path)), false, 'Search directories load only when the add panel is used')
  await tables.first().getByRole('checkbox', { name: '选择全部个人协作规则', exact: true }).check()
  assert.equal(await tables.first().locator('tbody input:checked').count(), 3)
  assert.equal(await tables.nth(1).locator('tbody input:checked').count(), 0, 'Table select-all must not cross into team rules')
  await tables.first().getByRole('checkbox', { name: '选择全部个人协作规则', exact: true }).uncheck()

  await scope.click()
  let dialog = page.getByRole('dialog', { name: '关闭全站可见', exact: true })
  await dialog.waitFor()
  await dialog.getByRole('button', { name: '取消', exact: true }).click()
  assert.equal(await scope.getAttribute('aria-pressed'), 'true')
  assert.equal(writes.length, 0)
  await scope.click()
  await dialog.locator('input').fill('关闭公开并保留协作')
  await dialog.getByRole('button', { name: '确定', exact: true }).click()
  await dialog.waitFor({ state: 'hidden' })
  assert.deepEqual(writes[0].revokeIds.sort(), [id(101), id(102)])
  assert.equal(writes.length, 1, 'Turning off must revoke both sitewide grants in one request')
  assert.equal(acl.length, 4)
  assert(acl.some(item => item.id === id(104) && item.effect === 'deny'))
  assert.equal(await scope.getAttribute('aria-pressed'), 'false')

  conflict = true
  await scope.click()
  dialog = page.getByRole('dialog', { name: '开启全站可见', exact: true })
  await dialog.locator('input').fill('公开查看权限')
  await dialog.getByRole('button', { name: '确定', exact: true }).click()
  await dialog.getByRole('alert').waitFor()
  assert.equal(await dialog.locator('input').inputValue(), '公开查看权限')
  await dialog.getByRole('button', { name: '重新加载规则', exact: true }).click()
  await dialog.getByRole('alert').waitFor({ state: 'hidden' })
  await dialog.getByRole('button', { name: '确定', exact: true }).click()
  await dialog.waitFor({ state: 'hidden' })
  assert.equal(await scope.getAttribute('aria-pressed'), 'true')
  assert.deepEqual(writes.at(-1).subjects, [{ kind: 'domain', id: rootId }])
  assert.deepEqual(writes.at(-1).permissions, ['view'])
  assert.equal(writes.at(-1).effect, 'allow')
  assert.equal(acl.filter(item => item.subjectId === rootId).length, 1)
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
  await panel.locator('.rule-target-row select').selectOption('domain')
  search = panel.getByRole('searchbox', { name: '搜索团队名称', exact: true })
  await search.focus()
  await search.fill('Review')
  await panel.locator('.subject-results [role=alert]').waitFor()
  await panel.locator('.subject-results').getByRole('button', { name: '重试', exact: true }).click()
  await panel.locator('.subject-option').filter({ hasText: 'Review team' }).locator('input').check()
  assert((await panel.locator('.target-summary').innerText()).includes('2 位用户、1 个团队'))
  await panel.locator('input[value=edit]').check()
  await panel.locator('.domain-role-field .n-base-selection').click()
  await page.locator('.n-base-select-option').getByText('普通成员', { exact: true }).click()
  await page.keyboard.press('Escape')
  await panel.locator('.reason-field input').fill('个人和团队批量协作')
  failWrite = true
  await panel.locator('.grants-form button[type=submit]').click()
  await panel.locator(':scope > [role=alert]').waitFor()
  assert.equal(await panel.locator('.reason-field input').inputValue(), '个人和团队批量协作')
  await panel.locator('.grants-form button[type=submit]').click()
  await panel.locator('.grants-form').waitFor({ state: 'hidden' })
  assert.deepEqual(writes.at(-1).subjects, [{ kind: 'user', id: id(14) }, { kind: 'user', id: id(24) }, { kind: 'domain', id: id(52) }])
  assert.deepEqual(writes.at(-1).permissions, ['view', 'edit'])
  assert.deepEqual(writes.at(-1).domainRoles, ['member'])
  assert(reads.filter(item => item.path === '/admin/users' && item.query.q === 'fresh').every(item => item.query.page === '1'))
  await tables.first().locator('tbody tr').filter({ hasText: '协作者 11' }).getByRole('button', { name: '撤销 协作者 11 的规则', exact: true }).click()
  dialog = page.getByRole('dialog', { name: '撤销所选（1）', exact: true })
  await dialog.locator('input').fill('结束个人协作')
  await dialog.getByRole('button', { name: '确定', exact: true }).click()
  await dialog.waitFor({ state: 'hidden' })
  assert.deepEqual(writes.at(-1).revokeIds, [id(103)])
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
  assert.deepEqual(errors, [])
  console.log('Problem grants: immutable owner; separate individual/team tables and selection; lazy paged search; stale response isolation; bulk mixed subjects; failures preserve drafts; one-batch sitewide changes preserve denials; 409 retains reason and retries against current ACL; confirmed revocation; dark/mobile layout')
} finally { releaseOld(); await browser.close() }
