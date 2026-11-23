// Read-only browser fixtures for testcase previews and ANSI compiler diagnostics.
import { chromium } from 'playwright'
import assert from 'node:assert/strict'

const base = process.env.SMOKE_URL
assert(base)
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const user = { id: id(1), role: 'admin', email: 'preview@example.com', displayName: 'Preview author', isActive: true, preferredLocale: 'zh-CN' }
const token = `header.${Buffer.from(JSON.stringify({ sub: user.id, exp: 1999999999 })).toString('base64url')}.signature`
const compiler = '\x1b[1mmain.cpp:1:2:\x1b[0m \x1b[1;31merror:\x1b[0m missing ;\n\x1b[32m  ^~~\x1b[0m\n<img src=x onerror="window.badMarkup=true">\n\x1b]8;;https://example.org\x1b\\link text\x1b]8;;\x1b\\\x1b[31'
const checkerMessage = 'CHECKER-DIAGNOSTIC\n' + 'c'.repeat(3000) + '\nRAW-CHECKER-TAIL'
const checkerPreview = checkerMessage.slice(0, 1024)
const caseResult = { caseId: id(5), caseNo: 1, status: 'done', verdict: 'wrong_answer', verdictCode: 'wrong_answer', score: 0, maxScore: 100, timeMs: 1, wallTimeMs: 1, memoryKb: 100, exitCode: 0, message: checkerMessage, checkerMessage,
  artifacts: { input: { fileId: id(6), bytes: 5000, truncated: false }, output: { fileId: id(7), bytes: 4096, truncated: true }, answer: { fileId: id(8), bytes: 0, truncated: false }, checkerOutput: { fileId: id(10), bytes: checkerMessage.length, preview: checkerPreview, truncated: true } } }
const oldRevision = { id: id(3), revisionNo: 1, verdict: 'wrong_answer', verdictCode: 'wrong_answer', status: 'done', score: 0, maxScore: 100, totalTimeMs: 1, peakMemoryKb: 100, createdAt: '2026-10-24T00:00:00Z', finishedAt: '2026-10-24T00:00:01Z', cases: [caseResult] }
let current = { ...oldRevision, id: id(4), revisionNo: 2, verdict: 'compile_error', verdictCode: 'compile_error', message: compiler, compileOutput: { preview: compiler, truncated: true, bytes: 5000, fileId: id(9) }, cases: [{ ...caseResult, verdict: 'compile_error', verdictCode: 'compile_error', message: compiler, artifacts: undefined }] }
let denyInput = false, denyOutput = false, failPreview = true
const previewRequests = []
const testdataDownloads = []
const browser = await chromium.launch({ headless: true })
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
  await context.addInitScript(token => { localStorage.setItem('oj.accessToken', token); localStorage.setItem('oj.locale', 'zh-CN'); localStorage.setItem('oj.theme', 'dark') }, token)
  await context.route(/\/api\//, async route => {
    const req = route.request(), url = new URL(req.url())
    if (!url.pathname.startsWith('/api/')) return route.continue()
    const path = url.pathname.replace(/^\/api/, '')
    let data = { items: [] }
    if (path === '/auth/me') data = user
    else if (path === '/auth/recaptcha-policy') data = { deploymentEnabled: false, revision: { revisionNo: 1, enabled: {} }, catalog: [] }
    else if (path === '/auth/refresh') data = { user, accessToken: token }
    else if (path === `/submissions/${id(2)}`) data = { id: id(2), problemSlug: 'preview-fixture', userId: user.id, user, language: 'cpp/20', sourceAvailable: true, source: '', currentRevisionId: current.id, currentRevision: current, revisions: [oldRevision, current] }
    else if (path.endsWith('/result')) data = current
    else if (path === '/problems/preview-fixture') data = { slug: 'preview-fixture', currentRevision: { branches: [], languages: [{ language: 'cpp', version: '20' }] } }
    else if (path.includes('/testdata/')) {
      testdataDownloads.push(path)
      return route.fulfill({ status: 200, contentType: 'application/octet-stream', headers: { 'Content-Disposition': "attachment; filename*=UTF-8''safe%20input.in" }, body: 'authorized test data' })
    }
    else if (path.endsWith('/previews')) {
      previewRequests.push(path)
      if (failPreview) { failPreview = false; return route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: { code: 'unavailable', message: 'Temporary preview failure' } }) }) }
      const historical = path.includes(`/revisions/${oldRevision.id}/`)
      data = { artifacts: {
        input: denyInput ? { status: 'forbidden', bytes: 5000, truncated: false } : { status: 'ready', downloadable: true, preview: historical ? 'original input' : 'i'.repeat(1023), bytes: 5000, truncated: true },
        output: denyOutput ? { status: 'forbidden', bytes: 4096, truncated: true } : { status: 'ready', preview: 'o'.repeat(1024), bytes: 4096, truncated: true },
        answer: { status: 'ready', preview: '', bytes: 0, truncated: false },
        checkerOutput: { status: 'ready', preview: checkerPreview, bytes: checkerMessage.length, truncated: true },
      } }
    }
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ data }) })
  })
  const page = await context.newPage()
  page.setDefaultTimeout(12000)
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.goto(`${base}/submissions/${id(2)}`)
  const compile = page.locator('.compile-output')
  await compile.getByRole('heading', { name: '编译信息', exact: true }).waitFor()
  assert.equal(await page.locator('.result-message').count(), 0)
  assert.equal(await compile.count(), 1)
  assert(!(await compile.innerText()).includes('\x1b'))
  assert.equal(await compile.locator('img, a').count(), 0, 'terminal content created HTML or links')
  assert.equal(await page.evaluate(() => window.badMarkup), undefined)
  const errorColor = await compile.locator('span').filter({ hasText: /^error:$/ }).evaluate(el => ({ color: getComputedStyle(el).color, bold: getComputedStyle(el).fontWeight }))
  assert.equal(errorColor.bold, '700')
  assert.notEqual(errorColor.color, await compile.locator('pre').evaluate(el => getComputedStyle(el).color))
  await page.getByRole('button', { name: '列表视图', exact: true }).click()
  await page.locator('.case-row').click()
  assert.equal(await page.locator('.case-message').count(), 0, 'compile message repeated under a testcase')
  await page.screenshot({ path: '/tmp/hsoj-compilation-colors.png', fullPage: true })
  await page.getByRole('button', { name: '切换明暗主题', exact: true }).click()
  await page.waitForFunction(() => document.documentElement.dataset.theme === 'light')
  const lightErrorColor = await compile.locator('span').filter({ hasText: /^error:$/ }).evaluate(el => getComputedStyle(el).color)
  assert.notEqual(lightErrorColor, errorColor.color, 'ANSI colour palette did not adapt to the light theme')
  assert.equal(await compile.locator('pre').evaluate(el => getComputedStyle(el).whiteSpace), 'pre', 'compiler indentation was not preserved')
  // A compile result with only a direct message still uses the same panel.
  current = { ...current, compileOutput: undefined, message: '\x1b[31mfallback compiler diagnostic\x1b[0m' }
  await page.reload()
  await compile.getByText('fallback compiler diagnostic', { exact: true }).waitFor()
  assert.equal(await page.locator('.result-message').count(), 0)
  current = { ...oldRevision, id: id(4), revisionNo: 2 }
  await page.reload()
  await page.locator('.case-row').click()
  const assertSingleChecker = async () => {
    const detail = page.locator('.case-detail')
    assert.equal((await detail.innerText()).split('CHECKER-DIAGNOSTIC').length - 1, 1, 'checker diagnostic repeated outside its file preview')
    assert.equal(await detail.locator('.case-checker-message').count(), 0)
    assert.equal(await detail.locator('.case-message').count(), 0, 'checker was repeated as a generic error message')
    assert.equal((await detail.locator('.case-artifact-preview').last().innerText()).length, 1024)
    assert(!(await detail.innerText()).includes('RAW-CHECKER-TAIL'), 'raw checker bypassed the preview limit')
  }
  await assertSingleChecker()
  await page.getByRole('button', { name: '重新加载预览', exact: true }).click()
  const previews = page.locator('.case-artifact-preview')
  await previews.nth(0).filter({ hasText: /^i+$/ }).waitFor()
  assert.equal((await previews.nth(0).innerText()).length, 1023)
  assert.equal((await previews.nth(1).innerText()).length, 1024)
  assert.equal(await page.locator('.case-artifact').filter({ hasText: '选手输出' }).getByRole('button', { name: '下载完整文件' }).count(), 1, 'authorized output should retain its download action')
  assert.equal(await previews.nth(2).innerText(), '（空文件）')
  assert.equal(await page.getByText('（无预览内容）', { exact: true }).count(), 0)
  assert((await page.locator('.case-artifact').first().innerText()).includes('已截断'))
  assert.equal(previewRequests.length, 2, 'expected one batch read and one manual retry')
  await assertSingleChecker()
  await page.locator('.case-row').click()
  await page.locator('.case-row').click()
  assert.equal(previewRequests.length, 2, 'reopening a testcase repeated the preview request')
  await assertSingleChecker()
  await page.locator('.submission-tabs button').nth(2).click()
  await page.locator('.submission-revision-grid.revision-row').first().click()
  await page.locator('.case-row').click()
  await page.getByText('original input', { exact: true }).waitFor()
  await assertSingleChecker()
  assert(previewRequests.at(-1).includes(`/revisions/${oldRevision.id}/`), 'history fetched current files')
  const historicalDownload = page.waitForEvent('download')
  await page.locator('.case-artifact').filter({ hasText: '输入' }).getByRole('button', { name: '下载测试数据' }).click()
  assert.equal((await historicalDownload).suggestedFilename(), 'preview-fixture_case_1.in')
  assert.equal(testdataDownloads.at(-1), `/submissions/${id(2)}/revisions/${oldRevision.id}/cases/${id(5)}/testdata/input`)
  denyInput = true
  denyOutput = true
  await page.reload()
  await page.locator('.case-row').click()
  await page.locator('.case-artifact').filter({ hasText: '输入' }).getByText('无权预览此测试文件', { exact: true }).waitFor()
  const deniedOutput = page.locator('.case-artifact').filter({ hasText: '选手输出' })
  await deniedOutput.getByText('无权预览此测试文件', { exact: true }).waitFor()
  assert.equal(await deniedOutput.getByRole('button', { name: '下载完整文件' }).count(), 0, 'forbidden output must not expose a stale fileId download action')
  await assertSingleChecker()
  current = { ...current, cases: [{ ...caseResult, message: 'Independent runtime diagnostic' }] }
  await page.reload()
  await page.locator('.case-row').click()
  await page.locator('.case-message').getByText('Independent runtime diagnostic', { exact: true }).waitFor()
  assert.equal((await page.locator('.case-detail').innerText()).split('CHECKER-DIAGNOSTIC').length - 1, 1)
  current = { ...current, cases: [{ ...caseResult, verdict: 'accepted', verdictCode: 'accepted', score: 100, message: undefined }] }
  await page.reload()
  await page.locator('.case-row').click()
  await assertSingleChecker()
  await page.setViewportSize({ width: 390, height: 844 })
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'preview layout overflows mobile viewport')
  const beforeComplete = previewRequests.length
  current = { ...current, cases: [{ ...caseResult, artifacts: { output: { preview: 'Already available output', bytes: 24, truncated: false, fileId: id(7) } }, message: undefined, checkerMessage: undefined }] }
  await page.reload()
  await page.locator('.case-row').click()
  await page.getByText('Already available output', { exact: true }).waitFor()
  assert.equal(previewRequests.length, beforeComplete, 'complete inline previews must not request a file-read token or endpoint')
  assert.deepEqual(errors, [])
  console.log('Submission artifacts: independent 1 KiB previews, UTF-8 boundary, empty files, permission state, retry, pinned history, one checker panel, distinct runtime diagnostics, one compilation panel and safe ANSI colours passed')
} finally { await browser.close() }
