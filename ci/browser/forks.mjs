// Local fixtures: no live problem, submission or object is created.
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
const base = process.env.SMOKE_URL
assert(base)
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const user = { id: id(1), displayName: 'Fork owner', role: 'user', isActive: true }
const token = `header.${Buffer.from(JSON.stringify({ sub: user.id, exp: 1999999999 })).toString('base64url')}.signature`
const bank = { id: id(2), slug: 'main', displayName: 'Main', isPrimary: true, isEnabled: true }
const revision = { id: id(3), revisionNo: 7, typeCode: 'traditional', typeConfig: {}, state: 'active', timeLimitMs: 1000, memoryLimitKb: 262144, branches: [{ branch: 'Default', language: 'zh-CN', title: 'Fork fixture', statementMode: 'markdown', statement: 'Source statement' }] }
const problem = { id: id(4), slug: 'fork-fixture', ownerId: user.id, bank, bankId: bank.id, currentRevision: revision, currentRevisionId: revision.id, permissions: { edit: true, assignPermissions: true }, tags: [], languages: [] }
const now = new Date().toISOString()
const result = { id: id(10), revisionNo: 1, status: 'done', verdict: 'accepted', verdictCode: 'accepted', score: 100, totalTimeMs: 5, maxTimeMs: 5, peakMemoryKb: 1024, cases: [], createdAt: now }
const submission = { id: id(11), userId: user.id, temporary: true, problemSlug: '', language: 'cpp/17', currentRevisionId: result.id, currentRevision: result, revisions: [result], createdAt: now, updatedAt: now, sourceAvailable: false }
const file = (n, name, bytes) => ({ name, fileId: id(n), size: bytes.length, preview: bytes.subarray(0, 1024).toString(), truncated: bytes.length > 1024 })
const input = Buffer.alloc(2048, 49), answer = Buffer.from('2\n')
const copied = [file(20, '1.in', input), file(21, '1.out', answer), file(22, 'huge.in', Buffer.alloc(1048577, 48)), file(23, 'huge.out', answer)]
const requests = [], uploads = [], posts = [], problemForks = [], temporaryForks = [], errors = []
let failProblem = true, failTemporary = true, failEdit = true, releaseTemporary
const temporaryResponse = new Promise(resolve => { releaseTemporary = resolve })
const browser = await chromium.launch({ headless: true })
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
  await context.addInitScript(token => { localStorage.setItem('oj.accessToken', token); localStorage.setItem('oj.locale', 'zh-CN'); localStorage.setItem('oj.theme', 'dark'); localStorage.setItem('oj.submission.disableAdvancedEditor', 'true') }, token)
  await context.route(/\/api\//, async route => {
    const request = route.request(), url = new URL(request.url()), path = url.pathname.slice(4)
    if (!url.pathname.startsWith('/api/')) return route.continue()
    requests.push({ path, method: request.method() })
    const fail = () => route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: { code: 'unavailable', message: 'Fixture retry' } }) })
    let data = { items: [] }
    if (path === '/auth/me') data = user
    else if (path === '/auth/recaptcha-policy') data = { deploymentEnabled: false, revision: { revisionNo: 1, enabled: {} }, catalog: [] }
    else if (path === '/problems/catalog/languages') data = { items: [{ language: 'cpp', version: '17', displayName: 'C++17' }] }
    else if (path === '/problems/catalog/types') data = { items: [{ code: 'traditional', displayName: '传统题', isEnabled: true }] }
    else if (path === '/problems/catalog/banks') data = { items: [bank] }
    else if (path === '/problems/fork-fixture') data = problem
    else if (path === '/problems/fork-fixture/fork') {
      problemForks.push({ body: request.postDataJSON(), key: request.headers()['idempotency-key'] })
      if (request.postDataJSON().slug === 'occupied') return route.fulfill({status:409,contentType:'application/json',body:JSON.stringify({error:{code:'slug_exists',message:'题号已存在'}})})
      if (failProblem) { failProblem = false; return fail() }
      data = { ...problem, slug: 'fork-copy', currentRevision: { ...revision, revisionNo: 1, state: 'draft' } }
    } else if (path === '/problems/fork-fixture/editor') data = { ...problem, version: 1 }
    else if (path === '/problems/fork-copy/editor') data = { ...problem, slug: 'fork-copy', version: 1, currentRevision: { ...revision, revisionNo: 1, state: 'draft' } }
    else if (path === `/submissions/${id(11)}` || path === `/submissions/${id(12)}`) data = { ...submission, temporary: path.endsWith(id(11)), id: path.split('/').at(-1) }
    else if (path === `/submissions/${id(11)}/fork`) {
      temporaryForks.push(request.headers()['idempotency-key'])
      if (failTemporary) { failTemporary = false; return fail() }
      await temporaryResponse
      data = { typeCode: 'traditional', language: 'cpp/17', timeLimitMs: 2500, memoryLimitKb: 65536, files: copied }
    } else if (path === `/personal/files/${id(20)}/raw`) return route.fulfill({ contentType: 'text/plain', body: input })
    else if (path === '/submissions/temporary/files') {
      const form = await new Response(request.postDataBuffer(), { headers: { 'Content-Type': request.headers()['content-type'] } }).formData()
      const batch = await Promise.all(form.getAll('files').map(async f => ({ name: f.name, bytes: Buffer.from(await f.arrayBuffer()) })))
      if (batch[0].name === '1.in' && failEdit) { failEdit = false; return fail() }
      uploads.push(batch)
      data = { items: batch.map((f, n) => file(100 + uploads.length * 10 + n, f.name, f.bytes)) }
    } else if (path === '/submissions/temporary') { posts.push(request.postDataJSON()); data = submission }
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ data }) })
  })
  const page = await context.newPage()
  page.setDefaultTimeout(12000)
  page.on('pageerror', e => errors.push(e.message))
  await page.goto(`${base}/problems/fork-fixture`)
  await page.locator('.side-actions').waitFor()
  assert.equal(await page.getByRole('button', { name: '克隆题目', exact: true }).count(), 0)
  await page.goto(`${base}/problems/fork-fixture/edit`)
  const fork = page.locator('.editor-manage-actions').getByRole('button', { name: '克隆题目', exact: true })
  await fork.click()
  const dialog = page.getByRole('dialog', { name: '克隆题目', exact: true })
  const target = dialog.getByRole('textbox', { name: '新题号（slug）', exact: true })
  const confirm = dialog.getByRole('button', { name: '克隆题目', exact: true })
  assert(await dialog.evaluate(el => el.matches(':modal')))
  assert.equal(problemForks.length, 0, 'opening the dialog must not create a problem')
  await confirm.click()
  assert.equal(await target.getAttribute('aria-invalid'), 'true')
  await target.fill('bad/slug')
  await confirm.click()
  assert.equal(problemForks.length, 0, 'invalid slugs must not request verification or copying')
  await dialog.getByRole('button', { name: '取消', exact: true }).click()
  await fork.click()
  await target.fill('occupied')
  await confirm.click()
  await dialog.getByRole('alert').waitFor()
  assert.equal(await target.inputValue(), 'occupied')
  await target.fill('fork-copy')
  await confirm.click()
  await dialog.getByRole('alert').waitFor()
  assert.equal(await target.inputValue(), 'fork-copy')
  await confirm.click()
  await page.waitForURL('**/problems/fork-copy/edit')
  await page.locator('.editor-manage-actions').getByRole('button', { name: '克隆题目', exact: true }).waitFor()
  assert.equal(problemForks.length, 3)
  assert.deepEqual(problemForks[1].body, { revisionId: revision.id, slug: 'fork-copy' })
  assert(problemForks[1].key)
  assert.equal(problemForks[1].key, problemForks[2].key)
  assert.notEqual(problemForks[0].key, problemForks[1].key, 'changing the target uses a new idempotency key')
  await page.goto(`${base}/submissions/${id(12)}`)
  await page.locator('h1').waitFor()
  assert.equal(await page.getByRole('link', { name: '复制临时提交', exact: true }).count(), 0)
  await page.goto(`${base}/submissions/${id(11)}`)
  await page.getByRole('link', { name: '复制临时提交', exact: true }).click()
  await page.locator('.notification-error').waitFor()
  await page.locator('.notification-error .notification-close').click()
  await page.getByRole('button', { name: '重试', exact: true }).click()
  await page.locator('.fork-loading-overlay').waitFor()
  assert.equal(await page.locator('.temporary-submission').getAttribute('aria-busy'), 'true')
  assert(await page.locator('.temporary-workspace').evaluate(el => Boolean(el.closest('[inert]'))), 'fork blocks all editor input')
  await page.screenshot({ path: '/tmp/hsoj-fork-loading.png' })
  releaseTemporary()
  await page.locator('.fork-loading-overlay').waitFor({ state: 'hidden' })
  await page.locator('.file-name').filter({ hasText: '1.in' }).waitFor()
  assert.equal(temporaryForks.length, 2)
  assert(temporaryForks[0])
  assert.equal(temporaryForks[0], temporaryForks[1])
  assert.equal(await page.locator('.uploaded-file').count(), 4)
  assert.equal(await page.locator('.plain-preview').innerText(), '1'.repeat(1024))
  assert.equal(await page.locator('.execution-options input').first().inputValue(), '2500')
  assert.equal(await page.locator('.execution-options input').nth(1).inputValue(), '64')
  const run = page.getByRole('button', { name: '开始测试', exact: true })
  assert(await run.isDisabled(), 'fork never copies contestant source')
  const edit = page.getByRole('button', { name: '编辑文件', exact: true })
  await page.locator('.file-name').filter({ hasText: 'huge.in' }).click()
  assert(await edit.isDisabled(), 'large files are replaced by upload, not silently truncated')
  await page.locator('.file-name').filter({ hasText: '1.in' }).click()
  await edit.click()
  const fileDialog = page.locator('.temporary-file-editor'), text = fileDialog.locator('textarea')
  await text.waitFor()
  assert.equal((await text.inputValue()).length, 2048, 'explicit editing loads complete bytes')
  await text.fill('cancelled')
  await fileDialog.getByRole('button', { name: '取消', exact: true }).click()
  assert.equal(uploads.length, 0)
  await edit.click()
  await text.fill('changed\n')
  await fileDialog.getByRole('button', { name: '保存文件', exact: true }).click()
  await page.locator('.notification-error').waitFor()
  assert.equal(await text.inputValue(), 'changed\n', 'failed save preserves local edits')
  await page.locator('.notification-error .notification-close').click()
  await fileDialog.getByRole('button', { name: '保存文件', exact: true }).click()
  await fileDialog.waitFor({ state: 'hidden' })
  assert.equal(await page.locator('.plain-preview').innerText(), 'changed\n')
  assert.equal(uploads.length, 1)
  await page.getByRole('button', { name: /上传文件 \/ 链接/ }).click()
  const popover = page.locator('.problem-upload-popover')
  await popover.waitFor()
  await popover.getByRole('button', { name: /直接上传文件/ }).click()
  await popover.locator('input[type=file]').setInputFiles({ name: 'main.cpp', mimeType: 'text/plain', buffer: Buffer.from('int main(){}') })
  await popover.getByRole('button', { name: '提交', exact: true }).click()
  await page.waitForFunction(() => !document.querySelector('.temporary-workspace button[type=submit]').disabled)
  await run.click()
  await page.waitForURL(`**/submissions/${id(11)}`)
  assert.equal(posts.length, 1)
  assert.equal(posts[0].timeLimitMs, 2500)
  assert.equal(posts[0].memoryLimitKb, 65536)
  assert.equal(posts[0].files.length, 4)
  assert.notEqual(posts[0].files.find(f => f.name === '1.in').fileId, copied[0].fileId)
  assert.equal(posts[0].source, 'int main(){}')
  assert.equal(posts[0].sourceFileId, undefined)
  assert.deepEqual(errors, [])
  console.log('PASS custom fork slug, validation/cancel/conflict/retry, temporary-only action, data/config copy, full-text editing, cancel/failure preservation, new source and independent UUIDs')
} finally { await browser.close() }
