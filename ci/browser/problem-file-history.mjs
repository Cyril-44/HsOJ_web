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
let currentFiles = []
let historyItems = entries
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
    else if (path === '/problems/history-fixture/history/testdata') {
      const page = Number(url.searchParams.get('page') || 1)
      data = {
        items: historyItems.slice((page - 1) * 20, page * 20),
        total: historyItems.length,
        page,
        pageSize: 20,
        section: 'testdata',
      }
    } else if (/\/history\/testdata\/[^/]+\/files$/.test(path)) {
      const snapshot =
        url.searchParams.get('source') === 'before' ? beforeFiles : allFiles
      data = {
        items: snapshot,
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
        revision: 30,
        source: url.searchParams.get('source') || 'after',
      }
    } else if (
      method === 'POST' &&
      /\/history\/testdata\/[^/]+\/files\/restore$/.test(path)
    ) {
      const body = request.postDataJSON()
      assert.deepEqual(body.paths, ['cases/deleted.in'])
      assert.equal(body.source, 'before')
      assert.match(body.reason, /快照/)
      assert.equal(request.headers()['if-match'], '"4"')
      writes.push({ path, body })
      head = 5
      return route.fulfill({
        status: 200,
        headers: { 'X-HsOJ-Revision': '5' },
        contentType: 'application/json',
        body: JSON.stringify({ data: { items: beforeFiles } }),
      })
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
  const openHistory = async () => {
    await page.locator('.editor-tabs button').nth(2).click()
    await page
      .locator('.problem-files-panel')
      .getByRole('button', { name: '文件历史', exact: true })
      .click()
    const dialog = page.getByRole('dialog', { name: '文件历史', exact: true })
    await dialog.locator('.file-manager-row[data-entry-id]').first().waitFor()
    return dialog
  }

  await page.goto(`${base}/problems/history-fixture/edit`)
  let dialog = await openHistory()
  assert(await dialog.evaluate((node) => node.matches(':modal')))
  assert.equal(
    await dialog.locator('.history-layout > nav > button').count(),
    20,
  )
  assert.equal(await dialog.locator('.file-changes li').count(), 0)
  const historyNav = dialog.locator('.history-layout > nav')
  const fixedHeaderTop = await dialog
    .locator(':scope > header')
    .evaluate((node) => node.getBoundingClientRect().top)
  await historyNav.evaluate((node) => {
    node.scrollTop = 150
  })
  assert((await historyNav.evaluate((node) => node.scrollTop)) > 0)
  assert.equal(
    await dialog
      .locator(':scope > header')
      .evaluate((node) => node.getBoundingClientRect().top),
    fixedHeaderTop,
    'the dialog header stays fixed while the operation list scrolls',
  )
  assert.equal(
    await dialog
      .locator('.history-layout > section')
      .evaluate((node) => node.scrollTop),
    0,
    'operation navigation scrolling does not move the snapshot pane',
  )
  assert.equal(
    reads.find(
      (item) => item.path.endsWith('/files') && item.source === 'after',
    )?.source,
    'after',
  )

  await dialog
    .locator('.pages')
    .getByRole('button', { name: '下一页', exact: true })
    .click()
  await page.waitForFunction(
    () =>
      document.querySelectorAll(
        '.file-history-dialog .history-layout > nav > button',
      ).length === 5,
  )
  assert.equal(
    await dialog.locator('.history-layout > nav > button').count(),
    5,
    'history must request another server page',
  )
  await dialog
    .locator('.pages')
    .getByRole('button', { name: '上一页', exact: true })
    .click()
  await page.waitForFunction(
    () =>
      document.querySelectorAll(
        '.file-history-dialog .history-layout > nav > button',
      ).length === 20,
  )
  assert(
    await dialog
      .locator('.pages')
      .getByRole('button', { name: '上一页', exact: true })
      .isDisabled(),
  )

  assert.deepEqual(
    (await dialog.locator('.snapshot-switch button').allTextContents()).map((value) => value.trim()),
    ['操作前', '操作后', '操作日志'],
  )
  await dialog.locator('.snapshot-switch button').nth(2).click()
  await dialog.locator('.file-changes li').first().waitFor()
  assert.equal(await dialog.locator('.file-changes li').count(), 1)
  await dialog.locator('.snapshot-switch button').nth(0).click()
  await page.waitForFunction(() =>
    document.querySelector(
      '.file-history-dialog .file-manager-row[data-entry-path="cases"]',
    ),
  )
  assert(
    reads.some(
      (item) => item.path.endsWith('/files') && item.source === 'before',
    ),
  )
  assert.equal(await dialog.locator('.file-changes li').count(), 0)
  await dialog.locator('.file-manager-row[data-entry-path="cases"]').dblclick()
  const deletedRow = dialog.locator(
    '.file-manager-row[data-entry-path="cases/deleted.in"]',
  )
  await deletedRow.waitFor()
  await dialog.locator('.snapshot-switch button').nth(1).click()
  await page.waitForFunction(() =>
    document.querySelector('.file-history-dialog .file-manager-row[data-entry-path="cases"]'),
  )
  await dialog.locator('.file-manager-row[data-entry-path="cases"]').dblclick()
  await page.waitForFunction(() =>
    document.querySelector('.file-history-dialog .file-manager-row[data-entry-path="cases/1.in"]'),
  )
  assert.equal(
    await dialog.locator('.file-manager-row[data-entry-path="cases/deleted.in"]').count(),
    0,
    'the after snapshot excludes the deleted file',
  )
  await dialog.locator('.snapshot-switch button').nth(0).click()
  await page.waitForFunction(() =>
    document.querySelector('.file-history-dialog .file-manager-row[data-entry-path="cases"]'),
  )
  await dialog.locator('.file-manager-row[data-entry-path="cases"]').dblclick()
  await deletedRow.waitFor()
  await deletedRow.click()
  const restore = dialog.getByRole('button', {
    name: '恢复所选（1）',
    exact: true,
  })
  assert.equal(await restore.isDisabled(), false)
  await restore.click()
  const confirm = page.getByRole('dialog', {
    name: '恢复所选（1）',
    exact: true,
  })
  await confirm
    .getByRole('button', { name: '恢复所选（1）', exact: true })
    .click()
  const restoredFolder = dialog.locator(
    '.file-manager-row[data-entry-path="cases"]',
  )
  await restoredFolder.waitFor()
  await restoredFolder.dblclick()
  await dialog
    .locator('.file-manager-row[data-entry-path="cases/deleted.in"]')
    .waitFor()
  assert.equal(
    writes.length,
    1,
    'selected restore is one atomic whole-problem operation',
  )

  await dialog.getByRole('button', { name: '关闭', exact: true }).click()
  await dialog.waitFor({ state: 'hidden' })
  dialog = await openHistory()
  await page.setViewportSize({ width: 375, height: 844 })
  await dialog.evaluate((node) => new Promise((resolve, reject) => {
    let previous = ''
    let stableFrames = 0
    const started = performance.now()
    const sample = () => {
      const rect = node.getBoundingClientRect()
      const layout = [rect.width, rect.height, node.scrollWidth, node.scrollHeight, node.clientWidth, node.clientHeight].join(':')
      stableFrames = layout === previous ? stableFrames + 1 : 0
      previous = layout
      if (stableFrames >= 3) return resolve()
      if (performance.now() - started > 2000) return reject(new Error('history dialog resize did not settle'))
      requestAnimationFrame(sample)
    }
    requestAnimationFrame(sample)
  }))
  assert(
    await dialog.evaluate((node) => node.scrollWidth <= node.clientWidth + 1),
  )
  const mobilePaneHeights = await dialog.evaluate((node) => {
    const nav = node.querySelector('.history-layout > nav')
    const section = node.querySelector('.history-layout > section')
    return {
      nav: nav?.getBoundingClientRect().height ?? 0,
      section: section?.getBoundingClientRect().height ?? 0,
      viewport: window.innerHeight,
    }
  })
  assert(mobilePaneHeights.nav <= mobilePaneHeights.viewport * 0.27)
  assert(mobilePaneHeights.section > mobilePaneHeights.viewport * 0.35)
  await page.screenshot({ path: '/tmp/hsoj-unified-file-history-mobile.png' })
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden' })
  assert(
    !reads.some(
      (item) =>
        item.path.includes('/files/history') ||
        /\/files\/[0-9a-f-]+\/history$/.test(item.path),
    ),
  )

  await page.setViewportSize({ width: 1440, height: 1000 })
  const filesPanel = page.locator('.problem-files-panel')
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
  const liveHistory = await openHistory()
  await liveHistory.getByRole('button', { name: '关闭', exact: true }).click()
  await liveHistory.waitFor({ state: 'hidden' })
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
  const completedHistory = await openHistory()
  await completedHistory
    .getByRole('button', { name: /Queued testdata upload/ })
    .waitFor()
  await completedHistory
    .getByRole('button', { name: '关闭', exact: true })
    .click()
  await completedHistory.waitFor({ state: 'hidden' })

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
  assert.deepEqual(errors, [])
  console.log(
    'Paged whole-problem history, before/after browsing, selected restore and mobile modal passed',
  )
} finally {
  await browser.close()
}
