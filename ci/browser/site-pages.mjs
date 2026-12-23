import { chromium } from 'playwright'
import assert from 'node:assert/strict'

const base = process.env.SMOKE_URL
const statusUrl = 'https://stats.uptimerobot.com/0VmxOYz4Lc'
assert(base)
const browser = await chromium.launch({ headless: true })
const calls = []
try {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } })
  await context.addInitScript(() => localStorage.setItem('oj.locale', 'zh-CN'))
  await context.route(url => url.pathname.startsWith('/api/'), async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    const path = url.pathname.replace(/^\/api/, '')
    calls.push({ path, locale: url.searchParams.get('locale'), headers: request.headers() })
    if (path.startsWith('/auth/')) {
      return route.fulfill({ status: 401, contentType: 'application/json', body: JSON.stringify({ error: { code: 'unauthorized' } }) })
    }
    const match = path.match(/^\/site-pages\/([a-z-]+)$/)
    if (!match) return route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ error: { code: 'not_found' } }) })
    const locale = url.searchParams.get('locale')
    return route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({ data: {
        title: `${match[1]} ${locale}`,
        body: locale === 'zh-CN' ? '## 中文正文\n\n来自站点页面。' : '## English body\n\nServed as **Markdown**.',
      } }),
    })
  })
  const page = await context.newPage()
  page.setDefaultTimeout(12_000)
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  for (const slug of ['about', 'terms-of-service', 'privacy-policy', 'disclaimer']) {
    await page.goto(`${base}/about${slug === 'about' ? '' : `/${slug}`}`)
    try {
      await page.getByRole('heading', { name: `${slug} zh-CN`, exact: true }).waitFor()
    } catch (error) {
      console.error({ slug, calls, text: (await page.locator('body').innerText()).slice(-1500), errors })
      throw error
    }
    await page.getByRole('heading', { name: '中文正文', exact: true }).waitFor()
    assert.equal(new URL(page.url()).pathname, `/about${slug === 'about' ? '' : `/${slug}`}`)
    assert.equal(await page.getByText('Served as Markdown.').count(), 0)
  }

  await page.goto(`${base}/about`)
  await page.getByRole('heading', { name: 'about zh-CN', exact: true }).waitFor()
  const footer = page.locator('.site-footer nav')
  const status = footer.locator(`a[href="${statusUrl}"]`)
  assert.equal(await status.innerText(), '服务器状态')
  await page.locator('.n-base-selection').click()
  await page.getByText('English', { exact: true }).last().click()
  await page.getByRole('heading', { name: 'about en-US', exact: true }).waitFor()
  await page.getByRole('heading', { name: 'English body', exact: true }).waitFor()
  await page.getByText('Served as Markdown.').waitFor()
  assert(page.url().endsWith('/about'))
  assert(calls.some(call => call.path === '/site-pages/about' && call.locale === 'en-US'))
  assert(calls.some(call => call.path === '/site-pages/about'))
  assert(!calls.some(call => call.path.startsWith('/blogs/')))
  for (const call of calls.filter(call => call.path.startsWith('/site-pages/'))) {
    assert.equal(call.headers.authorization, undefined, 'public page request must not send authorization')
    assert.equal(call.headers['x-recaptcha-token'], undefined, 'public page request must not send CAPTCHA token')
  }
  assert(!page.url().includes('/login'))
  await page.setViewportSize({ width: 390, height: 844 })
  await page.evaluate(() => window.scrollTo(0, 0))
  assert(
    await page.evaluate(() => {
      const content = document.querySelector('.site-page')
      const footer = document.querySelector('.site-footer')
      return Boolean(content && footer && content.getBoundingClientRect().right <= window.innerWidth && footer.getBoundingClientRect().right <= window.innerWidth && footer.scrollWidth <= footer.clientWidth)
    }),
    'public content and footer should fit a mobile viewport',
  )
  assert.equal(await footer.locator('a').count(), 5)
  assert.equal(await status.innerText(), 'Server Status')

  await context.route(url => url.pathname.startsWith('/api/'), route => route.abort('connectionrefused'))
  await context.route(statusUrl, route => route.fulfill({ contentType: 'text/html', body: 'Status' }))
  await page.goto(`${base}/`)
  const [popup] = await Promise.all([page.waitForEvent('popup'), status.click()])
  await popup.waitForURL(statusUrl)
  await popup.close()
  assert.deepEqual(errors, [])
  await context.close()
} finally {
  await browser.close()
}
