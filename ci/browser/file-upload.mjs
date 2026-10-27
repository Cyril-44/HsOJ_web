// Local browser regressions; all API responses and file contents are fixtures.
import { chromium } from 'playwright'
import assert from 'node:assert/strict'

const base = process.env.SMOKE_URL
assert(base)
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const user = { id: id(1), email: 'upload@example.com', displayName: 'Author', role: 'admin', isActive: true, preferredLocale: 'zh-CN' }
const token = `header.${Buffer.from(JSON.stringify({ sub: user.id, exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64url')}.signature`
const bank = { id: id(2), name: 'Main', isEnabled: true, isPrimary: true }
const revision = { id: id(3), revisionNo: 1, typeCode: 'traditional', typeConfig: {}, timeLimitMs: 1000, memoryLimitKb: 262144, visibility: 'private', state: 'draft', branches: [{ branch: 'Default', language: 'zh-CN', title: 'Upload fixture', statementMode: 'markdown', statement: 'Fixture' }] }
const files = []
const uploads = []
const operationIds = []
const driveWrites = []
const driveNodes = []
let fileLists = 0
let nextFailure = 'storage'
const requests = []
let activePage
const browser = await chromium.launch({ headless: true })
try {
  const context = await browser.newContext({ viewport: { width: 1280, height: 1000 } })
  await context.addInitScript(token => { Object.defineProperty(crypto, 'randomUUID', { value: undefined, configurable: true }); localStorage.setItem('oj.accessToken', token); localStorage.setItem('oj.locale', 'zh-CN') }, token)
  await context.route(/\/api\//, async route => {
    const request = route.request()
    const pathname = new URL(request.url()).pathname
    if (!pathname.startsWith('/api/')) return route.continue()
    const path = pathname.replace(/^\/api/, '').replace(/\/editor$/, '')
    const method = request.method()
    requests.push({ path, method })
    let data = { items: [] }
    if (path === '/auth/me') data = user
    else if (path === '/auth/refresh') data = { user, accessToken: token }
    else if (path === '/problem-banks') data = { items: [bank] }
    else if (path === '/problem-types') data = { items: [{ code: 'traditional', displayName: 'Traditional', isEnabled: true }] }
    else if (path === '/problems/upload-fixture') data = { id: id(4), slug: 'upload-fixture', ownerId: user.id, bankId: bank.id, bank, currentRevisionId: revision.id, currentRevision: revision, revisions: [revision], permissions: { edit: true, assignPermissions: true }, tags: [], grants: [] }
    else if (path === '/problems/upload-fixture/editor/testdata') data = { version: 1, typeCode: 'traditional', groups: [], subtaskMode: false }
    else if (path === '/problems/upload-fixture/files' && method === 'GET') { fileLists++; data = { items: files } }
    else if (path === '/problems/upload-fixture/files' && method === 'POST') {
      const names = [...request.postDataBuffer().toString().matchAll(/name="file"; filename="([^"]+)"/g)].map(match => match[1])
      uploads.push(names)
      const operationId = request.postDataBuffer().toString().match(/name="operationId"\r\n\r\n([^\r\n]+)/)?.[1]
      assert.match(operationId, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
      operationIds.push(operationId)
      if (nextFailure === 'html') {
        nextFailure = ''
        return route.fulfill({ status: 413, contentType: 'text/html', body: '<html><h1>Request too large</h1></html>' })
      }
      const stored = names.map((name, index) => ({ id: id(files.length + index + 20), path: name, name, size: 1, contentType: 'text/plain', createdAt: new Date().toISOString() }))
      if (nextFailure === 'storage') {
        nextFailure = ''
        return route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: { code: 'storage_error', message: 'upload failed; no files were published' } }) })
      }
      files.push(...stored)
      data = { items: stored }
    }
    else if (path === '/drives/me') data = { id: id(9), ownerId: user.id, name: 'Fixture drive' }
    else if (path === '/drives/me/nodes' && method === 'GET') data = { items: driveNodes }
    else if (path === '/drives/me/nodes' && method === 'POST') {
      let payload
      if (request.headers()['content-type'].startsWith('multipart/form-data')) {
        const body = request.postDataBuffer()
        const raw = body.toString()
        payload = {
          name: raw.match(/name="name"\r\n\r\n([^\r\n]*)/)?.[1],
          nodeId: raw.match(/name="nodeId"\r\n\r\n([^\r\n]*)/)?.[1],
          filename: raw.match(/name="file"; filename="([^"]+)"/)?.[1],
          body,
        }
      } else payload = request.postDataJSON()
      driveWrites.push(payload)
      const existing = driveNodes.find(node => node.id === payload.nodeId)
      data = {
        id: existing?.id ?? id(200 + driveWrites.length),
        name: existing?.name ?? (payload.name || 'imported.zip'),
        fileId: id(300 + driveWrites.length),
        version: (existing?.version ?? 0) + 1,
        size: payload.body?.length ?? payload.content?.length ?? 12,
        updatedAt: new Date().toISOString(),
      }
      if (existing) Object.assign(existing, data)
      else driveNodes.push(data)
    }
    else if (path === '/domains/0') data = { id: '0', name: 'HsOJ', kind: 'root' }
    else if (path === '/domains/0/me') data = { domainId: '0', userId: user.id, isMember: true, role: 'owner', allowPermissions: [], denyPermissions: [], globalAllowPermissions: [], globalDenyPermissions: [] }
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data }) })
  })
  const page = await context.newPage()
  activePage = page
  page.setDefaultTimeout(10_000)
  const errors = []
  page.on('pageerror', error => { errors.push(error.message); console.error('Browser error:', error.message) })
  await page.goto(`${base}/problems/upload-fixture/edit`)
  await page.locator('.editor-tabs [role=tab]').nth(2).click()
  const panel = page.locator('.problem-files-panel')
  const control = panel.locator('.upload-field')
  const input = control.locator('input[type=file]')
  await input.setInputFiles(['one.in', 'two.in', 'three.in'].map(name => ({ name, mimeType: 'text/plain', buffer: Buffer.from('x') })))
  assert.equal(await control.locator('.upload-queue li').count(), 3)
  assert.equal(uploads.length, 0, 'selection must wait for submit')
  const initialLists = fileLists
  await control.locator('.upload-submit').click()
  await page.waitForFunction(() => document.querySelectorAll('.upload-queue [data-state=failed]').length === 3)
  assert.equal(await control.locator('[data-state=uploaded]').count(), 0)
  assert.deepEqual(uploads, [['one.in', 'two.in', 'three.in']])
  assert.equal(fileLists, initialLists, 'an atomic failure publishes nothing and needs no refresh')
  await control.locator('.upload-submit').click()
  await page.waitForFunction(() => document.querySelectorAll('.upload-queue [data-state=uploaded]').length === 3)
  assert.deepEqual(uploads[1], ['one.in', 'two.in', 'three.in'], 'retry repeats the whole failed batch')
  assert.equal(fileLists, initialLists + 1, 'one refresh after the complete batch')
  assert.equal(operationIds[0], operationIds[1], 'retries keep the logical upload operation')
  assert(await control.locator('.upload-submit').isDisabled())

  nextFailure = 'html'
  await input.setInputFiles({ name: 'retry.in', mimeType: 'text/plain', buffer: Buffer.from('x') })
  await control.locator('.upload-submit').click()
  await control.locator('[data-state=failed]').waitFor()
  assert(!(await control.innerText()).includes('Unexpected token'))
  await control.locator('.upload-submit').click()
  await control.locator('[data-state=uploaded]').waitFor()
  assert.equal(files.filter(file => file.path === 'retry.in').length, 1)

  // Selection follows rendered natural order in both views, including nested folders.
  const selectionPaths = ['1.in', '2.in', '3.in', '10.in', 'cases/1.in', 'cases/sub/2.in', 'cases/.keep']
  files.push(...selectionPaths.map((path, index) => ({ id: id(100 + index), path, size: 1, createdAt: new Date().toISOString() })))
  await page.reload()
  await page.locator('.editor-tabs [role=tab]').nth(2).click()
  const row = path => panel.locator(`[data-file-path="${path}"]`)
  const selectedPaths = () => panel.locator('[data-file-kind=file][aria-pressed=true]').evaluateAll(rows => rows.map(row => row.dataset.filePath))
  await row('1.in').click()
  await row('2.in').click()
  assert.deepEqual(await selectedPaths(), ['2.in'], 'ordinary click selects only one')
  await row('1.in').click({ modifiers: ['Control'] })
  assert.deepEqual(await selectedPaths(), ['1.in', '2.in'])
  await row('2.in').click({ modifiers: ['Control'] })
  assert.deepEqual(await selectedPaths(), ['1.in'])
  await row('3.in').click({ modifiers: ['Meta'] })
  assert.deepEqual(await selectedPaths(), ['1.in', '3.in'])
  await row('1.in').click()
  await row('10.in').click({ modifiers: ['Shift'] })
  assert.deepEqual(await selectedPaths(), ['1.in', '2.in', '3.in', '10.in'])
  await row('3.in').click({ modifiers: ['Shift'] })
  assert.deepEqual(await selectedPaths(), ['1.in', '2.in', '3.in'], 'repeated Shift keeps its anchor and shrinks the range')
  await row('10.in').click()
  await row('2.in').click({ modifiers: ['Shift'] })
  assert.deepEqual(await selectedPaths(), ['2.in', '3.in', '10.in'])
  await row('1.in').getByRole('checkbox').click()
  await row('1.in').getByRole('checkbox').click()
  assert(await row('1.in').getByRole('checkbox').isChecked(), 'plain checkbox click retains single selection')
  await row('3.in').getByRole('checkbox').click({ modifiers: ['Shift'] })
  assert.deepEqual(await selectedPaths(), ['1.in', '2.in', '3.in'])
  await row('2.in').focus()
  await page.keyboard.press('Space')
  assert.deepEqual(await selectedPaths(), ['2.in'])
  await row('3.in').focus()
  await page.keyboard.press('Control+Space')
  assert.deepEqual(await selectedPaths(), ['2.in', '3.in'])
  assert.equal(await page.locator('.problem-files-ghost').count(), 0, 'modified clicks must not start dragging')
  await row('cases').locator('.tree-toggle').click()
  await row('cases/1.in').click()
  await row('cases').locator('.tree-toggle').click()
  await row('3.in').click({ modifiers: ['Shift'] })
  assert.deepEqual(await selectedPaths(), ['3.in'], 'a hidden anchor starts a new selection')

  await row('1.in').click()
  await row('3.in').click({ modifiers: ['Control'] })
  const dragSource = await row('1.in').locator('.tree-file-name').boundingBox()
  const dragX = dragSource.x + 8
  const dragY = dragSource.y + dragSource.height / 2
  await page.mouse.move(dragX, dragY)
  await page.mouse.down()
  assert.equal(await page.locator('.problem-files-ghost').count(), 0, 'a press alone must not start dragging')
  await page.mouse.move(dragX + 20, dragY + 5, { steps: 3 })
  await page.locator('.problem-files-ghost').waitFor()
  assert.deepEqual(await selectedPaths(), ['1.in', '3.in'], 'dragging preserves the selected group')
  await page.mouse.up()
  assert.equal(await page.locator('.problem-files-ghost').count(), 0)
  assert.deepEqual(await selectedPaths(), ['1.in', '3.in'])

  await panel.locator('.problem-files-views button').nth(1).click()
  await row('1.in').click()
  await row('3.in').click({ modifiers: ['Control'] })
  assert.deepEqual(await selectedPaths(), ['1.in', '3.in'])
  await row('10.in').click({ modifiers: ['Shift'] })
  assert.deepEqual(await selectedPaths(), ['3.in', '10.in'])
  await row('2.in').click({ modifiers: ['Shift'] })
  assert.deepEqual(await selectedPaths(), ['2.in', '3.in'])
  await row('1.in').click({ modifiers: ['Control', 'Shift'] })
  assert.deepEqual(await selectedPaths(), ['1.in', '2.in', '3.in'])
  await row('cases').dblclick()
  await row('cases/1.in').waitFor()
  await row('cases/1.in').click()
  await panel.locator('.files-breadcrumb button').first().click()
  await row('2.in').click({ modifiers: ['Shift'] })
  assert.deepEqual(await selectedPaths(), ['2.in'], 'directory navigation resets the range anchor')

  await page.goto(`${base}/workspace`)
  await page.locator('.drive-page .page-heading button').click()
  const form = page.locator('.drive-upload-form')
  assert.equal(await form.getByRole('tab').count(), 3)
  assert.equal(await form.getByRole('tab', { selected: true }).textContent(), '上传文件')
  assert.equal(await form.locator('button[type=submit]').count(), 1)
  assert(await form.locator('button[type=submit]').isDisabled())
  const binary = Buffer.alloc(2 * 1024 * 1024 + 123, 0xff)
  binary[0] = 0
  await form.locator('input[type=file]').setInputFiles({ name: 'binary.bin', mimeType: 'application/octet-stream', buffer: binary })
  assert((await form.locator('.drive-pending-files').innerText()).includes('binary.bin'))
  assert.equal(driveWrites.length, 0, 'choosing a file must wait for submit')
  await form.locator('button[type=submit]').click()
  await page.waitForFunction(() => !document.querySelector('.drive-upload-form'))
  assert.equal(driveWrites.length, 1)
  assert.equal(driveWrites[0].filename, 'binary.bin')
  assert(driveWrites[0].body.includes(binary), 'binary data is sent without base64 encoding')

  await page.locator('.drive-page .page-heading button').click()
  await form.getByRole('tab', { name: '从链接上传', exact: true }).click()
  await form.locator('input[type=url]').fill('https://invalid.example/file.zip')
  await form.locator('button[type=submit]').click()
  assert.equal(driveWrites.length, 1, 'invalid providers fail before upload')
  const link = 'https://zip4.tempfilestorage.link/public/2026-10-20/fixture/archive.zip'
  await form.locator('input[type=url]').fill(link)
  await form.locator('button[type=submit]').click()
  await page.waitForFunction(() => !document.querySelector('.drive-upload-form'))
  assert.equal(driveWrites.length, 2)
  assert.equal(driveWrites[1].url, link)
  assert.equal(driveWrites[1].name, '')

  await page.locator('.drive-page .page-heading button').click()
  await form.getByRole('tab', { name: '输入纯文本', exact: true }).click()
  await form.locator('input[maxlength="255"]').fill('notes.txt')
  await form.locator('textarea').fill('Fixture cloud text')
  await form.locator('button[type=submit]').click()
  await page.waitForFunction(() => !document.querySelector('.drive-upload-form'))
  assert.equal(driveWrites.length, 3)
  assert.equal(driveWrites[2].content, 'Fixture cloud text')

  const binaryRow = page.locator('.data-row.drive-grid').filter({ hasText: 'binary.bin' })
  await binaryRow.getByRole('button', { name: '新版本', exact: true }).click()
  await form.getByRole('tab', { name: '输入纯文本', exact: true }).click()
  await form.locator('textarea').fill('A new immutable version')
  await form.locator('button[type=submit]').click()
  await page.waitForFunction(() => !document.querySelector('.drive-upload-form'))
  assert.equal(driveWrites.length, 4)
  assert.equal(driveWrites[3].nodeId, driveNodes[0].id)
  assert.equal(driveNodes[0].version, 2)
  await page.locator('.drive-page .page-heading button').click()
  await form.locator('input[type=file]').setInputFiles({ name: 'remove.bin', mimeType: 'application/octet-stream', buffer: Buffer.from([0, 1, 255]) })
  await form.locator('.drive-pending-files button').click()
  assert.equal(await form.locator('.drive-pending-files').count(), 0)
  assert(await form.locator('button[type=submit]').isDisabled())
  assert.equal(driveWrites.length, 4, 'removing a queued file must not upload')
  console.log('Large selections use one logical operation across multipart chunks without crypto.randomUUID')
  await page.goto(`${base}/problems/upload-fixture/edit`)
  await page.locator('.editor-tabs [role=tab]').nth(2).click()
  const batchStart = uploads.length
  await input.setInputFiles(Array.from({ length: 501 }, (_, n) => ({ name: `bulk-${n}.in`, mimeType: 'text/plain', buffer: Buffer.alloc(0) })))
  await control.locator('.upload-submit').click()
  await page.waitForFunction(() => document.querySelectorAll('.upload-queue [data-state=uploaded]').length === 501)
  assert.equal(uploads.length, batchStart + 2)
  assert.deepEqual(uploads.slice(batchStart).map(batch => batch.length), [500, 1])
  assert.equal(operationIds[batchStart], operationIds[batchStart + 1], 'all multipart chunks must share one history operation')
  assert.deepEqual(errors, [])
  console.log('Upload queue, batch recovery, selection modifiers and all three drive upload modes passed')
} catch (error) {
  console.error({ requests, url: activePage?.url(), body: await activePage?.locator('body').innerText() })
  throw error
} finally {
  await browser.close()
}
