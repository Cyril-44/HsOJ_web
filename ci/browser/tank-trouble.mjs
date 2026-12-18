import assert from 'node:assert/strict'
import { chromium } from 'playwright'

const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] })
try {
  const page = await browser.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('request', request => {
    if (new URL(request.url()).pathname.startsWith('/api/')) errors.push(request.url())
  })
  await page.goto(`${process.env.SMOKE_URL}/tank-trouble?source=smoke`)
  assert.equal(new URL(page.url()).search, '?source=smoke')
  const servers = await page.evaluate(() => fetch('./servers.json').then(response => response.json()))
  assert.ok(Array.isArray(servers))
  await page.locator('#solo-mode').click()
  await page.locator('#game canvas:visible').first().waitFor()
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
