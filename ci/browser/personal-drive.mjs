// Personal drive contract and interaction regression; API responses are local fixtures.
import { chromium } from 'playwright'
import assert from 'node:assert/strict'

const base = process.env.SMOKE_URL
assert(base)
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const user = {
  id: id(1),
  email: 'drive@example.com',
  displayName: 'Drive user',
  role: 'user',
  isActive: true,
  preferredLocale: 'zh-CN',
}
const token = `header.${Buffer.from(JSON.stringify({ sub: user.id, exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64url')}.signature`
const now = () => new Date().toISOString()
const entry = (number, path, kind = 'file', size = 12) => ({
  id: id(number),
  path,
  name: path.split('/').at(-1),
  kind,
  ...(kind === 'file'
    ? { fileId: id(number + 1000), contentType: 'text/plain' }
    : {}),
  size: kind === 'file' ? size : 0,
  createdAt: now(),
})

let nextId = 100
let revision = 1
let entries = [
  entry(10, 'folder', 'directory'),
  entry(11, 'alpha.txt'),
  entry(12, 'archive.zip', 'file', 32),
  entry(13, 'b.txt'),
  entry(14, 'c.txt'),
  entry(15, 'victim.txt'),
  entry(16, 'folder/deep', 'directory'),
  entry(17, 'folder/old.txt'),
  entry(18, 'folder/deep/target.txt'),
]
const operations = []
const history = []
const snapshots = new Map()
const historyChanges = new Map()
const writes = []
const downloads = []
const restoreRequests = []
const shares = []
const shareCreates = []
const shareDownloads = []
const publicRequests = []
const apiTrace = []
let failNextOperation = false
let uploadConflictMode = null
const uploadResolutions = []
const uploadConflictBatches = new Map()
let holdLinkImport = false
let holdDirectMultipart = false
let sendReceivingProgress = false
let resolveLinkImport
let signalLinkStarted
const linkStarted = new Promise((resolve) => {
  signalLinkStarted = resolve
})
const linkWait = new Promise((resolve) => {
  resolveLinkImport = resolve
})
let resolveDirectMultipart
let signalDirectMultipartStarted
const directMultipartStarted = new Promise((resolve) => {
  signalDirectMultipartStarted = resolve
})
const directMultipartWait = new Promise((resolve) => {
  resolveDirectMultipart = resolve
})
let activePage
const errors = []
const browser = await chromium.launch({ headless: true })

function cloneEntries(list = entries) {
  return list.map((item) => ({ ...item }))
}
function parentPath(path) {
  const slash = path.lastIndexOf('/')
  return slash < 0 ? '' : path.slice(0, slash)
}
function directChildren(list, directory) {
  return list.filter((item) => parentPath(item.path) === directory)
}
function envelope(route, data, status = 200) {
  return route.fulfill({
    status,
    contentType: 'application/json',
    body: JSON.stringify(status >= 400 ? data : { data }),
  })
}
function addHistory(action, before, after, reason = `Drive ${action}`) {
  const idValue = id(nextId++)
  const record = {
    id: idValue,
    revision,
    action,
    actorId: user.id,
    actorName: user.displayName,
    reason,
    createdAt: now(),
    changeCount: Math.max(before.length, after.length),
    fileCount: after.filter((item) => item.kind === 'file').length,
  }
  history.unshift(record)
  snapshots.set(idValue, { before, after })
  const beforeById = new Map(before.map((item) => [item.id, item]))
  const afterById = new Map(after.map((item) => [item.id, item]))
  const changes = []
  for (const [entryId, item] of beforeById) {
    const next = afterById.get(entryId)
    if (!next) changes.push({ kind: 'delete', before: item })
    else if (next.path !== item.path)
      changes.push({ kind: 'move', before: item, after: next })
  }
  for (const [entryId, item] of afterById)
    if (!beforeById.has(entryId)) changes.push({ kind: 'add', after: item })
  historyChanges.set(idValue, changes)
}
function renameTree(item, newPath) {
  const previousPath = item.path
  const nextName = newPath.split('/').at(-1)
  for (const candidate of entries) {
    if (
      candidate.path === previousPath ||
      candidate.path.startsWith(`${previousPath}/`)
    ) {
      candidate.path = `${newPath}${candidate.path.slice(previousPath.length)}`
      candidate.name = candidate.path.split('/').at(-1)
    }
  }
  item.name = nextName
}
function applyOperation(payload) {
  const before = cloneEntries()
  const selected = (payload.entryIds ?? [])
    .map((idValue) => entries.find((item) => item.id === idValue))
    .filter(Boolean)
  if (payload.action === 'mkdir') {
    const path = payload.destinationPath
      ? `${payload.destinationPath}/${payload.name}`
      : payload.name
    entries.push(entry(nextId++, path, 'directory'))
  } else if (payload.action === 'rename') {
    const item = selected[0]
    if (item)
      renameTree(
        item,
        `${parentPath(item.path) ? `${parentPath(item.path)}/` : ''}${payload.name}`,
      )
  } else if (payload.action === 'move' || payload.action === 'copy') {
    for (const item of selected) {
      const path = payload.destinationPath
        ? `${payload.destinationPath}/${item.name}`
        : item.name
      if (payload.action === 'move') renameTree(item, path)
      else
        entries.push({
          ...item,
          id: id(nextId++),
          ...(item.kind === 'file' ? { fileId: id(nextId++) } : {}),
          path,
          createdAt: now(),
        })
    }
  } else if (payload.action === 'delete') {
    const ids = new Set(selected.map((item) => item.id))
    const paths = selected.map((item) => item.path)
    entries = entries.filter(
      (item) =>
        !ids.has(item.id) &&
        !paths.some((path) => item.path.startsWith(`${path}/`)),
    )
  } else if (payload.action === 'extract') {
    const item = selected[0]
    if (item)
      entries.push(
        entry(
          nextId++,
          `${parentPath(item.path) ? `${parentPath(item.path)}/` : ''}${item.name.replace(/\.zip$/i, '')}/inside.txt`,
        ),
      )
  }
  revision += 1
  addHistory(
    payload.action,
    before,
    cloneEntries(),
    payload.reason || `Drive ${payload.action}`,
  )
  return { revision, items: [] }
}

try {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 1000 },
    colorScheme: 'light',
    acceptDownloads: true,
  })
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], {
    origin: base,
  })
  await context.addInitScript((value) => {
    localStorage.setItem('oj.accessToken', value)
    localStorage.setItem('oj.locale', 'zh-CN')
    localStorage.setItem('oj.theme', 'light')
  }, token)
  await context.route(/\/api\//, async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    if (!url.pathname.startsWith('/api/')) return route.continue()
    const path = url.pathname.replace(/^\/api/, '')
    const method = request.method()
    apiTrace.push({ path, method, query: url.searchParams.toString() })
    if (path.startsWith('/uploads/') && path.endsWith('/events')) {
      const includeReceivingProgress = sendReceivingProgress
      sendReceivingProgress = false
      return route.fulfill({
        status: 200,
        contentType: 'text/event-stream',
        body: includeReceivingProgress
          ? 'event: stream.open\ndata: {}\n\nevent: upload.progress\ndata: {"phase":"receiving","bytes":512,"totalBytes":1024}\n\n'
          : 'event: stream.open\ndata: {}\n\n',
      })
    }
    if (path === '/auth/recaptcha-policy') return envelope(route, { deploymentEnabled: false, revision: { revisionNo: 1, enabled: {} }, catalog: [] })
    if (path === '/auth/me') return envelope(route, user)
    if (path === '/auth/refresh')
      return envelope(route, { user, accessToken: token })
    if (path === '/personal/drive' && method === 'GET')
      return envelope(route, {
        id: id(9),
        ownerId: user.id,
        name: 'Fixture drive',
        createdAt: now(),
        revision,
      })
    if (path === '/personal/drive/entries' && method === 'GET') {
      const directory = url.searchParams.get('path') ?? ''
      const query = (url.searchParams.get('q') ?? '').toLowerCase()
      const page = Number(url.searchParams.get('page') ?? 1)
      const pageSize = Number(url.searchParams.get('pageSize') ?? 50)
      const visible = directChildren(entries, directory).filter(
        (item) => !query || item.name.toLowerCase().includes(query),
      )
      return envelope(route, {
        items: visible.slice((page - 1) * pageSize, page * pageSize),
        directory,
        revision,
        total: visible.length,
        page,
        pageSize,
      })
    }
    if (path === '/personal/drive/entries' && method === 'POST') {
      const contentType = request.headers()['content-type'] ?? ''
      if (uploadConflictMode) {
        const mode = uploadConflictMode
        uploadConflictMode = null
        const multipart = contentType.startsWith('multipart/form-data')
        const payload = multipart ? null : request.postDataJSON()
        const multipartBody = multipart
          ? request.postDataBuffer().toString('latin1')
          : ''
        const relativePaths = multipart
          ? [...multipartBody.matchAll(/name="relativePath"\r\n\r\n([^\r\n]*)/g)].map((match) => match[1])
          : []
        const operationId = payload?.operationId ?? multipartBody.match(/name="operationId"\r\n\r\n([^\r\n]*)/)?.[1]
        const incomingName = payload?.files?.[0]?.name ?? relativePaths[0] ?? 'batch-one.txt'
        writes.push(multipart ? { type: 'multipart', relativePaths, operationId } : { type: 'json', payload })
        if (mode.batch) uploadConflictBatches.set(operationId, relativePaths)
        const existing = mode.directory
          ? entry(10, 'folder', 'directory')
          : entry(15, 'victim.txt')
        return envelope(route, {
          error: {
            code: 'drive_upload_conflict',
            message: 'Upload conflict',
            details: {
              operationId,
              choiceIndex: 0,
              conflict: {
                index: 0,
                existing: { id: existing.id, path: existing.path, name: existing.name, kind: existing.kind, size: existing.size },
                incoming: { path: incomingName, name: incomingName, kind: 'file', size: 12 },
                canReplace: !mode.directory,
              },
            },
          },
        }, 409)
      }
      const before = cloneEntries()
      let imported = []
      if (contentType.startsWith('multipart/form-data')) {
        const body = request.postDataBuffer().toString('latin1')
        const relativePaths = [
          ...body.matchAll(/name="relativePath"\r\n\r\n([^\r\n]*)/g),
        ].map((match) => match[1])
        const fileParts = [
          ...body.matchAll(/name="files"; filename="([^"]+)"/g),
        ].map((match) => match[1])
        writes.push({ type: 'multipart', relativePaths, fileParts, body })
        if (holdDirectMultipart) {
          signalDirectMultipartStarted()
          await directMultipartWait
          holdDirectMultipart = false
        }
        imported = fileParts.map((name, index) =>
          entry(nextId++, relativePaths[index] || name, 'file', 1),
        )
      } else {
        const payload = request.postDataJSON()
        writes.push({ type: 'json', payload, headers: request.headers() })
        if (holdLinkImport && payload.urls?.length) {
          signalLinkStarted()
          await linkWait
          holdLinkImport = false
        }
        imported = [
          ...(payload.files ?? []).map((file) =>
            entry(
              nextId++,
              `${payload.directory ? `${payload.directory}/` : ''}${file.name}`,
              'file',
              file.content.length,
            ),
          ),
          ...(payload.urls ?? []).map((link, index) =>
            entry(
              nextId++,
              `${payload.directory ? `${payload.directory}/` : ''}${link.name || `linked-${index + 1}.zip`}`,
              'file',
              40,
            ),
          ),
        ]
      }
      entries.push(...imported)
      revision += 1
      addHistory('upload', before, cloneEntries(), 'Upload fixture')
      return envelope(route, { items: imported, revision })
    }
    if (path.startsWith('/personal/drive/uploads/') && path.endsWith('/resolve') && method === 'POST') {
      const payload = request.postDataJSON()
      uploadResolutions.push({ operationId: path.split('/').at(-2), payload })
      const imported = payload.choices
        .filter((choice) => choice.action !== 'discard')
        .map((choice) => entry(nextId++, choice.action === 'rename' ? choice.incomingName : 'resolved-upload.txt'))
      const operationId = path.split('/').at(-2)
      const batchPaths = uploadConflictBatches.get(operationId) ?? []
      imported.push(...batchPaths.slice(1).map((itemPath) => entry(nextId++, itemPath)))
      uploadConflictBatches.delete(operationId)
      revision += 1
      return envelope(route, { ...(imported.length ? { items: imported } : {}), revision }, 201)
    }
    if (path === '/personal/drive/operations' && method === 'POST') {
      const payload = request.postDataJSON()
      operations.push(payload)
      if (failNextOperation) {
        failNextOperation = false
        return envelope(
          route,
          {
            error: {
              code: 'drive_revision_conflict',
              message: 'stale revision',
            },
          },
          409,
        )
      }
      return envelope(route, applyOperation(payload))
    }
    if (path === '/personal/files/download-batch' && method === 'POST') {
      const payload = request.postDataJSON()
      downloads.push(payload)
      return route.fulfill({
        status: 200,
        contentType: 'application/zip',
        headers: {
          'Content-Disposition': 'attachment; filename="drive-fixture.zip"',
        },
        body: Buffer.from('fixture zip'),
      })
    }
    if (path === '/personal/drive/history' && method === 'GET') {
      const page = Number(url.searchParams.get('page') ?? 1)
      const pageSize = Number(url.searchParams.get('pageSize') ?? 20)
      return envelope(route, {
        items: history.slice((page - 1) * pageSize, page * pageSize),
        total: history.length,
        page,
        pageSize,
      })
    }
    const historyMatch = path.match(/^\/personal\/drive\/history\/([^/]+)$/)
    if (historyMatch && method === 'GET') {
      const operationId = decodeURIComponent(historyMatch[1])
      const source = url.searchParams.get('source') ?? 'after'
      const directory = url.searchParams.get('path') ?? ''
      const page = Number(url.searchParams.get('page') ?? 1)
      const pageSize = Number(url.searchParams.get('pageSize') ?? 50)
      const snapshot = snapshots.get(operationId)?.[source] ?? []
      const visible = directChildren(snapshot, directory)
      return envelope(route, {
        items: visible.slice((page - 1) * pageSize, page * pageSize),
        changes: [],
        directory,
        revision,
        total: visible.length,
        page,
        pageSize,
      })
    }
    const historyChangesMatch = path.match(/^\/personal\/drive\/history\/([^/]+)\/changes$/)
    if (historyChangesMatch && method === 'GET') {
      const operationId = decodeURIComponent(historyChangesMatch[1])
      const page = Number(url.searchParams.get('page') ?? 1)
      const pageSize = Number(url.searchParams.get('pageSize') ?? 50)
      const changes = historyChanges.get(operationId) ?? []
      return envelope(route, {
        items: changes.slice((page - 1) * pageSize, page * pageSize),
        total: changes.length,
        page,
        pageSize,
      })
    }
    const restoreMatch = path.match(/^\/personal\/drive\/history\/([^/]+)\/restore$/)
    if (restoreMatch && method === 'POST') {
      const payload = request.postDataJSON()
      restoreRequests.push({ id: decodeURIComponent(restoreMatch[1]), payload })
      const before = cloneEntries()
      const snapshot =
        snapshots.get(restoreRequests.at(-1).id)?.[payload.source ?? 'after'] ??
        []
      for (const entryId of payload.entryIds) {
        const item = snapshot.find((candidate) => candidate.id === entryId)
        if (item && !entries.some((candidate) => candidate.id === item.id))
          entries.push({ ...item })
      }
      revision += 1
      addHistory('restore', before, cloneEntries(), payload.reason)
      return envelope(route, { revision })
    }
    if (path === '/personal/drive/shares' && method === 'GET') {
      const page = Number(url.searchParams.get('page') ?? 1)
      const pageSize = Number(url.searchParams.get('pageSize') ?? 30)
      return envelope(route, {
        items: shares.slice((page - 1) * pageSize, page * pageSize),
        total: shares.length,
        page,
        pageSize,
      })
    }
    if (path === '/personal/drive/shares' && method === 'POST') {
      const payload = request.postDataJSON()
      shareCreates.push({ payload, headers: request.headers() })
      const selected = payload.entryIds
        .map((entryId) => entries.find((item) => item.id === entryId))
        .filter(Boolean)
      const item = {
        id: id(nextId++),
        url: `/file-shares/share-${nextId}`,
        passwordRequired: Boolean(payload.password),
        expiresAt: payload.expiresAt ?? null,
        revoked: false,
        createdAt: now(),
        entries: selected.map((source) => ({
          entryId: source.id,
          path: source.path,
          name: source.name,
          kind: source.kind,
          fileCount: source.kind === 'file' ? 1 : 2,
        })),
      }
      shares.unshift(item)
      return envelope(route, item)
    }
    const revokeMatch = path.match(/^\/personal\/drive\/shares\/([^/]+)$/)
    if (revokeMatch && method === 'PATCH') {
      const payload = request.postDataJSON()
      const share = shares.find(
        (item) => item.id === decodeURIComponent(revokeMatch[1]),
      )
      if (share) share.revoked = payload.revoked
      return envelope(route, { id: share?.id, revoked: share?.revoked })
    }
    const publicMatch = path.match(/^\/personal\/shares\/([^/]+)$/)
    if (publicMatch && method === 'GET') {
      publicRequests.push({
        method,
        token: publicMatch[1],
        headers: request.headers(),
      })
      const found = shares.find((item) =>
        item.url.endsWith(`/file-shares/${publicMatch[1]}`),
      )
      return envelope(route, {
        id: found?.id,
        passwordRequired: found?.passwordRequired ?? false,
        fileCount: 1,
      })
    }
    const publicDownloadMatch = path.match(/^\/personal\/shares\/([^/]+)\/download$/)
    if (publicDownloadMatch && method === 'POST') {
      const payload = request.postDataJSON()
      publicRequests.push({
        method,
        token: publicDownloadMatch[1],
        headers: request.headers(),
      })
      shareDownloads.push({ token: publicDownloadMatch[1], payload })
      const found = shares.find((item) =>
        item.url.endsWith(`/file-shares/${publicDownloadMatch[1]}`),
      )
      if (found?.passwordRequired && payload.password !== 'secret123')
        return envelope(
          route,
          { error: { code: 'file_share_password_invalid' } },
          401,
        )
      return route.fulfill({
        status: 200,
        contentType: 'application/zip',
        headers: {
          'Content-Disposition': 'attachment; filename="shared-fixture.zip"',
        },
        body: Buffer.from('shared fixture'),
      })
    }
    if (path === '/admin/recaptcha/settings' || path === '/auth/capabilities')
      return envelope(route, { items: [] })
    return envelope(route, { items: [] })
  })

  const page = await context.newPage()
  activePage = page
  page.setDefaultTimeout(10_000)
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto(`${base}/workspace`)
  const manager = page.locator('.drive-manager-card .file-manager')
  const row = (path) =>
    manager
      .locator(`[data-entry-path="${path}"], [data-entry-path$="/${path}"]`)
      .first()
  const waitForApi = (pathname, method) =>
    page.waitForResponse((response) => {
      const responseUrl = new URL(response.url())
      return (
        response.request().method() === method &&
        responseUrl.pathname.endsWith(pathname)
      )
    })
  const waitForListing = () =>
    page.waitForResponse((response) => {
      const responseUrl = new URL(response.url())
      return (
        response.request().method() === 'GET' &&
        responseUrl.pathname.endsWith('/personal/drive/entries')
      )
    })
  await row('alpha.txt').waitFor()

  // Single, Ctrl/Meta and Shift selection share one selection model. Right-clicking
  // a selected row keeps the full selection, and selected rows keep their fill.
  await row('alpha.txt').click()
  await row('c.txt').click({ modifiers: ['Shift'] })
  assert.deepEqual(
    await manager
      .locator('.file-manager-row--selected')
      .evaluateAll((rows) => rows.map((item) => item.dataset.entryPath)),
    ['alpha.txt', 'archive.zip', 'b.txt', 'c.txt'],
  )
  const selectedBackground = await row('alpha.txt').evaluate(
    (item) => getComputedStyle(item).backgroundColor,
  )
  assert.notEqual(
    selectedBackground,
    'rgba(0, 0, 0, 0)',
    'selection has a visible background',
  )
  await row('b.txt').click({ button: 'right' })
  await page
    .getByRole('menuitem', { name: '删除所选（4）', exact: true })
    .waitFor()
  assert.equal(
    await manager.locator('.file-manager-row--selected').count(),
    4,
    'right-click preserves selected rows',
  )
  await page
    .getByRole('menuitem', { name: '删除所选（4）', exact: true })
    .click()
  await page
    .locator('.confirm-popover')
    .getByRole('button', { name: '取消', exact: true })
    .click()
  await row('folder').click({ button: 'right' })
  const renameFolder = page.getByRole('menuitem', {
    name: '重命名',
    exact: true,
  })
  await renameFolder.waitFor()
  assert.equal(
    await renameFolder.isDisabled(),
    false,
    'an unselected right-click row resolves actions after selection updates',
  )
  assert.equal(
    await manager.locator('.file-manager-row--selected').count(),
    1,
    'right-clicking an unselected row replaces the prior multiselection',
  )
  await renameFolder.click()
  await page
    .locator('.drive-dialog[open]')
    .getByRole('button', { name: '取消', exact: true })
    .click()
  await manager.focus()
  await page.keyboard.press('Control+a')
  assert.equal(
    await manager.locator('.file-manager-row--selected').count(),
    6,
    'Ctrl+A selects the visible page',
  )

  // Copy and cut only record local intent. Failed paste retains that intent;
  // a successful paste performs one atomic move and clears the cut marker.
  await row('alpha.txt').click()
  let operationCount = operations.length
  await page.keyboard.press('Control+x')
  assert.equal(operations.length, operationCount, 'cut does not call the API')
  assert(
    await row('alpha.txt').evaluate((item) =>
      item.classList.contains('file-manager-row--cut'),
    ),
  )
  await row('folder').dblclick()
  failNextOperation = true
  await manager.focus()
  await page.keyboard.press('Control+v')
  await page.waitForFunction(() =>
    document
      .querySelector('.drive-alert')
      ?.textContent.includes('云盘已在其他位置更新'),
  )
  assert.equal(operations.at(-1).action, 'move')
  assert(
    entries.some((item) => item.path === 'alpha.txt'),
    'failed paste leaves the source entry intact',
  )
  await page.getByRole('button', { name: '刷新后重试' }).click()
  await page.waitForFunction(() => !document.querySelector('.drive-alert'))
  await page.locator('.file-manager-breadcrumbs button').first().click()
  await row('alpha.txt').waitFor()
  assert(
    await row('alpha.txt').evaluate((item) =>
      item.classList.contains('file-manager-row--cut'),
    ),
    'failed paste keeps the cut clipboard',
  )
  await row('folder').dblclick()
  await manager.focus()
  let listing = waitForListing()
  await page.keyboard.press('Control+v')
  await listing
  await row('alpha.txt').waitFor()
  assert.equal(operations.at(-1).action, 'move')
  await page.locator('.file-manager-breadcrumbs button').first().click()
  await row('alpha.txt').waitFor({ state: 'detached' })

  // Copy is repeatable. Move accepts an unlisted deeper/sibling destination.
  await row('b.txt').click()
  await manager.focus()
  await page.keyboard.press('Control+c')
  await row('folder').dblclick()
  await manager.focus()
  listing = waitForListing()
  await page.keyboard.press('Control+v')
  await listing
  await row('b.txt').waitFor()
  await row('deep').dblclick()
  await manager.focus()
  listing = waitForListing()
  await page.keyboard.press('Control+v')
  await listing
  await row('b.txt').waitFor()
  await row('b.txt').click({ button: 'right' })
  await page.getByRole('menuitem', { name: '属性', exact: true }).click()
  await page.locator('.drive-dialog').getByText('text/plain').waitFor()
  await page.locator('.drive-dialog .small-button').click()
  await row('b.txt').click({ button: 'right' })
  await page.getByRole('menuitem', { name: '重命名', exact: true }).click()
  const renameDialog = page.locator('.drive-dialog[open]')
  await renameDialog.locator('input').fill('renamed.txt')
  listing = waitForListing()
  await renameDialog.getByRole('button', { name: '保存', exact: true }).click()
  await listing
  await row('renamed.txt').waitFor()
  await row('renamed.txt').click({ button: 'right' })
  await page.getByRole('menuitem', { name: '移动到…', exact: true }).click()
  const moveDialog = page.locator('.drive-dialog[open]')
  await moveDialog.locator('input[list="drive-move-targets"]').fill('folder')
  await moveDialog.getByRole('button', { name: '移动到…', exact: true }).click()
  await row('renamed.txt').waitFor({ state: 'detached' })
  assert.equal(
    operations.at(-1).destinationPath,
    'folder',
    'typed destination paths are accepted',
  )

  // Download is one bounded batch. Extract, delete and mkdir each emit a
  // concrete operation; deletion is confirmed before the API call.
  await page.locator('.file-manager-breadcrumbs button').first().click()
  await row('b.txt').waitFor()
  await row('b.txt').click()
  await row('c.txt').click({ modifiers: ['Control'] })
  const downloadPromise = page.waitForEvent('download')
  await row('c.txt').click({ button: 'right' })
  await page.getByRole('menuitem', { name: '下载', exact: true }).click()
  const batchDownload = await downloadPromise
  assert.equal(batchDownload.suggestedFilename(), 'drive-files.zip')
  assert.deepEqual(downloads.at(-1).driveEntryIds.length, 2)
  await row('archive.zip').click({ button: 'right' })
  listing = waitForListing()
  await page.getByRole('menuitem', { name: '解压缩', exact: true }).click()
  await listing
  await row('folder').click({ button: 'right' })
  await page.getByRole('menuitem', { name: '删除', exact: true }).click()
  await page
    .locator('.confirm-popover')
    .getByRole('button', { name: '取消', exact: true })
    .click()
  assert.equal(
    operations.at(-1).action,
    'extract',
    'cancelled deletion has no API request',
  )
  await row('folder').click({ button: 'right' })
  await page.getByRole('menuitem', { name: '删除', exact: true }).click()
  listing = waitForListing()
  await page
    .locator('.confirm-popover')
    .getByRole('button', { name: '删除', exact: true })
    .click()
  await listing
  await row('folder').waitFor({ state: 'detached' })
  assert.equal(operations.at(-1).action, 'delete')
  await manager.evaluate((element) =>
    element.dispatchEvent(
      new MouseEvent('contextmenu', { bubbles: true, cancelable: true }),
    ),
  )
  await page.getByRole('menuitem', { name: '新建文件夹', exact: true }).click()
  const mkdirDialog = page.locator('.drive-dialog[open]')
  await mkdirDialog.locator('input').fill('empty')
  listing = waitForListing()
  await mkdirDialog.getByRole('button', { name: '创建', exact: true }).click()
  await listing
  await row('empty').waitFor()

  // The anchored uploader offers direct files/folders, links and plaintext.
  const uploadButton = page.locator('.drive-upload-control > button')
  await uploadButton.click()
  const popover = page.locator('.drive-upload-popover')
  await popover.getByRole('button', { name: /直接上传文件/ }).click()
  await popover
    .locator('input[type=file]')
    .first()
    .setInputFiles([
      {
        name: 'direct-one.txt',
        mimeType: 'text/plain',
        buffer: Buffer.from('direct'),
      },
      {
        name: 'direct-two.txt',
        mimeType: 'text/plain',
        buffer: Buffer.from('direct 2'),
      },
    ])
  holdDirectMultipart = true
  sendReceivingProgress = true
  listing = waitForListing()
  await popover.getByRole('button', { name: '提交', exact: true }).click()
  await directMultipartStarted
  const uploadQueue = page.getByRole('complementary', { name: '后台上传' })
  await uploadQueue.getByText('已接收 512 B / 1.0 KiB').waitFor()
  await uploadQueue.getByText('50%', { exact: true }).waitFor()
  assert.equal(writes.at(-1).type, 'multipart')
  resolveDirectMultipart()
  await listing
  assert.equal(writes.at(-1).type, 'multipart')
  assert.deepEqual(writes.at(-1).relativePaths, [
    'direct-one.txt',
    'direct-two.txt',
  ])
  const queue = page.getByRole('complementary', { name: '后台上传' })
  const submitConflict = async (filename, mode) => {
    uploadConflictMode = mode
    await uploadButton.click()
    await popover.getByRole('button', { name: /输入纯文本/ }).click()
    await popover.locator('input[maxlength="255"]').fill(filename)
    await popover.locator('textarea').fill('conflict fixture')
    const requestCount = writes.length
    const response = waitForApi('/personal/drive/entries', 'POST')
    await popover.getByRole('button', { name: '提交', exact: true }).click()
    const conflictResponse = await response
    assert.deepEqual((await conflictResponse.json()).error?.code, 'drive_upload_conflict')
    await queue.getByText('目标位置已有同名项目，请选择如何处理。').waitFor()
    assert.equal(writes.length, requestCount + 1, 'the upload batch is sent once before resolving a conflict')
  }
  await submitConflict('replace-me.txt', { key: 'replace', directory: false })
  const replaceConflict = queue.locator('li').filter({ hasText: 'replace-me.txt' })
  const replaceResponse = waitForApi('/resolve', 'POST')
  await replaceConflict.getByRole('button', { name: '替换', exact: true }).click()
  await replaceResponse
  await replaceConflict.getByText('已完成', { exact: true }).waitFor()
  assert.equal(uploadResolutions.at(-1).payload.choices[0].action, 'replace')
  assert.equal(uploadResolutions.at(-1).operationId, writes.at(-1).payload.operationId)

  await submitConflict('discard-me.txt', { key: 'discard', directory: true })
  const discardConflict = queue.locator('li').filter({ hasText: 'discard-me.txt' })
  assert.equal(await discardConflict.getByRole('button', { name: '替换', exact: true }).isDisabled(), true)
  const discardResponse = waitForApi('/resolve', 'POST')
  await discardConflict.getByRole('button', { name: '丢弃', exact: true }).click()
  await discardResponse
  await discardConflict.getByText('已完成', { exact: true }).waitFor()
  assert.equal(uploadResolutions.at(-1).payload.choices[0].action, 'discard')

  await submitConflict('rename-me.txt', { key: 'rename', directory: false })
  const renameConflict = queue.locator('li').filter({ hasText: 'rename-me.txt' })
  await renameConflict.getByRole('button', { name: '重命名', exact: true }).click()
  const conflictDialog = page.getByRole('dialog', { name: '解决文件名冲突' })
  const inputs = conflictDialog.locator('input')
  assert.equal(await inputs.count(), 2, 'rename dialog separates existing and incoming names')
  assert.deepEqual(await inputs.evaluateAll((nodes) => nodes.map((node) => node.value)), ['victim.txt', 'rename-me.txt'])
  const resolutionCount = uploadResolutions.length
  await conflictDialog.getByRole('button', { name: '取消', exact: true }).click()
  await conflictDialog.waitFor({ state: 'hidden' })
  assert.equal(uploadResolutions.length, resolutionCount, 'cancel returns without writing')
  await renameConflict.getByRole('button', { name: '重命名', exact: true }).click()
  await inputs.nth(0).fill('kept-old.txt')
  await inputs.nth(1).fill('new-upload.txt')
  const renameResponse = waitForApi('/resolve', 'POST')
  await inputs.nth(1).press('Enter')
  await renameResponse
  assert.deepEqual(uploadResolutions.at(-1).payload.choices[0], {
    index: 0,
    path: 'victim.txt',
    existingId: id(15),
    action: 'rename',
    existingName: 'kept-old.txt',
    incomingName: 'new-upload.txt',
  })
  await renameConflict.getByText('已完成', { exact: true }).waitFor()

  const directStreamIndex = apiTrace.findIndex(
    (item) => item.path.startsWith('/uploads/') && item.path.endsWith('/events'),
  )
  const directPostIndex = apiTrace.findIndex(
    (item) =>
      item.path === '/personal/drive/entries' &&
      item.method === 'POST' &&
      item.query.startsWith('uploadId='),
  )
  assert(directStreamIndex >= 0 && directStreamIndex < directPostIndex)
  await uploadButton.click()
  await popover.getByRole('button', { name: /从链接上传/ }).click()
  await popover.locator('textarea').fill('https://0x0.st/fixture.zip')
  holdLinkImport = true
  await popover.getByRole('button', { name: '提交', exact: true }).click()
  await linkStarted
  const streamIndex = apiTrace.findIndex(
    (item) => item.path.startsWith('/uploads/') && item.path.endsWith('/events'),
  )
  const linkPostIndex = apiTrace.findIndex(
    (item) =>
      item.path === '/personal/drive/entries' &&
      item.method === 'POST' &&
      item.query.startsWith('uploadId='),
  )
  assert(streamIndex >= 0 && streamIndex < linkPostIndex)
  await popover.waitFor({ state: 'detached' })
  await page.getByRole('complementary', { name: '后台上传' }).waitFor()
  listing = waitForListing()
  resolveLinkImport()
  await listing
  assert.deepEqual(writes.at(-1).payload.urls, [
    { url: 'https://0x0.st/fixture.zip' },
  ])
  await uploadButton.click()
  await popover.getByRole('button', { name: /输入纯文本/ }).click()
  await popover.locator('input[maxlength="255"]').fill('notes.txt')
  await popover.locator('textarea').fill('Fixture text')
  listing = waitForListing()
  await popover.getByRole('button', { name: '提交', exact: true }).click()
  await listing
  assert.deepEqual(writes.at(-1).payload.files, [
    {
      name: 'notes.txt',
      content: 'Fixture text',
      contentType: 'text/plain; charset=utf-8',
    },
  ])
  uploadConflictMode = { key: 'batch', directory: false, batch: true }
  await uploadButton.click()
  await popover.getByRole('button', { name: /直接上传文件/ }).click()
  await popover.locator('input[type=file]').first().setInputFiles([
    { name: 'batch-one.txt', mimeType: 'text/plain', buffer: Buffer.from('one') },
    { name: 'batch-two.txt', mimeType: 'text/plain', buffer: Buffer.from('two') },
  ])
  const batchRequestCount = writes.length
  const batchConflictResponse = waitForApi('/personal/drive/entries', 'POST')
  await popover.getByRole('button', { name: '提交', exact: true }).click()
  await batchConflictResponse
  assert.equal(writes.length, batchRequestCount + 1)
  assert.deepEqual(writes.at(-1).relativePaths, ['batch-one.txt', 'batch-two.txt'])
  const batchConflict = queue.locator('li').filter({ hasText: 'batch-one.txt' })
  const batchResolveResponse = waitForApi('/resolve', 'POST')
  const batchListing = waitForListing()
  await batchConflict.getByRole('button', { name: '丢弃', exact: true }).click()
  const batchResolved = await batchResolveResponse
  const batchResult = (await batchResolved.json()).data
  await batchConflict.getByText('已完成', { exact: true }).waitFor()
  await batchListing
  assert.deepEqual(uploadResolutions.at(-1).payload.choices.map(({ action }) => action), ['discard'])
  assert(batchResult.items.some((item) => item.path === 'batch-two.txt'), 'resolving one collision preserves the rest of the original batch')
  assert.equal(writes.length, batchRequestCount + 1, 'resolution does not retransmit the multipart batch')

  // Password-bearing owner requests omit idempotency headers and keep the
  // password in the create body only. The global manager can revoke a pinned
  // share after its source file has been deleted.
  await row('victim.txt').click({ button: 'right' })
  await page
    .getByRole('menuitem', { name: '管理分享链接', exact: true })
    .click()
  let shareDialog = page.locator('.drive-share-dialog[open]')
  await shareDialog.locator('input[type=password]').fill('secret123')
  let shareResponse = waitForApi('/personal/drive/shares', 'POST')
  await shareDialog
    .getByRole('button', { name: '创建分享链接', exact: true })
    .click()
  await shareResponse
  assert.equal(shareCreates.length, 1)
  assert.equal(shareCreates[0].payload.password, 'secret123')
  assert.equal(
    shareCreates[0].headers['idempotency-key'],
    undefined,
    'password create avoids request body replay middleware',
  )
  const storedProtectedUrl = shares[0].url
  const protectedUrl = `${base}${storedProtectedUrl}`
  assert.equal(
    await shareDialog.getByLabel('Share URL').inputValue(),
    protectedUrl,
    'new share display uses the browser origin',
  )
  await shareDialog
    .locator('.drive-share-created')
    .getByRole('button', { name: '复制链接', exact: true })
    .click()
  await page.waitForFunction(
    (expected) =>
      navigator.clipboard.readText().then((value) => value === expected),
    protectedUrl,
  )
  assert(!protectedUrl.includes('secret123'))
  assert(
    await shareDialog.getByText('密码不会保存或再次显示，请妥善保管。').count(),
  )
  await shareDialog
    .getByRole('button', { name: '关闭', exact: true })
    .click()
  await shareDialog.waitFor({ state: 'detached' })
  await row('victim.txt').click({ button: 'right' })
  await page.getByRole('menuitem', { name: '删除', exact: true }).click()
  listing = waitForListing()
  await page
    .locator('.confirm-popover')
    .getByRole('button', { name: '删除', exact: true })
    .click()
  await row('victim.txt').waitFor({ state: 'detached' })
  await listing

  await page.getByRole('button', { name: '管理全部分享', exact: true }).click()
  shareDialog = page.locator('.drive-share-dialog[open]')
  const pinnedDeletedSource = shareDialog
    .locator('.drive-share-list li')
    .filter({ hasText: 'victim.txt' })
  await pinnedDeletedSource.waitFor()
  assert(
    (await pinnedDeletedSource.locator('.drive-share-url').textContent()) ===
      protectedUrl,
    'existing share display uses the browser origin',
  )
  await pinnedDeletedSource
    .getByRole('button', { name: '复制链接', exact: true })
    .click()
  await page.waitForFunction(
    (expected) =>
      navigator.clipboard.readText().then((value) => value === expected),
    protectedUrl,
  )
  await page.evaluate(() => {
    const clipboard = navigator.clipboard
    const clipboardOwnDescriptor = Object.getOwnPropertyDescriptor(
      navigator,
      'clipboard',
    )
    const writeTextDescriptor = Object.getOwnPropertyDescriptor(
      clipboard,
      'writeText',
    )
    const execCommandDescriptor = Object.getOwnPropertyDescriptor(
      document,
      'execCommand',
    )
    window.__clipboardControls = {
      writeText: clipboard.writeText.bind(clipboard),
      readText: clipboard.readText.bind(clipboard),
      clipboardOwnDescriptor,
      writeTextDescriptor,
      execCommandDescriptor,
      selection: null,
    }
    const selectDescriptor = Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      'select',
    )
    window.__clipboardControls.selectDescriptor = selectDescriptor
    const nativeSelect = HTMLTextAreaElement.prototype.select
    HTMLTextAreaElement.prototype.select = function () {
      nativeSelect.call(this)
      window.__clipboardControls.selection = {
        selected: this.value.slice(this.selectionStart, this.selectionEnd),
        inDialog: Boolean(this.closest('.drive-share-dialog[open]')),
      }
    }
  })
  await page.evaluate(async () => {
    await window.__clipboardControls.writeText('stale clipboard sentinel')
    const clipboard = navigator.clipboard
    Object.defineProperty(clipboard, 'writeText', {
      configurable: true,
      value: async () => {
        throw new Error('clipboard permission denied')
      },
    })
  })
  await pinnedDeletedSource
    .getByRole('button', { name: '复制链接', exact: true })
    .click()
  await page.waitForFunction(async (expected) => {
    return (await window.__clipboardControls.readText()) === expected
  }, protectedUrl)
  assert.deepEqual(
    await page.evaluate(() => window.__clipboardControls.selection),
    {
      selected: protectedUrl,
      inDialog: true,
    },
  )
  await page.evaluate(async () => {
    await window.__clipboardControls.writeText('missing-api sentinel')
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      get: () => undefined,
    })
  })
  await pinnedDeletedSource
    .getByRole('button', { name: '复制链接', exact: true })
    .click()
  await page.waitForFunction(async (expected) => {
    return (await window.__clipboardControls.readText()) === expected
  }, protectedUrl)
  await page.evaluate(() => {
    document.execCommand = () => false
  })
  await pinnedDeletedSource
    .getByRole('button', { name: '复制链接', exact: true })
    .click()
  await shareDialog.getByRole('alert').waitFor()
  assert.match(
    await shareDialog.getByRole('alert').textContent(),
    /无法访问剪贴板/,
  )
  await page.evaluate(() => {
    delete document.execCommand
  })
  await page.evaluate(() => {
    const controls = window.__clipboardControls
    if (controls.clipboardOwnDescriptor) {
      Object.defineProperty(
        navigator,
        'clipboard',
        controls.clipboardOwnDescriptor,
      )
    } else {
      delete navigator.clipboard
    }
    if (controls.writeTextDescriptor) {
      Object.defineProperty(
        navigator.clipboard,
        'writeText',
        controls.writeTextDescriptor,
      )
    } else {
      delete navigator.clipboard.writeText
    }
    if (controls.execCommandDescriptor) {
      Object.defineProperty(
        document,
        'execCommand',
        controls.execCommandDescriptor,
      )
    }
    if (controls.selectDescriptor) {
      Object.defineProperty(
        HTMLTextAreaElement.prototype,
        'select',
        controls.selectDescriptor,
      )
    }
  })
  await pinnedDeletedSource
    .getByRole('button', { name: '复制链接', exact: true })
    .click()
  await shareDialog.getByRole('alert').waitFor({ state: 'detached' })
  await page.evaluate(() => delete window.__clipboardControls)
  assert(
    await pinnedDeletedSource.count(),
    'a pinned share remains visible after its source is deleted',
  )
  await shareDialog.locator('.small-button').click()

  // Before/after snapshots and operation logs use distinct paged endpoints.
  await page.getByRole('button', { name: '云盘操作历史', exact: true }).click()
  const historyDialog = page.locator('.file-history-dialog')
  await historyDialog
    .locator('.history-layout nav button')
    .filter({ hasText: '删除' })
    .first()
    .click()
  await page.getByRole('button', { name: '操作前', exact: true }).waitFor()
  const historyManager = historyDialog.locator('.file-manager')
  const historicalVictim = historyManager.locator(
    '[data-entry-path="victim.txt"]',
  )
  await historicalVictim.waitFor()
  await page.getByRole('button', { name: '操作后', exact: true }).click()
  await historicalVictim.waitFor({ state: 'detached' })
  await page.getByRole('button', { name: '操作前', exact: true }).click()
  await historicalVictim.waitFor()
  await page.getByRole('button', { name: '操作日志', exact: true }).click()
  await historyDialog.locator('.file-changes').getByText('victim.txt').waitFor()
  assert(
    apiTrace.some((item) =>
      item.path.endsWith(`/history/${history.at(0)?.id}/changes`) &&
      item.query.includes('page=1') && item.query.includes('pageSize=50'),
    ),
    'operation logs are loaded from the paginated changes endpoint',
  )
  await page.getByRole('button', { name: '操作前', exact: true }).click()
  await historicalVictim.waitFor()
  await historicalVictim.click({ button: 'right' })
  await page.getByRole('menuitem', { name: '恢复所选文件', exact: true }).click()
  const restoreDialog = page.locator('.confirm-popover')
  listing = waitForListing()
  assert(
    await restoreDialog.evaluate((node) =>
      Boolean(node.closest('dialog.file-history-dialog[open]')),
    ),
    'restore confirmation stays inside the native history dialog',
  )
  await restoreDialog
    .getByRole('button', { name: '恢复所选文件', exact: true })
    .click()
  await listing
  await row('victim.txt').waitFor()
  assert.equal(restoreRequests.at(-1).payload.source, 'before')
  assert.deepEqual(restoreRequests.at(-1).payload.entryIds, [id(15)])

  // Anonymous share metadata and downloads carry no bearer token. Password is
  // submitted in JSON body; an unprotected link sends an empty JSON body.
  await page.evaluate(() => localStorage.removeItem('oj.accessToken'))
  await page.goto(protectedUrl)
  await page.getByLabel('访问密码').fill('bad-password')
  await page.getByRole('button', { name: '下载文件', exact: true }).click()
  await page.getByRole('alert').waitFor()
  await page.getByLabel('访问密码').fill('secret123')
  const protectedDownloadPromise = page.waitForEvent('download')
  await page.getByRole('button', { name: '下载文件', exact: true }).click()
  assert.equal(
    (await protectedDownloadPromise).suggestedFilename(),
    'shared-fixture.zip',
  )
  assert.deepEqual(shareDownloads.at(-1).payload, { password: 'secret123' })
  assert(
    publicRequests.every((item) => !item.headers.authorization),
    'public requests carry no bearer token',
  )

  // Global share management remains available without the source selected.
  await page.evaluate(
    (value) => localStorage.setItem('oj.accessToken', value),
    token,
  )
  await page.goto(`${base}/workspace`)
  await page.getByRole('button', { name: '管理全部分享', exact: true }).click()
  shareDialog = page.locator('.drive-share-dialog[open]')
  const pinnedRow = shareDialog
    .locator('.drive-share-list li')
    .filter({ hasText: 'victim.txt' })
  await pinnedRow
    .getByRole('button', { name: '复制链接', exact: true })
    .click()
  const toast = page
    .locator('.notification-success')
    .filter({ hasText: '分享链接已复制' })
    .last()
  await toast.waitFor()
  const waitForSettledToast = () => page.waitForFunction(() => {
    const toast = document.querySelector('.notification-success')
    if (!toast) return false
    const style = getComputedStyle(toast)
    const settledTransform = style.transform === 'none' || style.transform === 'matrix(1, 0, 0, 1, 0, 0)'
    return style.opacity === '1' && settledTransform && !toast.classList.contains('notice-enter-active')
  })
  const assertToastForeground = async (label) => {
    const hit = await toast.evaluate((element) => {
      const rect = element.getBoundingClientRect()
      const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2)
      const ancestors = []
      for (let node = element; node instanceof HTMLElement; node = node.parentElement) {
        const style = getComputedStyle(node)
        ancestors.push({ tag: node.tagName, className: node.className, opacity: Number(style.opacity), filter: style.filter })
      }
      return {
        contains: Boolean(hit && element.contains(hit)),
        hit: hit?.outerHTML.slice(0, 300),
        ancestors,
        dialogs: [...document.querySelectorAll('dialog[open]')].map((item) => item.className),
      }
    })
    assert.equal(
      hit.contains,
      true,
      `notification should receive pointer hits ${label}: ${JSON.stringify(hit)}`,
    )
    assert(hit.ancestors.every((item) => item.opacity >= 0.999), `notification should not be dimmed ${label}: ${JSON.stringify(hit.ancestors)}`)
    assert(hit.ancestors.every((item) => !/blur\(/i.test(item.filter)), `notification should not be blurred ${label}: ${JSON.stringify(hit.ancestors)}`)
  }
  await waitForSettledToast()
  await assertToastForeground('above the share dialog')
  await page.screenshot({ path: '/tmp/hsoj-toast-share-viewport.png', animations: 'disabled' })
  await pinnedRow.getByRole('button', { name: '撤销', exact: true }).click()
  await page.locator('.confirm-popover').waitFor()
  await waitForSettledToast()
  await assertToastForeground('above a nested confirmation dialog')
  await page.screenshot({ path: '/tmp/hsoj-toast-confirm-viewport.png', animations: 'disabled' })
  await toast.getByRole('button', { name: '关闭消息', exact: true }).click()
  await page.locator('.confirm-popover').waitFor({ state: 'detached' })
  assert.equal(shares[0].revoked, false, 'dismissing the toast closes the confirmation without revoking')
  let patchShare = waitForApi(`/personal/drive/shares/${shares[0].id}`, 'PATCH')
  await pinnedRow.getByRole('button', { name: '撤销', exact: true }).click()
  await page
    .locator('.confirm-popover')
    .getByRole('button', { name: '撤销', exact: true })
    .click()
  await patchShare
  assert.equal(
    shares[0].revoked,
    true,
    'deleted source does not remove its revocable pinned share',
  )
  patchShare = waitForApi(`/personal/drive/shares/${shares[0].id}`, 'PATCH')
  await pinnedRow.getByRole('button', { name: '重新启用', exact: true }).click()
  await page
    .locator('.confirm-popover')
    .getByRole('button', { name: '重新启用', exact: true })
    .click()
  await patchShare
  assert.equal(shares[0].revoked, false, 'share state can be re-enabled')
  await shareDialog
    .getByRole('button', { name: '关闭', exact: true })
    .click()
    .catch(() => {})

  // Also exercise a no-password share and its guest download body.
  await row('b.txt').click({ button: 'right' })
  await page
    .getByRole('menuitem', { name: '管理分享链接', exact: true })
    .click()
  shareDialog = page.locator('.drive-share-dialog[open]')
  shareResponse = waitForApi('/personal/drive/shares', 'POST')
  await shareDialog
    .getByRole('button', { name: '创建分享链接', exact: true })
    .click()
  await shareResponse
  assert.equal(shareCreates.length, 2)
  const openUrl = `${base}${shares.find((item) => !item.passwordRequired).url}`
  assert.deepEqual(shareCreates[1].payload, { entryIds: [id(13)] })
  await page.evaluate(() => localStorage.removeItem('oj.accessToken'))
  await page.goto(openUrl)
  assert.equal(await page.locator('input[type=password]').count(), 0)
  const openDownloadPromise = page.waitForEvent('download')
  await page.getByRole('button', { name: '下载文件', exact: true }).click()
  assert.equal(
    (await openDownloadPromise).suggestedFilename(),
    'shared-fixture.zip',
  )
  assert.deepEqual(shareDownloads.at(-1).payload, {})

  // Theme variables and narrow layout keep the compact manager usable.
  await page.goto(`${base}/workspace`)
  await manager.locator('.file-manager-row[data-entry-id]').first().waitFor()
  const waitForRenderedTheme = (theme) =>
    page.waitForFunction((expectedTheme) => {
      const root = document.documentElement
      const rootStyle = getComputedStyle(root)
      const bodyStyle = getComputedStyle(document.body)
      const appShell = document.querySelector('.app-shell')
      if (!appShell) return false
      const shellStyle = getComputedStyle(appShell)
      const expected =
        expectedTheme === 'dark'
          ? {
              surface: '#171f2e',
              bodyText: 'rgb(229, 237, 248)',
              shellBackground: 'rgb(18, 18, 20)',
              shellText: 'rgb(243, 244, 246)',
            }
          : {
              surface: '#ffffff',
              bodyText: 'rgb(23, 32, 51)',
              shellBackground: 'rgb(249, 250, 251)',
              shellText: 'rgb(17, 24, 39)',
            }
      return (
        root.dataset.theme === expectedTheme &&
        rootStyle.getPropertyValue('--surface').trim() === expected.surface &&
        bodyStyle.color === expected.bodyText &&
        shellStyle.backgroundColor === expected.shellBackground &&
        shellStyle.color === expected.shellText
      )
    }, theme)
  await waitForRenderedTheme('light')
  await page.screenshot({
    path: '/tmp/hsoj-personal-drive-desktop-light.png',
    fullPage: true,
    animations: 'disabled',
  })
  const themeToggle = page.getByRole('button', { name: '切换明暗主题' })
  await themeToggle.click()
  await waitForRenderedTheme('dark')
  await page.screenshot({
    path: '/tmp/hsoj-personal-drive-desktop-dark.png',
    fullPage: true,
    animations: 'disabled',
  })
  await themeToggle.click()
  await page.waitForFunction(
    () => localStorage.getItem('oj.theme') === 'system',
  )
  await themeToggle.click()
  await waitForRenderedTheme('light')
  await page.setViewportSize({ width: 390, height: 844 })
  await manager.locator('.file-manager-row[data-entry-id]').first().waitFor()
  assert((await manager.boundingBox()).width <= 390)
  await page.screenshot({
    path: '/tmp/hsoj-personal-drive-mobile.png',
    fullPage: true,
    animations: 'disabled',
  })
  assert.deepEqual(errors, [])
  console.log(
    'Personal drive manager, uploads, clipboard, operations, grouped history restore, shares and public downloads passed',
  )
} catch (error) {
  console.error({
    url: activePage?.url(),
    body: await activePage
      ?.locator('body')
      .innerText()
      .catch(() => ''),
    errors,
    operations,
    apiTrace: apiTrace.slice(-20),
  })
  throw error
} finally {
  await browser.close()
}
