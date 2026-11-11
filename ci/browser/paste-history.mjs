// Local API fixture for owner-only paste history and the shared viewport drawer.
import assert from 'node:assert/strict'
import { chromium } from 'playwright'

const base = process.env.SMOKE_URL
assert(base)
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const owner = {
  id: id(1),
  displayName: 'Paste Owner',
  role: 'user',
  isActive: true,
}
const viewer = {
  id: id(2),
  displayName: 'Paste Viewer',
  role: 'user',
  isActive: true,
}
const pasteId = id(30)
const now = '2026-11-06T10:00:00Z'
const revisions = Array.from({ length: 21 }, (_, index) => {
  const version = 21 - index
  return {
    id: pasteId,
    ownerId: owner.id,
    version,
    body:
      version === 21
        ? '# Current paste\n\nCurrent revision body'
        : `# Revision ${version}\n\nPaste body ${version}`,
    isPublic: true,
    createdAt: now,
    updatedAt: now,
  }
})
let current = structuredClone(revisions[0])
const writes = []
const deletes = []
const calls = []
const deferred = () => {
  let resolve
  const promise = new Promise((done) => {
    resolve = done
  })
  return { promise, resolve }
}
const gates = new Map()
let initialGate = deferred()
let holdInitial = true
const tokenFor = (user) =>
  `header.${Buffer.from(JSON.stringify({ sub: user.id, exp: 1999999999 })).toString('base64url')}.signature`
const actorFor = (request) => {
  const payload = request
    .headers()
    .authorization?.replace(/^Bearer\s+/i, '')
    ?.split('.')[1]
  try {
    return JSON.parse(Buffer.from(payload, 'base64url').toString()).sub ===
      viewer.id
      ? viewer
      : owner
  } catch {
    return owner
  }
}
const json = (data) => ({
  contentType: 'application/json',
  body: JSON.stringify({ data }),
})
const failure = (status, code) => ({
  status,
  contentType: 'application/json',
  body: JSON.stringify({ error: { code, message: code } }),
})
const browser = await chromium.launch({ headless: true })
async function fixture(context, user) {
  await context.addInitScript(
    ({ token }) => {
      localStorage.setItem('oj.accessToken', token)
      localStorage.setItem('oj.locale', 'en-US')
      localStorage.setItem('oj.theme', 'dark')
    },
    { token: tokenFor(user) },
  )
  await context.route(/\/api\//, async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    if (!url.pathname.startsWith('/api/')) return route.continue()
    const path = url.pathname.slice(4)
    const method = request.method()
    const actor = actorFor(request)
    calls.push({
      actor: actor.id,
      path,
      method,
      query: Object.fromEntries(url.searchParams),
    })
    let data = { items: [], total: 0, page: 1, pageSize: 20 }
    if (path === '/auth/me') data = actor
    else if (path === '/security/recaptcha-policy')
      data = {
        deploymentEnabled: false,
        groups: [],
        revision: { revisionNo: 1, enabled: {} },
        catalog: [],
      }
    else if (path === '/domains/0')
      data = { id: '0', kind: 'global', name: 'HsOJ' }
    else if (path === '/domains/0/me')
      data = {
        domainId: '0',
        isMember: true,
        role: 'member',
        allowPermissions: [],
        denyPermissions: [],
      }
    else if (path === `/pastes/${pasteId}` && method === 'GET') {
      if (holdInitial) {
        holdInitial = false
        await initialGate.promise
      }
      data = current
    } else if (path === `/pastes/${pasteId}/history` && method === 'GET') {
      if (actor.id !== owner.id) return route.fulfill(failure(404, 'not_found'))
      const page = Number(url.searchParams.get('page') || 1)
      data = {
        items: revisions.slice((page - 1) * 20, page * 20),
        total: revisions.length,
        page,
        pageSize: 20,
      }
    } else if (
      path.startsWith(`/pastes/${pasteId}/history/`) &&
      method === 'GET'
    ) {
      if (actor.id !== owner.id) return route.fulfill(failure(404, 'not_found'))
      const version = Number(path.split('/').at(-1))
      if (gates.has(version)) await gates.get(version).promise
      data = revisions.find((item) => item.version === version)
      if (!data) return route.fulfill(failure(404, 'not_found'))
    } else if (path === `/pastes/${pasteId}` && method === 'PATCH') {
      if (actor.id !== owner.id) return route.fulfill(failure(403, 'forbidden'))
      const input = request.postDataJSON()
      writes.push(input)
      const selected = input.restoreVersion
        ? revisions.find((item) => item.version === input.restoreVersion)
        : input
      current = {
        ...current,
        version: current.version + 1,
        body: selected.body,
        isPublic: input.restoreVersion
          ? current.isPublic
          : Boolean(input.isPublic),
        updatedAt: now,
      }
      revisions.unshift(structuredClone(current))
      data = current
    } else if (path === `/pastes/${pasteId}` && method === 'DELETE') {
      assert.equal(actor.id, owner.id)
      const input = request.postDataJSON()
      deletes.push(input)
      assert.equal(input.expectedVersion, current.version)
      assert(input.reason.trim())
      data = { ...current, deletedAt: now, deletedBy: owner.id }
    } else if (path === '/pastes' && method === 'GET')
      data = { items: [], total: 0, page: 1, pageSize: 30 }
    await route.fulfill(json(data))
  })
}
try {
  const ownerContext = await browser.newContext({
    viewport: { width: 1440, height: 900 },
  })
  await fixture(ownerContext, owner)
  const page = await ownerContext.newPage()
  page.setDefaultTimeout(15000)
  const pageErrors = []
  page.on('pageerror', (error) => pageErrors.push(error.message))
  await page.goto(`${base}/pastebin/${pasteId}`)
  const initialMask = page.locator('.paste-page-mask')
  await initialMask.waitFor({ state: 'visible' })
  const maskGeometry = await initialMask.evaluate((element) => {
    const rect = element.getBoundingClientRect()
    const surface = element.parentElement.getBoundingClientRect()
    const navigation = [
      ...document.querySelectorAll('.top-navigation, .side-navigation'),
    ]
      .map((item) => item.getBoundingClientRect())
      .filter((rect) => rect.width && rect.height)
    return {
      mask: {
        left: rect.left,
        top: rect.top,
        right: rect.right,
        bottom: rect.bottom,
      },
      surface: {
        left: surface.left,
        top: surface.top,
        right: surface.right,
        bottom: surface.bottom,
      },
      navigation,
    }
  })
  assert(
    maskGeometry.mask.left >= maskGeometry.surface.left &&
      maskGeometry.mask.top >= maskGeometry.surface.top &&
      maskGeometry.mask.right <= maskGeometry.surface.right &&
      maskGeometry.mask.bottom <= maskGeometry.surface.bottom,
    'initial detail load mask must stay inside the Pastebin display panel',
  )
  assert(
    maskGeometry.navigation.every(
      (rect) =>
        maskGeometry.mask.right <= rect.left ||
        maskGeometry.mask.left >= rect.right ||
        maskGeometry.mask.bottom <= rect.top ||
        maskGeometry.mask.top >= rect.bottom,
    ),
    'initial detail load mask must leave navigation uncovered',
  )
  initialGate.resolve()
  await page.getByText('Current revision body', { exact: true }).waitFor()
  assert.equal(
    await page.getByText(/^v21$/).count(),
    0,
    'view mode hides the version editor control',
  )
  assert.equal(
    await page.getByRole('button', { name: 'History', exact: true }).count(),
    1,
  )

  await page.getByRole('button', { name: 'History', exact: true }).click()
  const drawer = page.getByRole('dialog', { name: 'History' })
  await drawer.locator('.history-list button').first().waitFor()
  await drawer.getByText('Current revision body', { exact: true }).waitFor()
  assert.equal(writes.length, 0, 'opening history must not write')
  const oldGate = deferred()
  const latestGate = deferred()
  gates.set(3, oldGate)
  gates.set(2, latestGate)
  await drawer.locator('.history-list button').nth(18).click()
  const previewMask = drawer.locator('.history-preview-mask')
  await previewMask.waitFor({ state: 'visible' })
  assert.equal(
    await drawer.locator(':scope > .history-viewport-mask').count(),
    0,
    'Pastebin revision loading must not add a viewport mask over the drawer backdrop',
  )
  const overlay = await previewMask.evaluate((element) => {
    const rect = element.getBoundingClientRect()
    const preview = element.parentElement.getBoundingClientRect()
    const navigation = [
      ...document.querySelectorAll('.top-navigation, .side-navigation'),
    ]
      .map((item) => item.getBoundingClientRect())
      .filter((item) => item.width && item.height)
    const backdrop = getComputedStyle(element.closest('dialog'), '::backdrop')
    return {
      left: rect.left,
      top: rect.top,
      right: rect.right,
      bottom: rect.bottom,
      preview: {
        left: preview.left,
        top: preview.top,
        right: preview.right,
        bottom: preview.bottom,
      },
      navigation,
      backdropFilter: backdrop.backdropFilter,
    }
  })
  assert(
    overlay.left >= overlay.preview.left &&
      overlay.top >= overlay.preview.top &&
      overlay.right <= overlay.preview.right &&
      overlay.bottom <= overlay.preview.bottom &&
      overlay.navigation.every(
        (rect) =>
          overlay.right <= rect.left ||
          overlay.left >= rect.right ||
          overlay.bottom <= rect.top ||
          overlay.top >= rect.bottom,
      ),
    'revision loading mask must stay inside the history preview panel',
  )
  assert.equal(
    overlay.backdropFilter,
    'none',
    'Pastebin history backdrop must not blur navigation in dark theme',
  )
  const nextRevision = drawer.locator('.history-list button').nth(19)
  assert(
    await nextRevision.isDisabled(),
    'revision selection must stay disabled while a preview is loading',
  )
  oldGate.resolve()
  await previewMask.waitFor({ state: 'hidden' })
  await drawer.getByText('Paste body 3', { exact: true }).waitFor()
  await nextRevision.click()
  await previewMask.waitFor({ state: 'visible' })
  latestGate.resolve()
  await drawer.getByText('Paste body 2', { exact: true }).waitFor()
  assert.equal(
    await drawer.getByText('Paste body 2', { exact: true }).count(),
    1,
    'the next revision preview must match its selected version',
  )
  assert.equal(writes.length, 0, 'previewing revisions must not write')
  gates.clear()
  await page.keyboard.press('Escape')

  await drawer.waitFor({ state: 'detached' })

  await page.evaluate(() => localStorage.setItem('oj.theme', 'light'))
  initialGate = deferred()
  holdInitial = true
  await page.reload()
  await initialMask.waitFor({ state: 'visible' })
  const lightInitialGeometry = await initialMask.evaluate((element) => {
    const mask = element.getBoundingClientRect()
    const surface = element.parentElement.getBoundingClientRect()
    const navigation = [
      ...document.querySelectorAll('.top-navigation, .side-navigation'),
    ]
      .map((item) => item.getBoundingClientRect())
      .filter((rect) => rect.width && rect.height)
    return { mask, surface, navigation }
  })
  assert(
    lightInitialGeometry.mask.left >= lightInitialGeometry.surface.left &&
      lightInitialGeometry.mask.top >= lightInitialGeometry.surface.top &&
      lightInitialGeometry.mask.right <= lightInitialGeometry.surface.right &&
      lightInitialGeometry.mask.bottom <= lightInitialGeometry.surface.bottom &&
      lightInitialGeometry.navigation.every(
        (rect) =>
          lightInitialGeometry.mask.right <= rect.left ||
          lightInitialGeometry.mask.left >= rect.right ||
          lightInitialGeometry.mask.bottom <= rect.top ||
          lightInitialGeometry.mask.top >= rect.bottom,
      ),
    'light theme initial mask must stay inside the Pastebin panel and leave navigation uncovered',
  )
  initialGate.resolve()
  await page.getByText('Current revision body', { exact: true }).waitFor()
  await page.getByRole('button', { name: 'History', exact: true }).click()
  const lightDrawer = page.getByRole('dialog', { name: 'History' })
  await lightDrawer.locator('.history-list button').first().waitFor()
  await lightDrawer
    .getByText('Current revision body', { exact: true })
    .waitFor()
  const lightRevisionGate = deferred()
  gates.set(4, lightRevisionGate)
  await lightDrawer.locator('.history-list button').nth(17).click()
  const lightPreviewMask = lightDrawer.locator('.history-preview-mask')
  await lightPreviewMask.waitFor({ state: 'visible' })
  const lightOverlay = await lightPreviewMask.evaluate((element) => {
    const rect = element.getBoundingClientRect()
    const preview = element.parentElement.getBoundingClientRect()
    const navigation = [
      ...document.querySelectorAll('.top-navigation, .side-navigation'),
    ]
      .map((item) => item.getBoundingClientRect())
      .filter((item) => item.width && item.height)
    const backdrop = getComputedStyle(element.closest('dialog'), '::backdrop')
    return {
      rect,
      preview,
      navigation,
      backdropFilter: backdrop.backdropFilter,
    }
  })
  assert(
    lightOverlay.rect.left >= lightOverlay.preview.left &&
      lightOverlay.rect.top >= lightOverlay.preview.top &&
      lightOverlay.rect.right <= lightOverlay.preview.right &&
      lightOverlay.rect.bottom <= lightOverlay.preview.bottom &&
      lightOverlay.navigation.every(
        (rect) =>
          lightOverlay.rect.right <= rect.left ||
          lightOverlay.rect.left >= rect.right ||
          lightOverlay.rect.bottom <= rect.top ||
          lightOverlay.rect.top >= rect.bottom,
      ),
    'light theme history mask must stay inside preview and leave navigation uncovered',
  )
  assert.equal(
    lightOverlay.backdropFilter,
    'none',
    'Pastebin history backdrop must not blur navigation in light theme',
  )
  lightRevisionGate.resolve()
  await lightDrawer.getByText('Paste body 4', { exact: true }).waitFor()
  await page.keyboard.press('Escape')
  await lightDrawer.waitFor({ state: 'detached' })

  await page.getByRole('button', { name: 'Edit', exact: true }).click()
  await page.getByText(/^v21$/).waitFor()
  await page.locator('.cm-content').waitFor()
  assert.equal(await page.locator('.cm-content').count(), 1)
  await page.getByRole('button', { name: 'Cancel', exact: true }).click()
  assert.equal(await page.getByText(/^v21$/).count(), 0)

  await page.getByRole('button', { name: 'History', exact: true }).click()
  const historyDrawer = page.getByRole('dialog', { name: 'History' })
  await historyDrawer.locator('.history-list button').first().waitFor()
  await historyDrawer
    .getByRole('button', { name: 'Next version', exact: true })
    .click()
  await historyDrawer
    .locator('.history-list button')
    .filter({ hasText: 'v1' })
    .last()
    .waitFor()
  assert(
    calls.some(
      (call) => call.path.endsWith('/history') && call.query.page === '2',
    ),
    'history list pages must remain server-paged',
  )
  await page.keyboard.press('Escape')

  await page.getByRole('button', { name: 'Delete', exact: true }).click()
  const deleteReason = page.locator('.reason-panel input')
  await deleteReason.waitFor()
  await deleteReason.fill('Owner requested removal')
  await page.locator('.reason-panel .reason-submit').click()
  await page.waitForURL('**/pastebin?scope=mine')
  assert.deepEqual(deletes, [{ expectedVersion: current.version, reason: 'Owner requested removal' }])

  const viewerContext = await browser.newContext({
    viewport: { width: 390, height: 844 },
  })
  await fixture(viewerContext, viewer)
  const viewerPage = await viewerContext.newPage()
  viewerPage.setDefaultTimeout(15000)
  await viewerPage.goto(`${base}/pastebin/${pasteId}`)
  await viewerPage.getByText('Current revision body', { exact: true }).waitFor()
  for (const label of ['Edit', 'History', 'Save', 'Cancel', 'Restore'])
    assert.equal(
      await viewerPage
        .getByRole('button', { name: label, exact: true })
        .count(),
      0,
      `non-owner must not see ${label}`,
    )
  assert.equal(
    calls.filter(
      (call) => call.actor === viewer.id && call.path.includes('/history'),
    ).length,
    0,
    'non-owner must never request paste history',
  )
  await viewerPage.screenshot({
    path: '/tmp/hsoj-paste-history-viewer.png',
    fullPage: true,
  })
  assert.deepEqual(pageErrors, [])
  await viewerContext.close()
  await ownerContext.close()
  console.log(
    'PASS Paste history and owner deletion: owner-only history, panel-scoped loading masks, stale response guard, paged history, optimistic delete version/reason, and current-only viewer',
  )
} finally {
  await browser.close()
}
