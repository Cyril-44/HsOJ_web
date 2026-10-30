// Exercise editor, modal and bulk-permission behavior with local API fixtures.
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
const base = process.env.SMOKE_URL
assert(base)
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const user = { id: id(1), email: 'editor@example.com', displayName: 'Author', role: 'admin', isActive: true, preferredLocale: 'zh-CN' }
const target = { id: id(2), email: 'reader@example.com', displayName: 'Reader', role: 'user', isActive: true, createdAt: new Date().toISOString(), allowPermissions: ['contest.create'], denyPermissions: ['blog.create'] }
const team = { id: id(3), name: 'Review team', kind: 'team', isPublic: true }
const token = [Buffer.from('{"alg":"HS256"}').toString('base64url'), Buffer.from(JSON.stringify({ sub: user.id, exp: Math.floor(Date.now()/1000)+3600 })).toString('base64url'), 'signature'].join('.')
const revision = { id: id(4), revisionNo: 1, typeCode: 'interactive', typeConfig: { interactor: { text: 'int main() {}' } }, timeLimitMs: 1000, memoryLimitKb: 262144, state: 'draft', branches: [{ branch: 'Default', language: 'zh-CN', title: 'Editor fixture', statementMode: 'markdown', statement: 'Text' }] }
const bank = { id: id(5), name: 'Main', isEnabled: true, isPrimary: true }
let canAssign = true
const problem = () => ({ id: id(6), slug: 'editor-fixture', bankId: bank.id, bank, ownerId: user.id, currentRevisionId: revision.id, currentRevision: revision, revisions: [revision], grants: [], permissions: { edit: true, assignPermissions: canAssign }, tags: [], difficulty: 0 })
let draft = { version: 1, typeCode: 'interactive', subtaskMode: true, groups: [{ name: 'one', ordinal: 1, score: 50, scoringType: 'sum', cases: Array.from({ length: 3 }, () => ({ type: 'interactive' })) }, { name: 'two', ordinal: 2, score: 50, scoringType: 'sum', cases: Array.from({ length: 2 }, () => ({ type: 'interactive' })) }, { name: 'empty', ordinal: 3, score: 0, scoringType: 'sum', cases: [] }], reason: 'fixture' }
const artifact = (preview, extra = {}) => ({ preview, truncated: false, fileId: id(20), ...extra })
let result = { id: id(8), revisionNo: 2, trigger: 'submit', status: 'done', verdict: 'accepted', verdictCode: 'accepted', score: 100, totalTimeMs: 10, peakMemoryKb: 100, createdAt: new Date().toISOString(), finishedAt: new Date().toISOString(), cases: [{ caseId: id(9), caseNo: 1, status: 'done', verdict: 'accepted', score: 100, timeMs: 10, memoryKb: 100, exitCode: 0, artifacts: { input: { fileId: id(21), truncated: false }, answer: { fileId: id(22), truncated: false }, stageAOutput: artifact('A transfer', { captureTruncated: true }), output: artifact('B final'), stderr: artifact('Contestant diagnostic'), checkerOutput: artifact('Checker accepted') } }] }
const oldResult = { ...result, id: id(10), revisionNo: 1, status: 'failed', verdict: 'compile_error', verdictCode: 'compile_error', message: 'Historical compiler diagnostic', compileOutput: artifact('Historical compile log'), cases: [] }
const writes = []
const requests=[]
let aclVersion = 25
let aclConflict = true
const aclEntry = number => ({ id: id(500 + number), revision: number, changedBy: user.id, createdAt: new Date().toISOString(), reason: `ACL snapshot ${number}`, items: [{ id: id(600 + number), subjectKind: 'domain', subjectId: team.id, domainRoles:['admin'], permission:'edit', effect:'allow' }] })
let heldTagSearch
let releaseTagSearch
const browser = await chromium.launch({ headless: true })
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1100 } })
  await context.route(/\/api\//, async route => {
    const request = route.request()
    const pathname = new URL(request.url()).pathname
    if (!pathname.startsWith('/api/')) return route.continue()
    const path = pathname.replace(/^\/api/, '')
    requests.push(path)
    const method = request.method()
    if (!['GET', 'HEAD'].includes(method) && path !== '/auth/refresh') writes.push({ path, body: request.postDataJSON() })
    let data = { items: [] }
    if (path === '/auth/me') data = user
    else if (path === '/auth/refresh') data = { user, accessToken: token }
    else if (path === '/problem-banks') data = { items: [bank] }
    else if (path === '/problem-types') data = { items: ['traditional','interactive','communication'].map(code => ({ code, displayName: code, isEnabled: true })) }
    else if (path === '/tags') {
      const query = (new URL(request.url()).searchParams.get('q') || '').toLowerCase()
      let names = ['动态规划', '动态规划优化', '图论', 'DP'].filter(name => name.toLowerCase().includes(query))
      if (heldTagSearch?.query === query) {
        const held = heldTagSearch
        heldTagSearch = undefined
        held.started()
        await held.wait
        names = ['动态规划旧记录']
      }
      data = { items: names.map(name => ({ name })) }
    }
    else if (path === '/problems/editor-fixture/editor' && method === 'GET') data = problem()
    else if (path === '/problems/editor-fixture/editor' && method === 'PATCH') { const body = request.postDataJSON(); if (body.testdata) draft = { ...draft, ...body.testdata }; revision.revisionNo++; draft.version = revision.revisionNo; data = { version: revision.revisionNo, revisionId: id(100 + revision.revisionNo), publishedRevisionId: id(4), updatedAt: new Date().toISOString() } }
    else if (path === '/problems/editor-fixture/acl') { if (method === 'POST') aclVersion++; data = { revision: aclVersion, items: [] } }
    else if (path === '/problems/editor-fixture/acl/history') { const page = Number(new URL(request.url()).searchParams.get('page') || 1); data = { items: Array.from({length:aclVersion}, (_,i)=>aclEntry(aclVersion-i)).slice((page-1)*20,page*20), page, pageSize:20, total:aclVersion } }
    else if (path.startsWith('/problems/editor-fixture/acl/history/') && path.endsWith('/restore')) {
      assert.equal(request.postDataJSON().expectedRevision,aclVersion)
      if (aclConflict) { aclConflict=false; aclVersion++; return route.fulfill({status:409,contentType:'application/json',body:JSON.stringify({error:{code:'revision_conflict'}})}) }
      data=aclEntry(++aclVersion)
    }
    else if (path.startsWith('/problems/editor-fixture/acl/history/')) data=aclEntry(Number(path.split('/').at(-1).slice(-12))-500)
    else if (path === '/problems/editor-fixture/editor/testdata') data = draft
    else if (path === '/users') data = { items: [target] }
    else if (path === '/teams') data = { items: [team] }
    else if (path === '/admin/users') data = { items: [target], total: 1, page: 1, pageSize: 50 }
    else if (path === `/submissions/${id(7)}`) data = { id: id(7), userId: user.id, problemSlug: 'editor-fixture', language: 'cpp/17', currentRevision: result, revisions: [result, oldResult], sourceAvailable: false, codePermission: 'owner' }
    else if (path === '/domains/0') data = { id: '0', name: 'HsOJ', kind: 'root' }
    else if (path === '/domains/0/me') data = { domainId: '0', userId: user.id, isMember: true, role: 'owner', allowPermissions: [], denyPermissions: [], globalAllowPermissions: [], globalDenyPermissions: [] }
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data }) })
  })
  await context.addInitScript(token => { localStorage.setItem('oj.accessToken', token); localStorage.setItem('oj.locale', 'zh-CN'); localStorage.setItem('oj.theme', 'dark') }, token)
  const page = await context.newPage()
  page.setDefaultTimeout(10000)
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  await page.goto(`${base}/problems/editor-fixture/edit`)
  const tabs = page.locator('.editor-tabs [role=tab]')
  console.log('Editor configuration')
  try { await tabs.nth(1).click() } catch(e) { console.error({ requests, errors, body: (await page.locator('body').innerText()).slice(0,3000), url: page.url() }); throw e }
  const languages = page.locator('.language-settings')
  await languages.waitFor()
  assert.equal(await languages.evaluate(node => node.open), false)
  await languages.locator('summary').click()
  assert.equal(await languages.evaluate(node => node.open), true)
  await languages.locator('summary').click()

  console.log('Tag creation and suggestions')
  const tagInput = page.locator('.tag-input')
  const tagField = tagInput.getByRole('combobox')
  const tagOptions = tagInput.getByRole('option')
  const selectedTags = () => tagInput.locator('.tag-chip').evaluateAll(chips => chips.map(chip => chip.textContent.replace(/×\s*$/, '').trim()))
  const clearTags = async () => {
    while (await tagInput.locator('.tag-chip-remove').count()) await tagInput.locator('.tag-chip-remove').last().click()
    await tagField.fill('')
  }
  await tagField.fill('动态')
  await tagOptions.filter({ hasText: '动态规划优化' }).waitFor()
  assert.equal(await tagOptions.first().getAttribute('aria-selected'), 'true')
  assert.equal(await tagOptions.first().locator('.tag-option-name').innerText(), '创建新标签「动态」')
  assert.equal(await tagOptions.first().locator('kbd').innerText(), 'Enter ↵')
  await tagField.press('Enter')
  assert.deepEqual(await selectedTags(), ['动态'], 'Enter must create the typed tag instead of selecting a fuzzy match')
  await clearTags()

  await tagField.fill('动态规划')
  await tagOptions.filter({ hasText: '动态规划优化' }).waitFor()
  assert.equal(await tagInput.locator('.tag-option-create').count(), 0, 'an exact match must reuse the existing tag')
  await tagField.press('Enter')
  assert.deepEqual(await selectedTags(), ['动态规划'])
  await tagField.fill('动态规划')
  await tagOptions.filter({ hasText: '动态规划优化' }).waitFor()
  await tagField.press('Enter')
  assert.deepEqual(await selectedTags(), ['动态规划'], 'an already selected tag must not add a duplicate or a fuzzy match')
  await clearTags()

  await tagField.fill('dp')
  await tagInput.locator('.tag-option-name').getByText('DP', { exact: true }).waitFor()
  assert.equal(await tagInput.locator('.tag-option-create').count(), 0)
  await tagField.press('Enter')
  assert.deepEqual(await selectedTags(), ['DP'], 'exact matching is case-insensitive and retains dictionary spelling')
  await tagField.fill('dP')
  await tagField.press('Enter')
  assert.deepEqual(await selectedTags(), ['DP'])
  await clearTags()

  await tagField.fill('动态')
  await tagOptions.filter({ hasText: '动态规划优化' }).waitFor()
  await tagField.press('ArrowDown')
  assert.equal(await tagInput.locator('[aria-selected=true] .tag-option-name').innerText(), '动态规划')
  await tagField.press('Enter')
  assert.deepEqual(await selectedTags(), ['动态规划'], 'arrow keys opt into choosing an existing suggestion')
  await clearTags()
  await tagField.fill('动态')
  await tagOptions.filter({ hasText: '动态规划优化' }).waitFor()
  await tagField.press('ArrowDown')
  await tagField.fill('全新标签')
  await tagField.press('Enter')
  assert.deepEqual(await selectedTags(), ['全新标签'], 'editing must reset keyboard selection before the next search')
  await clearTags()

  await tagField.fill('动态')
  await tagOptions.filter({ hasText: '动态规划优化' }).click()
  assert.deepEqual(await selectedTags(), ['动态规划优化'])
  await tagField.fill('鼠标创建')
  await tagInput.locator('.tag-option-create').click()
  assert.deepEqual(await selectedTags(), ['动态规划优化', '鼠标创建'])
  await clearTags()
  await tagField.evaluate(input => input.blur())
  await tagField.focus()
  await tagOptions.first().waitFor()
  await tagField.press('Enter')
  assert.deepEqual(await selectedTags(), [], 'empty input must not implicitly choose a popular tag')
  await tagField.fill('新标签')
  await tagField.press('Enter')
  assert.deepEqual(await selectedTags(), ['新标签'], 'Enter before the debounce finishes must not choose a stale suggestion')
  await tagField.press('Enter')
  assert.deepEqual(await selectedTags(), ['新标签'])
  await clearTags()

  await tagField.evaluate(input => {
    input.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))
    input.value = '中文标签'
    input.dispatchEvent(new InputEvent('input', { bubbles: true, isComposing: true, inputType: 'insertCompositionText', data: '中文标签' }))
    input.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 'Enter', isComposing: true }))
    input.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: '中文标签' }))
  })
  assert.deepEqual(await selectedTags(), [], 'IME confirmation must only finish composing text')
  await tagField.dispatchEvent('keydown', { key: 'Enter', keyCode: 229 })
  assert.deepEqual(await selectedTags(), [], 'legacy IME Enter must not create a tag either')
  await tagField.press('Enter')
  assert.deepEqual(await selectedTags(), ['中文标签'])
  await clearTags()

  const tagSearchStarted = new Promise(resolve => {
    heldTagSearch = { query: '动态', started: resolve, wait: new Promise(release => { releaseTagSearch = release }) }
  })
  await tagField.fill('动态')
  await tagSearchStarted
  await tagField.fill('图')
  await tagOptions.filter({ hasText: '图论' }).waitFor()
  await tagField.fill('动态')
  await tagOptions.filter({ hasText: '动态规划优化' }).waitFor()
  const staleTagResponse = page.waitForResponse(async response => new URL(response.url()).pathname === '/api/tags' && (await response.json()).data.items[0]?.name === '动态规划旧记录')
  releaseTagSearch()
  await (await staleTagResponse).finished()
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  assert.equal(await tagOptions.filter({ hasText: '动态规划旧记录' }).count(), 0, 'an earlier request for the same query must not overwrite newer results')
  assert.equal(await tagOptions.filter({ hasText: '动态规划优化' }).count(), 1)
  const tagBounds = await tagInput.boundingBox()
  const menuBounds = await tagInput.getByRole('listbox').boundingBox()
  await page.screenshot({ path: '/tmp/hsoj-tag-input.png', clip: { x: tagBounds.x, y: tagBounds.y, width: tagBounds.width, height: menuBounds.y + menuBounds.height - tagBounds.y } })
  await tagField.press('Enter')
  assert.deepEqual(await selectedTags(), ['动态'])
  await clearTags()

  console.log('Bulk grants')
  await tabs.nth(3).click()
  const grants = page.locator('.problem-grants-panel')
  await grants.getByRole('button', { name: '添加权限规则', exact: true }).click()
  await grants.getByRole('searchbox', { name: '搜索用户名称', exact: true }).focus()
  await grants.locator('.subject-option').filter({ hasText: 'Reader' }).locator('input').check()
  await grants.locator('.rule-target-row select').selectOption('domain')
  await grants.getByRole('searchbox', { name: '搜索团队名称', exact: true }).focus()
  await grants.locator('.subject-option').filter({ hasText: 'Review team' }).locator('input').check()
  await grants.locator('input[value=edit]').check()
  await grants.locator('input[maxlength="2048"]').fill('Bulk fixture assignment')
  await grants.locator('button[type=submit]').click()
  await grants.locator('.grants-form').waitFor({ state: 'hidden' })
  const assignments = writes.filter(write => write.path.endsWith('/acl'))
  assert.equal(assignments.length, 1)
  assert.deepEqual(assignments[0].body.subjects, [{ kind: 'user', id: target.id }, { kind: 'domain', id: team.id }])
  assert.deepEqual(assignments[0].body.permissions, ['view','edit'])

  console.log('Versioned ACL history and conflict preservation')
  await grants.getByRole('button',{name:'授权历史',exact:true}).click()
  const aclDialog=page.getByRole('dialog',{name:'授权历史',exact:true})
  await aclDialog.locator('nav button').first().waitFor()
  assert(await aclDialog.evaluate(node=>node.matches(':modal')))
  assert.notEqual(await aclDialog.evaluate(node=>getComputedStyle(node,'::backdrop').backgroundColor),'rgba(0, 0, 0, 0)')
  assert.equal(await aclDialog.locator('nav button').count(),20)
  await aclDialog.locator('footer button').nth(1).click()
  await aclDialog.locator('nav button').filter({hasText:'ACL snapshot 6'}).waitFor()
  assert.equal(await aclDialog.locator('nav button').count(),6)
  await aclDialog.getByRole('button',{name:'配置操作原因',exact:true}).click()
  const reasonPanel=aclDialog.getByRole('dialog',{name:'操作原因',exact:true})
  await reasonPanel.getByRole('checkbox').check()
  await reasonPanel.locator('textarea').fill('Restore ACL fixture')
  await reasonPanel.getByRole('button',{name:'确定',exact:true}).click()
  const restoreACL=aclDialog.getByRole('button',{name:'恢复',exact:true})
  await restoreACL.click()
  const aclConfirmation=page.locator('.confirm-dialog[open]')
  await aclConfirmation.waitFor()
  assert.match(await aclConfirmation.innerText(),/权限列表.*立即生效/)
  assert.equal(writes.filter(write=>write.path.includes('/acl/history/') && write.path.endsWith('/restore')).length,0)
  await aclConfirmation.getByRole('button',{name:'取消',exact:true}).click()
  await restoreACL.click()
  await aclConfirmation.getByRole('button',{name:'恢复',exact:true}).click()
  await aclDialog.getByRole('alert').waitFor()
  assert.equal(await aclDialog.locator('nav button.selected').innerText().then(text=>text.includes('ACL snapshot 6')),true)
  await aclDialog.getByRole('alert').getByRole('button',{name:'重试',exact:true}).click()
  await aclDialog.getByRole('alert').waitFor({state:'hidden'})
  assert((await aclDialog.locator('nav button.selected').innerText()).includes('ACL snapshot 6'))
  await restoreACL.click()
  await aclConfirmation.getByRole('button',{name:'恢复',exact:true}).click()
  await aclDialog.waitFor({state:'hidden'})
  const restores=writes.filter(write=>write.path.includes('/acl/history/') && write.path.endsWith('/restore'))
  assert.equal(restores.length,2)
  assert.equal(restores[1].body.expectedRevision,27)
  assert.equal(restores[1].body.reason,'Restore ACL fixture')

  console.log('Testdata manager')
  await tabs.nth(2).click()
  await page.locator('.testdata-split').waitFor()
  for (const selector of ['.problem-files-panel', '.group-card']) {
    assert.equal(await page.locator(selector).first().evaluate(node => getComputedStyle(node).borderRadius), '0px')
  }
  const groups = page.locator('.group-card')
  const groupCheck = index => groups.nth(index).locator('.case-table-row--head [role=checkbox]')
  const selectedCases = index => groups.nth(index).locator('.case-table-row--selected[data-key]').count()
  await groupCheck(0).click()
  assert.equal(await selectedCases(0), 3)
  assert.equal(await selectedCases(1), 0, 'a Subtask header must only select its own cases')
  assert.equal(await groupCheck(0).getAttribute('aria-checked'), 'true')
  assert.equal(await groupCheck(1).getAttribute('aria-checked'), 'false')
  await groupCheck(1).click()
  assert.equal(await selectedCases(0), 3, 'selecting another Subtask preserves existing selections')
  assert.equal(await selectedCases(1), 2)
  await groupCheck(0).click()
  assert.equal(await selectedCases(0), 0)
  assert.equal(await selectedCases(1), 2, 'deselecting a Subtask preserves other Subtasks')
  await groups.nth(0).locator('.case-table-row[data-key] .case-check').first().click()
  assert.equal(await groupCheck(0).getAttribute('aria-checked'), 'mixed')
  await groupCheck(0).click()
  assert.equal(await selectedCases(0), 3, 'a partial selection expands to the whole Subtask')
  assert.equal(await selectedCases(1), 2)
  await groupCheck(0).press('Space')
  assert.equal(await selectedCases(0), 0)
  assert.equal(await selectedCases(1), 2)
  assert.equal(await groupCheck(2).getAttribute('aria-disabled'), 'true')
  assert.equal(await groupCheck(2).getAttribute('aria-checked'), 'false')
  assert(await groupCheck(2).isDisabled())
  await groupCheck(2).dispatchEvent('click')
  assert.equal(await selectedCases(1), 2, 'an empty Subtask cannot affect another selection')
  await groupCheck(1).press('Enter')
  assert.equal(await selectedCases(1), 0)
  await page.locator('.case-table-row[data-key]').first().click()
  const recording = page.locator('.record-interaction input')
  assert(await recording.isChecked(), 'recording defaults on')
  const recordingSaved = page.waitForResponse(response => response.request().method() === 'PATCH' && response.url().endsWith('/editor') && response.request().postDataJSON()?.testdata?.groups[0]?.cases[0]?.config?.recordInteraction === false)
  await recording.uncheck()
  await page.locator('.case-head-btn--done').click()
  await page.waitForFunction(() => !document.querySelector('.case-head-btn--done'))
  await page.locator('.group-remove').first().click()
  const dialog = page.locator('dialog.confirm-dialog[open]')
  await dialog.waitFor()
  assert(await dialog.evaluate(node => node.matches(':modal')), 'confirmation must use showModal')
  assert(await dialog.evaluate(node => getComputedStyle(node, '::backdrop').backgroundColor.includes('0.6')))
  await dialog.getByRole('button', { name: '取消', exact: true }).click()
  await recordingSaved
  const saves = writes.filter(write => write.path.endsWith('/editor'))
  assert(saves.some(write => write.body.testdata?.groups[0].cases[0].config?.recordInteraction === false))
  const defaultModeSaved = page.waitForResponse(response => response.request().method() === 'PATCH' && response.url().endsWith('/editor') && response.request().postDataJSON()?.testdata?.subtaskMode === false)
  await page.locator('.subtask-toggle input').uncheck()
  assert.equal(await groups.count(), 1)
  await groupCheck(0).click()
  assert.equal(await selectedCases(0), 5, 'without Subtasks the header selects the single default group')
  await groupCheck(0).click()
  assert.equal(await selectedCases(0), 0)
  await defaultModeSaved

  console.log('User permissions modal')
  await page.goto(`${base}/admin/users`)
  await page.getByRole('button', { name: '调整权限', exact: true }).first().click()
  const matrix = page.locator('.permission-dialog')
  await matrix.waitFor()
  assert(await page.locator('.n-modal-mask').evaluate(node => getComputedStyle(node).backgroundColor.includes('0.6')))
  assert(await matrix.getByText('保持不变', { exact: true }).first().isVisible())
  await matrix.getByRole('button', { name: '重置为默认权限', exact: true }).click()
  await matrix.locator('textarea').fill('Restore inherited permissions')
  const permissionApplied = page.waitForRequest(request => request.url().endsWith('/batch-permissions') && request.method() === 'POST')
  await matrix.getByRole('button', { name: '应用变更', exact: true }).click()
  await permissionApplied
  const permissionWrite = writes.find(write => write.path.endsWith('/batch-permissions'))
  assert(permissionWrite, 'permission update missing')
  assert.deepEqual(new Set(permissionWrite.body.updates[0].clear), new Set(['contest.create','blog.create']))
  assert.deepEqual(permissionWrite.body.updates[0].allow, [])
  assert.deepEqual(permissionWrite.body.updates[0].deny, [])

  console.log('Submission files and diagnostics')
  await page.goto(`${base}/submissions/${id(7)}`)
  await page.locator('.case-row').click()
  assert.equal(await page.locator('.case-artifact').count(), 6)
  assert(await page.getByText('程序 A 输出', { exact: true }).isVisible())
  assert(await page.getByText('程序 B 输出', { exact: true }).isVisible())
  assert(await page.getByText('Contestant diagnostic', { exact: true }).isVisible())
  assert(await page.getByRole('button', { name: '下载已记录内容', exact: true }).isVisible())
  assert(await page.getByText('记录达到上限，下载文件也仅包含已记录部分', { exact: false }).isVisible())
  await page.locator('.tabs button').nth(2).click()
  await page.locator('.submission-revision-grid button').click()
  assert.equal(await page.locator('.result-message').count(), 0)
  assert.equal(await page.locator('.compile-output h2').innerText(), '编译信息')
  assert.equal(await page.locator('.compile-output pre').innerText(), 'Historical compile log')
  assert.equal(await page.locator('.case-artifact').count(), 0)
  result = { ...result, status: 'failed', verdict: 'uke', verdictCode: 'uke', message: 'Worker configuration error', cases: [] }
  await page.goto(`${base}/submissions/${id(7)}`)
  assert.equal(await page.locator('.result-message pre').innerText(), 'Worker configuration error')
  assert.equal(await page.locator('.case-checker-message').count(), 0)

  console.log('Subtask dependency wrapping')
  await page.evaluate(() => {
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith('oj.testdata-draft:')) localStorage.removeItem(key)
    }
  })
  draft = { ...draft, subtaskMode: true, groups: Array.from({ length: 24 }, (_, index) => ({ name: index === 23 ? 'LongDependencyWithoutSpaces'.repeat(12) : `Subtask ${index + 1}`, ordinal: index + 1, score: 10, scoringType: 'sum', cases: [{ type: 'interactive' }] })) }
  await page.goto(`${base}/problems/editor-fixture/edit`)
  await page.locator('.editor-tabs [role=tab]').nth(2).click()
  const head = page.locator('.subtask-head').first()
  const dependencies = head.locator('.subtask-deps')
  try { await dependencies.locator('.subtask-dep-chip').first().waitFor() } catch (error) { console.error({ groups: draft.groups.length, subtaskMode: draft.subtaskMode, requests: requests.slice(-12), body: (await page.locator('body').innerText()).slice(-2000) }); throw error }
  const controls = head.locator('.subtask-score-commit, .subtask-scoring-toggle, .group-move, .group-remove')
  const controlWidths = await controls.evaluateAll(buttons => buttons.map(button => button.getBoundingClientRect().width))
  for (const width of [1440, 1000, 640, 375]) {
    await page.setViewportSize({ width, height: 1100 })
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
    const layout = await head.evaluate(node => {
      const deps = node.querySelector('.subtask-deps')
      const bounds = deps.getBoundingClientRect()
      const chips = [...deps.querySelectorAll('.subtask-dep-chip')].map(chip => chip.getBoundingClientRect())
      const controls = [...node.querySelectorAll('.subtask-score-commit, .subtask-scoring-toggle, .group-move, .group-remove')].map(button => button.getBoundingClientRect())
      return {
        wraps: new Set(chips.map(chip => Math.round(chip.top))).size > 1,
        contained: chips.every(chip => chip.left >= bounds.left - 1 && chip.right <= bounds.right + 1),
        scrolls: deps.scrollWidth > deps.clientWidth + 1,
        belowControls: controls.every(button => button.bottom <= bounds.top + 1),
        widths: controls.map(button => button.width),
      }
    })
    assert(layout.wraps && layout.contained && !layout.scrolls, `dependencies must wrap within their row at ${width}px`)
    assert(layout.belowControls, `dependencies must leave all controls above them at ${width}px`)
    assert(layout.widths.every((value, index) => Math.abs(value - controlWidths[index]) <= 1), `controls must retain their width at ${width}px`)
  }
  await dependencies.locator('.subtask-dep-chip').first().click()
  assert.equal(await dependencies.locator('.subtask-dep-chip--on').count(), 1)
  await dependencies.locator('.subtask-dep-chip').first().click()
  assert.equal(await dependencies.locator('.subtask-dep-chip--on').count(), 0)
  await page.setViewportSize({ width: 1440, height: 1100 })

  canAssign = false
  await page.goto(`${base}/problems/editor-fixture/edit`)
  await page.locator('.editor-tabs').waitFor()
  assert.equal(await page.locator('.editor-tabs [role=tab]').count(), 3, 'editors cannot assign permissions')
  assert.deepEqual(errors, [])
  console.log('Editor/permissions browser regression passed')
} finally { releaseTagSearch?.(); await browser.close() }
