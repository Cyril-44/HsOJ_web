// Section histories load independently; a restore addresses its selected section.
import assert from 'node:assert/strict'
import { chromium } from 'playwright'

const base = process.env.SMOKE_URL
assert(base)
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const user = { id: id(1), email: 'history@example.test', displayName: 'History owner', role: 'admin', isActive: true, preferredLocale: 'zh-CN' }
const token = `header.${Buffer.from(JSON.stringify({ sub: user.id, exp: 1999999999 })).toString('base64url')}.signature`
const sections = ['statement', 'config', 'testdata', 'acl']
const versions = { statement: 24, config: 5, testdata: 7, acl: 3 }
const longMarkdown = Array.from({ length: 60 }, (_, idx) => `Paragraph ${idx + 1}: problem statement history preview line.`).join('\n\n')
const reads = []
const restores = []
const browser = await chromium.launch({ headless: true })
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
  await context.addInitScript((value) => {
    localStorage.setItem('oj.accessToken', value)
    localStorage.setItem('oj.locale', 'zh-CN')
  }, token)
  await context.route(/\/api\//, async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    if (!url.pathname.startsWith('/api/')) return route.continue()
    const path = url.pathname.slice(4)
    const method = request.method()
    let data = { items: [] }
    if (path === '/auth/me') data = user
    else if (path === '/auth/refresh') data = { user, accessToken: token }
    else if (path === '/auth/recaptcha-policy') data = { deploymentEnabled: false, groups: [], revision: { revisionNo: 1, enabled: {} }, catalog: [] }
    else if (path === '/problems/catalog/banks') data = { items: [{ id: id(2), slug: 'main', displayName: 'Main', isPrimary: true, isEnabled: true }] }
    else if (path === '/problems/catalog/types') data = { items: [{ code: 'traditional', displayName: 'Traditional', isEnabled: true }] }
    else if (path === '/domains/0') data = { id: '0', kind: 'root', name: 'HsOJ' }
    else if (path === '/domains/0/me') data = { domainId: '0', userId: user.id, role: 'owner', allowPermissions: [], denyPermissions: [] }
    else if (path === '/problems/history-fixture/editor') data = {
      id: id(3), slug: 'history-fixture', ownerId: user.id, bankId: id(2),
      currentRevisionId: id(4), version: 7,
      currentRevision: { id: id(4), revisionNo: 7, typeCode: 'traditional', typeConfig: {}, state: 'draft', timeLimitMs: 1000, memoryLimitKb: 262144, branches: [{ branch: 'Default', language: 'zh-CN', title: 'History fixture', statementMode: 'markdown', statement: 'Fixture statement' }] },
      permissions: { edit: true, assignPermissions: true }, tags: [], languages: [],
      sectionVersions: { ...versions },
    }
    else if (path === '/problems/history-fixture/editor/testdata') data = { version: versions.testdata, typeCode: 'traditional', subtaskMode: false, groups: [] }
    else {
      const match = path.match(/^\/problems\/history-fixture\/history\/(statement|config|testdata|acl)(?:\/([^/]+)(\/restore)?)?$/)
      if (match) {
        const [, section, revisionId, restoreSuffix] = match
        if (restoreSuffix && method === 'POST') {
          const body = request.postDataJSON()
          restores.push({ section, revisionId, body })
          assert.equal(body.expectedRevision, versions[section])
          versions[section]++
          data = { version: 8, sectionVersions: { ...versions } }
        } else if (revisionId) {
          const isStatement = section === 'statement'
          data = {
            id: revisionId,
            section,
            version: versions[section],
            sourceRevisionId: id(20),
            createdBy: user.id,
            reason: `${section} revision reason`,
            createdAt: new Date().toISOString(),
            data: isStatement
              ? {
                  section,
                  marker: `snapshot-${section}`,
                  branches: [{ branch: 'Default', language: 'zh-CN', title: 'History fixture', statementMode: 'markdown', statement: longMarkdown }],
                }
              : { section, marker: `snapshot-${section}` },
          }
        } else {
          reads.push({ section, query: Object.fromEntries(url.searchParams) })
          if (section === 'statement') {
            const list = Array.from({ length: 20 }, (_, index) => ({
              id: id(100 + index),
              section,
              version: versions.statement - index,
              sourceRevisionId: id(20),
              createdBy: user.id,
              reason: `自动保存修订说明 #${versions.statement - index} · 验证超长列表独立滚动与侧栏固定显示`,
              createdAt: new Date(Date.now() - index * 60_000).toISOString(),
              data: {},
            }))
            data = { items: list, total: 24, page: 1, pageSize: 20, section }
          } else {
            const item = { id: id(30 + sections.indexOf(section)), section, version: versions[section], sourceRevisionId: id(20), createdBy: user.id, reason: `${section} revision reason`, createdAt: new Date().toISOString(), data: {} }
            data = { items: [item], total: 1, page: 1, pageSize: 20, section }
          }
        }
      }
    }
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ data }) })
  })

  const page = await context.newPage()
  page.setDefaultTimeout(12000)
  await page.goto(`${base}/problems/history-fixture/edit`)
  await page.getByRole('button', { name: '历史记录', exact: true }).click()
  const drawer = page.getByRole('dialog', { name: '历史记录' })
  await drawer.waitFor()
  await drawer.locator('.history-list > button').first().waitFor()
  assert.deepEqual(reads.map((read) => read.section), ['statement'], 'opening history loads only the selected section')

  // Verify the drawer docks flush to the viewport and the left sidebar scrolls independently when many items exist.
  await drawer.locator('.history-preview-body').getByText('Paragraph 1:', { exact: false }).waitFor()
  const drawerBox = await drawer.boundingBox()
  const viewport = page.viewportSize()
  assert(drawerBox && viewport)
  assert.equal(Math.round(drawerBox.y), 0, 'history drawer must dock flush to top of viewport')
  assert.equal(Math.round(drawerBox.height), viewport.height, 'history drawer must match viewport height')
  assert.equal(Math.round(drawerBox.x + drawerBox.width), viewport.width, 'history drawer must dock flush to right edge of viewport')
  assert.equal(await drawer.evaluate((node) => node.scrollHeight <= node.clientHeight + 1), true, 'drawer container itself must not scroll')

  const list = drawer.locator('.history-list')
  const previewBody = drawer.locator('.history-preview-body')
  assert.equal(await list.locator('> button').count(), 20)
  assert.equal(await list.evaluate((node) => node.scrollHeight > node.clientHeight), true, 'left sidebar must scroll internally when many revisions exist')
  assert.equal(await previewBody.evaluate((node) => node.scrollHeight > node.clientHeight), true, 'preview body must scroll internally')
  const itemLayout = await list.locator('> button').evaluateAll((buttons) => {
    const rects = buttons.map((button) => button.getBoundingClientRect())
    return {
      minHeight: Math.min(...rects.map((rect) => rect.height)),
      hasOverlap: rects.some((rect, idx) => idx > 0 && rect.top < rects[idx - 1].bottom - 1),
    }
  })
  assert(itemLayout.minHeight >= 50, `sidebar revision items must not collapse when many items exist (got ${itemLayout.minHeight})`)
  assert.equal(itemLayout.hasOverlap, false, 'sidebar revision items must not overlap')

  const headerBefore = await drawer.locator('.history-header').boundingBox()
  const tabsBefore = await drawer.locator('.history-tabs').boundingBox()
  const actionsBefore = await drawer.locator('.history-actions').boundingBox()
  const listBefore = await list.boundingBox()
  await list.evaluate((node) => { node.scrollTop = node.scrollHeight })
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(resolve)))
  assert.equal(Math.round((await drawer.locator('.history-header').boundingBox()).y), Math.round(headerBefore.y), 'header stays fixed when scrolling sidebar')
  assert.equal(Math.round((await drawer.locator('.history-tabs').boundingBox()).y), Math.round(tabsBefore.y), 'tabs stay fixed when scrolling sidebar')
  assert.equal(Math.round((await drawer.locator('.history-actions').boundingBox()).y), Math.round(actionsBefore.y), 'preview actions stay fixed when scrolling sidebar')
  assert.equal(Math.round((await list.boundingBox()).y), Math.round(listBefore.y), 'sidebar frame stays fixed to window')
  assert.equal(Math.round((await list.boundingBox()).height), Math.round(listBefore.height), 'sidebar height stays fixed to window')
  assert.equal(await previewBody.evaluate((node) => node.scrollTop), 0, 'scrolling sidebar must not scroll preview')
  const pagesBox = await drawer.locator('.history-pages').boundingBox()
  assert(pagesBox && pagesBox.y + pagesBox.height <= viewport.height + 1, 'sticky pagination remains inside viewport')
  await page.screenshot({ path: '/tmp/hsoj-problem-history-desktop-light.png' })

  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'))
  await page.screenshot({ path: '/tmp/hsoj-problem-history-desktop-dark.png' })
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'))

  await previewBody.evaluate((node) => { node.scrollTop = node.scrollHeight })
  const listScrollAfterSidebar = await list.evaluate((node) => node.scrollTop)
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(resolve)))
  assert.equal(await list.evaluate((node) => node.scrollTop), listScrollAfterSidebar, 'scrolling preview must not move left sidebar')

  await page.setViewportSize({ width: 390, height: 844 })
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(resolve)))
  const mobileDrawerBox = await drawer.boundingBox()
  assert.equal(Math.round(mobileDrawerBox.y), 0)
  assert.equal(Math.round(mobileDrawerBox.height), 844)
  assert.equal(Math.round(mobileDrawerBox.width), 390)
  assert.equal(await drawer.evaluate((node) => node.scrollWidth <= node.clientWidth + 1), true, 'mobile drawer must not overflow horizontally')
  await page.screenshot({ path: '/tmp/hsoj-problem-history-mobile.png' })
  await page.setViewportSize({ width: 1440, height: 1000 })

  for (const section of sections.slice(1)) {
    await drawer.getByRole('tab').nth(sections.indexOf(section)).click()
    await drawer.locator('.history-list > button').first().waitFor()
    assert.equal(reads.at(-1).section, section, `tab ${section} loads its own history`)
    assert(reads.some((read) => read.section === section), `section ${section} has a scoped history request`)
    assert.equal(await drawer.locator('.history-preview').innerText().then((text) => text.includes(`snapshot-${section}`)), true)
  }

  await drawer.getByRole('tab').nth(sections.indexOf('testdata')).click()
  await drawer.locator('.history-preview').filter({ hasText: 'snapshot-testdata' }).waitFor()
  const restoreAction = drawer.locator('.history-actions button')
  await restoreAction.click()
  assert.equal(await page.locator('.reason-panel:visible').count(), 0)
  await page.getByRole('button', { name: /恢复/ }).last().click()
  await page.locator('.notification-success').waitFor()
  assert.equal(restores.length, 1)
  assert.equal(restores[0].section, 'testdata')
  assert.equal(restores[0].revisionId, id(32))
  assert.equal(restores[0].body.expectedRevision, 7)
  assert.match(restores[0].body.reason, /恢复.*#\d+/)
  assert.equal(reads.some((read) => read.section !== 'testdata' && read.section !== 'statement'), true)
  assert.equal(reads.some((read) => read.section === undefined), false, 'whole-history aggregate endpoint is not used')
  await context.close()
  console.log('PASS problem history: four independent section tabs, section-scoped list/detail, and testdata restore payload')
} finally {
  await browser.close()
}
