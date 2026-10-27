// Batch deletion regression: local browser and fixture responses only.
import { chromium } from 'playwright'
import assert from 'node:assert/strict'

const base = process.env.SMOKE_URL
assert(base)
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const user = { id: id(1), email: 'delete@example.com', displayName: 'Author', role: 'admin', isActive: true, preferredLocale: 'zh-CN' }
const token = `header.${Buffer.from(JSON.stringify({ sub: user.id, exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64url')}.signature`
const bank = { id: id(2), name: 'Main', isEnabled: true, isPrimary: true }
const revision = { id: id(3), revisionNo: 1, typeCode: 'traditional', typeConfig: {}, timeLimitMs: 1000, memoryLimitKb: 262144, visibility: 'private', state: 'draft', branches: [{ branch: 'Default', language: 'zh-CN', title: 'Delete fixture', statementMode: 'markdown', statement: 'Fixture' }] }
let files = ['1.in', '2.in', '3.in', '4.in', ...Array.from({ length: 78 }, (_, n) => `目录/${n}.in`), '目录/nested/.keep', '目录/nested/data.out'].map((path, n) => ({ id: id(n + 20), path, size: 1, createdAt: new Date().toISOString() }))
let nodes = Array.from({ length: 20 }, (_, n) => ({ id: id(n + 200), fileId: id(n + 300), name: `${n + 1}.txt`, size: 1, version: 1, updatedAt: new Date().toISOString() }))
const batches = []
let fileLists = 0
let nodeLists = 0
let failNext = false
let holdNext = false
let release
const browser = await chromium.launch({ headless: true })
let activePage
try {
  const context = await browser.newContext({ viewport: { width: 1280, height: 1100 } })
  await context.addInitScript(token => { localStorage.setItem('oj.accessToken', token); localStorage.setItem('oj.locale', 'zh-CN') }, token)
  await context.route(/\/api\//, async route => {
    const request = route.request()
    const pathname = new URL(request.url()).pathname
    if (!pathname.startsWith('/api/')) return route.continue()
    const path = pathname.replace(/^\/api/, '').replace(/\/editor$/, '')
    const method = request.method()
    assert.notEqual(method, 'DELETE', 'the UI must never fall back to individual DELETE requests')
    let data = { items: [] }
    if (path === '/auth/me') data = user
    else if (path === '/auth/refresh') data = { user, accessToken: token }
    else if (path === '/problem-banks') data = { items: [bank] }
    else if (path === '/problem-types') data = { items: [{ code: 'traditional', displayName: 'Traditional', isEnabled: true }] }
    else if (path === '/problems/delete-fixture') data = { id: id(4), slug: 'delete-fixture', ownerId: user.id, bankId: bank.id, bank, currentRevisionId: revision.id, currentRevision: revision, revisions: [revision], permissions: { edit: true, assignPermissions: true }, tags: [], grants: [] }
    else if (path === '/problems/delete-fixture/editor/testdata') data = { version: 1, typeCode: 'traditional', groups: [], subtaskMode: false }
    else if (path === '/problems/delete-fixture/files' && method === 'GET') { fileLists++; data = { items: files } }
    else if (path === '/drives/me') data = { id: id(9), ownerId: user.id, name: 'Fixture drive' }
    else if (path === '/drives/me/nodes' && method === 'GET') { nodeLists++; const visible = new URL(request.url()).searchParams.get('showDeleted') === 'true' ? nodes : nodes.filter(node => !node.deletedAt); data = { items: visible, total: visible.length, page: 1, pageSize: 30 } }
    else if (path.endsWith('/delete-batch') && method === 'POST') {
      const payload = request.postDataJSON()
      const field = path.startsWith('/drives/') ? 'nodeIds' : 'fileIds'
      batches.push({ path, ids: payload[field] })
      if (holdNext) {
        holdNext = false
        await new Promise(resolve => { release = resolve })
      }
      if (failNext) {
        failNext = false
        return route.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ error: { code: 'file_in_use', details: { files: { [payload.fileIds[0]]: [{ source: 'draft', group: 'G', caseNo: 1, role: 'input' }] } } } }) })
      }
      const removed = new Set(payload[field])
      if (field === 'fileIds') files = files.filter(file => !removed.has(file.id))
      else nodes = nodes.map(node => removed.has(node.id) ? { ...node, deletedAt: new Date().toISOString() } : node)
      data = { deleted: true, [field]: payload[field], count: removed.size }
    }
    else if (path === '/domains/0') data = { id: '0', name: 'HsOJ', kind: 'root' }
    else if (path === '/domains/0/me') data = { domainId: '0', userId: user.id, isMember: true, role: 'owner', allowPermissions: [], denyPermissions: [], globalAllowPermissions: [], globalDenyPermissions: [] }
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data }) })
  })
  const page = await context.newPage()
  activePage = page
  page.setDefaultTimeout(12_000)
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.goto(`${base}/problems/delete-fixture/edit`)
  await page.locator('.editor-tabs [role=tab]').nth(2).click()
  const panel = page.locator('.problem-files-panel')
  const row = path => panel.locator(`[data-file-path="${path}"]`)
  const dialog = page.locator('dialog.confirm-dialog[open]')
  const confirm = () => dialog.getByRole('button', { name: '删除', exact: true }).click()
  const batchButton = panel.locator('.problem-files-delete')
  const directoryIDs = files.filter(file => file.path.startsWith('目录/')).map(file => file.id)
  await row('目录').click({ button: 'right' })
  await page.getByRole('menuitem', { name: '删除目录（含全部内容）' }).click()
  assert((await dialog.innerText()).includes('80'))
  await dialog.getByRole('button', { name: '取消', exact: true }).click()
  assert.equal(batches.length, 0, 'cancel must not execute any request')
  await row('目录').click({ button: 'right' })
  await page.getByRole('menuitem', { name: '删除目录（含全部内容）' }).click()
  holdNext = true
  await confirm()
  await page.waitForFunction(() => document.querySelector('.problem-files-delete')?.disabled)
  assert.equal(batches.length, 1)
  assert.deepEqual(new Set(batches[0].ids), new Set(directoryIDs), 'directory deletion includes nested and placeholder files')
  release()
  await row('目录').waitFor({ state: 'detached' })
  assert.equal(fileLists, 1, 'deletion updates the list without extra authenticated GETs')
  assert.equal(batches.length, 1, 'one folder requires one request')

  await row('1.in').click()
  await row('3.in').click({ modifiers: ['Shift'] })
  assert((await batchButton.innerText()).includes('3'))
  failNext = true
  await batchButton.click()
  await confirm()
  await page.getByText(/整批未删除/).waitFor()
  assert.equal(files.length, 4)
  assert.equal(await panel.locator('[data-file-kind=file][aria-pressed=true]').count(), 3, 'failure retains the entire selection')
  assert.equal(batches.length, 2)
  await batchButton.click()
  await confirm()
  await row('1.in').waitFor({ state: 'detached' })
  assert.equal(batches.length, 3, 'retry sends a single batch again')
  assert.equal(batches[2].ids.length, 3)
  await row('4.in').click({ button: 'right' })
  await page.getByRole('menuitem', { name: '删除', exact: true }).click()
  await confirm()
  await row('4.in').waitFor({ state: 'detached' })
  assert.equal(batches[3].ids.length, 1, 'single-file deletion shares the batch endpoint')
  assert.equal(fileLists, 1)

  await page.goto(`${base}/workspace`)
  const drive = page.locator('.drive-page')
  const check = name => drive.getByRole('checkbox', { name: `选择 ${name}`, exact: true })
  await check('1.txt').click()
  await check('3.txt').click({ modifiers: ['Shift'] })
  const driveBatch = drive.locator('.drive-batch-actions button')
  assert((await driveBatch.innerText()).includes('3'))
  await check('5.txt').click({ modifiers: ['Control'] })
  assert((await driveBatch.innerText()).includes('4'))
  await driveBatch.click()
  await dialog.getByRole('button', { name: '取消', exact: true }).click()
  assert.equal(batches.length, 4)
  await driveBatch.click()
  holdNext = true
  await confirm()
  await page.waitForFunction(() => document.querySelector('.drive-batch-actions button')?.disabled)
  assert.equal(batches.length, 5)
  assert.deepEqual(new Set(batches[4].ids), new Set([id(200), id(201), id(202), id(204)]))
  release()
  await check('1.txt').waitFor({ state: 'detached' })
  assert.equal(nodeLists, 2)
  await drive.getByRole('checkbox', { name: '选择本页', exact: true }).click()
  assert((await driveBatch.innerText()).includes('16'))
  await driveBatch.click()
  await confirm()
  await page.waitForFunction(() => document.querySelectorAll('.drive-page .data-row:not(.data-head)').length === 0)
  assert.equal(batches.length, 6)
  assert.equal(batches[5].ids.length, 16)
  await drive.locator('.drive-deleted-toggle input').check()
  await page.waitForFunction(() => document.querySelectorAll('.drive-name--deleted').length === 20)
  assert.equal(await drive.locator('.drive-name--deleted').count(), 20, 'all deleted entries remain available in history')
  assert.equal(nodeLists, 4)
  assert.deepEqual(errors, [])
  console.log('Batch file deletion passed: nested folders, selection, confirmation, retry, one request, retained history.')
} catch (error) {
  console.error('Fixture page:', activePage?.url(), (await activePage?.locator('body').innerText())?.slice(0, 2000))
  throw error
} finally {
  release?.()
  await browser.close()
}
