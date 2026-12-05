// Isolated fixtures: direct IDE submissions, persistent editor instances and compact forms.
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { chromium } from 'playwright'
const base = process.env.SMOKE_URL
assert(base)
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const user = { id: id(1), displayName: 'IDE user', role: 'user', isActive: true }
const token = `header.${Buffer.from(JSON.stringify({ sub: user.id, exp: 1999999999 })).toString('base64url')}.signature`
const languages = ['17', '14', '20'].map(version => ({ language: 'cpp', version, options: '-O2', template: `// C++ ${version}\nint main() {}` })).concat([{ language: 'python', version: '3', template: 'print(0)' }, { language: 'go', version: '', template: 'package main\nfunc main() {}' }])
const make = (slug, typeCode, typeConfig = {}, samples = [{ input: '1 2\n', output: '3\n' }]) => ({ id: id(3), slug, ownerId: user.id, languages, currentRevisionId: id(4), currentRevision: { id: id(4), revisionNo: 1, typeCode, typeConfig, timeLimitMs: 1000, memoryLimitKb: 262144, branches: [{ branch: 'Default', language: 'zh-CN', title: `题目 ${slug}`, statementMode: 'markdown', statement: '题目说明。\n\n' + '独立题面与编辑器。\n\n'.repeat(20), samples }] }, revisions: [], permissions: { edit: false, assignPermissions: false }, tags: [] })
const problems = new Map([
  ['standard', make('standard', 'traditional', {}, [{ input: '1 2\n', output: '3\n' }, { input: 'empty answer\n', output: '' }, { input: 'no answer\n', output: null }])], ['interactive', make('interactive', 'interactive', { interactor: { text: 'int main(){}' } })],
  ...['dual_source', 'shared_source', 'single_source'].map(mode => [mode, make(mode, 'communication', { interactor: { text: 'int main(){}' }, communication: { mode } })]),
  ['answers', { ...make('answers', 'output_only'), languages: [], submissionFiles: ['answer1.out', 'answer2.out'] }],
  ['empty', { ...make('empty', 'traditional'), languages: [] }],
  ['empty-answers', { ...make('empty-answers', 'output_only'), languages: [] }],
])
const submissions = new Map(), writes = [], runs = [], detailQueries = [], errors = []
let failNext = false, serial = 100, authenticated = true
const browser = await chromium.launch({ headless: true })
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, permissions: ['clipboard-read', 'clipboard-write'] })
  await context.addInitScript(token => {
    window.__ideTransitions = []
    document.addEventListener('transitionrun', event => {
      if (event.target instanceof HTMLElement && event.target.classList.contains('ide-page') && event.propertyName === 'opacity') {
        window.__ideTransitions.push(event.target.classList.contains('ide-workspace-leave-active') ? 'leave' : 'enter')
      }
    })
    localStorage.setItem('oj.accessToken', token); localStorage.setItem('oj.locale', 'zh-CN'); localStorage.setItem('oj.theme', 'dark'); localStorage.setItem('oj.submission.disableAdvancedEditor', 'true') }, token)
  await context.route(/\/api\//, async route => {
    const request = route.request(), url = new URL(request.url()), path = url.pathname.slice(4)
    if (!url.pathname.startsWith('/api/')) return route.continue()
    let data = { items: [] }
    if (path.startsWith('/auth/') && !authenticated) return route.fulfill({ status: 401, contentType: 'application/json', body: JSON.stringify({ error: { code: 'unauthorized' } }) })
    if (path === '/auth/me') data = user
    else if (path === '/auth/refresh') data = { user, accessToken: token }
    else if (path === '/domains/0') data = { id: '0', name: 'HsOJ', kind: 'root' }
    else if (path === '/auth/recaptcha-policy') data = { revision: { revisionNo: 1, enabled: { fixture: false } }, catalog: [{ operationId: 'fixture', family: 'read', method: 'GET', path: '/problems/{slug}', captcha: { version: 3, action: 'read', defaultEnabled: false, availability: 'enabled' } }], groups: ['read'], deploymentEnabled: false }
    else if (path === '/teams') data = { items: [{ id: id(8), name: '训练团队', kind: 'team' }], total: 1 }
    else if (path === '/problems/catalog/languages') data = { items: languages.map(item => ({ ...item, displayName: item.language === 'cpp' ? `C++ ${item.version}` : 'Python 3' })) }
    else if (path.startsWith('/problems/') && path.endsWith('/ide/run')) { const body = request.postDataJSON(); runs.push(body); data = { verdict: 'accepted', stdout: body.expectedOutput ?? '3\n', stderr: '' } }
    else if (path.startsWith('/problems/')) { detailQueries.push({ slug: path.split('/')[2], published: url.searchParams.get('published') }); data = problems.get(path.split('/')[2]) }
    else if (path === '/submissions' && request.method() === 'POST') {
      let body, files
      if (request.headers()['content-type'].includes('multipart/form-data')) {
        const form = await new Response(request.postDataBuffer(), { headers: { 'Content-Type': request.headers()['content-type'] } }).formData()
        body = JSON.parse(form.get('metadata'))
        files = await Promise.all(form.getAll('answers').map(async file => ({ name: file.name, text: await file.text(), size: file.size })))
      } else body = request.postDataJSON()
      writes.push({ body, files })
      if (failNext) { failNext = false; return route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: { code: 'judge_unavailable' } }) }) }
      const rev = { id: id(serial++), revisionNo: 1, status: 'done', verdict: 'accepted', verdictCode: 'accepted', score: 100, cases: [], createdAt: new Date().toISOString(), finishedAt: new Date().toISOString() }
      data = { id: id(serial++), userId: user.id, problemSlug: body.problemSlug, problemId: id(3), language: body.language || 'output_only', source: body.source || '', sourceAvailable: true, codePermission: 'owner', currentRevision: rev, revisions: [rev] }
      submissions.set(data.id, data)
    } else if (/^\/submissions\/[^/]+$/.test(path)) data = submissions.get(path.split('/')[2])
    else if (path.startsWith('/uploads/') && path.endsWith('/events')) return route.fulfill({ contentType: 'text/event-stream', body: 'event: stream.open\ndata: {}\n\n' })
    else if (path.endsWith('/events')) return route.fulfill({ contentType: 'text/event-stream', body: '' })
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ data }) })
  })
  const page = await context.newPage()
  page.setDefaultTimeout(15000)
  page.on('pageerror', error => { errors.push(error.message); console.error('Browser runtime error', error.stack) })
  const chooseLanguage = async (language, version) => {
    const label = version ? `${language} ${version}` : language
    await page.locator('.language-trigger').click()
    await page.locator('.language-popover .language-option').getByText(label, { exact: true }).click()
  }
  const editor = page.locator('.plain-code-editor')
  const capture = process.env.IDE_SCREENSHOT_DIR || '/tmp/hsoj-ide-captures'
  await mkdir(capture, { recursive: true })
  const expectViewport = async () => {
    await page.waitForFunction(() => {
      const root = document.querySelector('.ide-page'), rect = root?.getBoundingClientRect()
      return rect && Math.abs(rect.left) < 1 && Math.abs(rect.top) < 1 && Math.abs(rect.width - innerWidth) < 1 && Math.abs(rect.height - innerHeight) < 1
    })
    assert.equal(await page.locator('.app-shell').count(), 0, 'IDE uses the viewport without the site or team navigation shell')
    assert.equal(await page.locator('.ide-fullscreen').count(), 0, 'there is no fullscreen toggle')
    assert.equal(await page.evaluate(() => document.body.style.overflow), 'hidden')
  }
  await page.goto(`${base}/problems/standard/ide`)
  await editor.waitFor()
  assert(detailQueries.some(query => query.slug === 'standard' && query.published === 'true'), 'IDE loads the published problem revision')
  await expectViewport()
  assert((await page.evaluate(() => window.__ideTransitions)).includes('enter'), 'opening the IDE animates its entry')
  assert.equal(await page.locator('.ide-heading').getByRole('button', { name: '运行', exact: true }).count(), 0)
  assert(await page.locator('.ide-heading').getByRole('button', { name: '提交', exact: true }).isEnabled())
  assert.equal(await page.locator('.language-trigger').innerText(), 'C++ 17')
  await editor.fill('int main() {} // edited')
  await chooseLanguage('C++', '20')
  let dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: '取消', exact: true }).click()
  assert.equal(await page.locator('.language-trigger').innerText(), 'C++ 17')
  assert.equal(await editor.inputValue(), 'int main() {} // edited')
  await chooseLanguage('C++', '20')
  await dialog.getByRole('button', { name: '确定', exact: true }).click()
  assert((await editor.inputValue()).startsWith('// C++ 20'))
  await chooseLanguage('C++', '17')
  await page.locator('.language-trigger').click()
  await page.locator('.language-popover .language-option').getByText('Go', { exact: true }).click()
  assert.equal(await page.locator('.language-trigger').innerText(), 'Go')
  await chooseLanguage('C++', '17')
  const source = 'int main() { return 0; } // workspace source'
  await editor.fill(source)
  const split = page.locator('.ide-layout'), divider = split.getByRole('separator'), left = split.locator('.split-pane__left')
  const initial = await left.boundingBox(), handle = await divider.boundingBox()
  await page.mouse.move(handle.x + 6, handle.y + 40); await page.mouse.down(); await page.mouse.move(handle.x + 86, handle.y + 40, { steps: 8 }); await page.mouse.up()
  assert((await left.boundingBox()).width > initial.width + 60)
  const moved = await divider.boundingBox(), area = await split.boundingBox()
  await page.mouse.move(moved.x + 6, moved.y + 40); await page.mouse.down(); await page.mouse.move(area.x + 2, moved.y + 40, { steps: 10 }); await page.mouse.up()
  assert.equal(await left.getAttribute('aria-hidden'), 'true')
  assert.equal((await left.boundingBox()).width, 0)
  await page.getByRole('button', { name: '展开题面', exact: true }).click()
  assert((await left.boundingBox()).width > 100)
  await divider.focus(); await divider.press('Home')
  assert.equal(await page.evaluate(() => localStorage.getItem('oj.ide.split')), '0')
  await divider.press('Enter')
  assert((await left.boundingBox()).width > 100)
  assert.equal(await editor.inputValue(), source)

  await page.getByRole('checkbox', { name: '加载编辑器', exact: true }).check()
  await page.locator('.monaco-editor').waitFor()
  await page.locator('.monaco-editor textarea').focus()
  await page.keyboard.press('ControlOrMeta+End')
  await page.keyboard.insertText('\n// model survives resize')
  await page.evaluate(() => { window.__ideEditor = document.querySelector('.monaco-editor') })
  await page.setViewportSize({ width: 1280, height: 900 })
  await expectViewport()
  assert(await page.evaluate(() => window.__ideEditor === document.querySelector('.monaco-editor')))
  await page.setViewportSize({ width: 1440, height: 1000 })
  await expectViewport()
  const run = page.locator('.ide-tabs-row').getByRole('button', { name: '运行', exact: true })
  const runBounds = await run.boundingBox(), sampleRow = await page.locator('.ide-tabs-row').boundingBox()
  assert(Math.abs(runBounds.x + runBounds.width - sampleRow.x - sampleRow.width) <= 2)
  await page.locator('.ide-input textarea').fill('1 2\n')
  assert.equal(await page.locator('.ide-expected-output').innerText(), '3\n')
  await run.click()
  await page.locator('.ide-stdout').waitFor()
  assert.equal(runs.at(-1).language, 'cpp/17')
  assert.equal(runs.at(-1).input, '1 2\n')
  assert.equal(runs.at(-1).expectedOutput, '3\n')
  assert.equal(await page.locator('.ide-result .verdict-badge').count(), 1, 'A compared sample keeps its accepted verdict')
  assert.equal(await page.locator('.ide-run-completed').count(), 0)
  assert(runs.at(-1).source.endsWith('// model survives resize'))
  await page.getByRole('tab', { name: '样例 #2' }).click()
  assert.equal(await page.locator('.ide-expected-output').count(), 1, 'An explicitly empty answer is still displayed')
  assert.equal(await page.locator('.ide-expected-output').innerText(), '')
  const runEmpty = page.waitForResponse(response => new URL(response.url()).pathname.endsWith('/ide/run'))
  await run.click()
  await runEmpty
  await page.locator('.verdict-badge').waitFor()
  assert.equal(runs.at(-1).expectedOutput, '', 'An explicit empty expected output is sent')
  await page.locator('.ide-input textarea').fill('edited empty sample\n')
  const runEdited = page.waitForResponse(response => new URL(response.url()).pathname.endsWith('/ide/run'))
  await run.click()
  await runEdited
  await page.locator('.ide-run-completed').waitFor()
  assert.equal(runs.at(-1).input, 'edited empty sample\n')
  assert(!Object.hasOwn(runs.at(-1), 'expectedOutput'), 'Edited sample input is run without its stale expectation')
  await page.getByRole('tab', { name: '样例 #3' }).click()
  assert.equal(await page.locator('.ide-expected-output').count(), 0, 'Missing output differs from an explicit empty answer')
  await page.getByRole('button', { name: '添加样例' }).click()
  await page.locator('.ide-input textarea').fill('custom input\n')
  const runCustom = page.waitForResponse(response => new URL(response.url()).pathname.endsWith('/ide/run'))
  await run.click()
  await runCustom
  await page.locator('.ide-run-completed').waitFor()
  assert(!Object.hasOwn(runs.at(-1), 'expectedOutput'), 'Custom input is not compared')
  await page.getByRole('tab', { name: '样例 #1' }).click()
  await page.screenshot({ path: `${capture}/ide-fullscreen-dark.png`, fullPage: true })
  await page.keyboard.press('Escape')
  await expectViewport()
  assert(await page.evaluate(() => window.__ideEditor === document.querySelector('.monaco-editor')))
  await page.getByRole('checkbox', { name: '加载编辑器', exact: true }).uncheck()
  assert((await editor.inputValue()).endsWith('// model survives resize'))
  failNext = true
  const failedSubmit = page.waitForResponse(response => new URL(response.url()).pathname === '/api/submissions' && response.status() === 503)
  await page.locator('.ide-heading .ide-submit').click()
  await failedSubmit
  assert((await editor.inputValue()).endsWith('// model survives resize'))
  await page.locator('.notification-error .notification-close').click()
  await page.locator('.notification-error').waitFor({ state: 'hidden' })
  await page.locator('.ide-heading .ide-submit').click()
  await page.waitForURL('**/submissions/*')
  await page.locator('.ide-page').waitFor({ state: 'hidden' })
  assert((await page.evaluate(() => window.__ideTransitions)).includes('leave'), 'successful submission animates leaving the IDE')
  assert.equal(await page.evaluate(() => document.body.style.overflow), '', 'Leaving the IDE must restore document scrolling')
  assert.equal(writes.at(-1).body.language, 'cpp/17')
  assert(writes.at(-1).body.source.endsWith('// model survives resize'))

  for (const slug of ['standard', 'interactive', 'dual_source', 'shared_source', 'single_source']) {
    await page.goto(`${base}/problems/${slug}/submit`)
    await page.locator('.submit-options').waitFor()
    await page.getByRole('checkbox', { name: '加载编辑器', exact: true }).uncheck()
    assert.equal(await page.locator('.submit-toolbar-row').count(), 2)
    const primary = await page.locator('.submit-toolbar-primary').boundingBox(), secondary = await page.locator('.submit-toolbar-secondary').boundingBox()
    assert(Math.abs(primary.y + primary.height - secondary.y) <= 1, 'Toolbar rows must be stacked without a gap')
    const toolbar = await page.locator('.submit-options').boundingBox(), code = await page.locator('.submission-editors').boundingBox()
    assert(Math.abs(toolbar.y + toolbar.height - code.y) <= 1, 'The two toolbar rows must meet the editor without a gap')
    assert(Math.abs((await page.locator('.editor-card').first().boundingBox()).y - code.y) <= 1, 'Code cards must not inherit external margins or padding')
    await page.locator('.submission-domain .n-base-selection').click()
    await page.locator('.n-base-select-option').filter({ hasText: '训练团队' }).click()
    await page.getByRole('checkbox', { name: '开源本次提交', exact: true }).check()
    assert(await page.getByRole('checkbox', { name: '公开到题目可见域', exact: true }).isChecked(), 'enabling source sharing also publishes a private record')
    await page.locator('.submit-upload-actions .problem-upload-button').first().click()
    const popover = page.locator('.problem-upload-popover')
    await popover.waitFor()
    await popover.getByRole('button', { name: /直接上传文件/ }).click()
    await popover.locator('input[type=file]').setInputFiles({ name: 'main.cpp', mimeType: 'text/plain', buffer: Buffer.from(`int main() {} // ${slug}`) })
    await popover.getByRole('button', { name: '提交', exact: true }).click()
    await page.waitForFunction((expected) => !document.querySelector('.submit-button')?.disabled || expected !== undefined, slug)
    if (slug === 'dual_source') {
      await page.locator('.submit-upload-actions .problem-upload-button').nth(1).click()
      await popover.waitFor()
      await popover.getByRole('button', { name: /直接上传文件/ }).click()
      await popover.locator('input[type=file]').setInputFiles({ name: 'partner.cpp', mimeType: 'text/plain', buffer: Buffer.from('int main() {} // B') })
      await popover.getByRole('button', { name: '提交', exact: true }).click()
    }
    assert.equal(await page.locator('.submit-upload-actions .problem-upload-button').count(), slug === 'dual_source' ? 2 : 1)
    await page.getByRole('button', { name: '提交', exact: true }).click()
    await page.waitForURL('**/submissions/*')
    assert.equal(writes.at(-1).body.teamId, id(8))
    assert.equal(writes.at(-1).body.isPublic, true)
    assert.equal(writes.at(-1).body.openSource, true)
    assert.equal(writes.at(-1).body.source, `int main() {} // ${slug}`)
    assert.equal(writes.at(-1).body.partnerSource, slug === 'dual_source' ? 'int main() {} // B' : undefined)
  }

  await page.getByRole('button', { name: '源代码', exact: true }).click()
  await page.locator('.source-head .copy-source').waitFor()
  assert.equal(await page.locator('.source-meta').innerText(), 'C++ 17')
  const head = await page.locator('.source-head').boundingBox(), pre = await page.locator('.source-code pre').boundingBox()
  assert(Math.abs(head.y + head.height - pre.y) <= 1)
  await page.locator('.copy-source').click()
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), 'int main() {} // single_source')
  assert((await page.locator('.copy-source').innerText()).includes('已复制'))
  await page.screenshot({ path: `${capture}/source-header-dark.png`, fullPage: true })
  await page.getByRole('button', { name: '切换明暗主题', exact: true }).click()
  await page.waitForTimeout(300)
  await page.screenshot({ path: `${capture}/source-header-light.png`, fullPage: true })

  await page.goto(`${base}/problems/answers/ide`)
  await page.locator('.answer-editor').waitFor()
  assert.equal(await page.locator('.submit-toolbar-row').count(), 2)
  assert.equal(await page.locator('.language-picker').count(), 0)
  await page.locator('.submit-upload-actions .problem-upload-button').click()
  const ansPopover = page.locator('.problem-upload-popover')
  await ansPopover.waitFor()
  await ansPopover.getByRole('button', { name: /直接上传文件/ }).click()
  const full = 'x'.repeat(2000) + '\nFULL_BYTES'
  await ansPopover.locator('input[type=file]').setInputFiles([{ name: 'answer1.out', mimeType: 'text/plain', buffer: Buffer.from(full) }, { name: 'answer2.out', mimeType: 'text/plain', buffer: Buffer.from('second') }])
  await page.screenshot({ path: '/home/cyril/.gemini/antigravity/brain/ac459888-8542-4278-8e1e-e3eb771cb6f5/captures/unified-upload-answers-light.png', fullPage: true, animations: 'disabled' })
  await ansPopover.getByRole('button', { name: '提交', exact: true }).click()
  const preview = page.locator('.answer-editor textarea')
  await preview.waitFor()
  await page.waitForFunction(() => document.querySelector('.answer-editor textarea')?.readOnly)
  assert(Buffer.byteLength(await preview.inputValue()) <= 1024)
  await page.getByRole('checkbox', { name: '加载编辑器', exact: true }).check()
  await page.locator('.answer-editor .monaco-editor').waitFor()
  assert.equal(await page.locator('.answer-editor .code-editor').getAttribute('aria-readonly'), 'true')
  await page.locator('.answer-editor .monaco-editor textarea').focus()
  await page.keyboard.insertText('SHOULD_NOT_EDIT')
  assert(!(await page.locator('.answer-editor .view-lines').innerText()).includes('SHOULD_NOT_EDIT'))
  await page.locator('.ide-heading .ide-submit').click()
  await page.waitForURL('**/submissions/*')
  assert.equal(writes.at(-1).files[0].text, full)
  assert.equal(writes.at(-1).files.length, 2)
  assert.equal(writes.at(-1).body.language, undefined)

  await page.goto(`${base}/problems/empty-answers/submit`)
  await page.locator('.answer-editor [role=status]').waitFor()
  assert(await page.getByRole('button', { name: '提交', exact: true }).isDisabled())
  await page.goto(`${base}/problems/empty/submit`)
  await page.locator('.language-trigger').waitFor()
  assert(await page.locator('.language-trigger').isDisabled())
  assert(await page.getByRole('button', { name: '提交', exact: true }).isDisabled())
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(`${base}/problems/dual_source/submit`)
  await page.locator('.submission-editors').waitFor()
  assert.equal(await page.locator('.submit-toolbar-row').count(), 2)
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await page.screenshot({ path: `${capture}/submit-mobile.png`, fullPage: true })
  await page.goto(`${base}/problems/standard/ide`)
  await page.locator('.ide-layout').waitFor()
  await expectViewport()
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await page.screenshot({ path: `${capture}/ide-mobile.png`, fullPage: true })
  await page.keyboard.press('Escape')
  await expectViewport()
  await page.reload()
  await page.locator('.ide-layout').waitFor()
  await expectViewport()

  console.log('IDE entry/exit animation, browser history, scope and reduced-motion navigation')
  await page.locator('.ide-heading .back-link').click()
  await page.waitForURL('**/problems/standard')
  await page.locator('.ide-page').waitFor({state:'hidden'})
  assert.equal(await page.evaluate(()=>document.body.style.overflow),'')
  assert((await page.evaluate(()=>window.__ideTransitions)).includes('leave'))
  const beforeEntry=await page.evaluate(()=>window.__ideTransitions.length)
  await page.getByRole('link',{name:'在线 IDE',exact:true}).click()
  await expectViewport()
  assert((await page.evaluate(start=>window.__ideTransitions.slice(start),beforeEntry)).includes('enter'))
  await page.goBack()
  await page.waitForURL('**/problems/standard')
  await page.locator('.ide-page').waitFor({state:'hidden'})
  assert.equal(await page.evaluate(()=>document.body.style.overflow),'')
  await page.goForward()
  await expectViewport()
  for (const prefix of ['/personal', `/team/${id(8)}`]) {
    await page.goto(`${base}${prefix}/problems/standard/ide`)
    await page.locator('.ide-layout').waitFor()
    await expectViewport()
    assert.equal(await page.locator('.ide-heading .back-link').getAttribute('href'),`${prefix}/problems/standard`)
  }
  await page.emulateMedia({reducedMotion:'reduce'})
  await page.goto(`${base}/problems/standard/ide`)
  await page.locator('.ide-layout').waitFor()
  await expectViewport()
  assert.deepEqual(await page.evaluate(()=>window.__ideTransitions),[],'reduced-motion disables entry animation')
  await page.locator('.ide-heading .back-link').click()
  await page.waitForURL('**/problems/standard')
  await page.locator('.ide-page').waitFor({state:'hidden'})
  assert.deepEqual(await page.evaluate(()=>window.__ideTransitions),[],'reduced-motion disables exit animation')
  assert.equal(await page.evaluate(()=>document.body.style.overflow),'')
  authenticated=false
  await page.evaluate(()=>localStorage.removeItem('oj.accessToken'))
  await page.goto(`${base}/problems/standard/ide`)
  await page.waitForURL('**/login?redirect=**')
  assert.equal(await page.locator('.ide-page').count(),0,'standalone IDE retains the login requirement')
  assert.deepEqual(errors, [])
  console.log('IDE workspace: direct submit and sample run; canonical nested language picker; confirm/cancel; pointer/keyboard divider collapse and restore; default viewport workspace, entry/exit transitions, resize preserves Monaco model, scoped routes, browser history, reduced-motion and login protection; all problem types share two connected toolbar rows; scoped uploads; output-only full bytes and 1 KiB readonly previews; flat source header copies exact source; mobile layout')
} finally { await browser.close() }
