// Warm up the Vite server before running browser suites so cold compilation
// does not count against the first suite's per-navigation timeout.
import { chromium } from 'playwright'
import assert from 'node:assert/strict'

const base = process.env.SMOKE_URL
assert(base, 'SMOKE_URL is required')
const origin = new URL(base).origin

const browser = await chromium.launch({ headless: true })
try {
  const context = await browser.newContext()
  await context.route('**/*', async (route) => {
    const url = new URL(route.request().url())
    if (url.origin !== origin) return route.abort()
    const { pathname } = url
    if (pathname === '/api/auth/recaptcha-policy') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          data: {
            deploymentEnabled: false,
            groups: [],
            revision: { revisionNo: 1, enabled: {} },
            catalog: [],
          },
        }),
      })
    }
    if (pathname === '/api/site-pages/home') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          data: {
            id: '00000000-0000-4000-8000-000000000000',
            kind: 'global',
            name: 'HsOJ',
            description: '',
            countdowns: [],
          },
        }),
      })
    }
    if (pathname.startsWith('/api/')) {
      return route.fulfill({
        status: 401,
        contentType: 'application/json',
        body: JSON.stringify({
          error: { code: 'unauthorized', message: 'warmup' },
        }),
      })
    }
    return route.continue()
  })

  const page = await context.newPage()
  await page.goto(`${base}/home`, { waitUntil: 'load', timeout: 120_000 })
  await page
    .locator('#app > *')
    .first()
    .waitFor({ state: 'attached', timeout: 120_000 })
} finally {
  await browser.close()
}
