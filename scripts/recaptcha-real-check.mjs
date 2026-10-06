// 真实 reCAPTCHA 端到端验证：生产前端(:81) + 生产 API(8080) + Google 真校验。
// 流程：注册页静默 V3(auth) 提交 → 观察真实 token 与后端判定；再试一次受保护
// 写操作（登录后改偏好）验证已登录会话下的静默注入。
import { chromium } from 'playwright'

const browser = await chromium.launch({ headless: true })
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
const seen = []
page.on('response', async (r) => {
  if (r.url().includes('/api/') && (r.request().method() !== 'GET' || r.url().includes('admin'))) {
    const token = r.request().headers()['x-recaptcha-token'] ?? ''
    seen.push({ path: new URL(r.url()).pathname, method: r.request().method(), status: r.status(), tokenLen: token.length })
  }
})
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.log('CONSOLE-' + m.type().toUpperCase(), m.text().slice(0, 220)) })
page.on('requestfailed', (r) => console.log('NET-FAIL', r.url().slice(0, 120), r.failure()?.errorText))

await page.goto('http://127.0.0.1:81/register')
await page.locator('input[autocomplete=nickname]').fill('Captcha Probe')
await page.locator('input[type=email]').fill('captcha-probe@hsoj.local')
await page.locator('input[autocomplete=new-password]').first().fill('captcha-probe-Passw0rd!')
await page.locator('input[autocomplete=new-password]').nth(1).fill('captcha-probe-Passw0rd!')
await page.locator('button[type=submit]').click()
// 等注册结果（成功跳转 /problems；失败停留在表单并弹错误）
await page.waitForTimeout(8000)
const url = page.url()
const bodyText = (await page.locator('body').innerText()).slice(0, 300)
const registerCall = seen.find((s) => s.path.endsWith('/auth/register'))
console.log('register call:', JSON.stringify(registerCall))
console.log('after submit url:', url)
console.log('page says:', bodyText.replace(/\n/g, ' | ').slice(0, 200))
await page.screenshot({ path: '/tmp/hsoj-recaptcha-real.png', fullPage: false })
await browser.close()
