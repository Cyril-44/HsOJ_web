// Child submissions use the ordinary detail route, with no revision history UI.
import assert from 'node:assert/strict'
import { chromium } from 'playwright'

const base = process.env.SMOKE_URL
assert(base)
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const now = new Date().toISOString()
const user = { id: id(1), email: 'batch-child@example.test', displayName: 'Batch child', role: 'admin', isActive: true, preferredLocale: 'zh-CN' }
const token = `header.${Buffer.from(JSON.stringify({ sub: user.id, exp: 1999999999 })).toString('base64url')}.signature`
const run = { id: id(10), revisionNo: 1, trigger: 'submit', status: 'done', verdict: 'wrong_answer', verdictCode: 'wrong_answer', score: 0, maxScore: 100, totalTimeMs: 3, maxTimeMs: 2, peakMemoryKb: 128, createdAt: now, finishedAt: now, cases: [{ caseId: id(11), caseNo: 1, status: 'done', verdict: 'wrong_answer', verdictCode: 'wrong_answer', score: 0, maxScore: 100, timeMs: 3, wallTimeMs: 3, memoryKb: 128, exitCode: 0 }] }
const prior = { ...run, id: id(12), revisionNo: 0, verdict: 'accepted', verdictCode: 'accepted' }
const child = { id: id(20), batchId: id(30), batchContestant: 'BJ-01', userId: user.id, problemId: id(40), problemSlug: 'batch-child', language: 'cpp/17', codeBytes: 0, createdAt: now, updatedAt: now, sourceAvailable: true, source: '', currentRevisionId: run.id, currentRevision: run, revisions: [prior, run], canRejudge: false }
const compileFailure = { ...child, id: id(22), currentRevision: { ...run, id: id(23), verdict: 'compile_error', verdictCode: 'compile_error', compilationStatus: 'failed', compileOutput: { preview: 'child compiler error', truncated: false }, cases: [] }, currentRevisionId: id(23) }
const ordinary = { ...child, id: id(21), batchId: undefined, batchContestant: undefined, source: 'int main() { return 0; }' }
const browser = await chromium.launch({ headless: true })
try {
  const context = await browser.newContext()
  await context.addInitScript(value => { localStorage.setItem('oj.accessToken', value); localStorage.setItem('oj.locale', 'zh-CN') }, token)
  await context.route('**/api/**', async route => {
    const pathname = new URL(route.request().url()).pathname
    if (!pathname.startsWith('/api/')) return route.continue()
    const path = pathname.replace(/^\/api/, '')
    let data = { items: [] }
    if (path === '/auth/me') data = user
    else if (path === '/auth/recaptcha-policy') data = { deploymentEnabled: false, revision: { revisionNo: 1, enabled: {} }, catalog: [] }
    else if (path === `/submissions/${child.id}`) data = child
    else if (path === `/submissions/${ordinary.id}`) data = ordinary
    else if (path === `/submissions/${compileFailure.id}`) data = compileFailure
    else if (path === '/problems/batch-child') data = { slug: 'batch-child', currentRevision: { branches: [], languages: [{ language: 'cpp', version: '17' }] } }
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ data }) })
  })
  const page = await context.newPage()
  page.setDefaultTimeout(10000)
  await page.goto(`${base}/submissions/${child.id}?tab=revisions`)
  const tabs = page.locator('.submission-tabs button')
  await tabs.first().waitFor()
  assert.equal(await tabs.count(), 2, 'child detail exposes only testcase and source tabs')
  assert.equal(await page.getByRole('button', { name: /修订历史/ }).count(), 0)
  assert.equal(
    await page.locator('.submission-metadata .batch-contestant-submitter').innerText(),
    'BJ-01',
    'batch child submitter shows contestant name instead of uploader user',
  )
  assert.equal(
    await page.locator('.submission-metadata a').count(),
    0,
    'batch child submitter does not link to uploader user profile',
  )
  assert.equal(await page.locator('.case-row').count(), 1, 'child testcase detail renders')
  await tabs.nth(1).click()
  assert.equal(await page.locator('.source-code').count(), 1, 'empty source file still renders the normal source view')
  assert.equal(await page.locator('.submission-revision-grid').count(), 0)
  await page.goto(`${base}/submissions/${compileFailure.id}`)
  await page.locator('.submission-tabs button').first().waitFor()
  assert.equal(await page.locator('.submission-tabs button').count(), 2, 'compile errors also keep child history hidden')
  await page.locator('.compile-output').getByText('child compiler error', { exact: true }).waitFor()
  await page.locator('.submission-tabs button').nth(1).click()
  assert.equal(await page.locator('.source-code').count(), 1, 'compile error child source remains available')

  // Reuse the same route component to ensure batch-only state cannot leak into normal records.
  await page.goto(`${base}/submissions/${ordinary.id}`)
  await page.locator('.submission-tabs button').nth(2).waitFor()
  assert.equal(await page.locator('.submission-tabs button').count(), 3, 'ordinary submissions retain revision history')
  assert.equal(
    await page.locator('.submission-metadata .batch-contestant-submitter').count(),
    0,
    'ordinary submission does not render batch contestant submitter',
  )
  assert.equal(
    await page.locator('.submission-metadata .user-identity').count(),
    1,
    'ordinary submission renders standard user identity',
  )
  await page.locator('.submission-tabs button').nth(2).click()
  assert.equal(await page.locator('.revision-row').count(), 2)
  await page.locator('.submission-tabs button').nth(1).click()
  await page.locator('.source-code').getByText('int main() { return 0; }', { exact: true }).waitFor()
  await page.goto(`${base}/submissions/${child.id}`)
  await page.locator('.submission-tabs button').first().waitFor()
  assert.equal(await page.locator('.submission-tabs button').count(), 2, 'returning to child record resets history tab state')
  assert.equal(await page.locator('.revision-row').count(), 0)
  await page.locator('.submission-tabs button').nth(1).click()
  await page.locator('.source-code').waitFor()
  assert.equal(await page.locator('.source-code').count(), 1, 'child source tab remains available after normal detail navigation')
  await context.close()
  console.log('Batch child detail: direct revision query shows testcase/source only; empty source renders; ordinary history stays available across navigation')
} finally { await browser.close() }
