// Local API fixtures only: exercises saved paste history without production writes.
import assert from 'node:assert/strict'
import { chromium } from 'playwright'

const base = process.env.SMOKE_URL
assert(base)
const id = (number) => `00000000-0000-4000-8000-${String(number).padStart(12, '0')}`
const owner = { id: id(1), displayName: 'Owner', role: 'user', isActive: true }
const viewer = { id: id(2), displayName: 'Viewer', role: 'user', isActive: true }
const now = '2026-11-04T08:00:00Z'
const makePaste = (pasteId, version, body, isPublic = false) => ({
  id: pasteId,
  ownerId: owner.id,
  version,
  body,
  isPublic,
  createdAt: now,
  updatedAt: now,
})
const neverEditedId = id(40)
const pagedId = id(41)
let neverEdited = makePaste(neverEditedId, 1, '# Never edited\n\nInitial revision body')
let revisions = [structuredClone(neverEdited)]
const pagedPaste = makePaste(pagedId, 21, '# Paged fixture\n\nCurrent revision', true)
const pagedRevisions = Array.from({ length: 21 }, (_, index) => {
  const version = 21 - index
  return makePaste(
    pagedId,
    version,
    version === 21 ? pagedPaste.body : `# Fixture revision ${version}`,
    true,
  )
})
const writes = []
const deferred = () => {
  let resolve
  const promise = new Promise((done) => { resolve = done })
  return { promise, resolve }
}
const initialDetailGate = deferred()
const firstHistoryGate = deferred()
const pageTwoGate = deferred()
const versionGates = new Map()
let initialDetailStarted = deferred()
let firstHistoryStarted = deferred()
let pageTwoStarted = deferred()
let holdInitialDetail = true
let holdFirstHistory = true
let holdPageTwo = true
let failPageTwoOnce = true
let failVersionTwoOnce = false

const tokenFor = (user) => `header.${Buffer.from(JSON.stringify({ sub: user.id, exp: 1999999999 })).toString('base64url')}.signature`
const actorFor = (request) => {
  const raw = request.headers().authorization?.replace(/^Bearer\s+/i, '')?.split('.')[1]
  if (!raw) return owner
  try {
    return JSON.parse(Buffer.from(raw, 'base64url').toString()).sub === viewer.id ? viewer : owner
  } catch {
    return owner
  }
}
const failure = (status, code) => ({
  status,
  contentType: 'application/json',
  body: JSON.stringify({ error: { code, message: code } }),
})
const json = (data) => ({
  contentType: 'application/json',
  body: JSON.stringify({ data }),
})

const browser = await chromium.launch({ headless: true })
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
  await context.addInitScript((token) => {
    localStorage.setItem('oj.accessToken', token)
    localStorage.setItem('oj.locale', 'zh-CN')
    localStorage.setItem('oj.theme', 'dark')
  }, tokenFor(owner))
  await context.route(/\/api\//, async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    if (!url.pathname.startsWith('/api/')) return route.continue()
    const path = url.pathname.slice(4)
    const method = request.method()
    const actor = actorFor(request)
    let data = { items: [], total: 0, page: 1, pageSize: 20 }

    if (path === '/auth/me') data = actor
    else if (path === '/security/recaptcha-policy') data = { deploymentEnabled: false, groups: [], revision: { revisionNo: 1, enabled: {} }, catalog: [] }
    else if (path === '/domains/0') data = { id: '0', kind: 'global', name: 'HsOJ' }
    else if (path === '/domains/0/me') data = { domainId: '0', isMember: true, role: 'member', allowPermissions: [], denyPermissions: [] }
    else if (path === `/pastes/${neverEditedId}` && method === 'GET') {
      if (actor.id !== owner.id && !neverEdited.isPublic) return route.fulfill(failure(404, 'not_found'))
      if (holdInitialDetail) {
        holdInitialDetail = false
        initialDetailStarted.resolve()
        await initialDetailGate.promise
      }
      data = neverEdited
    } else if (path === `/pastes/${neverEditedId}/history` && method === 'GET') {
      if (holdFirstHistory) {
        holdFirstHistory = false
        firstHistoryStarted.resolve()
        await firstHistoryGate.promise
      }
      if (actor.id !== owner.id && !neverEdited.isPublic) return route.fulfill(failure(404, 'not_found'))
      const visible = actor.id === owner.id ? revisions : revisions.filter((item) => item.isPublic)
      data = { items: [...visible].reverse(), total: visible.length, page: 1, pageSize: 20 }
    } else if (path.startsWith(`/pastes/${neverEditedId}/history/`) && method === 'GET') {
      const version = Number(path.split('/').at(-1))
      const item = revisions.find((revision) => revision.version === version)
      if (actor.id !== owner.id && (!neverEdited.isPublic || !item?.isPublic)) return route.fulfill(failure(404, 'not_found'))
      if (versionGates.has(version)) await versionGates.get(version).promise
      if (version === 2 && failVersionTwoOnce) {
        failVersionTwoOnce = false
        return route.fulfill(failure(503, 'fixture_preview_failed'))
      }
      if (!item) return route.fulfill(failure(404, 'not_found'))
      data = item
    } else if (path === `/pastes/${neverEditedId}` && method === 'PATCH') {
      if (actor.id !== owner.id) return route.fulfill(failure(403, 'forbidden'))
      const input = request.postDataJSON()
      assert.equal(input.expectedVersion, neverEdited.version)
      writes.push({ path, input })
      const source = input.restoreVersion
        ? revisions.find((item) => item.version === input.restoreVersion)
        : input
      neverEdited = makePaste(
        neverEditedId,
        neverEdited.version + 1,
        source.body,
        input.restoreVersion ? neverEdited.isPublic : Boolean(input.isPublic),
      )
      revisions.push(structuredClone(neverEdited))
      data = neverEdited
    } else if (path === `/pastes/${pagedId}` && method === 'GET') data = pagedPaste
    else if (path === `/pastes/${pagedId}/history` && method === 'GET') {
      const page = Number(url.searchParams.get('page') || 1)
      if (page === 2 && holdPageTwo) {
        holdPageTwo = false
        pageTwoStarted.resolve()
        await pageTwoGate.promise
      }
      if (page === 2 && failPageTwoOnce) {
        failPageTwoOnce = false
        return route.fulfill(failure(503, 'fixture_history_page_failed'))
      }
      data = {
        items: pagedRevisions.slice((page - 1) * 20, page * 20),
        total: pagedRevisions.length,
        page,
        pageSize: 20,
      }
    } else if (path.startsWith(`/pastes/${pagedId}/history/`) && method === 'GET') {
      data = pagedRevisions.find((item) => item.version === Number(path.split('/').at(-1)))
    } else if (path === '/pastes' && method === 'GET') data = { items: [], total: 0, page: 1, pageSize: 30 }

    await route.fulfill(json(data))
  })

  const page = await context.newPage()
  page.setDefaultTimeout(15000)
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto(`${base}/pastebin/${neverEditedId}`)
  await initialDetailStarted.promise
  await page.locator('.detail-loading-mask').waitFor({ state: 'visible' })
  assert.match(await page.locator('.detail-loading-mask').innerText(), /加载中/)
  initialDetailGate.resolve()
  await page.locator('.paste-body h1').getByText('Never edited', { exact: true }).waitFor()
  assert.equal(await page.locator('.page-heading .muted').innerText(), 'v1')

  const historyButton = page.getByRole('button', { name: '历史记录', exact: true })
  await historyButton.click()
  assert.equal(await historyButton.getAttribute('aria-pressed'), 'true')
  await firstHistoryStarted.promise
  const initialHistoryMask = page.locator('.paste-history .pane-loading-mask')
  await initialHistoryMask.waitFor({ state: 'visible' })
  const initialHistoryMaskSize = await initialHistoryMask.evaluate((element) => {
    const rect = element.getBoundingClientRect()
    return { width: rect.width, height: rect.height }
  })
  assert(initialHistoryMaskSize.width >= 220 && initialHistoryMaskSize.height >= 80, 'the loading mask must have a usable pane to cover')
  firstHistoryGate.resolve()
  await page.locator('.history-row').waitFor()
  assert.equal(await page.locator('.history-row').count(), 1, 'an untouched paste must expose its initial revision')
  assert.match(await page.locator('.history-row').first().innerText(), /#1/)
  await page.locator('.history-row').click()
  await page.locator('.preview-heading').getByText('历史记录 #1', { exact: true }).waitFor()
  assert.match(await page.locator('.paste-body').innerText(), /Initial revision body/)
  assert.equal(writes.length, 0, 'opening and previewing history must not save a paste')
  await page.locator('.detail-loading-mask').waitFor({ state: 'detached' })
  await page.locator('.paste-history .pane-loading-mask').waitFor({ state: 'detached' })
  await page.locator('.paste-body .pane-loading-mask').waitFor({ state: 'detached' })
  await page.screenshot({ path: '/tmp/hsoj-paste-history-dark.png', fullPage: true })
  await page.locator('.preview-heading').getByRole('button', { name: '关闭', exact: true }).click()
  await page.locator('.preview-heading').waitFor({ state: 'detached' })
  assert.equal(await page.locator('.cm-content').count(), 0, 'closing a preview from read-only state must not enter edit mode')
  await page.locator('.paste-body h1').getByText('Never edited', { exact: true }).waitFor()
  await page.locator('.history-row').click()
  await page.locator('.preview-heading').getByText('历史记录 #1', { exact: true }).waitFor()

  await page.getByRole('button', { name: '编辑', exact: true }).click()
  const editor = page.locator('.cm-content')
  await editor.waitFor()
  await editor.fill('# Unsaved owner draft\n\nKeep this draft')
  await page.locator('.history-row').click()
  await page.locator('.preview-heading').getByText('历史记录 #1', { exact: true }).waitFor()
  await page.locator('.preview-heading').getByRole('button', { name: '关闭', exact: true }).click()
  await page.locator('.cm-content').waitFor()
  assert.match(await page.locator('.cm-content').innerText(), /Unsaved owner draft/)
  await page.getByRole('button', { name: '取消', exact: true }).click()
  await page.locator('.paste-body h1').getByText('Never edited', { exact: true }).waitFor()
  assert.equal(writes.length, 0, 'cancelling an edit after preview must leave stored history untouched')

  await page.getByRole('button', { name: '编辑', exact: true }).click()
  await page.locator('.cm-content').fill('# Published revision\n\nNew public body')
  await page.getByRole('switch').click()
  await page.locator('.paste-edit-actions').getByRole('button', { name: '保存', exact: true }).click()
  await page.locator('.page-heading .muted').getByText('v2', { exact: true }).waitFor()
  assert.equal(neverEdited.version, 2)
  assert.equal(neverEdited.isPublic, true)

  await page.locator('.history-row').filter({ hasText: '#2' }).waitFor()
  failVersionTwoOnce = true
  await page.locator('.history-row').filter({ hasText: '#2' }).click()
  const previewFailure = page.locator('.pane-error-mask')
  await previewFailure.waitFor()
  assert.match(await previewFailure.innerText(), /fixture_preview_failed/)
  await previewFailure.getByRole('button', { name: '重试', exact: true }).click()
  await page.locator('.preview-heading').getByText('历史记录 #2', { exact: true }).waitFor()

  const oldVersionGate = deferred()
  const latestVersionGate = deferred()
  versionGates.set(1, oldVersionGate)
  versionGates.set(2, latestVersionGate)
  await page.locator('.history-row').filter({ hasText: '#1' }).click()
  await page.locator('.paste-body .pane-loading-mask').waitFor({ state: 'visible' })
  await page.locator('.history-row').filter({ hasText: '#2' }).click()
  latestVersionGate.resolve()
  await page.locator('.preview-heading').getByText('历史记录 #2', { exact: true }).waitFor()
  oldVersionGate.resolve()
  await page.waitForTimeout(100)
  assert.match(await page.locator('.preview-heading').innerText(), /#2/)
  versionGates.clear()

  const viewerContext = await browser.newContext({ viewport: { width: 390, height: 844 } })
  await viewerContext.addInitScript((token) => {
    localStorage.setItem('oj.accessToken', token)
    localStorage.setItem('oj.locale', 'zh-CN')
    localStorage.setItem('oj.theme', 'dark')
  }, tokenFor(viewer))
  await viewerContext.route(/\/api\//, async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    if (!url.pathname.startsWith('/api/')) return route.continue()
    const path = url.pathname.slice(4)
    const actor = actorFor(request)
    let data = { items: [], total: 0, page: 1, pageSize: 20 }
    if (path === '/auth/me') data = actor
    else if (path === '/security/recaptcha-policy') data = { deploymentEnabled: false, groups: [], revision: { revisionNo: 1, enabled: {} }, catalog: [] }
    else if (path === '/domains/0') data = { id: '0', kind: 'global', name: 'HsOJ' }
    else if (path === '/domains/0/me') data = { domainId: '0', isMember: true, role: 'member', allowPermissions: [], denyPermissions: [] }
    else if (path === `/pastes/${neverEditedId}`) data = neverEdited
    else if (path === `/pastes/${neverEditedId}/history`) {
      const visible = revisions.filter((item) => item.isPublic)
      data = { items: [...visible].reverse(), total: visible.length, page: 1, pageSize: 20 }
    } else if (path.startsWith(`/pastes/${neverEditedId}/history/`)) {
      data = revisions.find((item) => item.version === Number(path.split('/').at(-1)) && item.isPublic)
      if (!data) return route.fulfill(failure(404, 'not_found'))
    } else if (path === '/pastes' && request.method() === 'GET') data = { items: [], total: 0, page: 1, pageSize: 30 }
    await route.fulfill(json(data))
  })
  const viewerPage = await viewerContext.newPage()
  viewerPage.setDefaultTimeout(15000)
  await viewerPage.goto(`${base}/pastebin/${neverEditedId}`)
  await viewerPage.locator('.paste-body h1').getByText('Published revision', { exact: true }).waitFor()
  assert.equal(await viewerPage.getByRole('button', { name: '编辑', exact: true }).count(), 0)
  await viewerPage.getByRole('button', { name: '历史记录', exact: true }).click()
  await viewerPage.locator('.history-row').waitFor()
  assert.equal(await viewerPage.locator('.history-row').count(), 1, 'a non-owner sees only public revisions')
  assert.match(await viewerPage.locator('.history-row').first().innerText(), /#2/)
  await viewerPage.locator('.history-row').click()
  await viewerPage.locator('.preview-heading').getByText('历史记录 #2', { exact: true }).waitFor()
  await viewerPage.locator('.preview-heading').getByRole('button', { name: '关闭', exact: true }).click()
  await viewerPage.locator('.preview-heading').waitFor({ state: 'detached' })
  assert.equal(await viewerPage.getByRole('button', { name: '编辑', exact: true }).count(), 0)
  await viewerPage.locator('.paste-history .pane-loading-mask').waitFor({ state: 'detached' })
  await viewerPage.locator('.paste-body .pane-loading-mask').waitFor({ state: 'detached' })
  await viewerPage.screenshot({ path: '/tmp/hsoj-paste-history-mobile.png', fullPage: true })
  assert.deepEqual(errors, [])
  await viewerContext.close()

  const pagingPage = await context.newPage()
  pagingPage.setDefaultTimeout(15000)
  await pagingPage.goto(`${base}/pastebin/${pagedId}`)
  await pagingPage.locator('.paste-body h1').getByText('Paged fixture', { exact: true }).waitFor()
  await pagingPage.getByRole('button', { name: '历史记录', exact: true }).click()
  await pagingPage.locator('.history-row').first().waitFor()
  const pageTwo = pagingPage.locator('.pagination-bar .page-btn').filter({ hasText: /^2$/ })
  await pageTwo.click()
  await pageTwoStarted.promise
  const pageMask = pagingPage.locator('.paste-history .pane-loading-mask')
  await pageMask.waitFor({ state: 'visible' })
  const pageMaskHeight = await pageMask.evaluate((element) => element.getBoundingClientRect().height)
  assert(pageMaskHeight >= 80, 'the slow page mask must remain fully visible')
  pageTwoGate.resolve()
  const historyRetry = pagingPage.locator('.history-error')
  await historyRetry.waitFor()
  await historyRetry.getByRole('button', { name: '重试', exact: true }).click()
  await pagingPage.waitForFunction(() => {
    const rows = [...document.querySelectorAll('.paste-history .history-row')]
    return rows.length === 1 && rows[0].textContent?.includes('#1')
  })
  assert.equal(await pagingPage.locator('.history-row').count(), 1)
  assert.deepEqual(errors, [])
  await context.close()
  console.log('PASS Paste history: initial revision, loading masks, generation guards, retries, owner draft and public viewer permissions')
  console.log('Screenshots: /tmp/hsoj-paste-history-dark.png, /tmp/hsoj-paste-history-mobile.png')
} finally {
  await browser.close()
}
