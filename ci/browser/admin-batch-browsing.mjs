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
    localStorage.setItem('oj.theme', 'light')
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
            name: 'Day 1 Preliminary',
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
    if (path === `/admin/submissions/batches/${batchId}/log`) {
      const detail = {
        batch: {
          id: batchId,
          contestId: 'c1',
          name: 'Day 1 Preliminary',
          contestTitle: 'Fixture contest',
          ownerId: admin.id,
          ownerName: 'Admin',
          createdAt: '2026-11-01T00:00:00Z',
          status: 'running',
          totalContestants: 2,
          totalSolutions: 5,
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
          {
            name: 'Ben',
            programs: [
              {
                label: 'tree',
                submissionId: 'child-4',
                status: 'running',
                verdict: 'compiling',
                score: 0,
                maxScore: 10,
              },
              {
                label: 'Apple',
                submissionId: 'child-5',
                status: 'queued',
                verdict: 'queued',
                score: 0,
                maxScore: 10,
              },
            ],
          },
        ],
        total: 2,
        page: 1,
        pageSize: 2,
      }
      const log = {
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
        activePrograms: [
          {
            contestant: 'Ben',
            label: 'tree',
            submissionId: 'child-4',
            phase: 'compiling',
            completed: 3,
            total: 10,
            startedAt: '2026-11-01T00:00:03Z',
          },
        ],
      }
      const query = new URL(route.request().url()).searchParams
      const view=query.get('view')
      let people=detail.contestants.map((c,i)=>({...c,rank:i+1}))
      if(query.get('sort')==='contestant' && query.get('order')==='desc') people.reverse()
      const pageSize = Number(query.get('pageSize') ?? 20)
      const page = Number(query.get('page') ?? 1)
      const snapshot = Math.min(2, Number(query.get('snapshot') ?? 2))
      const logs = log.logs.filter((item) => item.cursor <= snapshot).reverse()
      return send({
        ...detail.batch, skippedCount: 1, problemLabels: detail.problemLabels,
        activePrograms: view === 'logs' && page > 1 ? [] : log.activePrograms,
        entries: view === 'standings' ? people.flatMap(c => c.programs.map(p => ({ ...p, contestant: c.name, rank: c.rank }))) : [],
        logs: view === 'logs' ? logs.slice((page - 1) * pageSize, page * pageSize) : [],
        logPage: view === 'logs' ? { page, pageSize, total: logs.length, snapshot } : undefined,
      })
    }
    if (path === '/admin/submissions')
      return send({ items: [], total: 0, page: 1, pageSize: 50 })
    if (path === '/problems/catalog/languages') return send({ items: [] })
    return send({ items: [] })
  })
  const page = await context.newPage()
  await page.goto(`${base}/admin/submissions?kind=batch`)
  await page.getByRole('link', { name: 'Day 1 Preliminary' }).waitFor()
  await page.getByRole('link', { name: 'Day 1 Preliminary' }).click()
  await page.getByRole('heading', {name:'Day 1 Preliminary'}).waitFor()
  assert.equal(
    await page.locator('.batch-heading h2').innerText(),
    'Day 1 Preliminary',
    'admin batch detail heading displays custom batch name',
  )
  assert(
    (await page.locator('.batch-summary').innerText()).includes('Fixture contest'),
    'admin batch summary retains original contest title when renamed',
  )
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
  assert.equal(
    await page.locator('.active-programs').count(),
    0,
    'standalone active-programs card is removed from Admin Batch',
  )
  const problemHeaders = (
    await page
      .locator('#admin-batch-panel-contestants thead th .sort-header-label')
      .allInnerTexts()
  ).slice(3, 6)
  assert.deepEqual(
    problemHeaders,
    ['tree', 'Apple', 'bag'],
    'configured problem order and casing are preserved',
  )
  assert(
    (await page.locator('#admin-batch-panel-contestants tbody tr').first().innerText()).includes('Ada'),
    'rank sort places Ada first (total 13)',
  )
  await page.locator('#admin-batch-panel-contestants [data-sort-key="contestant"]').click()
  await page.locator('#admin-batch-panel-contestants [data-sort-key="contestant"]').click()
  await page.locator('#admin-batch-panel-contestants tbody tr').first().filter({hasText:'Ben'}).waitFor()
  assert(
    (await page.locator('#admin-batch-panel-contestants tbody tr').first().innerText()).includes('Ben'),
    'descending contestant sort places Ben first',
  )
  await page.locator('#admin-batch-panel-contestants [data-sort-key="rank"]').click()

  await page.getByRole('link', { name: /accepted.*10 \/ 10/i }).waitFor()
  assert.equal(
    await page.locator('#admin-batch-panel-contestants a.board-status-link').first().evaluate((el) => getComputedStyle(el).borderTopWidth),
    '0px',
    'admin scoreboard cell links have no outer border box',
  )
  assert.equal(await page.locator('#admin-batch-panel-contestants .board-score--full').count(), 1)
  assert.equal(await page.locator('#admin-batch-panel-contestants .board-score--zero').count(), 1)
  assert.equal(await page.locator('#admin-batch-panel-contestants .board-score--partial').count(), 1)
  assert.equal(await page.locator('#admin-batch-panel-contestants .verdict--compiling').count(), 1)
  assert.equal(await page.locator('#admin-batch-panel-contestants .verdict--queued').count(), 1)
  await page.getByRole('link', { name: /system error.*3 \/ 10/i }).waitFor()
  await maybeCapture(page, 'admin-batch-scoreboard-light.png')
  await switchTheme(page, 'dark')
  await maybeCapture(page, 'admin-batch-scoreboard-dark.png')
  await switchTheme(page, 'light')

  // Switch to Logs tab and verify the 4-column Batch log header, active progress row, and clickable non-skipped link.
  await page.getByRole('tab', { name: /Batch log/ }).click()
  await page.locator('.batch-log-head').waitFor()
  assert.deepEqual(
    await page.locator('.batch-log-head [role="columnheader"]').allInnerTexts(),
    ['Time', 'Contestant', 'Problem', 'Status'],
  )
  assert.equal(await page.locator('.batch-log-row.is-skipped').count(), 1)
  await page
    .locator('.batch-log-table')
    .getByText('ADA (not on detail page)', { exact: true })
    .waitFor()
  assert.equal(
    await page.locator('.batch-live .is-active [role="progressbar"]').count(),
    1,
    'active evaluation renders inside Admin Batch judging log with progressbar',
  )
  assert.equal(
    await page.locator('.batch-live .is-active .log-progress-count').innerText(),
    '3/10',
  )
  const logResultLink = page.locator('.batch-log-table a.log-status-link')
  assert.equal(await logResultLink.count(), 1)
  assert.equal(await page.locator('.batch-live a.log-status-link').getAttribute('href'), '/submissions/child-4')
  assert.equal(
    await logResultLink.first().getAttribute('href'),
    '/submissions/00000000-0000-4000-8000-000000000099',
    'log uses its direct submission ID even when contestant and label do not match loaded detail casing',
  )
  assert.equal(
    await logResultLink.first().evaluate((el) => getComputedStyle(el).borderTopWidth),
    '0px',
    'admin batch log status+score links have no outer border box',
  )
  assert.equal(
    await page.locator('.batch-log-row.is-skipped a').count(),
    0,
    'skipped log status remains text',
  )
  await page.getByText('__MACOSX/Ada/tree.cpp').waitFor()
  assert.deepEqual(await page.locator('.batch-log-row').evaluateAll(rows => rows.map(row => row.dataset.cursor)), ['2', '1'])
  await maybeCapture(page, 'admin-batch-logs-light.png')
  await switchTheme(page, 'dark')
  await maybeCapture(page, 'admin-batch-logs-dark.png')
  await switchTheme(page, 'light')
  await logResultLink.first().click()
  await page.waitForURL(/\/submissions\/00000000-0000-4000-8000-000000000099$/)
  await page.goBack()
  await page.getByRole('tab', { name: /Batch log/ }).waitFor()
  await page.getByRole('group', { name: 'Per page' }).waitFor()

  // Switch back to Contestants tab for mobile scroll & child navigation checks.
  await page.getByRole('tab', { name: /Contestants/ }).click()
  await page.setViewportSize({ width: 390, height: 844 })
  await page.locator('.batch-scoreboard-table tbody tr').first().waitFor()
  assert.equal(
    await page
      .locator('.batch-scoreboard-scroll')
      .evaluate((node) => node.scrollWidth > node.clientWidth),
    true,
  )
  await page.locator('.batch-scoreboard-scroll').focus()
  assert.equal(
    await page
      .locator('.batch-scoreboard-scroll')
      .evaluate((node) => node === document.activeElement),
    true,
  )
  await page.getByRole('link', { name: /accepted/i }).click()
  await page.waitForURL(/\/submissions\/child-1$/)
  await context.close()
  const denied = await browser.newPage()
  const user = {
    ...admin,
    role: 'moderator',
    adminPermissions: ['admin.submissions.view'],
  }
  const userToken = `header.${Buffer.from(JSON.stringify({ sub: user.id, exp: 1999999999 })).toString('base64url')}.signature`
  const moderatorBatch = {
    id: batchId,
    contestId: 'c1',
    contestTitle: 'Moderator batch',
    ownerId: admin.id,
    ownerName: 'Admin',
    createdAt: '2026-11-01T00:00:00Z',
    status: 'done',
    totalContestants: 1,
    totalSolutions: 1,
    totalProblems: 1,
    skippedCount: 0,
  }
  await denied.addInitScript((value) => {
    localStorage.setItem('oj.accessToken', value)
  }, userToken)
  await denied.route(/.*/, async (route) => {
    const url = new URL(route.request().url())
    if (!url.pathname.startsWith('/api/')) return route.continue()
    const path = url.pathname.slice(4)
    let data = { items: [] }
    if (path === '/auth/me') data = user
    else if (path === '/auth/recaptcha-policy') {
      data = {
        deploymentEnabled: false,
        revision: { revisionNo: 1, enabled: {} },
        catalog: [],
      }
    } else if (path === '/auth/capabilities') {
      data = { registrationEnabled: true }
    } else if (path === '/admin/submissions/batches') {
      data = { items: [moderatorBatch], total: 1, page: 1, pageSize: 50 }
    } else if (path === `/admin/submissions/batches/${batchId}/log`) {
      const program={contestant:'Ada',rank:1,label:'tree',status:'done',verdict:'accepted',score:10,maxScore:10}
      const board=url.searchParams.get('view')==='standings'
      data={...moderatorBatch,problemLabels:['tree'],entries:board?[program]:[],activePrograms:[],
        logs:board?[]:[{...program,cursor:1,kind:'result',finishedAt:'2026-11-01T00:00:02Z'}],
        logPage:board?undefined:{page:1,pageSize:Number(url.searchParams.get('pageSize')??20),total:1,snapshot:1}}
    }
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ data }),
    })
  })
  const moderatorRequests = []
  denied.on('request', (request) => {
    if (request.url().includes('/api/admin/submissions/batches'))
      moderatorRequests.push(request.url())
  })
  await denied.goto(`${base}/admin/submissions?kind=batch`)
  await denied.getByRole('link', { name: 'Moderator batch' }).click()
  await denied.getByRole('tab', { name: /Contestants/ }).waitFor()
  await denied.locator('#admin-batch-panel-contestants .board-status-static').filter({ hasText: /accepted/i }).waitFor()
  assert.equal(
    await denied.locator('#admin-batch-panel-contestants a').count(),
    0,
    'redacted child IDs do not produce links',
  )
  await denied.getByRole('tab', { name: /Batch log/ }).click()
  await denied.locator('.batch-log-table').getByText('Ada', { exact: true }).waitFor()
  assert.equal(
    await denied.locator('.batch-log-table a.log-status-link').count(),
    0,
    'redacted log IDs do not produce links',
  )
  assert.ok(moderatorRequests.some((url) => url.includes('/batches?')))
  assert.ok(moderatorRequests.some((url) => url.includes('view=standings')))
  assert.ok(moderatorRequests.some((url) => url.includes(`/batches/${batchId}/log`)))

  const plainModerator = await browser.newPage()
  const plainUser = { ...user, adminPermissions: [] }
  const plainToken = `header.${Buffer.from(JSON.stringify({ sub: plainUser.id, exp: 1999999999 })).toString('base64url')}.signature`
  await plainModerator.addInitScript(
    (value) => localStorage.setItem('oj.accessToken', value),
    plainToken,
  )
  let plainBatchRequests = 0
  await plainModerator.route(/.*/, async (route) => {
    const url = new URL(route.request().url())
    if (!url.pathname.startsWith('/api/')) return route.continue()
    if (url.pathname.includes('/admin/submissions/batches')) plainBatchRequests += 1
    const path = url.pathname.slice(4)
    let data = { items: [] }
    if (path === '/auth/me') data = plainUser
    else if (path === '/auth/recaptcha-policy') {
      data = {
        deploymentEnabled: false,
        revision: { revisionNo: 1, enabled: {} },
        catalog: [],
      }
    } else if (path === '/auth/capabilities') {
      data = { registrationEnabled: true }
    }
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data }) })
  })
  await plainModerator.goto(`${base}/admin/submissions/batches/${batchId}`)
  await plainModerator.waitForURL(/\/admin\/submissions$/)
  assert.equal(plainBatchRequests, 0, 'unauthorized moderator is redirected without a batch API request')
  await browser.close()
  console.log(
    'Admin batch browsing: admin child links, authorized moderator redacted detail/log, and unauthorized moderator guard passed',
  )
} catch (error) {
  await browser.close()
  throw error
}
