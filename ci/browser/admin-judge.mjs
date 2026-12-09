import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { chromium } from 'playwright'

const base = process.env.SMOKE_URL
assert(base)

const captureDir = process.env.CAPTURE_DIR?.trim() || ''

const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const tokenFor = (sub) =>
  `header.${Buffer.from(JSON.stringify({ sub, exp: 1999999999 })).toString('base64url')}.signature`

const adminUser = {
  id: id(1),
  email: 'admin@example.test',
  displayName: 'SiteAdmin',
  role: 'admin',
  isActive: true,
  preferredLocale: 'zh-CN',
}

const moderatorUser = {
  id: id(2),
  email: 'moderator@example.test',
  displayName: 'Moderator',
  role: 'moderator',
  isActive: true,
  adminPermissions: ['admin.submissions.view'],
  preferredLocale: 'zh-CN',
}

const inactiveAdminUser = {
  id: id(3),
  email: 'inactive-admin@example.test',
  displayName: 'InactiveAdmin',
  role: 'admin',
  isActive: false,
  preferredLocale: 'zh-CN',
}

const now = Date.parse('2026-12-07T15:00:00Z')
const isoOffset = (seconds) => new Date(now + seconds * 1000).toISOString()

const initialWorkers = [
  {
    id: id(101),
    hostname: 'judge-node-01',
    consumer: 'worker-01',
    cpus: [0, 1, 2, 3],
    concurrency: 4,
    logicalCpuCount: 8,
    cpuModel: 'AMD EPYC 7763',
    hostMemoryBytes: 16 * 1024 * 1024 * 1024,
    jobMemoryLimitBytes: 512 * 1024 * 1024,
    workerMemoryLimitBytes: 4 * 1024 * 1024 * 1024,
    sandbox: 'isolate',
    startedAt: isoOffset(-3725),
    lastSeenAt: isoOffset(-3),
    frozen: false,
  },
  {
    id: id(102),
    hostname: 'judge-node-02',
    consumer: 'worker-02',
    cpus: [4, 6],
    concurrency: 2,
    logicalCpuCount: 4,
    jobMemoryLimitBytes: 256 * 1024 * 1024,
    sandbox: 'isolate',
    startedAt: isoOffset(-125),
    lastSeenAt: isoOffset(-12),
    frozen: true,
  },
]

const initialQueue = [
  {
    jobId: id(201),
    submissionId: id(301),
    revisionId: id(401),
    status: 'running',
    priority: 0,
    problemSlug: 'P1001',
    problemTitle: 'A+B Problem',
    language: 'cpp/17',
    createdAt: isoOffset(-45),
    publishedAt: isoOffset(-40),
    contestId: id(501),
    progress: { phase: 'judging', completed: 3, total: 10, version: '3-0' },
  },
  {
    jobId: id(202),
    submissionId: id(302),
    revisionId: id(402),
    status: 'queued',
    priority: 10,
    problemSlug: 'P1002',
    problemTitle: 'Prefix Sums',
    language: 'python/3',
    createdAt: isoOffset(-20),
    publishedAt: null,
    batchId: id(601),
  },
  {
    jobId: id(203),
    submissionId: id(303),
    revisionId: id(403),
    status: 'queued',
    priority: 0,
    problemSlug: 'P1003',
    problemTitle: 'Tree Path',
    language: 'go',
    createdAt: isoOffset(-10),
    publishedAt: isoOffset(-8),
  },
]

const browser = await chromium.launch({ headless: true })
try {
  // 1. Active admin flows: telemetry, filtering, pagination, idempotent retry, 409 conflict,
  // 503 telemetry isolation, non-overlapping requests, visibility pause, and light/dark/mobile layouts.
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } })
  await context.addInitScript(
    (token) => {
      localStorage.setItem('oj.accessToken', token)
      localStorage.setItem('oj.locale', 'zh-CN')
      localStorage.setItem('oj.theme', 'light')
    },
    tokenFor(adminUser.id),
  )

  let workersMode = 'ok'
  let holdWorkers = false
  let releaseWorkers = null
  let activeWorkerRequests = 0
  let maxConcurrentWorkerRequests = 0
  let workerGetCount = 0
  const queueRequests = []
  const terminateCalls = []
  let queueItems = structuredClone(initialQueue)
  const workerItems = structuredClone(initialWorkers)
  const priorityCalls = []
  const freezeCalls = []
  let nextTerminateBehavior = 'unavailable-once'

  await context.route((url) => new URL(url).pathname.startsWith('/api/'), async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    const path = url.pathname.replace(/^\/api/, '')
    const method = request.method()
    const respond = (status, body) =>
      route.fulfill({
        status,
        contentType: 'application/json',
        body: JSON.stringify(body),
      })

    if (path === '/auth/me') return respond(200, { data: adminUser })
    if (path === '/auth/recaptcha-policy')
      return respond(200, {
        data: { deploymentEnabled: false, revision: { revisionNo: 1, enabled: {} }, catalog: [] },
      })
    if (path === '/auth/capabilities') return respond(200, { data: { registrationEnabled: true } })

    if (path === '/admin/judge/workers' && method === 'GET') {
      workerGetCount += 1
      activeWorkerRequests += 1
      maxConcurrentWorkerRequests = Math.max(maxConcurrentWorkerRequests, activeWorkerRequests)
      if (holdWorkers) {
        await new Promise((resolve) => {
          releaseWorkers = resolve
        })
      }
      activeWorkerRequests -= 1
      if (workersMode === 'unavailable') {
        return respond(503, { error: { code: 'judge_telemetry_unavailable' } })
      }
      return respond(200, { data: { items: workerItems, asOf: isoOffset(0) } })
    }

    const freezeMatch = path.match(/^\/admin\/judge\/workers\/([^/]+)\/freeze$/)
    if (freezeMatch && method === 'PATCH') {
      const worker = workerItems.find((item) => item.id === freezeMatch[1])
      const body = request.postDataJSON()
      freezeCalls.push({ workerId: freezeMatch[1], ...body })
      if (!worker) return respond(404, { error: { code: 'not_found' } })
      worker.frozen = body.frozen
      return respond(200, { data: { id: worker.id, frozen: worker.frozen } })
    }

    const priorityMatch = path.match(/^\/admin\/judge\/queue\/([^/]+)\/priority$/)
    if (priorityMatch && method === 'PATCH') {
      const body = request.postDataJSON()
      priorityCalls.push({ jobId: priorityMatch[1], ...body })
      const item = queueItems.find((entry) => entry.jobId === priorityMatch[1])
      if (item?.status === 'running') return respond(409, { error: { code: 'judge_job_not_queued' } })
      if (item) item.priority = body.priority
      return respond(200, { data: { jobId: priorityMatch[1], priority: body.priority } })
    }

    if (path === '/admin/judge/queue' && method === 'GET') {
      const page = Number(url.searchParams.get('page') || '1')
      const pageSize = Number(url.searchParams.get('pageSize') || '50')
      const status = url.searchParams.get('status') || ''
      queueRequests.push({ page, pageSize, status })

      const runningCount = queueItems.filter((item) => item.status === 'running').length
      const queuedCount = queueItems.filter((item) => item.status === 'queued').length
      const filtered = status
        ? queueItems.filter((item) => item.status === status)
        : queueItems
      const total = pageSize === 20 && !status && queueItems.length >= 2 ? 25 : filtered.length
      const items =
        page === 2 && pageSize === 20
          ? [queueItems[queueItems.length - 1]].filter(Boolean)
          : filtered.slice(0, pageSize)
      return respond(200, {
        data: {
          items,
          total,
          page,
          pageSize,
          queued: queuedCount,
          running: runningCount,
        },
      })
    }

    const terminateMatch = path.match(/^\/admin\/judge\/queue\/([^/]+)\/terminate$/)
    if (terminateMatch && method === 'POST') {
      const jobId = terminateMatch[1]
      const headers = await request.allHeaders()
      const key = headers['idempotency-key'] || ''
      const body = request.postDataJSON()
      terminateCalls.push({ jobId, reason: body.reason, key })

      if (nextTerminateBehavior === 'unavailable-once') {
        nextTerminateBehavior = 'ok'
        return respond(503, { error: { code: 'judge_unavailable' } })
      }
      if (nextTerminateBehavior === 'conflict') {
        return respond(409, { error: { code: 'judge_job_not_active' } })
      }
      queueItems = queueItems.filter((item) => item.jobId !== jobId)
      return respond(200, {
        data: {
          jobId,
          submissionId: id(301),
          revisionId: id(401),
          status: 'failed',
          verdictCode: 'system_error',
          message: 'terminated by admin',
          finishedAt: isoOffset(1),
        },
      })
    }

    return respond(200, { data: { items: [] } })
  })

  const page = await context.newPage()
  page.setDefaultTimeout(10000)
  const pageErrors = []
  page.on('pageerror', (error) => pageErrors.push(error.message))

  await page.goto(`${base}/admin/judge`)
  await page.locator('[data-kpi="workers"]').waitFor()
  assert.equal(await page.locator('[data-kpi="workers"]').innerText(), '2')
  assert.equal(await page.locator('[data-kpi="concurrency"]').innerText(), '4')
  assert.equal(await page.locator('[data-kpi="running"]').innerText(), '1')
  assert.equal(await page.locator('[data-kpi="queued"]').innerText(), '2')

  await page.getByRole('link', { name: '判题运行状态' }).waitFor()
  await page.getByText('judge-node-01').waitFor()
  const node1Row = page.locator('tbody tr', { hasText: 'judge-node-01' })
  const node2Row = page.locator('tbody tr', { hasText: 'judge-node-02' })
  await node2Row.getByText('已冻结').waitFor()
  await page.getByText('CPU 0–3').waitFor()
  await page.getByText('CPU 4, 6').waitFor()
  await page.getByText('单作业 512 MiB').waitFor()
  await page.getByText('cgroup 4 GiB').waitFor()
  assert.equal(await node2Row.getByText(/cgroup/).count(), 0, 'omits workerMemoryLimitBytes when absent')

  await node1Row.locator('input').fill('maintenance window')
  await node1Row.getByRole('button', { name: '冻结' }).click()
  await page.getByRole('status').filter({ hasText: '已冻结' }).waitFor()
  assert.deepEqual(freezeCalls[0], { workerId: id(101), frozen: true, reason: 'maintenance window' })
  assert.equal(await page.locator('[data-kpi="concurrency"]').innerText(), '0', 'freezing immediately excludes capacity')
  await node1Row.locator('input').fill('maintenance complete')
  await node1Row.getByRole('button', { name: '恢复' }).click()
  await page.getByRole('status').filter({ hasText: '已恢复' }).waitFor()
  assert.equal(freezeCalls[1].frozen, false)
  assert.equal(await page.locator('[data-kpi="concurrency"]').innerText(), '4')

  const row1 = page.locator(`tr[data-job-id="${id(201)}"]`)
  assert.equal(await row1.locator('.verdict--running').count(), 1)
  assert(
    (await row1.locator('.queue-progress').innerText()).includes('3/10'),
    'running job renders progress count',
  )
  assert.equal(await row1.getByRole('link', { name: '比赛' }).getAttribute('href'), `/contests/${id(501)}`)

  const row2 = page.locator(`tr[data-job-id="${id(202)}"]`)
  assert.equal(await row2.locator('.verdict--queued').count(), 1)
  assert.equal(
    await row2.getByRole('link', { name: '批测' }).getAttribute('href'),
    `/admin/submissions/batches/${id(601)}`,
  )
  await row2.getByText('待派发').waitFor()

  await row2.locator('.priority-row-form input[type="number"]').fill('35')
  await row2.locator('.priority-row-form input[type="text"]').fill('urgent rejudge')
  await row2.locator('.priority-row-form button').click()
  await page.getByRole('status').filter({ hasText: '优先级已设为 35' }).waitFor()
  assert.deepEqual(priorityCalls[0], { jobId: id(202), priority: 35, reason: 'urgent rejudge' })
  await page.locator('#priority-lookup-id').fill(id(299))
  await page.locator('#priority-lookup-value').fill('-100')
  await page.locator('#priority-lookup-reason').fill('restore archived queued job ordering')
  await page.locator('.priority-lookup button').click()
  await page.getByRole('status').filter({ hasText: '优先级已设为 -100' }).waitFor()
  assert.equal(priorityCalls[1].jobId, id(299), 'UUID action works outside the current queue page')
  assert.equal(priorityCalls[1].priority, -100)
  await row1.waitFor()
  await row1.getByRole('button', { name: '设置优先级' }).count().then((count) => assert.equal(count, 0, 'running jobs have no row reprioritize action'))

  if (captureDir) {
    await mkdir(captureDir, { recursive: true })
    await page.screenshot({ path: join(captureDir, 'admin-judge-desktop-light.png'), fullPage: true })
    await page.locator('.topbar .icon-button').filter({ hasText: /☾|☀/ }).first().click()
    await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark')
    await page.waitForTimeout(350)
    await page.screenshot({ path: join(captureDir, 'admin-judge-desktop-dark.png'), fullPage: true })
    // Cycle back dark -> system -> light (two clicks if system is light, or set localStorage & click)
    await page.locator('.topbar .icon-button').filter({ hasText: /☾|☀/ }).first().click()
    await page.locator('.topbar .icon-button').filter({ hasText: /☾|☀/ }).first().click()
    await page.waitForFunction(() => document.documentElement.dataset.theme === 'light')
    await page.waitForTimeout(350)
  }

  // Test status filter & page size / pagination query params.
  await page.getByRole('button', { name: /^评测中\s+\d+$/ }).click()
  await page.waitForFunction(() => !document.querySelector(`tr[data-job-id="${'00000000-0000-4000-8000-000000000202'}"]`))
  assert(
    queueRequests.some((req) => req.status === 'running' && req.page === 1),
    'status=running query parameter is requested',
  )
  await page.getByRole('button', { name: /^全部\s+\d+$/ }).click()
  await row2.waitFor()

  await page.getByLabel('每页').selectOption('20')
  await page.getByRole('button', { name: '第 2 页' }).click()
  await page.waitForFunction(() => !!document.querySelector('button[aria-current="page"][aria-label="第 2 页"]'))
  assert(
    queueRequests.some((req) => req.page === 2 && req.pageSize === 20),
    'pagination requests page=2 and pageSize=20',
  )
  await page.getByLabel('每页').selectOption('50')
  await row1.waitFor()

  // Test termination retry preserving the exact Idempotency-Key across 503 -> 200.
  await row1.getByRole('button', { name: '终止' }).click()
  const reasonPanel = page.locator('.reason-panel:visible')
  await reasonPanel.waitFor()
  await reasonPanel.locator('input').fill('stuck testcase check')
  await reasonPanel.locator('.reason-submit').click()

  await page.getByRole('alert').filter({ hasText: '评测机暂不可用' }).waitFor()
  assert.equal(terminateCalls.length, 1)
  assert.equal(terminateCalls[0].reason, 'stuck testcase check')
  assert(terminateCalls[0].key.length > 0, 'termination sends an Idempotency-Key')

  await page.locator('.judge-banner .small-button', { hasText: '重发终止' }).click()
  await page.getByRole('status').filter({ hasText: 'failed/system_error' }).waitFor()
  assert.equal(terminateCalls.length, 2)
  assert.equal(
    terminateCalls[1].key,
    terminateCalls[0].key,
    'retry reuses the exact same Idempotency-Key',
  )
  assert.equal(terminateCalls[1].reason, 'stuck testcase check')
  assert.equal(await row1.count(), 0, 'terminated job leaves active queue')

  // Test 409 judge_job_not_active conflict feedback without retry button.
  nextTerminateBehavior = 'conflict'
  await row2.getByRole('button', { name: '终止' }).click()
  await page.locator('.reason-panel:visible .reason-submit').click()
  await page.getByRole('alert').filter({ hasText: '已不在排队或运行中' }).waitFor()
  assert.equal(await page.getByRole('button', { name: '重发终止' }).count(), 0)

  // Test workers 503 telemetry unavailable isolation (never shows "0 workers").
  workersMode = 'unavailable'
  await page.getByRole('button', { name: '刷新', exact: true }).click()
  await page
    .getByRole('alert')
    .filter({ hasText: 'Redis Worker 遥测暂不可用' })
    .waitFor()
  assert.equal(await page.locator('[data-kpi="workers"]').innerText(), '—')
  assert.equal(await page.getByText('最近 45 秒内无 Worker 上报心跳。').count(), 0)
  assert.equal(await page.locator('[data-kpi="queued"]').innerText(), '2', 'queue remains operational during telemetry error')

  // Test non-overlapping worker telemetry request when manual refresh happens mid-flight.
  workersMode = 'ok'
  holdWorkers = true
  await page.getByRole('button', { name: '刷新', exact: true }).click()
  await page.waitForTimeout(100)
  await page.getByRole('button', { name: '刷新', exact: true }).click()
  await page.waitForTimeout(100)
  assert.equal(
    maxConcurrentWorkerRequests,
    1,
    'overlapping refresh never starts a second concurrent /admin/judge/workers request',
  )
  releaseWorkers?.()
  holdWorkers = false
  await page.waitForFunction(() => document.querySelector('[data-kpi="workers"]')?.textContent === '2')

  // Test visibility pause stops polling while hidden and resumes on return.
  const countBeforeHide = workerGetCount
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true })
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await page.getByText('页面在后台，已暂停自动轮询').waitFor()
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => false })
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await page.waitForFunction(
    (prev) => window.__workerCountCheck !== prev && true,
    countBeforeHide,
  ).catch(() => undefined)
  await page.waitForTimeout(200)
  assert(workerGetCount > countBeforeHide, 'returning from hidden resumes polling')

  // Check desktop and mobile horizontal overflow.
  const desktopOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
  )
  assert.equal(desktopOverflow, false, 'desktop page has no horizontal overflow')

  await page.setViewportSize({ width: 390, height: 844 })
  if (captureDir) {
    await page.screenshot({ path: join(captureDir, 'admin-judge-mobile-light.png'), fullPage: true })
  }
  const mobileOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
  )
  assert.equal(mobileOverflow, false, 'mobile page has no horizontal overflow')
  assert.deepEqual(pageErrors, [], 'no uncaught page errors')
  await context.close()

  // 2. Access guards: delegated moderator and inactive admin never request /admin/judge/*.
  for (const deniedUser of [moderatorUser, inactiveAdminUser]) {
    const deniedContext = await browser.newContext({ viewport: { width: 1280, height: 900 } })
    const deniedJudgeRequests = []
    await deniedContext.addInitScript(
      (token) => {
        localStorage.setItem('oj.accessToken', token)
        localStorage.setItem('oj.locale', 'zh-CN')
      },
      tokenFor(deniedUser.id),
    )
    await deniedContext.route((url) => new URL(url).pathname.startsWith('/api/'), async (route) => {
      const url = new URL(route.request().url())
      const path = url.pathname.replace(/^\/api/, '')
      if (path.startsWith('/admin/judge')) deniedJudgeRequests.push(path)
      let data = { items: [] }
      if (path === '/auth/me') data = deniedUser
      else if (path === '/auth/recaptcha-policy')
        data = { deploymentEnabled: false, revision: { revisionNo: 1, enabled: {} }, catalog: [] }
      else if (path === '/auth/capabilities') data = { registrationEnabled: true }
      await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ data }) })
    })
    const deniedPage = await deniedContext.newPage()
    deniedPage.setDefaultTimeout(10000)
    await deniedPage.goto(`${base}/admin/judge`)
    await deniedPage.getByRole('alert').filter({ hasText: '仅平台管理员' }).waitFor()
    assert.equal(await deniedPage.getByRole('link', { name: '判题运行状态' }).count(), 0)
    assert.deepEqual(deniedJudgeRequests, [], `${deniedUser.displayName} triggers zero /admin/judge requests`)
    await deniedContext.close()
  }

  console.log(
    'Admin judge runtime: workers telemetry, 503 isolation, queue filters/pagination, idempotent terminate retry, 409 conflict, visibility pause, and active-admin guard passed',
  )
} finally {
  await browser.close()
}
