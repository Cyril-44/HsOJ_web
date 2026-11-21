// Local HTTP fixtures only: no real account or registration setting is changed.
import { chromium } from 'playwright'
import assert from 'node:assert/strict'

const base = process.env.SMOKE_URL
assert(base)
let enabled = false
let unavailable = true
let submissions = 0
const requests=[]
const browser = await chromium.launch({ headless: true })
try {
  const context = await browser.newContext()
  await context.addInitScript(() => localStorage.setItem('oj.locale', 'zh-CN'))
  await context.route(/\/api\//, async route => {
    const request = route.request()
    const pathname = new URL(request.url()).pathname
    if (!pathname.startsWith('/api/')) return route.continue()
    const path = pathname.replace(/^\/api/, '')
    requests.push(path)
    if (path === '/auth/recaptcha-policy') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { deploymentEnabled: false, revision: { revisionNo: 1, enabled: {} }, catalog: [] } }) })
    }
    if (path === '/auth/capabilities') {
      return route.fulfill({ status: unavailable ? 503 : 200, contentType: 'application/json', body: JSON.stringify(unavailable ? { error: { code: 'unavailable' } } : { data: { registrationEnabled: enabled } }) })
    }
    if (path === '/auth/register') {
      submissions++
      assert.equal(request.postDataJSON().email, 'registration@example.test')
      return route.fulfill({ status: 403, contentType: 'application/json', body: JSON.stringify({ error: { code: 'registration_closed' } }) })
    }
    if (path === '/auth/refresh' || path === '/auth/me') {
      return route.fulfill({ status: 401, contentType: 'application/json', body: JSON.stringify({ error: { code: 'unauthorized' } }) })
    }
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { items: [] } }) })
  })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  page.setDefaultTimeout(10000)
  await page.goto(`${base}/register`)
  try { await page.getByRole('alert').getByRole('button', { name: '重试', exact: true }).waitFor() } catch(error) { console.error({requests,errors,url:page.url(),body:(await page.locator('body').innerText()).slice(0,2500)});throw error }
  assert.equal(await page.locator('.login-card form').count(), 0, 'failed capability requests must not enable registration')
  unavailable = false
  await page.getByRole('alert').getByRole('button', { name: '重试', exact: true }).click()
  await page.getByRole('status').filter({ hasText: '注册通道已关闭' }).waitFor()
  await page.getByRole('link', { name: '返回登录', exact: true }).click()
  await page.locator('.login-card form').waitFor()
  assert.equal(await page.locator('.login-card a[href="/register"]').count(), 0)
  enabled = true
  await page.reload()
  await page.locator('.login-card a[href="/register"]').click()
  await page.locator('input[autocomplete="nickname"]').fill('New reader')
  await page.locator('input[type="email"]').fill('registration@example.test')
  await page.locator('input[autocomplete="new-password"]').first().fill('a-valid-test-password')
  await page.locator('input[autocomplete="new-password"]').nth(1).fill('a-valid-test-password')
  // This page was opened while registration was enabled. A closure must still
  // be handled on submit and replace the form with the current server policy.
  enabled = false
  await page.locator('.login-card button[type="submit"]').click()
  await page.getByRole('status').filter({ hasText: '注册通道已关闭' }).waitFor()
  assert.equal(submissions, 1)
  assert.equal(await page.locator('.login-card form').count(), 0)
  assert.deepEqual(errors, [])
  console.log('PASS: anonymous capabilities, retry, closed registration and stale-page submission')
} finally {
  await browser.close()
}
