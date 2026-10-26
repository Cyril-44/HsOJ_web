// Local API fixtures for enabled languages, testdata publication and submit refs.
import { chromium } from 'playwright'
import assert from 'node:assert/strict'

const base = process.env.SMOKE_URL
assert(base)
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const languages = ['14', '17', '20'].map(version => ({ language: 'cpp', version }))
const user = { id: id(1), email: 'author@example.com', displayName: 'Author', role: 'admin', isActive: true, preferredLocale: 'zh-CN' }
const token = [Buffer.from('{"alg":"HS256"}').toString('base64url'), Buffer.from(JSON.stringify({ sub: user.id, exp: Math.floor(Date.now()/1000)+3600 })).toString('base64url'), 'signature'].join('.')
const bank = { id: id(2), slug: 'main', displayName: 'Main', kind: 'local', isEnabled: true, isPrimary: true }
const revision = { id: id(3), revisionNo: 1, typeCode: 'traditional', typeConfig: {}, timeLimitMs: 1000, memoryLimitKb: 262144, visibility: 'public', state: 'active', publishedAt: new Date().toISOString(), branches: [{ branch: 'Default', language: 'zh-CN', title: 'Submission fixture', statementMode: 'markdown', statement: 'Text' }] }
const problem = (slug, enabled) => ({ id: id(4), slug, bankId: bank.id, bank, ownerId: user.id, currentRevisionId: revision.id, currentRevision: revision, revisions: [revision], grants: [], permissions: { edit: true, assignPermissions: true }, tags: [], difficulty: 0, languages: enabled })
const problems = new Map([
  ['configured-language', problem('configured-language', languages)],
  ['empty-language', problem('empty-language', [])],
  ['missing-language', problem('missing-language', undefined)],
])
problems.get('configured-language').domainId = id(40)
let draft = { version: 5, typeCode: 'traditional', subtaskMode: false, groups: [{ name: 'default', ordinal: 1, score: 100, scoringType: 'sum', cases: [{ type: 'traditional', input: { fileId: id(5) }, expectedOutput: { fileId: id(6) } }] }], reason: 'Saved testdata' }
const scoringHistory = []
function recordDraft() {
  scoringHistory.unshift({ ...structuredClone(draft), updatedAt: new Date().toISOString(), updatedBy: user.id, groups: draft.groups.map(group => ({ name: group.name, score: group.score, scoringType: group.scoringType, caseCount: group.cases.length })) })
}
recordDraft()
const contest = { id: id(7), domainId: '0', name: 'Language fixture', permissions: { manage: true, readProblems: true, submit: true, scoreboard: true, registered: true }, startsAt: new Date(Date.now()-3600000).toISOString(), endsAt: new Date(Date.now()+3600000).toISOString(), format: 'fully_open', visibility: 'global', participation: 'open', scoreBasis: 'best', scoreboardVisibility: 'live', ownScoreVisible: true, createdBy: user.id, createdAt: new Date().toISOString(), problems: [{ label: 'A', problemSlug: 'configured-language' }, { label: 'B', problemSlug: 'empty-language' }] }
const writes = []
const errors = []
const browser = await chromium.launch({ headless: true })
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1100 } })
  await context.addInitScript(token => {
    localStorage.setItem('oj.accessToken', token)
    localStorage.setItem('oj.locale', 'zh-CN')
    localStorage.setItem('oj.theme', 'dark')
    localStorage.setItem('oj.submission.disableAdvancedEditor', 'true')
  }, token)
  await context.route(/\/api\//, async route => {
    const request = route.request()
    const pathname = new URL(request.url()).pathname
    if (!pathname.startsWith('/api/')) return route.continue()
    const path = pathname.replace(/^\/api/, '').replace(/\/editor$/, '')
    const method = request.method()
    const body = request.postData() ? request.postDataJSON() : undefined
    if (!['GET', 'HEAD'].includes(method) && path !== '/auth/refresh') writes.push({ path, method, body })
    let data = { items: [] }
    if (path === '/auth/me') data = user
    else if (path === '/auth/refresh') data = { user, accessToken: token }
    else if (path === '/problem-banks') data = { items: [bank] }
    else if (path === '/problem-types') data = { items: [{ code: 'traditional', displayName: 'Traditional', isEnabled: true }] }
    else if (path === '/languages') data = { items: [...languages, { language: 'python', version: '3' }, { language: 'go' }] }
    else if (path === '/problems' && method === 'POST') {
      data = { ...problem(body.slug, body.languages), currentRevision: { ...revision, state: 'draft', publishedAt: null, branches: body.branches } }
      problems.set(body.slug, data)
    }
    else if (/^\/problems\/[^/]+$/.test(path)) {
      data = problems.get(path.split('/')[2])
      if (method === 'PATCH') {
        data = { ...data, currentRevision: { ...data.currentRevision, ...body, state: 'draft', publishedAt: null } }
        problems.set(data.slug, data)
      }
      else if (method === 'DELETE') {
        data = { ...data, deletedAt: new Date().toISOString(), currentRevision: { ...data.currentRevision, state: 'retracted' } }
        problems.set(data.slug, data)
      }
    }
    else if (/^\/problems\/[^/]+\/meta$/.test(path)) {
      const current = problems.get(path.split('/')[2])
      data = { ...current, ...body, currentRevision: { ...current.currentRevision, state: 'draft', publishedAt: null } }
      problems.set(data.slug, data)
    }
    else if (/^\/problems\/[^/]+\/branches(?:\/|$)/.test(path)) {
      const current = problems.get(path.split('/')[2])
      data = { ...current, currentRevision: { ...current.currentRevision, state: 'draft', publishedAt: null, branches: current.currentRevision.branches.map(branch => branch.branch === body.branch ? body : branch) } }
      problems.set(data.slug, data)
    }
    else if (/^\/problems\/[^/]+\/publish$/.test(path)) {
      const current = problems.get(path.split('/')[2])
      data = { ...current, currentRevision: { ...current.currentRevision, state: 'active', publishedAt: new Date().toISOString() } }
      problems.set(data.slug, data)
    }
    else if (/^\/problems\/[^/]+\/(restore|expose)$/.test(path)) {
      const current = problems.get(path.split('/')[2])
      data = path.endsWith('/restore')
        ? { ...current, deletedAt: undefined, currentRevision: { ...current.currentRevision, state: 'active' } }
        : { ...current, isGloballyExposed: body.exposed }
      problems.set(data.slug, data)
    }
    else if (/^\/problems\/[^/]+\/revisions$/.test(path)) data = { items: problems.get(path.split('/')[2]).revisions }
    else if (path.endsWith('/testdata/draft')) {
      if (method === 'PUT') { draft = { ...body, version: draft.version + 1 }; recordDraft() }
      data = draft
    }
    else if (path.endsWith('/testdata/publish')) {
      assert.equal(body.expectedVersion, draft.version)
      draft = { ...body, version: draft.version + 1 }
      recordDraft()
      data = { draft, publishedRevisionId: id(8) }
    }
    else if (path.endsWith('/testdata/draft/history')) data = { items: scoringHistory }
    else if (path.endsWith('/rejudge')) data = { queued: 2 }
    else if (path === '/submissions' || path === `/contests/${contest.id}/submit`) {
      await route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ error: { code: 'testdata_unpublished', message: 'Testdata is not published' } }) })
      return
    }
    else if (path === `/contests/${contest.id}/problems/A`) data = { problem: problems.get('configured-language') }
    else if (path === `/contests/${contest.id}/problems/B`) data = { problem: problems.get('empty-language') }
    else if (path === `/contests/${contest.id}`) data = contest
    else if (path.endsWith('/scoreboard')) data = { entries: [], problems: [], freeze: { isFrozen: false, bypassed: false } }
    else if (path === '/domains/0') data = { id: '0', name: 'HsOJ', kind: 'root' }
    else if (path === '/domains/0/me') data = { domainId: '0', userId: user.id, isMember: true, role: 'owner', allowPermissions: [], denyPermissions: [], globalAllowPermissions: [], globalDenyPermissions: [] }
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data }) })
  })
  const page = await context.newPage()
  page.setDefaultTimeout(15000)
  page.on('pageerror', error => errors.push(error.message))
  const picker = page.locator('.language-picker')
  const values = locator => locator.locator('option').evaluateAll(options => options.map(option => option.value))

  console.log('Empty and missing language lists disable submission and IDE')
  for (const slug of ['empty-language', 'missing-language']) {
    await page.goto(`${base}/problems/${slug}/submit`)
    try { await picker.waitFor() } catch (error) { console.error({ url: page.url(), errors, body: (await page.locator('body').innerText()).slice(0, 3500) }); throw error }
    for (const select of await picker.locator('select').all()) {
      assert.deepEqual(await values(select), [])
      assert.equal(await select.isDisabled(), true)
    }
    assert.equal(await page.getByRole('button', { name: '提交', exact: true }).isDisabled(), true)
    await page.locator('.plain-code-editor').fill('int main() {}')
    await page.locator('form.submit-options').dispatchEvent('submit')
    assert.equal(writes.filter(write => write.path === '/submissions').length, 0)
  }
  await page.goto(`${base}/problems/empty-language/ide`)
  await picker.waitFor()
  assert.equal(await page.getByRole('button', { name: '运行', exact: true }).isDisabled(), true)

  console.log('Canonical C++ refs and preserved source after publication errors')
  await page.goto(`${base}/problems/configured-language/submit`)
  await picker.waitFor()
  assert.deepEqual(await values(picker.locator('select').nth(0)), ['cpp'])
  assert.deepEqual(await values(picker.locator('select').nth(1)), ['cpp/14', 'cpp/17', 'cpp/20'])
  await picker.locator('select').nth(1).selectOption('cpp/20')
  const source = 'int main() { return 0; } // retained source'
  await page.locator('.plain-code-editor').fill(source)
  const submitted = page.waitForResponse(response => new URL(response.url()).pathname === '/api/submissions')
  await page.getByRole('button', { name: '提交', exact: true }).click()
  await (await submitted).finished()
  await page.getByText(/没有发布测试数据.*发布/).waitFor()
  assert.equal(writes.at(-1).body.language, 'cpp/20')
  assert.equal(await page.locator('.plain-code-editor').inputValue(), source)

  console.log('Management actions stay before history on every tab; underline tabs attach to their panels')
  await page.goto(`${base}/problems/configured-language/edit`)
  const tabs = page.locator('.editor-tabs [role=tab]')
  const toolbar = page.locator('.editor-save-actions')
  const management = toolbar.getByRole('group', { name: '题目管理', exact: true })
  const historyButton = toolbar.getByRole('button', { name: '历史记录', exact: true })
  const activePanels = ['.locale-editor', '.judge-config', '.testdata-split', '.problem-grants-panel']
  for (let index = 0; index < activePanels.length; index++) {
    await tabs.nth(index).click()
    await page.locator(activePanels[index]).waitFor()
    assert(await management.getByRole('button', { name: '删除题目', exact: true }).isVisible())
    assert(await management.getByRole('button', { name: '重测所有提交', exact: true }).isVisible())
    assert(await management.getByRole('button', { name: '全站公开', exact: true }).isVisible())
    assert.equal(await page.getByRole('button', { name: '测试数据', exact: true }).count(), 0)
    assert.equal(await page.getByRole('button', { name: '权限管理', exact: true }).count(), 0)
    assert.equal(await tabs.nth(index).getAttribute('aria-selected'), 'true')
    const barBox = await page.locator('.editor-tabs').boundingBox()
    const panelBox = await page.locator('.editor-panel').boundingBox()
    assert(Math.abs(barBox.y + barBox.height - panelBox.y) < 1, 'tabs and content must share an edge')
    const managementBox = await management.boundingBox()
    const historyBox = await historyButton.boundingBox()
    assert(managementBox.x + managementBox.width <= historyBox.x && Math.abs(managementBox.y - historyBox.y) < 1, 'management actions must appear to the left of history')
  }
  await tabs.nth(1).click()
  const setTheme = async theme => {
    for (let attempt = 0; attempt < 3; attempt++) {
      if (await page.locator('html').getAttribute('data-theme') === theme) return
      await page.getByRole('button', { name: '切换明暗主题', exact: true }).click()
    }
    assert.equal(await page.locator('html').getAttribute('data-theme'), theme)
  }
  for (const theme of ['dark', 'light']) {
    await page.setViewportSize({ width: 1440, height: 1000 })
    await setTheme(theme)
    for (const width of [1440, 375]) {
      await page.setViewportSize({ width, height: 1000 })
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
      await page.waitForFunction(() => {
        const active = document.querySelector('.editor-tabs [aria-selected=true]')
        const style = active && getComputedStyle(active)
        return style && style.color === style.borderBottomColor
      })
      const appearance = await tabs.evaluateAll(buttons => buttons.map(button => {
        const style = getComputedStyle(button)
        return { selected: button.getAttribute('aria-selected') === 'true', line: style.borderBottomColor, width: parseFloat(style.borderBottomWidth), color: style.color }
      }))
      for (const tab of appearance) {
        if (tab.selected) assert(tab.width >= 3 && tab.line === tab.color, 'selected tab needs a visible underline matching its accent')
        else assert.equal(tab.line, 'rgba(0, 0, 0, 0)')
      }
      const contained = await toolbar.getByRole('button').evaluateAll(buttons => buttons.every(button => {
        const bounds = button.getBoundingClientRect()
        return bounds.left >= 0 && bounds.right <= document.documentElement.clientWidth
      }))
      assert(contained, `toolbar buttons must stay on screen in ${theme} at ${width}px`)
      await page.screenshot({ path: `/tmp/hsoj-editor-toolbar-${theme}-${width}.png` })
    }
  }
  await page.setViewportSize({ width: 1440, height: 1100 })
  await setTheme('dark')
  await tabs.nth(0).click()

  console.log('Relocated delete, restore and exposure actions retain confirmation and reason controls')
  const beforeDelete = writes.filter(write => write.method === 'DELETE').length
  const deleteButton = management.getByRole('button', { name: '删除题目', exact: true })
  await deleteButton.click()
  const deleteConfirm = page.getByRole('dialog').filter({ has: page.getByRole('heading', { name: '确认要删除吗？', exact: true }) })
  await deleteConfirm.getByRole('button', { name: '取消', exact: true }).click()
  assert.equal(writes.filter(write => write.method === 'DELETE').length, beforeDelete)
  await deleteButton.click()
  await deleteConfirm.getByRole('button', { name: '删除题目', exact: true }).click()
  await management.getByRole('button', { name: '恢复题目', exact: true }).click()
  await deleteButton.waitFor()
  assert.equal(writes.filter(write => write.method === 'DELETE').length, beforeDelete + 1)
  await management.locator('.reason-caret').click()
  await page.locator('.reason-panel').waitFor()
  await page.keyboard.press('Escape')
  await management.getByRole('button', { name: '全站公开', exact: true }).click()
  await management.getByRole('button', { name: '恢复域边界', exact: true }).click()
  await management.getByRole('button', { name: '全站公开', exact: true }).waitFor()
  assert.deepEqual(writes.filter(write => write.path.endsWith('/expose')).map(write => write.body.exposed), [true, false])

  console.log('Unchanged statements publish testdata from visible and hidden tabs')
  await tabs.nth(2).click()
  await page.locator('.testdata-split').waitFor()
  const publish = async () => {
    const response = page.waitForResponse(response => new URL(response.url()).pathname.endsWith('/testdata/publish'))
    await page.getByRole('button', { name: '发布', exact: true }).click()
    await (await response).finished()
    await page.getByRole('button', { name: '发布', exact: true }).waitFor()
  }
  await publish()
  await tabs.nth(1).click()
  await publish()
  const publications = writes.filter(write => write.path.endsWith('/testdata/publish'))
  assert.equal(publications.length, 2)
  for (const write of publications) {
    assert.equal(write.body.groups[0].score, 100)
    assert.equal(write.body.groups[0].cases[0].input.fileId, id(5))
    assert.equal(write.body.groups[0].cases[0].expectedOutput.fileId, id(6))
  }

  console.log('Subtask scores commit on blur, survive repeated confirmation and appear per history version')
  await tabs.nth(2).click()
  const scoreInput = page.locator('.subtask-score-input').first()
  await scoreInput.fill('10')
  await publish()
  assert.equal(writes.filter(write => write.path.endsWith('/testdata/publish')).at(-1).body.groups[0].score, 10)
  await scoreInput.fill('10')
  await scoreInput.press('Enter')
  await page.locator('.subtask-score-commit').first().click()
  assert.equal(await scoreInput.inputValue(), '10')
  await page.getByRole('button', { name: '历史记录', exact: true }).click()
  await page.locator('.history-preview-tabs button').nth(2).click()
  const historySelect = page.locator('.history-testdata-version')
  await historySelect.waitFor()
  await page.waitForFunction(() => document.querySelector('.testdata-score-summary')?.textContent.includes('10 pts'))
  await historySelect.selectOption('5')
  await page.waitForFunction(() => document.querySelector('.testdata-score-summary')?.textContent.includes('100 pts'))
  await page.locator('.history-drawer-head button').click()
  await page.locator('.testdata-toolbar button').filter({ hasText: '恢复草稿' }).click()
  await page.locator('.restore-dialog .history-score-preview').first().locator('summary').click()
  assert.match(await page.locator('.restore-dialog .testdata-score-summary').first().innerText(), /10 pts/)
  await page.locator('.restore-dialog > button').click()

  console.log('Only administrators see batch rejudge, with confirmation and one request')
  await tabs.nth(0).click()
  const rejudgeStart = writes.filter(write => write.path.endsWith('/rejudge')).length
  await page.getByRole('button', { name: '重测所有提交', exact: true }).click()
  const confirm = page.getByRole('dialog').filter({ has: page.getByRole('heading', { name: '重测所有提交', exact: true }) })
  await confirm.getByRole('button', { name: '取消', exact: true }).click()
  assert.equal(writes.filter(write => write.path.endsWith('/rejudge')).length, rejudgeStart)
  await page.getByRole('button', { name: '重测所有提交', exact: true }).click()
  await confirm.getByRole('button', { name: '确定', exact: true }).click()
  await page.getByText('已安排 2 份提交重测', { exact: true }).waitFor()
  assert.equal(writes.filter(write => write.path.endsWith('/rejudge')).length, rejudgeStart + 1)
  user.role = 'user'
  await page.reload()
  await tabs.nth(1).click()
  assert.equal(await page.getByRole('button', { name: '重测所有提交', exact: true }).count(), 0)
  user.role = 'admin'

  console.log('Statement, judge configuration and language autosaves stay drafts')
  await page.clock.install()
  await page.reload()
  await tabs.nth(1).click()
  const publicationCount = () => writes.filter(write => write.path.endsWith('/publish')).length
  const beforeAutosave = publicationCount()
  const checker = page.locator('.judge-config select').first()
  await checker.selectOption('token')
  let autosaved = page.waitForResponse(response => new URL(response.url()).pathname === '/api/problems/configured-language' && response.request().method() === 'PATCH')
  await page.clock.fastForward(60_001)
  await (await autosaved).finished()
  await page.getByRole('button', { name: '发布', exact: true }).waitFor()
  assert.deepEqual(problems.get('configured-language').currentRevision.typeConfig.checker, { kind: 'token' })
  assert.equal(problems.get('configured-language').currentRevision.state, 'draft')

  await page.locator('.language-settings > summary').click()
  await page.locator('.language-settings input[type=checkbox]').first().uncheck()
  autosaved = page.waitForResponse(response => new URL(response.url()).pathname.endsWith('/meta'))
  await page.clock.fastForward(60_001)
  await (await autosaved).finished()
  assert.equal(problems.get('configured-language').languages.length, 2)
  assert.equal(publicationCount(), beforeAutosave)

  await tabs.nth(0).click()
  await page.locator('.statement-title-input').fill('Autosaved statement draft')
  autosaved = page.waitForResponse(response => new URL(response.url()).pathname.includes('/branches'))
  await page.clock.fastForward(60_001)
  await (await autosaved).finished()
  assert.equal(problems.get('configured-language').currentRevision.branches[0].title, 'Autosaved statement draft')
  assert.equal(publicationCount(), beforeAutosave)

  console.log('Publish saves the last language edits before activating the revision')
  await tabs.nth(1).click()
  await page.locator('.language-settings > summary').click()
  await page.locator('.language-settings input[type=checkbox]').first().check()
  const activationStart = writes.length
  await publish()
  const activation = writes.slice(activationStart)
  assert(activation.findIndex(write => write.path.endsWith('/meta')) < activation.findIndex(write => write.path === '/problems/configured-language/publish'))
  assert.equal(problems.get('configured-language').currentRevision.state, 'active')

  console.log('Empty code has a concise validation message')
  await checker.selectOption('testlib')
  await page.getByRole('button', { name: '保存草稿', exact: true }).click()
  await page.getByText('代码不能为空', { exact: true }).waitFor()
  await checker.selectOption('token')
  await page.clock.resume()

  console.log('Time settings over one minute and long IDE waits')
  await tabs.nth(2).click()
  const problemTime = page.locator('.problem-limits-bar input[type=number]').first()
  await problemTime.fill('120000')
  const limitsSaved = page.waitForResponse(response => new URL(response.url()).pathname === '/api/problems/configured-language' && response.request().method() === 'PATCH')
  await problemTime.press('Enter')
  await (await limitsSaved).finished()
  await page.waitForFunction(() => document.querySelector('.problem-limits-bar input[type=number]')?.getAttribute('placeholder') === '120000')
  assert.equal(writes.at(-1).body.timeLimitMs, 120000)
  // Keep the changed statement local; this fixture checks the editing guard.
  let completeRun
  let startedRun
  const runStarted = new Promise(resolve => { startedRun = resolve })
  const releaseRun = new Promise(resolve => { completeRun = resolve })
  await page.route('**/problems/configured-language/ide/run', async route => {
    startedRun()
    await releaseRun
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { verdict: 'accepted', stdout: 'complete long run', stderr: '' } }) })
  })
  problems.get('configured-language').languages = languages.map(item => ({ ...item, template: 'int main() {}' }))
  await page.goto(`${base}/problems/configured-language/ide`)
  await picker.waitFor()
  await page.getByRole('button', { name: '运行', exact: true }).click()
  await runStarted
  await page.clock.fastForward(65_000)
  assert.equal(await page.getByRole('button', { name: '运行中…', exact: true }).isDisabled(), true)
  assert.equal(await page.locator('.ide-error').count(), 0)
  completeRun()
  await page.locator('.ide-stdout').filter({ hasText: 'complete long run' }).waitFor()
  await page.clock.resume()

  console.log('Creation retains the three C++ defaults')
  await page.goto(`${base}/problems/new`)
  await page.locator('.new-problem-slug input').fill('new-language')
  await page.locator('.statement-title-input').fill('Default language fixture')
  await page.clock.fastForward(60_001)
  const creationDraftKey = `oj.problem-draft-v2:${user.id}:new`
  assert(await page.evaluate(key => localStorage.getItem(key), creationDraftKey))
  const created = page.waitForResponse(response => new URL(response.url()).pathname === '/api/problems' && response.request().method() === 'POST')
  await page.getByRole('button', { name: '保存草稿', exact: true }).click()
  await (await created).finished()
  await page.waitForURL('**/problems/new-language/edit')
  assert.equal(await page.evaluate(key => localStorage.getItem(key), creationDraftKey), null)
  assert.deepEqual(writes.find(write => write.path === '/problems').body.languages, languages)
  await page.locator('.editor-tabs [role=tab]').nth(1).click()
  await page.locator('.language-settings > summary').click()
  assert.equal(await page.locator('.language-settings input[type=checkbox]:checked').count(), 3)
  await page.goto(`${base}/problems/new`)
  await page.locator('.new-problem-slug input').waitFor()
  assert.equal(await page.locator('.new-problem-slug input').inputValue(), '')
  assert.equal(await page.locator('.statement-title-input').inputValue(), '')

  console.log('Contest submission uses the same configured languages')
  await page.goto(`${base}/contests/${contest.id}/problems/A/submit`)
  const contestSubmit = page.locator('section.page')
  await picker.waitFor()
  assert.deepEqual(await values(picker.locator('select').nth(1)), ['cpp/14', 'cpp/17', 'cpp/20'])
  await picker.locator('select').nth(1).selectOption('cpp/20')
  await contestSubmit.locator('.plain-code-editor').fill(source)
  const contestResponse = page.waitForResponse(response => new URL(response.url()).pathname === `/api/contests/${contest.id}/submit`)
  await contestSubmit.getByRole('button', { name: '提交', exact: true }).click()
  await (await contestResponse).finished()
  assert.equal(writes.at(-1).body.language, 'cpp/20')
  assert.equal(writes.at(-1).body.problemLabel, 'A')
  assert.equal(await contestSubmit.locator('.plain-code-editor').inputValue(), source)
  await page.goto(`${base}/contests/${contest.id}/problems/B/submit`)
  await page.waitForFunction(() => document.querySelector('.language-picker select')?.disabled)
  assert.deepEqual(await values(picker.locator('select').nth(0)), [])
  assert.equal(await contestSubmit.getByRole('button', { name: '提交', exact: true }).isDisabled(), true)
  assert.deepEqual(errors, [])
  console.log('Problem language and publication browser regressions passed')
} finally {
  await browser.close()
}
