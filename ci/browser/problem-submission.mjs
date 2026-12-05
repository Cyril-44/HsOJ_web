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
const revision = { id: id(3), revisionNo: 1, typeCode: 'traditional', typeConfig: {}, timeLimitMs: 1000, memoryLimitKb: 262144, state: 'active', publishedAt: new Date().toISOString(), branches: [{ branch: 'Default', language: 'zh-CN', title: 'Submission fixture', statementMode: 'markdown', statement: 'Text' }] }
const problem = (slug, enabled) => ({ id: id(4), slug, bankId: bank.id, bank, ownerId: user.id, currentRevisionId: revision.id, currentRevision: structuredClone(revision), revisions: [structuredClone(revision)], sectionVersions: { statement: 1, config: 1, testdata: 1, acl: 1 }, grants: [], permissions: { edit: true, assignPermissions: true }, tags: [], difficulty: 0, languages: enabled })
const problems = new Map([
  ['configured-language', problem('configured-language', languages)],
  ['slug-fixture', problem('slug-fixture', languages)],
  ['another-cpp', problem('another-cpp', languages)],
  ['cpp-17-only', problem('cpp-17-only', [{ language: 'python', version: '3' }, { language: 'cpp', version: '14' }, { language: 'cpp', version: '17' }])],
  ['python-only', problem('python-only', [{ language: 'python', version: '3' }])],
  ['empty-language', problem('empty-language', [])],
  ['missing-language', problem('missing-language', undefined)],
])
const submissions = new Map()
let allowSubmissionSuccess = false
let nextSubmissionSerial = 200
let draft = { version: 1, typeCode: 'traditional', subtaskMode: false, groups: [{ name: 'default', ordinal: 1, score: 100, scoringType: 'sum', cases: [{ type: 'traditional', input: { fileId: id(5) }, expectedOutput: { fileId: id(6) } }] }], reason: 'Saved testdata' }
const scoringHistory = []
function recordDraft(current = problems.get('configured-language')) {
 scoringHistory.unshift({ id: current.currentRevisionId, revision: structuredClone(current.currentRevision), testdata: structuredClone(draft), tags: [...current.tags], languages: [...current.languages] })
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
    const url = new URL(request.url())
    const pathname = url.pathname
    if (!pathname.startsWith('/api/')) return route.continue()
    const path = pathname.replace(/^\/api/, '')
    const method = request.method()
    const body = request.postData() ? request.postDataJSON() : undefined
    if (!['GET', 'HEAD'].includes(method) && path !== '/auth/refresh') writes.push({ path, method, body })
    let data = { items: [] }
    if (path === '/auth/recaptcha-policy') data = { deploymentEnabled: false, revision: { revisionNo: 1, enabled: {} }, catalog: [] }
    else if (path === '/auth/me') data = user
    else if (path === '/auth/refresh') data = { user, accessToken: token }
    else if (path === '/problems/catalog/banks') data = { items: [bank] }
    else if (path === '/problems/catalog/types') data = { items: [{ code: 'traditional', displayName: 'Traditional', isEnabled: true }] }
    else if (path === '/problems/catalog/languages') data = { items: [...languages, { language: 'python', version: '3' }, { language: 'go' }] }
    else if (path === '/problems' && method === 'POST') {
      data = { ...problem(body.slug, body.languages), currentRevision: { ...revision, state: 'draft', publishedAt: null, branches: body.branches } }
      problems.set(body.slug, data)
    }
    else if (/^\/problems\/[^/]+\/slug$/.test(path) && method === 'PATCH') {
      const oldSlug = path.split('/')[2]
      const current = problems.get(oldSlug)
      assert.equal(body.expectedProblemId, current.id)
      assert.equal(body.confirmLinkLoss, true)
      assert(body.reason.trim())
      assert.equal(problems.has(body.slug), false)
      problems.delete(oldSlug)
      data = { id: current.id, previousSlug: oldSlug, slug: body.slug }
      problems.set(body.slug, { ...current, slug: body.slug })
    }
    else if (/^\/problems\/[^/]+\/editor$/.test(path)) {
      const current = problems.get(path.split('/')[2])
      if (method === 'GET') data = current
      else {
        const expectedRevisions = {}
        if (body.branches !== undefined) expectedRevisions.statement = current.sectionVersions.statement
        if (['typeCode', 'typeConfig', 'timeLimitMs', 'memoryLimitKb'].some(key => key in body) || body.metadata !== undefined) expectedRevisions.config = current.sectionVersions.config
        if (body.testdata !== undefined) expectedRevisions.testdata = current.sectionVersions.testdata
        assert.deepEqual(body.expectedRevisions, expectedRevisions)
        const fields = Object.fromEntries(Object.entries(body).filter(([key]) => ['branches','typeCode','typeConfig','timeLimitMs','memoryLimitKb'].includes(key)))
        const version = current.currentRevision.revisionNo + 1
        const nextSectionVersions = { ...current.sectionVersions }
        for (const section of Object.keys(expectedRevisions)) nextSectionVersions[section]++
        data = { ...current, ...body.metadata, sectionVersions: nextSectionVersions, currentRevisionId: id(1000 + version), currentRevision: { ...current.currentRevision, ...fields, id: id(1000 + version), revisionNo: version, state: 'draft', publishedAt: null } }
        problems.set(data.slug, data)
        if (body.testdata) draft = { ...draft, ...body.testdata, version }
        recordDraft(data)
        data = { version, sectionVersions: nextSectionVersions, revisionId: data.currentRevisionId, publishedRevisionId: id(3), updatedAt: new Date().toISOString() }
      }
    }
    else if (/^\/problems\/[^/]+$/.test(path)) {
      data = problems.get(path.split('/')[2])
      if (method === 'DELETE') { data = { ...data, deletedAt: new Date().toISOString(), currentRevision: { ...data.currentRevision, state: 'retracted' } }; problems.set(data.slug,data) }
    }
    else if (path.endsWith('/publish')) {
      const current = problems.get(path.split('/')[2]); assert.deepEqual(body.expectedRevisions, { statement: current.sectionVersions.statement, config: current.sectionVersions.config, testdata: current.sectionVersions.testdata })
      const version = current.currentRevision.revisionNo + 1
      data = { ...current, currentRevisionId: id(1000 + version), currentRevision: { ...current.currentRevision, id: id(1000 + version), revisionNo: version, state: 'active', publishedAt: new Date().toISOString() } }
      problems.set(data.slug,data); recordDraft(data)
      data = { version, sectionVersions: current.sectionVersions, revisionId: data.currentRevisionId, publishedRevisionId: data.currentRevisionId, updatedAt: new Date().toISOString() }
    }
    else if (/^\/problems\/[^/]+\/restore$/.test(path)) {
      const current = problems.get(path.split('/')[2]); data = { ...current, deletedAt: undefined, currentRevision: { ...current.currentRevision,state:'draft' } }; problems.set(data.slug,data)
    }
    else if (/^\/problems\/[^/]+\/history\/(statement|config|testdata|acl)(\/|$)/.test(path)) {
      const sectionHistory = path.match(/^\/problems\/([^/]+)\/history\/(statement|config|testdata|acl)(?:\/([^/]+)(\/restore)?)?$/)
      if (sectionHistory) {
        const [, slug, section, revisionId, restoreSuffix] = sectionHistory
        const current = problems.get(slug)
        const historyItem = scoringHistory.find(item => item.id === revisionId)
        if (restoreSuffix && method === 'POST') {
          assert.equal(body.expectedRevision, current.sectionVersions[section])
          assert.equal(typeof body.reason, 'string')
          assert(body.reason.trim())
          const version = current.currentRevision.revisionNo + 1
          const nextSectionVersions = { ...current.sectionVersions, [section]: current.sectionVersions[section] + 1 }
          const nextRevision = { ...current.currentRevision, revisionNo: version, state: 'draft', publishedAt: null }
          if (section === 'testdata') draft = { ...historyItem.testdata, version: nextSectionVersions.testdata }
          if (section === 'statement') nextRevision.branches = historyItem.revision.branches
          if (section === 'config') Object.assign(nextRevision, { typeCode: historyItem.revision.typeCode, typeConfig: historyItem.revision.typeConfig, timeLimitMs: historyItem.revision.timeLimitMs, memoryLimitKb: historyItem.revision.memoryLimitKb })
          const next = { ...current, sectionVersions: nextSectionVersions, currentRevision: nextRevision }
          problems.set(slug, next)
          data = { version, sectionVersions: nextSectionVersions, revisionId: current.currentRevisionId, publishedRevisionId: current.publishedRevisionId }
        } else if (revisionId) {
          let detailData = {}
          if (section === 'statement') detailData = { branches: [{ ...historyItem.revision.branches[0], statement: Array.from({length:80},(_,i)=>`History preview paragraph ${i+1}. Long statements scroll independently.`).join('\n\n') }] }
          else if (section === 'config') detailData = { typeCode: historyItem.revision.typeCode, typeConfig: historyItem.revision.typeConfig, timeLimitMs: historyItem.revision.timeLimitMs, memoryLimitKb: historyItem.revision.memoryLimitKb }
          else if (section === 'testdata') detailData = { draft: historyItem.testdata, testdataRevisionId: historyItem.testdata.version, fileManifestId: id(90) }
          data = { id: revisionId, section, version: historyItem.revision.revisionNo, sourceRevisionId: revisionId, createdBy: user.id, reason: 'Fixture', createdAt: new Date().toISOString(), data: detailData }
        } else {
          const items = scoringHistory.map(item => ({ id: item.id, section, version: item.revision.revisionNo, sourceRevisionId: item.id, createdBy: user.id, reason: 'Fixture', createdAt: new Date().toISOString(), data: {} }))
          data = { items, total: items.length, page: Number(url.searchParams.get('page') || 1), pageSize: 20 }
        }
      }
    }
    else if (path.endsWith('/editor/testdata')) data = { ...draft, version: problems.get(path.split('/')[2]).currentRevision.revisionNo }
    else if (path.endsWith('/acl')) data = { revision:0, items:[] }
    else if (path === '/admin/problems/configured-language/rejudge') data = { queued: 2 }
    else if (path === '/submissions' && method === 'POST') {
      if (!allowSubmissionSuccess) {
        await route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ error: { code: 'testdata_unpublished', message: 'Testdata is not published' } }) })
        return
      }
      const rev = { id: id(nextSubmissionSerial++), revisionNo: 1, status: 'done', verdict: 'accepted', verdictCode: 'accepted', score: 100, cases: [], createdAt: new Date().toISOString(), finishedAt: new Date().toISOString() }
      data = { id: id(nextSubmissionSerial++), userId: user.id, problemSlug: body.problemSlug, problemId: id(4), language: body.language, source: body.source, sourceAvailable: true, codePermission: 'owner', currentRevision: rev, revisions: [rev] }
      submissions.set(data.id, data)
    }
    else if (path === `/contests/${contest.id}/submit`) {
      await route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ error: { code: 'testdata_unpublished', message: 'Testdata is not published' } }) })
      return
    }
    else if (/^\/submissions\/[^/]+$/.test(path)) data = submissions.get(path.split('/')[2])
    else if (path.endsWith('/events')) return route.fulfill({ contentType: 'text/event-stream', body: '' })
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
  const languageMenu = async () => {
    await picker.locator('.language-options-inline .language-option').first().waitFor()
  }
  const selectVersion = async version => {
    await picker.locator('.language-options-inline .language-option').getByText(version, { exact: true }).click()
  }

  console.log('Empty and missing language lists disable submission and IDE')
  for (const slug of ['empty-language', 'missing-language']) {
    await page.goto(`${base}/problems/${slug}/submit`)
    try { await picker.waitFor() } catch (error) { console.error({ url: page.url(), errors, body: (await page.locator('body').innerText()).slice(0, 3500) }); throw error }
    assert.equal(await picker.locator('.language-trigger').isDisabled(), true)
    assert.equal(await picker.locator('select').count(), 0)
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
  await languageMenu()
  assert.deepEqual(await picker.locator('.language-options-inline .language-option').allTextContents(), ['C++ 14', 'C++ 17', 'C++ 20'])
  await picker.locator('.language-options-inline .language-option').getByText('C++ 20', { exact: true }).click()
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

  console.log('Problem slug change sits beside slug, file IO stays inline below slug row, and editor tab/query are preserved')
  await page.goto(`${base}/problems/slug-fixture/edit?tab=config&from=browser-test`)
  await page.locator('.slug-input-row').waitFor()
  assert.equal(await page.locator('.editor-manage-actions').getByRole('button', { name: '修改题目标识', exact: true }).count(), 0, 'Change slug moved out of top management actions')
  const slugInputBox = await page.locator('#problem-config-slug').boundingBox()
  const slugBtn = page.locator('.slug-input-row').getByRole('button', { name: '修改题目标识', exact: true })
  const slugBtnBox = await slugBtn.boundingBox()
  assert(slugBtnBox && slugInputBox && slugBtnBox.x >= slugInputBox.x + slugInputBox.width - 1, 'Change slug button must sit to the right of the slug input')
  assert(Math.abs(slugBtnBox.y - slugInputBox.y) <= 4, 'Change slug button must align vertically with the slug input')
  const fileIORow = page.locator('.fileio-inline-row')
  await fileIORow.waitFor()
  const fileIOBox = await fileIORow.boundingBox()
  assert(fileIOBox.y >= slugInputBox.y + slugInputBox.height, 'File IO row must sit below the Slug row')
  const fileIOInputs = fileIORow.locator('.fileio-input')
  assert.equal(await fileIOInputs.nth(0).isDisabled(), true)
  assert.equal(await fileIOInputs.nth(1).isDisabled(), true)
  await fileIORow.locator('input[type="checkbox"]').check()
  assert.equal(await fileIOInputs.nth(0).isDisabled(), false)
  assert.equal(await fileIOInputs.nth(1).isDisabled(), false)
  await fileIOInputs.nth(0).fill('task.in')
  await fileIOInputs.nth(1).fill('task.out')
  await page.screenshot({ path: '/home/cyril/.gemini/antigravity/brain/ac459888-8542-4278-8e1e-e3eb771cb6f5/captures/problem-config-slug-fileio-dark.png', fullPage: true, animations: 'disabled' })
  await setTheme('light')
  await page.screenshot({ path: '/home/cyril/.gemini/antigravity/brain/ac459888-8542-4278-8e1e-e3eb771cb6f5/captures/problem-config-slug-fileio-light.png', fullPage: true, animations: 'disabled' })
  await page.setViewportSize({ width: 390, height: 844 })
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, 'mobile problem config must not overflow horizontally')
  await page.screenshot({ path: '/home/cyril/.gemini/antigravity/brain/ac459888-8542-4278-8e1e-e3eb771cb6f5/captures/problem-config-slug-fileio-mobile.png', fullPage: true, animations: 'disabled' })
  await page.setViewportSize({ width: 1440, height: 1100 })
  await setTheme('dark')
  await fileIORow.locator('input[type="checkbox"]').uncheck()
  await slugBtn.click()
  const slugDialog = page.getByRole('dialog', { name: '修改题目标识', exact: true })
  await slugDialog.getByLabel('新标识', { exact: true }).fill('renamed-fixture')
  await slugDialog.getByLabel('修改原因', { exact: true }).fill('Browser regression')
  const changeButton = slugDialog.getByRole('button', { name: '修改题目标识', exact: true })
  assert.equal(await changeButton.isDisabled(), true, 'acknowledgement is required')
  await slugDialog.getByRole('checkbox').check()
  const slugResponse = page.waitForResponse(response => new URL(response.url()).pathname.endsWith('/problems/slug-fixture/slug'))
  await changeButton.click()
  await slugResponse
  await page.waitForURL('**/problems/renamed-fixture/edit?tab=config&from=browser-test')
  const slugWrite = writes.filter(write => write.path === '/problems/slug-fixture/slug').at(-1)
  assert.equal(slugWrite.method, 'PATCH')
  assert.equal(slugWrite.body.slug, 'renamed-fixture')
  assert.equal(slugWrite.body.expectedProblemId, id(4))
  assert.equal(slugWrite.body.confirmLinkLoss, true)
  assert.equal(slugWrite.body.reason, 'Browser regression')
  assert.equal(await page.locator('.editor-tabs [role="tab"][aria-selected="true"]').count(), 1)
  await page.goto(`${base}/problems/configured-language/edit`)
  await page.locator('.editor-save-actions').waitFor()

  console.log('Problem deletion uses the recycle bin and ordinary editors do not restore')
  const beforeDelete = writes.filter(write => write.method === 'DELETE').length
  const deleteButton = management.getByRole('button', { name: '删除题目', exact: true })
  await deleteButton.click()
  const deleteConfirm = page.locator('.confirm-popover')
  await deleteConfirm.getByRole('button', { name: '取消', exact: true }).click()
  assert.equal(writes.filter(write => write.method === 'DELETE').length, beforeDelete)
  await deleteButton.click()
  await deleteConfirm.getByRole('button', { name: '删除题目', exact: true }).click()
  await page.waitForURL('**/problems')
  assert.equal(writes.filter(write => write.method === 'DELETE').length, beforeDelete + 1)
  const deletion = writes.filter(write => write.method === 'DELETE').at(-1)
  assert.equal(deletion.path, '/problems/configured-language')
  assert(deletion.body.reason.trim())
  const retracted = problems.get('configured-language')
  assert(retracted.deletedAt)
  assert.equal(retracted.currentRevision.state, 'retracted')

  await page.goto(`${base}/problems/configured-language/edit`)
  await page.locator('.editor-save-actions').waitFor()
  assert.equal(await management.getByRole('button', { name: '恢复题目', exact: true }).count(), 0)
  assert.equal(await management.getByRole('button', { name: '删除题目', exact: true }).count(), 0)

  // The dedicated recycle-bin fixture covers restoration. Reactivate this local
  // editor fixture so the remaining publication and scoring checks can proceed.
  problems.set('configured-language', {
    ...retracted,
    deletedAt: undefined,
    currentRevision: { ...retracted.currentRevision, state: 'draft' },
  })
  await page.goto(`${base}/problems/configured-language/edit`)
  await management.getByRole('button', { name: '删除题目', exact: true }).waitFor()

  console.log('Unchanged statements publish testdata from visible and hidden tabs')
  await tabs.nth(2).click()
  await page.locator('.testdata-split').waitFor()
  const publish = async () => {
    const response = page.waitForResponse(response => new URL(response.url()).pathname.endsWith('/publish'))
    await page.getByRole('button', { name: '发布', exact: true }).click()
    assert.equal(await page.locator('.reason-panel:visible').count(), 0)
    await (await response).finished()
    await page.getByRole('button', { name: '发布', exact: true }).waitFor()
  }
  const saveDraft = async () => {
    await page.getByRole('button', { name: '保存草稿', exact: true }).click()
    assert.equal(await page.locator('.reason-panel:visible').count(), 0)
  }
  await publish()
  await tabs.nth(1).click()
  await publish()
  const publications = writes.filter(write => write.path.endsWith('/publish'))
  assert.equal(publications.length, 2)
  for (const write of publications) {
    assert.deepEqual(Object.keys(write.body.expectedRevisions).sort(), ['config', 'statement', 'testdata'])
    assert(Object.values(write.body.expectedRevisions).every(Number.isInteger))
    assert.equal(draft.groups[0].score, 100)
    assert.equal(draft.groups[0].cases[0].input.fileId, id(5))
    assert.equal(draft.groups[0].cases[0].expectedOutput.fileId, id(6))
  }

  console.log('Subtask scores commit on blur, survive repeated confirmation and appear per history version')
  await tabs.nth(2).click()
  const scoreInput = page.locator('.subtask-score-input').first()
  await scoreInput.fill('10')
  await publish()
  assert.equal(draft.groups[0].score, 10)
  await scoreInput.fill('10')
  await scoreInput.press('Enter')
  await page.locator('.subtask-score-commit').first().click()
  assert.equal(await scoreInput.inputValue(), '10')
  await page.getByRole('button', { name: '历史记录', exact: true }).click()
  const historyDialog = page.getByRole('dialog', { name:'历史记录',exact:true })
  const previewBody = historyDialog.locator('.history-preview-body')
  await previewBody.getByText('History preview paragraph 80.', {exact:false}).waitFor()
  assert.equal(await historyDialog.getByRole('button',{name:'恢复',exact:true}).count(),1)
  for (const viewport of [{width:1440,height:1100},{width:375,height:844}]) {
    await page.setViewportSize(viewport)
    await previewBody.evaluate(node=>{node.scrollTop=0})
    const tabY=(await historyDialog.locator('.history-tabs').boundingBox()).y
    const headerY=(await historyDialog.locator('.history-header').boundingBox()).y
    const leftScroll=await historyDialog.locator('.history-list').evaluate(node=>node.scrollTop)
    assert(await previewBody.evaluate(node=>node.scrollHeight>node.clientHeight))
    await previewBody.evaluate(node=>{node.scrollTop=node.scrollHeight})
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(resolve)))
    assert.equal((await historyDialog.locator('.history-tabs').boundingBox()).y,tabY,'preview tabs stay pinned')
    assert.equal((await historyDialog.locator('.history-header').boundingBox()).y,headerY,'restore and close stay pinned')
    assert.equal(await historyDialog.locator('.history-list').evaluate(node=>node.scrollTop),leftScroll,'preview does not scroll the history list')
    assert(await historyDialog.evaluate(node=>node.scrollWidth<=node.clientWidth+1))
    await page.screenshot({path:`/tmp/hsoj-history-pinned-${viewport.width}.png`})
  }
  await page.setViewportSize({width:1440,height:1100})
  await historyDialog.locator('.history-tabs button').nth(2).click()
  await page.waitForFunction(() => document.querySelector('.history-preview-body pre')?.textContent.includes('"score": 10'))
  const earlierIndex = scoringHistory.findIndex(item => item.testdata.groups[0].score === 100)
  await historyDialog.locator('.history-list > button').nth(earlierIndex).click()
  await page.waitForFunction(() => document.querySelector('.history-preview-body pre')?.textContent.includes('"score": 100'))
  console.log('History restore is scoped to the selected testdata section')
  const restores = () => writes.filter(write => /\/history\/testdata\/[^/]+\/restore$/.test(write.path))
  const beforeRestores = restores().length, beforePublications = writes.filter(write => write.path.endsWith('/publish')).length
  const restoreButton = historyDialog.getByRole('button',{name:'恢复',exact:true})
  const requestRestore = async () => {
    await restoreButton.first().click()
    assert.equal(await page.locator('.reason-panel:visible').count(), 0)
  }
  await requestRestore()
  const restoreConfirm = page.locator('.confirm-popover')
  await restoreConfirm.waitFor()
  assert.match(await restoreConfirm.innerText(),/题面.*配置.*测试点.*文件清单.*新草稿/)
  assert.equal(restores().length,beforeRestores)
  await restoreConfirm.getByRole('button',{name:'取消',exact:true}).click()
  await restoreConfirm.waitFor({state:'hidden'})
  assert.equal(restores().length,beforeRestores)
  assert(await historyDialog.isVisible())
  await requestRestore()
  const restoreCancel = restoreConfirm.getByRole('button',{name:'取消',exact:true})
  await page.waitForFunction((button) => document.activeElement === button, await restoreCancel.elementHandle())
  await page.keyboard.press('Escape')
  await restoreConfirm.waitFor({state:'hidden'})
  assert.equal(restores().length,beforeRestores)
  assert(await historyDialog.isVisible(), 'Escape closes only the confirmation')
  await requestRestore()
  await restoreConfirm.getByRole('button',{name:'取消',exact:true}).click()
  assert.equal(restores().length,beforeRestores)
  await requestRestore()
  await restoreConfirm.getByRole('button',{name:'恢复',exact:true}).click()
  await page.getByText('已恢复所选修订并生成新草稿，发布后生效。',{exact:true}).waitFor()
  assert.equal(restores().length,beforeRestores+1)
  const restored = restores().at(-1)
  assert.equal(restored.path, `/problems/configured-language/history/testdata/${scoringHistory[earlierIndex].id}/restore`, 'restore path identifies the selected testdata revision')
  assert.equal(restored.body.expectedRevision, problems.get('configured-language').sectionVersions.testdata - 1)
  assert.equal(restored.body.reason, `恢复测试数据修订 #${scoringHistory[earlierIndex].revision.revisionNo}`)
  assert.deepEqual(draft.groups[0].score, 100, 'restore changes testdata and leaves other sections independent')
  assert.equal(writes.filter(write => write.path.endsWith('/publish')).length,beforePublications)
  await historyDialog.getByRole('button',{name:'关闭',exact:true}).click()

  console.log('Only administrators see batch rejudge, with confirmation and one request')
  await tabs.nth(0).click()
  const rejudgeStart = writes.filter(write => write.path === '/admin/problems/configured-language/rejudge').length
  await page.getByRole('button', { name: '重测所有提交', exact: true }).click()
  const confirm = page.locator('.confirm-popover')
  await confirm.locator('button.cancel').click()
  assert.equal(writes.filter(write => write.path === '/admin/problems/configured-language/rejudge').length, rejudgeStart)
  await page.getByRole('button', { name: '重测所有提交', exact: true }).click()
  await confirm.locator('button.confirm').click()
  await page.getByText('已安排 2 份提交重测', { exact: true }).waitFor()
  assert.equal(writes.filter(write => write.path === '/admin/problems/configured-language/rejudge').length, rejudgeStart + 1)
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
  assert.equal(await page.locator('.judge-config select').count(),0,'no comparison selector')
  assert.match(await page.locator('.comparison-status').innerText(),/普通/)
  await page.locator('.code-nav').getByRole('button',{name:'checker.cpp',exact:true}).click()
  await page.locator('.pane-actions').getByRole('button',{name:'启用',exact:true}).click()
  await page.locator('.judge-asset textarea').fill('int main(){}')
  assert.match(await page.locator('.comparison-status').innerText(),/特殊/)
  let autosaved = page.waitForResponse(response => new URL(response.url()).pathname === '/api/problems/configured-language/editor' && response.request().method() === 'PATCH')
  await page.clock.fastForward(60_100)
  await (await autosaved).finished()
  await page.getByRole('button', { name: '发布', exact: true }).waitFor()
  assert.deepEqual(problems.get('configured-language').currentRevision.typeConfig.checker, { kind: 'testlib',source:{text:'int main(){}'} })
  assert.equal(problems.get('configured-language').currentRevision.state, 'draft')

  await page.locator('.language-settings > summary').click()
  await page.locator('.language-settings input[type=checkbox]').first().uncheck()
  autosaved = page.waitForResponse(response => new URL(response.url()).pathname.endsWith('/editor') && response.request().method() === 'PATCH')
  await page.clock.fastForward(60_100)
  await (await autosaved).finished()
  assert.equal(problems.get('configured-language').languages.length, 2)
  assert.equal(publicationCount(), beforeAutosave)

  await tabs.nth(0).click()
  await page.locator('.statement-title-input').fill('Autosaved statement draft')
  autosaved = page.waitForResponse(response => new URL(response.url()).pathname.endsWith('/editor') && response.request().method() === 'PATCH')
  await page.clock.fastForward(60_100)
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
  assert(activation.findIndex(write => write.path.endsWith('/editor')) < activation.findIndex(write => write.path === '/problems/configured-language/publish'))
  assert.equal(problems.get('configured-language').currentRevision.state, 'active')

  console.log('Empty code has a concise validation message')
  await page.locator('.pane-actions button').click()
  await page.locator('.pane-actions').getByRole('button',{name:'启用',exact:true}).click()
  await saveDraft()
  await page.getByText('代码不能为空', { exact: true }).waitFor()
  await page.locator('.pane-actions button').click()
  await page.clock.resume()

  console.log('Time settings over one minute, unit shorthands (1.5s / 256M) and long IDE waits')
  await tabs.nth(2).click()
  const problemTime = page.locator('.problem-limits-bar .limit-input').first()
  const problemMemory = page.locator('.problem-limits-bar .limit-input').nth(1)
  await problemTime.fill('1.5s')
  await problemTime.blur()
  assert.equal(await problemTime.inputValue(), '1500')
  await problemMemory.fill('256M')
  await problemMemory.blur()
  assert.equal(await problemMemory.inputValue(), '262144')
  const shorthandSaved = page.waitForResponse(response => new URL(response.url()).pathname === '/api/problems/configured-language/editor' && response.request().method() === 'PATCH')
  await problemMemory.press('Enter')
  await (await shorthandSaved).finished()
  assert.equal(writes.at(-1).body.timeLimitMs, 1500)
  await problemMemory.fill('1.5G')
  await problemMemory.blur()
  assert.equal(await problemMemory.inputValue(), '1572864')
  await problemTime.fill('2min')
  const limitsSaved = page.waitForResponse(response => new URL(response.url()).pathname === '/api/problems/configured-language/editor' && response.request().method() === 'PATCH')
  await problemTime.press('Enter')
  await (await limitsSaved).finished()
  await page.waitForFunction(() => document.querySelector('.problem-limits-bar .limit-input')?.getAttribute('placeholder') === '120000')
  assert.equal(writes.at(-1).body.timeLimitMs, 120000)
  assert.equal(writes.at(-1).body.memoryLimitKb, 1572864)
  const unifiedTime = page.locator('.case-table-row--unified .cell-input').first()
  const unifiedMemory = page.locator('.case-table-row--unified .cell-input').nth(1)
  await unifiedTime.fill('2s')
  await unifiedTime.blur()
  assert.equal(await unifiedTime.inputValue(), '2000')
  await unifiedMemory.fill('2G')
  await unifiedMemory.blur()
  assert.equal(await unifiedMemory.inputValue(), '2097152')
  await page.locator('.case-table-row--unified .cell-commit').click()
  await page.getByText('2000ms', { exact: true }).first().waitFor()
  await page.getByText('2048M', { exact: true }).first().waitFor()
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
  await saveDraft()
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
  await selectVersion('C++ 20')
  await contestSubmit.locator('.plain-code-editor').fill(source)
  const contestResponse = page.waitForResponse(response => new URL(response.url()).pathname === `/api/contests/${contest.id}/submit`)
  await contestSubmit.getByRole('button', { name: '提交', exact: true }).click()
  await (await contestResponse).finished()
  assert.equal(writes.at(-1).body.language, 'cpp/20')
  assert.equal(writes.at(-1).body.problemLabel, 'A')
  assert.equal(await contestSubmit.locator('.plain-code-editor').inputValue(), source)
  await page.goto(`${base}/contests/${contest.id}/problems/B/submit`)
  await page.waitForFunction(() => document.querySelector('.language-picker .language-trigger')?.disabled)
  assert.equal(await picker.locator('select').count(), 0)
  assert.equal(await contestSubmit.getByRole('button', { name: '提交', exact: true }).isDisabled(), true)

  console.log('Remembers last submitted language across problems and falls back gracefully')
  allowSubmissionSuccess = true
  await page.goto(`${base}/problems/configured-language/submit`)
  await picker.waitFor()
  await languageMenu()
  await selectVersion('C++ 20')
  await page.locator('.plain-code-editor').fill('int main() { return 0; } // remember cpp20')
  await page.getByRole('button', { name: '提交', exact: true }).click()
  await page.waitForURL('**/submissions/*')
  assert.equal(writes.at(-1).body.language, 'cpp/20')

  await page.goto(`${base}/problems/another-cpp/submit`)
  await languageMenu()
  assert.equal(
    await picker.locator('.language-options-inline .language-option.is-selected').innerText(),
    'C++ 20',
  )

  await page.goto(`${base}/problems/another-cpp/ide`)
  await picker.locator('.language-trigger').waitFor()
  assert.equal(await picker.locator('.language-trigger').innerText(), 'C++ 20')

  await page.goto(`${base}/problems/cpp-17-only/submit`)
  await languageMenu()
  assert.equal(
    await picker.locator('.language-options-inline .language-option.is-selected').innerText(),
    'C++ 17',
    'closest C++ version is selected when exact version is unavailable',
  )

  await page.goto(`${base}/problems/python-only/submit`)
  await languageMenu()
  assert.equal(
    await picker.locator('.language-options-inline .language-option.is-selected').innerText(),
    'Python 3',
  )
  await page.locator('.plain-code-editor').fill('print(42)')
  await page.getByRole('button', { name: '提交', exact: true }).click()
  await page.waitForURL('**/submissions/*')
  assert.equal(writes.at(-1).body.language, 'python/3')

  await page.goto(`${base}/problems/cpp-17-only/submit`)
  await languageMenu()
  assert.equal(
    await picker.locator('.language-options-inline .language-option.is-selected').innerText(),
    'Python 3',
    'submitting another language updates the global remembered preference',
  )

  // Existing per-problem draft stays higher priority than global preference.
  await page.goto(`${base}/problems/configured-language/submit`)
  await languageMenu()
  assert.equal(
    await picker.locator('.language-options-inline .language-option.is-selected').innerText(),
    'C++ 20',
  )

  await page.goto(`${base}/problems/empty-language/submit`)
  await page.waitForFunction(() => document.querySelector('.language-picker .language-trigger')?.disabled)
  assert.equal(await page.getByRole('button', { name: '提交', exact: true }).isDisabled(), true)

  assert.deepEqual(errors, [])
  console.log('Problem language and publication browser regressions passed')
} finally {
  await browser.close()
}
