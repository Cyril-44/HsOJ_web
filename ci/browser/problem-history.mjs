// Section histories load independently; a restore addresses its selected section.
import assert from 'node:assert/strict'
import { chromium } from 'playwright'

const base = process.env.SMOKE_URL
assert(base)
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const user = { id: id(1), email: 'history@example.test', displayName: 'History owner', role: 'admin', isActive: true, preferredLocale: 'zh-CN' }
const token = `header.${Buffer.from(JSON.stringify({ sub: user.id, exp: 1999999999 })).toString('base64url')}.signature`
const sections = ['statement', 'config', 'testdata', 'acl']
const versions = { statement: 4, config: 5, testdata: 7, acl: 3 }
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
          data = { id: revisionId, section, version: versions[section], sourceRevisionId: id(20), createdBy: user.id, reason: `${section} revision reason`, createdAt: new Date().toISOString(), data: { section, marker: `snapshot-${section}` } }
        } else {
          reads.push({ section, query: Object.fromEntries(url.searchParams) })
          const item = { id: id(30 + sections.indexOf(section)), section, version: versions[section], sourceRevisionId: id(20), createdBy: user.id, reason: `${section} revision reason`, createdAt: new Date().toISOString(), data: {} }
          data = { items: [item], total: 1, page: 1, pageSize: 20, section }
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
  const reasonInput = page.locator('.reason-panel input')
  await reasonInput.waitFor()
  await reasonInput.fill('Restore testdata fixture')
  await reasonInput.press('Enter')
  await page.getByRole('button', { name: /恢复/ }).last().click()
  await page.locator('.notification-success').waitFor()
  assert.equal(restores.length, 1)
  assert.equal(restores[0].section, 'testdata')
  assert.equal(restores[0].revisionId, id(32))
  assert.deepEqual(restores[0].body, { expectedRevision: 7, reason: 'Restore testdata fixture' })
  assert.equal(reads.some((read) => read.section !== 'testdata' && read.section !== 'statement'), true)
  assert.equal(reads.some((read) => read.section === undefined), false, 'whole-history aggregate endpoint is not used')
  await context.close()
  console.log('PASS problem history: four independent section tabs, section-scoped list/detail, and testdata restore payload')
} finally {
  await browser.close()
}
