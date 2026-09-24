import { chromium } from 'playwright'
import assert from 'node:assert/strict'
const browser = await chromium.launch({ headless: true })
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
  await page.route(/localhost:5175\/api\//, route => route.fulfill({ contentType: 'application/json', body: '{"data":{"items":[]}}' }))
  // The dev server runs with captcha keys configured; serve a no-op script
  // instead of aborting so the login page finishes initialization.
  await page.route('https://www.recaptcha.net/**', route => route.fulfill({
    contentType: 'application/javascript',
    body: "window.n=0;window.grecaptcha={ready:cb=>cb(),render:()=>0,reset:()=>{},execute:async(k,{action})=>action+'-'+(++window.n)};window.__hsojRecaptchaOnload()",
  }))
  await page.goto(process.env.SMOKE_URL || 'http://localhost:5175/login')
  await page.locator('.login-card').waitFor()
  await page.evaluate(async () => {
    const { notify } = await import('/src/shared/notifications/notifications.ts')
    notify('修订已创建', 'success')
    notify('网络连接失败，请稍后重试', 'error')
  })
  const cards = page.locator('.notification-card')
  await cards.first().waitFor()
  assert.equal(await cards.count(), 2)
  await page.waitForTimeout(350)
  const box = await cards.first().boundingBox()
  assert(box.x > 850 && box.y < 40)
  assert(await cards.first().evaluate(el => getComputedStyle(el).opacity) === '1')
  await cards.first().hover()
  await page.waitForTimeout(4600)
  assert.equal(await cards.count(), 2)
  await page.mouse.move(0, 790)
  await page.waitForTimeout(4400)
  assert.equal(await cards.count(), 0)
  await page.evaluate(async () => {
    const { notify } = await import('/src/shared/notifications/notifications.ts')
    notify('修订已创建', 'success')
  })
  await page.locator('.notification-close').click()
  await page.waitForTimeout(300)
  assert.equal(await cards.count(), 0)
  await page.setViewportSize({ width: 375, height: 812 })
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
  await page.evaluate(async () => {
    const { notify } = await import('/src/shared/notifications/notifications.ts')
    notify('修订已创建', 'success')
    notify('这是一条较长的错误消息，用于确认小屏幕上能够完整换行显示。', 'error')
  })
  await cards.first().waitFor()
  await page.waitForTimeout(100)
  const mobile = await cards.first().boundingBox()
  assert(mobile.x >= 0 && mobile.x + mobile.width <= 375)
  assert.equal(await cards.first().evaluate(el => getComputedStyle(el).transitionDuration), '0s')
  await page.screenshot({ path: '/tmp/hsoj-notifications-mobile.png' })
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'no-preference' })
  await page.screenshot({ path: '/tmp/hsoj-notifications-desktop.png' })
  console.log('PASS: top-right stack, entry animation, hover pause, auto dismissal, manual close, mobile bounds, reduced motion')
} finally { await browser.close() }
