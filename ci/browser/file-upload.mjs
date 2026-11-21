// Local browser regressions; all API responses and file contents are fixtures.
import { chromium } from 'playwright'
import assert from 'node:assert/strict'

const base = process.env.SMOKE_URL
assert(base)
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const user = {
  id: id(1),
  email: 'upload@example.com',
  displayName: 'Author',
  role: 'admin',
  isActive: true,
  preferredLocale: 'zh-CN',
}
const token = `header.${Buffer.from(JSON.stringify({ sub: user.id, exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64url')}.signature`
const bank = { id: id(2), name: 'Main', isEnabled: true, isPrimary: true }
const revision = {
  id: id(3),
  revisionNo: 1,
  typeCode: 'traditional',
  typeConfig: {},
  timeLimitMs: 1000,
  memoryLimitKb: 262144,
  visibility: 'private',
  state: 'draft',
  branches: [
    {
      branch: 'Default',
      language: 'zh-CN',
      title: 'Upload fixture',
      statementMode: 'markdown',
      statement: 'Fixture',
    },
  ],
}
const files = []
const uploads = []
const operationIds = []
let fileLists = 0
let nextFailure = 'storage'
let editorVersion = 1
let nextTreeFileId = 1000
const treeOperations = []
const failedTreeActions = ['copy', 'move']
const requests = []
let activePage
const browser = await chromium.launch({ headless: true })
try {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 1000 },
  })
  await context.addInitScript((token) => {
    Object.defineProperty(crypto, 'randomUUID', {
      value: undefined,
      configurable: true,
    })
    localStorage.setItem('oj.accessToken', token)
    localStorage.setItem('oj.locale', 'zh-CN')
  }, token)
  await context.route(/\/api\//, async (route) => {
    const request = route.request()
    const pathname = new URL(request.url()).pathname
    if (!pathname.startsWith('/api/')) return route.continue()
    const path = pathname.replace(/^\/api/, '').replace(/\/editor$/, '')
    const method = request.method()
    requests.push({ path, method })
    let data = { items: [] }
    let headers = {}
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
    else if (path === '/problems/upload-fixture')
      data = {
        id: id(4),
        slug: 'upload-fixture',
        ownerId: user.id,
        bankId: bank.id,
        bank,
        currentRevisionId: revision.id,
        version: editorVersion,
        currentRevision: { ...revision, revisionNo: editorVersion },
        revisions: [revision],
        permissions: { edit: true, assignPermissions: true },
        tags: [],
        grants: [],
      }
    else if (path === '/problems/upload-fixture/editor/testdata')
      data = {
        version: editorVersion,
        typeCode: 'traditional',
        groups: [
          { name: 'Default', scoringType: 'sum', score: 100, cases: [] },
        ],
        subtaskMode: false,
      }
    else if (path === '/problems/upload-fixture/files' && method === 'GET') {
      fileLists++
      data = { items: files }
    } else if (path === '/problems/upload-fixture/files' && method === 'POST') {
      const names = [
        ...request
          .postDataBuffer()
          .toString()
          .matchAll(/name="file"; filename="([^"]+)"/g),
      ].map((match) => match[1])
      uploads.push(names)
      const operationId = request
        .postDataBuffer()
        .toString()
        .match(/name="operationId"\r\n\r\n([^\r\n]+)/)?.[1]
      assert.match(
        operationId,
        /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
      )
      operationIds.push(operationId)
      if (nextFailure === 'html') {
        nextFailure = ''
        return route.fulfill({
          status: 413,
          contentType: 'text/html',
          body: '<html><h1>Request too large</h1></html>',
        })
      }
      const stored = names.map((name, index) => ({
        id: id(files.length + index + 20),
        path: name,
        name,
        size: 1,
        contentType: 'text/plain',
        createdAt: new Date().toISOString(),
      }))
      if (nextFailure === 'storage') {
        nextFailure = ''
        return route.fulfill({
          status: 503,
          contentType: 'application/json',
          body: JSON.stringify({
            error: {
              code: 'storage_error',
              message: 'upload failed; no files were published',
            },
          }),
        })
      }
      files.push(...stored)
      data = { items: stored }
      headers = { 'X-HsOJ-Revision': String(++editorVersion) }
    } else if (
      path === '/problems/upload-fixture/files/operations' &&
      method === 'POST'
    ) {
      const operation = request.postDataJSON()
      treeOperations.push(operation)
      assert.equal(request.headers()['if-match'], `"${editorVersion}"`)
      const sourceFiles = files.filter((file) =>
        operation.entryIds?.includes(file.id),
      )
      assert.equal(sourceFiles.length, operation.entryIds?.length ?? 0)
      if (failedTreeActions[0] === operation.action) {
        failedTreeActions.shift()
        return route.fulfill({
          status: 503,
          contentType: 'application/json',
          body: JSON.stringify({
            error: { code: 'storage_error', message: 'retry this operation' },
          }),
        })
      }
      const targets = sourceFiles.map((file) => ({
        ...file,
        id: operation.action === 'copy' ? id(nextTreeFileId++) : file.id,
        path: [operation.destinationPath, file.path.split('/').at(-1)]
          .filter(Boolean)
          .join('/'),
      }))
      if (
        !operation.replace &&
        targets.some((target) =>
          files.some((file) => file.path === target.path),
        )
      ) {
        return route.fulfill({
          status: 409,
          contentType: 'application/json',
          body: JSON.stringify({
            error: { code: 'path_exists', message: 'destination exists' },
          }),
        })
      }
      for (const target of targets) {
        const existing = files.findIndex((file) => file.path === target.path)
        if (existing >= 0) files.splice(existing, 1)
        if (operation.action === 'move') {
          const source = files.find((file) => file.id === target.id)
          if (source) files.splice(files.indexOf(source), 1)
        }
        files.push(target)
      }
      data = { items: files }
      headers = { 'X-HsOJ-Revision': String(++editorVersion) }
    } else if (path === '/domains/0')
      data = { id: '0', name: 'HsOJ', kind: 'root' }
    else if (path === '/domains/0/me')
      data = {
        domainId: '0',
        userId: user.id,
        isMember: true,
        role: 'owner',
        allowPermissions: [],
        denyPermissions: [],
        globalAllowPermissions: [],
        globalDenyPermissions: [],
      }
    await route.fulfill({
      status: 200,
      headers,
      contentType: 'application/json',
      body: JSON.stringify({ data }),
    })
  })
  const page = await context.newPage()
  activePage = page
  page.setDefaultTimeout(10_000)
  const errors = []
  page.on('pageerror', (error) => {
    errors.push(error.message)
    console.error('Browser error:', error.message)
  })
  await page.goto(`${base}/problems/upload-fixture/edit`)
  await page.locator('.editor-tabs [role=tab]').nth(2).click()
  const panel = page.locator('.problem-files-panel')
  const control = panel.locator('.problem-upload-control')
  const input = control.locator('input[type=file]').first()
  const uploadButton = panel.locator('.problem-files-head-actions .problem-upload-button')
  const historyButton = panel.locator('.problem-files-head-actions > button')
  const headerButtonSizes = await Promise.all(
    [uploadButton, historyButton].map((button) =>
      button.evaluate((element) => {
        const { width, height } = element.getBoundingClientRect()
        return { width, height }
      }),
    ),
  )
  assert.equal(headerButtonSizes[0].height, headerButtonSizes[1].height)
  assert.equal(headerButtonSizes[0].width, headerButtonSizes[1].width)
  const chooseDirect = async () => {
    if (!(await control.locator('.problem-upload-popover').count()))
      await control.getByRole('button', { name: /上传文件/ }).click()
    if (await control.locator('.problem-upload-options').count())
      await control.getByRole('button', { name: /直接上传/ }).click()
  }
  assert.equal(
    await panel.locator('.file-manager-row--head [role=columnheader]').count(),
    1,
    'testdata defaults to Name only',
  )
  await panel
    .locator('.file-manager-row--head [role=columnheader]')
    .click({ button: 'right' })
  const columnMenu = page.locator('.file-manager-columns-menu')
  await columnMenu.getByRole('menuitemcheckbox', { name: /大小/ }).click()
  await columnMenu.getByRole('menuitemcheckbox', { name: /创建时间/ }).click()
  await columnMenu.locator('button').nth(2).click()
  assert.equal(
    await panel.locator('.file-manager-row--head [role=columnheader]').count(),
    4,
  )
  await columnMenu.getByRole('menuitemcheckbox', { name: /大小/ }).click()
  assert.equal(
    await panel.locator('.file-manager-row--head [role=columnheader]').count(),
    3,
  )
  assert.equal(
    await panel.getByRole('button', { name: /导成测试数据/ }).count(),
    0,
    'convert action belongs in the context menu',
  )
  await chooseDirect()
  assert(
    await control.locator('.problem-upload-popover').evaluate((popover) => {
      const rect = popover.getBoundingClientRect()
      const hit = document.elementFromPoint(rect.right - 8, rect.bottom - 8)
      return hit instanceof Node && popover.contains(hit)
    }),
    'the top-layer upload popup receives pointer hits within its visible bounds',
  )
  await input.setInputFiles(
    ['one.in', 'two.in', 'three.in'].map((name) => ({
      name,
      mimeType: 'text/plain',
      buffer: Buffer.from('x'),
    })),
  )
  assert.equal(await control.locator('.problem-upload-queue li').count(), 3)
  assert.equal(uploads.length, 0, 'selection must wait for submit')
  const initialLists = fileLists
  await control.locator('.problem-upload-submit .primary').click()
  await page
    .locator('aside.upload-queue li')
    .filter({ hasText: 'one.in' })
    .getByText(/存储服务异常/)
    .waitFor()
  assert.equal(await control.locator('.problem-upload-queue li').count(), 0)
  assert.deepEqual(uploads, [['one.in', 'two.in', 'three.in']])
  assert.equal(
    fileLists,
    initialLists,
    'an atomic failure publishes nothing and needs no refresh',
  )
  await chooseDirect()
  await input.setInputFiles(
    ['one.in', 'two.in', 'three.in'].map((name) => ({
      name,
      mimeType: 'text/plain',
      buffer: Buffer.from('x'),
    })),
  )
  await control.locator('.problem-upload-submit .primary').click()
  await panel.locator('[data-file-path="one.in"]').waitFor()
  await panel.locator('[data-file-path="one.in"]').click({ button: 'right' })
  await page.getByRole('menuitem', { name: /导成测试数据/ }).waitFor()
  await page.keyboard.press('Escape')
  await page
    .locator('aside.upload-queue li')
    .filter({ hasText: 'one.in' })
    .getByText('已完成', { exact: true })
    .waitFor()
  assert.deepEqual(
    uploads[1],
    ['one.in', 'two.in', 'three.in'],
    'retry repeats the whole failed batch',
  )
  assert.equal(
    fileLists,
    initialLists + 1,
    'one refresh after the complete batch',
  )
  assert.notEqual(
    operationIds[0],
    operationIds[1],
    'a manually reselected upload gets a fresh operation key',
  )
  await chooseDirect()
  assert(await control.locator('.problem-upload-submit .primary').isDisabled())

  nextFailure = 'html'
  await input.setInputFiles({
    name: 'retry.in',
    mimeType: 'text/plain',
    buffer: Buffer.from('x'),
  })
  await control.locator('.problem-upload-submit .primary').click()
  await page
    .locator('aside.upload-queue li')
    .filter({ hasText: 'retry.in' })
    .getByText(/Request too large|请求体过大|文件过大/)
    .waitFor()
  assert(!(await control.innerText()).includes('Unexpected token'))
  await chooseDirect()
  await input.setInputFiles({
    name: 'retry.in',
    mimeType: 'text/plain',
    buffer: Buffer.from('x'),
  })
  await control.locator('.problem-upload-submit .primary').click()
  await panel.locator('[data-file-path="retry.in"]').waitFor()
  assert.equal(files.filter((file) => file.path === 'retry.in').length, 1)

  // The shared table preserves modifier selection, clipboard intent and the
  // problem testdata panel's pointer drag/import integrations.
  const selectionPaths = [
    '1.in',
    '2.in',
    '3.in',
    '10.in',
    'sample.in',
    'sample.ans',
    'cases/existing.in',
    'cases/.keep',
    `${'z'.repeat(80)}.in`,
  ]
  files.push(
    ...selectionPaths.map((path, index) => ({
      id: id(100 + index),
      path,
      size: 1,
      createdAt: new Date().toISOString(),
    })),
  )
  await page.reload()
  await page.locator('.editor-tabs [role=tab]').nth(2).click()
  const row = (path) => panel.locator(`[data-file-path="${path}"]`)
  const selectedPaths = () =>
    panel
      .locator('[data-entry-kind=file][aria-selected=true]')
      .evaluateAll((rows) => rows.map((row) => row.dataset.entryPath))
  assert.equal(
    await panel.locator('[role=columnheader]').count(),
    1,
    'the compact testdata list defaults to the name column',
  )
  const rowHeight = await row('1.in').evaluate(
    (element) => element.getBoundingClientRect().height,
  )
  assert.equal(rowHeight, 28, `compact desktop row is ${rowHeight}px`)
  const longNameText = row(`${'z'.repeat(80)}.in`).locator(
    '.file-manager-name-text',
  )
  assert.deepEqual(
    await longNameText.evaluate((element) => {
      const style = getComputedStyle(element)
      return {
        whiteSpace: style.whiteSpace,
        textOverflow: style.textOverflow,
        overflows: element.scrollWidth > element.clientWidth,
      }
    }),
    { whiteSpace: 'nowrap', textOverflow: 'ellipsis', overflows: true },
    'long file names stay on one line and truncate in the name column',
  )
  await page.screenshot({ path: '/tmp/hsoj-problem-files-desktop.png' })
  await row('1.in').click()
  await row('2.in').click()
  assert.deepEqual(
    await selectedPaths(),
    ['2.in'],
    'ordinary click selects only one',
  )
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
  assert.deepEqual(
    await selectedPaths(),
    ['1.in', '2.in', '3.in'],
    'repeated Shift keeps its anchor and shrinks the range',
  )
  await row('10.in').click()
  await row('2.in').click({ modifiers: ['Shift'] })
  assert.deepEqual(await selectedPaths(), ['2.in', '3.in', '10.in'])
  await row('1.in').click()
  await row('3.in').click({ modifiers: ['Control'] })
  assert.deepEqual(await selectedPaths(), ['1.in', '3.in'])
  await panel
    .locator('.file-manager-breadcrumbs')
    .getByRole('button', { name: '根目录', exact: true })
    .click()
  assert.deepEqual(await selectedPaths(), [], 'breadcrumb clears row selection')
  const nativeDragResult = await row('1.in').evaluate((element) => {
    const filename = element.querySelector('.file-manager-name-text')
    const range = document.createRange()
    range.selectNodeContents(filename)
    const selection = window.getSelection()
    selection?.removeAllRanges()
    selection?.addRange(range)
    const event = new DragEvent('dragstart', {
      bubbles: true,
      cancelable: true,
      dataTransfer: new DataTransfer(),
    })
    return {
      allowed: element.dispatchEvent(event),
      rangeCount: selection?.rangeCount,
    }
  })
  assert.equal(nativeDragResult.allowed, false, 'disabled native dragging is canceled')
  assert.equal(nativeDragResult.rangeCount, 1, 'regression begins with a stale text range')
  assert.deepEqual(await selectedPaths(), [], 'native drag does not select a row')
  assert.equal(
    await page.locator('.problem-files-ghost').count(),
    0,
    'modified clicks must not start dragging',
  )

  const dragName = await row('1.in')
    .locator('.file-manager-name-text')
    .boundingBox()
  const groupTarget = await page.locator('.group-card').boundingBox()
  const dragX = dragName.x + 3
  const dragY = dragName.y + dragName.height / 2
  assert.equal(
    await row('1.in')
      .locator('.file-manager-name-text')
      .evaluate((element) => getComputedStyle(element).userSelect),
    'none',
    'test file names cannot be selected as text',
  )
  await row('1.in').click()
  await row('3.in').click({ modifiers: ['Control'] })
  await row('1.in').evaluate((element) => {
    const range = document.createRange()
    range.selectNodeContents(element.querySelector('.file-manager-name-text'))
    window.getSelection()?.addRange(range)
  })
  await page.mouse.move(dragX, dragY)
  await page.mouse.down()
  assert.equal(
    await page.evaluate(() => window.getSelection()?.rangeCount ?? 0),
    0,
    'pointer initiation clears a stale native text range',
  )
  assert.equal(await page.locator('.problem-files-ghost').count(), 0)
  await page.mouse.move(groupTarget.x + 30, groupTarget.y + 35, { steps: 6 })
  await page.locator('.problem-files-ghost').waitFor()
  assert.deepEqual(await selectedPaths(), ['1.in', '3.in'])
  await page.mouse.up()
  assert.equal(
    await page.evaluate(() => window.getSelection()?.toString() ?? ''),
    '',
    'dragging from a filename does not create a native text selection',
  )
  await page.locator('.case-table-row[data-key]').first().waitFor()
  assert.equal(
    await page.locator('.case-table-row[data-key]').count(),
    2,
    'dragging the selected files adds testcases without uploading files',
  )

  await row('sample.ans').click()
  const caseTarget = await page
    .locator('.case-table-row[data-key]')
    .first()
    .boundingBox()
  const answerSource = await row('sample.ans').boundingBox()
  await page.mouse.move(
    answerSource.x + 12,
    answerSource.y + answerSource.height / 2,
  )
  await page.mouse.down()
  await page.mouse.move(caseTarget.x + 20, caseTarget.y + 15, { steps: 6 })
  await page.mouse.up()
  await page.waitForFunction(() =>
    [
      ...document.querySelectorAll('.case-table-row[data-key] .case-asset'),
    ].some((asset) => asset.textContent?.includes('sample.ans')),
  )

  await row('sample.in').click()
  await row('sample.ans').click({ modifiers: ['Control'] })
  await panel.locator('.file-manager-breadcrumbs').click({ button: 'right' })
  await page.getByRole('menuitem', { name: /导成测试数据/ }).click()
  await page.waitForFunction(
    () => document.querySelectorAll('.case-table-row[data-key]').length === 3,
  )

  // Copy paste retries retain the shared clipboard and only explicit path
  // collisions open a replace confirmation.
  await row('10.in').click({ button: 'right' })
  await page.getByRole('menuitem', { name: '复制', exact: true }).click()
  await row('cases').focus()
  await page.keyboard.press('Enter')
  await panel
    .locator('.file-manager-breadcrumbs')
    .getByRole('button', { name: 'cases', exact: true })
    .waitFor()
  await row('cases/existing.in').focus()
  const treeResponse = (status) =>
    page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname ===
          '/api/problems/upload-fixture/files/operations' &&
        response.status() === status,
    )
  let treeResponsePending = treeResponse(503)
  await page.keyboard.press('Control+v')
  await treeResponsePending
  treeResponsePending = treeResponse(200)
  await page.keyboard.press('Control+v')
  await treeResponsePending
  await page.locator('[data-file-path="cases/10.in"]').waitFor()
  treeResponsePending = treeResponse(409)
  await row('cases/10.in').click({ button: 'right' })
  await page.getByRole('menuitem', { name: '粘贴', exact: true }).click()
  const replaceDialog = page.getByRole('dialog', {
    name: '替换同名文件',
    exact: true,
  })
  await treeResponsePending
  await replaceDialog.waitFor()
  treeResponsePending = treeResponse(200)
  await replaceDialog.getByRole('button', { name: '确定', exact: true }).click()
  await treeResponsePending
  assert.equal(treeOperations.at(-1).replace, true)

  // Cut does not mutate on intent or failure; successful paste moves the file
  // and clears only the matching clipboard nonce.
  await page.getByRole('button', { name: '根目录', exact: true }).click()
  assert.deepEqual(
    await panel.locator('[data-entry-kind][aria-selected="true"]').evaluateAll(
      (rows) => rows.map((row) => row.dataset.entryPath),
    ),
    [],
    'returning from a nested directory leaves every row unselected',
  )
  await row('2.in').click({ button: 'right' })
  await page.getByRole('menuitem', { name: '剪切', exact: true }).click()
  assert(
    await row('2.in').evaluate((el) =>
      el.classList.contains('file-manager-row--cut'),
    ),
  )
  await row('cases').focus()
  await page.keyboard.press('Enter')
  await panel
    .locator('.file-manager-breadcrumbs')
    .getByRole('button', { name: 'cases', exact: true })
    .waitFor()
  await row('cases/10.in').focus()
  treeResponsePending = treeResponse(503)
  await page.keyboard.press('Control+v')
  await treeResponsePending
  await page.getByRole('button', { name: '根目录', exact: true }).click()
  assert(
    await row('2.in').evaluate((el) =>
      el.classList.contains('file-manager-row--cut'),
    ),
  )
  await row('cases').focus()
  await page.keyboard.press('Enter')
  await panel
    .locator('.file-manager-breadcrumbs')
    .getByRole('button', { name: 'cases', exact: true })
    .waitFor()
  await row('cases/10.in').focus()
  treeResponsePending = treeResponse(200)
  await page.keyboard.press('Control+v')
  await treeResponsePending
  await page.locator('[data-file-path="cases/2.in"]').waitFor()
  await page.getByRole('button', { name: '根目录', exact: true }).click()
  assert.equal(
    await row('2.in').count(),
    0,
    'successful cut paste removes the source row',
  )

  await row('1.in').click()
  await row('10.in').click({ modifiers: ['Shift'] })
  assert.deepEqual(
    await selectedPaths(),
    ['1.in', '3.in', '10.in'],
    'Shift extends the selection across the sorted file rows',
  )

  await page.goto(`${base}/problems/upload-fixture/edit`)
  await page.locator('.editor-tabs [role=tab]').nth(2).click()
  const batchStart = uploads.length
  await chooseDirect()
  await input.setInputFiles(
    Array.from({ length: 501 }, (_, n) => ({
      name: `bulk-${n}.in`,
      mimeType: 'text/plain',
      buffer: Buffer.alloc(0),
    })),
  )
  await control.locator('.problem-upload-submit .primary').click()
  await page
    .locator('aside.upload-queue li')
    .filter({ hasText: 'bulk-0.in' })
    .getByText('已完成', { exact: true })
    .waitFor()
  assert.equal(uploads.length, batchStart + 2)
  assert.deepEqual(
    uploads.slice(batchStart).map((batch) => batch.length),
    [500, 1],
  )
  assert.equal(
    operationIds[batchStart],
    operationIds[batchStart + 1],
    'all multipart chunks must share one history operation',
  )
  await page.setViewportSize({ width: 390, height: 844 })
  const mobileRowHeight = await page
    .locator('.problem-files-panel .file-manager-row[data-entry-id]')
    .first()
    .evaluate((element) => element.getBoundingClientRect().height)
  assert.equal(mobileRowHeight, 32, 'compact mobile rows remain touch-friendly')
  assert.deepEqual(errors, [])
  console.log(
    'Problem upload queue, shared selection and clipboard, drag/import integration and 501-file upload passed',
  )
} catch (error) {
  console.error({
    requests,
    url: activePage?.url(),
    body: await activePage?.locator('body').innerText(),
  })
  throw error
} finally {
  await browser.close()
}
