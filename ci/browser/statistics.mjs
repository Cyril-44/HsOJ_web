import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { chromium } from 'playwright'

const base = process.env.SMOKE_URL
assert(base)

const captureDir = process.env.STATS_CAPTURE_DIR || ''
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const actor = {
  id: id(1),
  email: 'teacher@example.com',
  displayName: 'Teacher',
  role: 'admin',
  isActive: true,
  preferredLocale: 'zh-CN',
}
const token = `header.${Buffer.from(
  JSON.stringify({ sub: actor.id, exp: 1999999999 }),
).toString('base64url')}.signature`

const problemSlug = 'stats-demo'
const contestId = id(20)
const batchId = id(30)
const earlierBatchId = id(31)
const now = new Date('2026-12-05T10:00:00Z').toISOString()

const problemDetail = {
  id: id(10),
  slug: problemSlug,
  bankId: id(2),
  bank: { id: id(2), displayName: 'Main', kind: 'local' },
  ownerId: actor.id,
  currentRevisionId: id(11),
  permissions: { edit: true, assignPermissions: true },
  tags: ['dp'],
  difficulty: 2,
  stats: {
    submissionCount: 25,
    acceptedCount: 15,
    acceptanceRate: 0.6,
  },
  grants: [],
  revisions: [],
  currentRevision: {
    id: id(11),
    revisionNo: 1,
    typeCode: 'traditional',
    typeConfig: {},
    state: 'active',
    visibility: 'public',
    timeLimitMs: 1000,
    memoryLimitKb: 262144,
    branches: [
      {
        branch: 'Default',
        language: 'zh-CN',
        title: '统计测试题',
        statementMode: 'markdown',
        statement: '给定数组求和。',
      },
    ],
  },
}

const problemStatistics = {
  problemId: problemDetail.id,
  problemSlug,
  generatedAt: now,
  summary: {
    submissionCount: 25,
    acceptedCount: 15,
    acceptanceRate: 60,
    attemptedUsers: 12,
    solvedUsers: 9,
    userSolveRate: 75,
    averageScore: 76.4,
    medianScore: 100,
    maxPossibleScore: 100,
  },
  scoreBuckets: [
    { key: '0', label: '0%', minPercent: 0, maxPercent: 0, submissionCount: 3, userBestCount: 1 },
    { key: '1-9', label: '1-9%', minPercent: 1, maxPercent: 9, submissionCount: 0, userBestCount: 0 },
    { key: '10-19', label: '10-19%', minPercent: 10, maxPercent: 19, submissionCount: 1, userBestCount: 0 },
    { key: '20-29', label: '20-29%', minPercent: 20, maxPercent: 29, submissionCount: 0, userBestCount: 0 },
    { key: '30-39', label: '30-39%', minPercent: 30, maxPercent: 39, submissionCount: 2, userBestCount: 1 },
    { key: '40-49', label: '40-49%', minPercent: 40, maxPercent: 49, submissionCount: 0, userBestCount: 0 },
    { key: '50-59', label: '50-59%', minPercent: 50, maxPercent: 59, submissionCount: 1, userBestCount: 0 },
    { key: '60-69', label: '60-69%', minPercent: 60, maxPercent: 69, submissionCount: 2, userBestCount: 1 },
    { key: '70-79', label: '70-79%', minPercent: 70, maxPercent: 79, submissionCount: 0, userBestCount: 0 },
    { key: '80-89', label: '80-89%', minPercent: 80, maxPercent: 89, submissionCount: 1, userBestCount: 0 },
    { key: '90-99', label: '90-99%', minPercent: 90, maxPercent: 99, submissionCount: 0, userBestCount: 0 },
    { key: '100', label: '100%', minPercent: 100, maxPercent: 100, submissionCount: 15, userBestCount: 9 },
  ],
  exactScores: [
    { score: 0, submissionCount: 3, userBestCount: 1 },
    { score: 15, submissionCount: 1, userBestCount: 0 },
    { score: 35, submissionCount: 2, userBestCount: 1 },
    { score: 50, submissionCount: 1, userBestCount: 0 },
    { score: 65, submissionCount: 2, userBestCount: 1 },
    { score: 85, submissionCount: 1, userBestCount: 0 },
    { score: 100, submissionCount: 15, userBestCount: 9 },
  ],
  verdicts: [
    { verdictCode: 'accepted', count: 15 },
    { verdictCode: 'wrong_answer', count: 7 },
    { verdictCode: 'time_limit_exceeded', count: 3 },
  ],
  languages: [
    { language: 'cpp17', submissionCount: 18, acceptedCount: 12, averageScore: 81.1 },
    { language: 'python', submissionCount: 7, acceptedCount: 3, averageScore: 64.3 },
  ],
  acceptedRuntime: { count: 15, min: 12, median: 42, p90: 95, max: 120, average: 49.2 },
  acceptedMemory: { count: 15, min: 2048, median: 4096, p90: 8192, max: 10240, average: 4512 },
}

const contestRules = {
  id: contestId,
  name: 'NOIP 模拟赛统计样例',
  description: '包含正式榜单与批量测评统计测试。',
  startsAt: now,
  endsAt: now,
  format: 'noi',
  scoreBasis: 'best',
  scoreboardVisibility: 'live',
  ownScoreVisible: true,
  problems: [
    { label: 'A', problemSlug: 'stats-demo', points: 100 },
    { label: 'B', problemSlug: 'graph-demo', points: 100 },
  ],
  createdBy: actor.id,
  createdAt: now,
  permissions: {
    manage: true,
    readProblems: true,
    submit: true,
    scoreboard: true,
    registered: true,
    batchTest: true,
  },
}

const batchRun = {
  id: batchId,
  contestId,
  createdAt: now,
  totalContestants: 4,
  remainingContestants: 0,
  totalSolutions: 8,
  remainingSolutions: 0,
  totalProblems: 2,
  remainingProblems: 0,
  status: 'done',
  activePrograms: [],
  entries: [],
  skippedCount: 0,
  problemLabels: ['A', 'B'],
  logs: [
    {
      cursor: 1,
      contestant: 'Alice',
      label: 'A',
      verdict: 'AC',
      score: 100,
      maxScore: 100,
      finishedAt: now,
    },
  ],
  nextCursor: 1,
  hasMore: false,
}

function buildContestStats(source) {
  const isBatch = source === 'batch'
  return {
    contestId,
    contestName: contestRules.name,
    format: 'noi',
    source,
    ...(isBatch ? { batchId, batchStatus: 'done' } : {}),
    generatedAt: now,
    summary: {
      contestantCount: 4,
      problemCount: 2,
      maxTotalScore: 200,
      averageScore: isBatch ? 132.5 : 140,
      medianScore: isBatch ? 135 : 145,
      highestScore: 200,
      lowestScore: 40,
      stdDev: 58.9,
      fullScoreCount: 1,
      nonZeroCount: 4,
      p25: 100,
      p50: isBatch ? 135 : 145,
      p75: 190,
      p90: 200,
    },
    problems: [
      {
        label: 'A',
        problemSlug: 'stats-demo',
        maxScore: 100,
        submittedCount: 4,
        solvedCount: 3,
        fullScoreCount: 3,
        nonZeroCount: 4,
        averageScore: 85,
        medianScore: 100,
        highestScore: 100,
        lowestScore: 40,
        solveRate: 75,
        nonZeroRate: 100,
        prefixSuffix: [
          { score: 40, count: 1, percent: 25, prefixCount: 1, prefixPercent: 25, suffixCount: 4, suffixPercent: 100 },
          { score: 100, count: 3, percent: 75, prefixCount: 4, prefixPercent: 100, suffixCount: 3, suffixPercent: 75 },
        ],
        buckets: [
          { key: '40-59', label: '40-59', minScore: 40, maxScore: 59, count: 1, percent: 25, prefixCount: 1, prefixPercent: 25, suffixCount: 4, suffixPercent: 100 },
          { key: '100', label: '100', minScore: 100, maxScore: 100, count: 3, percent: 75, prefixCount: 4, prefixPercent: 100, suffixCount: 3, suffixPercent: 75 },
        ],
      },
      {
        label: 'B',
        problemSlug: 'graph-demo',
        maxScore: 100,
        submittedCount: 4,
        solvedCount: 1,
        fullScoreCount: 1,
        nonZeroCount: 3,
        averageScore: 55,
        medianScore: 60,
        highestScore: 100,
        lowestScore: 0,
        solveRate: 25,
        nonZeroRate: 75,
        prefixSuffix: [
          { score: 0, count: 1, percent: 25, prefixCount: 1, prefixPercent: 25, suffixCount: 4, suffixPercent: 100 },
          { score: 50, count: 2, percent: 50, prefixCount: 3, prefixPercent: 75, suffixCount: 3, suffixPercent: 75 },
          { score: 100, count: 1, percent: 25, prefixCount: 4, prefixPercent: 100, suffixCount: 1, suffixPercent: 25 },
        ],
        buckets: [
          { key: '0', label: '0', minScore: 0, maxScore: 0, count: 1, percent: 25, prefixCount: 1, prefixPercent: 25, suffixCount: 4, suffixPercent: 100 },
          { key: '40-59', label: '40-59', minScore: 40, maxScore: 59, count: 2, percent: 50, prefixCount: 3, prefixPercent: 75, suffixCount: 3, suffixPercent: 75 },
          { key: '100', label: '100', minScore: 100, maxScore: 100, count: 1, percent: 25, prefixCount: 4, prefixPercent: 100, suffixCount: 1, suffixPercent: 25 },
        ],
      },
    ],
    contestants: [
      {
        rank: 1,
        contestantKey: 'alice',
        displayName: 'Alice',
        totalScore: 200,
        solvedCount: 2,
        penaltyMinutes: 0,
        runtimeMs: 45,
        problems: [
          { label: 'A', score: 100, maxScore: 100, isSolved: true },
          { label: 'B', score: 100, maxScore: 100, isSolved: true },
        ],
      },
      {
        rank: 2,
        contestantKey: 'bob',
        displayName: 'Bob',
        totalScore: 150,
        solvedCount: 1,
        penaltyMinutes: 0,
        runtimeMs: 80,
        problems: [
          { label: 'A', score: 100, maxScore: 100, isSolved: true },
          { label: 'B', score: 50, maxScore: 100, isSolved: false },
        ],
      },
      {
        rank: 3,
        contestantKey: 'carol',
        displayName: 'Carol',
        totalScore: isBatch ? 140 : 150,
        solvedCount: 1,
        penaltyMinutes: 0,
        runtimeMs: 110,
        problems: [
          { label: 'A', score: 100, maxScore: 100, isSolved: true },
          { label: 'B', score: isBatch ? 40 : 50, maxScore: 100, isSolved: false },
        ],
      },
      {
        rank: 4,
        contestantKey: 'dave',
        displayName: 'Dave',
        totalScore: 40,
        solvedCount: 0,
        penaltyMinutes: 0,
        runtimeMs: 60,
        problems: [
          { label: 'A', score: 40, maxScore: 100, isSolved: false },
          { label: 'B', score: 0, maxScore: 100, isSolved: false },
        ],
      },
    ],
    totalPrefixSuffix: [
      { score: 40, count: 1, percent: 25, prefixCount: 1, prefixPercent: 25, suffixCount: 4, suffixPercent: 100 },
      { score: isBatch ? 140 : 150, count: isBatch ? 1 : 2, percent: isBatch ? 25 : 50, prefixCount: isBatch ? 2 : 3, prefixPercent: isBatch ? 50 : 75, suffixCount: 3, suffixPercent: 75 },
      { score: 200, count: 1, percent: 25, prefixCount: 4, prefixPercent: 100, suffixCount: 1, suffixPercent: 25 },
    ],
    totalBuckets: [
      { key: '1-59', label: '1-59', minScore: 1, maxScore: 59, count: 1, percent: 25, prefixCount: 1, prefixPercent: 25, suffixCount: 4, suffixPercent: 100 },
      { key: '140-179', label: '140-179', minScore: 140, maxScore: 179, count: 2, percent: 50, prefixCount: 3, prefixPercent: 75, suffixCount: 3, suffixPercent: 75 },
      { key: '200', label: '200', minScore: 200, maxScore: 200, count: 1, percent: 25, prefixCount: 4, prefixPercent: 100, suffixCount: 1, suffixPercent: 25 },
    ],
    languages: isBatch
      ? []
      : [
          { language: 'cpp17', submissionCount: 6, acceptedCount: 4, averageScore: 81.7 },
          { language: 'python', submissionCount: 2, acceptedCount: 0, averageScore: 30 },
        ],
  }
}

if (captureDir) {
  await mkdir(captureDir, { recursive: true })
}

const errors = []
const browser = await chromium.launch({ headless: true })
try {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
    acceptDownloads: true,
  })
  await context.addInitScript((value) => {
    localStorage.setItem('oj.accessToken', value)
    localStorage.setItem('oj.locale', 'zh-CN')
    localStorage.setItem('oj.theme', 'light')
  }, token)

  await context.route(/\/api\//, async (route) => {
    const url = new URL(route.request().url())
    if (!url.pathname.startsWith('/api/')) return route.continue()
    const path = url.pathname.slice(4)
    let data = { items: [] }
    if (path === '/auth/me') data = actor
    else if (path === '/auth/recaptcha-policy') {
      data = { deploymentEnabled: false, groups: [], revision: { revisionNo: 1, enabled: {} }, catalog: [] }
    } else if (path === '/auth/refresh') {
      data = { user: actor, accessToken: token }
    } else if (path === '/domains/0') {
      data = { id: '0', kind: 'root', name: 'HsOJ' }
    } else if (path === '/domains/0/me') {
      data = { domainId: '0', userId: actor.id, isMember: true, role: 'admin', allowPermissions: [], denyPermissions: [] }
    } else if (path === `/problems/${problemSlug}`) {
      data = problemDetail
    } else if (path === `/problems/${problemSlug}/statistics`) {
      data = problemStatistics
    } else if (path === '/submissions') {
      data = { items: [] }
    } else if (path === '/discussions') {
      data = { items: [], total: 0, page: 1, pageSize: 20 }
    } else if (path === `/contests/${contestId}`) {
      data = contestRules
    } else if (path === `/contests/${contestId}/batches`) {
      const page = Number(url.searchParams.get('page') ?? 1)
      const items = page === 1
        ? [{ ...batchRun, name: '最新批次' }]
        : page === 2
          ? [{ ...batchRun, id: id(32), status: 'failed' }]
          : [{ ...batchRun, id: earlierBatchId, name: '早期批次' }]
      data = { items, total: 41, page, pageSize: 20 }
    } else if (path === `/contests/${contestId}/batches/${batchId}`) {
      data = batchRun
    } else if (path === `/contests/${contestId}/statistics`) {
      const requestedBatch = url.searchParams.get('batchId')
      data = buildContestStats(requestedBatch ? 'batch' : 'official')
      if (requestedBatch) data.batchId = requestedBatch
    }
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ data }) })
  })

  const page = await context.newPage()
  page.setDefaultTimeout(10000)
  page.on('pageerror', (err) => errors.push(err.message))
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text())
  })

  // 1. Problem detail header metrics + sidebar Full statistics link at bottom -> statistics page
  await page.goto(`${base}/problems/${problemSlug}`)
  await page.locator('.side-stats-link').waitFor()
  const headerTerms = await page.locator('.problem-header-metrics dt').allInnerTexts()
  assert.deepEqual(headerTerms, ['时间限制', '内存限制', '难度', '通过率'])
  const sideListBox = await page.locator('.side-info-list').first().boundingBox()
  const statsLinkBox = await page.locator('.side-stats-link').boundingBox()
  assert(sideListBox && statsLinkBox && statsLinkBox.y >= sideListBox.y + sideListBox.height, 'Full statistics link must sit at the bottom of Problem info')

  await page.locator('.side-stats-link').click()
  await page.waitForURL(new RegExp(`/problems/${problemSlug}/statistics$`))
  await page.locator('.stats-kpi-grid').waitFor()
  const problemKpiText = await page.locator('.stats-kpi-grid').innerText()
  assert(problemKpiText.includes('60.0%'), `expected 60.0% in problem KPIs: ${problemKpiText}`)
  assert(problemKpiText.includes('75.0%'), `expected 75.0% in problem KPIs: ${problemKpiText}`)
  assert(!problemKpiText.includes('6000.0%') && !problemKpiText.includes('7500.0%'), `unexpected 100x scaled problem KPI: ${problemKpiText}`)
  assert.equal(await page.locator('.echart-box canvas').count(), 3)

  if (captureDir) {
    await page.waitForTimeout(400)
    await page.evaluate(() => window.scrollTo(0, 0))
    await page.screenshot({ path: `${captureDir}/problem-stats-light-desktop.png`, fullPage: true })
    await page.getByRole('button', { name: '切换明暗主题', exact: true }).click()
    await page.waitForTimeout(550)
    await page.evaluate(() => window.scrollTo(0, 0))
    await page.screenshot({ path: `${captureDir}/problem-stats-dark-desktop.png`, fullPage: true })
    await page.getByRole('button', { name: '切换明暗主题', exact: true }).click()
    await page.setViewportSize({ width: 390, height: 844 })
    await page.waitForTimeout(450)
    await page.evaluate(() => window.scrollTo(0, 0))
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'problem stats overflows mobile viewport')
    await page.screenshot({ path: `${captureDir}/problem-stats-light-mobile.png`, fullPage: true })
    await page.setViewportSize({ width: 1440, height: 1000 })
  }

  await page.getByRole('button', { name: '按用户最高分', exact: true }).click()
  const problemDownloadPromise = page.waitForEvent('download')
  await page.getByRole('button', { name: '导出 Excel', exact: true }).click()
  const problemDownload = await problemDownloadPromise
  assert.equal(problemDownload.suggestedFilename(), `${problemSlug}-statistics.xlsx`)

  // 2. Contest statistics tab (official -> prefix/suffix controls -> Excel -> batch handoff)
  await page.goto(`${base}/contests/${contestId}`)
  await page.getByRole('tab', { name: '统计', exact: true }).click()
  await page.waitForURL(new RegExp(`/contests/${contestId}/statistics$`))
  await page.locator('.contest-stats .stats-kpi-grid').waitFor()
  const contestStatsText = await page.locator('.contest-stats').innerText()
  assert(contestStatsText.includes('75.0%'), `expected 75.0% in contest statistics tables: ${contestStatsText}`)
  assert(contestStatsText.includes('50.0%'), `expected 50.0% in contest statistics tables: ${contestStatsText}`)
  assert(!contestStatsText.includes('7500.0%') && !contestStatsText.includes('5000.0%'), `unexpected 100x scaled contest percentages: ${contestStatsText}`)
  assert.equal(await page.locator('.contest-stats .echart-box canvas').count(), 3)

  await page.locator('.prefix-controls select').selectOption('A')
  await page.getByRole('button', { name: '按精确分数', exact: true }).click()
  await page.locator('.contestant-search').fill('Alice')
  assert.equal(await page.locator('.contestant-search').inputValue(), 'Alice')
  await page.locator('.contestant-search').fill('')
  await page.evaluate(() => window.scrollTo(0, 0))

  if (captureDir) {
    await page.waitForTimeout(400)
    await page.screenshot({ path: `${captureDir}/contest-stats-light-desktop.png`, fullPage: true })
    await page.getByRole('button', { name: '切换明暗主题', exact: true }).click()
    await page.waitForTimeout(550)
    await page.evaluate(() => window.scrollTo(0, 0))
    await page.screenshot({ path: `${captureDir}/contest-stats-dark-desktop.png`, fullPage: true })
    await page.getByRole('button', { name: '切换明暗主题', exact: true }).click()
    await page.setViewportSize({ width: 390, height: 844 })
    await page.waitForTimeout(450)
    await page.evaluate(() => window.scrollTo(0, 0))
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'contest stats overflows mobile viewport')
    await page.screenshot({ path: `${captureDir}/contest-stats-light-mobile.png`, fullPage: true })
    await page.setViewportSize({ width: 1440, height: 1000 })
  }

  const officialDownloadPromise = page.waitForEvent('download')
  await page.getByRole('button', { name: '导出 Excel', exact: true }).click()
  const officialDownload = await officialDownloadPromise
  assert.match(officialDownload.suggestedFilename(), /official-statistics\.xlsx$/)

  // 3. Batch test tab -> View statistics / Export handoff
  await page.getByRole('tab', { name: '批量测试', exact: true }).click()
  await page.locator('.batch-stats-btn').waitFor()
  await page.locator('.batch-stats-btn').click()
  await page.waitForURL(new RegExp(`/contests/${contestId}/statistics\\?batchId=${batchId}$`), { waitUntil: 'commit' })
  await page.locator('.contest-stats .stats-kpi-grid').waitFor()
  const batchDownloadPromise = page.waitForEvent('download')
  await page.getByRole('button', { name: '导出 Excel', exact: true }).click()
  const batchDownload = await batchDownloadPromise
  assert.match(batchDownload.suggestedFilename(), /batch-.*-statistics\.xlsx$/)

  const runPicker = page.locator('.contest-stats .batch-picker')
  const runMenu = page.locator('.batch-picker-menu')
  await runPicker.getByText(/最新批次/).click()
  await runMenu.getByRole('button', { name: '下一页' }).click()
  await runMenu.getByText('2 / 3').waitFor()
  assert.equal(await runMenu.locator('.batch-option').count(), 0, 'unavailable runs are filtered')
  assert.match(await runPicker.innerText(), /最新批次/)
  assert.equal(new URL(page.url()).searchParams.get('batchId'), batchId)
  await runMenu.getByRole('button', { name: '下一页' }).click()
  await runMenu.getByText('早期批次').click()
  await page.waitForURL((url) => url.searchParams.get('batchId') === earlierBatchId)
  await page.locator('.contest-stats .stats-kpi-grid').waitFor()
  assert.match(await runPicker.innerText(), /早期批次/)

  assert.deepEqual(errors, [])
  console.log('Problem and contest statistics UI, charts, prefix/suffix controls, and Excel downloads work cleanly')
} finally {
  await browser.close()
}
