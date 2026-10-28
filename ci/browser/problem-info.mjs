// Judge-mode guidance appears beside the title, on hover, focus and touch.
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
const base = process.env.SMOKE_URL
assert(base)
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const actor = { id: id(1), email: 'reader@example.com', displayName: 'Reader', role: 'user', isActive: true, preferredLocale: 'zh-CN' }
const token = `header.${Buffer.from(JSON.stringify({ sub: actor.id, exp: 1999999999 })).toString('base64url')}.signature`
const bank = { id: id(2), displayName: 'Main', kind: 'local' }
let type = 'traditional', config = {}
const browser = await chromium.launch({ headless: true })
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
  await context.addInitScript(token => { localStorage.setItem('oj.accessToken', token); localStorage.setItem('oj.locale', 'zh-CN'); localStorage.setItem('oj.theme', 'dark') }, token)
  await context.route(/\/api\//, async route => {
    const url = new URL(route.request().url())
    if (!url.pathname.startsWith('/api/')) return route.continue()
    const path = url.pathname.slice(4)
    let data = { items: [] }
    if (path === '/auth/me') data = actor
    else if (path === '/security/recaptcha-policy') data = { revision: { revisionNo: 1, enabled: { fixture: false } }, catalog: [{ id: 'fixture', group: 'read', action: 'read', version: 3, methods: ['GET', 'POST'], pattern: '^/.*$', defaultEnabled: false }], groups: ['read'], deploymentEnabled: false }
    else if (path === '/auth/refresh') data = { user: actor, accessToken: token }
    else if (path === '/domains/0') data = { id: '0', name: 'HsOJ', kind: 'root' }
    else if (path === '/domains/0/me') data = { domainId: '0', userId: actor.id, role: 'member', allowPermissions: [], denyPermissions: [] }
    else if (path === '/problems/info-fixture') data = {
      id: id(3), slug: 'info-fixture', bankId: bank.id, bank, ownerId: id(4), currentRevisionId: id(5), permissions: { edit: false, assignPermissions: false }, tags: [], grants: [],
      currentRevision: { id: id(5), revisionNo: 1, typeCode: type, typeConfig: config, state: 'active', visibility: 'public', timeLimitMs: 1000, memoryLimitKb: 262144, branches: [{ branch: 'Default', language: 'zh-CN', title: 'Judge guidance fixture', statementMode: 'markdown', statement: 'Statement body remains readable' }] },
    }
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ data }) })
  })
  const page = await context.newPage(), errors = []
  page.setDefaultTimeout(10000)
  page.on('pageerror', error => errors.push(error.message))
  const openPage = async () => { await page.goto(`${base}/problems/info-fixture`); await page.locator('.problem-title').waitFor() }
  await openPage()
  assert.equal(await page.locator('.judge-info-trigger').count(), 0)
  for (const mode of ['interactive', 'communication']) {
    type = mode
    config = mode === 'communication' ? { communication: { mode: 'dual_source' } } : {}
    await openPage()
    const trigger = page.locator('.problem-title .judge-info-trigger')
    assert(await trigger.isVisible())
    assert.equal(await page.locator('.problem-detail-main .judge-notice').count(), 0)
    const bounds = await trigger.boundingBox(), title = await page.locator('.problem-title-text').boundingBox()
    assert(bounds.x + bounds.width <= title.x, 'info icon must precede the title')
    await trigger.hover()
    await page.locator('.judge-info-content').waitFor()
    assert.equal(await trigger.getAttribute('aria-expanded'), 'true')
    const description = await trigger.getAttribute('aria-describedby')
    assert(description && await page.locator(`[id="${description}"]`).isVisible())
    if (mode === 'communication') assert.equal(await page.locator('.judge-info-content p').count(), 2)
    await page.mouse.move(0, 0)
    await trigger.focus()
    await page.locator('.judge-info-content').waitFor()
    await page.keyboard.press('Escape')
    await page.locator('.judge-info-content').waitFor({ state: 'hidden' })
  }
  await page.getByRole('button', { name: '切换明暗主题', exact: true }).click()
  await page.setViewportSize({ width: 390, height: 844 })
  await page.locator('.judge-info-trigger').click()
  await page.locator('.judge-info-content').waitFor()
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  const popup = await page.locator('.judge-info-content').boundingBox()
  assert(popup.x >= 0 && popup.x + popup.width <= 390)
  await page.screenshot({ path: '/tmp/hsoj-problem-info-mobile.png', fullPage: true })
  type = 'traditional'
  config = { fileIO: { input: 'task.in', output: 'task.out' } }
  for (const theme of ['light', 'dark']) {
    await page.evaluate(theme => localStorage.setItem('oj.theme', theme), theme)
    await page.setViewportSize({ width: 1440, height: 1000 })
    await openPage()
    const trigger = page.getByRole('button', { name: '本题使用文件 IO', exact: true })
    assert(await trigger.isVisible())
    assert.equal(await page.locator('.judge-info-trigger:not(.fileio-info-trigger)').count(), 0)
    const icon = await trigger.boundingBox(), title = await page.locator('.problem-title-text').boundingBox()
    assert(icon.x + icon.width <= title.x, 'file IO badge must precede the title')
    await trigger.hover()
    const tooltip = page.locator('.fileio-info-content')
    await tooltip.waitFor()
    assert.deepEqual(await tooltip.locator('code').allTextContents(), ['task.in', 'task.out'])
    assert.match(await tooltip.innerText(), /程序必须从指定文件读取输入/)
    await page.mouse.move(0, 0)
    await trigger.focus()
    await tooltip.waitFor()
    await page.keyboard.press('Escape')
    await tooltip.waitFor({ state: 'hidden' })
    await page.screenshot({ path: `/tmp/hsoj-fileio-${theme}.png`, fullPage: true })
  }
  config = { ...config, wrap: { prepend: true } }
  await page.setViewportSize({ width: 390, height: 844 })
  await openPage()
  assert.equal(await page.locator('.problem-title .judge-info-trigger').count(), 2, 'file IO and compile hints coexist')
  await page.locator('.fileio-info-trigger').click()
  await page.locator('.fileio-info-content').waitFor()
  assert.deepEqual(await page.locator('.fileio-info-content code').allTextContents(), ['task.in', 'task.out'])
  const fileIOPopup = await page.locator('.fileio-info-content').boundingBox()
  assert(fileIOPopup.x >= 0 && fileIOPopup.x + fileIOPopup.width <= 390)
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await page.locator('.problem-title-text').click()
  await page.locator('.fileio-info-content').waitFor({ state: 'hidden' })
  await page.screenshot({ path: '/tmp/hsoj-fileio-mobile.png', fullPage: true })
  config = {}
  await openPage()
  assert.equal(await page.locator('.fileio-info-trigger').count(), 0, 'ordinary stdin/stdout problems have no file IO badge')
  assert.deepEqual(errors, [])
  console.log('Judge info: title-leading icon for interactive/communication guidance; file IO filenames and independent amber badge; no plain traditional icon; hover, keyboard, Escape, touch, themes and narrow screens')
} finally { await browser.close() }
