// Authenticated Markdown attachment regression; every API response is local.
import { chromium } from 'playwright'
import assert from 'node:assert/strict'

const base = process.env.SMOKE_URL
assert(base, 'SMOKE_URL is required')
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAIAQMAAAD+wSzIAAAABlBMVEX///+/v7+jQ3Y5AAAADklEQVQI12P4AIX8EAgTgBVAAB+gHOKjn2S0AAAAAElFTkSuQmCC',
  'base64',
)
const webp = Buffer.from(
  'UklGRhoAAABXRUJQVlA4TA0AAAAvAAAAEAcQERGIiP4HAA==',
  'base64',
)
const gif = Buffer.from(
  'R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7',
  'base64',
)
const ids = {
  image: id(1),
  text: id(2),
  failed: id(3),
  forged: id(5),
  directRaster: id(101),
  directDocument: id(102),
  importedRaster: id(103),
}
const user = {
  id: id(1),
  email: 'markdown@example.com',
  displayName: 'Markdown author',
  role: 'admin',
  isActive: true,
  preferredLocale: 'zh-CN',
  siteAllowPermissions: [],
  siteDenyPermissions: [],
}
const makeToken = (subject) =>
  `header.${Buffer.from(
    JSON.stringify({ sub: subject, exp: Math.floor(Date.now() / 1000) + 3600 }),
  ).toString('base64url')}.signature`
const token = makeToken(user.id)
const secondToken = makeToken(id(9))
const bank = {
  id: id(2),
  name: 'Markdown fixture bank',
  isEnabled: true,
  isPrimary: true,
}
const statement = [
  `![Safe image](/assets/${ids.image})`,
  `[Notes.txt](/assets/${ids.text})`,
  `![Failed image](/assets/${ids.failed})`,
  '![External image](https://external.invalid/image.png)',
  '![Empty source]()',
  '![Unsafe source](javascript:alert(1))',
  '[External Markdown link](https://external.invalid/markdown-link)',
  'Math: $ a + b $.',
  'Whitespace marker: $ $.',
  '```cpp\nint answer = 42;\n```',
  `<a href="https://external.invalid/file" data-file-id="${ids.forged}" data-file-image="true" data-file-name="Forged.png">Injected link</a>`,
  '<span style="background:url(https://external.invalid/inline-style)" onclick="window.__rawHtmlExecuted = true">Safe inline layout</span>',
  '<table><tr><td colspan="2" style="background:url(https://external.invalid/style)">Safe table layout</td></tr></table>',
  [
    '| 测试点 | $n$ | 特殊性质 |',
    '|:-:|:-:|:-:|',
    '| 1 | $\\le 4 \\times 10^5$ | A |',
    '| 2 | ^ | ^ |',
    '| 3 | ^ | \\^ |',
  ].join('\n'),
  '<script>window.__rawHtmlExecuted = true</script><img src="https://external.invalid/raw-image" onerror="window.__rawHtmlExecuted = true">',
  '```mermaid\ngraph TD\n  A[Start] --> B[Finish]\n```',
  '```mermaid\nclassDiagram\n  class User {\n    +String id\n  }\n```',
  '```echarts\n{"title":{"text":"Safe chart"},"xAxis":{"type":"category","data":["A","B"]},"yAxis":{"type":"value"},"series":[{"type":"bar","data":[2,3]}]}\n```',
  '```echarts\n{"tooltip":{"formatter":"(()=>fetch(\\"https://external.invalid/chart\\"))()"}}\n```',
  '```echarts\n(() => { window.hsojChartFixtureRan = true; return { series: [] } })()\n```',
  '```mermaid\ngraph TD\n  A --> B\n  click A "https://external.invalid/diagram"\n```',
].join('\n\n')
const revision = {
  id: id(3),
  revisionNo: 1,
  typeCode: 'traditional',
  typeConfig: {},
  timeLimitMs: 1000,
  memoryKb: 262144,
  visibility: 'public',
  state: 'active',
  publishedAt: new Date().toISOString(),
  branches: [
    {
      branch: 'Default',
      language: 'zh-CN',
      title: 'Markdown attachments',
      statementMode: 'markdown',
      statement,
    },
  ],
}
const problem = {
  id: id(4),
  slug: 'markdown-attachments',
  ownerId: user.id,
  bankId: bank.id,
  bank,
  currentRevisionId: revision.id,
  currentRevision: revision,
  revisions: [revision],
  permissions: { edit: true, assignPermissions: true },
  grants: [],
  tags: [],
  difficulty: 0,
  languages: [{ language: 'cpp', version: '17' }],
}

const rawRequests = []
const externalImageRequests = []
const uploads = []
const imports = []
const writes = []
const errors = []
let rawFailure
let holdNextImage = false
let releaseHeldImage = () => undefined
const imageHold = new Promise((resolve) => {
  releaseHeldImage = resolve
})
const browser = await chromium.launch({ headless: true })
try {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 1000 },
    acceptDownloads: true,
  })
  await context.addInitScript((value) => {
    localStorage.setItem('oj.accessToken', value)
    localStorage.setItem('oj.locale', 'zh-CN')
    localStorage.setItem('oj.theme', 'light')
  }, token)
  await context.route(/\/api\//, async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    if (!url.pathname.startsWith('/api/')) return route.continue()
    const path = url.pathname.slice('/api'.length)
    const method = request.method()
    if (method !== 'GET' && path !== '/auth/refresh') writes.push(path)

    const attachment = /^\/problems\/markdown-attachments\/(?:editor\/)?attachments\/([^/]+)$/.exec(path)
    if (attachment && method === 'GET') {
      const fileId = attachment[1]
      rawRequests.push({
        fileId,
        path,
        authorization: request.headers().authorization,
        captcha: request.headers()['x-recaptcha-token'],
      })
      if (fileId === ids.image && holdNextImage) {
        holdNextImage = false
        await imageHold
      }
      if (fileId === ids.failed || rawFailure === fileId)
        return route.fulfill({
          status: 500,
          contentType: 'application/json',
          body: JSON.stringify({
            error: { code: 'storage_error', message: 'Fixture unavailable' },
          }),
        })
      if (fileId === ids.text)
        return route.fulfill({
          status: 200,
          headers: {
            'Content-Type': 'text/plain; charset=utf-8',
            'Content-Disposition': 'attachment; filename="Notes.txt"',
          },
          body: 'fixture notes',
        })
      if (fileId === ids.image)
        return route.fulfill({
          status: 200,
          headers: { 'Content-Type': 'image/png' },
          body: png,
        })
      if (fileId === ids.directRaster)
        return route.fulfill({
          status: 200,
          headers: { 'Content-Type': 'image/webp' },
          body: webp,
        })
      if (fileId === ids.importedRaster)
        return route.fulfill({
          status: 200,
          headers: { 'Content-Type': 'image/gif' },
          body: gif,
        })
      return route.fulfill({ status: 404, body: 'missing fixture' })
    }

    let data = { items: [] }
    if (path === '/auth/me') data = user
    else if (path === '/auth/refresh') data = { user, accessToken: token }
    else if (path === '/auth/recaptcha-policy')
      data = {
        deploymentEnabled: false,
        groups: [],
        revision: { revisionNo: 1, enabled: {} },
        catalog: [],
      }
    else if (path === '/personal/files/import/domains')
      data = { domains: ['pixeldrain.com', 'tmpfile.link', 'file.io'] }
    else if (path === '/problems/catalog/banks') data = { items: [bank] }
    else if (path === '/problems/catalog/types')
      data = {
        items: [
          { code: 'traditional', displayName: 'Traditional', isEnabled: true },
        ],
      }
    else if (path === '/problems/catalog/languages')
      data = { items: [{ language: 'cpp', version: '17' }] }
    else if (path === '/problems/markdown-attachments/editor') {
      if (method === 'PATCH') {
        data = {
          version: 2,
          revisionId: id(6),
          publishedRevisionId: revision.id,
          updatedAt: new Date().toISOString(),
        }
      } else {
        data = structuredClone(problem)
      }
    } else if (path === '/problems/markdown-attachments') {
      if (method === 'PATCH') {
        data = {
          version: 2,
          revisionId: id(6),
          publishedRevisionId: revision.id,
          updatedAt: new Date().toISOString(),
        }
      } else {
        data = problem
      }
    } else if (path === '/problems/markdown-attachments/attachments' && method === 'POST' && request.headers()['content-type']?.includes('multipart/form-data')) {
      uploads.push({ multipart: true })
      const next = uploads.length
      const file = next === 1
        ? storedFile(ids.directRaster, 'image/webp', 'Direct\n[Label].png')
        : storedFile(ids.directDocument, 'application/pdf', 'Document.pdf')
      data = { file, fileId: file.id, reference: `/assets/${file.id}` }
    } else if (path === '/problems/markdown-attachments/attachments' && method === 'POST') {
      imports.push(request.postDataJSON())
      const file = storedFile(ids.importedRaster, 'image/gif', 'Imported]Image.gif')
      data = { file, fileId: file.id, reference: `/assets/${file.id}` }
    }
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ data }),
    })
  })

  function storedFile(fileId, contentType, name) {
    return {
      id: fileId,
      category: 'assets',
      ownerId: user.id,
      objectKey: id(500),
      name,
      contentType,
      checksum: 'fixture',
      size:
        contentType === 'image/webp'
          ? webp.length
          : contentType === 'image/gif'
            ? gif.length
            : png.length,
      createdAt: new Date().toISOString(),
    }
  }
  const page = await context.newPage()
  page.setDefaultTimeout(15_000)
  await page.route('https://external.invalid/image.png', async (route) => {
    externalImageRequests.push({
      authorization: route.request().headers().authorization,
      captcha: route.request().headers()['x-recaptcha-token'],
      referer: route.request().headers().referer,
    })
    await route.fulfill({ status: 200, contentType: 'image/png', body: png })
  })
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto(`${base}/problems/markdown-attachments`)
  const savedAnchor = page.locator(
    `.markdown-body a[data-file-id="${ids.image}"]`,
  )
  const savedImage = savedAnchor.locator('img')
  await savedAnchor.waitFor()
  assert.equal(await savedAnchor.getAttribute('data-file-image'), 'true')
  assert.equal(await savedAnchor.getAttribute('data-file-name'), 'Safe image')
  assert.equal(await savedAnchor.getAttribute('href'), '#')
  await savedImage.waitFor()
  assert.equal((await savedImage.getAttribute('alt')) === 'Safe image', true)
  assert.equal(await savedImage.evaluate((img) => img.naturalWidth), 8)
  assert.match(rawRequests[0].authorization ?? '', /^Bearer /)
  assert.equal(rawRequests[0].path, `/problems/markdown-attachments/attachments/${ids.image}`)
  assert.equal(
    rawRequests[0].captcha,
    undefined,
    'authenticated asset reads skip CAPTCHA',
  )

  const failedLink = page.locator(
    `.markdown-body a[data-file-id="${ids.failed}"]`,
  )
  await failedLink.waitFor()
  assert.equal(await failedLink.textContent(), 'Failed image')
  assert.equal(await failedLink.getAttribute('data-attachment-state'), 'failed')
  assert.equal(await failedLink.locator('img').count(), 0)
  const failedNoticeBody = page
    .locator('.notification-error .notification-copy p')
    .filter({ hasText: '存储服务异常，请稍后重试' })
  await failedNoticeBody.waitFor()
  assert.equal(
    (await failedNoticeBody.textContent())?.trim(),
    '存储服务异常，请稍后重试',
  )

  const external = page.locator(
    '.markdown-body img[src="https://external.invalid/image.png"]',
  )
  assert.equal(await external.count(), 1)
  assert.equal(await external.evaluate((img) => img.naturalWidth), 8)
  assert.equal(await external.getAttribute('referrerpolicy'), 'no-referrer')
  assert.equal(await external.getAttribute('srcset'), null)
  assert.equal(await external.getAttribute('sizes'), null)
  assert.equal(await external.getAttribute('crossorigin'), null)
  assert.equal(await page.locator('.markdown-body img[alt="Empty source"]').count(), 0)
  assert.equal(await page.locator('.markdown-body img[alt="Unsafe source"]').count(), 0)
  assert(externalImageRequests.length >= 1)
  assert(
    externalImageRequests.every(
      ({ authorization, captcha, referer }) =>
        authorization === undefined && captcha === undefined && referer === undefined,
    ),
    'native external images send no HsOJ headers or Referer',
  )
  assert.equal(
    await page.locator('.markdown-body a[href="https://external.invalid/markdown-link"]').count(),
    1,
    'Markdown syntax links remain clickable',
  )
  assert.equal(
    await page.locator('.markdown-body a[href="https://external.invalid/file"]').count(),
    0,
    'raw HTML cannot add active link attributes',
  )
  assert.equal(await page.locator('.markdown-body script, .markdown-body img[src*="raw-image"]').count(), 0)
  assert.equal(await page.evaluate(() => window.__rawHtmlExecuted ?? false), false)
  assert.equal(await page.locator('.markdown-body td[colspan="2"]').textContent(), 'Safe table layout')
  assert.equal(await page.locator('.markdown-body td[colspan="2"][style]').count(), 0)
  assert.equal(await page.locator('.markdown-body td[rowspan="3"]').count(), 1)
  assert.equal(await page.locator('.markdown-body td[rowspan="3"] .katex').count(), 1)
  assert.equal((await page.locator('.markdown-body td[rowspan="2"]').textContent())?.trim(), 'A')
  assert.equal(await page.locator('.markdown-body td[rowspan="2"]').evaluate((node) => getComputedStyle(node).verticalAlign), 'middle')
  assert.equal(await page.locator('.markdown-body td[rowspan="2"]').evaluate((node) => getComputedStyle(node).textAlign), 'center')
  assert.equal(await page.locator('.markdown-body tbody tr').filter({ hasText: '3' }).locator('td').nth(1).textContent(), '^')
  assert.equal(await page.locator('.markdown-body span:has-text("Safe inline layout")[style]').count(), 0)
  assert.equal(await page.evaluate(() => window.hsojChartFixtureRan ?? false), false)
  await page.locator('.markdown-body .md-editor-mermaid svg.flowchart').waitFor()
  await page.locator('.markdown-body .md-editor-echarts canvas').waitFor()
  assert.equal(await page.locator('.markdown-body .md-editor-echarts[data-hsoj-chart-fallback="true"]').count(), 2)
  const fallbackHeights = await page.locator('.markdown-body .md-editor-echarts[data-hsoj-chart-fallback="true"]').evaluateAll((items) => items.map((item) => ({ height: item.getBoundingClientRect().height, inline: item.getAttribute('style'), computed: getComputedStyle(item).height })))
  assert(fallbackHeights.every(({ height }) => height < 120), `rejected chart source stays compact: ${JSON.stringify(fallbackHeights)}`)
  await page.locator('.markdown-body .markdown-code-block .code-copy-button').waitFor()
  assert.equal(await page.locator('.markdown-body .katex').count(), 3)
  assert.equal(await page.locator('.markdown-body').filter({ hasText: 'Whitespace marker: $ $.' }).count(), 1)
  assert.equal(
    await page.locator('.markdown-body .md-editor-copy-button:visible').count(),
    0,
    'only the authenticated copy control is visible',
  )
  const previewRoot = page.locator('.markdown-body .md-editor').first()
  assert.equal(await previewRoot.evaluate((node) => getComputedStyle(node).backgroundColor), 'rgba(0, 0, 0, 0)')
  assert.equal(await page.locator('.markdown-body .md-editor-code-head:visible').count(), 0)
  await page.getByRole('button', { name: '切换明暗主题' }).click()
  await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark')
  assert.equal(await previewRoot.evaluate((node) => getComputedStyle(node).backgroundColor), 'rgba(0, 0, 0, 0)')
  assert.equal(await page.locator('.markdown-body .md-editor-mermaid svg.flowchart').count(), 1)
  await page.getByRole('button', { name: '切换明暗主题' }).click()
  await page.waitForFunction(() => document.documentElement.dataset.theme === 'light')
  assert.equal(
    rawRequests.filter((request) => request.fileId === ids.forged).length,
    0,
    'forged external-anchor data attributes must not trigger an authenticated fetch',
  )
  assert.equal(
    await page.evaluate(() =>
      performance
        .getEntriesByType('resource')
        .some((entry) => entry.name.startsWith('https://external.invalid/') && !entry.name.endsWith('/image.png')),
    ),
    false,
    'raw HTML, diagrams and style fixtures cannot issue external requests',
  )

  const popups = []
  page.on('popup', (opened) => popups.push(opened))
  const savedUrlBeforeZoom = page.url()
  await savedImage.click()
  await page.locator('.medium-zoom-overlay').waitFor({ state: 'visible' })
  await page.locator('.medium-zoom-image--opened').waitFor({ state: 'visible' })
  await page.waitForTimeout(450)
  assert.equal(popups.length, 0, 'clicking zoomed image attachment must not open a new tab/window')
  assert.equal(page.url(), savedUrlBeforeZoom, 'clicking zoomed image attachment must not navigate away')
  await page.locator('.medium-zoom-overlay').click({ position: { x: 10, y: 10 } })
  await page.locator('.medium-zoom-image--opened').waitFor({ state: 'detached' })

  const downloadPromise = page.waitForEvent('download')
  await page.locator(`.markdown-body a[data-file-id="${ids.text}"]`).click()
  assert.equal((await downloadPromise).suggestedFilename(), 'Notes.txt')

  // A session transition invalidates old URLs and rehydrates with the new one.
  const imageReadsBeforeTransition = rawRequests.filter(
    (request) => request.fileId === ids.image,
  ).length
  const transitionUrl = await savedImage.getAttribute('src')
  await page.evaluate(
    ({ key, value }) => {
      const old = localStorage.getItem(key)
      localStorage.setItem(key, value)
      window.dispatchEvent(
        new StorageEvent('storage', { key, oldValue: old, newValue: value }),
      )
    },
    { key: 'oj.accessToken', value: secondToken },
  )
  await page.waitForFunction(
    ({ fileId, previous }) => {
      const image = document.querySelector(
        `.markdown-body a[data-file-id="${fileId}"] img`,
      )
      return (
        image instanceof HTMLImageElement &&
        image.src !== previous &&
        image.src.startsWith('blob:')
      )
    },
    { fileId: ids.image, previous: transitionUrl },
  )
  assert.equal(
    rawRequests.filter((request) => request.fileId === ids.image).length,
    imageReadsBeforeTransition + 1,
  )
  assert.equal(
    rawRequests.filter((request) => request.fileId === ids.image).at(-1)
      ?.authorization,
    `Bearer ${secondToken}`,
  )
  await page.evaluate(({ key, value }) => localStorage.setItem(key, value), {
    key: 'oj.accessToken',
    value: token,
  })

  // Exercise the real lazy editor preview. A source change during a pending
  // authenticated read must not attach the stale image later.
  holdNextImage = true
  const pendingRequest = page.waitForRequest((request) =>
    request.url().endsWith(`/problems/markdown-attachments/editor/attachments/${ids.image}`),
  )
  await page.goto(`${base}/problems/markdown-attachments/edit`)
  const editor = page.locator('.markdown-editor-shell').first()
  await editor.waitFor()
  await editor.locator('.md-editor-preview').waitFor()
  await editor.locator('.md-editor-preview .katex').first().waitFor()
  assert.equal(await editor.locator('.md-editor-preview td[rowspan="3"]').count(), 1)
  assert.equal((await editor.locator('.md-editor-preview td[rowspan="2"]').textContent())?.trim(), 'A')
  assert.equal(await editor.locator('.md-editor-preview td[rowspan="2"]').evaluate((node) => getComputedStyle(node).verticalAlign), 'middle')
  await editor.locator('.md-editor-preview .md-editor-mermaid svg.flowchart').waitFor()
  await editor.locator('.md-editor-preview .md-editor-echarts canvas').waitFor()
  assert.equal(await editor.locator('.md-editor-preview .md-editor-echarts[data-hsoj-chart-fallback="true"]').count(), 2)
  await editor.locator('.md-editor-preview .md-editor-copy-button').waitFor()
  const editorExternalImage = editor.locator(
    '.md-editor-preview img[src="https://external.invalid/image.png"]',
  )
  await editorExternalImage.waitFor()
  assert.equal(await editorExternalImage.evaluate((img) => img.naturalWidth), 8)
  assert.equal(await editorExternalImage.getAttribute('referrerpolicy'), 'no-referrer')
  assert(externalImageRequests.length >= 2)
  assert(
    externalImageRequests.every(
      ({ authorization, captcha, referer }) =>
        authorization === undefined && captcha === undefined && referer === undefined,
    ),
    'native external image requests carry no HsOJ authorization or CAPTCHA headers',
  )
  assert.equal(await editor.locator('script, img[src*="raw-image"]').count(), 0)
  assert.equal(await editor.evaluate(() => window.__rawHtmlExecuted ?? false), false)
  const previewButton = editor.locator(
    '.md-editor-toolbar-item[aria-label="预览"]',
  )
  await pendingRequest.catch(async (error) => {
    console.error({ apiCalls, body: (await page.locator('body').innerText()).slice(-1200) })
    throw error
  })
  const editorImageAnchor = editor.locator(
    `a[data-file-id="${ids.image}"][data-file-image="true"]`,
  )
  await editorImageAnchor.waitFor()
  assert.equal(
    await editorImageAnchor.getAttribute('data-file-name'),
    'Safe image',
  )
  const editorImage = editorImageAnchor.locator('img[src^="blob:"]')

  // An unrelated edit must not abandon a delayed authenticated read. Keep the
  // image in the source while typing so the pending UUID remains referenced.
  const editorInput = editor.locator('.cm-content').first()
  const imageReads = () =>
    rawRequests.filter((request) => request.fileId === ids.image).length
  const readsDuringPendingRequest = imageReads()
  await editorInput.focus()
  await editorInput.pressSequentially('\n\nUnrelated pending text', {
    delay: 20,
  })
  await editorImageAnchor.waitFor()
  assert.equal(
    imageReads(),
    readsDuringPendingRequest,
    'typing unrelated text reuses the pending image request',
  )

  const errorNotices = page.locator('.notification-error')
  for (let index = await errorNotices.count(); index > 0; index -= 1) {
    await errorNotices.first().locator('.notification-close').click()
  }
  await page.waitForFunction(
    () => document.querySelectorAll('.notification-error').length === 0,
  )
  assert.equal(await errorNotices.count(), 0)
  const heldImageResponse = page.waitForResponse((response) =>
    response.url().endsWith(`/problems/markdown-attachments/editor/attachments/${ids.image}`),
  )
  await editorInput.fill('')
  releaseHeldImage()
  const discardedImageResponse = await heldImageResponse
  await discardedImageResponse.finished()
  await page.waitForFunction(
    () => document.querySelectorAll('.markdown-editor-shell img').length === 0,
  )
  assert.equal(
    imageReads(),
    readsDuringPendingRequest,
    'a pending result from removed Markdown is not refetched or attached',
  )
  assert.equal(
    await errorNotices.count(),
    0,
    'discarding a pending attachment after removal does not notify',
  )

  // Once loaded, unrelated source edits must retain both the rendered image
  // and its owned object URL without another authenticated request.
  await editorInput.fill(statement)
  await editorImage.waitFor()
  const readsAfterReadd = imageReads()
  const loadedImageUrl = await editorImage.getAttribute('src')
  await editorInput.focus()
  await editorInput.pressSequentially('\n\nUnrelated loaded text', {
    delay: 20,
  })
  await editorImage.waitFor()
  assert.equal(await editorImage.getAttribute('src'), loadedImageUrl)
  assert.equal(await editorImage.evaluate((img) => img.naturalWidth), 8)
  assert.equal(
    imageReads(),
    readsAfterReadd,
    'editing unrelated text reuses the loaded image blob',
  )

  await editorInput.fill('')
  await page.waitForFunction(
    () => document.querySelectorAll('.markdown-editor-shell img').length === 0,
  )
  assert.equal(
    await page.evaluate(async (url) => {
      try {
        await fetch(url)
        return false
      } catch {
        return true
      }
    }, loadedImageUrl),
    true,
    'removing the last image reference revokes its object URL',
  )

  assert.equal(await editor.locator('.upload-submit').count(), 0)
  // Authoritative response MIME wins over the browser File.type for uploads.
  await editor.locator('input[type=file]').setInputFiles({
    name: 'browser-says-png.png',
    mimeType: 'image/png',
    buffer: png,
  })
  await editor
    .locator(`a[data-file-id="${ids.directRaster}"]`)
    .waitFor({ state: 'attached' })
  const editorText = await editor.locator('.cm-content').first().innerText()
  assert.match(editorText, /!\[Direct \\\[Label\\\]\.png\]/)
  assert.equal(
    await editor
      .locator('.cm-content')
      .first()
      .locator(`.cm-short-text[title="/assets/${ids.directRaster}"]`)
      .count(),
    1,
  )
  assert.equal(uploads.at(-1).multipart, true)

  await editor.locator('input[type=file]').setInputFiles({
    name: 'browser-says-jpeg.jpg',
    mimeType: 'image/jpeg',
    buffer: Buffer.from('%PDF-fixture'),
  })
  await editor
    .locator(`a[data-file-id="${ids.directDocument}"]`)
    .waitFor({ state: 'attached' })
  const documentText = await editor.locator('.cm-content').first().innerText()
  assert.match(documentText, /(?<!!)\[Document\.pdf\]\(\.\.\.\)/)
  assert.equal(
    await editor
      .locator('.cm-content')
      .first()
      .locator(`.cm-short-text[title="/assets/${ids.directDocument}"]`)
      .count(),
    1,
  )

  await editor.locator('.upload-method').selectOption('link')
  const linkInput = editor.locator('.upload-url')
  const hosts = page.locator('.upload-domain-popover')
  assert.equal(await editor.locator('.file-import-domain-links').count(), 0)
  await linkInput.hover()
  await hosts.getByRole('link', { name: /pixeldrain/ }).waitFor()
  assert.deepEqual(await hosts.locator('a').evaluateAll(nodes => nodes.map(a => a.hostname)),
    ['pixeldrain.com', 'tmpfile.link', 'file.io'])
  await page.mouse.move(0, 0)
  await hosts.waitFor({ state: 'hidden' })
  await linkInput.fill('https://pixeldrain.com/u/fixture')
  await linkInput.press('Enter')
  await editor
    .locator(`a[data-file-id="${ids.importedRaster}"]`)
    .waitFor({ state: 'attached' })
  assert.match(
    await editor.locator('.cm-content').first().innerText(),
    /!\[Imported\\]Image\.gif\]/,
  )
  assert.deepEqual(imports, [
    {
      url: 'https://pixeldrain.com/u/fixture',
      name: '',
      contentType: '',
    },
  ])
  const editorImages = editor.locator('img[src^="blob:"]')
  await editorImages.first().waitFor()
  assert.equal(await editorImages.count(), 2)
  const directImage = editor.locator(
    `a[data-file-id="${ids.directRaster}"] img[src^="blob:"]`,
  )
  const previousDirectImageUrl = await directImage.getAttribute('src')
  const directReads = rawRequests.filter(
    (request) => request.fileId === ids.directRaster,
  ).length
  await previewButton.click()
  await editorImages.first().waitFor({ state: 'detached' })
  await previewButton.click()
  await editorImages.first().waitFor()
  const remountedDirectImageUrl = await directImage.getAttribute('src')
  assert.notEqual(remountedDirectImageUrl, previousDirectImageUrl)
  assert.equal(
    rawRequests.filter((request) => request.fileId === ids.directRaster).length,
    directReads + 1,
    'remounting after all references are removed fetches fresh owned data',
  )
  assert.equal(
    await page.evaluate(async (url) => {
      try {
        await fetch(url)
        return false
      } catch {
        return true
      }
    }, previousDirectImageUrl),
    true,
    'removing the preview revokes its unreferenced object URL',
  )

  assert(
    rawRequests.every(
      (request) =>
        /^\/problems\/markdown-attachments\/(?:editor\/)?attachments\//.test(request.path) &&
        /^Bearer /.test(request.authorization ?? ''),
    ),
    'all attachment reads use the scoped route and authenticated session',
  )
  assert(
    writes.every((path) => path === '/problems/markdown-attachments/attachments'),
    'attachment uploads and imports use the scoped problem route',
  )
  assert(
    await page.evaluate(() =>
      performance
        .getEntriesByType('resource')
        .filter((entry) => entry.name.startsWith('https://external.invalid/'))
        .every((entry) => entry.name === 'https://external.invalid/image.png'),
    ),
    'only the Markdown image URL may load from the external fixture host',
  )

  const editorUrlBeforeZoom = page.url()
  await editorImages.first().click()
  await page.locator('.medium-zoom-overlay').waitFor({ state: 'visible' })
  await page.locator('.medium-zoom-image--opened').waitFor({ state: 'visible' })
  await page.waitForTimeout(450)
  assert.equal(popups.length, 0, 'clicking editor preview image attachment must not open a new tab/window')
  assert.equal(page.url(), editorUrlBeforeZoom, 'clicking editor preview image attachment must not navigate away')
  await page.locator('.medium-zoom-overlay').click({ position: { x: 10, y: 10 } })
  await page.locator('.medium-zoom-image--opened').waitFor({ state: 'detached' })

  assert.deepEqual(errors, [])
  console.log(
    'Markdown editor/saved-view attachments, authoritative MIME, safe viewing, downloads and session transitions passed',
  )
} catch (error) {
  console.error({
    rawRequests,
    uploads,
    imports,
    writes,
    errors,
  })
  throw error
} finally {
  await browser.close()
}
