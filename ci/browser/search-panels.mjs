// Local API fixtures verify shared search-panel layout and list query contracts.
import assert from 'node:assert/strict'
import { chromium } from 'playwright'

const base = process.env.SMOKE_URL
assert(base)
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const now = '2026-10-31T12:00:00Z'
const actor = {
  id: id(1),
  email: 'search@example.test',
  displayName: 'Search Fixture',
  role: 'user',
  isActive: true,
  preferredLocale: 'zh-CN',
  siteAllowPermissions: [],
  siteDenyPermissions: [],
}
const bank = {
  id: id(2),
  slug: 'main',
  displayName: 'Main bank',
  kind: 'local',
  adapter: 'local',
  isPrimary: true,
  isEnabled: true,
  createdAt: now,
  updatedAt: now,
}
const problem = {
  id: id(3),
  slug: 'search-fixture',
  ownerId: actor.id,
  bankId: bank.id,
  bank,
  currentRevisionId: id(4),
  tags: [],
  currentRevision: {
    id: id(4),
    revisionNo: 1,
    typeCode: 'traditional',
    typeConfig: {},
    timeLimitMs: 1000,
    memoryLimitKb: 262144,
    branches: [
      {
        branch: 'Default',
        language: 'zh-CN',
        title: 'Search fixture',
        statementMode: 'markdown',
        statement: '',
      },
    ],
  },
}
const user = {
  id: actor.id,
  displayName: actor.displayName,
  signature: 'Search fixture',
  role: 'user',
  isActive: true,
  createdAt: now,
}
const post = {
  id: id(5),
  slug: 'search-fixture',
  title: 'Search fixture',
  authorId: actor.id,
  authorDisplayName: actor.displayName,
  visibility: 'public',
  moderationState: 'published',
  isPinned: false,
  commentsLocked: false,
  createdAt: now,
  updatedAt: now,
  commentCount: 0,
}
const teamPost = {
  id: id(50),
  slug: 'team-search-fixture',
  title: 'Team search fixture',
  authorId: actor.id,
  authorDisplayName: actor.displayName,
  visibility: 'team',
  moderationState: 'published',
  isPinned: false,
  commentsLocked: false,
  createdAt: now,
  updatedAt: now,
  commentCount: 0,
}
const discussion = {
  id: id(6),
  title: 'Search fixture',
  authorId: actor.id,
  authorDisplayName: actor.displayName,
  createdAt: now,
  floorCount: 0,
  isPinned: false,
  isLocked: false,
  moderationState: 'published',
}
const contestId = id(7)
const contest = {
  id: contestId,
  teamId: '00000000-0000-0000-0000-000000000000',
  name: 'Search fixture',
  startsAt: now,
  endsAt: '2026-11-01T12:00:00Z',
  format: 'fully_open',
  scoreBasis: 'best',
  scoreboardVisibility: 'live',
  ownScoreVisible: true,
  problems: [],
  createdBy: actor.id,
  createdAt: now,
  permissions: {
    manage: false,
    readProblems: true,
    submit: true,
    scoreboard: false,
    registered: true,
  },
}
const team = {
  id: id(8),
  name: 'Search fixture',
  ownerId: actor.id,
  description: 'Search fixture team',
  isPublic: true,
  joinType: 'open',
  memberCount: 1,
}
const paste = {
  id: id(9),
  ownerId: actor.id,
  version: 1,
  body: 'Search fixture paste',
  isPublic: true,
  createdAt: now,
  updatedAt: now,
}
const submission = {
  id: id(10),
  userId: actor.id,
  contestId,
  problemId: id(3),
  problemSlug: problem.slug,
  language: 'cpp/17',
  createdAt: now,
  updatedAt: now,
  sourceAvailable: true,
  resultVisibility: 'full',
  currentRevisionId: id(11),
  currentRevision: {
    id: id(11),
    revisionNo: 1,
    trigger: 'submit',
    status: 'done',
    verdict: 'accepted',
    verdictCode: 'accepted',
    score: 100,
    totalTimeMs: 20,
    maxTimeMs: 20,
    peakMemoryKb: 1024,
    cases: [],
    createdAt: now,
  },
}

const reads = []
const token = `header.${Buffer.from(JSON.stringify({ sub: actor.id, exp: 1999999999 })).toString('base64url')}.signature`
const pageSizes = {
  '/problems': 50,
  '/users': 50,
  '/blogs': 20,
  '/discussions': 25,
  '/contests': 50,
  '/teams': 30,
  '/pastes': 30,
  '/submissions': 50,
}
const browser = await chromium.launch({ headless: true })
try {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
    timezoneId: 'Asia/Shanghai',
  })
  await context.addInitScript((token) => {
    localStorage.setItem('oj.accessToken', token)
    localStorage.setItem('oj.locale', 'zh-CN')
    localStorage.setItem('oj.theme', 'dark')
  }, token)
  await context.route(/\/api\//, async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    if (!url.pathname.startsWith('/api/')) return route.continue()
    const path = url.pathname.slice(4)
    const params = Object.fromEntries(url.searchParams)
    if (request.method() === 'GET') reads.push({ path, params })
    let data = { items: [] }
    const page = Number(params.page || 1)
    const pageSize = Number(params.pageSize || pageSizes[path] || 50)
    const paged = (items) => ({ items, total: pageSize * 2, page, pageSize })

    if (path === '/auth/me') data = actor
    else if (path === '/auth/refresh')
      data = { user: actor, accessToken: token }
    else if (path === '/auth/recaptcha-policy')
      data = {
        deploymentEnabled: false,
        groups: [],
        revision: { revisionNo: 1, enabled: {} },
        catalog: [],
      }
    else if (path === '/problems/catalog/banks') data = { items: [bank] }
    else if (path === '/problems') data = paged([problem])
    else if (path === '/users') data = paged([user])
    else if (path === '/blogs') data = paged([post, teamPost])
    else if (path === '/discussions') data = paged([discussion])
    else if (path === '/contests') data = paged([contest])
    else if (path === '/teams') data = paged([team])
    else if (path === '/pastes') data = paged([paste])
    else if (path === '/submissions') data = paged([submission])
    else if (path === `/contests/${contestId}`) data = contest
    else if (path === `/contests/${contestId}/submissions`)
      data = paged([submission])
    await route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({ data }),
    })
  })

  const page = await context.newPage()
  page.setDefaultTimeout(12000)
  const pageErrors = []
  page.on('pageerror', (error) => pageErrors.push(error.message))
  const apiPath = (path) => `/api${path}`
  const waitForQuery = (path, expected) =>
    page.waitForResponse((response) => {
      const url = new URL(response.url())
      if (
        url.pathname !== apiPath(path) ||
        response.request().method() !== 'GET'
      )
        return false
      return Object.entries(expected).every(
        ([key, value]) => url.searchParams.get(key) === value,
      )
    })
  const assertGeometry = async (
    panel,
    { checkAboveControl = false, dualFields = false } = {},
  ) => {
    const input = panel.locator('.search-row input[type="search"]')
    const button = panel.locator('.search-row button[type="submit"]')
    const inputBox = await input.first().boundingBox()
    const buttonBox = await button.boundingBox()
    const rowBox = await panel.locator('.search-row').boundingBox()
    const panelBox = await panel.boundingBox()
    assert(inputBox && buttonBox && rowBox && panelBox)
    assert(
      inputBox.height <= 38 && Math.abs(inputBox.y - buttonBox.y) < 1,
      'search controls should share a compact row',
    )
    if (dualFields) {
      const fields = panel.locator('.submission-search-fields input')
      assert.equal(await fields.count(), 2)
      const first = await fields.nth(0).boundingBox()
      const second = await fields.nth(1).boundingBox()
      assert(first && second)
      assert(Math.abs(first.width - second.width) < 2, 'submission search inputs should have equal width')
      assert(await panel.locator('.submission-search-divider').count() === 1, 'submission fields have a visible separator')
    } else {
      assert(
        Math.abs(inputBox.x + inputBox.width - buttonBox.x) < 1,
        'search input and button should be joined',
      )
    }
    assert(
      rowBox.width >= panelBox.width - 36,
      'main search row should span the panel',
    )
    if (checkAboveControl) {
      const control = panel.locator('.search-panel__above select')
      const box = await control.boundingBox()
      assert(
        box && box.height <= 32,
        'Blog visibility select should be 30px compact',
      )
      assert(
        box.width < panelBox.width / 2,
        'Blog visibility select should not stretch across the panel',
      )
    }
    const above = panel.locator('.search-panel__above')
    if (await above.count()) {
      const box = await above.boundingBox()
      assert(
        box && box.y + box.height <= rowBox.y + 1,
        'scope/catalog controls should be above the main query',
      )
    }
    const below = panel.locator('.additional-filters')
    if (await below.count()) {
      const box = await below.boundingBox()
      assert(
        box && rowBox.y + rowBox.height <= box.y + 1,
        'secondary filters should follow the main query',
      )
    }
  }
  const submitSearch = async ({
    path,
    panel,
    mainValue,
    mainParam = 'q',
    extraValue,
    dates,
    expected,
  }) => {
    const input = panel.locator('.search-row input[type="search"]').first()
    const before = reads.filter(
      (item) => item.path === path && item.params[mainParam] === mainValue,
    ).length
    const response = waitForQuery(path, expected)
    await input.fill(mainValue)
    if (extraValue) {
      const submissionFields = panel.locator('.submission-search-fields input[type="search"]')
      if (await submissionFields.count())
        await submissionFields.nth(1).fill(extraValue)
      else
        await panel.locator('.additional-filters input[type="search"]').fill(extraValue)
    }
    if (dates) {
      const dateInputs = panel.locator('.additional-filters input[type="date"]')
      await dateInputs.nth(0).fill(dates.from)
      await dateInputs.nth(1).fill(dates.through)
    }
    await panel.locator('.search-row button[type="submit"]').click()
    await response
    await page.waitForTimeout(400)
    assert.equal(
      reads.filter(
        (item) => item.path === path && item.params[mainParam] === mainValue,
      ).length - before,
      1,
      'explicit submit should cancel the pending debounce request',
    )
  }
  const goToSecondPage = async (path) => {
    const response = waitForQuery(path, { page: '2' })
    await page.getByRole('button', { name: '下一页', exact: true }).click()
    await response
  }
  const assertMobileFit = async () => {
    await page.setViewportSize({ width: 390, height: 844 })
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      'search page should not overflow mobile width',
    )
    await page.setViewportSize({ width: 1440, height: 1000 })
  }
  const open = async (path, endpoint, rowSelector) => {
    const response = page.waitForResponse((item) => {
      const url = new URL(item.url())
      return (
        url.pathname === apiPath(endpoint) && item.request().method() === 'GET'
      )
    })
    await page.goto(`${base}${path}`)
    await response
    const panel = page.locator('form.search-panel')
    await panel.waitFor()
    if (rowSelector) await page.locator(rowSelector).first().waitFor()
    const directoryPanels = page.locator('.directory-panel')
    if (await directoryPanels.count()) {
      assert.equal(await directoryPanels.count(), 1, 'directory page has one joined panel')
    }
    if (rowSelector && await directoryPanels.count()) {
      assert(
        await page.locator(rowSelector).first().evaluate((element) =>
          Boolean(element.closest('.directory-panel__body')),
        ),
        'directory results belong to the shared panel body',
      )
    }
    return panel
  }

  let panel = await open(
    '/problems',
    '/problems',
    '.problem-list-table .problem-list-row',
  )
  await assertGeometry(panel)
  const difficultyBox = await panel.locator('.difficulty-filter input').boundingBox()
  assert(difficultyBox && difficultyBox.width >= 70 && difficultyBox.width <= 100, 'Problem difficulty input should retain its compact width')
  await goToSecondPage('/problems')
  await submitSearch({
    path: '/problems',
    panel,
    mainValue: 'problem-query',
    expected: { q: 'problem-query', page: '1' },
  })
  await assertMobileFit()

  panel = await open('/users', '/users', '.user-row')
  await assertGeometry(panel)
  await goToSecondPage('/users')
  await submitSearch({
    path: '/users',
    panel,
    mainValue: 'user-query',
    expected: { q: 'user-query', page: '1' },
  })
  await assertMobileFit()

  panel = await open('/blogs', '/blogs', '.blog-row')
  await page.locator('.blog-badge', { hasText: '团队可见' }).waitFor()
  const blogVisibilityOptions = await panel
    .locator('.search-panel__above select option')
    .evaluateAll((nodes) => nodes.map((node) => node.value))
  assert.deepEqual(
    blogVisibilityOptions,
    ['all', 'public', 'team', 'private'],
    'Blog visibility options must match the latest API contract without legacy domain',
  )
  const teamVisibilityRequest = waitForQuery('/blogs', { visibility: 'team' })
  await panel.locator('.search-panel__above select').selectOption('team')
  await teamVisibilityRequest
  const visibilityRequest = waitForQuery('/blogs', { visibility: 'private' })
  await panel.locator('.search-panel__above select').selectOption('private')
  await visibilityRequest
  await assertGeometry(panel, { checkAboveControl: true })
  await page.screenshot({
    path: '/tmp/hsoj-search-panels-blogs.png',
    fullPage: true,
  })
  await goToSecondPage('/blogs')
  await submitSearch({
    path: '/blogs',
    panel,
    mainValue: 'blog-query',
    dates: { from: '2026-11-01', through: '2026-11-03' },
    expected: {
      q: 'blog-query',
      visibility: 'private',
      createdFrom: '2026-10-31T16:00:00.000Z',
      createdBefore: '2026-11-03T16:00:00.000Z',
      page: '1',
    },
  })
  const blogDateInputs = panel.locator('.additional-filters input[type="date"]')
  const blogReadsBeforeInvalid = reads.filter((item) => item.path === '/blogs').length
  await blogDateInputs.nth(0).fill('2026-11-05')
  await blogDateInputs.nth(1).fill('2026-11-04')
  await panel.locator('.search-row button[type="submit"]').click()
  await page.getByRole('alert').getByText('开始日期不能晚于结束日期。').waitFor()
  await page.waitForTimeout(350)
  assert.equal(
    reads.filter((item) => item.path === '/blogs').length,
    blogReadsBeforeInvalid,
    'invalid blog date range does not issue a request',
  )
  await assertMobileFit()

  panel = await open('/discussions', '/discussions', '.discussion-row')
  const discussionFilters = panel.locator('.additional-filters select')
  await discussionFilters.nth(0).selectOption('updatedAt')
  const discussionSortRequest = waitForQuery('/discussions', {
    sort: 'updatedAt',
    order: 'asc',
  })
  await discussionFilters.nth(1).selectOption('asc')
  await discussionSortRequest
  await goToSecondPage('/discussions')
  await submitSearch({
    path: '/discussions',
    panel,
    mainValue: 'discussion-query',
    expected: {
      q: 'discussion-query',
      sort: 'updatedAt',
      order: 'asc',
      page: '1',
      createdFrom: '2026-10-31T16:00:00.000Z',
      createdBefore: '2026-11-02T16:00:00.000Z',
    },
    dates: { from: '2026-11-01', through: '2026-11-02' },
  })
  const discussionDateInputs = panel.locator('.additional-filters input[type="date"]')
  const discussionReadsBeforeInvalid = reads.filter((item) => item.path === '/discussions').length
  await discussionDateInputs.nth(0).fill('2026-11-05')
  await discussionDateInputs.nth(1).fill('2026-11-04')
  await panel.locator('.search-row button[type="submit"]').click()
  await page.getByRole('alert').getByText('开始日期不能晚于结束日期。').waitFor()
  await page.waitForTimeout(350)
  assert.equal(
    reads.filter((item) => item.path === '/discussions').length,
    discussionReadsBeforeInvalid,
    'invalid discussion date range does not issue a request',
  )
  await assertMobileFit()

  panel = await open('/contests', '/contests', '.contest-card')
  const contestFilters = panel.locator('.additional-filters select')
  await contestFilters.nth(0).selectOption('createdAt')
  const contestSortRequest = waitForQuery('/contests', {
    sort: 'createdAt',
    order: 'desc',
  })
  await contestFilters.nth(1).selectOption('desc')
  await contestSortRequest
  await goToSecondPage('/contests')
  await submitSearch({
    path: '/contests',
    panel,
    mainValue: 'contest-query',
    expected: {
      q: 'contest-query',
      sort: 'createdAt',
      order: 'desc',
      page: '1',
    },
  })
  await assertMobileFit()

  panel = await open('/teams', '/teams', '.team-card')
  const ownedRequest = waitForQuery('/teams', { scope: 'owned' })
  await panel
    .locator('input[name="team-scope"][value="owned"]')
    .check({ force: true })
  await ownedRequest
  await goToSecondPage('/teams')
  await submitSearch({
    path: '/teams',
    panel,
    mainValue: 'team-query',
    expected: { q: 'team-query', scope: 'owned', page: '1' },
  })
  await assertMobileFit()

  panel = await open('/pastebin', '/pastes', '.paste-row')
  await page.waitForURL('**/pastebin?scope=mine')
  assert.equal(new URL(page.url()).searchParams.get('scope'), 'mine')
  const globalRequest = waitForQuery('/pastes', { scope: 'public' })
  await panel.locator('.n-base-selection').click()
  await page
    .locator('.n-base-select-option')
    .getByText('全域公开', { exact: true })
    .click()
  await globalRequest
  assert.equal(new URL(page.url()).searchParams.get('scope'), 'global')
  const reloadedGlobalRequest = waitForQuery('/pastes', { scope: 'public' })
  await page.reload()
  await reloadedGlobalRequest
  const backToMineRequest = waitForQuery('/pastes', { scope: 'mine' })
  await page.goBack()
  await page.waitForURL('**/pastebin?scope=mine')
  await backToMineRequest
  panel = page.locator('form.search-panel')
  await goToSecondPage('/pastes')
  await submitSearch({
    path: '/pastes',
    panel,
    mainValue: 'paste-query',
    expected: { q: 'paste-query', scope: 'mine', page: '1' },
  })
  await assertMobileFit()

  panel = await open('/submissions', '/submissions', '.submission-row')
  await assertGeometry(panel, { dualFields: true })
  await goToSecondPage('/submissions')
  await submitSearch({
    path: '/submissions',
    panel,
    mainValue: 'submission-query',
    extraValue: 'submitter-query',
    expected: {
      q: 'submission-query',
      user: 'submitter-query',
      scope: 'public',
      page: '1',
    },
  })
  await assertMobileFit()

  panel = await open(
    `/problems/${problem.slug}/submissions`,
    '/submissions',
    '.submission-row',
  )
  await goToSecondPage('/submissions')
  await submitSearch({
    path: '/submissions',
    panel,
    mainValue: 'problem-submitter-query',
    mainParam: 'user',
    expected: {
      user: 'problem-submitter-query',
      problemSlug: problem.slug,
      scope: 'public',
      page: '1',
    },
  })
  await assertMobileFit()

  panel = await open(
    `/contests/${contestId}?tab=submissions`,
    `/contests/${contestId}/submissions`,
    '.contest-submissions .submission-row',
  )
  await goToSecondPage(`/contests/${contestId}/submissions`)
  await submitSearch({
    path: `/contests/${contestId}/submissions`,
    panel,
    mainValue: 'contest-submission-query',
    extraValue: 'contest-user-query',
    expected: {
      q: 'contest-submission-query',
      user: 'contest-user-query',
      page: '1',
    },
  })
  await assertMobileFit()

  assert.deepEqual(
    pageErrors,
    [],
    'search panel routes must render without unhandled page errors',
  )
  console.log(
    'PASS shared search panels: server queries, filter placement, page reset, debounce cancellation, compact row, and mobile fit',
  )
} finally {
  await browser.close()
}
