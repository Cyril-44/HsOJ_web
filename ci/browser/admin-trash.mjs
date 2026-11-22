// Verify administrator recycle-bin tabs, stale response isolation and restore contracts.
import assert from 'node:assert/strict'
import { chromium } from 'playwright'

const base = process.env.SMOKE_URL
assert(base)
const admin = {
  id: '00000000-0000-4000-8000-000000000001',
  displayName: 'Admin',
  role: 'admin',
  isActive: true,
  siteAllowPermissions: [],
  siteDenyPermissions: [],
}
const reader = {
  id: '00000000-0000-4000-8000-000000000002',
  displayName: 'Reader',
  role: 'user',
  isActive: true,
  siteAllowPermissions: [],
  siteDenyPermissions: [],
}
const pasteId = '00000000-0000-4000-8000-000000000099'
const tokenFor = (user) =>
  `header.${Buffer.from(JSON.stringify({ sub: user.id, exp: 1999999999 })).toString('base64url')}.signature`
const calls = []
const restores = []
let releaseDiscussions
let discussionStarted
const discussionGate = new Promise((resolve) => {
  releaseDiscussions = resolve
})
const discussionWait = new Promise((resolve) => {
  discussionStarted = resolve
})
const browser = await chromium.launch({ headless: true })

async function fixture(context, user, locale) {
  await context.addInitScript(
    ({ token, locale }) => {
      localStorage.setItem('oj.accessToken', token)
      localStorage.setItem('oj.locale', locale)
      localStorage.setItem('oj.theme', 'dark')
    },
    { token: tokenFor(user), locale },
  )
  await context.route(/\/api\//, async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    if (!url.pathname.startsWith('/api/')) return route.continue()
    const path = url.pathname.slice(4)
    const method = request.method()
    calls.push({
      actor: user.id,
      path,
      method,
      query: Object.fromEntries(url.searchParams),
    })
    let data = { items: [], total: 0, page: 1, pageSize: 20 }
    if (path === '/auth/me') data = user
    else if (path === '/auth/recaptcha-policy')
      data = {
        deploymentEnabled: false,
        groups: [],
        revision: { revisionNo: 1, enabled: {} },
        catalog: [],
      }
    else if (path === '/admin/trash' && method === 'GET') {
      if (url.searchParams.get('type') === 'discussions') {
        discussionStarted()
        await discussionGate
      }
      const type = url.searchParams.get('type')
      const id =
        type === 'pastes'
          ? pasteId
          : `00000000-0000-4000-8000-${String(type?.length ?? 0).padStart(12, '0')}`
      data = {
        items: [
          {
            type,
            id,
            title: `${type} fixture`,
            deletedAt: '2026-11-06T10:00:00Z',
            deletedBy: admin.id,
            reason: 'Fixture reason',
            ...(type === 'pastes' ? { version: 17 } : {}),
          },
        ],
        total: 1,
        page: Number(url.searchParams.get('page') || 1),
        pageSize: Number(url.searchParams.get('pageSize') || 20),
      }
    } else if (
      path === `/admin/trash/pastes/${pasteId}/restore` &&
      method === 'POST'
    ) {
      const body = request.postDataJSON()
      assert.equal(body.expectedVersion, 17)
      assert(body.reason.trim())
      restores.push(body)
      data = {
        type: 'pastes',
        id: pasteId,
        title: 'pastes fixture',
        deletedAt: '2026-11-06T10:00:00Z',
      }
    }
    await route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({ data }),
    })
  })
}

try {
  const context = await browser.newContext({
    viewport: { width: 1360, height: 900 },
  })
  await fixture(context, admin, 'en-US')
  const page = await context.newPage()
  page.setDefaultTimeout(12000)
  await page.goto(`${base}/admin/problems/trash`)
  await page.getByRole('navigation', { name: 'Administration navigation' }).getByRole('link', { name: 'Recycle bin' }).waitFor()
  assert.equal(await page.locator('.admin-content h1').count(), 0, 'the shared admin navigation replaces the page heading')
  for (const label of [
    'Problems',
    'Contests',
    'Discussions',
    'Blogs',
    'Pastebin',
  ])
    await page.getByRole('tab', { name: label, exact: true }).waitFor()
  await page.getByText('Fixture reason', { exact: true }).waitFor().catch(async (error) => {
    console.error({ calls, body: (await page.locator('body').innerText()).slice(-1800) })
    throw error
  })

  await page.getByRole('tab', { name: 'Discussions', exact: true }).click()
  await discussionWait
  await page.getByRole('tab', { name: 'Blogs', exact: true }).click()
  await page.getByText('blogs fixture', { exact: true }).waitFor()
  releaseDiscussions()
  await page.waitForTimeout(80)
  assert.equal(
    await page.getByText('discussions fixture', { exact: true }).count(),
    0,
    'stale tab response must not replace the active tab',
  )

  await page.getByRole('tab', { name: 'Pastebin', exact: true }).click()
  await page.getByText('pastes fixture', { exact: true }).waitFor()
  const restoreResponse = page.waitForResponse(
    (response) =>
      response.request().method() === 'POST' &&
      new URL(response.url()).pathname.endsWith('/restore'),
  )
  await page.getByRole('button', { name: 'Restore', exact: true }).click()
  assert.equal(await page.locator('.reason-panel:visible').count(), 0)
  await restoreResponse
  await page.getByText('pastes fixture', { exact: true }).waitFor()
  assert.equal(restores.length, 1)
  assert.equal(restores[0].expectedVersion, 17)
  assert(restores[0].reason.includes('pastes fixture'))
  assert(
    calls.some(
      (call) =>
        call.path === '/admin/trash' &&
        call.query.type === 'pastes' &&
        call.query.page === '1',
    ),
  )

  const zhContext = await browser.newContext({
    viewport: { width: 390, height: 844 },
  })
  await fixture(zhContext, admin, 'zh-CN')
  const zhPage = await zhContext.newPage()
  await zhPage.goto(`${base}/admin/problems/trash`)
  await zhPage.getByRole('navigation', { name: '管理后台导航' }).getByRole('link', { name: '回收站' }).waitFor()
  await zhPage.getByRole('tab', { name: '剪贴板', exact: true }).waitFor()
  await zhPage.getByText('Fixture reason', { exact: true }).waitFor()
  assert(await zhPage.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'recycle-bin shell overflows the mobile viewport')

  const readerContext = await browser.newContext()
  await fixture(readerContext, reader, 'en-US')
  const readerPage = await readerContext.newPage()
  await readerPage.goto(`${base}/admin/problems/trash`)
  await readerPage
    .getByText('Only platform administrators can view the recycle bin.')
    .waitFor()
  assert.equal(
    calls.filter(
      (call) => call.actor === reader.id && call.path === '/admin/trash',
    ).length,
    0,
    'non-admins must not request recycle-bin data',
  )
  await Promise.all([context.close(), zhContext.close(), readerContext.close()])
  console.log(
    'PASS Admin recycle bin: five tabs, stale response isolation, reason/version restore, localization and role gate',
  )
} finally {
  await browser.close()
}
