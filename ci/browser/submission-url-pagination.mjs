// URL-backed submission and audit paging contract; every API response is local.
import assert from 'node:assert/strict'
import { chromium } from 'playwright'

const base = process.env.SMOKE_URL
assert(base)
const user = {
  id: '00000000-0000-4000-8000-000000000001',
  email: 'pager@example.com',
  displayName: 'Pagination Admin',
  role: 'admin',
  isActive: true,
  preferredLocale: 'zh-CN',
  defaultCodeOpen: false,
}
const token = `header.${Buffer.from(JSON.stringify({ sub: user.id, exp: 1999999999 })).toString('base64url')}.signature`
const teamId = '00000000-0000-4000-8000-000000000020'
const requests = []
let releaseLatePage
const latePageResponse = new Promise((resolve) => { releaseLatePage = resolve })
const browser = await chromium.launch({ headless: true })
const envelope = (route, data) =>
  route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ data }),
  })

function pagedResult(path, page, pageSize) {
  const total = 251
  const items = page > Math.ceil(total / pageSize)
    ? []
    : [{
        id: `p${page}-submission`,
        problemSlug: 'P001',
        language: 'go',
        userId: user.id,
        createdAt: '2026-11-05T08:00:00Z',
        resultVisibility: 'compile_only',
        currentRevision: { compilationStatus: 'success' },
      }]
  return { items, total, page, pageSize }
}

try {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 900 },
    timezoneId: 'Asia/Shanghai',
  })
  await context.addInitScript((value) => {
    localStorage.setItem('oj.accessToken', value)
    localStorage.setItem('oj.locale', 'zh-CN')
    localStorage.setItem('oj.theme', 'light')
  }, token)
  await context.route(/\/api\//, async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    if (!url.pathname.startsWith('/api/')) return route.continue()
    const path = url.pathname.slice(4)
    const page = Number(url.searchParams.get('page') ?? 1)
    const pageSize = Number(url.searchParams.get('pageSize') ?? 50)
    requests.push({
      path,
      page,
      params: Object.fromEntries(url.searchParams),
      statuses: url.searchParams.getAll('status'),
      languages: url.searchParams.getAll('language'),
    })
    if (path === '/auth/me') return envelope(route, user)
    if (path === '/auth/recaptcha-policy') return envelope(route, { deploymentEnabled: false, revision: { revisionNo: 1, enabled: {} }, catalog: [] })
    if (path === '/auth/refresh') return envelope(route, { user, accessToken: token })
    if (path === '/auth/capabilities') return envelope(route, { registrationEnabled: true })
    if (path === '/problems/catalog/languages')
      return envelope(route, {
        items: [
          { language: 'cpp', version: '17', displayName: 'C++ 17' },
          { language: 'go', version: '', displayName: 'Go' },
        ],
      })
    if (path === `/teams/${teamId}`) return envelope(route, { id: teamId, name: 'URL Paging Team' })
    if (path === `/teams/${teamId}/me`) return envelope(route, { teamId: teamId, userId: user.id, isMember: true, role: 'owner', allowPermissions: [], denyPermissions: [] })
    if (path === `/users/${user.id}/profile`) return envelope(route, { userId: user.id, displayName: user.displayName, bio: '', signature: '', avatarUrl: '', updatedAt: '2026-11-05T08:00:00Z' })
    if (path === '/submissions' || path === '/admin/submissions') {
      if (page === 8 && url.searchParams.get('keep') === 'late') {
        await latePageResponse
        return envelope(route, { items: [], total: 75, page, pageSize })
      }
      const result = pagedResult(path, page, pageSize)
      // The high deep-link deliberately returns an empty page so the composable clamps.
      if (page === 9) result.items = []
      return envelope(route, result)
    }
    if (path === '/contests/00000000-0000-4000-8000-000000000030') {
      return envelope(route, {
        id: '00000000-0000-4000-8000-000000000030',
        name: 'URL paging contest',
        startsAt: '2026-11-01T00:00:00Z',
        endsAt: '2026-11-02T00:00:00Z',
        format: 'fully_open',
        scoreBasis: 'best',
        scoreboardVisibility: 'hidden',
        ownScoreVisible: true,
        problems: [],
        createdBy: user.id,
        createdAt: '2026-10-01T00:00:00Z',
        permissions: { manage: false, readProblems: true, submit: true, scoreboard: false, registered: true },
      })
    }
    if (path === '/contests/00000000-0000-4000-8000-000000000030/submissions')
      return envelope(route, pagedResult(path, page, pageSize))
    if (path === '/admin/logs') {
      return envelope(route, {
        items: [{
          id: 'audit-' + page,
          operationId: 'fixture-operation',
          type: 'GET /fixture/{id}',
          actorId: user.id,
          detail: { method: 'GET', path: '/fixture/{id}', outcome: 'success', reason: '/fixture/audit/page-' + page },
          statusCode: 200,
          requestId: 'request-' + page,
          occurredAt: '2026-11-05T08:00:00Z',
        }],
        total: 251,
        page,
        pageSize,
        catalog: [{ operationId: 'fixture-operation', method: 'GET', path: '/fixture/{id}', family: 'fixture', captcha: null }],
      })
    }
    if (path === '/admin/logs/settings')
      return envelope(route, { catalog: [], enabled: {}, revisionNo: 1 })
    return envelope(route, { items: [], total: 0, page, pageSize })
  })

  const page = await context.newPage()
  const requestsFor = (path, value) => requests.filter((item) => item.path === path && item.page === value)
  const submissionRow = (pageNumber) => page.locator('.submission-row').filter({
    has: page.locator(`a[href="/submissions/p${pageNumber}-submission"]`),
  })
  await page.goto(`${base}/submissions?page=3&keep=preserved#results`)
  await submissionRow(3).waitFor()
  assert.equal(await submissionRow(3).locator('.problem-link').getAttribute('href'), '/problems/P001')
  assert.equal(await submissionRow(3).locator('.record-user a').getAttribute('href'), `/users/${user.id}/profile`)
  assert.equal(await submissionRow(3).locator('.result-cell').getAttribute('href'), '/submissions/p3-submission')
  assert.equal(requestsFor('/submissions', 3).length, 1, 'deep link page loads once')
  assert.deepEqual(new URL(page.url()).searchParams.get('keep'), 'preserved')
  assert.equal(new URL(page.url()).hash, '#results')
  await page.reload()
  await submissionRow(3).waitFor()
  assert.equal(requestsFor('/submissions', 3).length, 2, 'refresh retains the deep-linked page')

  await page.getByRole('button', { name: '第 4 页', exact: true }).click()
  await submissionRow(4).waitFor()
  assert.equal(new URL(page.url()).searchParams.get('page'), '4')
  assert.equal(new URL(page.url()).searchParams.get('keep'), 'preserved')
  assert.equal(new URL(page.url()).hash, '#results')
  await page.goBack()
  await submissionRow(3).waitFor()
  assert.equal(new URL(page.url()).searchParams.get('page'), '3')
  await page.goForward()
  await submissionRow(4).waitFor()

  await page.locator('.submission-scope-tab').filter({ hasText: '我的' }).click()
  await submissionRow(1).waitFor()
  assert.equal(new URL(page.url()).searchParams.get('page'), '1', 'filter change resets page')
  assert.equal(new URL(page.url()).searchParams.has('scope'), false, 'filters are not serialized')
  assert.equal(new URL(page.url()).searchParams.get('keep'), 'preserved')

  await page.getByRole('button', { name: '第 2 页', exact: true }).click()
  await submissionRow(2).waitFor()
  const queryBeforeFilter = requests.filter((item) => item.path === '/submissions').length
  const searchBoxes = page.locator('.submission-search-fields input')
  assert.equal(await searchBoxes.count(), 2, 'problem and submitter have separate inputs')
  await searchBoxes.nth(0).fill('P001')
  await searchBoxes.nth(1).fill('Ada')
  await page.locator('.submission-status-select').click()
  await page
    .locator('.n-base-select-option')
    .filter({ hasText: 'AC — 通过' })
    .click()
  await page
    .locator('.n-base-select-option')
    .filter({ hasText: 'WA — 答案错误' })
    .click()
  const selectedStatusTags = await page
    .locator('.submission-status-select .n-tag')
    .allTextContents()
  assert.deepEqual(
    selectedStatusTags.map((text) => text.trim()),
    ['AC', 'WA'],
    'selected status tags show short abbreviations without full description',
  )
  await page.locator('.submission-language-select').click()
  await page
    .locator('.n-base-select-option')
    .filter({ hasText: 'C++ 17' })
    .click()
  await page.locator('.n-base-select-option').filter({ hasText: 'Go' }).click()
  await page
    .locator('.n-base-select-option')
    .filter({ hasText: '提交答案文件' })
    .click()
  await page.keyboard.press('Escape')
  await page.locator('.page-heading h1').click()
  await page.getByLabel('开始日期').fill('2026-11-01')
  await page.getByLabel('结束日期').fill('2026-11-03')
  await page.getByRole('button', { name: '搜索', exact: true }).click()
  await submissionRow(1).waitFor()
  const filteredRequest = requests.slice(queryBeforeFilter).find(
    (item) => item.path === '/submissions' && item.params.q === 'P001',
  )
  assert.equal(filteredRequest?.page, 1, 'filter submit resets the URL synced page')
  assert.deepEqual(filteredRequest?.statuses, ['accepted', 'wrong_answer'])
  assert.deepEqual(filteredRequest?.languages, ['cpp/17', 'go', 'output_only'])
  assert.equal(filteredRequest?.params.q, 'P001')
  assert.equal(filteredRequest?.params.user, 'Ada')
  assert.equal(filteredRequest?.params.createdFrom, '2026-10-31T16:00:00.000Z')
  assert.equal(filteredRequest?.params.createdBefore, '2026-11-03T16:00:00.000Z')

  const requestsBeforeInvalidRange = requests.filter(
    (item) => item.path === '/submissions',
  ).length
  await page.getByLabel('开始日期').fill('2026-11-05')
  await page.getByLabel('结束日期').fill('2026-11-04')
  await page.getByRole('button', { name: '搜索', exact: true }).click()
  await page
    .getByRole('alert')
    .getByText('开始日期不能晚于结束日期。')
    .waitFor()
  assert.equal(
    requests.filter((item) => item.path === '/submissions').length,
    requestsBeforeInvalidRange,
    'invalid date range does not issue a request',
  )
  await page.setViewportSize({ width: 390, height: 844 })
  await page.waitForTimeout(300)
  const mobileLayout = await page.evaluate(() => ({
    documentWidth: document.documentElement.scrollWidth,
    viewportWidth: document.documentElement.clientWidth,
    filterRights: [...document.querySelectorAll('.submission-multi-filter')].map(
      (item) => item.getBoundingClientRect().right,
    ),
    searchButtonTop: document.querySelector('.submission-filter-panel .search-row > button').getBoundingClientRect().top,
    inputBottom: document.querySelector('.submission-search-fields').getBoundingClientRect().bottom,
  }))
  assert(
    mobileLayout.documentWidth <= mobileLayout.viewportWidth,
    'mobile directory has no horizontal overflow',
  )
  assert(
    mobileLayout.filterRights.every(
      (right) => right <= mobileLayout.viewportWidth,
    ),
    'multi-select filters fit mobile width',
  )
  assert(
    mobileLayout.searchButtonTop >= mobileLayout.inputBottom,
    'search button wraps below the two inputs',
  )

  await page.goto(`${base}/submissions?page=-2&q=keep#malformed`)
  await submissionRow(1).waitFor()
  assert.equal(new URL(page.url()).searchParams.get('page'), '1', 'invalid page normalizes to one')
  assert.equal(new URL(page.url()).searchParams.get('q'), 'keep')
  assert.equal(new URL(page.url()).hash, '#malformed')

  await page.goto(`${base}/submissions?page=9&keep=clamp#bounded`)
  await submissionRow(6).waitFor()
  assert.equal(new URL(page.url()).searchParams.get('page'), '6', 'out-of-range page clamps to final page')
  assert.deepEqual(requestsFor('/submissions', 9).map((item) => item.page), [9])
  assert(requestsFor('/submissions', 6).length >= 1)
  assert.equal(new URL(page.url()).hash, '#bounded')

  const lateRequest = page.waitForRequest((request) => {
    const url = new URL(request.url())
    return url.pathname.endsWith('/api/submissions') && url.searchParams.get('page') === '8'
  })
  await page.goto(`${base}/submissions?page=8&keep=late#late`)
  await page.waitForFunction(() => new URL(location.href).searchParams.get('keep') === 'late')
  await lateRequest
  await page.goto(`${base}/user/mine/settings?destination=kept#dest`)
  releaseLatePage()
  await page.waitForTimeout(100)
  assert.equal(new URL(page.url()).pathname, '/user/mine/settings')
  assert.equal(new URL(page.url()).searchParams.get('destination'), 'kept')
  assert.equal(new URL(page.url()).hash, '#dest', 'late clamp cannot rewrite destination URL after navigation')

  await page.goto(`${base}/problems/P001/submissions?page=2&keep=problem#problem`)
  await submissionRow(2).waitFor()
  const problemRequest = requests.findLast((item) => item.path === '/submissions' && item.page === 2)
  assert.equal(problemRequest?.params.problemSlug, 'P001')
  assert.equal(problemRequest?.params.scope, 'public')
  assert.equal(new URL(page.url()).searchParams.get('scope'), 'public')
  assert.equal(new URL(page.url()).searchParams.get('page'), '2', 'canonical scope preserves a deep-linked page')
  assert.equal(new URL(page.url()).searchParams.get('keep'), 'problem')
  assert.equal(new URL(page.url()).hash, '#problem')
  assert.equal(new URL(page.url()).searchParams.has('problemSlug'), false)

  await page.goto(`${base}/problems/P001/submissions?scope=mine&page=2&keep=problem-mine#mine`)
  await submissionRow(2).waitFor()
  assert(requests.some((item) => item.path === '/submissions' && item.page === 2 && item.params.scope === 'mine' && item.params.problemSlug === 'P001'))
  await page.reload()
  await submissionRow(2).waitFor()
  assert(requests.some((item) => item.path === '/submissions' && item.page === 2 && item.params.scope === 'mine' && item.params.problemSlug === 'P001'))
  await page.locator('.submission-scope-tab').filter({ hasText: '公开广场' }).click()
  await submissionRow(1).waitFor()
  assert.equal(new URL(page.url()).searchParams.get('scope'), 'public')
  assert.equal(new URL(page.url()).searchParams.get('keep'), 'problem-mine')
  const beforeScopePageBack = requests.length
  await page.goBack()
  await page.waitForFunction(() => new URL(location.href).searchParams.get('scope') === 'mine')
  await submissionRow(2).waitFor()
  assert.equal(new URL(page.url()).searchParams.get('scope'), 'mine', 'Back restores problem scope')
  assert.equal(requests.length - beforeScopePageBack, 1, 'scope and page restored together load once')

  await page.goto(`${base}/problems/P001/submissions?scope=all&page=2&keep=problem-all#all`)
  await submissionRow(2).waitFor()
  const allProblemRequest = requests.findLast((item) => item.path === '/submissions' && item.page === 2 && item.params.scope === 'all')
  assert.equal(allProblemRequest?.params.problemSlug, 'P001')
  assert.equal(await page.locator('.submission-scope-tab').filter({ hasText: '全部' }).count(), 1)
  assert.equal(new URL(page.url()).searchParams.get('keep'), 'problem-all')

  await page.goto(`${base}/team/${teamId}/submissions?page=2&keep=team#team`)
  await submissionRow(2).waitFor()
  const teamRequest = requests.findLast((item) => item.path === '/submissions' && item.page === 2 && item.params.teamId === teamId)
  assert.equal(teamRequest?.params.teamId, teamId)
  assert.equal(new URL(page.url()).searchParams.get('keep'), 'team')
  assert.equal(new URL(page.url()).hash, '#team')

  const contestId = '00000000-0000-4000-8000-000000000030'
  await page.goto(`${base}/contests/${contestId}?tab=submissions&page=2&keep=contest#contest`)
  await submissionRow(2).waitFor()
  assert(requests.some((item) => item.path === `/contests/${contestId}/submissions` && item.page === 2))
  assert.equal(new URL(page.url()).searchParams.get('tab'), 'submissions')
  assert.equal(new URL(page.url()).searchParams.get('keep'), 'contest')
  assert.equal(new URL(page.url()).hash, '#contest')

  await page.goto(base + '/admin/logs?page=2&keep=admin#logs')
  await page.getByText('/fixture/audit/page-2').waitFor()
  assert.equal(requestsFor('/admin/logs', 2).length, 1)
  await page.getByRole('button', { name: '第 4 页', exact: true }).click()
  await page.getByText('/fixture/audit/page-4').waitFor()
  assert.equal(new URL(page.url()).searchParams.get('page'), '4')
  assert.equal(new URL(page.url()).searchParams.get('keep'), 'admin')
  assert.equal(new URL(page.url()).hash, '#logs')
  await page.goBack()
  await page.getByText('/fixture/audit/page-2').waitFor()
  assert.equal(new URL(page.url()).searchParams.get('page'), '2')

  const beforeAdminSubmissions = requests.length
  await page.goto(`${base}/admin/submissions?page=3&keep=admin-submissions#results`)
  await submissionRow(3).waitFor()
  assert.equal(await page.locator('.page-heading').count(), 0, 'admin page has no duplicate heading')
  assert.equal(await page.locator('.submission-scope-options').count(), 0, 'admin page has no public/mine scope tabs')
  const initialAdminSubmissionRequest = requests.slice(beforeAdminSubmissions).find((item) => item.path === '/admin/submissions')
  assert.equal(initialAdminSubmissionRequest?.page, 3)
  assert.equal(initialAdminSubmissionRequest?.params.scope, undefined)
  assert.equal(requests.slice(beforeAdminSubmissions).some((item) => item.path === '/submissions'), false, 'admin listing never falls back to the public endpoint')
  await page.getByRole('searchbox', { name: '题目名称 / slug / 提交 ID…' }).fill('P2048')
  await page.getByRole('searchbox', { name: '提交人搜索' }).fill('Alice')
  await page.getByRole('button', { name: '搜索', exact: true }).click()
  await page.waitForFunction(() => new URL(location.href).searchParams.get('page') === '1')
  const filteredAdminSubmissionRequest = requests.findLast((item) => item.path === '/admin/submissions')
  assert.equal(filteredAdminSubmissionRequest?.params.q, 'P2048')
  assert.equal(filteredAdminSubmissionRequest?.params.user, 'Alice')
  assert.equal(filteredAdminSubmissionRequest?.page, 1)
  assert.equal(filteredAdminSubmissionRequest?.params.scope, undefined)
  assert.equal(new URL(page.url()).searchParams.get('keep'), 'admin-submissions')
  assert.equal(new URL(page.url()).hash, '#results')

  assert.deepEqual(
    requests.filter((item) => item.path === '/submissions').map((item) => item.page).slice(0, 11),
    [3, 3, 4, 3, 4, 1, 2, 1, 1, 9, 6],
  )
  assert.equal(requests.some((item) => item.path === '/submissions' && ('keep' in item.params || 'hash' in item.params)), false)
  console.log('URL pagination: deep links, refresh, back/forward, filters, normalization, clamp and independent audit pages passed')
  await context.close()
} finally {
  await browser.close()
}
