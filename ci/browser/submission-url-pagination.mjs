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
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } })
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
    requests.push({ path, page, params: Object.fromEntries(url.searchParams) })
    if (path === '/auth/me') return envelope(route, user)
    if (path === '/auth/refresh') return envelope(route, { user, accessToken: token })
    if (path === '/auth/capabilities') return envelope(route, { registrationEnabled: true })
    if (path === '/domains/0') return envelope(route, { id: '0', name: 'HsOJ', kind: 'global', countdowns: [] })
    if (path === '/domains/0/me') return envelope(route, { domainId: '0', userId: user.id, role: 'owner', allowPermissions: [], denyPermissions: [] })
    if (path === `/domains/${teamId}`) return envelope(route, { id: teamId, kind: 'team', name: 'URL Paging Team' })
    if (path === `/domains/${teamId}/me`) return envelope(route, { domainId: teamId, userId: user.id, isMember: true, role: 'owner', allowPermissions: [], denyPermissions: [] })
    if (path === `/users/${user.id}/profile`) return envelope(route, { userId: user.id, displayName: user.displayName, bio: '', signature: '', avatarUrl: '', updatedAt: '2026-11-05T08:00:00Z' })
    if (path === '/submissions') {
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
        domainId: '0',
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
    if (path === '/admin/logs' || path === '/admin/operations') {
      const operation = path.endsWith('/operations')
      const item = operation
        ? { id: `operation-${page}`, sources: ['problem'], actorId: user.id, action: 'UpdateProblem', reason: 'Fixture', occurredAt: '2026-11-05T08:00:00Z', rows: 1, restorable: false }
        : { id: `audit-${page}`, source: 'problem', action: 'UpdateProblem', actorId: user.id, summary: `Audit page ${page}`, reason: 'Fixture', occurredAt: '2026-11-05T08:00:00Z' }
      return envelope(route, {
        items: [item],
        total: 251,
        page,
        pageSize,
        availableSources: ['problem'],
        availableActions: [{ source: 'problem', action: 'UpdateProblem' }],
        availableGroups: [],
      })
    }
    return envelope(route, { items: [], total: 0, page, pageSize })
  })

  const page = await context.newPage()
  const requestsFor = (path, value) => requests.filter((item) => item.path === path && item.page === value)
  await page.goto(`${base}/submissions?page=3&keep=preserved#results`)
  await page.locator('.record-id').filter({ hasText: '#p3-submi' }).waitFor()
  assert.equal(requestsFor('/submissions', 3).length, 1, 'deep link page loads once')
  assert.deepEqual(new URL(page.url()).searchParams.get('keep'), 'preserved')
  assert.equal(new URL(page.url()).hash, '#results')
  await page.reload()
  await page.locator('.record-id').filter({ hasText: '#p3-submi' }).waitFor()
  assert.equal(requestsFor('/submissions', 3).length, 2, 'refresh retains the deep-linked page')

  await page.getByRole('button', { name: '第 4 页', exact: true }).click()
  await page.locator('.record-id').filter({ hasText: '#p4-submi' }).waitFor()
  assert.equal(new URL(page.url()).searchParams.get('page'), '4')
  assert.equal(new URL(page.url()).searchParams.get('keep'), 'preserved')
  assert.equal(new URL(page.url()).hash, '#results')
  await page.goBack()
  await page.locator('.record-id').filter({ hasText: '#p3-submi' }).waitFor()
  assert.equal(new URL(page.url()).searchParams.get('page'), '3')
  await page.goForward()
  await page.locator('.record-id').filter({ hasText: '#p4-submi' }).waitFor()

  await page.locator('.submission-scope-tab').filter({ hasText: '我的' }).click()
  await page.locator('.record-id').filter({ hasText: '#p1-submi' }).waitFor()
  assert.equal(new URL(page.url()).searchParams.get('page'), '1', 'filter change resets page')
  assert.equal(new URL(page.url()).searchParams.has('scope'), false, 'filters are not serialized')
  assert.equal(new URL(page.url()).searchParams.get('keep'), 'preserved')

  await page.goto(`${base}/submissions?page=-2&q=keep#malformed`)
  await page.locator('.record-id').filter({ hasText: '#p1-submi' }).waitFor()
  assert.equal(new URL(page.url()).searchParams.get('page'), '1', 'invalid page normalizes to one')
  assert.equal(new URL(page.url()).searchParams.get('q'), 'keep')
  assert.equal(new URL(page.url()).hash, '#malformed')

  await page.goto(`${base}/submissions?page=9&keep=clamp#bounded`)
  await page.locator('.record-id').filter({ hasText: '#p6-submi' }).waitFor()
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
  await page.locator('.record-id').filter({ hasText: '#p2-submi' }).waitFor()
  const problemRequest = requests.findLast((item) => item.path === '/submissions' && item.page === 2)
  assert.equal(problemRequest?.params.problemSlug, 'P001')
  assert.equal(new URL(page.url()).searchParams.get('keep'), 'problem')
  assert.equal(new URL(page.url()).hash, '#problem')
  assert.equal(new URL(page.url()).searchParams.has('problemSlug'), false)

  await page.goto(`${base}/team/${teamId}/submissions?page=2&keep=team#team`)
  await page.locator('.record-id').filter({ hasText: '#p2-submi' }).waitFor()
  const teamRequest = requests.findLast((item) => item.path === '/submissions' && item.page === 2 && item.params.teamId === teamId)
  assert.equal(teamRequest?.params.teamId, teamId)
  assert.equal(new URL(page.url()).searchParams.get('keep'), 'team')
  assert.equal(new URL(page.url()).hash, '#team')

  const contestId = '00000000-0000-4000-8000-000000000030'
  await page.goto(`${base}/contests/${contestId}?tab=submissions&page=2&keep=contest#contest`)
  await page.locator('.record-id').filter({ hasText: '#p2-submi' }).waitFor()
  assert(requests.some((item) => item.path === `/contests/${contestId}/submissions` && item.page === 2))
  assert.equal(new URL(page.url()).searchParams.get('tab'), 'submissions')
  assert.equal(new URL(page.url()).searchParams.get('keep'), 'contest')
  assert.equal(new URL(page.url()).hash, '#contest')

  await page.goto(`${base}/admin/logs?page=2&operationsPage=3&keep=admin#logs`)
  await page.getByText('Audit page 2').waitFor()
  assert.equal(requestsFor('/admin/logs', 2).length, 1)
  assert.equal(requestsFor('/admin/operations', 3).length, 0, 'operations tab stays lazy')
  await page.getByRole('tab', { name: '操作历史与回滚' }).click()
  await page.getByText('UpdateProblem').last().waitFor()
  assert.equal(requestsFor('/admin/operations', 3).length, 1)
  await page.getByRole('button', { name: '第 4 页', exact: true }).click()
  await page.waitForFunction(() => new URL(location.href).searchParams.get('operationsPage') === '4')
  assert.equal(new URL(page.url()).searchParams.get('page'), '2', 'audit page remains independent')
  assert.equal(new URL(page.url()).searchParams.get('keep'), 'admin')
  assert.equal(new URL(page.url()).hash, '#logs')
  await page.goBack()
  await page.waitForFunction(() => new URL(location.href).searchParams.get('operationsPage') === '3')
  await page.getByRole('tab', { name: '审计日志' }).click()
  assert.equal(new URL(page.url()).searchParams.get('page'), '2')
  assert.equal(new URL(page.url()).searchParams.get('operationsPage'), '3')
  assert.deepEqual(requestsFor('/admin/operations', 3).map((item) => item.page), [3, 3])

  assert.deepEqual(requests.filter((item) => item.path === '/submissions').map((item) => item.page).slice(0, 9), [3, 3, 4, 3, 4, 1, 1, 9, 6])
  assert.equal(requests.some((item) => item.path === '/submissions' && ('keep' in item.params || 'hash' in item.params)), false)
  console.log('URL pagination: deep links, refresh, back/forward, filters, normalization, clamp and independent audit pages passed')
  await context.close()
} finally {
  await browser.close()
}
