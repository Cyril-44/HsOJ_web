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
  revisionNo: 30 - n,
  firstRevision: 30 - n,
  operationId: id(300 + n),
  action: n === 0 ? 'files_delete' : 'files_upload',
  fileCount: 80,
  reason: `Batch ${n + 1}`,
  createdAt: new Date().toISOString(),
}))
const head = 4
const writes = []
const reads = []
const errors = []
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
    if (method === 'GET')
      reads.push({ path, source: url.searchParams.get('source') })
    let data = { items: [] }
    if (path === '/auth/me') data = user
    else if (path === '/auth/refresh') data = { user, accessToken: token }
    else if (path === '/problem-banks') data = { items: [bank] }
    else if (path === '/problem-types')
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
    else if (path === '/problems/history-fixture/files') data = { items: [] }
    else if (path === '/problems/history-fixture/history') {
      const page = Number(url.searchParams.get('page') || 1)
      assert.equal(url.searchParams.get('kind'), 'files')
      data = {
        items: entries.slice((page - 1) * 20, page * 20),
        total: entries.length,
        page,
        pageSize: 20,
      }
    } else if (/\/history\/[^/]+\/files$/.test(path)) {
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
      /\/history\/[^/]+\/files\/restore$/.test(path)
    ) {
      const body = request.postDataJSON()
      assert.deepEqual(body.paths, ['cases/deleted.in'])
      assert.equal(body.source, 'before')
      assert.match(body.reason, /快照/)
      assert.equal(request.headers()['if-match'], '"4"')
      writes.push({ path, body })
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
    await page.locator('.editor-tabs [role=tab]').nth(2).click()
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
  assert.equal(await dialog.locator('.file-changes li').count(), 1)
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

  await dialog.getByRole('button', { name: '操作前快照', exact: true }).click()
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
  await dialog.locator('.file-manager-row[data-entry-path="cases"]').dblclick()
  const deletedRow = dialog.locator(
    '.file-manager-row[data-entry-path="cases/deleted.in"]',
  )
  await deletedRow.waitFor()
  await deletedRow.click()
  const restore = dialog.getByRole('button', {
    name: '恢复所选（1）',
    exact: true,
  })
  assert.equal(await restore.isDisabled(), false)
  await restore.click()
  const confirm = page.locator('dialog.confirm-dialog[open]')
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
  assert.deepEqual(errors, [])
  console.log(
    'Paged whole-problem history, before/after browsing, selected restore and mobile modal passed',
  )
} finally {
  await browser.close()
}
