// Whole-problem operation history with before/after snapshots and selected-file restore.
import { chromium } from 'playwright'
import assert from 'node:assert/strict'

const base = process.env.SMOKE_URL
assert(base)
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const user = {
  id: id(1),
  email: 'files@example.test',
  displayName: 'Owner',
  role: 'admin',
  isActive: true,
  preferredLocale: 'zh-CN',
}
const token = `header.${Buffer.from(JSON.stringify({ sub: user.id, exp: 1999999999 })).toString('base64url')}.signature`
const bank = {
  id: id(2),
  slug: 'main',
  displayName: 'Main',
  isPrimary: true,
  isEnabled: true,
}
const revision = {
  id: id(3),
  revisionNo: 4,
  typeCode: 'traditional',
  typeConfig: {},
  timeLimitMs: 1000,
  memoryLimitKb: 262144,
  state: 'draft',
  branches: [
    {
      branch: 'Default',
      title: 'Files',
      statementMode: 'markdown',
      statement: 'Fixture',
    },
  ],
}
const allFiles = Array.from({ length: 80 }, (_, n) => ({
  id: id(100 + n),
  path: `cases/${n + 1}.in`,
  size: 10,
  checksum: '',
  contentType: 'text/plain',
  createdAt: new Date().toISOString(),
}))
const deletedFile = {
  id: id(999),
  path: 'cases/deleted.in',
  size: 8,
  checksum: '',
  contentType: 'text/plain',
  createdAt: new Date().toISOString(),
}
const beforeFiles = [...allFiles, deletedFile]
const entries = Array.from({ length: 25 }, (_, n) => ({
  ...revision,
  id: id(20 + n),
  section: 'testdata',
  version: 30 - n,
  sourceRevisionId: id(20 + n),
  createdBy: user.id,
  revisionNo: 30 - n,
  firstRevision: 30 - n,
  operationId: id(300 + n),
  action: n === 0 ? 'files_delete' : 'files_upload',
  fileCount: 80,
  reason: `Batch ${n + 1}`,
  createdAt: new Date().toISOString(),
}))
let head = 4
let serial = 2000
let currentFiles = [...allFiles]
let historyItems = entries
let collideOnRestore = false
let holdUpload = false
let startUploadResolve
const uploadStarted = new Promise((resolve) => {
  startUploadResolve = resolve
})
let releaseUpload
const uploadGate = new Promise((resolve) => {
  releaseUpload = resolve
})
const writes = []
const reads = []
const errors = []
const apiTrace = []
const browser = await chromium.launch({ headless: true })
try {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
  })
  await context.addInitScript((token) => {
    localStorage.setItem('oj.accessToken', token)
    localStorage.setItem('oj.locale', 'zh-CN')
    localStorage.setItem('oj.theme', 'dark')
  }, token)
  await context.route(/\/api\//, async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    if (!url.pathname.startsWith('/api/')) return route.continue()
    const path = url.pathname.slice(4)
    const method = request.method()
    apiTrace.push({ path, method, query: url.searchParams.toString() })
    if (path.startsWith('/uploads/') && path.endsWith('/events'))
      return route.fulfill({
        status: 200,
        contentType: 'text/event-stream',
        body: 'event: stream.open\ndata: {}\n\n',
      })
    if (method === 'GET')
      reads.push({ path, source: url.searchParams.get('source') })
    let data = { items: [] }
    if (path === '/auth/recaptcha-policy') data = { deploymentEnabled: false, revision: { revisionNo: 1, enabled: {} }, catalog: [] }
    else if (path === '/auth/me') data = user
    else if (path === '/auth/refresh') data = { user, accessToken: token }
    else if (path === '/problems/catalog/banks') data = { items: [bank] }
    else if (path === '/problems/catalog/types')
      data = {
        items: [
          { code: 'traditional', displayName: 'Traditional', isEnabled: true },
        ],
      }
    else if (path === '/domains/0')
      data = { id: '0', name: 'HsOJ', kind: 'global' }
    else if (path === '/domains/0/me')
      data = {
        domainId: '0',
        userId: user.id,
        role: 'owner',
        allowPermissions: [],
        denyPermissions: [],
      }
    else if (path === '/problems/history-fixture/editor')
      data = {
        id: id(4),
        slug: 'history-fixture',
        bankId: bank.id,
        bank,
        ownerId: user.id,
        version: head,
        currentRevisionId: id(3),
        currentRevision: { ...revision, revisionNo: head },
        sectionVersions: { statement: 1, config: 1, testdata: head, acl: 1 },
        permissions: { edit: true, assignPermissions: true },
        tags: [],
        languages: [],
      }
    else if (path.endsWith('/editor/testdata'))
      data = {
        version: head,
        typeCode: 'traditional',
        subtaskMode: false,
        groups: [],
      }
    else if (path === '/problems/history-fixture/files' && method === 'POST') {
      assert.equal(request.headers()['if-match'], `"${head}"`)
      const form = await new Response(request.postDataBuffer(), {
        headers: { 'Content-Type': request.headers()['content-type'] },
      }).formData()
      const operationId = String(form.get('operationId'))
      const uploaded = await Promise.all(
        form.getAll('file').map(async (file) => ({
          id: id(serial++),
          path: file.name,
          size: Buffer.byteLength(await file.text()),
          checksum: '',
          contentType: file.type || 'application/octet-stream',
          createdAt: new Date().toISOString(),
        })),
      )
      writes.push({ path, operationId, count: uploaded.length })
      if (holdUpload) {
        holdUpload = false
        startUploadResolve()
        await uploadGate
      }
      currentFiles.push(...uploaded)
      head++
      historyItems = [
        {
          ...entries[0],
          id: id(serial++),
          operationId,
          version: head,
          revisionNo: head,
          action: 'files_upload',
          fileCount: uploaded.length,
          reason: 'Queued testdata upload',
        },
        ...historyItems,
      ]
      return route.fulfill({
        status: 201,
        headers: { 'X-HsOJ-Revision': String(head) },
        contentType: 'application/json',
        body: JSON.stringify({ data: { items: uploaded } }),
      })
    } else if (
      path === '/problems/history-fixture/files/import' &&
      method === 'POST'
    ) {
      assert.equal(request.headers()['if-match'], `"${head}"`)
      const body = request.postDataJSON()
      const file = {
        id: id(serial++),
        path: `${body.dir ? `${body.dir}/` : ''}${body.name || 'linked.zip'}`,
        size: 12,
        checksum: '',
        contentType: 'application/zip',
        createdAt: new Date().toISOString(),
      }
      currentFiles.push(file)
      head++
      historyItems = [
        {
          ...entries[0],
          id: id(serial++),
          operationId: body.operationId,
          version: head,
          revisionNo: head,
          action: 'files_upload',
          fileCount: 1,
          reason: 'Queued testdata link import',
        },
        ...historyItems,
      ]
      return route.fulfill({
        status: 201,
        headers: { 'X-HsOJ-Revision': String(head) },
        contentType: 'application/json',
        body: JSON.stringify({ data: { items: [file] } }),
      })
    } else if (path === '/problems/history-fixture/files')
      data = { items: currentFiles }
    else if (/^\/problems\/history-fixture\/history\/(statement|config|testdata|acl)$/.test(path)) {
      const section = path.split('/').at(-1)
      const page = Number(url.searchParams.get('page') || 1)
      data =
        section === 'testdata'
          ? {
              items: historyItems.slice((page - 1) * 20, page * 20),
              total: historyItems.length,
              page,
              pageSize: 20,
              section,
            }
          : {
              items: [{ ...revision, id: id(19), section, version: 1, sourceRevisionId: id(19), reason: 'Initial' }],
              total: 1,
              page,
              pageSize: 20,
              section,
            }
    } else if (/^\/problems\/history-fixture\/history\/(statement|config|testdata|acl)\/[^/]+$/.test(path)) {
      const [, , , , section, revId] = path.split('/')
      const entry = historyItems.find((item) => item.id === revId) ?? historyItems[0]
      if (section === 'testdata') {
        data = {
          ...entry,
          data: {
            testdataRevisionId: id(3),
            fileManifestId: id(4),
            files: allFiles,
            beforeFiles,
            changes: [
              {
                kind: 'delete',
                before: {
                  fileId: deletedFile.id,
                  path: deletedFile.path,
                  size: deletedFile.size,
                },
              },
            ],
            draft: { version: entry.version, typeCode: 'traditional', subtaskMode: false, groups: [] },
          },
        }
      } else {
        data = { ...revision, id: revId, section, version: 1, sourceRevisionId: revId, data: { branches: revision.branches } }
      }
    } else if (
      method === 'POST' &&
      /^\/problems\/history-fixture\/history\/testdata\/[^/]+\/restore$/.test(path)
    ) {
      const body = request.postDataJSON()
      assert(Array.isArray(body.paths) && body.paths.length > 0)
      assert.equal(body.expectedRevision, head)
      assert.match(body.reason, /快照/)
      writes.push({ path, body })
      if (collideOnRestore && !body.replace) {
        return route.fulfill({
          status: 409,
          contentType: 'application/json',
          body: JSON.stringify({ error: { code: 'path_exists', message: 'Destination exists' } }),
        })
      }
      collideOnRestore = false
      if (body.paths.includes('cases/deleted.in') && !currentFiles.some((f) => f.path === 'cases/deleted.in')) {
        currentFiles.push(deletedFile)
      }
      head++
      historyItems = [
        {
          ...entries[0],
          id: id(serial++),
          version: head,
          revisionNo: head,
          reason: body.reason,
        },
        ...historyItems,
      ]
      data = {
        version: head,
        sectionVersions: { statement: 1, config: 1, testdata: head, acl: 1 },
        revisionId: id(3),
        updatedAt: new Date().toISOString(),
      }
    } else if (method !== 'GET' && path !== '/auth/refresh') {
      writes.push({ path, body: request.postDataJSON?.() })
      throw new Error(`Unexpected history write: ${method} ${path}`)
    }
    await route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({ data }),
    })
  })

  const page = await context.newPage()
  page.setDefaultTimeout(12000)
  page.on('pageerror', (error) => errors.push(error.message))

  await page.goto(`${base}/problems/history-fixture/edit`)
  await page.locator('.editor-tabs button').nth(2).click()
  const filesPanel = page.locator('.problem-files-panel')
  await filesPanel.waitFor()
  assert.equal(
    await filesPanel.getByRole('button', { name: '文件历史', exact: true }).count(),
    0,
    'redundant file history button removed from Test data panel',
  )
  assert(
    !reads.some(
      (item) =>
        item.path.includes('/files/history') ||
        item.path.includes('/history/testdata/') ||
        /\/files\/[0-9a-f-]+\/history$/.test(item.path),
    ),
  )

  const uploadControl = filesPanel.locator('.problem-upload-control')
  await uploadControl
    .getByRole('button', { name: '上传文件', exact: true })
    .click()
  await uploadControl.getByRole('button', { name: /直接上传文件/ }).click()
  await filesPanel
    .locator('input[type="file"]')
    .first()
    .setInputFiles({
      name: 'queued.in',
      mimeType: 'text/plain',
      buffer: Buffer.from('test input'),
    })
  holdUpload = true
  await uploadControl.locator('.problem-upload-submit .primary').click()
  await uploadStarted
  assert(await uploadControl.locator('.problem-upload-button').isEnabled())
  await page
    .locator('aside.upload-queue li')
    .filter({ hasText: 'queued.in' })
    .getByText('进度暂不可用，上传仍在继续', { exact: true })
    .waitFor()
  releaseUpload()
  await filesPanel
    .locator('.file-manager-row[data-entry-path="queued.in"]')
    .waitFor()
  await page
    .locator('aside.upload-queue')
    .getByText('已完成', { exact: true })
    .last()
    .waitFor()
  assert.equal(writes.at(-1).operationId.length, 36)

  await uploadControl
    .getByRole('button', { name: '上传文件', exact: true })
    .click()
  await uploadControl.getByRole('button', { name: /从链接上传/ }).click()
  await uploadControl.locator('textarea').fill('https://0x0.st/linked.zip')
  await uploadControl.locator('.problem-upload-submit .primary').click()
  await filesPanel
    .locator('.file-manager-row[data-entry-path="linked.zip"]')
    .waitFor()
  await page
    .locator('aside.upload-queue')
    .getByText('已完成', { exact: true })
    .last()
    .waitFor()
  const streamIndex = apiTrace.findIndex(
    (item) =>
      item.path.startsWith('/uploads/') && item.path.endsWith('/events'),
  )
  const importIndex = apiTrace.findIndex(
    (item) =>
      item.path === '/problems/history-fixture/files/import' &&
      item.method === 'POST' &&
      item.query.startsWith('uploadId='),
  )
  assert(streamIndex >= 0 && streamIndex < importIndex)

  // Verify unified History drawer selective file inspection, logs, and restoration (including deleted files + collision replace).
  await page.getByRole('button', { name: '历史记录', exact: true }).click()
  const drawer = page.getByRole('dialog', { name: '历史记录', exact: true })
  await drawer.waitFor()
  await drawer.locator('.history-tabs [role="tab"]').nth(2).click()
  await drawer.locator('.history-files-section').waitFor()
  await drawer.locator('.history-snapshot-switch').getByRole('button', { name: '操作日志', exact: true }).click()
  await drawer.locator('.history-file-changes').getByText('cases/deleted.in', { exact: false }).waitFor()

  await drawer.locator('.history-snapshot-switch').getByRole('button', { name: '操作前', exact: true }).click()
  await drawer.locator('.history-files-section .file-manager-row[data-entry-path="cases"]').dblclick()
  await drawer.locator('.file-manager-row[data-entry-path="cases/1.in"] .file-manager-checkbox').check()
  const tabs = drawer.locator('.history-snapshot-switch')
  for (const name of ['操作日志', '操作后']) {
    await tabs.getByRole('button', { name, exact: true }).click()
  }
  assert(await drawer.locator('.history-files-actions button.primary').isDisabled())
  await tabs.getByRole('button', { name: '操作前', exact: true }).click()
  await drawer.locator('.history-files-section .file-manager-row[data-entry-path="cases"]').dblclick()
  const deletedRow = drawer.locator('.history-files-section .file-manager-row[data-entry-path="cases/deleted.in"]')
  await deletedRow.waitFor()
  await deletedRow.locator('.file-manager-checkbox').check()
  const restoreSelectedBtn = drawer.locator('.history-files-actions button.primary')
  assert.match(await restoreSelectedBtn.innerText(), /恢复所选.*1/)
  await restoreSelectedBtn.click()
  await drawer.locator('.confirm-popover').getByRole('button', { name: /恢复所选/ }).click()
  await page.getByText('所选文件已恢复为新的历史操作。', { exact: true }).waitFor()
  assert.deepEqual(writes.at(-1).body.paths, ['cases/deleted.in'])
  assert.equal(writes.at(-1).body.source, 'before')
  assert.equal(writes.at(-1).body.replace, false)

  // Verify conflict (409 path_exists) prompts explicit replacement and retries with replace=true.
  collideOnRestore = true
  await drawer.locator('.history-snapshot-switch').getByRole('button', { name: '操作后', exact: true }).click()
  await drawer.locator('.history-files-section .file-manager-row[data-entry-path="cases"]').dblclick()
  const firstCaseRow = drawer.locator('.history-files-section .file-manager-row[data-entry-path="cases/1.in"]')
  await firstCaseRow.waitFor()
  await firstCaseRow.locator('.file-manager-checkbox').check()
  await restoreSelectedBtn.click()
  await drawer.locator('.confirm-popover').getByRole('button', { name: /恢复所选/ }).click()
  await drawer.locator('.confirm-popover').getByRole('button', { name: '确定', exact: true }).click()
  await page.getByText('所选文件已恢复为新的历史操作。', { exact: true }).waitFor()
  assert.deepEqual(writes.at(-1).body.paths, ['cases/1.in'])
  assert.equal(writes.at(-1).body.replace, true)

  await drawer.getByRole('button', { name: '关闭', exact: true }).click()
  await filesPanel.locator('.file-manager-row[data-entry-path="cases"]').dblclick()
  await filesPanel.locator('.file-manager-row[data-entry-path="cases/deleted.in"]').waitFor()

  assert.deepEqual(errors, [])
  console.log(
    'Unified history selective file restore, queued upload and SSE progress passed',
  )
} finally {
  await browser.close()
}
