// Local fixtures only: no live submissions, storage, or CAPTCHA requests.
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import JSZip from 'jszip'

const base = process.env.SMOKE_URL
assert(base)
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const user = { id: id(1), email: 'answers@example.com', displayName: 'Author', role: 'admin', isActive: true, preferredLocale: 'zh-CN' }
const token = [Buffer.from('{"alg":"HS256"}').toString('base64url'), Buffer.from(JSON.stringify({ sub: user.id, exp: Math.floor(Date.now()/1000)+3600 })).toString('base64url'), 'signature'].join('.')
const revision = { id: id(2), revisionNo: 1, typeCode: 'output_only', typeConfig: {}, timeLimitMs: 1000, memoryLimitKb: 262144, visibility: 'public', state: 'active', publishedAt: new Date().toISOString(), branches: [{ branch: 'Default', language: 'en-US', title: 'Answer files', statementMode: 'markdown', statement: 'Submit answer1.out and answer2.out.' }] }
const problem = { id: id(3), slug: 'answer-files', ownerId: user.id, currentRevisionId: revision.id, currentRevision: revision, revisions: [revision], grants: [], permissions: { edit: true, assignPermissions: true }, tags: [], difficulty: 0, languages: [], submissionFiles: ['answer1.out', 'answer2.out'] }
const contest = { id: id(4), domainId: '0', name: 'Answer contest', permissions: { manage: true, readProblems: true, submit: true, scoreboard: true, registered: true }, startsAt: new Date(Date.now()-3600000).toISOString(), endsAt: new Date(Date.now()+3600000).toISOString(), format: 'fully_open', visibility: 'global', participation: 'open', scoreBasis: 'best', scoreboardVisibility: 'live', ownScoreVisible: true, createdBy: user.id, createdAt: new Date().toISOString(), problems: [{ label: 'A', problemSlug: problem.slug }] }
const writes = [], errors = []
let submission
const browser = await chromium.launch({ headless: true })
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1100 } })
  await context.addInitScript(token => {
    localStorage.setItem('oj.accessToken', token)
    localStorage.setItem('oj.locale', 'zh-CN')
    localStorage.setItem('oj.theme', 'dark')
    localStorage.setItem('oj.submission.disableAdvancedEditor', 'true')
  }, token)
  const linkedZipBuf = await new JSZip()
    .file('answer1.out', 'linked first')
    .file('answer2.out', 'linked second')
    .generateAsync({ type: 'nodebuffer' })

  await context.route(/\/api\//, async route => {
    const request = route.request()
    const pathname = new URL(request.url()).pathname
    if (!pathname.startsWith('/api/')) return route.continue()
    const path = pathname.replace(/^\/api/, '')
    let data = { items: [] }
    if (path === '/auth/recaptcha-policy') data = { deploymentEnabled: false, revision: { revisionNo: 1, enabled: {} }, catalog: [] }
    else if (path === '/auth/me') data = user
    else if (path === '/auth/refresh') data = { user, accessToken: token }
    else if (path === `/problems/${problem.slug}`) data = problem
    else if (path === `/contests/${contest.id}`) data = contest
    else if (path === `/contests/${contest.id}/problems/A`) data = { problem }
    else if (path === '/domains/0') data = { id: '0', name: 'HsOJ', kind: 'root' }
    else if (path === '/domains/0/me') data = { domainId: '0', userId: user.id, isMember: true, role: 'owner', allowPermissions: [], denyPermissions: [], globalAllowPermissions: [], globalDenyPermissions: [] }
    else if (path === '/personal/files/import/domains') data = { domains: ['zip4.tempfilestorage.link'] }
    else if (path === '/personal/files/import' && request.method() === 'POST') {
      const body = request.postDataJSON()
      assert.equal(body.category, 'userdata')
      data = {
        id: id(20),
        category: 'userdata',
        ownerId: user.id,
        name: 'linked-answers.zip',
        objectKey: 'linked-answers',
        contentType: 'application/zip',
        checksum: 'abc',
        size: linkedZipBuf.length,
        createdAt: new Date().toISOString(),
      }
    } else if (path === `/personal/files/${id(20)}/raw`) {
      await route.fulfill({ status: 200, contentType: 'application/zip', body: linkedZipBuf })
      return
    } else if (path.startsWith('/uploads/') && path.endsWith('/events')) {
      await route.fulfill({ status: 200, contentType: 'text/event-stream', body: 'event: stream.open\ndata: {}\n\n' })
      return
    } else if (path.endsWith('/scoreboard')) data = { entries: [], problems: [], freeze: { isFrozen: false, bypassed: false } }
    else if (request.method() === 'POST' && (path === '/submissions' || path.endsWith('/submit'))) {
      const contentType = request.headers()['content-type']
      assert.match(contentType, /^multipart\/form-data; boundary=/)
      const form = await new Response(request.postDataBuffer(), { headers: { 'Content-Type': contentType } }).formData()
      const metadata = JSON.parse(form.get('metadata'))
      assert.equal(metadata.language, undefined)
      assert.equal(metadata.source, undefined)
      const files = await Promise.all(form.getAll('answers').map(async file => ({ name: file.name, text: await file.text(), bytes: file.size })))
      writes.push({ path, metadata, files })
      const rev = { id: id(8), revisionNo: 1, jobId: id(9), runId: 'run', status: 'queued', verdict: 'queued', verdictCode: 'pending', createdAt: new Date().toISOString(), caseResults: [] }
      submission = { id: id(7), userId: user.id, problemSlug: problem.slug, problemTitle: 'Answer files', language: 'output_only', sourceAvailable: true, codePermission: 'owner', source: '', answers: files.map(file => ({ ...file, fileId: id(10), preview: file.text.slice(0, 1024), truncated: file.bytes > 1024 })), currentRevision: rev, revisions: [rev] }
      data = submission
    } else if (path === `/submissions/${id(7)}`) data = submission
    else if (path.endsWith('/events')) {
      await route.fulfill({ status: 200, contentType: 'text/event-stream', body: '' })
      return
    }
    await route.fulfill({ status: request.method() === 'POST' && data === submission ? 202 : 200, contentType: 'application/json', body: JSON.stringify({ data }) })
  })
  const page = await context.newPage()
  page.on('pageerror', error => errors.push(error.message))
  const editor = page.locator('.answer-editor')
  const submit = page.getByRole('button', { name: '提交', exact: true })
  const select = async n => editor.getByRole('tab', { name: new RegExp(`answer${n}\.out`) }).click()
  const open = async () => {
    await page.goto(`${base}/problems/${problem.slug}/submit`)
    try { await editor.waitFor({ timeout: 15000 }) } catch (error) {
      console.error({ url: page.url(), errors, body: (await page.locator('body').innerText()).slice(0, 3500) })
      throw error
    }
  }
  const send = async () => { await submit.click(); await page.waitForURL(`**/submissions/${id(7)}`) }
  const uploadViaMenu = async (files) => {
    await page.locator('.submit-upload-actions button.problem-upload-button').click()
    const popover = page.locator('.problem-upload-popover')
    await popover.waitFor()
    await popover.getByRole('button', { name: /直接上传文件/ }).click()
    await popover.locator('input[type=file]').setInputFiles(files)
    await popover.getByRole('button', { name: '提交', exact: true }).click()
  }

  console.log('Output-only manual tabs require no programming language')
  await open()
  assert.equal(await page.locator('.language-picker').count(), 0)
  assert.equal(await submit.isDisabled(), true)
  await editor.locator('textarea').fill('manual first\n')
  await select(2)
  await editor.locator('textarea').fill('manual second\n')
  await select(1)
  assert.equal(await editor.locator('textarea').inputValue(), 'manual first\n')
  await send()
  assert.deepEqual(writes[0].files.map(file => file.text), ['manual first\n', 'manual second\n'])

  console.log('One multipart submission keeps full multi-file uploads and 1 KiB previews')
  await open()
  const full = '中'.repeat(1000) + '\nFULL_END'
  await uploadViaMenu([
    { name: 'answer1.out', mimeType: 'application/octet-stream', buffer: Buffer.from(full) },
    { name: 'answer2.out', mimeType: 'application/octet-stream', buffer: Buffer.from('') },
  ])
  await page.locator('.upload-queue').waitFor()
  await page.waitForFunction(() => document.querySelector('.answer-editor textarea')?.readOnly)
  assert(Buffer.byteLength(await editor.locator('textarea').inputValue()) <= 1024)
  assert.equal(await editor.locator('textarea').isEditable(), false)
  await send()
  assert.equal(writes.length, 2)
  assert.equal(writes[1].files[0].text, full)
  assert.equal(writes[1].files[1].bytes, 0)

  console.log('ZIP failures preserve drafts; complete ZIPs overwrite matching tabs')
  await open()
  await editor.locator('textarea').fill('keep original')
  const partial = new JSZip().file('answer1.out', 'must not replace')
  await uploadViaMenu({ name: 'partial.zip', mimeType: 'application/zip', buffer: await partial.generateAsync({ type: 'nodebuffer' }) })
  await editor.getByRole('alert').waitFor()
  assert.equal(await editor.locator('textarea').inputValue(), 'keep original')
  const zip = new JSZip().file('answer1.out', 'zip first').file('answer2.out', 'zip second')
  await uploadViaMenu({ name: 'complete.zip', mimeType: 'application/zip', buffer: await zip.generateAsync({ type: 'nodebuffer' }) })
  await page.waitForFunction(() => document.querySelector('.answer-editor textarea')?.value === 'zip first')
  await send()
  assert.deepEqual(writes[2].files.map(file => file.text), ['zip first', 'zip second'])

  console.log('Link import loads output-only answer ZIP through unified userdata import')
  await open()
  await page.locator('.submit-upload-actions button.problem-upload-button').click()
  const linkPopover = page.locator('.problem-upload-popover')
  await linkPopover.waitFor()
  await linkPopover.getByRole('button', { name: /从链接上传/ }).click()
  await linkPopover.locator('textarea').fill('https://zip4.tempfilestorage.link/public/fixture/answers.zip')
  await linkPopover.getByRole('button', { name: '提交', exact: true }).click()
  await page.waitForFunction(() => document.querySelector('.answer-editor textarea')?.value === 'linked first')
  await send()
  assert.deepEqual(writes[3].files.map(file => file.text), ['linked first', 'linked second'])

  console.log('Contest submissions share the same answer editor and multipart transport')
  await page.goto(`${base}/contests/${contest.id}/problems/A/submit`)
  await editor.waitFor()
  await uploadViaMenu([
    { name: 'answer1.out', mimeType: 'text/plain', buffer: Buffer.from('contest first') },
    { name: 'answer2.out', mimeType: 'text/plain', buffer: Buffer.from('contest second') },
  ])
  await send()
  assert.equal(writes[4].path, `/contests/${contest.id}/submit`)
  assert.equal(writes[4].metadata.problemLabel, 'A')
  assert.equal(writes.length, 5)
  assert.deepEqual(errors, [])
  console.log('Output answer browser checks passed')
} finally { await browser.close() }
