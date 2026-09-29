// Real Vue pages, PDF.js, and editor controls against mocked API/CAPTCHA.
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { writeFile, rm } from 'node:fs/promises'
const browser = await chromium.launch({ headless: true })
const calls = [],
  errors = []
const pdfId = '00000000-0000-4000-8000-000000000009'
let detail
let sequence = 0
function revision(locales) {
  return {
    id: `revision-${++sequence}`,
    revisionNo: sequence,
    problemId: 'p',
    visibility: 'public',
    typeCode: 'traditional',
    typeConfig: {},
    timeLimitMs: 1000,
    memoryLimitKb: 262144,
    locales: structuredClone(
      locales
        .filter((item) => item.title.trim())
        .map(({ reason, ...content }) => content),
    ),
    createdBy: 'u',
    reason: 'test',
    createdAt: new Date().toISOString(),
    publishedAt: new Date().toISOString(),
    state: 'active',
  }
}
function update(locales) {
  const rev = revision(locales)
  detail = {
    ...detail,
    currentRevision: rev,
    currentRevisionId: rev.id,
    revisions: [...(detail?.revisions ?? []), rev],
  }
  return detail
}
try {
  const page = await browser.newPage()
  page.on('pageerror', (e) => {
    errors.push(e.message)
    console.error(e.message)
  })

  await page.addInitScript(() => {
    localStorage.setItem('oj.accessToken', 'token')
    localStorage.setItem('oj.locale', 'en-US')
  })
  // Chromium produces a real multipage PDF, exercised by the actual PDF renderer.
  const pdfPage = await browser.newPage()
  await pdfPage.setContent(
    '<h1>Statement PDF page one</h1><div style="break-before:page">Page two</div>',
  )
  const pdf = await pdfPage.pdf()
  await pdfPage.close()
  await page.route('https://www.recaptcha.net/recaptcha/api.js?**', (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      body: "window.n=0;window.grecaptcha={ready:cb=>cb(),render:()=>0,reset:()=>{},execute:async(k,{action})=>action+'-'+(++window.n)};window.__hsojRecaptchaOnload()",
    }),
  )
  // The app's axios base is VITE_API_BASE_URL=/api/ — match by regex so the
  // mocks intercept regardless of the /v1 segment (see problem-meta-smoke).
  await page.route(/localhost:5175\/api\//, async (route) => {
    const req = route.request(),
      path = new URL(req.url()).pathname.replace('/api', ''),
      method = req.method(),
      // multipart uploads have no JSON body — capture raw text for those.
      body =
        path === '/files/upload'
          ? { raw: req.postData() ?? '' }
          : req.postDataJSON()
    calls.push({ path, method, body, headers: req.headers() })
    const reply = (data) =>
      route.fulfill({
        contentType: 'application/json',
        body: JSON.stringify({ data }),
      })
    if (path === '/auth/me')
      return reply({
        id: 'u',
        email: 'author@hsoj.local',
        displayName: 'Author',
        preferredLocale: 'en-US',
        role: 'user',
        defaultCodeOpen: true,
      })
    if (path === '/languages') return reply({ items: [] })
    if (path === '/contests') return reply({ items: [], total: 0 })
    if (path === '/users/u/profile')
      return reply({ displayName: 'Author' })
    if (path === '/problem-banks')
      return reply({
        items: [
          {
            id: 'bank',
            displayName: 'Local',
            isEnabled: true,
            isPrimary: true,
          },
        ],
      })
    if (path === '/problem-types')
      return reply({
        items: [
          { code: 'traditional', displayName: 'Traditional', isEnabled: true },
        ],
      })
    if (path.startsWith('/domains/'))
      return reply({
        id: '0',
        kind: 'global',
        name: 'Global',
        role: 'owner',
        allowPermissions: [],
        denyPermissions: [],
      })
    if (path === '/files/upload')
      return reply({ id: pdfId, contentType: 'application/pdf' })
    if (path === '/files') {
      assert.equal(body.category, 'assets')
      assert.equal(body.contentType, 'application/pdf')
      assert.equal(body.contentBase64, pdf.toString('base64'))
      assert.equal(req.headers()['x-recaptcha-token'], undefined)
      return reply({ id: pdfId, ...body })
    }
    if (path === `/files/${pdfId}/raw`) {
      assert.equal(req.headers().authorization, 'Bearer token')
      assert.equal(req.headers()['x-recaptcha-token'], undefined)
      return route.fulfill({ contentType: 'application/pdf', body: pdf })
    }
    if (path.startsWith('/files/'))
      return route.fulfill({
        status: 404,
        contentType: 'application/json',
        body: JSON.stringify({ error: { code: 'not_found' } }),
      })
    if (path === '/problems' && method === 'POST') {
      assert.ok(body.locales)
      assert.equal(body.locale, undefined)
      assert.equal(body.title, undefined)
      detail = {
        slug: body.slug,
        id: 'p',
        ownerId: 'u',
        bankId: 'bank',
        bank: { displayName: 'Local' },
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        revisions: [],
        grants: [],
      }
      return reply(update(body.locales))
    }
    if (path.endsWith('/locales') && method === 'POST')
      return reply(
        update([
          ...detail.currentRevision.locales.filter(
            (item) => item.locale !== body.locale,
          ),
          body,
        ]),
      )
    if (path.match(/\/revisions\/[^/]+\/restore$/)) {
      assert.ok(body.reason)
      return reply(
        update(
          detail.revisions.find((item) => item.id === path.split('/').at(-2))
            .locales,
        ),
      )
    }
    if (path === '/problems/sum/publish' && method === 'POST') {
      // 一键保存 = 保存 + 发布：发布当前修订。
      assert.ok(body.revisionId)
      assert.ok(body.reason)
      return reply(detail)
    }
    if (path === '/problems/sum' && method === 'PATCH')
      return reply(update(body.locales ?? detail.currentRevision.locales))
    if (path === '/problems/sum') return reply(detail)
    throw new Error(`Unexpected API ${method} ${path}`)
  })
  await writeFile(
    '.statements-smoke-entry.js',
    `
 import {createApp,h} from 'vue';
 import {createPinia} from 'pinia';
 import {createRouter,createMemoryHistory,RouterView} from 'vue-router';
 import {i18n} from '/src/shared/i18n/index.ts';
 import Edit from '/src/pages/ProblemEditPage.vue'; import Detail from '/src/pages/ProblemDetailPage.vue';
 import {notifications} from '/src/shared/notifications/notifications.ts';
 import {clearFileResources} from '/src/shared/files/resources.ts';
 const router=createRouter({history:createMemoryHistory(),routes:[{path:'/problems/new',component:Edit},{path:'/problems/:slug/edit',component:Edit},{path:'/problems/:slug',component:Detail}]});
 window.router=router;window.notices=notifications;window.clearResources=clearFileResources;window.revoked=[];const revoke=URL.revokeObjectURL.bind(URL);URL.revokeObjectURL=url=>{window.revoked.push(url);revoke(url)};
 const app=createApp({render:()=>h(RouterView,{key:router.currentRoute.value.fullPath})});app.use(createPinia());app.use(i18n);app.use(router);await router.push('/problems/new');await router.isReady();app.mount('#app');
 `,
  )
  await page.route('**/statements-test', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<html><body><div id="app"></div><script type="module" src="/.statements-smoke-entry.js"></script></body></html>',
    }),
  )
  await page.goto('http://localhost:5175/statements-test')
  await page.locator('input[pattern]').fill('sum')
  await page.getByRole('tab', { name: 'Statement', exact: true }).click()
  const title = () =>
    page.locator('.locale-editor input[maxlength="255"]').first()
  const mode = () => page.locator('.statement-editor select').first()
  const save = async () => {
    const previous = sequence
    await page
      .locator('.page-heading button')
      .filter({ hasText: /Save & publish/ })
      .click()
    await page.waitForFunction(
      (previous) =>
        document
          .querySelector('.locale-editor .section-heading')
          ?.textContent.includes('#' + (previous + 1)),
      previous,
    )
    assert.equal(
      sequence,
      previous + 1,
      JSON.stringify(await page.evaluate(() => window.notices.value)),
    )
  }
  const language = (name) =>
    page.locator('.language-tabs button').filter({ hasText: name }).click()
  await title().waitFor()
  await language('zh-CN')
  await title().fill('中文标准')
  await page.getByRole('button', { name: 'Add sample', exact: true }).click()
  await page.locator('.statement-sample textarea').nth(0).fill(' 1\n\n')
  await page.locator('.statement-sample textarea').nth(1).fill('\t2 \n')
  await page.getByRole('button', { name: 'Add sample', exact: true }).click()
  await save()
  assert.equal(detail.currentRevision.locales.length, 1)
  assert.equal(detail.currentRevision.locales[0].samples[0].input, ' 1\n\n')
  assert.equal(detail.currentRevision.locales[0].samples[1].output, '')
  const original = structuredClone(detail.currentRevision)
  // Emptying the only language is blocked before sending any write.
  await title().fill(' ')
  const before = calls.length
  await page
    .locator('.page-heading button')
    .filter({ hasText: /Save & publish/ })
    .click()
  await page.waitForFunction(() =>
    window.notices.value.some((n) => n.message.includes('at least one')),
  )
  assert.equal(calls.length, before)
  await title().fill('中文标准')
  await language('en-US')
  await title().fill('English Markdown')
  await mode().selectOption('markdown')
  await save()
  assert.equal(
    detail.currentRevision.locales.find((l) => l.locale === 'en-US')
      .statementMode,
    'markdown',
  )
  assert.equal(
    detail.currentRevision.locales.find((l) => l.locale === 'en-US').samples,
    undefined,
  )
  await language('zh-CN')
  // Explicit conversion preserves sample order/bytes. Insert above and below, drag a section.
  await page
    .getByRole('button', { name: 'Convert current content to custom sections' })
    .click()
  assert.equal(await page.locator('.ordered-item').count(), 6)
  await page
    .getByRole('button', { name: 'Insert above', exact: true })
    .first()
    .click()
  await page
    .getByRole('button', { name: 'Insert below', exact: true })
    .last()
    .click()
  const sections = page.locator('.ordered-item')
  await sections.first().locator('input[maxlength="255"]').fill('Background')
  await sections.last().locator('input[maxlength="255"]').fill('Hint')
  await page.setViewportSize({ width: 1400, height: 12000 })
  // Pointer-based drag: press the last block's handle, drag onto the first, release.
  const from = await sections.last().locator('.drag-handle').boundingBox()
  const to = await sections.first().locator('.drag-handle').boundingBox()
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
  await page.mouse.down()
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, {
    steps: 14,
  })
  await page.waitForTimeout(400) // let the repel reorder settle
  console.log('DRAG-DEBUG dragging class:', await page.locator('.ordered-item.is-dragging').count())
  await page.mouse.up()
  await page.waitForTimeout(300)
  console.log('DRAG-DEBUG order:', await page.evaluate(() => [...document.querySelectorAll('.ordered-item input[maxlength="255"]')].map((i) => i.value).join(',')))
  await page.setViewportSize({ width: 1280, height: 900 })
  await save()
  let cn = detail.currentRevision.locales.find((l) => l.locale === 'zh-CN')
  assert.equal(cn.statementMode, 'custom')
  assert.equal(cn.sections[0].title, 'Hint')
  assert.equal(
    cn.sections.find((s) => s.type === 'sample').sample.input,
    ' 1\n\n',
  )
  // Same-type insert: a new block inherits the type of the block whose button was clicked.
  const items = page.locator('.ordered-item')
  // save() rebuilds drafts; unchanged sections keep identity, so the list settles
  // back at 8 blocks once any leave/enter transitions finish.
  await page.waitForFunction(
    () => {
      const blocks = document.querySelectorAll('.ordered-item')
      return (
        blocks.length === 8 &&
        ![...blocks].some((el) => el.className.includes('leave'))
      )
    },
    { polling: 250 },
  )
  await items
    .nth(5)
    .getByRole('button', { name: 'Insert below', exact: true })
    .click()
  await page.waitForFunction(
    () => document.querySelectorAll('.ordered-item').length === 9,
    { polling: 250 },
  )
  assert.ok(
    (await items.nth(6).locator('.statement-sample textarea').count()) > 0,
  )
  // Cancelling a type change keeps content and resets the select; the interpolated
  // target type is shown in the warning.
  await items.nth(5).locator('select.section-type').selectOption('markdown')
  const dialogText = await page.getByRole('dialog').textContent()
  assert.ok(dialogText?.includes('"Markdown"'), dialogText)
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Cancel', exact: true })
    .click()
  await page.waitForFunction(
    () =>
      (
        document.querySelectorAll('.ordered-item')[5]?.querySelector('select')
          ?.value ?? ''
      ) === 'sample',
    { polling: 250 },
  )
  assert.ok(
    (await items.nth(5).locator('.statement-sample textarea').count()) > 0,
  )
  // Confirming swaps the block to the new (empty) type in place.
  await items.nth(5).locator('select.section-type').selectOption('pdf')
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Confirm', exact: true })
    .click()
  await items.locator('input[placeholder="UUID"]').waitFor()
  await page.waitForFunction(
    () =>
      ![...document.querySelectorAll('.ordered-item')].some((el) =>
        el.className.includes('leave'),
      ),
    { polling: 250 },
  )
  // Blank switches are immediate (nothing to lose) — back to markdown, no dialog.
  await items.nth(5).locator('select.section-type').selectOption('markdown')
  await page.waitForFunction(
    () => {
      const block = document.querySelectorAll('.ordered-item')[5]
      return (
        block?.querySelector('select')?.value === 'markdown' &&
        !block.className.includes('leave') &&
        !block.querySelector('input[placeholder="UUID"]')
      )
    },
    { polling: 250 },
  )
  assert.equal(
    await items.nth(5).locator('input[placeholder="UUID"]').count(),
    0,
  )
  await language('zh-CN')
  await mode().selectOption('pdf')
  await page.locator('input[type="file"][accept*="pdf"]').setInputFiles({
    name: 'statement.pdf',
    mimeType: 'application/pdf',
    buffer: pdf,
  })
  await page
    .locator('.statement-editor .upload-field button')
    .last()
    .click()
  const pdfViewer = page.frameLocator('.statement-pdf iframe')
  await pdfViewer.locator('.textLayer span').first().waitFor()
  await pdfViewer.locator('#zoomInButton').waitFor()
  await pdfViewer.locator('#viewFindButton').waitFor()
  assert.ok(
    await pdfViewer
      .locator('.textLayer')
      .first()
      .evaluate((layer) => {
        const selection = window.getSelection()
        const range = document.createRange()
        range.selectNodeContents(layer.querySelector('span'))
        selection.removeAllRanges()
        selection.addRange(range)
        return selection.toString().trim().length > 0
      }),
  )
  await pdfViewer.locator('#zoomInButton').click()
  await pdfViewer.locator('#next').click()
  assert.equal(await pdfViewer.locator('#pageNumber').inputValue(), '2')
  assert.equal(
    await page.locator('.statement-pdf > .inline-toolbar').count(),
    0,
  )
  await save()
  cn = detail.currentRevision.locales.find((l) => l.locale === 'zh-CN')
  assert.deepEqual(
    Object.keys(cn).sort(),
    ['locale', 'title', 'statementMode', 'pdfFileId'].sort(),
  )
  // Reload via actual page navigation, then remove current language by clearing its title.
  await page.evaluate(() => window.router.push('/problems/sum'))
  await page.locator('.problem-detail select').selectOption('zh-CN')
  await pdfViewer.locator('.textLayer span').first().waitFor()
  await page.evaluate(() => window.router.push('/problems/sum/edit'))
  await title().waitFor()
  await language('zh-CN')
  await title().fill('')
  await save()
  assert.equal(detail.currentRevision.locales.length, 1)
  assert.equal(
    await page
      .locator('.language-tabs .active')
      .textContent()
      .then((s) => s.trim()),
    'en-US',
  )
  await page.evaluate(() => window.router.push('/problems/sum'))
  await page.locator('.problem-detail select').waitFor()
  assert.deepEqual(
    (await page.locator('.problem-detail select option').allTextContents()).map(
      (s) => s.trim(),
    ),
    ['English'],
  )
  assert.equal(await page.locator('.problem-detail h2').count(), 0) // Markdown has no generated headings.
  // Restore immutable original revision using its existing API and reason.
  await page.evaluate(() => window.router.push('/problems/sum/edit'))
  await title().waitFor()
  await page.locator('.page-heading button', { hasText: 'History' }).click()
  await page.locator('.history-drawer').waitFor()
  await page
    .locator('.history-item')
    .filter({ hasText: '#' + original.revisionNo })
    .click()
  await page
    .locator('.history-preview')
    .getByRole('button', { name: 'Restore', exact: true })
    .click()
  await page.locator('.history-drawer-head button', { hasText: 'Cancel' }).click()
  await page.getByRole('tab', { name: 'Statement', exact: true }).click()
  await page.waitForFunction(() =>
    document
      .querySelector('.language-tabs .active')
      ?.textContent.includes('zh-CN'),
  )
  assert.deepEqual(detail.currentRevision.locales, original.locales)
  assert.deepEqual(detail.revisions[0], original)
  // Invalid reference surfaces a visible error; resource replacement and session clear revoke URLs.
  await mode().selectOption('pdf')
  await page
    .locator('input[placeholder="UUID"]')
    .fill('00000000-0000-4000-8000-000000000099')
  await page.locator('.statement-pdf [role="alert"]').waitFor()
  await page.locator('input[placeholder="UUID"]').fill(pdfId)
  await pdfViewer.locator('.textLayer span').first().waitFor()
  await page.evaluate(() => {
    localStorage.removeItem('oj.accessToken')
    window.clearResources()
  })
  assert.equal(await page.locator('.statement-pdf iframe').count(), 0)
  assert.ok(await page.evaluate(() => window.revoked.length > 0))
  const writes = calls.filter(
    (c) => c.path.startsWith('/problems') && c.method !== 'GET',
  )
  assert.ok(
    writes.every(
      (c) =>
        c.headers.authorization === 'Bearer token' &&
        c.headers['x-recaptcha-token']?.startsWith('problem_write-') &&
        c.headers['idempotency-key'],
    ),
  )
  assert.equal(
    new Set(writes.map((c) => c.headers['x-recaptcha-token'])).size,
    writes.length,
  )
  assert.deepEqual(errors, [])
  console.log(
    'Statement acceptance passed: creation, locales/removal, all modes, samples, sections (same-type insert, type change confirm/cancel, drag), selectable PDF text/pages/errors/cleanup, history restore, auth/CAPTCHA.',
  )
} finally {
  await browser.close()
  await rm('.statements-smoke-entry.js', { force: true })
}
