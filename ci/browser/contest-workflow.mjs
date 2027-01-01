// Local fixtures only: contest navigation, editable rules and result visibility.
import assert from 'node:assert/strict'
import { chromium } from 'playwright'

const base = process.env.SMOKE_URL
assert(base)
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const user = { id: id(1), email: 'contest@example.com', displayName: 'Contestant', role: 'admin', isActive: true, preferredLocale: 'zh-CN' }
const token = [Buffer.from('{"alg":"HS256"}').toString('base64url'), Buffer.from(JSON.stringify({ sub: user.id, exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64url'), 'signature'].join('.')
const now = new Date().toISOString()
let manager = true
let assignPermissions = true
let readProblems = true
let contest = {
  id: id(2), domainId: '0', name: 'Contest fixture', description: '**Contest introduction**',
  startsAt: new Date(Date.now() - 3600000).toISOString(), endsAt: new Date(Date.now() + 3600000).toISOString(),
  format: 'fully_open', aclRevisionId: id(30), configVersion: 4, scoreBasis: 'best', scoreboardVisibility: 'live',
  ownScoreVisible: true, freezeMinutes: 0, penaltyMinutes: 0, penaltyMode: 'score',
  maxSubmissionsPerProblem: 0, createdBy: user.id, createdAt: now,
  problems: [{ label: 'A', problemSlug: 'private-a', points: 100 }, { label: 'B', problemSlug: 'private-b', points: 100 }],
}
let acl = { id: id(30), contestId: id(2), revision: 1, changedBy: user.id, reason: 'initial', createdAt: now, items: [
 {id:id(31),contestId:id(2),subjectKind:'team',subjectId:id(33),permission:'view',effect:'allow',expiresAt:null,createdBy:user.id,createdAt:now},
 {id:id(32),contestId:id(2),subjectKind:'sitewide',permission:'view',effect:'allow',expiresAt:null,createdBy:user.id,createdAt:now},
] }
let invitations = [], invitationHistory = []
const withPermissions = () => ({ ...contest, permissions: { manage: manager, assignPermissions, sitewide: acl.items.some(item => item.subjectKind === 'sitewide'), registered: true, readProblems, submit: true, scoreboard: manager || !['csp','noi'].includes(contest.format) } })
const problem = label => ({
  id: id(3), slug: `private-${label.toLowerCase()}`, ownerId: id(4), bankId: id(5),
  languages: [{ language: 'cpp', version: '17' }], revisions: [], grants: [], tags: [], permissions: { edit: false, assignPermissions: false },
  currentRevisionId: id(6), currentRevision: { id: id(6), revisionNo: 1, state: 'active', publishedAt: now, visibility: 'private', typeCode: 'traditional', typeConfig: {}, timeLimitMs: 1000, memoryLimitKb: 262144, branches: [{ branch: 'Default', language: 'zh-CN', title: `Private statement ${label}`, statementMode: 'markdown', statement: `Statement for ${label}` }] },
})
let hidden = true
const submission = () => {
  const current = { id: id(8), revisionNo: 1, trigger: 'submit', status: 'done', createdAt: now,
    compilationStatus: 'succeeded', resultVisibility: hidden ? 'compile_only' : 'full', compileOutput: { fileId: id(9), preview: '\u001b[31mcompiler detail\u001b[0m', truncated: false } }
  if (!hidden) Object.assign(current, { verdictCode: 'accepted', verdict: 'accepted', score: 100, totalTimeMs: 42, maxTimeMs: 42, peakMemoryKb: 1024, cases: [{ caseId: id(10), caseNo: 1, verdict: 'accepted', verdictCode: 'accepted', score: 100, timeMs: 42, memoryKb: 1024 }] })
  return { id: id(7), contestId: contest.id, userId: user.id, problemSlug: 'private-a', language: 'cpp/17', createdAt: now, updatedAt: now, sourceAvailable: true, source: 'int main() {}', resultVisibility: current.resultVisibility, caseFilesAvailable: false, canRejudge: false, currentRevisionId: current.id, currentRevision: current, revisions: [current] }
}
const reads = [], writes = [], errors = []
const browser = await chromium.launch({ headless: true })
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1050 } })
  await context.addInitScript(token => {
    localStorage.setItem('oj.accessToken', token)
    localStorage.setItem('oj.locale', 'zh-CN')
    localStorage.setItem('oj.theme', 'dark')
    localStorage.setItem('oj.submission.disableAdvancedEditor', 'true')
  }, token)
  await context.route(/\/api\//, async route => {
    const request = route.request(), url = new URL(request.url()), pathname = url.pathname
    if (!pathname.startsWith('/api/')) return route.continue()
    const path = pathname.replace(/^\/api/, ''), method = request.method()
    const body = request.postData() ? request.postDataJSON() : undefined
    if (method === 'GET') reads.push(path)
    else if (path !== '/auth/refresh') writes.push({ path, method, body })
    let data = { items: [] }
    if (path === '/auth/recaptcha-policy') data = { deploymentEnabled: false, revision: { revisionNo: 1, enabled: {} }, catalog: [] }
    else if (path === '/auth/me') data = user
    else if (path === '/auth/refresh') data = { user, accessToken: token }
    else if (path === '/domains/0') data = { id: '0', kind: 'root', name: 'HsOJ' }
    else if (path === '/domains/0/me') data = { domainId: '0', userId: user.id, isMember: true, role: 'owner', allowPermissions: [], denyPermissions: [], globalAllowPermissions: [], globalDenyPermissions: [] }
    else if(path===`/contests/${contest.id}/history/acl`) data={items:[{id:id(62),revision:1,changedBy:user.id,reason:'initial ACL',createdAt:now,items:acl.items}],total:1}
    else if(path===`/contests/${contest.id}/history/acl/${id(62)}`) data={id:id(62),revision:1,changedBy:user.id,reason:'initial ACL',createdAt:now,items:acl.items}
    else if (path === `/contests/${contest.id}/acl`) {
      if(method==='POST') {
        assert.equal(body.expectedRevision,acl.revision)
        if(body.revokeIds) acl.items=acl.items.filter(item=>!body.revokeIds.includes(item.id))
        else for(const subject of body.subjects) for(const permission of body.permissions) acl.items.push({id:id(40+acl.revision),contestId:contest.id,subjectKind:subject.kind,...(subject.id?{subjectId:subject.id}:{}),permission,effect:body.effect,expiresAt:null,createdBy:user.id,createdAt:now})
        acl={...acl,revision:acl.revision+1}
      }
      data=acl
    } else if(path===`/contests/${contest.id}/invitations`) {
      if(method==='POST') { assert.equal(body.password,'fixture-password');invitations=[{id:id(50),contestId:contest.id,revision:1,disabled:false,createdBy:user.id,createdAt:now}];invitationHistory=[{...invitations[0],id:id(51),reason:body.reason,changedBy:user.id}]; data=invitations[0] }
      else data={items:invitations,total:invitations.length}
    } else if(path===`/contests/${contest.id}/invitations/${id(50)}/history`) data={items:invitationHistory,total:invitationHistory.length}
    else if(path===`/contests/${contest.id}/invitations/${id(50)}/restore`) {
      assert.equal(body.expectedRevision,invitations[0].revision)
      invitations=[{...invitations[0],revision:invitations[0].revision+1}]
      data=invitations[0]
    }
    else if(path===`/contests/${contest.id}/invitations/${id(50)}`) {
      const item={...invitations[0],...body,revision:invitations[0].revision+1};delete item.password;invitations=[item]
      invitationHistory=[...invitationHistory,{...item,id:id(52),reason:body.reason,changedBy:user.id}]
      data=item
    }
    else if(path===`/contests/${contest.id}/history/config`) data={items:[{id:id(60),contestId:contest.id,revision:3,reason:'older configuration',createdAt:now}],total:1,page:Number(url.searchParams.get('page')||1),pageSize:20}
    else if(path===`/contests/${contest.id}/history/config/${id(60)}`) data={id:id(60),contestId:contest.id,revision:3,reason:'older configuration',createdAt:now,config:{...contest,name:'Restored configuration'}}
    else if(path===`/contests/${contest.id}/history/config/${id(60)}/restore`) {
      assert.equal(body.expectedRevision,contest.configVersion)
      assert.match(body.reason,/恢复/)
      contest={...contest,name:'Restored configuration',configVersion:contest.configVersion+1}
      data={id:id(61),contestId:contest.id,revision:contest.configVersion,reason:body.reason,createdAt:now,config:contest}
    }
    else if(path===`/contests/invitations/${id(50)}`) data={id:id(50),contestId:contest.id,name:contest.name,format:contest.format,startsAt:contest.startsAt,endsAt:contest.endsAt}
    else if(path===`/contests/invitations/${id(50)}/accept`) {
      if(body.password!=='fixture-password') { await route.fulfill({status:403,contentType:'application/json',body:JSON.stringify({error:{code:'invitation_password_invalid',message:'Wrong invitation password'}})});return }
      data={contestId:contest.id}
    } else if (path === `/contests/${contest.id}`) {
      if (method === 'PATCH') contest = { ...contest, ...body }
      data = withPermissions()
    } else if (path === '/contests' && method === 'POST') {
      contest = { ...contest, ...body }; data = withPermissions()
    } else if (path.startsWith(`/contests/${contest.id}/problems/`)) data = { problem: problem(path.split('/').at(-1)) }
    else if (path === `/contests/${contest.id}/submissions`) data = { items: [submission()], total: 1, page: 1, pageSize: 50 }
    else if (path === '/problems') data = { items: [{ ...problem('A'), currentRevision: problem('A').currentRevision }], total: 1, page: 1, pageSize: 10 }
    else if (path === `/contests/${contest.id}/scoreboard`) data = { contestId: contest.id, format: contest.format, generatedAt: now, entries: [{ rank: 1, userId: user.id, totalScore: 100, penaltyMinutes: 12, runtimeMs: 42, problems: [{ label: 'A', score: 100, isSolved: true, attempts: 1, penaltyMinutes: 12, runtimeMs: 42, submissionId: id(7) }] }], freeze: { isFrozen: contest.format === 'acm' && contest.freezeMinutes > 0 && Date.now() < Date.parse(contest.endsAt), bypassed: false } }
    else if (path === '/problems/catalog/languages') data = { items: [{ language: 'cpp', version: '17' }] }
    else if (path === `/contests/${contest.id}/submit`) {
      await route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ error: { code: 'testdata_unpublished', message: 'Fixture submission retained' } }) }); return
    } else if (path === `/submissions/${id(7)}`) data = submission()
    else if (path === `/submissions/${id(7)}/result`) data = submission().currentRevision
    else if (path.endsWith('/events')) {
      await route.fulfill({ status: 200, contentType: 'text/event-stream', body: `data: ${JSON.stringify({ type: 'submission.snapshot', data: submission() })}\n\n` }); return
    }
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data }) })
  })
  const page = await context.newPage()
  page.setDefaultTimeout(12000)
  page.on('pageerror', error => errors.push(error.message))

  console.log('Contest defaults preserve zero and distinguish both penalties')
  await page.goto(`${base}/contests/new`)
  const form = page.locator('.contest-form')
  await form.waitFor().catch(async error => { console.error({ url: page.url(), errors, reads, body: (await page.locator('body').innerText()).slice(0, 2500) }); throw error })
  const formatName = value => value === 'fully_open' ? 'Fully Open' : value.toUpperCase()
  const format = value => form.getByRole('radio',{name:new RegExp('^'+formatName(value))})
  const numbers = form.locator('.contest-numbers input[type=number]')
  for (const value of ['acm', 'cf', 'csp', 'noi', 'fully_open']) {
    await format(value).click()
    assert.equal(await numbers.nth(0).inputValue(), ['acm', 'cf'].includes(value) ? '60' : '0')
    assert.equal(await numbers.nth(1).inputValue(), ['acm', 'cf'].includes(value) ? '20' : '0')
  }
  assert.equal(await form.getByText('参与方式',{exact:true}).count(),0,'participation modes removed')
  assert.equal(await form.locator('.format-section select').count(),0,'format selection has no redundant dropdown')
  for (const value of ['acm', 'cf', 'csp', 'noi', 'fully_open']) {
    await form.locator('.format-info').nth(['fully_open','csp','noi','acm','cf'].indexOf(value)).click()
    const guide=form.locator('.format-guide')
    await guide.waitFor()
    assert((await guide.innerText()).length>200)
    assert.equal(await guide.getByRole('table', {name:'示例排行榜'}).count(),1,'each guide includes an illustrative scoreboard'); assert.match(await guide.locator('.example-heading').innerText(), value === 'acm' ? /过题数.*罚时/ : ['csp','noi'].includes(value) ? /分数.*运行时间/ : /分数.*罚时/)
    if(value==='csp' && process.env.CONTEST_SCREENSHOTS) await page.screenshot({path:'/tmp/hsoj-contest-format-guide.png',fullPage:true})
    assert.equal(await format('fully_open').getAttribute('aria-checked'),'true','opening Info does not change the chosen format')
    await guide.getByRole('button',{name:'关闭',exact:true}).click()
  }
  await format('fully_open').focus();await format('fully_open').press('ArrowRight')
  assert.equal(await format('csp').getAttribute('aria-checked'),'true')
  await format('csp').press('Home')
  assert.equal(await format('fully_open').getAttribute('aria-checked'),'true')
  const content=await page.locator('main.content').boundingBox(), editor=await form.boundingBox()
  assert(editor.width>=content.width-42,'desktop editor uses the normal page width')
  const numericRows=await form.locator('.contest-numbers label').evaluateAll(nodes=>nodes.map(node=>node.getBoundingClientRect().y))
  assert(Math.max(...numericRows)-Math.min(...numericRows)<2,'desktop numeric fields share one row')
  assert(await numbers.evaluateAll(nodes=>nodes.every(node=>node.getBoundingClientRect().width<=210)),'numeric controls stay compact on wide screens')
  assert.equal(await form.locator('input[type=checkbox]').count(),0,'scoreboard availability follows the format')
  await form.locator('[data-contest-tab="problems"]').click()
  const labelInputs = form.locator('.contest-problem-input input[maxlength="16"]')
  assert.equal(await labelInputs.first().inputValue(), 'a', 'new contests default to a lowercase problem label')
  assert.equal(await labelInputs.first().getAttribute('autocapitalize'), 'none')
  await labelInputs.first().fill('A')
  await form.getByRole('button',{name:'添加题目',exact:true}).click()
  assert.equal(await labelInputs.nth(1).inputValue(), 'b', 'label generation skips occupied uppercase labels case-insensitively')
  await labelInputs.first().fill('a')
  await form.getByRole('button',{name:'移除题目 b',exact:true}).click()
  await page.getByRole('button',{name:'删除',exact:true}).click()
  const problemSearch = form.getByRole('combobox', { name: '搜索题号或题目名称' })
  await problemSearch.fill('private')
  await page.locator('.problem-search-results [role=option]').first().waitFor()
  await page.locator('.problem-search-results [role=option]').first().click()
  assert.equal(await problemSearch.inputValue(), 'private-a')
  assert(reads.includes('/problems'))
  await form.locator('[data-contest-tab="format"]').click()
  await form.locator('input[maxlength="128"]').fill('Created contest')
  await form.locator('textarea').fill('**New introduction**')
  const dates=form.locator('.n-date-picker input')
  await dates.nth(0).fill('2026-01-01 00:00')
  await dates.nth(1).fill('2030-01-01 00:00')
  await dates.nth(1).press('Enter')
  await page.getByRole('heading',{name:'创建比赛',exact:true}).click()
  await page.locator('.n-date-panel').waitFor({state:'hidden'})
  assert.equal(await dates.nth(0).inputValue(),'2026-01-01 00:00')
  assert.equal(await dates.nth(1).inputValue(),'2030-01-01 00:00')
  await dates.nth(0).click()
  const calendar=page.locator('.n-date-panel')
  await calendar.waitFor()
  assert.equal(await calendar.locator('.n-date-panel-calendar').count(),2)
  await calendar.getByRole('button',{name:'确认',exact:true}).click()
  await calendar.waitFor({state:'hidden'})
  await form.locator('[data-contest-tab="problems"]').click()
  assert.equal(await form.locator('.contest-problem-table thead').count(),1)
  await form.getByRole('button',{name:'添加题目',exact:true}).click()
  assert.equal(await form.locator('.contest-problem-table tbody tr').count(),2)
  await form.getByRole('button',{name:'移除题目 b',exact:true}).click()
  await page.getByRole('button',{name:'删除',exact:true}).click()
  assert.equal(await form.locator('.contest-problem-table tbody tr').count(),1)
  if (process.env.CONTEST_SCREENSHOTS) {
    await page.screenshot({ path: '/tmp/hsoj-contest-editor-desktop.png', fullPage: true })
    await page.setViewportSize({ width: 375, height: 900 })
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))))
    const mobileWidths = await page.evaluate(() => {
      const editor = document.querySelector('.contest-form')
      const table = document.querySelector('.contest-problem-fields')
      return {
        viewport: window.innerWidth,
        editor: editor?.getBoundingClientRect().width,
        table: table?.getBoundingClientRect().width,
        tableContent: table?.scrollWidth,
      }
    })
    assert(mobileWidths.editor <= mobileWidths.viewport, 'editor fits a phone')
    assert(mobileWidths.table <= mobileWidths.viewport, 'problem table stays within the editor')
    assert(mobileWidths.tableContent > mobileWidths.table, 'problem table scrolls horizontally on a phone')
    await page.screenshot({ path: '/tmp/hsoj-contest-editor-mobile.png', fullPage: true })
    await page.setViewportSize({ width: 1440, height: 1050 })
  }
  await page.locator('.page-heading').getByRole('button').click()
  assert.equal(await page.locator('.reason-panel:visible').count(), 0)
  await page.locator('.contest-tabs').waitFor()
  assert.equal(writes.at(-1).body.freezeMinutes, 0)
  assert.equal(writes.at(-1).body.penaltyMinutes, 0)
  assert(!('hideScoreboard' in writes.at(-1).body))
  assert.equal(writes.at(-1).body.startsAt,new Date('2026-01-01T00:00').toISOString())
  assert.equal(writes.at(-1).body.endsAt,new Date('2030-01-01T00:00').toISOString())
  assert.equal(writes.at(-1).body.problems[0].label, 'a', 'create payload preserves lowercase problem labels')
  assert.equal(await page.getByRole('tab').count(), 6)
  assert.equal(await page.getByRole('tab', { name: '批量测试', exact: true }).count(), 1)
  assert.equal(reads.filter(path => path.endsWith('/scoreboard')).length, 0, 'board loads only when selected')

  console.log('Manager editing persists rules, format-driven scoreboard and explicit zeros')
  await page.getByRole('link', { name: '编辑比赛', exact: true }).click()
  await form.waitFor()
  assert.equal(await numbers.nth(0).inputValue(), '0')
  await form.locator('[data-contest-tab="problems"]').click()
  const editLabels = form.locator('.contest-problem-input input[maxlength="16"]')
  await editLabels.first().fill('xY')
  await form.locator('[data-contest-tab="format"]').click()
  await form.locator('textarea').fill('**Edited introduction**')
  await form.locator('.contest-numbers select').selectOption('submission_lock')
  await numbers.nth(1).fill('5')
  await page.locator('.page-heading').getByRole('button').click()
  assert.equal(await page.locator('.reason-panel:visible').count(), 0)
  await page.locator('.contest-tabs').waitFor()
  assert.equal(writes.at(-1).method, 'PATCH')
  assert.equal(writes.at(-1).body.penaltyMode, 'submission_lock')
  assert.equal(writes.at(-1).body.penaltyMinutes, 5)
  assert.deepEqual(writes.at(-1).body.problems.map(item=>item.label), ['xY'], 'PATCH preserves mixed-case labels')
  assert.equal(await page.getByRole('tab').count(), 6)
  assert.equal(await page.getByRole('tab', { name: '批量测试', exact: true }).count(), 1)
  await page.getByText('Edited introduction', { exact: true }).waitFor()
  const contestProblemsTab = page.locator('.contest-tabs').getByRole('tab', { name: '题目列表', exact: true })
  await contestProblemsTab.click()
  await page.locator('.contest-problem-row').first().waitFor()
  assert.equal(await page.locator('.contest-problem-row').first().getAttribute('href'), `/contests/${contest.id}/problems/xY`, 'problem links preserve mixed-case labels')
  await page.locator('.contest-problem-row').first().click()
  await page.getByRole('heading', { name: 'Private statement xY', exact: true }).waitFor()
  contest.problems = [{ ...contest.problems[0], label: 'A' }]
  await page.goto(`${base}/contests/${contest.id}`)
  if (process.env.CONTEST_SCREENSHOTS) await page.screenshot({ path: '/tmp/hsoj-contest-desktop.png', fullPage: true })

  await page.getByRole('tab', { name: '提交记录', exact: true }).click()
  await page.locator('.contest-submissions .submission-row').first().waitFor()
  assert.equal(await page.locator('.contest-submissions .result-cell').first().getAttribute('href'), `/submissions/${id(7)}`)
  assert.equal((await page.locator('.contest-submissions .result-cell').first().innerText()).split('\n')[0], '编译完成')
  assert(reads.includes(`/contests/${contest.id}/submissions`))
  // All score links and small-print metrics refer to the selected submission.
  await page.reload()
  await page.getByRole('tab', { name: '排行榜', exact: true }).click()
  await page.locator('.cell-result').waitFor()
  assert.equal(await page.locator('a.cell-result').getAttribute('href'), `/submissions/${id(7)}`)
  assert.match(await page.locator('.scoreboard-table .col-total .score-detail').innerText(), /罚时/)
  contest.format = 'noi'
  manager = true
  await page.reload()
  await page.locator('.cell-result').waitFor()
  assert.match(await page.locator('.scoreboard-table .col-total .score-detail').innerText(), /42 ms/)
  assert.match(await page.locator('a.cell-result .score-detail').innerText(), /42 ms/)
  contest.format = 'csp'
  await page.reload()
  await page.getByRole('tab',{name:'排行榜',exact:true}).click()
  await page.locator('.cell-result').waitFor()
  assert.match(await page.locator('.scoreboard-table .col-total .score-detail').innerText(), /42 ms/)
  contest.format = 'fully_open'

  console.log('Contest problem links stay scoped, omit global stats and navigate siblings')
  manager = false
  contest.problems.push({ label: 'B', problemSlug: 'private-b', points: 100 })
  await page.reload()
  const problemsTab = page.locator('.contest-tabs').getByRole('tab', { name: '题目列表', exact: true })
  await problemsTab.click()
  await problemsTab.waitFor({ state: 'visible' })
  const problemsTabSelected = await problemsTab.evaluate(async element => {
    for (let attempt = 0; attempt < 30 && element.getAttribute('aria-selected') !== 'true'; attempt++)
      await new Promise(resolve => setTimeout(resolve, 20))
    return element.getAttribute('aria-selected') === 'true'
  })
  assert.equal(problemsTabSelected, true)
  const link = page.locator('.contest-problem-row').first()
  assert.equal(await link.getAttribute('href'), `/contests/${contest.id}/problems/A`)
  assert.equal(await page.getByRole('link', { name: '编辑比赛', exact: true }).count(), 0)
  await link.click()
  await page.getByRole('heading', { name: 'Private statement A', exact: true }).waitFor()
  assert.equal(await page.getByText('通过率', { exact: true }).count(), 0)
  assert.equal(await page.getByText('提交次数', { exact: true }).count(), 0)
  await page.locator('.contest-problem-navigation a').filter({ hasText: 'private-b' }).click()
  await page.getByRole('heading', { name: 'Private statement B', exact: true }).waitFor()
  await page.locator('.side-action--submit').click()
  assert.equal(await page.locator('.toolbar-check').filter({ hasText: '开源' }).count(), 0)
  await page.locator('.submit-options').getByText('个人私有提交', { exact: true }).waitFor()
  await page.locator('.plain-code-editor').fill('int main() {}')
  const submitted = page.waitForResponse(response => response.url().endsWith(`/contests/${contest.id}/submit`))
  await page.getByRole('button', { name: '提交', exact: true }).click()
  await (await submitted).finished()
  assert.equal(writes.at(-1).path, `/contests/${contest.id}/submit`)
  assert.equal(writes.at(-1).body.problemLabel, 'B')
  assert.equal(writes.at(-1).body.teamId, undefined)
  assert.equal(writes.at(-1).body.openSource, undefined)
  assert.equal(writes.some(item => item.path === '/submissions'), false)
  assert.equal(reads.some(path => /^\/problems\/private-/.test(path)), false, 'no ordinary statement fallback')

  console.log('CSP only displays compiler information; Fully Open has no file controls')
  contest.format = 'csp'
  await page.goto(`${base}/submissions/${id(7)}`)
  await page.locator('.compile-output').waitFor()
  await page.getByText('编译完成', { exact: true }).waitFor()
  await page.getByText('compiler detail', { exact: true }).waitFor()
  assert.equal(await page.locator('.submission-summary').count(), 0)
  assert.equal(await page.locator('.case-row').count(), 0)
  assert.equal(await page.getByRole('button', { name: /重测/ }).count(), 0)
  assert.equal(await page.locator('.compile-output').count(), 1)
  hidden = false
  contest.format = 'fully_open'
  await page.reload()
  await page.getByRole('button', { name: '列表视图', exact: true }).click()
  await page.locator('.case-row').waitFor()
  assert.equal(await page.locator('.case-row').first().isDisabled(), true)
  assert.equal(reads.some(path => path.endsWith('/previews')), false)
  await page.setViewportSize({ width: 375, height: 900 })
  await page.goto(`${base}/contests/${contest.id}`)
  await page.locator('.contest-tabs').waitFor()
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), true)
  if (process.env.CONTEST_SCREENSHOTS) await page.screenshot({ path: '/tmp/hsoj-contest-mobile.png', fullPage: true })
  console.log('Contest editor tabs preserve scoped access and invitation workflows')
  manager=true
  await page.setViewportSize({width:1440,height:1050})
  await page.goto(`${base}/contests/${contest.id}`)
  const editLink=page.getByRole('link',{name:'编辑比赛',exact:true})
  await editLink.waitFor()
  assert.equal(await page.locator('a[href*="/edit?tab=access"]').count(),0,'contest detail has no access and invitations shortcut')
  await editLink.click()
  await page.locator('.contest-editor-tabs').waitFor()
  await page.locator('[data-contest-tab="access"]').click()
  await page.locator('[data-contest-tab="access"][aria-selected="true"]').waitFor()
  await page.locator('.problem-grants-panel').waitFor()
  assert.equal(await page.locator('[data-contest-tab]').count(),5,'editor exposes format, problems, access, invitations and history tabs')
  assert.equal(await page.locator('.problem-grants-panel').evaluate(element=>element.closest('.contest-form')!==null),true,'access panel shares the editor card')
  assert.equal(await page.locator('#contest-editor-form .problem-grants-panel').count(),0,'access management remains outside the contest settings form')
  await page.locator('[data-contest-tab="history"]').click()
  const configHistory=page.locator('.contest-history')
  const oldConfig=configHistory.getByRole('button').filter({hasText:'older configuration'})
  await oldConfig.waitFor()
  await oldConfig.click()
  const configRestore=page.waitForResponse(response=>new URL(response.url()).pathname.endsWith(`/history/config/${id(60)}/restore`))
  await configHistory.locator('.history-detail').getByRole('button',{name:'恢复此配置',exact:true}).click()
  assert.equal(await page.locator('.reason-panel:visible').count(), 0)
  await configRestore
  assert.equal(writes.at(-1).path,`/contests/${contest.id}/history/config/${id(60)}/restore`)
  assert.equal(writes.at(-1).body.expectedRevision,4)
  assert.match(writes.at(-1).body.reason,/恢复/)
  await page.locator('[data-contest-tab="access"]').click()
  const aclWrites=()=>writes.filter(item=>item.path.endsWith('/acl'))
  const sitewideButton=page.locator('.problem-grants-panel .sitewide-button')
  await page.waitForFunction(button=>button.getAttribute('aria-pressed')==='true'&&!button.disabled,await sitewideButton.elementHandle())
  assert.equal(await sitewideButton.getAttribute('aria-pressed'),'true')
  const aclMutation=page.waitForResponse(response=>new URL(response.url()).pathname.endsWith('/acl') && response.request().method()==='POST')
  await sitewideButton.click()
  assert.equal(await page.locator('.reason-panel:visible').count(), 0)
  await aclMutation
  assert(aclWrites().at(-1).body.reason.trim().length>0)
  assert.deepEqual(aclWrites().at(-1).body.revokeIds,[id(32)])
  assert(acl.items.some(item=>item.id===id(31)),'team collaboration retained after global rule revocation')
  await sitewideButton.waitFor({state:'visible'})
  assert.equal(await sitewideButton.getAttribute('aria-pressed'),'false')
  const panel=page.locator('.problem-grants-panel')
  await panel.getByRole('button',{name:'添加权限规则',exact:true}).click()
  await panel.locator('.rule-target-row select').selectOption('sitewide')
  await panel.locator('.permission-pill').filter({hasText:'查看'}).click()
  await panel.locator('.permission-pill').filter({hasText:'批量测试'}).click()
  await panel.locator('.effect-button--deny').click()
  const batchAclMutation=page.waitForResponse(response=>new URL(response.url()).pathname.endsWith('/acl') && response.request().method()==='POST')
  await panel.getByRole('button',{name:'应用变更',exact:true}).click()
  await batchAclMutation
  assert.deepEqual(aclWrites().at(-1).body.subjects,[{kind:'sitewide'}])
  assert.deepEqual(aclWrites().at(-1).body.permissions,['batch_test'])
  assert.equal(aclWrites().at(-1).body.effect,'deny')
  assert.equal(await sitewideButton.getAttribute('aria-pressed'),'false','batch-test rules do not imply sitewide problem visibility')
  await page.locator('.problem-grants-panel .history-button').click()
  const aclHistory=page.getByRole('dialog',{name:'授权历史',exact:true})
  await aclHistory.locator('.history-list button').filter({hasText:'initial ACL'}).waitFor()
  assert(reads.includes(`/contests/${contest.id}/history/acl`),'contest ACL history uses its dedicated route')
  assert(reads.includes(`/contests/${contest.id}/history/acl/${id(62)}`),'contest ACL history detail uses its dedicated route')
  await page.keyboard.press('Escape')
  await aclHistory.waitFor({state:'hidden'})
  await page.locator('[data-contest-tab="problems"]').click()
  await page.locator('[data-editor-tab="problems"]').waitFor()
  await page.locator('[data-contest-tab="format"]').click()
  await page.locator('[data-editor-tab="format"]').waitFor()
  await page.locator('[data-contest-tab="invitations"]').click()
  const invitationPanel=page.locator('.invitations')
  await invitationPanel.waitFor()
  assert.equal(await invitationPanel.evaluate(element=>element.closest('.contest-form')!==null),true,'invitations panel shares the editor card')
  await invitationPanel.getByLabel('邀请密码',{exact:true}).fill('fixture-password')
  await invitationPanel.getByRole('button',{name:'保存',exact:true}).click()
  assert.equal(await page.locator('.reason-panel:visible').count(), 0)
  const share=invitationPanel.getByRole('link',{name:/邀请链接/})
  await share.waitFor()
  assert.equal(await share.getAttribute('href'),`${base}/contests/invitations/${id(50)}`)
  assert.equal(await invitationPanel.getByLabel('邀请密码',{exact:true}).inputValue(),'','password cleared after creation')
  assert(!await share.getAttribute('href').then(value=>value.includes('password')))
  await invitationPanel.getByRole('button',{name:'授权历史',exact:true}).click()
  await invitationPanel.getByText('#1 · 创建邀请',{exact:false}).waitFor()
  await invitationPanel.getByRole('button',{name:'禁用',exact:true}).click()
  const disableReason=page.locator('.reason-panel').last()
  const disableReasonInput=disableReason.locator('input[aria-label="操作原因"]')
  await disableReasonInput.fill('disable fixture')
  await disableReasonInput.press('Enter')
  await disableReason.waitFor({state:'hidden'})
  await invitationPanel.getByRole('button',{name:'重新启用',exact:true}).waitFor()
  await invitationPanel.getByRole('button',{name:'授权历史',exact:true}).click()
  await invitationPanel.getByText('#2 · disable fixture',{exact:false}).waitFor()
  const priorRevision=invitationPanel.locator('.history-revision').filter({hasText:'#1 · 创建邀请'})
  await priorRevision.getByRole('button',{name:'恢复',exact:true}).click()
  const restoreHint=invitationPanel.getByText(/将恢复邀请 #1 的密码、启用状态和到期时间/)
  await restoreHint.waitFor()
  const restoreWrites=()=>writes.filter(item=>item.path.endsWith('/restore'))
  const beforeRestores=restoreWrites().length
  const restoreConfirm=invitationPanel.locator('.toggle-confirm')
  await restoreConfirm.getByRole('button',{name:'取消',exact:true}).click()
  await restoreConfirm.waitFor({state:'hidden'})
  assert.equal(restoreWrites().length,beforeRestores,'cancel does not restore invitation')
  await priorRevision.getByRole('button',{name:'恢复',exact:true}).click()
  const restoreResponse=page.waitForResponse(response=>new URL(response.url()).pathname.endsWith('/restore'))
  await invitationPanel.locator('.toggle-confirm').getByRole('button',{name:'确定',exact:true}).click()
  assert.equal(await page.locator('.reason-panel:visible').count(), 0)
  await restoreResponse
  assert.equal(restoreWrites().length,beforeRestores+1)
  assert.equal(restoreWrites().at(-1).body.revisionId,id(51))
  assert.equal(restoreWrites().at(-1).body.expectedRevision,2)
  assert.equal(restoreWrites().at(-1).body.reason,'恢复')
  assert.equal('password' in restoreWrites().at(-1).body,false)
  await page.locator('[data-contest-tab="access"]').click()
  await page.locator('.problem-grants-panel').waitFor()
  console.log('Manage-only users cannot open contest ACL or invitation editor tabs')
  assignPermissions=false
  const aclReadsBefore=reads.filter(path=>path===`/contests/${contest.id}/acl`).length
  const inviteReadsBefore=reads.filter(path=>path===`/contests/${contest.id}/invitations`).length
  await page.goto(`${base}/contests/${contest.id}/edit`)
  await page.locator('.contest-editor-tabs').waitFor()
  assert.equal(await page.locator('[data-contest-tab]').count(),3,'configuration history remains available to contest managers')
  assert.equal(await page.locator('[data-contest-tab="access"]').count(),0)
  assert.equal(await page.locator('[data-contest-tab="invitations"]').count(),0)
  assert.equal(reads.filter(path=>path===`/contests/${contest.id}/acl`).length,aclReadsBefore)
  assert.equal(reads.filter(path=>path===`/contests/${contest.id}/invitations`).length,inviteReadsBefore)
  assignPermissions=true
  manager=false
  contest.format='acm'
  contest.freezeMinutes=5
  contest.endsAt=new Date(Date.now()+3000).toISOString()
  await page.goto(`${base}/contests/${contest.id}`)
  await page.getByRole('tab',{name:'排行榜',exact:true}).click()
  await page.locator('.scoreboard-table--frozen').waitFor()
  await page.locator('.scoreboard-table:not(.scoreboard-table--frozen)').waitFor({timeout:10000})
  contest.freezeMinutes=0
  console.log('Contest end transition exposes ordinary global problem links despite readProblems=false')
  readProblems=false
  contest.startsAt=new Date(Date.now()-60000).toISOString()
  contest.endsAt=new Date(Date.now()+1800).toISOString()
  await page.goto(`${base}/contests/${contest.id}?tab=problems`)
  await page.getByText(/比赛进行期间，有权参赛的选手/).waitFor()
  await page.waitForTimeout(2600)
  await page.locator('.contest-problem-row').first().waitFor()
  assert.equal(await page.locator('.contest-problem-row').first().getAttribute('href'),'/problems/private-a')
  await page.getByRole('tab',{name:'提交记录',exact:true}).click()
  await page.locator('.contest-submissions .submission-row').waitFor()
  assert.equal(await page.locator('.contest-submissions a.problem-link[href="/problems/private-a"]').count(),1,'ended submission problem links use the ordinary problem route')
  manager=false
  await page.goto(`${base}/contest-invitations/${id(50)}`)
  await page.getByRole('heading',{name:contest.name,exact:true}).waitFor()
  await page.getByLabel('邀请密码',{exact:true}).fill('wrong-password')
  await page.getByRole('button',{name:'加入比赛',exact:true}).click()
  await page.getByRole('alert').filter({hasText:'邀请密码不正确'}).waitFor()
  await page.getByLabel('邀请密码',{exact:true}).fill('fixture-password')
  await page.getByRole('button',{name:'加入比赛',exact:true}).click()
  await page.waitForURL(`${base}/contests/${contest.id}`)
  assert.equal(await page.getByRole('button',{name:'权限与邀请',exact:true}).count(),0,'ordinary entrants cannot manage ACL')
  assert(!writes.some(item=>item.path==='/teams/join-by-uuid'),'joining a contest never joins its team')
  assert.deepEqual(errors, [])
  console.log('Contest workflow passed')
} finally { await browser.close() }
