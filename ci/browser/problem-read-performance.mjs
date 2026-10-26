// Local fixtures: first page and statement editing must not wait for unrelated data.
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
const base = process.env.SMOKE_URL
assert(base)
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const user = { id: id(1), displayName: 'Author', role: 'admin', isActive: true }
const token = `header.${Buffer.from(JSON.stringify({ sub: user.id, exp: Math.floor(Date.now()/1000)+3600 })).toString('base64url')}.signature`
const bank = { id: id(2), slug: 'main', displayName: 'Main', isPrimary: true, isEnabled: true }
const revision = { id: id(3), revisionNo: 2, state: 'draft', publishedAt: null, typeCode: 'traditional', typeConfig: {}, timeLimitMs: 1000, memoryLimitKb: 262144, branches: [{ branch: 'Default', language: 'zh-CN', title: 'Current title', statementMode: 'markdown', statement: 'Editable content' }] }
const snapshot = { id: id(4), slug: 'read-fixture', ownerId: user.id, bankId: bank.id, bank, currentRevisionId: revision.id, currentRevision: revision, permissions: { edit: true, assignPermissions: true }, tags: [], languages: [{ language: 'cpp', version: '17' }] }
let phase = 'list', catalogDone = false, releaseCatalog, failTypes = true, failHistory = true, failSnapshot = false
let gate = new Promise(resolve => { releaseCatalog = resolve })
const reads = [], errors = []
const browser = await chromium.launch({ headless: true })
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
  await context.addInitScript(token => { localStorage.setItem('oj.accessToken', token); localStorage.setItem('oj.locale', 'zh-CN') }, token)
  await context.route(/\/api\//, async route => {
    const request = route.request(), pathname = new URL(request.url()).pathname
    if (!pathname.startsWith('/api/')) return route.continue()
    const path = pathname.slice(4)
    reads.push({ path, catalogDone })
    const fail = message => route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: { code: 'database_error', message } }) })
    let data = { items: [] }
    if (path === '/auth/me') data = user
    else if (path === '/domains/0') data = { id: '0', name: 'HsOJ', kind: 'root' }
    else if (path === '/problem-banks') { await gate; data = { items: [bank] } }
    else if (path === '/problem-types') {
      await gate
      if (phase === 'editor' && failTypes) return fail('Fixture types unavailable')
      data = { items: [{ code: 'traditional', displayName: 'Traditional', isEnabled: true }] }
    } else if (path === '/languages') { await gate; data = { items: [{ language: 'cpp', version: '17' }] } }
    else if (path === '/problems') data = { items: [{ ...snapshot, currentRevision: { ...revision, branches: [{ branch: 'Default', title: 'Directory title' }] } }], total: 1, page: 1, pageSize: 50 }
    else if (path === '/problems/read-fixture/editor') {
      if (failSnapshot) return fail('Fixture snapshot unavailable')
      data = snapshot
    } else if (path === '/problems/read-fixture/revisions') {
      if (failHistory) return fail('Fixture history unavailable')
      data = { items: [revision, { ...revision, id: id(8), revisionNo: 1, branches: [{ branch: 'Default', title: 'Earlier title', statementMode: 'markdown', statement: 'Earlier content' }] }] }
    }
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ data }) })
  })
  const page = await context.newPage()
  page.setDefaultTimeout(12000)
  page.on('pageerror', error => errors.push(error.message))
  await page.goto(`${base}/problems?banks=${bank.id}`)
  await page.getByText('Directory title', { exact: true }).waitFor()
  assert.equal(reads.find(item => item.path === '/problems').catalogDone, false)
  const catalogResponse = page.waitForResponse(response => new URL(response.url()).pathname === '/api/problem-banks')
  catalogDone = true; releaseCatalog()
  await (await catalogResponse).finished()
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  assert.equal(reads.filter(item => item.path === '/problems').length, 1)
  console.log('Explicit bank page loads before delayed catalog, without duplicate page reads')

  phase = 'editor'; catalogDone = false
  gate = new Promise(resolve => { releaseCatalog = resolve })
  await page.goto(`${base}/problems/read-fixture/edit`)
  const title = page.locator('.statement-title-input')
  await title.waitFor()
  assert.equal(catalogDone, false)
  assert.equal(reads.some(item => item.path === '/problems/read-fixture'), false, 'editor must use the bounded snapshot endpoint')
  assert.equal(reads.some(item => item.path.endsWith('/revisions') || item.path.endsWith('/testdata/draft') || item.path.endsWith('/grants')), false)
  await title.fill('Typed before catalogs finish')
  const tabs = page.locator('.editor-tabs [role=tab]')
  await tabs.nth(1).click()
  catalogDone = true; releaseCatalog()
  const retryCatalog = page.locator('.editor-panel [role=status] button')
  await retryCatalog.waitFor()
  failTypes = false
  await retryCatalog.click()
  await retryCatalog.waitFor({ state: 'hidden' })
  await tabs.nth(0).click()
  assert.equal(await title.inputValue(), 'Typed before catalogs finish')
  assert.equal(reads.filter(item => item.path.endsWith('/editor')).length, 1, 'catalog retry must not reload the form')
  console.log('Statement is editable before catalogs; failed catalog retries preserve typed content')

  await page.getByRole('button', { name: '历史记录', exact: true }).click()
  await page.locator('.history-list').getByRole('button', { name: '重试', exact: true }).waitFor()
  failHistory = false
  await page.locator('.history-list').getByRole('button', { name: '重试', exact: true }).click()
  await page.locator('.history-item').nth(1).click()
  await page.locator('.history-preview').getByText('Earlier title', { exact: true }).waitFor()
  await page.locator('.history-drawer-head button').click()
  assert.equal(await title.inputValue(), 'Typed before catalogs finish')
  console.log('History loads only when opened, retries independently and preserves the editing form')

  failSnapshot = true
  await page.reload()
  await page.locator('.editor-load-error button').waitFor()
  assert.equal(await title.count(), 0)
  failSnapshot = false
  await page.locator('.editor-load-error button').click()
  await title.waitFor()
  assert.deepEqual(errors, [])
  console.log('Snapshot failure shows a retry action and never exposes an uninitialized editor')
} finally { await browser.close() }
