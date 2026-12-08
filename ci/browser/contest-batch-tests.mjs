import assert from 'node:assert/strict'
import { chromium } from 'playwright'

const base = process.env.SMOKE_URL
assert(base)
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
  createdAt: now,
  totalContestants: 2,
  remainingContestants: 1,
  totalSolutions: 4,
  remainingSolutions: 3,
  totalProblems: 2,
  remainingProblems: 1,
  status: 'running',
  problemLabels: ['tree', 'Apple'],
  problemProgress: [
    { label: 'tree', completed: 1, running: 1, total: 2 },
    { label: 'Apple', completed: 0, running: 1, total: 2 },
  ],
  activePrograms: [
    { contestant: 'Alice', label: 'tree', phase: 'compiling', completed: 0, total: 12 },
    { contestant: 'Bob', label: 'Apple', phase: 'judging', completed: 7, total: 20 },
  ],
  entries: [
    { contestant: 'Alice', label: 'tree', status: 'running', verdict: 'compiling', score: 0, maxScore: 100 },
    { contestant: 'Alice', label: 'Apple', status: 'queued', verdict: 'queued', score: 0, maxScore: 100 },
    { contestant: 'Bob', label: 'tree', status: 'done', verdict: 'accepted', score: 100, maxScore: 100, finishedAt: now },
    { contestant: 'Bob', label: 'Apple', status: 'running', verdict: 'judging', score: 0, maxScore: 100 },
  ],
  logs: [],
  nextCursor: 0,
  hasMore: false,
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
      data = {
        items: page === 1
          ? [{ ...batch, contestId: managerId, ownerName: 'Other Manager' }]
          : [{ ...batch, id: secondManagerBatchId, contestId: managerId, ownerName: 'Earlier Manager' }],
        total: 21,
        page,
        pageSize: 20,
      }
    } else if (path === `/contests/${managerId}/batches/${batchId}`) {
      data = { ...batch, contestId: managerId, ownerName: 'Other Manager' }
    } else if (
      path === `/contests/${enabledId}/batches` &&
      request.method() === 'GET'
    )
      data = {
        items: postCount
          ? [
              postCount === 2
                ? {
                    ...preparingBatch,
                    status: 'failed',
                    preparation: {
                      error: {
                        code: 'import_rate_limited',
                        message: 'provider rate-limited download',
                      },
                    },
                  }
                : postCount < 3
                  ? preparingBatch
                  : { ...batch, status: 'running' },
            ]
          : [],
        total: postCount ? 1 : 0,
        page: Number(url.searchParams.get('page') ?? 1),
        pageSize: Number(url.searchParams.get('pageSize') ?? 20),
      }
    else if (
      path === `/contests/${enabledId}/batches` &&
      request.method() === 'POST'
    ) {
      postCount++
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
      data = preparingBatch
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
        const after = Number(url.searchParams.get('after') ?? 0)
        const logs =
          after === 0
            ? [
                {
                  cursor: 1,
                  kind: 'result',
                  contestant: 'Bob',
                  label: 'tree',
                  verdict: 'AC',
                  score: 100,
                  maxScore: 100,
                  finishedAt: now,
                },
                ...Array.from({ length: 99 }, (_, index) => ({
                  cursor: index + 2,
                  kind: 'skipped',
                  path:
                    index === 0
                      ? '__MACOSX/A/problem.cpp'
                      : `extra/skip-${index + 1}.txt`,
                  reason: 'unsupported_file',
                  finishedAt: now,
                })),
              ]
            : Array.from(
                { length: Math.min(100, 600 - after) },
                (_, index) => ({
                  cursor: after + index + 1,
                  kind: 'result',
                  contestant:
                    after >= 500 && index === 99
                      ? 'Late'
                      : `Contestant ${after + index + 1}`,
                  label: 'tree',
                  verdict: 'AC',
                  score: 100,
                  maxScore: 100,
                  finishedAt: now,
                }),
              )
        data = {
          ...batch,
          skippedCount: 99,
          remainingSolutions: logs.length ? 3 : 4,
          status: after + logs.length >= 600 ? 'done' : 'running',
          activePrograms:
            after + logs.length >= 600 ? [] : batch.activePrograms,
          logs,
          nextCursor: after + logs.length,
          hasMore: after + logs.length < 600,
        }
      }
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
    await page.locator('.problem-progress-panel').count(),
    0,
    'per-problem progress bars are removed',
  )
  assert.equal(
    await page.locator('.active-programs progress, .batch-scoreboard-table progress').count(),
    0,
    'horizontal active chips and scoreboard cells replace <progress> bars with spinner + xx/xx',
  )
  await page.getByText('Programs in progress').waitFor()
  assert.equal(await page.locator('.active-program').count(), 2)
  const [chip0Box, chip1Box] = await Promise.all([
    page.locator('.active-program').nth(0).boundingBox(),
    page.locator('.active-program').nth(1).boundingBox(),
  ])
  assert(
    chip0Box && chip1Box && Math.abs(chip0Box.y - chip1Box.y) <= 4 && chip1Box.x > chip0Box.x,
    'active contestant progress items are arranged horizontally',
  )
  assert.equal(await page.locator('.active-program .batch-spinner').count(), 2)
  assert.equal(
    await page.locator('.active-program [role="progressbar"]').first().getAttribute('aria-label'),
    'Alice, tree: 0 of 12 test cases',
  )
  assert.equal(await page.locator('.active-program .program-count').nth(0).innerText(), '0/12')
  assert.equal(await page.locator('.active-program .program-count').nth(1).innerText(), '7/20')
  assert.equal(await page.locator('.program-phase').first().innerText(), 'Compiling')
  assert.equal(await page.locator('.program-phase').nth(1).innerText(), 'Judging')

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
  assert.deepEqual(
    (await page.locator('.batch-scoreboard-table thead th').allInnerTexts()).slice(3),
    ['tree', 'Apple'],
    'scoreboard columns preserve configured problem order and casing',
  )
  assert(
    (await page.locator('.batch-scoreboard-table tbody tr').first().innerText()).includes('Bob'),
    'scoreboard ranks Bob first with 100 points',
  )
  const aliceRow = page.locator('.batch-scoreboard-table tbody tr').filter({
    hasText: 'Alice',
  })
  assert(
    (await aliceRow.locator('.board-cell-running .program-count').innerText()) === '0/12',
    'running scoreboard cell displays spinner + xx/xx',
  )
  assert.equal(
    await aliceRow.locator('.verdict--queued').count(),
    1,
    'queued scoreboard cell displays gray queued badge',
  )

  await page.locator('#contest-batch-tab-logs').click()
  assert(await page.locator('.batch-log-row').count() <= 60, 'initial log window is virtualized')
  await page.locator('.batch-log').evaluate((element) => {
    element.scrollTop = 0
    element.dispatchEvent(new Event('scroll'))
  })
  await page.getByText('__MACOSX/A/problem.cpp').waitFor()
  await page.getByText('Unsupported file').first().waitFor()
  // Verify Skip and Result rows align cleanly across all 4 columns on desktop.
  const firstResultRow = page.locator('.batch-log-row:not(.is-skipped)').first()
  const firstSkippedRow = page.locator('.batch-log-row.is-skipped').first()
  const [resCol2, skipCol2, resCol3, skipCol3, resCol4, skipCol4] = await Promise.all([
    firstResultRow.locator('.contestant-name').boundingBox(),
    firstSkippedRow.locator('.batch-skip-label').boundingBox(),
    firstResultRow.locator('.batch-label').boundingBox(),
    firstSkippedRow.locator('.batch-skip-reason').boundingBox(),
    firstResultRow.locator('.batch-result-status').boundingBox(),
    firstSkippedRow.locator('.batch-skip-path').boundingBox(),
  ])
  assert(resCol2 && skipCol2 && Math.abs(resCol2.x - skipCol2.x) <= 1, 'column 2 aligns between result and skipped rows')
  assert(resCol3 && skipCol3 && Math.abs(resCol3.x - skipCol3.x) <= 1, 'column 3 aligns between result and skipped rows')
  assert(resCol4 && skipCol4 && Math.abs(resCol4.x - skipCol4.x) <= 1, 'column 4 aligns between result and skipped rows')
  assert.equal(await page.locator('.batch-load-more, .batch-log-pages').count(), 0)
  for (const expectedCount of [200, 300, 400, 500, 600]) {
    await page.locator('.batch-log').evaluate((element) => {
      element.scrollTop = element.scrollHeight
      element.dispatchEvent(new Event('scroll'))
    })
    await page.waitForFunction(
      (count) =>
        (document.querySelector('.batch-log')?.scrollHeight ?? 0) >= count * 38,
      expectedCount,
    )
  }
  assert.equal(await page.locator('.batch-log-heading > span').count(), 1)
  assert.equal(
    await page.locator('.batch-log-heading > span').first().innerText(),
    '99 skipped',
  )
  await page.locator('.batch-log').evaluate((element) => {
    element.scrollTop = element.scrollHeight
    element.dispatchEvent(new Event('scroll'))
  })
  await page.getByRole('log', { name: 'Judging log' }).getByText('Late').waitFor()
  assert(await page.locator('.batch-log-row').count() <= 60, 'log virtualizes hundreds of loaded rows')
  await page.locator('.batch-log').evaluate((element) => { element.scrollTop = 0; element.dispatchEvent(new Event('scroll')) })
  await page.locator('.batch-log').evaluate((element) => {
    element.scrollTop = 0
    element.dispatchEvent(new Event('scroll'))
  })
  await page.getByText('__MACOSX/A/problem.cpp').waitFor()
  await page.locator('.batch-log').evaluate((element) => {
    element.scrollTop = 0
    element.dispatchEvent(new Event('scroll'))
  })
  await page.getByText('__MACOSX/A/problem.cpp').waitFor()
  await page.setViewportSize({ width: 390, height: 844 })
  const logWidth = await page
    .locator('.batch-log')
    .evaluate((element) => [element.clientWidth, element.scrollWidth])
  assert(
    logWidth[1] <= logWidth[0] + 1,
    'mobile completion log has no horizontal scrolling',
  )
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
  await page.getByText('Other Manager').waitFor({ state: 'attached' })
  assert.equal(managerBatchReads, 1, 'contest managers load batch history without batch_test')
  assert.equal(
    await page.getByRole('button', { name: /Upload batch files/ }).count(),
    0,
    'batch_test remains required to stage new batch uploads',
  )
  await page.getByRole('button', { name: 'Load more runs' }).click()
  await page.getByText('Earlier Manager').waitFor({ state: 'attached' })
  assert.equal(managerBatchReads, 2, 'contest managers can page through all batch runs')
  assert.deepEqual(errors, [], 'batch-test UI has no uncaught browser errors')
  console.log(
    'PASS contest batch ZIP upload, progress and completion log; hidden without permission',
  )
} finally {
  await browser.close()
}
