// Run against Vite with both CAPTCHA keys configured and VITE_API_BASE_URL=/api/v1.
// Google and API responses are mocked; no real account or submission is created.
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
const browser = await chromium.launch({ headless: true })
try {
  const page = await browser.newPage()
  const requests = []
  let scriptLoads = 0
  await page.route(
    'https://www.recaptcha.net/recaptcha/api.js?**',
    async (route) => {
      scriptLoads++
      await route.fulfill({
        contentType: 'application/javascript',
        body: `
      window.widgets = []; window.captchaCount = 0;
      window.grecaptcha = {
        ready: cb => cb(),
        render: (el, options) => {
          const id = window.widgets.length;
          const button = document.createElement('button');
          button.type = 'button'; button.textContent = 'Mock checkbox';
          button.onclick = () => { button.disabled = true; options.callback('v2-' + (++window.captchaCount)); };
          el.appendChild(button); window.widgets.push({ button, options }); return id;
        },
        reset: id => { window.widgets[id].button.disabled = false; },
        execute: async (key, {action}) => action + '-' + (++window.captchaCount)
      };
      window.__hsojRecaptchaOnload();
    `,
      })
    },
  )
  await page.route(/localhost:5175\/api\//, async (route) => {
    const req = route.request()
    requests.push({
      path: new URL(req.url()).pathname,
      method: req.method(),
      token: req.headers()['x-recaptcha-token'],
    })
    await route.fulfill({
      status: req.url().includes('/auth/login') ? 401 : 200,
      contentType: 'application/json',
      body: JSON.stringify({
        data: { items: [] },
        error: { message: 'Mock invalid credentials' },
      }),
    })
  })
  await page.goto(process.env.SMOKE_URL || 'http://localhost:5175/login')
  const submit = page.locator('button[type=submit]')
  await page.getByRole('button', { name: 'Mock checkbox' }).waitFor()
  assert(await submit.isDisabled())
  await page.locator('input[type=email]').fill('test@example.com')
  await page.locator('input[type=password]').fill('test-password-123')
  await page.getByRole('button', { name: 'Mock checkbox' }).click()
  await submit.click()
  await page.getByRole('alert').waitFor()
  assert(await submit.isDisabled())
  assert.equal(
    requests.filter((r) => r.path.endsWith('/auth/refresh')).length,
    0,
  )
  await page.getByRole('button', { name: 'Mock checkbox' }).click()
  await submit.click()
  await page.waitForFunction(
    () =>
      document.querySelector('button[type=submit]').disabled &&
      !document
        .querySelector('button[type=submit]')
        .textContent.includes('Loading'),
  )
  const loginTokens = requests
    .filter((r) => r.path.endsWith('/auth/login'))
    .map((r) => r.token)
  assert.equal(loginTokens.length, 2)
  assert.equal(new Set(loginTokens).size, 2)
  // 登录控件过期后提交应被重新禁用（唯一保留的 V2 组件只在登录页）。
  await page.evaluate(() => {
    window.widgets.at(-1).options['expired-callback']()
  })
  assert(await submit.isDisabled())

  // 注册页同样是 V2：勾选复选框后才能提交，token 由页面组件提供。
  await page.locator('a[href="/register"]').click()
  await page.getByRole('button', { name: 'Mock checkbox' }).waitFor()
  const registerSubmit = page.locator('button[type=submit]')
  assert(await registerSubmit.isDisabled(), 'register submit must stay disabled until V2 verified')
  await page.locator('input[autocomplete=nickname]').fill('Smoke User')
  await page.locator('input[type=email]').fill('smoke@example.com')
  await page.locator('input[autocomplete=new-password]').first().fill('smoke-password-123')
  await page.locator('input[autocomplete=new-password]').nth(1).fill('smoke-password-123')
  await page.getByRole('button', { name: 'Mock checkbox' }).click()
  await page.waitForTimeout(200)
  assert(!(await registerSubmit.isDisabled()), 'register submit enables after V2 verified')
  await registerSubmit.click()
  await page.waitForTimeout(400)
  const registerCall = requests.find((r) => r.path.endsWith('/auth/register'))
  assert(registerCall, 'register request must fire')
  assert(registerCall.token.startsWith('v2-'), `register token: ${registerCall.token}`)
  assert.equal(scriptLoads, 1)

  // Exercise the same HTTP client all pages use, including concurrent v3 requests.
  await page.evaluate(async () => {
    const { http } = await import('/src/shared/api/http.ts')
    await Promise.all([
      http.post('/submissions', {}),
      http.post('/submissions', {}),
      http.post('/posts/a/comments', {}),
    ])
  })
  const submissions = requests.filter((r) => r.path.endsWith('/submissions'))
  assert.equal(new Set(submissions.map((r) => r.token)).size, 2)
  assert(submissions.every((r) => r.token.startsWith('submission-')))
  assert(
    requests
      .find((r) => r.path.endsWith('/comments'))
      .token.startsWith('comment_publish-'),
  )
  assert.equal(scriptLoads, 1)
  // Non-auth operations must complete silently without a checkbox dialog.
  await page.evaluate(async () => {
    const { http } = await import('/src/shared/api/http.ts')
    await http.patch('/domains/0/profile', {})
    await http.get('/admin/users')
    await http.get('/problems/sum/testdata/files/00000000-0000-4000-8000-000000000002/preview')
  })
  assert.equal(await page.getByRole('dialog').count(), 0)
  assert(requests.find(r => r.path.endsWith('/domains/0/profile')).token.startsWith('domain_admin-'))
  assert(requests.find(r => r.path.endsWith('/admin/users')).token.startsWith('admin-'))
  assert(requests.find(r => r.path.endsWith('/preview')).token.startsWith('file_read-'))
  console.log(
    'PASS: login/register V2 gating, testdata preview token, shared v2/v3 loader, unique concurrent tokens/actions, silent non-auth verification',
  )
} finally {
  await browser.close()
}
