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
let contest = {
  id: id(2), domainId: '0', name: 'Contest fixture', description: '**Contest introduction**',
  startsAt: new Date(Date.now() - 3600000).toISOString(), endsAt: new Date(Date.now() + 3600000).toISOString(),
  format: 'fully_open', participation: 'open', visibility: 'global', scoreBasis: 'best', scoreboardVisibility: 'live',
  ownScoreVisible: true, freezeMinutes: 0, penaltyMinutes: 0, penaltyMode: 'score', hideScoreboard: false,
  maxSubmissionsPerProblem: 0, createdBy: user.id, createdAt: now,
  problems: [{ label: 'A', problemSlug: 'private-a', points: 100 }, { label: 'B', problemSlug: 'private-b', points: 100 }],
}
const withPermissions = () => ({ ...contest, permissions: { manage: manager, registered: true, readProblems: true, submit: true, scoreboard: !contest.hideScoreboard && contest.format !== 'csp' } })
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
    const request = route.request(), pathname = new URL(request.url()).pathname
    if (!pathname.startsWith('/api/')) return route.continue()
    const path = pathname.replace(/^\/api/, ''), method = request.method()
    const body = request.postData() ? request.postDataJSON() : undefined
    if (method === 'GET') reads.push(path)
    else if (path !== '/auth/refresh') writes.push({ path, method, body })
    let data = { items: [] }
    if (path === '/auth/me') data = user
    else if (path === '/auth/refresh') data = { user, accessToken: token }
    else if (path === '/domains/0') data = { id: '0', kind: 'root', name: 'HsOJ' }
    else if (path === '/domains/0/me') data = { domainId: '0', userId: user.id, isMember: true, role: 'owner', allowPermissions: [], denyPermissions: [], globalAllowPermissions: [], globalDenyPermissions: [] }
    else if (path === `/contests/${contest.id}`) {
      if (method === 'PATCH') contest = { ...contest, ...body }
      data = withPermissions()
    } else if (path === '/contests' && method === 'POST') {
      contest = { ...contest, ...body }; data = withPermissions()
    } else if (path.startsWith(`/contests/${contest.id}/problems/`)) data = { problem: problem(path.split('/').at(-1)) }
    else if (path === `/contests/${contest.id}/submissions`) data = { items: [submission()], total: 1, page: 1, pageSize: 50 }
    else if (path === '/problems') data = { items: [{ ...problem('A'), currentRevision: problem('A').currentRevision }], total: 1, page: 1, pageSize: 10 }
    else if (path.endsWith('/scoreboard')) data = { contestId: contest.id, format: contest.format, generatedAt: now, entries: [{ rank: 1, userId: user.id, totalScore: 100, penaltyMinutes: 12, runtimeMs: 42, problems: [{ label: 'A', score: 100, isSolved: true, attempts: 1, penaltyMinutes: 12, runtimeMs: 42, submissionId: id(7) }] }], freeze: { isFrozen: false, bypassed: false } }
    else if (path === '/languages') data = { items: [{ language: 'cpp', version: '17' }] }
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
  const format = form.locator('select').nth(0), numbers = form.locator('.contest-form-grid input[type=number]')
  for (const value of ['acm', 'cf', 'csp', 'noi', 'fully_open']) {
    await format.selectOption(value)
    assert.equal(await numbers.nth(0).inputValue(), ['acm', 'cf'].includes(value) ? '60' : '0')
    assert.equal(await numbers.nth(1).inputValue(), ['acm', 'cf'].includes(value) ? '20' : '0')
  }
  for (const value of ['acm', 'cf', 'csp', 'noi', 'fully_open']) {
    await page.locator('.format-options button').filter({ hasText: value === 'fully_open' ? 'Fully Open' : value.toUpperCase() }).click()
    await page.getByRole('dialog').waitFor()
    assert((await page.getByRole('dialog').innerText()).length > 80)
    await page.keyboard.press('Escape')
  }
  const problemSearch = form.getByRole('combobox', { name: '搜索题号或题目名称' })
  await problemSearch.fill('private')
  await page.locator('.problem-search-results [role=option]').first().waitFor()
  await page.locator('.problem-search-results [role=option]').first().click()
  assert.equal(await problemSearch.inputValue(), 'private-a')
  assert(reads.includes('/problems'))
  await form.locator('input[maxlength="128"]').fill('Created contest')
  await form.locator('textarea').fill('**New introduction**')
  await form.locator('input[type=datetime-local]').nth(0).fill('2026-01-01T00:00')
  await form.locator('input[type=datetime-local]').nth(1).fill('2030-01-01T00:00')
  await form.locator('.contest-problem-input').first().locator('input').nth(1).fill('private-a')
  if (process.env.CONTEST_SCREENSHOTS) {
    await page.screenshot({ path: '/tmp/hsoj-contest-editor-desktop.png', fullPage: true })
    await page.setViewportSize({ width: 375, height: 900 })
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), true, 'editor fits a phone')
    await page.screenshot({ path: '/tmp/hsoj-contest-editor-mobile.png', fullPage: true })
    await page.setViewportSize({ width: 1440, height: 1050 })
  }
  await form.locator('button[type=submit]').click()
  await page.locator('.contest-tabs').waitFor()
  assert.equal(writes.at(-1).body.freezeMinutes, 0)
  assert.equal(writes.at(-1).body.penaltyMinutes, 0)
  assert.equal(await page.getByRole('tab').count(), 4)
  assert.equal(reads.filter(path => path.endsWith('/scoreboard')).length, 0, 'board loads only when selected')

  console.log('Manager editing persists rules, optional scoreboard and explicit zeros')
  await page.getByRole('link', { name: '编辑比赛', exact: true }).click()
  await form.waitFor()
  assert.equal(await numbers.nth(0).inputValue(), '0')
  await form.locator('textarea').fill('**Edited introduction**')
  await form.locator('select').nth(2).selectOption('submission_lock')
  await numbers.nth(1).fill('5')
  await form.locator('input[type=checkbox]').check()
  await form.locator('button[type=submit]').click()
  await page.locator('.contest-tabs').waitFor()
  assert.equal(writes.at(-1).method, 'PATCH')
  assert.equal(writes.at(-1).body.penaltyMode, 'submission_lock')
  assert.equal(writes.at(-1).body.penaltyMinutes, 5)
  assert.equal(await page.getByRole('tab').count(), 3)
  await page.getByText('Edited introduction', { exact: true }).waitFor()
  if (process.env.CONTEST_SCREENSHOTS) await page.screenshot({ path: '/tmp/hsoj-contest-desktop.png', fullPage: true })

  await page.getByRole('tab', { name: '提交记录', exact: true }).click()
  await page.locator('.contest-submissions tbody tr').first().waitFor()
  assert.equal(await page.locator('.contest-submissions tbody tr a').first().getAttribute('href'), `/submissions/${id(7)}`)
  assert.equal(await page.locator('.contest-submissions tbody').getByText('编译完成', { exact: true }).count(), 1)
  assert(reads.includes(`/contests/${contest.id}/submissions`))
  // All score links and small-print metrics refer to the selected submission.
  contest.hideScoreboard = false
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
  contest.format = 'fully_open'

  console.log('Contest problem links stay scoped, omit global stats and navigate siblings')
  manager = false
  contest.problems.push({ label: 'B', problemSlug: 'private-b', points: 100 })
  await page.reload()
  await page.getByRole('tab', { name: '题目列表', exact: true }).click()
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
  await page.locator('.case-row').waitFor()
  assert.equal(await page.locator('.case-row').first().isDisabled(), true)
  assert.equal(reads.some(path => path.endsWith('/previews')), false)
  await page.setViewportSize({ width: 375, height: 900 })
  await page.goto(`${base}/contests/${contest.id}`)
  await page.locator('.contest-tabs').waitFor()
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), true)
  if (process.env.CONTEST_SCREENSHOTS) await page.screenshot({ path: '/tmp/hsoj-contest-mobile.png', fullPage: true })
  assert.deepEqual(errors, [])
  console.log('Contest workflow passed')
} finally { await browser.close() }
