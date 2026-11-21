// Local browser fixtures only: no production account, quote API or database writes.
import { chromium } from 'playwright'
import assert from 'node:assert/strict'

const base = process.env.SMOKE_URL
assert(base)
const browser = await chromium.launch({ headless: true })
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
let profile = { id: id(0), kind: 'global', name: 'HsOJ', description: '欢迎来到 **HsOJ**。', countdowns: [
  { id: id(2), name: '明天的比赛', date: '2026-10-25' },
  { id: id(3), name: '今天的比赛', date: '2026-10-24' },
  { id: id(4), name: '昨天的比赛', date: '2026-10-23' },
] }
const writes = []
let failSave = true
try {
  for (const role of ['anonymous', 'user', 'admin']) {
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, timezoneId: 'Asia/Shanghai' })
    const user = { id: id(1), role, email: 'home@example.com', displayName: 'Home fixture', isActive: true, preferredLocale: 'zh-CN' }
    const token = `header.${Buffer.from(JSON.stringify({ sub: user.id, exp: 1999999999 })).toString('base64url')}.signature`
    await context.addInitScript(({ token, role }) => {
      if (role !== 'anonymous') localStorage.setItem('oj.accessToken', token)
      localStorage.setItem('oj.locale', 'zh-CN')
      localStorage.setItem('oj.theme', 'dark')
    }, { token, role })
    const reads = []
    let quoteRequests = 0
    await context.route(/https:\/\/(quotes\.fixture\.invalid|v1\.hitokoto\.cn)\//, async route => {
      quoteRequests++
      const headers = route.request().headers()
      assert(!headers.authorization && !headers['x-recaptcha-token'] && !headers.cookie && !headers.referer, 'quote request carried site credentials or referrer')
      assert.equal(new URL(route.request().url()).searchParams.get('encode'), 'json')
      if (role === 'anonymous' && quoteRequests === 1) return route.fulfill({ status: 200, contentType: 'text/html', body: '<html>temporarily unavailable</html>' })
      await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ hitokoto: '保持好奇，继续前行。', from: '本地测试', from_who: null }) })
    })
    await context.route(/\/api\//, async route => {
      const req = route.request(), url = new URL(req.url())
      if (!url.pathname.startsWith('/api/')) return route.continue()
      const path = url.pathname.replace(/^\/api/, '')
      if (req.method() === 'GET') reads.push(path)
      let data = { items: [] }
      if (path === '/auth/recaptcha-policy') data = { deploymentEnabled: false, groups: [], revision: { revisionNo: 1, enabled: {} }, catalog: [] }
      else if (path.startsWith('/auth/')) {
        if (role === 'anonymous') return route.fulfill({ status: 401, contentType: 'application/json', body: JSON.stringify({ error: { code: 'unauthorized', message: 'Not signed in' } }) })
        data = path === '/auth/me' ? user : { user, accessToken: token }
      } else if (path === '/site-pages/home' && req.method() === 'GET') data = profile
      else if (path === '/admin/site-pages/home' && req.method() === 'PATCH') {
        assert.equal(role, 'admin')
        const body = req.postDataJSON()
        writes.push(body)
        if (failSave) {
          failSave = false
          return route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: { code: 'unavailable', message: '保存暂不可用' } }) })
        }
        profile = { ...profile, ...body }
        data = profile
      }
      await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ data }) })
    })
    const page = await context.newPage()
    page.setDefaultTimeout(12_000)
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    await page.clock.setFixedTime(new Date('2026-10-24T15:59:40Z'))
    await page.goto(`${base}/home`)
    try { await page.locator('.home-intro').getByText('欢迎来到').waitFor() }
    catch (cause) { console.error({ role, reads, errors, body: (await page.locator('body').innerText()).slice(0, 3500) }); throw cause }
    assert.equal(await page.locator('.home-intro').count(), 1)
    assert(reads.includes('/site-pages/home'), 'homepage content loads from the site-page endpoint')
    assert.equal(await page.locator('.quick-grid, .metadata-grid, .hero-actions').count(), 0)
    assert.equal(await page.locator('.countdown-event').count(), 3)
    assert.match(await page.locator('.countdown-event').nth(0).innerText(), /1/)
    assert.match(await page.locator('.countdown-event').nth(1).innerText(), /就是今天/)
    assert.match(await page.locator('.countdown-event').nth(2).innerText(), /已过/)
    if (role === 'anonymous') {
      await page.getByText('一言暂时无法加载，点击右上角重试。').waitFor()
      await page.getByRole('button', { name: '换一句', exact: true }).click()
    }
    await page.getByText('保持好奇，继续前行。').waitFor()
    const intro = await page.locator('.home-intro').boundingBox(), sidebar = await page.locator('.home-sidebar').boundingBox()
    assert(sidebar.x > intro.x + intro.width, 'desktop sidebar must be to the right')
    assert.equal(await page.getByRole('button', { name: '编辑主页', exact: true }).count(), role === 'admin' ? 1 : 0)
    if (role === 'admin') {
      await page.screenshot({ path: '/tmp/hsoj-home-dark.png', fullPage: true })
      await page.getByRole('button', { name: '编辑主页', exact: true }).click()
      const dialog = page.getByRole('dialog')
      assert(await dialog.evaluate(el => el.matches(':modal')), 'homepage editor must be a modal dialog')
      await dialog.getByRole('button', { name: '添加事件', exact: true }).click()
      const last = dialog.locator('.home-event-fields').last()
      await dialog.locator('.home-edit-actions').getByRole('button', { name: '保存', exact: true }).click()
      assert.equal(writes.length, 0, 'blank event must not be submitted')
      await last.getByRole('textbox', { name: '事件名称', exact: true }).fill('NOIP')
      await last.getByLabel('日期', { exact: true }).fill('2026-11-28')
      await dialog.locator('.cm-content').first().fill('## 算法与思考\n\n欢迎来到 HsOJ。')
      await dialog.locator('.home-edit-actions').getByRole('button', { name: '保存', exact: true }).click()
      await dialog.getByRole('alert').waitFor()
      assert.equal(await last.getByRole('textbox', { name: '事件名称', exact: true }).inputValue(), 'NOIP')
      await dialog.locator('.home-edit-actions').getByRole('button', { name: '保存', exact: true }).click()
      await dialog.waitFor({ state: 'hidden' })
      assert.equal(writes.length, 2)
      assert.equal(writes[1].countdowns.length, 4)
      await page.locator('.home-intro').getByRole('heading', { name: '算法与思考' }).waitFor()
      await page.reload()
      await page.locator('.countdown-event').filter({ hasText: 'NOIP' }).waitFor()
      await page.getByRole('button', { name: '编辑主页', exact: true }).click()
      await dialog.locator('.home-event-remove').first().click()
      await dialog.getByRole('button', { name: '取消', exact: true }).click()
      assert.equal(await page.locator('.countdown-event').count(), 4, 'cancel mutated saved events')
      await page.getByRole('button', { name: '切换明暗主题', exact: true }).click()
      await page.waitForFunction(() => document.documentElement.dataset.theme === 'light')
      await page.setViewportSize({ width: 390, height: 844 })
      await page.evaluate(async () => { await Promise.all(document.getAnimations().filter(animation => animation.effect?.getComputedTiming().iterations !== Infinity).map(animation => animation.finished.catch(() => {}))) })
      assert(await page.locator('.home-intro').evaluate(el => el.getBoundingClientRect().top >= document.querySelector('.topbar').getBoundingClientRect().bottom), 'mobile navigation overlaps homepage')
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'mobile homepage overflow')
      await page.screenshot({ path: '/tmp/hsoj-home-mobile.png', fullPage: true })
      await page.getByRole('button', { name: '编辑主页', exact: true }).click()
      await dialog.getByRole('button', { name: '添加事件', exact: true }).click()
      const modalWidth = await dialog.evaluate(el => ({ width: el.clientWidth, scroll: el.scrollWidth, overflow: [...el.querySelectorAll('*')].filter(child => child.getBoundingClientRect().right > el.getBoundingClientRect().right).slice(0, 5).map(child => child.className) }))
      assert(modalWidth.scroll <= modalWidth.width, 'mobile editor overflow: ' + JSON.stringify(modalWidth))
      while (await dialog.locator('.home-event-remove').count()) await dialog.locator('.home-event-remove').first().click()
      await dialog.locator('.home-edit-actions').getByRole('button', { name: '保存', exact: true }).click()
      await dialog.waitFor({ state: 'hidden' })
      assert.deepEqual(writes.at(-1).countdowns, [])
      await page.locator('.countdown-card').getByText('暂无倒计时事件').waitFor()
    }
    assert(!reads.includes('/healthz'), 'homepage still requests removed API health widget')
    assert.deepEqual(errors, [])
    await context.close()
  }
  assert.equal(writes.length, 3, 'failed save, retry and cleared event save each use the admin homepage endpoint')
  assert.deepEqual(writes[2].countdowns, [], 'cleared events persist through the admin homepage endpoint')
  console.log('Homepage: public profile, role-dependent editing, quotes without credentials, errors/retry, persistent events, calendar dates, modal and mobile layout passed')
} finally { await browser.close() }
