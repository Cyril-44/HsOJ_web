import assert from 'node:assert/strict'
import { chromium } from 'playwright'

const base = process.env.SMOKE_URL
assert(base)
const actor = {
  id: '00000000-0000-4000-8000-000000000001',
  email: 'favorite@example.com',
  displayName: 'Favorite User',
  role: 'user',
  isActive: true,
  preferredLocale: 'zh-CN',
}
const token = `header.${Buffer.from(JSON.stringify({ sub: actor.id, exp: 1999999999 })).toString('base64url')}.signature`
let favorite = null
const requests = []
const apiTrace = []
const browser = await chromium.launch({ headless: true })
try {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 900 },
  })
  await context.addInitScript((accessToken) => {
    localStorage.setItem('oj.accessToken', accessToken)
    localStorage.setItem('oj.locale', 'zh-CN')
    localStorage.setItem('oj.theme', 'light')
  }, token)
  await context.route('**/api/**', async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    if (!url.pathname.startsWith('/api/')) return route.continue()
    const path = url.pathname.slice('/api'.length)
    apiTrace.push(`${request.method()} ${path}`)
    let data = {}
    if (path === '/auth/me') data = actor
    else if (path === '/auth/capabilities') data = { registrationEnabled: true }
    else if (path === '/posts')
      data = { items: [], total: 0, page: 1, pageSize: 20 }
    else if (path === '/favorites/status') {
      requests.push({
        method: 'GET',
        path,
        favoritePath: url.searchParams.get('path'),
      })
      data = { saved: favorite?.path === url.searchParams.get('path') }
    } else if (path === '/favorites' && request.method() === 'PUT') {
      const body = request.postDataJSON()
      requests.push({ method: 'PUT', path, body })
      favorite = body.saved
        ? { ...body, savedAt: '2026-11-10T08:00:00Z' }
        : null
      data = {
        saved: Boolean(favorite),
        ...(favorite ? { item: favorite } : {}),
      }
    } else if (path === '/favorites' && request.method() === 'GET') {
      requests.push({
        method: 'GET',
        path,
        query: Object.fromEntries(url.searchParams),
      })
      const items = favorite ? [favorite] : []
      data = {
        items,
        total: items.length,
        page: Number(url.searchParams.get('page') || 1),
        pageSize: 20,
      }
    }
    await route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({ data }),
    })
  })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text())
  })
  page.on('requestfailed', (request) =>
    errors.push(`${request.url()}: ${request.failure()?.errorText}`),
  )

  await page.goto(`${base}/blogs?search=visible#recent`)
  const star = page.getByRole('button', { name: '收藏夹', exact: true })
  await star.waitFor({ timeout: 7000 }).catch(async () => {
    console.error({
      url: page.url(),
      text: (await page.locator('body').innerText()).slice(0, 800),
      errors,
      requests,
      apiTrace,
    })
    throw new Error('Favorite trigger did not render')
  })
  const theme = page.getByRole('button', { name: '切换明暗主题', exact: true })
  await page
    .locator('.top-navigation')
    .getByRole('link', { name: '题单', exact: true })
    .waitFor()
  const starBox = await star.boundingBox()
  const themeBox = await theme.boundingBox()
  assert(
    starBox.x + starBox.width <= themeBox.x,
    'favorite trigger sits immediately before the theme toggle',
  )

  await star.click()
  await page.getByRole('button', { name: '收藏当前页面', exact: true }).click()
  assert.equal(favorite.path, '/blogs?search=visible#recent')
  assert.equal(favorite.category, 'blog')
  assert.equal(
    requests.filter((item) => item.path === '/favorites/status').length,
    1,
  )

  await page.getByRole('button', { name: '打开收藏夹', exact: true }).click()
  await page.waitForURL('**/user/mine/favorites')
  await page.getByRole('link', { name: '收藏夹', exact: true }).waitFor()
  await page.getByRole('button', { name: 'Favorite User 的账号菜单' }).click()
  await page.getByRole('menuitem', { name: '收藏夹', exact: true }).waitFor()
  await page.getByRole('menuitem', { name: '题单', exact: true }).waitFor()
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Favorite User 的账号菜单' }).click()
  await page.getByRole('menuitem', { name: '收藏夹', exact: true }).click()
  await page.waitForURL('**/user/mine/favorites')
  const favoriteLink = page.locator('.favorites-table tbody a').first()
  await favoriteLink.waitFor()
  assert.equal(await page.locator('[aria-sort="descending"]').count(), 1)
  const storedTitle = favorite.title
  await page.getByRole('button', { name: '名称' }).click()
  await page.waitForResponse(
    (response) =>
      response.request().method() === 'GET' &&
      new URL(response.url()).pathname === '/api/favorites' &&
      new URL(response.url()).searchParams.get('sort') === 'title',
  )
  assert(
    requests.some(
      (item) =>
        item.path === '/favorites' &&
        item.query?.sort === 'title' &&
        item.query.order === 'asc',
    ),
  )

  await page
    .getByRole('button', { name: `从收藏夹移除 ${storedTitle}` })
    .click()
  await page.getByText('此分类下暂无收藏。').waitFor()
  assert.equal(favorite, null)

  for (const unsafePath of [
    '/blogs?access_token=private',
    '/blogs?redirect=%2Fhome',
    '/blogs#token=private',
  ]) {
    await page.goto(`${base}${unsafePath}`)
    await star.click()
    assert.equal(
      await page.getByText('此页面无法收藏。').count(),
      1,
      unsafePath,
    )
    assert.equal(
      requests.filter((item) => item.path === '/favorites/status').length,
      1,
      `unsafe route does not reach status API: ${unsafePath}`,
    )
  }

  await page.goto(`${base}/blogs#code`)
  await star.click()
  await page
    .getByRole('button', { name: '收藏当前页面', exact: true })
    .waitFor()
  assert.equal(
    requests.filter((item) => item.path === '/favorites/status').length,
    2,
  )
  await page.keyboard.press('Escape')
  assert.equal(
    await star.evaluate((element) => document.activeElement === element),
    true,
  )

  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(`${base}/user/mine/favorites`)
  assert(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
    'favorites page fits a mobile viewport',
  )
  if (errors.length) console.error({ errors, apiTrace })
  assert.deepEqual(errors, [])
  console.log(
    'Favorites toolbar, safe routes, add/remove, sorting, and mobile layout passed',
  )
} finally {
  await browser.close()
}
