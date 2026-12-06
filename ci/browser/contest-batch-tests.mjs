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
  batchId = id(4)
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
  activePrograms: [
    { contestant: 'Alice', label: 'A', phase: 'compiling', completed: 0, total: 12 },
    { contestant: 'Bob', label: 'B', phase: 'judging', completed: 7, total: 20 },
  ],
  logs: [],
  nextCursor: 0,
  hasMore: false,
}
let postCount = 0,
  detailReads = 0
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
        body: 'event: stream.open\ndata: {}\n\n',
      })
      return
    } else if (path === `/contests/${disabledId}`)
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
      path === `/contests/${enabledId}/batches` &&
      request.method() === 'GET'
    )
      data = { items: postCount ? [{ ...batch, status: 'running' }] : [] }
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
      } else {
        assert.match(
          ct,
          /application\/json/,
          'second import must submit JSON link payload',
        )
        assert.equal(
          request.postDataJSON().url,
          'https://tmpfile.link/batch.zip',
        )
      }
      data = batch
    } else if (path === `/contests/${enabledId}/batches/${batchId}`) {
      detailReads++
      const after = Number(url.searchParams.get('after') ?? 0)
      const logs =
        after === 0
          ? [
              {
                cursor: 1,
                kind: 'result',
                contestant: 'Alice',
                label: 'A',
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
          : Array.from({ length: Math.min(100, 600 - after) }, (_, index) => ({
              cursor: after + index + 1,
              kind: 'result',
              contestant: after >= 500 && index === 99 ? 'Late' : `Contestant ${after + index + 1}`,
              label: 'A',
              verdict: 'AC',
              score: 100,
              maxScore: 100,
              finishedAt: now,
            }))
      data = {
        ...batch,
        skippedCount: 99,
        remainingSolutions: logs.length ? 3 : 4,
        status: after + logs.length >= 600 ? 'done' : 'running',
        activePrograms: after + logs.length >= 600 ? [] : batch.activePrograms,
        logs,
        nextCursor: after + logs.length,
        hasMore: after + logs.length < 600,
      }
    }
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
  await page.getByRole('button', { name: /Upload test ZIP/ }).click()
  const popover = page.locator('.problem-upload-popover')
  await popover.waitFor()
  await popover.getByRole('button', { name: /Upload files directly/ }).click()
  await popover.locator('input[type=file]').setInputFiles({
    name: 'solutions.zip',
    mimeType: 'application/zip',
    buffer: Buffer.from('zip fixture'),
  })
  await popover.getByRole('button', { name: 'Submit', exact: true }).click()
  await page.locator('.upload-queue').waitFor()
  await page.locator('.batch-log-row').first().waitFor({ timeout: 5000 })
  assert.equal(postCount, 1, 'one selected archive starts one batch request')

  await page.getByRole('button', { name: /Upload test ZIP/ }).click()
  await popover.waitFor()
  await popover.getByRole('button', { name: /Upload from links/ }).click()
  await popover.locator('textarea').fill('https://tmpfile.link/batch.zip')
  await popover.getByRole('button', { name: 'Submit', exact: true }).click()
  await page.waitForFunction(
    () => document.querySelectorAll('.upload-queue li').length >= 2,
  )
  assert.equal(postCount, 2, 'link import also creates a batch request')
  assert.match(
    await page.locator('.batch-counts').innerText(),
    /1[\s\S]*contestants remaining \/ 2[\s\S]*3[\s\S]*programs remaining \/ 4/,
  )
  assert(await page.locator('.batch-log-row').count() <= 60, 'initial log window is virtualized')
  await page.getByText('Programs in progress').waitFor()
  assert.equal(await page.locator('.active-program').count(), 2)
  assert.equal(await page.locator('.active-program progress').first().getAttribute('aria-label'), 'Alice, A: 0 of 12 test cases')
  assert.equal(await page.locator('.program-phase').first().innerText(), 'Compiling')
  assert.equal(await page.locator('.program-phase').nth(1).innerText(), 'Judging')
  await page.getByText('__MACOSX/A/problem.cpp').waitFor()
  await page.getByText('Unsupported file').first().waitFor()
  assert.equal(await page.locator('.batch-load-more, .batch-log-pages').count(), 0)
  for (const expectedCount of [200, 300, 400, 500, 600]) {
    await page.locator('.batch-log').evaluate((element) => {
      element.scrollTop = element.scrollHeight
      element.dispatchEvent(new Event('scroll'))
    })
    await page.waitForFunction(
      (count) =>
        Number(document.querySelector('.batch-log-heading > span')?.textContent) >= count,
      expectedCount,
    )
  }
  assert.equal(
    await page.locator('.batch-log-heading > span').nth(1).innerText(),
    '99 skipped',
  )
  await page.locator('.batch-log').evaluate((element) => {
    element.scrollTop = element.scrollHeight
    element.dispatchEvent(new Event('scroll'))
  })
  await page.getByRole('log', { name: 'Judging log' }).getByText('Late').waitFor()
  assert(await page.locator('.batch-log-row').count() <= 60, 'log virtualizes hundreds of loaded rows')
  await page.locator('.batch-log').evaluate((element) => { element.scrollTop = 0; element.dispatchEvent(new Event('scroll')) })
  await page.getByText('__MACOSX/A/problem.cpp').waitFor()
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
  assert.deepEqual(errors, [], 'batch-test UI has no uncaught browser errors')
  console.log(
    'PASS contest batch ZIP upload, progress and completion log; hidden without permission',
  )
} finally {
  await browser.close()
}
