import assert from 'node:assert/strict'
import { chromium } from 'playwright'

const base = process.env.SMOKE_URL
assert(base)
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const user = { id: id(1), email: 'team@example.com', displayName: 'Team user', role: 'user', isActive: true, preferredLocale: 'zh-CN', siteAllowPermissions: [], siteDenyPermissions: [] }
const team = { id: id(10), name: 'Route fixture', kind: 'team', ownerId: user.id, isPublic: true, joinType: 'open' }
const discussion = { id: id(20), authorId: user.id, title: 'Route fixture', body: 'Body', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), floorCount: 0, isLocked: false, isPinned: false, permissions: { reply: true } }
const post = { id: id(25), slug: 'team-route-fixture', teamId: team.id, authorId: user.id, title: 'Blog route fixture', body: 'Blog body', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), revisionNo: 1, moderationState: 'published', visibility: 'team', isPinned: false, commentsLocked: false, commentCount: 0 }
const contest = { id: id(30), teamId: team.id, name: 'Contest route fixture', description: '', startsAt: new Date(Date.now() - 3600000).toISOString(), endsAt: new Date(Date.now() + 3600000).toISOString(), format: 'fully_open', scoreBasis: 'best', scoreboardVisibility: 'live', ownScoreVisible: true, freezeMinutes: 0, penaltyMinutes: 0, penaltyMode: 'score', maxSubmissionsPerProblem: 0, createdBy: user.id, problems: [], permissions: { manage: false } }
const token = `header.${Buffer.from(JSON.stringify({ sub: user.id, exp: 1999999999 })).toString('base64url')}.signature`
const reads = []
const createdPosts = []
const pageErrors = []
const browser = await chromium.launch({ headless: true })
try {
  const context = await browser.newContext()
  await context.addInitScript(value => { localStorage.setItem('oj.accessToken', value); localStorage.setItem('oj.locale', 'zh-CN') }, token)
  await context.route(/\/api\//, async route => {
    const request = route.request(), url = new URL(request.url()), path = url.pathname.slice(4)
    if (!url.pathname.startsWith('/api/')) return route.continue()
    reads.push({ method: request.method(), path, search: url.search })
    let data = { items: [] }
    if (path === '/auth/me') data = user
    else if (path === '/auth/recaptcha-policy') data = { deploymentEnabled: false, groups: [], revision: { revisionNo: 1, enabled: {} }, catalog: [] }
    else if (path === `/teams/${team.id}`) data = team
    else if (path === `/teams/${team.id}/me`) data = { teamId: team.id, isMember: true, role: 'owner', allowPermissions: [], denyPermissions: [] }
    else if (path === `/discussions/${discussion.id}`) data = { discussion, revisions: [] }
    else if (path === `/discussions/${discussion.id}/replies`) data = { items: [], total: 0, page: 1, pageSize: 20 }
    else if (path === `/blogs/${post.slug}`) data = { post, revisions: [] }
    else if (path === `/blogs/${post.slug}/comments`) data = { items: [], total: 0, page: 1, pageSize: 20 }
    else if (path === '/blogs' && request.method() === 'POST') {
      const payload = request.postDataJSON()
      createdPosts.push(payload)
      const created = { ...post, id: id(26), slug: payload.slug, title: payload.title, body: payload.body, visibility: payload.visibility }
      data = { post: created, revisions: [] }
    }
    else if (path === `/blogs/new-team-post`) data = { post: { ...post, id: id(26), slug: 'new-team-post', title: 'New team post', body: 'Team blog body' }, revisions: [] }
    else if (path === `/blogs/new-team-post/comments`) data = { items: [], total: 0, page: 1, pageSize: 20 }
    else if (path === '/blogs') data = { items: [post], total: 1, page: 1, pageSize: 20 }
    else if (path === `/contests/${contest.id}`) data = contest
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ data }) })
  })
  const page = await context.newPage()
  page.setDefaultTimeout(12000)
  page.on('pageerror', error => pageErrors.push(error.message))
  await page.goto(`${base}/team/${team.id}/discussions/${discussion.id}`)
  await page.getByRole('heading', { name: discussion.title }).waitFor()
  assert(reads.some(read => read.method === 'GET' && read.path === `/discussions/${discussion.id}`), 'valid team discussion should load')
  await page.locator('a.back-link').click()
  await page.waitForURL(`**/team/${team.id}/discussions`)
  await page.getByRole('heading', { name: '讨论区', exact: true }).waitFor()
  assert(reads.some(read => read.method === 'GET' && read.path === '/discussions'), 'team discussion list should load')
  assert.equal(reads.filter(read => read.method === 'GET' && (read.path === '/discussions/' || read.path.startsWith('/discussions//'))).length, 0, 'leaving detail must not issue an empty detail or posts request')
  await page.goto(`${base}/team/${team.id}/blogs/${post.slug}`)
  await page.getByRole('heading', { name: post.title }).waitFor()
  assert(reads.some(read => read.method === 'GET' && read.path === `/blogs/${post.slug}`), 'valid team blog should load')
  await page.locator('a.back-link').click()
  await page.waitForURL(`**/team/${team.id}/blogs`)
  await page.getByRole('heading', { name: '博客' }).waitFor()
  await page.getByText(post.title, { exact: true }).waitFor()
  await page.locator('.blog-badge', { hasText: '团队可见' }).waitFor()
  assert(reads.some(read => read.method === 'GET' && read.path === '/blogs' && read.search.includes(`teamId=${team.id}`)), 'team blog list should load with its domain query')
  assert.equal(reads.filter(read => read.method === 'GET' && (read.path === '/blogs/' || read.path.startsWith('/blogs//') || read.path === '/blogs//comments')).length, 0, 'leaving blog detail must not issue an empty detail or comments request')
  await page.goto(`${base}/team/${team.id}/blogs/new`)
  await page.locator('.blog-ownership-notice').getByText('(team)', { exact: true }).waitFor()
  await page.locator('input[placeholder="my-first-blog"]').fill('new-team-post')
  await page.locator('input[maxlength="200"]').fill('New team post')
  await page.locator('.cm-content').first().waitFor()
  await page.locator('.cm-content').first().fill('Team blog body')
  await page.getByRole('button', { name: '发布', exact: true }).click()
  await page.waitForURL(`**/team/${team.id}/blogs/new-team-post`)
  assert.equal(createdPosts.length, 1, 'team blog creation must submit once')
  assert.equal(createdPosts[0].teamId, team.id, 'team blog creation must send teamId')
  assert.equal(createdPosts[0].visibility, 'team', 'team blog creation must send latest visibility=team')
  await page.goto(`${base}/team/${team.id}/contests/${contest.id}`)
  await page.getByRole('heading', { name: contest.name }).waitFor()
  assert(reads.some(read => read.method === 'GET' && read.path === `/contests/${contest.id}`), 'valid team contest should load')
  await page.locator('a.back-link').click()
  await page.waitForURL(`**/team/${team.id}/contests`)
  await page.getByRole('heading', { name: '比赛列表', exact: true }).waitFor()
  assert(reads.some(read => read.method === 'GET' && read.path === '/contests'), 'team contest list should load')
  assert.equal(reads.filter(read => read.method === 'GET' && (read.path === '/contests/' || read.path.startsWith('/contests//'))).length, 0, 'leaving contest detail must not issue an empty detail request')
  assert.deepEqual(pageErrors, [], 'team workspace blog/discussion/contest transitions must have zero page errors')
  console.log('PASS team discussion, blog, and contest detail to list: valid detail, team blog visibility, and scoped list requests only')
} finally { await browser.close() }
