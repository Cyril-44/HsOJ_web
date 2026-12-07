// Local fixtures exercise the real page, streaming decoder and reconnect loop.
import { chromium } from 'playwright'
import assert from 'node:assert/strict'

const base = process.env.SMOKE_URL
assert(base)
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const user = { id: id(1), email: 'progress@example.com', displayName: 'Progress', role: 'admin', isActive: true, preferredLocale: 'zh-CN' }
const token = [Buffer.from('{"alg":"HS256"}').toString('base64url'), Buffer.from(JSON.stringify({ sub: user.id, exp: Math.floor(Date.now()/1000)+3600 })).toString('base64url'), 'signature'].join('.')
const initial = {
  id: id(2), revisionNo: 1, trigger: 'submit', jobId: id(3), runId: id(4), problemRevisionId: id(5), testdataRevisionId: id(6), requestedBy: user.id,
  status: 'queued', verdict: 'queued', verdictCode: 'pending', score: 0, maxScore: 100, totalTimeMs: 0, peakMemoryKb: 0, cases: [], createdAt: new Date().toISOString(), finishedAt: null,
}
const snapshot = revision => ({ id: id(7), userId: user.id, problemId: id(8), problemSlug: 'live-judge', language: 'cpp/17', currentRevisionId: revision.id, createdAt: initial.createdAt, updatedAt: initial.createdAt, sourceAvailable: true, codePermission: 'owner', source: 'int main() {}', currentRevision: revision, revisions: [revision] })
let backend = snapshot(initial)
const errors = []; let resultRequests = 0, previewRequests = 0
const browser = await chromium.launch({ headless: true })
try {
  const context = await browser.newContext({ viewport: { width: 1380, height: 1000 } })
  await context.addInitScript(token => {
    localStorage.setItem('oj.accessToken', token)
    localStorage.setItem('oj.locale', 'zh-CN')
    localStorage.setItem('oj.theme', 'dark')
    const nativeFetch = window.fetch.bind(window)
    window.__liveConnections = 0
    window.fetch = async (...args) => {
      if (!String(args[0]).endsWith('/events')) return nativeFetch(...args)
      window.__liveConnections++
      const body = new ReadableStream({ start(controller) { window.__liveController = controller } })
      return new Response(body, { status: 200, headers: { 'Content-Type': 'text/event-stream' } })
    }
    window.__livePush = snapshot => {
      const data = new TextEncoder().encode(`: heartbeat\r\n\r\nevent: submission.updated\r\ndata: ${JSON.stringify(snapshot)}\r\n\r\n`)
      for (let i=0;i<data.length;i+=7) window.__liveController.enqueue(data.slice(i,i+7))
    }
  }, token)
  await context.route(/\/api\//, async route => {
    const pathname = new URL(route.request().url()).pathname
    if (!pathname.startsWith('/api/')) return route.continue()
    const path = pathname.replace(/^\/api/, '')
    let data = { items: [] }
    if (path === '/auth/me') data = user
    else if (path === '/auth/recaptcha-policy') data = { deploymentEnabled: false, revision: { revisionNo: 1, enabled: {} }, catalog: [] }
    else if (path === '/submissions') data = { items: [backend], total: 1, page: 1, pageSize: 20 }
    else if (path === `/submissions/${id(7)}`) data = backend
    else if (path === `/submissions/${id(7)}/result`) { resultRequests++; data = backend.currentRevision }
    else if (path.endsWith('/previews')) {
      previewRequests++
      data = { artifacts: {
        input: { status: 'ready', preview: 'Final input preview', bytes: 40, truncated: false },
        answer: { status: 'ready', preview: 'Final answer preview', bytes: 40, truncated: false },
      } }
    }
    else if (path.startsWith('/problems/')) {
      await route.fulfill({ status: 403, contentType: 'application/json', body: JSON.stringify({ error: { code: 'forbidden', message: 'Fixture metadata unavailable' } }) })
      return
    }
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data }) })
  })
  const page = await context.newPage()
  page.setDefaultTimeout(10000)
  page.on('pageerror', error => errors.push(error.message))
  await page.goto(`${base}/submissions/${id(7)}`)
  await page.waitForFunction(() => window.__liveConnections === 1).catch(async error => {
    console.error({ errors, url: page.url(), body: (await page.locator('body').innerText()).slice(0, 4000), live: await page.evaluate(() => window.__liveConnections) }); throw error
  })
  await page.getByRole('button', { name: '列表视图', exact: true }).click()
  const cases = Array.from({ length: 3 }, (_, n) => ({ caseId: id(20+n), caseNo: n+1, status: 'queued', verdict: 'queued', verdictCode: 'pending', score: 0, maxScore: 100/3, timeMs: 0, wallTimeMs: 0, memoryKb: 0, exitCode: 0 }))
  const live = { ...initial, status: 'running', verdict: 'running', cases, progress: { phase: 'compiling', completed: 0, total: 3, version: '10-1' } }
  const push = async revision => { backend = snapshot(structuredClone(revision)); await page.evaluate(value => window.__livePush(value), backend) }
  await push(live)
  await page.getByText('准备与编译中', { exact: true }).waitFor()
  assert.equal(await page.locator('.case-item').count(), 3)
  cases[0].status = cases[1].status = 'running'
  live.progress = { ...live.progress, phase: 'judging', version: '10-2' }
  await push(live)
  await page.waitForFunction(() => document.querySelectorAll('.case-item--running').length === 2)
  assert.match(await page.locator('.judge-progress-running').innerText(), /#1[\s\S]*#2/)
  await page.getByRole('button', { name: '方格视图', exact: true }).click()
  await page.locator('.case-tile[data-case-no="1"]').click()
  const activeCaseDialog = page.getByRole('dialog', { name: '测试点 #1 详情' })
  await activeCaseDialog.waitFor()
  assert.equal(previewRequests, 0, 'running cases do not request unfinished artifacts')
  cases[0] = { ...cases[0], status: 'done', verdict: 'accepted', verdictCode: 'accepted', score: 100/3, timeMs: 12, artifacts: { input: { fileId: id(30), bytes: 40, truncated: false }, answer: { fileId: id(31), bytes: 40, truncated: false } } }
  live.totalTimeMs = live.maxTimeMs = 12
  live.peakMemoryKb = 2048
  live.cases = cases
  live.progress = { ...live.progress, completed: 1, version: '10-3' }
  await push(live)
  await activeCaseDialog.getByText('Final input preview', { exact: true }).waitFor()
  await activeCaseDialog.getByText('Final answer preview', { exact: true }).waitFor()
  assert.equal(previewRequests, 1, 'an open case loads artifacts when live progress publishes its final status')
  await activeCaseDialog.getByRole('button', { name: '关闭测试点详情', exact: true }).click()
  await page.waitForFunction(() => !document.querySelector('.case-modal'))
  await page.getByRole('button', { name: '列表视图', exact: true }).click()
  await page.locator('.case-item').nth(0).locator('.verdict--accepted').waitFor()
  assert.equal(await page.locator('.case-item--running').count(), 1)
  assert.match(await page.locator('.submission-summary-stats').innerText(), /最长耗时\s+12 ms/)
  // Progress uses the event stream, without periodically fetching /result.
  await page.waitForTimeout(5200)
  assert.equal(resultRequests, 0, 'submission details must not poll')
  assert.equal(await page.locator('.case-item').count(), 3)
  await page.locator('.case-item').nth(0).locator('.verdict--accepted').waitFor()
  await page.screenshot({ path: '/tmp/hsoj-realtime-progress.png', fullPage: true })
  // EOF reconnects automatically, then the persisted snapshot restores progress.
  await page.evaluate(() => window.__liveController.close())
  await page.waitForFunction(() => window.__liveConnections >= 2)
  await push(live)
  await page.reload()
  await page.waitForFunction(() => window.__liveConnections === 1)
  await page.locator('.case-item').nth(0).locator('.verdict--accepted').waitFor()
  assert.equal(await page.locator('.case-item--running').count(), 1)
  const terminal = { ...live, status: 'done', verdict: 'accepted', verdictCode: 'accepted', score: 100, totalTimeMs: 35, maxTimeMs: 23, peakMemoryKb: 4096, finishedAt: new Date().toISOString(), cases: cases.map(item => ({ ...item, status: 'done', verdict: 'accepted', verdictCode: 'accepted', score: 100/3, timeMs: item.caseNo === 1 ? 12 : item.caseNo === 2 ? 23 : 0 })), progress: { ...live.progress, completed: 3, phase: 'finished' } }
  await push(terminal)
  await page.waitForFunction(() => document.querySelectorAll('.case-item .verdict--accepted').length === 3)
  assert.equal(await page.locator('.judge-progress').count(), 0)
  assert.equal(await page.locator('.case-item--running').count(), 0)
  // Finished details keep their last result without further requests.
  assert.equal(await page.locator('.judge-progress').count(), 0)
  assert.match(await page.locator('.submission-summary-stats').innerText(), /总耗时\s+35 ms/)
  assert.match(await page.locator('.submission-summary-stats').innerText(), /最长耗时\s+23 ms/)
  assert.match(await page.locator('.submission-summary-stats').innerText(), /最大内存\s+4(?:\.0)? MiB/)
  backend = snapshot(terminal)
  const waitingItem = {
    ...snapshot(initial),
    id: id(8),
  }
  const runningItem = {
    ...snapshot({ ...initial, status: 'running', verdict: 'running', verdictCode: 'pending' }),
    id: id(9),
  }
  const listWaitRun = await context.newPage()
  await listWaitRun.route(/\/api\//, async route => {
    const path = new URL(route.request().url()).pathname.replace(/^\/api/, '')
    let data = { items: [] }
    if (path === '/auth/me') data = user
    else if (path === '/auth/recaptcha-policy') data = { deploymentEnabled: false, revision: { revisionNo: 1, enabled: {} }, catalog: [] }
    else if (path === '/submissions') data = { items: [waitingItem, runningItem], total: 2, page: 1, pageSize: 20 }
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data }) })
  })
  await listWaitRun.goto(`${base}/submissions`)
  const waitingBadge = listWaitRun.locator('.submission-row').nth(0).locator('.verdict--queued')
  const runningBadge = listWaitRun.locator('.submission-row').nth(1).locator('.verdict--running')
  await waitingBadge.waitFor()
  await runningBadge.waitFor()
  assert.equal(await listWaitRun.locator('.submission-row').nth(1).locator('.verdict-spinner').count(), 1, 'running submission displays spinner')
  const [waitBg, runBg] = await Promise.all([
    waitingBadge.evaluate(el => getComputedStyle(el).backgroundColor),
    runningBadge.evaluate(el => getComputedStyle(el).backgroundColor),
  ])
  assert.notEqual(waitBg, runBg, 'waiting (gray) and running (light blue) must have distinct colors')
  assert.equal(waitBg, 'rgb(100, 116, 139)', 'waiting badge uses gray')
  assert.equal(runBg, 'rgb(56, 189, 248)', 'running badge uses light blue')
  await listWaitRun.close()

  for (const path of ['/submissions', '/problems/live-judge/submissions']) {
    await page.goto(`${base}${path}`)
    const row = page.locator('.submission-row').first()
    await row.waitFor()
    assert.equal(await page.locator('.data-head').count(), 1, 'table column header row is visible')
    assert.match(await row.innerText(), /35 ms[\s\S]*23 ms[\s\S]*4\.0 MiB/)
    const time = row.locator('.record-time')
    assert.match(await time.innerText(), /35 ms/)
    assert.match(await row.locator('.record-longest-time').innerText(), /23 ms/)
    assert.match(await row.locator('.record-memory').innerText(), /4\.0 MiB/)
    if (path === '/submissions') {
      assert.equal(await row.locator('.problem-link').getAttribute('href'), '/problems/live-judge')
    } else {
      assert.equal(await row.locator('.problem-link').count(), 0, 'single problem submissions omit problem column')
    }
  }
  assert.deepEqual(errors, [])
  console.log('PASS: live cases, parallel statuses, no polling, reconnect and terminal ordering')
  await context.close()
} finally { await browser.close() }
