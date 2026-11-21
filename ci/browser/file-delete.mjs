// Batch deletion regression: local browser and fixture responses only.
import { chromium } from 'playwright'
import assert from 'node:assert/strict'

const base = process.env.SMOKE_URL
assert(base)
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const user = {
  id: id(1),
  email: 'delete@example.com',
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
      title: 'Delete fixture',
      statementMode: 'markdown',
      statement: 'Fixture',
    },
  ],
}
let files = [
  '1.in',
  '2.in',
  '3.in',
  '4.in',
  ...Array.from({ length: 78 }, (_, n) => `目录/${n}.in`),
  '目录/nested/.keep',
  '目录/nested/data.out',
].map((path, n) => ({
  id: id(n + 20),
  path,
  size: 1,
  createdAt: new Date().toISOString(),
}))
const operations = []
const deletedPathCounts = []
const operationCaptchas = []
let fileLists = 0
let editorVersion = 1
let failNext = false
let holdNext = false
let release
const apiRequests = []
const errors = []
const browser = await chromium.launch({ headless: true })
let activePage
try {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 1100 },
  })
  await context.addInitScript((token) => {
    localStorage.setItem('oj.accessToken', token)
    localStorage.setItem('oj.locale', 'zh-CN')
    window.__captchaCalls = []
    window.grecaptcha = {
      ready: (callback) => callback(),
      execute: async (_key, { action }) => {
        window.__captchaCalls.push(action)
        return `v3-${action}-${window.__captchaCalls.length}`
      },
      render: () => 1,
      reset: () => {},
    }
  }, token)
  await context.route('https://www.recaptcha.net/recaptcha/api.js*', (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      body: 'window.__hsojRecaptchaOnload()',
    }),
  )
  await context.route(/\/api\//, async (route) => {
    const request = route.request()
    const pathname = new URL(request.url()).pathname
    if (!pathname.startsWith('/api/')) return route.continue()
    const path = pathname.replace(/^\/api/, '').replace(/\/editor$/, '')
    const method = request.method()
    apiRequests.push({ path, method })
    assert.notEqual(
      method,
      'DELETE',
      'the UI must never fall back to individual DELETE requests',
    )
    let data = { items: [] }
    let headers = {}
    if (path === '/auth/me') data = user
    else if (path === '/auth/refresh') data = { user, accessToken: token }
    else if (path === '/auth/recaptcha-policy')
      data = {
        deploymentEnabled: true,
        revision: { revisionNo: 1, enabled: { problem_files: true } },
        catalog: [
          {
            operationId: 'problem_files',
            family: 'files',
            method: 'POST',
            path: '/problems/{slug}/files/operations',
            captcha: { action: 'problem_write', version: 3, defaultEnabled: true, availability: 'enabled' },
          },
        ],
      }
    else if (path.startsWith('/auth/recaptcha/')) {
      assert.equal(path, '/auth/recaptcha/read')
      assert.equal(method, 'POST')
      data = { proof: 'proof-read', expiresIn: 60 }
    }
    else if (path === '/problems/catalog/banks') data = { items: [bank] }
    else if (path === '/problems/catalog/types')
      data = {
        items: [
          { code: 'traditional', displayName: 'Traditional', isEnabled: true },
        ],
      }
    else if (path === '/problems/delete-fixture')
      data = {
        id: id(4),
        slug: 'delete-fixture',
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
    else if (path === '/problems/delete-fixture/editor/testdata')
      data = {
        version: 1,
        typeCode: 'traditional',
        groups: [],
        subtaskMode: false,
      }
    else if (path === '/problems/delete-fixture/files' && method === 'GET') {
      fileLists++
      data = { items: files }
    } else if (
      path === '/problems/delete-fixture/files/operations' &&
      method === 'POST'
    ) {
      const payload = request.postDataJSON()
      operations.push(payload)
      operationCaptchas.push(request.headers()['x-recaptcha-token'])
      assert.equal(request.headers()['if-match'], `"${editorVersion}"`)
      if (holdNext) {
        holdNext = false
        await new Promise((resolve) => {
          release = resolve
        })
      }
      if (failNext) {
        failNext = false
        return route.fulfill({
          status: 409,
          contentType: 'application/json',
          body: JSON.stringify({
            error: {
              code: 'file_in_use',
              details: {
                files: {
                  [payload.entryIds[0]]: [
                    { source: 'draft', group: 'G', caseNo: 1, role: 'input' },
                  ],
                },
              },
            },
          }),
        })
      }
      assert.equal(payload.action, 'delete')
      const removedFiles = files.filter((file) =>
        payload.entryIds.some((entryId) => {
          if (entryId.startsWith('dir:'))
            return file.path.startsWith(`${entryId.slice(4)}/`)
          return file.id === entryId
        }),
      )
      files = files.filter(
        (file) =>
          !payload.entryIds.some((entryId) => {
            if (entryId.startsWith('dir:'))
              return file.path.startsWith(`${entryId.slice(4)}/`)
            return file.id === entryId
          }),
      )
      deletedPathCounts.push(removedFiles.length)
      data = { items: files, deleted: true, count: removedFiles.length }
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
  page.setDefaultTimeout(12_000)
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto(`${base}/problems/delete-fixture/edit`)
  await page.locator('.editor-tabs [role=tab]').nth(2).click()
  const panel = page.locator('.problem-files-panel')
  const row = (path) => panel.locator(`[data-file-path="${path}"]`)
  const dialog = page.getByRole('dialog', { name: '删除', exact: true })
  const confirm = () =>
    dialog.getByRole('button', { name: '删除', exact: true }).click()
  const directoryFiles = files.filter((file) => file.path.startsWith('目录/'))
  assert.equal(
    directoryFiles.length,
    80,
    'folder fixture contains 80 manifest entries including .keep',
  )
  await row('目录').click({ button: 'right' })
  await page.getByRole('menuitem', { name: '删除目录（含全部内容）' }).click()
  assert(
    (await dialog.innerText()).includes('79'),
    'confirmation counts the 79 visible files; .keep is a folder marker',
  )
  await dialog.getByRole('button', { name: '取消', exact: true }).click()
  assert.equal(operations.length, 0, 'cancel must not execute any request')
  await row('目录').click({ button: 'right' })
  await page.getByRole('menuitem', { name: '删除目录（含全部内容）' }).click()
  holdNext = true
  const folderRequest = page.waitForRequest(
    (request) =>
      request.method() === 'POST' &&
      new URL(request.url()).pathname ===
        '/api/problems/delete-fixture/files/operations',
  )
  await confirm()
  await folderRequest
  await panel.locator('.file-manager--busy').waitFor()
  assert.equal(
    operations.length,
    1,
    'deleting an 80-entry folder uses one atomic operation request',
  )
  assert.equal(operations[0].action, 'delete')
  assert.deepEqual(
    operations[0].entryIds,
    ['dir:目录'],
    'the request selects the directory root once',
  )
  release()
  await row('目录').waitFor({ state: 'detached' })
  assert.equal(
    deletedPathCounts[0],
    80,
    'the single operation removes all nested manifest entries',
  )
  assert.equal(
    fileLists,
    2,
    'a successful operation reloads the current problem file list',
  )
  assert.equal(
    operations.length,
    1,
    'one folder requires one operation request',
  )
  if (process.env.BROWSER_RECAPTCHA_SITE_KEY) {
    assert.equal(
      await page.evaluate(
        () =>
          window.__captchaCalls.filter((action) => action === 'problem_write')
            .length,
      ),
      1,
      'the 80-entry folder operation consumes one CAPTCHA token',
    )
  }

  await row('1.in').click()
  await row('3.in').click({ modifiers: ['Shift'] })
  await panel.locator('.file-manager-breadcrumbs').click({ button: 'right' })
  await page.getByRole('menuitem', { name: /删除所选/ }).click()
  assert((await dialog.innerText()).includes('3'))
  failNext = true
  await confirm()
  await page.getByText(/整批未删除/).waitFor()
  assert.equal(files.length, 4)
  assert.equal(
    await panel.locator('.file-manager-row--selected').count(),
    3,
    'failure retains the entire selection',
  )
  assert.equal(operations.length, 2)
  await panel.locator('.file-manager-breadcrumbs').click({ button: 'right' })
  await page.getByRole('menuitem', { name: /删除所选/ }).click()
  const retryRequest = page.waitForRequest(
    (request) =>
      request.method() === 'POST' &&
      new URL(request.url()).pathname ===
        '/api/problems/delete-fixture/files/operations',
  )
  await confirm()
  await retryRequest
  await row('1.in').waitFor({ state: 'detached' })
  assert.equal(operations.length, 3, 'retry sends one atomic operation again')
  assert.equal(operations[2].entryIds.length, 3)
  assert.deepEqual(
    new Set(operations[2].entryIds),
    new Set([id(20), id(21), id(22)]),
  )
  assert.equal(
    deletedPathCounts[1],
    3,
    'retry removes the complete selected batch',
  )
  await row('4.in').click({ button: 'right' })
  await page.getByRole('menuitem', { name: '删除', exact: true }).click()
  const finalFileList = page.waitForResponse(
    (response) =>
      response.request().method() === 'GET' &&
      new URL(response.url()).pathname === '/api/problems/delete-fixture/files',
  )
  await confirm()
  await finalFileList
  await row('4.in').waitFor({ state: 'detached' })
  assert.equal(
    operations.length,
    4,
    'single-file delete still uses the same operation API',
  )
  assert.equal(operations[3].entryIds.length, 1)
  assert.equal(operations[3].entryIds[0], id(23))
  assert.equal(deletedPathCounts[2], 1)
  assert.equal(fileLists, 4)
  if (process.env.BROWSER_RECAPTCHA_SITE_KEY) {
    assert.equal(operationCaptchas.length, 4)
    assert(
      operationCaptchas.every((value) =>
        value?.startsWith('v3-problem_write-'),
      ),
    )
    assert.equal(
      new Set(operationCaptchas).size,
      4,
      'each operation receives one fresh CAPTCHA token',
    )
    assert.equal(
      await page.evaluate(
        () =>
          window.__captchaCalls.filter((action) => action === 'problem_write')
            .length,
      ),
      4,
    )
  }

  assert.deepEqual(errors, [])
  console.log(
    'Problem file deletion passed: 80-entry directory operation, selection, confirmation, retry and single-request batches.',
  )
} catch (error) {
  console.error(
    'Fixture page:',
    activePage?.url(),
    (await activePage?.locator('body').innerText())?.slice(0, 2000),
  )
  console.error('Page errors:', errors, 'API requests:', apiRequests)
  throw error
} finally {
  release?.()
  await browser.close()
}
