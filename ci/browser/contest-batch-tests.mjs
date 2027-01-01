import assert from 'node:assert/strict'
import fs from 'node:fs'
import nodePath from 'node:path'
import { chromium } from 'playwright'

const base = process.env.SMOKE_URL
assert(base)
const captureDir = process.env.CAPTURE_DIR || ''
if (captureDir) fs.mkdirSync(captureDir, { recursive: true })
async function maybeCapture(page, name) {
  if (!captureDir) return
  await page.screenshot({ path: nodePath.join(captureDir, name) })
}
async function switchTheme(page, target) {
  for (let i = 0; i < 3; i++) {
    const current = await page.evaluate(() => document.documentElement.dataset.theme)
    if (current === target) break
    await page.locator('button[aria-label="Toggle color theme"]').click()
    await page.waitForTimeout(150)
  }
  await page.waitForFunction((t) => document.documentElement.dataset.theme === t, target)
  await page.waitForTimeout(250)
}
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const user = {
  id: id(1),
  email: 'contestant@example.com',
  displayName: 'Contestant',
  role: 'user',
  isActive: true,
  preferredLocale: 'en-US',
}
const token = `header.${Buffer.from(JSON.stringify({ sub: user.id, exp: 1999999999 })).toString('base64url')}.signature`
const enabledId = id(2),
  disabledId = id(3),
  batchId = id(4),
  managerId = id(5)
const secondManagerBatchId = id(6)
const now = new Date().toISOString()
const batch = {
  id: batchId,
  contestId: enabledId,
  name: 'Batch test fixture',
  createdAt: now,
  totalContestants: 2,
  remainingContestants: 1,
  totalSolutions: 4,
  remainingSolutions: 3,
  totalProblems: 2,
  remainingProblems: 1,
  status: 'running',
  canTerminate: true,
  problemLabels: ['tree', 'Apple'],
  problemProgress: [
    { label: 'tree', completed: 1, running: 1, total: 2 },
    { label: 'Apple', completed: 0, running: 1, total: 2 },
  ],
  activePrograms: [
    {
      contestant: 'Alice',
      label: 'tree',
      submissionId: id(101),
      phase: 'compiling',
      completed: 0,
      total: 12,
      startedAt: now,
    },
    {
      contestant: 'Bob',
      label: 'Apple',
      submissionId: id(102),
      phase: 'judging',
      completed: 7,
      total: 20,
      startedAt: now,
    },
  ],
  entries: [
    {
      contestant: 'Alice',
      label: 'tree',
      submissionId: id(101),
      status: 'running',
      verdict: 'compiling',
      score: 0,
      maxScore: 100,
    },
    {
      contestant: 'Alice',
      label: 'Apple',
      submissionId: id(103),
      status: 'queued',
      verdict: 'queued',
      score: 0,
      maxScore: 100,
    },
    {
      contestant: 'Bob',
      label: 'tree',
      submissionId: id(104),
      status: 'done',
      verdict: 'accepted',
      score: 100,
      maxScore: 100,
      finishedAt: now,
    },
    {
      contestant: 'Bob',
      label: 'Apple',
      submissionId: id(102),
      status: 'running',
      verdict: 'judging',
      score: 0,
      maxScore: 100,
    },
  ],
  logs: [],
}
const preparingBatch = {
  ...batch,
  status: 'preparing',
  totalContestants: 0,
  remainingContestants: 0,
  totalSolutions: 0,
  remainingSolutions: 0,
  totalProblems: 0,
  remainingProblems: 0,
  activePrograms: [],
  preparation: { phase: 'building', completed: 3, total: 8 },
}
let postCount = 0
let stops = 0
let failFirstRefresh = true
let holdSnapshot = false
const isSnapshot = request =>
  request.method() === 'GET' &&
  new URL(request.url()).pathname === `/api/contests/${enabledId}/batches/${batchId}`
const releaseSnapshot = Promise.withResolvers()
let batchName = 'Batch test fixture'
let logHead = 601
const logReads = []
const errors = []
const browser = await chromium.launch({ headless: true })
try {
  const context = await browser.newContext({
    viewport: { width: 1365, height: 900 },
  })
  await context.addInitScript((value) => {
    localStorage.setItem('oj.accessToken', value)
    localStorage.setItem('oj.locale', 'en-US')
    localStorage.setItem('oj.theme', 'dark')
  }, token)
  await context.route(/\/api\//, async (route) => {
    const request = route.request(),
      url = new URL(request.url()),
      path = url.pathname.replace(/^\/api/, '')
    if (!url.pathname.startsWith('/api/')) return route.continue()
    let data = { items: [] }
    if (path === '/auth/me') data = user
    else if (path === '/auth/recaptcha-policy')
      data = {
        deploymentEnabled: false,
        groups: [],
        revision: { revisionNo: 1, enabled: {} },
        catalog: [],
      }
    else if (path === '/domains/0')
      data = { id: '0', kind: 'root', name: 'HsOJ' }
    else if (path === '/domains/0/me')
      data = {
        domainId: '0',
        userId: user.id,
        isMember: true,
        role: 'member',
        allowPermissions: [],
        denyPermissions: [],
      }
    else if (path === `/contests/${enabledId}`)
      data = {
        id: enabledId,
        name: 'Batch test fixture',
        startsAt: now,
        endsAt: now,
        format: 'fully_open',
        scoreBasis: 'best',
        scoreboardVisibility: 'live',
        ownScoreVisible: true,
        problems: [],
        createdBy: user.id,
        createdAt: now,
        permissions: {
          manage: false,
          readProblems: true,
          submit: true,
          scoreboard: true,
          registered: true,
          batchTest: true,
        },
      }
    else if (path === '/personal/files/import/domains') {
      data = { domains: ['tmpfile.link'] }
    } else if (path.startsWith('/uploads/') && path.endsWith('/events')) {
      await route.fulfill({
        status: 200,
        contentType: 'text/event-stream',
        body: 'event: stream.open\ndata: {}\n\nevent: upload.progress\ndata: {"phase":"receiving","bytes":123,"totalBytes":456}\n\n',
      })
      return
    } else if (path === `/contests/${managerId}`)
      data = {
        id: managerId,
        name: 'Manager batch history',
        startsAt: now,
        endsAt: now,
        format: 'fully_open',
        scoreBasis: 'best',
        scoreboardVisibility: 'live',
        ownScoreVisible: true,
        problems: [],
        createdBy: user.id,
        createdAt: now,
        permissions: {
          manage: true,
          readProblems: true,
          submit: true,
          scoreboard: true,
          registered: true,
          batchTest: false,
        },
      }
    else if (path === `/contests/${disabledId}`)
      data = {
        id: disabledId,
        name: 'No batch permission',
        startsAt: now,
        endsAt: now,
        format: 'fully_open',
        scoreBasis: 'best',
        scoreboardVisibility: 'live',
        ownScoreVisible: true,
        problems: [],
        createdBy: user.id,
        createdAt: now,
        permissions: {
          manage: false,
          readProblems: true,
          submit: true,
          scoreboard: true,
          registered: true,
          batchTest: false,
        },
      }
    else if (
      path === `/contests/${managerId}/batches` &&
      request.method() === 'GET'
    ) {
      const page = Number(url.searchParams.get('page') ?? 1)
      assert.equal(url.searchParams.get('pageSize'), '20')
      data = {
        items: page === 1
          ? Array.from({ length: 20 }, (_, index) => ({
              ...batch,
              id: index === 0 ? batchId : id(300 + index),
              canTerminate: false,
              contestId: managerId,
              name: index === 0 ? 'Manager batch history' : `Earlier batch ${index}`,
              ownerName: index === 0 ? 'Other Manager' : 'Contest manager',
              status: index === 0 ? 'running' : 'done',
            }))
          : [{ ...batch, canTerminate: false, id: secondManagerBatchId, contestId: managerId, name: 'Earlier run', ownerName: 'Earlier Manager' }],
        total: 21,
        page,
        pageSize: 20,
      }
    } else if (path === `/contests/${managerId}/batches/${secondManagerBatchId}`) {
      data = { ...batch, id: secondManagerBatchId, canTerminate: false, contestId: managerId, name: 'Earlier run', ownerName: 'Earlier Manager' }
    } else if (path === `/contests/${managerId}/batches/${batchId}`) {
      data = { ...batch, canTerminate: false, contestId: managerId, name: 'Manager batch history', ownerName: 'Other Manager' }
    } else if (
      path === `/contests/${enabledId}/batches` &&
      request.method() === 'GET'
    ) {
      if (postCount === 1 && failFirstRefresh) {
        failFirstRefresh = false
        return route.fulfill({ status: 503, json: { error: { code: 'unavailable' } } })
      }
      data = {
        items: postCount
          ? [
              postCount === 2
                ? {
                    ...preparingBatch,
                    name: batchName,
                    status: 'failed',
                    preparation: {
                      error: {
                        code: 'import_rate_limited',
                        message: 'provider rate-limited download',
                      },
                    },
                  }
                : postCount < 3
                  ? { ...preparingBatch, name: batchName }
                  : { ...batch, name: batchName, status: 'running' },
            ]
          : [],
        total: postCount ? 1 : 0,
        maxUploadBytes: 1024 ** 3,
        page: Number(url.searchParams.get('page') ?? 1),
        pageSize: Number(url.searchParams.get('pageSize') ?? 20),
      }
    } else if (
      path === `/contests/${enabledId}/batches` &&
      request.method() === 'POST'
    ) {
      // The retry reuses the failed fixture without advancing to the stitched upload.
      if (postCount !== 2 || !request.headers()['content-type']?.includes('application/json')) postCount++
      const ct = request.headers()['content-type'] ?? ''
      if (postCount === 1) {
        assert.match(
          ct,
          /multipart\/form-data/,
          'first ZIP must be uploaded as multipart form data',
        )
      } else if (postCount === 2) {
        assert.match(
          ct,
          /application\/json/,
          'second import must submit JSON link payload',
        )
        assert.equal(
          request.postDataJSON().url,
          'https://tmpfile.link/batch.zip',
        )
      } else {
        assert.match(
          ct,
          /multipart\/form-data/,
          'stitched multi-upload submits multipart form data',
        )
        const rawBody = request.postDataBuffer()?.toString('utf8') ?? ''
        assert(
          rawBody.includes('name="manifest"') &&
            rawBody.includes('"BJ-01/tree.cpp"') &&
            rawBody.includes('name="archive"') &&
            rawBody.includes('name="loose"'),
          'stitched payload must include manifest, archive, and loose parts',
        )
      }
      data = { ...preparingBatch, name: batchName }
    } else if (
      path === `/contests/${enabledId}/batches/${batchId}` &&
      request.method() === 'PATCH'
    ) {
      const payload = request.postDataJSON()
      batchName = (payload?.name ?? '').trim() || 'Batch test fixture'
      data = { ...batch, name: batchName }
    } else if (path === `/contests/${enabledId}/batches/${batchId}/terminate`) {
      assert.equal(request.method(), 'POST')
      assert.ok(request.postDataJSON().reason)
      stops++
      data = { ...batch, name: batchName, status: 'terminated', canTerminate: false }
    } else if (path === `/contests/${enabledId}/batches/${batchId}`) {
      if (postCount === 1) {
        data = preparingBatch
      } else if (postCount === 2) {
        data = {
          ...preparingBatch,
          status: 'failed',
          preparation: {
            error: {
              code: 'import_rate_limited',
              message: 'provider rate-limited download',
            },
          },
        }
      } else {
        const query = url.searchParams
        const view = query.get('view')
        const entries=batch.entries.map(e=>({...e,rank:e.contestant==='Bob'?1:2})).sort((a,b)=>url.searchParams.get('sort')==='contestant'
          ? a.contestant.localeCompare(b.contestant)*(url.searchParams.get('order')==='desc'?-1:1) : a.rank-b.rank)
        const page = Number(query.get('page') ?? 1)
        const size = Number(query.get('pageSize') ?? 20)
        const snapshot = Math.min(logHead, Number(query.get('snapshot') ?? logHead))
        const start = snapshot - (page - 1) * size
        const logs = []
        if (view === 'logs') {
          logReads.push(Object.fromEntries(query))
          for (let cursor = start; cursor > 0 && logs.length < size; cursor--) {
            if (cursor === 601 || (cursor % 7 === 0 && cursor !== 602)) {
              logs.push({
                cursor, kind: 'skipped', reason: 'unsupported_file', finishedAt: now,
                path: cursor === 601 ? '__MACOSX/A/problem.cpp' : `extra/skip-${cursor}.txt`,
              })
            } else {
              const alice = cursor === 602, bob = cursor === 600
              logs.push({
                cursor, kind: 'result', label: 'tree', verdict: 'accepted', finishedAt: now,
                contestant: alice ? 'Alice' : bob ? 'Bob' : `Contestant ${cursor}`,
                submissionId: id(alice ? 101 : bob ? 104 : 200 + cursor),
                score: alice ? 85 : 100, maxScore: 100,
              })
            }
          }
        }
        data = {
          ...batch, name: batchName, skippedCount: 86,
          ...(stops ? { status: 'terminated', canTerminate: false } : {}),
          entries: view === 'standings' ? entries : [],
          activePrograms: view === 'logs' && page > 1 ? [] : batch.activePrograms.slice(logHead >= 602 ? 1 : 0),
          logs, logPage: view === 'logs' ? { page, pageSize: size, total: snapshot, snapshot } : undefined,
        }
      }
    }
    if (holdSnapshot && isSnapshot(request)) {
      holdSnapshot = false
      await releaseSnapshot.promise
    }
    if (postCount > 0 && request.method() === 'GET' && path.startsWith(`/contests/${enabledId}/batches`))
      await new Promise((resolve) => setTimeout(resolve, 400))
    await route.fulfill({
      status:
        path.endsWith('/batches') && request.method() === 'POST' ? 202 : 200,
      contentType: 'application/json',
      body: JSON.stringify({ data }),
    })
  })
  const page = await context.newPage()
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto(`${base}/contests/${enabledId}?tab=batch`)
  await page.getByRole('tab', { name: 'Batch tests' }).waitFor()
  await page.getByText('No batch tests yet').waitFor()
  await page.getByRole('button', { name: /Upload batch files/ }).click()
  const popover = page.locator('.problem-upload-popover')
  await popover.waitFor()
  await popover.getByRole('button', { name: /Upload files directly/ }).click()
  await popover.locator('input[type=file]').first().setInputFiles({
    name: 'solutions.zip',
    mimeType: 'application/zip',
    buffer: Buffer.from('zip fixture'),
  })
  await popover.getByRole('button', { name: 'Submit', exact: true }).click()
  const post1 = page.waitForResponse(
    (res) =>
      new URL(res.url()).pathname === `/api/contests/${enabledId}/batches` &&
      res.request().method() === 'POST',
  )
  await page.getByRole('button', { name: 'Start batch test', exact: true }).click()
  await post1
  await page.locator('.upload-queue').waitFor()
  await page.getByText('Preparing submissions').waitFor()
  const retryRuns = page.locator('.batch-picker').getByRole('button', { name: 'Retry' })
  await retryRuns.click()
  await page.locator('.batch-picker .n-select:not(.n-select--disabled)').waitFor()
  assert.equal(await page.locator('.batch-stats-btn').count(), 0)
  assert.match(await page.locator('.preparation-status').innerText(), /3 \/ 8/)
  assert.match(await page.locator('.upload-queue').innerText(), /26%/, 'receiving progress comes from the server event stream')
  await page.locator('#contest-batch-tab-scoreboard').waitFor({ timeout: 5000 })
  assert.equal(postCount, 1, 'one selected archive starts one batch request')

  await page.getByRole('button', { name: /Upload batch files/ }).click()
  await popover.waitFor()
  await popover.getByRole('button', { name: /Upload from links/ }).click()
  await popover.locator('textarea').fill('https://tmpfile.link/batch.zip')
  await popover.getByRole('button', { name: 'Submit', exact: true }).click()
  const post2 = page.waitForResponse(
    (res) =>
      new URL(res.url()).pathname === `/api/contests/${enabledId}/batches` &&
      res.request().method() === 'POST',
  )
  await page.getByRole('button', { name: 'Start batch test', exact: true }).click()
  await post2
  await page.waitForFunction(
    () => document.querySelectorAll('.upload-queue li').length >= 2,
  )
  await page.getByText('The file host is rate-limiting; try again later').waitFor()
  assert.equal(await page.locator('.batch-stats-btn').count(), 0, 'failed preparation has no statistics link')
  assert(!(await page.locator('.upload-queue').innerText()).includes('https://tmpfile.link/batch.zip'), 'credential-bearing links are not copied into the upload queue')
  await page.getByRole('button', { name: 'Retry batch' }).waitFor()
  assert.equal(await page.locator('.batch-staged-item').count(), 0, 'failed batch stays separate from staging')
  // Stage unrelated input, then retry the failed URL batch in the same tab.
  await page.getByRole('button', { name: /Upload batch files/ }).click()
  await popover.getByRole('button', { name: /Upload files directly/ }).click()
  await popover.locator('input[type=file]').first().setInputFiles({
    name: 'unrelated.zip', mimeType: 'application/zip', buffer: Buffer.from('unrelated'),
  })
  await popover.getByRole('button', { name: 'Submit', exact: true }).click()
  const retry = page.waitForResponse(res =>
    new URL(res.url()).pathname === `/api/contests/${enabledId}/batches` && res.request().method() === 'POST',
  )
  await page.getByRole('button', { name: 'Retry batch' }).click()
  assert.equal((await retry).request().postDataJSON().url, 'https://tmpfile.link/batch.zip')
  assert.match(await page.locator('.batch-staged-item').innerText(), /unrelated.zip/)
  await page.reload()
  await page.getByText('The file host is rate-limiting; try again later').waitFor()
  assert.equal(postCount, 2, 'link import also creates a batch request')

  // Multi-upload stitching: stage a ZIP first, then stage loose .cpp files and combine them.
  await page.getByRole('button', { name: /Upload batch files/ }).click()
  await popover.waitFor()
  await popover.getByRole('button', { name: /Upload files directly/ }).click()
  await popover.locator('input[type=file]').first().setInputFiles({
    name: 'room1.zip',
    mimeType: 'application/zip',
    buffer: Buffer.from('zip part 1'),
  })
  await popover.getByRole('button', { name: 'Submit', exact: true }).click()
  assert.equal(await page.getByRole('button', { name: 'Retry batch' }).count(), 0, 'new files cannot retry a batch after reload')
  await page.getByRole('button', { name: /Add more files/ }).click()
  await popover.waitFor()
  await popover.getByRole('button', { name: /Upload files directly/ }).click()
  await popover.locator('input[type=file]').first().setInputFiles([
    {
      name: 'tree.cpp',
      mimeType: 'text/plain',
      buffer: Buffer.from('int main(){return 0;}'),
    },
    {
      name: 'Apple.cpp',
      mimeType: 'text/plain',
      buffer: Buffer.from('int main(){return 0;}'),
    },
  ])
  await popover.getByRole('button', { name: 'Submit', exact: true }).click()
  assert.equal(await page.locator('.batch-staged-item').count(), 2, 'two upload batches are staged together')
  await page.locator('.staged-contestant-field input').fill('BJ-01')
  const post3 = page.waitForResponse(
    (res) =>
      new URL(res.url()).pathname === `/api/contests/${enabledId}/batches` &&
      res.request().method() === 'POST',
  )
  await page.getByRole('button', { name: 'Start batch test', exact: true }).click()
  await post3
  await page.waitForFunction(() => document.querySelectorAll('.upload-queue li').length >= 3)
  assert.equal(postCount, 3, 'stitched ZIP + loose files submits as one combined batch request')

  assert.match(
    await page.locator('.batch-counts').innerText(),
    /1[\s\S]*contestants remaining \/ 2[\s\S]*3[\s\S]*programs remaining \/ 4/,
  )
  assert.equal(
    await page.getByRole('button', { name: 'Stop batch' }).count(),
    1,
    'the batch owner can terminate an active batch when the server grants it',
  )
  assert.equal(
    await page.locator('.problem-progress-panel').count(),
    0,
    'per-problem progress bars are removed',
  )
  assert.equal(
    await page.locator('.active-programs').count(),
    0,
    'standalone real-time active programs section is removed from scoreboard',
  )

  const stop = page.locator('.batch-stop-btn')
  const confirm = page.getByRole('dialog', { name: 'Stop batch' })
  assert.equal(await page.locator('.batch-stats-btn').count(), 0)
  await stop.click()
  await confirm.getByRole('button', { name: 'Cancel' }).click()
  await confirm.waitFor({ state: 'hidden' })
  assert.equal(stops, 0, 'cancelling Stop batch does not submit a request')

  const [uploadBox, renameBox, pickerBox] = await Promise.all([
    page.locator('.batch-upload').boundingBox(),
    page.locator('.batch-rename').boundingBox(),
    page.locator('.batch-picker').boundingBox(),
  ])
  assert(
    uploadBox &&
      renameBox &&
      pickerBox &&
      uploadBox.x + uploadBox.width <= renameBox.x + 1 &&
      renameBox.x + renameBox.width <= pickerBox.x + 1,
    'rename input sits in the middle of the batch-toolbar row between upload and batch picker',
  )
  const renameInput = page.locator('.batch-rename input')
  const renameSubmit = page.locator('.batch-rename button[type="submit"]')
  assert.equal(
    await renameInput.inputValue(),
    'Batch test fixture',
    'batch name defaults to the contest name',
  )
  assert.equal(
    await renameSubmit.isDisabled(),
    true,
    'save button stays disabled until batch name changes',
  )
  // Hold a monitor response containing the old title until the rename is saved.
  holdSnapshot = true
  const [oldRead] = await Promise.all([
    page.waitForRequest(isSnapshot, { timeout: 10000 }),
    page.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))),
  ])
  const cancelled = page.waitForEvent('requestfailed', {
    predicate: req => req === oldRead,
    timeout: 10000,
  })
  await renameInput.fill('Day 1 Preliminary')
  assert.equal(await renameSubmit.isDisabled(), false)
  const renamePatch = page.waitForResponse(
    (res) =>
      new URL(res.url()).pathname ===
        `/api/contests/${enabledId}/batches/${batchId}` &&
      res.request().method() === 'PATCH',
  )
  await renameSubmit.click()
  await renamePatch
  releaseSnapshot.resolve()
  await cancelled
  assert.equal(
    await renameInput.inputValue(),
    'Day 1 Preliminary',
  )
  assert.equal(await renameSubmit.isDisabled(), true)
  assert(
    (await page.locator('.batch-picker').first().innerText()).includes(
      'Day 1 Preliminary',
    ),
    'picker option updates to renamed batch name',
  )

  assert.equal(
    await page.locator('#contest-batch-tab-scoreboard').getAttribute('aria-selected'),
    'true',
    'Scoreboard tab is active by default',
  )
  assert.equal(
    await page.locator('.batch-view-tab .tab-count').count(),
    0,
    'Scoreboard and Judging log tabs do not show count badges',
  )
  assert.equal(
    await page.locator('.batch-scoreboard-table thead th.col-rank').getAttribute('aria-sort'),
    'ascending',
    'scoreboard sorts by rank (#) ascending by default',
  )
  assert.deepEqual(
    (
      await page
        .locator('.batch-scoreboard-table thead th .sort-header-label')
        .allInnerTexts()
    ).slice(3),
    ['tree', 'Apple'],
    'scoreboard columns preserve configured problem order and casing',
  )
  assert(
    (await page.locator('.batch-scoreboard-table tbody tr').first().innerText()).includes('Bob'),
    'scoreboard ranks Bob first with 100 points',
  )
  await page.locator('[data-sort-key="contestant"]').click()
  await page.locator('.batch-scoreboard-table tbody tr').first().filter({hasText:'Alice'}).waitFor()
  assert(
    (await page.locator('.batch-scoreboard-table tbody tr').first().innerText()).includes('Alice'),
    'clicking Contestant header sorts Alice first ascending',
  )
  await page.locator('[data-sort-key="contestant"]').click()
  await page.locator('.batch-scoreboard-table tbody tr').first().filter({hasText:'Bob'}).waitFor()
  assert(
    (await page.locator('.batch-scoreboard-table tbody tr').first().innerText()).includes('Bob'),
    'clicking Contestant header again sorts descending',
  )
  await page.locator('[data-sort-key="problem:tree"]').click()
  await page.locator('.batch-scoreboard-table tbody tr').first().filter({hasText:'Bob'}).waitFor()
  assert(
    (await page.locator('.batch-scoreboard-table tbody tr').first().innerText()).includes('Bob'),
    'clicking problem column header sorts by that problem score',
  )
  await page.locator('[data-sort-key="rank"]').click()
  assert.equal(
    await page.locator('.batch-scoreboard-table thead th.col-rank').getAttribute('aria-sort'),
    'ascending',
    'clicking # header restores default rank ascending order',
  )

  const aliceRow = page.locator('.batch-scoreboard-table tbody tr').filter({
    hasText: 'Alice',
  })
  const bobRow = page.locator('.batch-scoreboard-table tbody tr').filter({
    hasText: 'Bob',
  })
  assert.equal(
    await aliceRow.locator('.board-progress-count').innerText(),
    '0/12',
    'running/compiling scoreboard cell displays xx/xx progress',
  )
  assert.equal(
    await aliceRow.locator('.verdict--queued .verdict-label').innerText(),
    'Queueing',
    'queued scoreboard cell displays unified Queueing label',
  )
  assert.equal(
    await aliceRow.locator('.verdict--compiling .verdict-label').innerText(),
    'Preparing and compiling',
    'compiling scoreboard cell displays Preparing and compiling label',
  )
  assert.equal(
    await bobRow.locator('.verdict--running .verdict-label').innerText(),
    'Running',
    'running scoreboard cell displays unified Running label',
  )
  const [queuedColor, compilingColor, runningColor] = await Promise.all([
    aliceRow.locator('.verdict--queued').evaluate((el) => getComputedStyle(el).color),
    aliceRow.locator('.verdict--compiling').evaluate((el) => getComputedStyle(el).color),
    bobRow.locator('.verdict--running').evaluate((el) => getComputedStyle(el).color),
  ])
  assert.notEqual(queuedColor, runningColor, 'Queueing and Running use distinct colors')
  assert.notEqual(compilingColor, runningColor, 'Compiling and Running use distinct colors')
  assert.equal(
    await page.locator('.batch-scoreboard-table .verdict-spinner').count(),
    0,
    'scoreboard active cells do not use the infinite spinner',
  )
  assert.equal(
    await bobRow
      .locator('.verdict--running .verdict-progress-value')
      .getAttribute('stroke-dasharray'),
    '35 100',
    'running scoreboard cell shows a ring proportional to completed/total',
  )

  const boardStatusLink = aliceRow.locator('a.board-status-link').first()
  assert.equal(
    await boardStatusLink.getAttribute('href'),
    `/submissions/${id(101)}`,
    'authorized scoreboard cell links to child submission detail',
  )
  assert.equal(
    await boardStatusLink.evaluate((el) => getComputedStyle(el).borderTopWidth),
    '0px',
    'scoreboard status+score control has no outer border box',
  )
  await maybeCapture(page, 'contest-batch-scoreboard-dark.png')
  await switchTheme(page, 'light')
  await maybeCapture(page, 'contest-batch-scoreboard-light.png')

  await page.locator('#contest-batch-tab-logs').click()
  const log = page.getByRole('log', { name: 'Judging log' })
  const rows = log.locator('.batch-log-row')
  const perPage = page.getByRole('group', { name: 'Per page' })
  const pager = page.locator('.log-paging .pagination-bar')
  const activeRow = (name) => page.locator('.batch-live .is-active').filter({ hasText: name })
  const waitForHead = async (cursor) => {
    await page.waitForFunction(
      (id) => document.querySelector('.batch-log-row')?.getAttribute('data-cursor') === String(id),
      cursor,
    )
  }
  await waitForHead(601)
  assert.equal(await rows.count(), 20)
  assert.equal(await log.locator('.is-fresh').count(), 0, 'the initial page does not animate')
  assert.deepEqual(await perPage.getByRole('button').allTextContents(), ['20', '50', '100', '200'])
  assert.equal(await rows.first().locator('.batch-skip-path').innerText(), '__MACOSX/A/problem.cpp')
  assert.equal(await rows.nth(1).locator('a').getAttribute('href'), `/submissions/${id(104)}`)
  assert.equal(await activeRow('Alice').getByRole('progressbar').getAttribute('aria-label'), 'Alice, tree: 0 of 12 test cases')
  assert.equal(await activeRow('Bob').locator('.log-progress-count').innerText(), '7/20')
  await maybeCapture(page, 'contest-batch-logs-light.png')
  await switchTheme(page, 'dark')
  await maybeCapture(page, 'contest-batch-logs-dark.png')

  logHead = 602
  await waitForHead(602)
  assert.equal(await log.evaluate((el) => el.scrollTop), 0, 'a reader at the top sees the new record immediately')
  assert.match(await rows.first().innerText(), /Alice/)
  assert.match(await rows.first().innerText(), /85 \/ 100/)
  assert.equal(await rows.nth(1).getAttribute('data-cursor'), '601', 'the newest result precedes the last skip')
  assert.match(
    (await rows.first().getAttribute('class')) ?? '',
    /\bis-fresh\b/,
    'a newly completed program animates into the log',
  )
  assert.doesNotMatch(
    (await rows.nth(1).getAttribute('class')) ?? '',
    /\bis-fresh\b/,
    'records already shown do not replay the arrival animation',
  )
  await activeRow('Alice').waitFor({ state: 'detached' })
  assert.equal(await rows.count(), 20)
  for (const size of [50, 100, 200, 20]) {
    await perPage.getByRole('button', { name: String(size), exact: true }).click()
    await page.waitForFunction((n) => document.querySelectorAll('.batch-log-row').length === n, size)
    assert.equal(logReads.at(-1).pageSize, String(size))
  }
  await pager.getByRole('button', { name: 'Page 2', exact: true }).click()
  await waitForHead(582)
  assert.equal(logReads.at(-1).snapshot, '602')
  assert.equal(await page.locator('.batch-live').count(), 0)

  logHead = 603
  await pager.getByRole('button', { name: 'Page 3', exact: true }).click()
  await waitForHead(562)
  assert.equal(logReads.at(-1).snapshot, '602', 'browsing older pages keeps the same snapshot')
  await pager.getByRole('button', { name: 'Page 2', exact: true }).click()
  await waitForHead(582)
  await pager.getByRole('button', { name: 'Page 1', exact: true }).click()
  await waitForHead(603)
  assert.equal(logReads.at(-1).snapshot, undefined, 'returning to page one resumes live updates')
  await page.setViewportSize({ width: 390, height: 844 })
  await switchTheme(page, 'light')
  const logWidth = await page
    .locator('.batch-log')
    .evaluate((element) => [element.clientWidth, element.scrollWidth])
  assert(
    logWidth[1] <= logWidth[0] + 1,
    'mobile completion log has no horizontal scrolling',
  )
  const scoreFits = await rows.first().evaluate(row => {
    const score = row.querySelector('.batch-score').getBoundingClientRect()
    const bounds = row.getBoundingClientRect()
    return score.right <= bounds.right && score.bottom <= bounds.bottom
  })
  assert.ok(scoreFits, 'the mobile log shows the full score')
  const mobileToolbarOverflow = await page
    .locator('.batch-toolbar')
    .evaluate((el) => el.scrollWidth > el.clientWidth + 1)
  assert.equal(mobileToolbarOverflow, false, 'mobile batch toolbar fits without overflow')
  const openQueue = page.locator('.upload-queue .queue-heading[aria-expanded="true"]')
  if (await openQueue.isVisible()) await openQueue.click()
  await page.locator('.log-paging').evaluate(el => el.scrollIntoView({ block: 'center' }))
  await maybeCapture(page, 'contest-batch-logs-mobile.png')
  await page.locator('.batch-toolbar').evaluate(el => el.scrollIntoView({ block: 'center' }))
  await maybeCapture(page, 'batch-toolbar-mobile.png')
  await stop.click()
  await confirm.getByText(/Day 1 Preliminary/).waitFor()
  assert.equal(stops, 0, 'opening the confirmation does not terminate the batch')
  if (captureDir) await page.waitForTimeout(300)
  assert.ok(await confirm.evaluate((el) => {
    const rect = el.getBoundingClientRect()
    return rect.left >= 0 && rect.right <= innerWidth && rect.top >= 0 && rect.bottom <= innerHeight
  }), 'the stop confirmation stays inside the mobile viewport')
  await maybeCapture(page, 'batch-stop-mobile.png')
  await confirm.getByRole('button', { name: 'Confirm' }).click()
  await page.locator('.batch-stats-btn').waitFor()
  assert.equal(stops, 1)
  assert.equal(await stop.count(), 0)
  await page.goto(`${base}/contests/${disabledId}?tab=batch`)
  await page.getByRole('heading', { name: 'No batch permission' }).waitFor()
  assert.equal(
    await page.getByRole('tab', { name: 'Batch tests' }).count(),
    0,
    'unauthorized users do not see the batch-test tab',
  )
  let managerBatchReads = 0
  page.on('request', (request) => {
    if (
      new URL(request.url()).pathname === `/api/contests/${managerId}/batches` &&
      request.method() === 'GET'
    ) managerBatchReads++
  })
  await page.goto(`${base}/contests/${managerId}?tab=batch`)
  await page.getByRole('tab', { name: 'Batch tests' }).waitFor()
  const picker = page.locator('.batch-picker')
  const menu = page.locator('.batch-picker-menu')
  await picker.getByText(/Other Manager/).waitFor({ state: 'attached' })
  assert.equal(managerBatchReads, 1, 'contest managers load batch history without batch_test')
  assert.equal(
    await page.getByRole('button', { name: 'Stop batch' }).count(),
    0,
    'delegated batch viewers without the server termination flag do not see the action',
  )
  assert.equal(
    await page.getByRole('button', { name: /Upload batch files/ }).count(),
    0,
    'batch_test remains required to stage new batch uploads',
  )
  assert.equal(await page.locator('.batch-stats-btn').count(), 0)
  await renameInput.fill('Unfinished title')
  await picker.click()
  await menu.getByText(/Other Manager/).waitFor()
  assert.equal(await menu.locator('.batch-option').count(), 20)
  if (captureDir) await page.waitForTimeout(300)
  await maybeCapture(page, 'batch-picker-mobile-dark.png')
  await menu.getByRole('button', { name: 'Next page' }).click()
  await menu.getByText(/Earlier Manager/).waitFor()
  assert.equal(managerBatchReads, 2, 'contest managers can page through all batch runs')
  assert.equal(await menu.getByText(/Other Manager/).count(), 0, 'only the current page is rendered')
  assert.match(await picker.innerText(), /Other Manager/)
  assert.equal(await renameInput.inputValue(), 'Unfinished title')
  await menu.getByText(/Earlier Manager/).click()
  await menu.waitFor({ state: 'hidden' })
  assert.equal(await renameInput.inputValue(), 'Earlier run')
  await page.setViewportSize({ width: 1365, height: 900 })
  await switchTheme(page, 'light')
  await picker.click()
  await menu.getByRole('button', { name: 'Previous page' }).click()
  await menu.getByText(/Other Manager/).waitFor()
  assert.match(await picker.innerText(), /Earlier Manager/)
  assert.equal(await renameInput.inputValue(), 'Earlier run')
  if (captureDir) await page.waitForTimeout(300)
  await maybeCapture(page, 'batch-picker-light.png')
  assert.deepEqual(errors, [], 'batch-test UI has no uncaught browser errors')
  console.log(
    'PASS contest batch ZIP upload, progress and completion log; hidden without permission',
  )
} finally {
  await browser.close()
}
