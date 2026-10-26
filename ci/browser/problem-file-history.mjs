// Whole-problem file history; local API fixtures only.
import { chromium } from 'playwright'
import assert from 'node:assert/strict'

const base = process.env.SMOKE_URL
assert(base)
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const user = { id: id(1), email: 'history@example.com', displayName: 'Author', role: 'admin', isActive: true, preferredLocale: 'zh-CN' }
const token = `header.${Buffer.from(JSON.stringify({ sub: user.id, exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64url')}.signature`
const bank = { id: id(2), name: 'Main', isEnabled: true, isPrimary: true }
const revision = { id: id(3), revisionNo: 1, typeCode: 'traditional', typeConfig: {}, timeLimitMs: 1000, memoryLimitKb: 262144, visibility: 'private', state: 'draft', branches: [{ branch: 'Default', language: 'zh-CN', title: 'History fixture', statementMode: 'markdown', statement: 'Fixture' }] }
const allFiles = Array.from({ length: 80 }, (_, n) => ({ id: id(n + 100), path: `cases/${n + 1}.in`, size: 10, checksum: '', contentType: 'text/plain', createdAt: new Date().toISOString() }))
let files = []
let head = 4
let conflict = true
const entries = ['delete', 'extract', 'upload'].map((action, n) => ({ id: id(n + 20), revision: 4 - n, firstRevision: action === 'upload' ? 1 : 4 - n, action, actorId: user.id, actorName: user.displayName, reason: `Grouped ${action}`, createdAt: new Date().toISOString(), fileCount: action === 'delete' ? 0 : 80, changeCount: 80 }))
const writes = []
const reads = []
const browser = await chromium.launch({ headless: true })
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
  await context.addInitScript(token => { localStorage.setItem('oj.accessToken', token); localStorage.setItem('oj.locale', 'zh-CN'); localStorage.setItem('oj.theme', 'dark') }, token)
  await context.route(/\/api\//, async route => {
    const request = route.request()
    const url = new URL(request.url())
    if (!url.pathname.startsWith('/api/')) return route.continue()
    const path = url.pathname.replace(/^\/api/, '').replace(/\/editor$/, '')
    let data = { items: [] }
    if (request.method() === 'GET') reads.push(path)
    if (path === '/auth/me') data = user
    else if (path === '/auth/refresh') data = { user, accessToken: token }
    else if (path === '/problem-banks') data = { items: [bank] }
    else if (path === '/problem-types') data = { items: [{ code: 'traditional', displayName: 'Traditional', isEnabled: true }] }
    else if (path === '/problems/history-fixture') data = { id: id(4), slug: 'history-fixture', ownerId: user.id, bankId: bank.id, bank, currentRevisionId: revision.id, currentRevision: revision, revisions: [revision], permissions: { edit: true, assignPermissions: true }, tags: [], grants: [] }
    else if (path.endsWith('/testdata/draft')) data = { version: 1, typeCode: 'traditional', groups: [], subtaskMode: false }
    else if (path === '/problems/history-fixture/files') data = { items: files }
    else if (path === '/problems/history-fixture/files/history') data = { items: url.searchParams.has('before') ? entries.slice(2) : entries.slice(0, 2), currentRevision: head, ...(!url.searchParams.has('before') ? { nextCursor: entries[1].revision } : {}) }
    else if (path.includes('/files/history/') && request.method() === 'GET') {
      const entry = entries.find(entry => path.endsWith('/' + entry.id))
      assert(entry)
      data = { entry, files: entry.action === 'delete' ? [] : allFiles, changes: allFiles.map(file => ({ kind: entry.action === 'delete' ? 'delete' : 'add', [entry.action === 'delete' ? 'before' : 'after']: { fileId: file.id, path: file.path, size: file.size } })) }
    }
    else if (path.endsWith('/restore')) {
      const body = request.postDataJSON()
      writes.push({ path, body })
      if (conflict) {
        conflict = false
        head++
        return route.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ error: { code: 'file_history_conflict', message: '文件列表已变化，请刷新文件历史后重试' } }) })
      }
      assert.equal(body.expectedRevision, head)
      files = allFiles
      head++
      entries.unshift({ ...entries[1], id: id(30), revision: head, firstRevision: head, action: 'restore', reason: body.reason, restoredFrom: id(21) })
      data = { restored: true }
    }
    else if (path === '/domains/0') data = { id: '0', name: 'HsOJ', kind: 'root' }
    else if (path === '/domains/0/me') data = { domainId: '0', userId: user.id, isMember: true, role: 'owner', allowPermissions: [], denyPermissions: [], globalAllowPermissions: [], globalDenyPermissions: [] }
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data }) })
  })
  const page = await context.newPage()
  page.setDefaultTimeout(12000)
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.goto(`${base}/problems/history-fixture/edit?tab=testdata`)
  try { await page.locator('.editor-tabs [role=tab]').nth(2).click() }
  catch (error) { console.error({ errors, reads, url: page.url(), body: (await page.locator('body').innerText()).slice(0, 3000) }); throw error }
  const panel = page.locator('.problem-files-panel')
  try { await panel.getByRole('button', { name: '文件历史', exact: true }).click() }
  catch (error) { console.error({ errors, reads, url: page.url(), body: (await page.locator('body').innerText()).slice(0, 3000) }); throw error }
  const history = page.getByRole('dialog', { name: '文件历史', exact: true })
  await history.locator('.file-operation').first().waitFor()
  assert(await history.evaluate(node => node.matches(':modal')))
  assert(await history.evaluate(node => getComputedStyle(node, '::backdrop').backgroundColor.includes('0.6')))
  assert.equal(await history.locator('.file-operation').count(), 2, '80-file operations must each occupy one row')
  assert.match(await history.innerText(), /80 项文件变更/)
  await history.getByRole('button', { name: '加载更早记录', exact: true }).click()
  await page.waitForFunction(() => document.querySelectorAll('.file-operation').length === 3)
  assert.equal(await history.locator('.file-operation').count(), 3)
  await history.locator('.operation-summary').nth(1).click()
  await history.locator('.file-changes li').first().waitFor()
  assert.equal(await history.locator('.file-changes li').count(), 80)
  await history.locator('.file-snapshot summary').click()
  assert.equal(await history.locator('.file-snapshot li').count(), 80)
  const restore = history.getByRole('button', { name: '恢复整题文件', exact: true })
  const confirm = page.locator('dialog.confirm-dialog[open]')
  await restore.click()
  assert.match(await confirm.innerText(), /80 个文件/)
  await confirm.getByRole('button', { name: '取消', exact: true }).click()
  assert.equal(writes.length, 0)
  await restore.click()
  await confirm.getByRole('button', { name: '确定', exact: true }).click()
  await history.getByRole('alert').waitFor()
  assert.match(await history.getByRole('alert').innerText(), /刷新文件历史/)
  assert.equal(writes[0].body.expectedRevision, 4)
  assert.equal(files.length, 0)
  await history.getByRole('button', { name: '刷新记录', exact: true }).click()
  await page.waitForFunction(() => document.querySelector('.history-controls')?.textContent.includes('#5'))
  await history.locator('.operation-summary').nth(1).click()
  await history.locator('.restore-file-space').waitFor()
  await history.locator('.restore-controls input').fill('恢复解压完成后的整题文件')
  await page.screenshot({ path: '/tmp/hsoj-problem-file-history-dark.png' })
  await page.setViewportSize({ width: 375, height: 844 })
  const bounds = await history.boundingBox()
  assert(bounds.x >= 0 && bounds.x + bounds.width <= 375)
  assert(await history.evaluate(node => node.scrollWidth <= node.clientWidth + 1), 'history dialog must not overflow on small screens')
  await page.screenshot({ path: '/tmp/hsoj-problem-file-history-mobile.png' })
  await restore.click()
  await confirm.getByRole('button', { name: '确定', exact: true }).click()
  await page.waitForFunction(() => document.querySelector('.history-controls')?.textContent.includes('#6'))
  assert.equal(writes.length, 2)
  assert.equal(writes[1].body.expectedRevision, 5)
  assert.equal(writes[1].body.reason, '恢复解压完成后的整题文件')
  await page.keyboard.press('Escape')
  await history.waitFor({ state: 'hidden' })
  await panel.getByRole('button', { name: '文件历史', exact: true }).click()
  await history.locator('.file-operation').first().waitFor()
  assert.match(await history.locator('.operation-summary').first().innerText(), /恢复文件列表/)
  await history.getByRole('button', { name: '关闭', exact: true }).click()
  assert(!reads.some(path => /\/files\/[0-9a-f-]+\/history$/.test(path)), 'there must be no per-file history requests')
  assert.deepEqual(errors, [])
  console.log('Whole-problem operation history, batch rows, pagination, modal, snapshot, restore confirmation and stale revision protection passed')
} finally { await browser.close() }
