import { chromium } from 'playwright'
import assert from 'node:assert/strict'

const base = process.env.SMOKE_URL
assert(base)
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const actor = {
  id: id(1),
  email: 'reader@example.com',
  displayName: 'Reader',
  role: 'user',
  isActive: true,
  preferredLocale: 'en-US',
}
const token = `header.${Buffer.from(JSON.stringify({ sub: actor.id, exp: 1999999999 })).toString('base64url')}.signature`
const teamId = id(2)
const publicId = id(3)
const personalId = id(4)
const teamSetId = id(5)
const newSetId = id(6)
const problemId = id(7)
const bankId = id(8)
const revisionId = id(9)
const candidateId = id(10)
const metadata = (setId, name, options = {}) => ({
  id: setId,
  name,
  description: `${name} description`,
  ownerId: actor.id,
  ...(options.teamId ? { teamId: options.teamId, teamName: 'Fixture team' } : {}),
  isPublic: options.isPublic ?? false,
  version: options.version ?? 1,
  canEdit: options.canEdit ?? false,
  canViewScores: options.canViewScores ?? false,
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
})
const sets = new Map([
  [publicId, metadata(publicId, 'Public fixture', { isPublic: true })],
  [personalId, metadata(personalId, 'Personal fixture', { canEdit: true })],
  [teamSetId, metadata(teamSetId, 'Team fixture', { teamId, canEdit: true, canViewScores: true })],
  [newSetId, metadata(newSetId, 'Created fixture', { canEdit: true, canViewScores: true })],
])
const lists = []
const problemQueries = []
const mutations = []
let teamRole = 'member'
const browser = await chromium.launch({ headless: true })
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
  await context.addInitScript((accessToken) => {
    localStorage.setItem('oj.accessToken', accessToken)
    localStorage.setItem('oj.locale', 'en-US')
    localStorage.setItem('oj.theme', 'light')
  }, token)
  await context.route(/\/api\//, async (route) => {
    const url = new URL(route.request().url())
    if (!url.pathname.startsWith('/api/')) return route.continue()
    const path = url.pathname.slice(4)
    const method = route.request().method()
    let data = { items: [] }
    if (path === '/auth/me') data = actor
    else if (path === '/auth/refresh') data = { user: actor, accessToken: token }
    else if (path === '/security/recaptcha-policy') data = { revision: { revisionNo: 1, enabled: {} }, catalog: [], groups: [], deploymentEnabled: false }
    else if (path === '/domains/0') data = { id: '0', name: 'HsOJ', kind: 'root' }
    else if (path === '/domains/0/me') data = { domainId: '0', userId: actor.id, role: 'member', allowPermissions: [], denyPermissions: [] }
    else if (path === `/domains/${teamId}`) data = { id: teamId, name: 'Fixture team', kind: 'team' }
    else if (path === `/domains/${teamId}/me`) data = { domainId: teamId, userId: actor.id, role: teamRole, allowPermissions: [], denyPermissions: [] }
    else if (path === '/problem-sets' && method === 'GET') {
      const scope = url.searchParams.get('scope')
      const requestedTeam = url.searchParams.get('teamId')
      lists.push({ scope, teamId: requestedTeam, q: url.searchParams.get('q'), page: url.searchParams.get('page') })
      const items = requestedTeam
        ? [sets.get(teamSetId)]
        : scope === 'mine'
          ? [sets.get(personalId)]
          : [sets.get(publicId)]
      data = { items, total: 21, page: Number(url.searchParams.get('page') || 1), pageSize: 20 }
    } else if (path === '/problem-sets' && method === 'POST') {
      const payload = route.request().postDataJSON()
      mutations.push({ method, path, payload })
      const created = sets.get(newSetId)
      created.name = payload.name
      created.description = payload.description
      created.isPublic = payload.isPublic
      data = created
    } else if (path.startsWith('/problem-sets/')) {
      const parts = path.split('/').filter(Boolean)
      const setId = parts[1]
      const set = sets.get(setId)
      if (parts.length === 2 && method === 'GET') data = set
      else if (parts[2] === 'problems' && method === 'GET') {
        data = {
          items: [{
            id: problemId,
            slug: 'fixture-problem',
            bankId,
            bank: { id: bankId, displayName: 'Main', kind: 'local' },
            ownerId: actor.id,
            currentRevisionId: revisionId,
            currentRevision: { id: revisionId, branches: [{ branch: 'Default', title: 'Fixture problem', language: 'en-US' }] },
            tags: ['math'],
            difficulty: 2,
            myStatus: 'solved',
          }],
          total: 1,
          page: 1,
          pageSize: 20,
        }
      } else if (parts[2] === 'scores' && method === 'GET') {
        data = {
          items: [{ userId: actor.id, displayName: 'Reader', scores: [{ problemId, score: 0 }] }],
          total: 1,
          page: 1,
          pageSize: 10,
          problems: [{ id: problemId, slug: 'fixture-problem', currentRevision: { branches: [{ branch: 'Default', title: 'Fixture problem' }] } }],
          problemTotal: 1,
          problemPage: 1,
          problemPageSize: 8,
        }
      } else if (parts[2] === 'history' && parts.length === 3 && method === 'GET') {
        data = { items: [{ version: 1, name: set.name, isPublic: set.isPublic, createdAt: set.createdAt }], total: 1, page: 1, pageSize: 10 }
      } else if (parts[2] === 'history' && parts[4] === 'restore' && method === 'POST') {
        mutations.push({ method, path, payload: route.request().postDataJSON() })
        set.version += 1
        set.name = 'Restored fixture'
        data = set
      } else if (method === 'PATCH') {
        const payload = route.request().postDataJSON()
        mutations.push({ method, path, payload })
        set.version += 1
        data = set
      }
    } else if (path === '/problems' && method === 'GET') {
      problemQueries.push({
        q: url.searchParams.get('q'),
        scope: url.searchParams.get('scope'),
        pageSize: url.searchParams.get('pageSize'),
      })
      data = {
        items: [{
          id: candidateId,
          slug: 'candidate-problem',
          bankId,
          bank: { id: bankId, displayName: 'Main', kind: 'local' },
          ownerId: actor.id,
          currentRevisionId: revisionId,
          currentRevision: { id: revisionId, branches: [{ branch: 'Default', title: 'Candidate problem' }] },
          tags: ['graphs'],
          difficulty: 3,
        }],
        total: 1,
        page: 1,
        pageSize: 10,
      }
    }
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ data }) })
  })
  await context.route('https://quotes.fixture.invalid/**', (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify({ hitokoto: 'Fixture quote', from: 'Fixture', from_who: 'Fixture author' }) }),
  )
  const page = await context.newPage()
  page.setDefaultTimeout(10000)
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()) })

  await page.goto(`${base}/home`)
  await page.getByRole('link', { name: 'Problem sets', exact: true }).waitFor()
  await page.getByRole('link', { name: 'Problem sets', exact: true }).click()
  await page.getByRole('heading', { name: 'Problem sets' }).waitFor()
  assert(await page.locator('.set-search').evaluate((element) => element.closest('.directory-panel__filters') !== null))
  assert(await page.locator('.set-grid').evaluate((element) => element.closest('.directory-panel__body') !== null))
  assert.equal(await page.getByRole('button', { name: 'Create problem set' }).count(), 0, 'public directory must be read-only')
  assert.equal(await page.getByText('Browse public problem sets shared across the site.').count(), 0)
  assert.equal(await page.getByRole('link', { name: 'My problem sets' }).count(), 0)
  assert.equal(await page.getByRole('link', { name: 'Public fixture' }).count(), 1)
  await page.getByRole('button', { name: 'Next' }).click()
  const problemSetSearchResponse = page.waitForResponse((response) => {
    const url = new URL(response.url())
    return (
      response.request().method() === 'GET' &&
      url.pathname === '/api/problem-sets' &&
      url.searchParams.get('q') === 'Public' &&
      url.searchParams.get('page') === '1'
    )
  })
  await page.getByRole('searchbox', { name: 'Search problem sets' }).fill('Public')
  await problemSetSearchResponse
  assert.equal(lists.at(-1).q, 'Public')
  assert.equal(lists.at(-1).page, '1')
  assert.equal(await page.getByRole('searchbox', { name: 'Search problem sets' }).evaluate((input) => getComputedStyle(input).height), '36px')
  await page.goto(`${base}/home`)
  await page.getByRole('button', { name: 'Account menu for Reader' }).click()
  await page.getByRole('menuitem', { name: 'Problem sets', exact: true }).click()
  await page.waitForURL('**/user/mine/problem-sets')
  assert.equal(await page.getByRole('heading', { name: 'Problem sets' }).count(), 1, 'problem sets keeps a screen-reader heading')
  assert(await page.getByRole('heading', { name: 'Problem sets' }).evaluate((element) => element.classList.contains('sr-only')))
  assert.equal(await page.locator('.profile-tabs .router-link-exact-active').getAttribute('href'), '/user/mine/problem-sets')
  await page.getByRole('link', { name: 'Personal fixture' }).waitFor()
  assert.deepEqual(lists.at(-1), { scope: 'mine', teamId: null, q: null, page: '1' })
  await page.getByRole('button', { name: 'Create problem set' }).click()
  await page.getByLabel('Name').fill('Created fixture')
  await page.getByLabel('Description').fill('Created from browser fixture')
  await page.getByRole('button', { name: 'Create problem set' }).last().click()
  await page.waitForURL(`**/user/mine/problem-sets/${newSetId}`)
  assert.equal(mutations[0].payload.name, 'Created fixture')

  await page.goto(`${base}/user/mine/problem-sets/${personalId}`)
  await page.getByRole('heading', { name: 'Personal fixture' }).waitFor()
  const tableHead = await page.locator('.problem-list-head').innerText()
  assert.match(tableHead, /STATE.*SLUG.*NAME.*TAGS.*DIFFICULTY/s)
  assert.doesNotMatch(tableHead, /Submissions|Acceptance/)
  assert.equal(await page.getByText('✓').count(), 1, 'problem State should use myStatus')
  await page.getByPlaceholder('Search all accessible problems').fill('candidate')
  await page.getByText('candidate-problem').waitFor()
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  assert.deepEqual(problemQueries.at(-1), { q: 'candidate', scope: 'all', pageSize: '10' })
  assert(mutations.some((mutation) => mutation.payload.addProblemId === candidateId))
  assert.equal(await page.getByRole('tab', { name: 'Scores' }).count(), 0, 'personal sets do not expose scores')
  await page.getByRole('tab', { name: 'History' }).click()
  await page.getByRole('button', { name: 'Restore' }).click()
  await page.getByRole('button', { name: 'Confirm action' }).click()
  await page.getByRole('heading', { name: 'Restored fixture' }).waitFor()
  assert(mutations.some((mutation) => mutation.path.includes('/history/1/restore')))

  await page.goto(`${base}/team/${teamId}/problem-sets`)
  await page.getByRole('link', { name: 'Team fixture' }).waitFor()
  assert(await page.locator('.team-tabs').getByRole('link', { name: 'Problem sets', exact: true }).isVisible(), 'team tab should show problem sets')
  assert.deepEqual(lists.at(-1), { scope: null, teamId, q: null, page: '1' })
  await page.getByRole('link', { name: 'Team fixture' }).click()
  await page.getByRole('tab', { name: 'Scores' }).waitFor()
  await page.getByRole('tab', { name: 'Scores' }).click()
  await page.getByRole('cell', { name: '0', exact: true }).waitFor()
  assert.equal(await page.getByRole('cell', { name: '—', exact: true }).count(), 0, 'zero is a real score')
  await page.evaluate(() => localStorage.setItem('oj.theme', 'dark'))
  await page.setViewportSize({ width: 390, height: 844 })
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'mobile layout must not overflow the viewport')
  await page.screenshot({ path: '/tmp/hsoj-problem-sets-mobile.png', fullPage: true })
  teamRole = 'guest'
  await page.reload()
  await page.goto(`${base}/team/${teamId}/problem-sets`)
  await page.getByRole('link', { name: 'Team fixture' }).waitFor()
  assert.equal(await page.getByRole('button', { name: 'Create problem set' }).count(), 0, 'team nonmembers cannot create')

  assert.deepEqual(errors, [])
  console.log('Problem sets: public/personal/team scopes, editing, score and history controls verified')
} finally {
  await browser.close()
}
