import assert from 'node:assert/strict'
import { chromium } from 'playwright'

const base = process.env.SMOKE_URL
assert(base)
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const user = { id: id(1), email: 'team@example.com', displayName: 'Team user', role: 'user', isActive: true, preferredLocale: 'zh-CN' }
const team = { id: id(10), name: 'Route fixture', kind: 'team', ownerId: user.id, isPublic: true, joinType: 'open' }
const discussion = { id: id(20), authorId: user.id, title: 'Route fixture', body: 'Body', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), floorCount: 0, isLocked: false, isPinned: false, permissions: { reply: true } }
const post = { slug: 'team-route-fixture', domainId: team.id, authorId: user.id, title: 'Blog route fixture', body: 'Blog body', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), revisionNo: 1, moderationState: 'published', visibility: 'domain', commentCount: 0 }
const contest = { id: id(30), domainId: team.id, name: 'Contest route fixture', description: '', startsAt: new Date(Date.now() - 3600000).toISOString(), endsAt: new Date(Date.now() + 3600000).toISOString(), format: 'fully_open', scoreBasis: 'best', scoreboardVisibility: 'live', ownScoreVisible: true, freezeMinutes: 0, penaltyMinutes: 0, penaltyMode: 'score', maxSubmissionsPerProblem: 0, createdBy: user.id, problems: [], permissions: { manage: false } }
const token = `header.${Buffer.from(JSON.stringify({ sub: user.id, exp: 1999999999 })).toString('base64url')}.signature`
const reads = []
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
    else if (path === '/security/recaptcha-policy') data = { deploymentEnabled: false, groups: [], revision: { revisionNo: 1, enabled: {} }, catalog: [] }
    else if (path === '/domains/0') data = { id: '0', kind: 'global', name: 'HsOJ' }
    else if (path === '/domains/0/me') data = { domainId: '0', isMember: true, role: 'member', allowPermissions: [], denyPermissions: [] }
    else if (path === `/domains/${team.id}`) data = team
    else if (path === `/domains/${team.id}/me`) data = { domainId: team.id, isMember: true, role: 'owner', allowPermissions: [], denyPermissions: [] }
    else if (path === `/discussions/${discussion.id}`) data = { discussion, revisions: [] }
    else if (path === `/discussions/${discussion.id}/posts`) data = { items: [], total: 0, page: 1, pageSize: 20 }
    else if (path === `/posts/${post.slug}`) data = { post, revisions: [] }
    else if (path === `/posts/${post.slug}/comments`) data = { items: [], total: 0, page: 1, pageSize: 20 }
    else if (path === '/posts') data = { items: [], total: 0, page: 1, pageSize: 20 }
    else if (path === `/contests/${contest.id}`) data = contest
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ data }) })
  })
  const page = await context.newPage()
  page.setDefaultTimeout(12000)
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
  assert(reads.some(read => read.method === 'GET' && read.path === `/posts/${post.slug}`), 'valid team blog should load')
  await page.locator('a.back-link').click()
  await page.waitForURL(`**/team/${team.id}/blogs`)
  await page.getByRole('heading', { name: '博客' }).waitFor()
  assert(reads.some(read => read.method === 'GET' && read.path === '/posts' && read.search.includes(`domainId=${team.id}`)), 'team blog list should load with its domain query')
  assert.equal(reads.filter(read => read.method === 'GET' && (read.path === '/posts/' || read.path.startsWith('/posts//') || read.path === '/posts//comments')).length, 0, 'leaving blog detail must not issue an empty detail or comments request')
  await page.goto(`${base}/team/${team.id}/contests/${contest.id}`)
  await page.getByRole('heading', { name: contest.name }).waitFor()
  assert(reads.some(read => read.method === 'GET' && read.path === `/contests/${contest.id}`), 'valid team contest should load')
  await page.locator('a.back-link').click()
  await page.waitForURL(`**/team/${team.id}/contests`)
  await page.getByRole('heading', { name: '比赛列表', exact: true }).waitFor()
  assert(reads.some(read => read.method === 'GET' && read.path === '/contests'), 'team contest list should load')
  assert.equal(reads.filter(read => read.method === 'GET' && (read.path === '/contests/' || read.path.startsWith('/contests//'))).length, 0, 'leaving contest detail must not issue an empty detail request')
  console.log('PASS team discussion, blog, and contest detail to list: valid detail and domain-scoped list requests only')
} finally { await browser.close() }
