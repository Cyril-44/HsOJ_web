// Local fixtures only: no live submission or visibility setting is changed.
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
const base = process.env.SMOKE_URL
assert(base)
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const user = { id: id(1), displayName: 'Submission owner', role: 'user', isActive: true }
const token = `header.${Buffer.from(JSON.stringify({ sub: user.id, exp: 1999999999 })).toString('base64url')}.signature`
const now = '2026-11-01T12:34:56Z'
const result = { id: id(3), revisionNo: 1, trigger: 'submit', status: 'done', verdict: 'accepted', verdictCode: 'accepted', score: 100, maxScore: 100, totalTimeMs: 350, maxTimeMs: 125, peakMemoryKb: 8192, cases: Array.from({ length: 3 }, (_, n) => ({ caseId: id(40 + n), caseNo: n + 1, status: 'done', verdict: 'accepted', verdictCode: 'accepted', score: 100 / 3, maxScore: 100 / 3, timeMs: n === 1 ? 100 : 125, wallTimeMs: 150, memoryKb: 8192, exitCode: 0 })), createdAt: now, finishedAt: now }
const initial = { id: id(10), version: 1, isPublic: false, isOpenSource: false, changedBy: user.id, createdAt: now }
let sharing = initial, history = [initial], fail = false, conflict = false
const view = () => ({ id: id(2), userId: user.id, problemId: id(4), problemSlug: 'record-fixture', problemTitle: '题目标题 · Record fixture', language: 'cpp/17', createdAt: now, updatedAt: now, currentRevisionId: result.id, currentRevision: result, revisions: [result], source: 'int main() {}', sourceAvailable: true, codePermission: 'owner', canRejudge: false, canEditSharing: true, sharing })
const reads = [], writes = [], errors = []
const browser = await chromium.launch({ headless: true })
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
  await context.addInitScript(token => { localStorage.setItem('oj.accessToken', token); localStorage.setItem('oj.locale', 'zh-CN'); localStorage.setItem('oj.theme', 'dark') }, token)
  await context.route(/\/api\//, async route => {
    const request = route.request(), url = new URL(request.url()), path = url.pathname.slice(4)
    if (!url.pathname.startsWith('/api/')) return route.continue()
    const response = (status, code) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify({ error: { code, message: code } }) })
    if (request.method() === 'GET') reads.push(path)
    let data = { items: [] }
    if (path === '/auth/me') data = user
    else if (path === '/security/recaptcha-policy') data = { deploymentEnabled: false, groups: [], revision: { revisionNo: 1, enabled: {} }, catalog: [] }
    else if (path === '/domains/0') data = { id: '0', name: 'HsOJ', kind: 'root' }
    else if (path === '/domains/0/me') data = { domainId: '0', userId: user.id, role: 'member', allowPermissions: [], denyPermissions: [] }
    else if (path === `/users/${user.id}/profile`) data = { userId: user.id, displayName: user.displayName }
    else if (path === '/submissions') data = { items: [view()], total: 1, page: 1, pageSize: 50 }
    else if (path === `/submissions/${id(2)}`) data = view()
    else if (path === '/problems/record-fixture') data = { slug: 'record-fixture', languages: [], currentRevision: { branches: [{ title: '题目标题 · Record fixture' }] } }
    else if (path === `/submissions/${id(2)}/sharing`) {
      if (request.method() === 'GET') data = { items: [...history].reverse() }
      else {
        const body = request.postDataJSON()
        writes.push(body)
        if (fail) { fail = false; return response(503, 'fixture_save_failed') }
        if (conflict) {
          conflict = false
          sharing = { ...sharing, id: id(30), version: sharing.version + 1, isPublic: false, isOpenSource: false }
          history.push(sharing)
          return response(409, 'sharing_conflict')
        }
        assert.equal(body.expectedVersion, sharing.version)
        const target = body.restoreId ? history.find(item => item.id === body.restoreId) : body
        assert(target)
        sharing = { ...sharing, id: id(10 + sharing.version), version: sharing.version + 1, isPublic: target.isPublic, isOpenSource: target.isOpenSource, restoredFrom: body.restoreId }
        history.push(sharing)
        data = sharing
      }
    }
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ data }) })
  })
  const page = await context.newPage()
  page.setDefaultTimeout(12000)
  page.on('pageerror', error => errors.push(error.message))
  await page.goto(`${base}/submissions`)
  const row = page.locator('.submission-row')
  await row.waitFor()
  assert.match(await row.locator('.problem-link').innerText(), /record-fixture[\s\S]*题目标题/)
  assert.equal(await row.locator('.problem-link').getAttribute('href'), '/problems/record-fixture')
  assert.equal(await row.locator('.record-user').getAttribute('href'), `/users/${user.id}/profile`)
  assert.equal(await row.locator('.record-time').getAttribute('datetime'), now)
  assert.equal(await row.locator('.record-resource').count(), 2)
  assert.equal(await page.locator('.data-head').count(), 0)
  assert.equal(await page.getByText('View', { exact: true }).count(), 0)
  await page.screenshot({ path: '/tmp/hsoj-submissions-desktop.png', fullPage: true })
  await row.locator('.submission-result-link').click()
  const sidebar = page.locator('.submission-sidebar'), workspace = page.locator('.submission-workspace')
  await sidebar.waitFor()
  assert((await sidebar.boundingBox()).x > (await workspace.boundingBox()).x + (await workspace.boundingBox()).width, 'metadata occupies the right sidebar')
  assert.equal(await sidebar.locator('time').getAttribute('datetime'), now)
  assert.equal(reads.filter(path => path.endsWith('/sharing')).length, 0, 'visibility history loads on demand')
  const publicSwitch = sidebar.getByRole('switch', { name: '公开到题目可见域' })
  const sourceSwitch = sidebar.getByRole('switch', { name: '开源本次提交' })
  assert.equal(await sourceSwitch.getAttribute('aria-disabled'), 'true')
  await publicSwitch.click()
  await page.waitForFunction(() => document.querySelectorAll('.sharing-controls [role=switch]')[0]?.getAttribute('aria-checked') === 'true')
  assert.equal(sharing.isOpenSource, false, 'publishing a record does not publish code')
  await sourceSwitch.click()
  await page.waitForFunction(() => document.querySelectorAll('.sharing-controls [role=switch]')[1]?.getAttribute('aria-checked') === 'true')
  assert.deepEqual(writes.at(-1), { expectedVersion: 2, isPublic: true, isOpenSource: true })
  await page.screenshot({ path: '/tmp/hsoj-submission-detail-dark.png', fullPage: true, animations: 'disabled' })
  await publicSwitch.click()
  await page.waitForFunction(() => document.querySelectorAll('.sharing-controls [role=switch]')[0]?.getAttribute('aria-checked') === 'false')
  assert.equal(sharing.isOpenSource, false)
  await sidebar.locator('summary').click()
  await sidebar.locator('li').first().waitFor()
  const restore = sidebar.locator('li').filter({ hasText: '#2 ·' }).getByRole('button', { name: '恢复', exact: true })
  await restore.click()
  const dialog = page.getByRole('dialog', { name: '恢复可见性设置', exact: true })
  assert(await dialog.evaluate(element => element.matches(':modal')))
  await dialog.getByRole('button', { name: '确定', exact: true }).click()
  await page.waitForFunction(() => document.querySelectorAll('.sharing-controls [role=switch]')[0]?.getAttribute('aria-checked') === 'true')
  assert.equal(sharing.version, 5)
  assert.equal(sharing.restoredFrom, id(11))
  fail = true
  await sourceSwitch.click()
  await page.locator('.notification-error').waitFor()
  assert.equal(await sourceSwitch.getAttribute('aria-checked'), 'false', 'failed changes do not optimistically publish source')
  await page.locator('.notification-error .notification-close').click()
  conflict = true
  await sourceSwitch.click()
  await page.waitForFunction(() => document.querySelectorAll('.sharing-controls [role=switch]')[0]?.getAttribute('aria-checked') === 'false')
  assert.equal(reads.filter(path => path === `/submissions/${id(2)}`).length, 1, 'visibility updates never refetch judging or code')
  await sidebar.locator('summary').click()
  await page.getByRole('button', { name: '切换明暗主题', exact: true }).click()
  await page.waitForFunction(() => document.documentElement.dataset.theme === 'light')
  await page.locator('.app-shell').evaluate(element => Promise.all(element.getAnimations().map(animation => animation.finished)))
  await page.screenshot({ path: '/tmp/hsoj-submission-detail-light.png', fullPage: true })
  await page.setViewportSize({ width: 390, height: 844 })
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'detail fits mobile viewport')
  await page.screenshot({ path: '/tmp/hsoj-submission-detail-mobile.png', fullPage: true })
  await page.goto(`${base}/submissions`)
  await page.locator('.submission-row').waitFor()
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'records fit mobile viewport')
  assert.deepEqual(errors, [])
  console.log('PASS compact linked records, sidebar and connected tabs, independent sharing/source, privacy rollback, confirmation, failure/conflict recovery, on-demand history and responsive themes')
} finally { await browser.close() }
