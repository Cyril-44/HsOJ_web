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
    else if (path === '/auth/recaptcha-policy') data = { deploymentEnabled: false, revision: { revisionNo: 1, enabled: {} }, catalog: [] }
    else if (path === '/blogs')
      data = { items: [], total: 0, page: 1, pageSize: 20 }
    else if (path === '/personal/favorites/status') {
      requests.push({
        method: 'GET',
        path,
        favoritePath: url.searchParams.get('path'),
      })
      data = { saved: favorite?.path === url.searchParams.get('path') }
    } else if (path === '/personal/favorites' && request.method() === 'PUT') {
      const body = request.postDataJSON()
      requests.push({ method: 'PUT', path, body })
      favorite = body.saved
        ? { ...body, savedAt: '2026-11-10T08:00:00Z' }
        : null
      data = {
        saved: Boolean(favorite),
        ...(favorite ? { item: favorite } : {}),
      }
    } else if (path === '/personal/favorites' && request.method() === 'GET') {
      requests.push({
        method: 'GET',
        path,
        query: Object.fromEntries(url.searchParams),
      })
      const items = favorite ? [favorite] : []
      data = {
        items,
        total: 21,
        page: Number(url.searchParams.get('page') || 1),
        pageSize: 20,
      }
    }
    await route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({ data }),
    })
  })
  await context.route('https://quotes.fixture.invalid/**', (route) =>
    route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({ hitokoto: 'Fixture quote', from: 'Fixture', from_who: 'Fixture author' }),
    }),
  )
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
    requests.filter((item) => item.path === '/personal/favorites/status').length,
    1,
  )

  await page.getByRole('button', { name: '打开收藏夹', exact: true }).click()
  await page.waitForURL('**/user/mine/favorites')
  await page.getByRole('link', { name: '收藏夹', exact: true }).waitFor()
  assert.equal(await page.locator('.favorite-search').locator('xpath=..').getAttribute('class'), 'directory-panel__filters')
  assert(await page.locator('.favorites-card').evaluate((element) => element.closest('.directory-panel__body') !== null))
  assert.equal(await page.getByRole('heading', { name: '收藏夹', exact: true }).count(), 1, 'favorites keeps a screen-reader heading')
  assert(await page.getByRole('heading', { name: '收藏夹', exact: true }).evaluate((element) => element.classList.contains('sr-only')))
  await page.getByRole('button', { name: 'Favorite User 的账号菜单' }).click()
  await page.getByRole('menuitem', { name: '收藏夹', exact: true }).waitFor()
  await page.getByRole('menuitem', { name: '题单', exact: true }).waitFor()
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Favorite User 的账号菜单' }).click()
  await page.getByRole('menuitem', { name: '收藏夹', exact: true }).click()
  await page.waitForURL('**/user/mine/favorites')
  const favoriteLink = page.locator('.favorites-table tbody a').first()
  await favoriteLink.waitFor()
  assert.equal(
    await page.locator('.favorites-page').evaluate((element) => element.clientWidth),
    await page.locator('.favorites-page').evaluate((element) => element.parentElement.clientWidth),
    'favorites fills parent width',
  )
  assert.equal(await page.locator('[aria-sort="descending"]').count(), 1)
  await page.getByRole('button', { name: '下一页' }).click()
  const storedTitle = favorite.title
  const favoriteSearchResponse = page.waitForResponse((response) => {
    const url = new URL(response.url())
    return (
      response.request().method() === 'GET' &&
      url.pathname === '/api/personal/favorites' &&
      url.searchParams.get('q') === 'visible' &&
      url.searchParams.get('page') === '1'
    )
  })
  await page.getByRole('searchbox', { name: '搜索收藏' }).fill('visible')
  await favoriteSearchResponse
  assert(requests.some((item) => item.query?.q === 'visible' && item.query.page === '1'), 'search from page 2 returns to page 1')
  await page.getByRole('button', { name: '网格视图' }).click()
  assert.equal(await page.getByRole('button', { name: '网格视图' }).getAttribute('aria-pressed'), 'true')
  assert.equal(await page.locator('.favorite-tile').count(), 1)
  assert.equal(await page.locator('.favorite-search input').evaluate((input) => getComputedStyle(input).height), '36px')
  await page.getByRole('button', { name: '列表视图' }).click()
  await page.getByRole('button', { name: '名称' }).click()
  await page.waitForResponse(
    (response) =>
      response.request().method() === 'GET' &&
      new URL(response.url()).pathname === '/api/personal/favorites' &&
      new URL(response.url()).searchParams.get('sort') === 'title',
  )
  assert(
    requests.some(
      (item) =>
        item.path === '/personal/favorites' &&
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
      requests.filter((item) => item.path === '/personal/favorites/status').length,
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
    requests.filter((item) => item.path === '/personal/favorites/status').length,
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
