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
    if (path === '/auth/recaptcha-policy') data = { deploymentEnabled: false, revision: { revisionNo: 1, enabled: {} }, catalog: [] }
    else if (path === '/auth/me') data = user
    else if (path === '/domains/0') data = { id: '0', name: 'HsOJ', kind: 'root' }
    else if (path === '/problems/catalog/banks') { await gate; data = { items: [bank] } }
    else if (path === '/problems/catalog/types') {
      await gate
      if (phase === 'editor' && failTypes) return fail('Fixture types unavailable')
      data = { items: [{ code: 'traditional', displayName: 'Traditional', isEnabled: true }] }
    } else if (path === '/problems/catalog/languages') { await gate; data = { items: [{ language: 'cpp', version: '17' }] } }
    else if (path === '/problems') data = { items: [{ ...snapshot, currentRevision: { ...revision, branches: [{ branch: 'Default', title: 'Directory title' }] } }], total: 1, page: 1, pageSize: 50 }
    else if (path === '/problems/read-fixture/editor' && request.method() === 'GET') {
      if (failSnapshot) return fail('Fixture snapshot unavailable')
      data = snapshot
    } else if (path === '/problems/read-fixture') data = { ...snapshot, revisions: [], grants: [] }
    else if (path === '/problems/read-fixture/history/statement') {
      if (failHistory) return fail('Fixture history unavailable')
      data = { items: [{ id: revision.id, section: 'statement', version: revision.revisionNo, sourceRevisionId: revision.id, createdBy: user.id, reason: 'Current statement', createdAt: new Date().toISOString(), data: {} }, { id: id(8), section: 'statement', version: 1, sourceRevisionId: id(8), createdBy: user.id, reason: 'Earlier statement', createdAt: new Date().toISOString(), data: {} }], total: 2, page: 1, pageSize: 20 }
    } else if (path === `/problems/read-fixture/history/statement/${id(8)}`) data = { id: id(8), section: 'statement', version: 1, sourceRevisionId: id(8), createdBy: user.id, reason: 'Earlier statement', createdAt: new Date().toISOString(), data: { branches: [{ branch: 'Default', title: 'Earlier title', statementMode: 'markdown', statement: 'Earlier content' }] } }
    else if (path === `/problems/read-fixture/history/statement/${revision.id}`) data = { id: revision.id, section: 'statement', version: revision.revisionNo, sourceRevisionId: revision.id, createdBy: user.id, reason: 'Current statement', createdAt: new Date().toISOString(), data: { branches: revision.branches } }
    else if (path.endsWith('/editor') && request.method() === 'PATCH') data = { version: 3, revisionId: id(10), publishedRevisionId: id(3), updatedAt: new Date().toISOString() }
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ data }) })
  })
  const page = await context.newPage()
  page.setDefaultTimeout(12000)
  page.on('pageerror', error => errors.push(error.message))
  await page.goto(`${base}/problems?banks=${bank.id}`)
  await page.getByText('Directory title', { exact: true }).waitFor()
  assert.equal(reads.find(item => item.path === '/problems').catalogDone, false)
  const catalogResponse = page.waitForResponse(response => new URL(response.url()).pathname === '/api/problems/catalog/banks')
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
  assert.equal(reads.some(item => item.path.includes('/history') || item.path.endsWith('/editor/testdata') || item.path.endsWith('/acl')), false)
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
  await page.locator('.revision-drawer').getByRole('button', { name: '重试', exact: true }).waitFor()
  failHistory = false
  await page.locator('.revision-drawer').getByRole('button', { name: '重试', exact: true }).click()
  await page.locator('.history-list > button').nth(1).click()
  await page.locator('.history-preview').getByText('Earlier content', { exact: true }).waitFor()
  const drawer = page.locator('.revision-drawer')
  const closeDrawer = drawer.locator('.history-header button[aria-label="关闭"]')
  assert.equal(await closeDrawer.count(), 1, 'history drawer close control is unique')
  await closeDrawer.click()
  await drawer.waitFor({ state: 'hidden' })
  assert.equal(await drawer.isVisible(), false, 'history drawer should close')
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
  const measurements = []
  for (let i = 0; i < 32; i++) {
    await page.locator('.back-link').click()
    const openEditor = page.locator('.side-action--edit')
    await openEditor.waitFor()
    const start = performance.now()
    await openEditor.click()
    await title.waitFor()
    assert(await title.isEditable())
    if (i >= 2) measurements.push(performance.now() - start)
  }
  measurements.sort((a,b) => a-b)
  console.log(`Warm SPA editor usable time, 30 navigations: P95=${measurements[28].toFixed(1)} ms`)
  assert(measurements[28] <= 300, 'warm editor usability P95 exceeds the 300 ms target')

} finally { await browser.close() }
