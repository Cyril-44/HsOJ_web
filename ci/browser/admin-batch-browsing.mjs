import assert from 'node:assert/strict'
import { chromium } from 'playwright'

const base = process.env.SMOKE_URL
assert(base)
const admin = {
  id: '00000000-0000-4000-8000-000000000001',
  email: 'admin@example.com',
  displayName: 'Admin',
  role: 'admin',
  isActive: true,
  preferredLocale: 'en-US',
  defaultCodeOpen: false,
}
const token = `header.${Buffer.from(JSON.stringify({ sub: admin.id, exp: 1999999999 })).toString('base64url')}.signature`
const batchId = '00000000-0000-4000-8000-000000000010'
const browser = await chromium.launch({ headless: true })
try {
  const context = await browser.newContext({
    viewport: { width: 1200, height: 900 },
  })
  await context.addInitScript((value) => {
    localStorage.setItem('oj.accessToken', value)
    localStorage.setItem('oj.locale', 'en-US')
  }, token)
  await context.route(/.*/, async (route) => {
    const url = new URL(route.request().url())
    if (!url.pathname.startsWith('/api/')) return route.continue()
    const path = url.pathname.slice(4)
    const send = (data) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ data }),
      })
    if (path === '/auth/me') return send(admin)
    if (path === '/auth/recaptcha-policy')
      return send({
        deploymentEnabled: false,
        revision: { revisionNo: 1, enabled: {} },
        catalog: [],
      })
    if (path === '/auth/capabilities')
      return send({ registrationEnabled: true })
    if (path === '/admin/submissions/batches')
      return send({
        items: [
          {
            id: batchId,
            contestId: 'c1',
            contestTitle: 'Fixture contest',
            ownerId: admin.id,
            ownerName: 'Admin',
            createdAt: '2026-11-01T00:00:00Z',
            status: 'done',
            totalContestants: 1,
            totalSolutions: 3,
            totalProblems: 3,
            skippedCount: 0,
          },
        ],
        total: 1,
        page: 1,
        pageSize: 50,
      })
    if (path === `/admin/submissions/batches/${batchId}`)
      return send({
        batch: {
          id: batchId,
          contestId: 'c1',
          contestTitle: 'Fixture contest',
          ownerId: admin.id,
          ownerName: 'Admin',
          createdAt: '2026-11-01T00:00:00Z',
          status: 'done',
          totalContestants: 1,
          totalSolutions: 3,
          totalProblems: 3,
          skippedCount: 0,
        },
        problemLabels: [
          'tree',
          'Apple',
          'bag',
          ...Array.from(
            { length: 8 },
            (_, index) => `Very long problem label ${index + 1}`,
          ),
        ],
        contestants: [
          {
            name: 'Ada',
            programs: [
              {
                label: 'tree',
                submissionId: 'child-1',
                status: 'done',
                verdict: 'accepted',
                score: 10,
                maxScore: 10,
              },
              {
                label: 'Apple',
                status: 'done',
                verdict: 'wrong_answer',
                score: 0,
                maxScore: 10,
              },
              {
                label: 'bag',
                submissionId: 'child-3',
                status: 'failed',
                verdict: 'system_error',
                score: 3,
                maxScore: 10,
              },
            ],
          },
        ],
        total: 1,
        page: 1,
        pageSize: 1,
      })
    if (path === `/admin/submissions/batches/${batchId}/log`)
      return send({
        logs: [
          {
            cursor: 1,
            kind: 'skipped',
            path: '__MACOSX/Ada/tree.cpp',
            reason: 'unsupported_file',
            finishedAt: '2026-11-01T00:00:01Z',
          },
          {
            cursor: 2,
            kind: 'result',
            contestant: 'ADA (not on detail page)',
            label: 'TREE',
            submissionId: '00000000-0000-4000-8000-000000000099',
            verdict: 'accepted',
            score: 10,
            maxScore: 10,
            finishedAt: '2026-11-01T00:00:02Z',
          },
        ],
        nextCursor: 2,
        hasMore: false,
        activePrograms: [],
      })
    if (path === '/admin/submissions')
      return send({ items: [], total: 0, page: 1, pageSize: 50 })
    if (path === '/problems/catalog/languages') return send({ items: [] })
    return send({ items: [] })
  })
  const page = await context.newPage()
  await page.goto(`${base}/admin/submissions?kind=batch`)
  await page.getByRole('link', { name: 'Fixture contest' }).waitFor()
  await page.getByRole('link', { name: 'Fixture contest' }).click()
  await page.getByRole('tab', { name: /Contestants/ }).waitFor()
  assert.equal(
    await page.locator('#admin-batch-panel-contestants .pagination').count(),
    0,
    'participant pagination is removed from Admin Batch detail',
  )
  assert.equal(
    await page.locator('.admin-batch-tab .tab-count').count(),
    0,
    'Admin Batch tabs do not show count badges',
  )
  const problemHeaders = (
    await page.locator('#admin-batch-panel-contestants thead th').allInnerTexts()
  ).slice(1, 4)
  assert.deepEqual(
    problemHeaders,
    ['tree', 'Apple', 'bag'],
    'configured problem order and casing are preserved',
  )
  await page.getByRole('link', { name: /accepted.*10 \/ 10/i }).waitFor()
  assert.equal(await page.locator('.program-link.legacy').isDisabled(), true)
  assert.ok((await page.getByRole('button', { name: 'Missing' }).count()) > 0)
  assert.equal(await page.locator('#admin-batch-panel-contestants .program-score--full').count(), 1)
  assert.equal(await page.locator('#admin-batch-panel-contestants .program-score--zero').count(), 1)
  assert.equal(await page.locator('#admin-batch-panel-contestants .program-score--partial').count(), 1)
  assert.equal(await page.locator('.program-pending').count(), 0)
  await page.getByRole('link', { name: /system error.*3 \/ 10/i }).waitFor()

  // Switch to Logs tab and verify the 4-column Batch log header, rows, and clickable non-skipped link.
  await page.getByRole('tab', { name: /Batch log/ }).click()
  assert.deepEqual(
    await page.locator('.batch-log-table thead th').allInnerTexts(),
    ['Time', 'Contestant', 'Problem', 'Status'],
  )
  await page.locator('.batch-log-table').getByText('__MACOSX/Ada/tree.cpp').waitFor()
  await page
    .locator('.batch-log-table')
    .getByText('ADA (not on detail page)', { exact: true })
    .waitFor()
  const logResultLink = page.locator('.batch-log-table a.log-status-link')
  assert.equal(await logResultLink.count(), 1, 'non-skipped log row links to testcase detail')
  assert.equal(
    await logResultLink.first().getAttribute('href'),
    '/submissions/00000000-0000-4000-8000-000000000099',
    'log uses its direct submission ID even when contestant and label do not match loaded detail casing',
  )
  assert.equal(
    await page.locator('.batch-log-table .log-skip-reason a').count(),
    0,
    'skipped log status remains text',
  )
  await logResultLink.first().click()
  await page.waitForURL(/\/submissions\/00000000-0000-4000-8000-000000000099$/)
  await page.goBack()
  await page.getByRole('tab', { name: /Batch log/ }).waitFor()
  assert.equal(
    await page.locator('.batch-log .pagination, .batch-log button').count(),
    0,
  )

  // Switch back to Contestants tab for mobile scroll & child navigation checks.
  await page.getByRole('tab', { name: /Contestants/ }).click()
  await page.setViewportSize({ width: 390, height: 844 })
  assert.equal(
    await page
      .locator('.batch-table-scroll')
      .evaluate((node) => node.scrollWidth > node.clientWidth),
    true,
  )
  await page.locator('.batch-table-scroll').focus()
  assert.equal(
    await page
      .locator('.batch-table-scroll')
      .evaluate((node) => node === document.activeElement),
    true,
  )
  await page.getByRole('link', { name: /accepted/i }).click()
  await page.waitForURL(/\/submissions\/child-1$/)
  await context.close()
  const denied = await browser.newPage()
  const user = { ...admin, role: 'moderator' }
  const userToken = `header.${Buffer.from(JSON.stringify({ sub: user.id, exp: 1999999999 })).toString('base64url')}.signature`
  await denied.addInitScript((value) => {
    localStorage.setItem('oj.accessToken', value)
  }, userToken)
  await denied.route(/.*/, async (route) => {
    const url = new URL(route.request().url())
    if (!url.pathname.startsWith('/api/')) return route.continue()
    const path = url.pathname.slice(4)
    const data =
      path === '/auth/me'
        ? user
        : path === '/auth/recaptcha-policy'
          ? {
              deploymentEnabled: false,
              revision: { revisionNo: 1, enabled: {} },
              catalog: [],
            }
          : path === '/auth/capabilities'
            ? { registrationEnabled: true }
            : { items: [] }
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ data }),
    })
  })
  await denied.goto(`${base}/admin/submissions/batches/${batchId}`)
  await denied.waitForURL(/\/admin\/submissions$/)
  await browser.close()
  console.log(
    'Admin batch browsing: batch list, missing and legacy-disabled result buttons, child submission route, moderator guard passed',
  )
} catch (error) {
  await browser.close()
  throw error
}
