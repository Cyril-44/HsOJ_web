// Mocked permission/provider acceptance checks; no real uploads or accounts are created.
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
const browser = await chromium.launch({ headless: true })
const ids = {
  assets: '00000000-0000-4000-8000-000000000001',
  userdata: '00000000-0000-4000-8000-000000000002',
  testdata: '00000000-0000-4000-8000-000000000003',
  history: '00000000-0000-4000-8000-000000000004',
  svg: '00000000-0000-4000-8000-000000000005',
}
const png =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jGioAAAAASUVORK5CYII='
const calls = []
let allowed = false
const revisions = []
try {
  const page = await browser.newPage()
  await page.route('https://www.recaptcha.net/recaptcha/api.js?**', (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      body: `window.count=0;window.grecaptcha={ready:cb=>cb(),render:()=>0,reset:()=>{},execute:async(key,{action})=>action+'-'+(++window.count)};window.__hsojRecaptchaOnload()`,
    }),
  )
  await page.route(/localhost:5175\/api\//, async (route) => {
    const req = route.request(),
      path = new URL(req.url()).pathname.replace('/api', '')
    const rawBody = req.postData() ?? '',
      body = path === '/files/upload' ? { category: 'assets' } : req.postDataJSON(),
      headers = req.headers()
    calls.push({ path, method: req.method(), body: path === '/files/upload' ? rawBody : body, headers })
    const reply = (data, status = 200) =>
      route.fulfill({
        status,
        contentType: 'application/json',
        body: JSON.stringify({ data }),
      })
    const fail = (status, code) =>
      route.fulfill({
        status,
        contentType: 'application/json',
        body: JSON.stringify({ error: { code } }),
      })
    if (!headers.authorization) return fail(401, 'unauthorized')
    if (path === '/auth/me')
      return reply({
        id: 'u',
        email: 'probe@hsoj.local',
        displayName: 'Probe',
        preferredLocale: 'en-US',
        role: 'user',
        defaultCodeOpen: true,
      })
    if (path === '/languages') return reply({ items: [] })
    if (path === '/contests') return reply({ items: [], total: 0 })
    if (path === '/auth/logout') return reply({})
    if (path === '/files/upload')
      // multipart body: no JSON parsing; echo a registry record for assets.
      return reply({ id: ids.assets, category: 'assets', contentType: 'image/png' })
    if (path === '/files')
      return reply(
        {
          id: ids[body.category],
          ...body,
          ownerId: 'a',
          size: 10,
          contentType: body.contentType,
        },
        201,
      )
    if (path.endsWith('/download-policy')) {
      if (req.method() === 'PATCH') {
        allowed = body.allowed
        revisions.push({
          revisionNo: revisions.length + 1,
          allowed,
          reason: body.reason,
          changedBy: 'a',
          createdAt: new Date().toISOString(),
        })
        return reply(revisions.at(-1))
      }
      return reply({ fileId: ids.testdata, allowed, revisions })
    }
    if (path === '/drives/me/nodes/node/versions')
      return reply({
        items: [
          {
            versionNo: 1,
            fileId: ids.history,
            size: 10,
            createdAt: new Date().toISOString(),
          },
        ],
      })
    if (path.startsWith('/drives/'))
      return reply({ id: 'node', fileId: ids.userdata, version: 2 })
    const id = path.split('/')[2]
    const category =
      id === ids.assets || id === ids.svg
        ? 'assets'
        : id === ids.testdata
          ? 'testdata'
          : 'userdata'
    if (category === 'userdata' && headers.authorization !== 'Bearer user-a')
      return fail(403, 'forbidden')
    if (category === 'testdata' && !allowed) return fail(403, 'forbidden')
    if (
      category !== 'assets' &&
      !headers['x-recaptcha-token']?.startsWith('file_download-')
    )
      return fail(403, 'recaptcha_required')
    if (path.endsWith('/download-url'))
      return reply({
        fileId: id,
        category,
        url: `/files/${id}/raw`,
        expiresIn: 0,
      })
    if (id === ids.svg)
      return route.fulfill({
        contentType: 'image/svg+xml',
        body: '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
      })
    return route.fulfill({
      contentType: category === 'assets' ? 'image/png' : 'text/plain',
      body:
        category === 'assets' ? Buffer.from(png, 'base64') : 'private bytes',
    })
  })
  await page.route('**/files-test', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: `<html><body><div id="test"></div><script type="module">
    import { createApp, h, ref } from '/node_modules/.vite/deps/vue.js';
    import { createPinia } from '/node_modules/.vite/deps/pinia.js';
    import { i18n } from '/src/shared/i18n/index.ts';
    import MarkdownRenderer from '/src/shared/components/MarkdownRenderer.vue';
    import MarkdownEditor from '/src/shared/components/MarkdownEditor.vue';
    import TestdataFilePolicy from '/src/features/file/TestdataFilePolicy.vue';
    import { fileApi, binaryContent } from '/src/features/file/api.ts';
    import { driveApi } from '/src/features/drive/api.ts';
    import { clearFileResources } from '/src/shared/files/resources.ts';
    import { useAuthStore } from '/src/features/auth/stores/auth.ts';
    import { recaptchaChallenge, finishRecaptchaChallenge } from '/src/shared/domain/recaptcha-challenge.ts';
    window.files={fileApi,binaryContent,driveApi,clearFileResources,recaptchaChallenge,finishRecaptchaChallenge};window.markdown=ref('');window.showFileUi=ref(false);window.editorSource=ref('');
    window.revoked=[];const revoke=URL.revokeObjectURL.bind(URL);URL.revokeObjectURL=url=>{window.revoked.push(url);revoke(url)};
    const app=createApp({render:()=>h('div',[h(MarkdownRenderer,{source:window.markdown.value}), ...(window.showFileUi.value ? [h(TestdataFilePolicy,{fileId:'00000000-0000-4000-8000-000000000003'}),h(MarkdownEditor,{modelValue:window.editorSource.value,'onUpdate:modelValue':value=>window.editorSource.value=value})] : [])])});const pinia=createPinia();app.use(pinia);app.use(i18n);app.mount('#test');window.auth=useAuthStore(pinia);window.testApp=app;
    </script></body></html>`,
    }),
  )
  await page.goto('http://localhost:5175/files-test')
  await page.waitForFunction(() => window.auth)
  const anonymous = await page.evaluate(async (ids) => {
    localStorage.removeItem('oj.accessToken')
    return Promise.all(
      ['assets', 'userdata', 'testdata'].map((category) =>
        window.files.fileApi.blob(ids[category], category).then(
          () => 0,
          (e) => e.status,
        ),
      ),
    )
  }, ids)
  assert.deepEqual(anonymous, [401, 401, 401])
  assert.equal(calls.length, 0)
  await page.evaluate(
    async ({ ids, png }) => {
      localStorage.setItem('oj.accessToken', 'user-a')
      const bytes = Uint8Array.from(atob(png), (c) => c.charCodeAt(0))
      const content = await window.files.binaryContent(
        new File([bytes], 'pixel.png', { type: 'image/png' }),
      )
      const uploaded = await window.files.fileApi.upload({
        category: 'assets',
        contentType: 'image/png',
        ...content,
      })
      window.markdown.value =
        '![pixel](/files/' +
        uploaded.id +
        '/raw) ![unsafe](/files/' +
        ids.svg +
        '/raw)'
    },
    { ids, png },
  )
  await page.locator('.markdown-body img').waitFor()
  assert.equal(await page.locator('.markdown-body img').count(), 1)
  assert(
    (await page.locator('.markdown-body img').getAttribute('src')).startsWith(
      'blob:',
    ),
  )
  assert.equal(
    calls
      .filter((c) => c.path.includes(ids.assets) || c.path.startsWith('/files'))
      .some((c) => c.headers['x-recaptcha-token']),
    false,
  )
  assert.equal(calls.find((c) => c.path === '/files').body.contentBase64, png)
  const lifecycle = await page.evaluate(async (ids) => {
    const api = window.files.fileApi
    const denied = await api.blob(ids.testdata, 'testdata').then(
      () => 0,
      (e) => e.status,
    )
    const initial = await api.policy(ids.testdata)
    await api.setPolicy(ids.testdata, true, 'allow')
    const text = await (await api.blob(ids.testdata, 'testdata')).text()
    await api.setPolicy(ids.testdata, false, 'revoke')
    const revoked = await api.blob(ids.testdata, 'testdata').then(
      () => 0,
      (e) => e.status,
    )
    const versions = await window.files.driveApi.versions('node')
    const historical = await (
      await api.blob(versions.items[0].fileId, 'userdata')
    ).text()
    await api.pointer(ids.userdata, 'userdata')
    await api.blob(ids.userdata, 'userdata')
    localStorage.setItem('oj.accessToken', 'user-b')
    const foreign = await api.blob(ids.history, 'userdata').then(
      () => 0,
      (e) => e.status,
    )
    localStorage.setItem('oj.accessToken', 'user-a')
    return {
      denied,
      initial: initial.allowed,
      text,
      revoked,
      historical,
      foreign,
    }
  }, ids)
  assert.deepEqual(lifecycle, {
    denied: 403,
    initial: false,
    text: 'private bytes',
    revoked: 403,
    historical: 'private bytes',
    foreign: 403,
  })
  assert.equal(
    calls.filter((c) => c.headers.authorization === 'Bearer user-b').length,
    1,
  )
  const protectedCalls = calls.filter(
    (c) =>
      c.path.match(/\/(raw|download-url)$/) &&
      ![ids.assets, ids.svg].some((id) => c.path.includes(id)),
  )
  assert(
    protectedCalls.every((c) =>
      c.headers['x-recaptcha-token'].startsWith('file_download-'),
    ),
  )
  assert.equal(
    new Set(protectedCalls.map((c) => c.headers['x-recaptcha-token'])).size,
    protectedCalls.length,
  )
  assert(
    calls
      .filter((c) => c.path.endsWith('download-policy'))
      .every((c) =>
        c.headers['x-recaptcha-token'].startsWith(
          c.method === 'GET' ? 'file_read-' : 'file_write-',
        ),
      ),
  )
  // Exercise actual manager controls and the Markdown editor file picker.
  await page.evaluate(() => (window.showFileUi.value = true))
  await page
    .getByRole('button', { name: 'Download policy and history', exact: true })
    .click()
  await page.getByRole('checkbox', { name: 'Allow downloads' }).check()
  await page
    .locator('textarea[maxlength="2048"]')
    .fill('Enabled from policy UI')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await page.waitForFunction(() =>
    document.body.textContent.includes('Enabled from policy UI'),
  )
  assert.equal(revisions.at(-1).allowed, true)
  await page
    .locator('.markdown-editor-shell input[type="file"]')
    .setInputFiles({
      name: 'pixel.png',
      mimeType: 'image/png',
      buffer: Buffer.from(png, 'base64'),
    })
  await page
    .locator('.markdown-editor-shell .upload-field button')
    .last()
    .click()
  await page.waitForFunction(() => window.editorSource.value.includes('/raw)'))
  const uploadCall = calls.find((c) => c.path === '/files/upload')
  assert.ok(uploadCall, 'multipart upload was issued')
  assert.match(uploadCall.headers['content-type'], /^multipart\/form-data/)
  assert.ok((uploadCall.body ?? '').includes('pixel.png'))
  await page.locator('.markdown-editor-shell .markdown-body img').waitFor()
  // Explicit logout must revoke displayed URLs and strip images (logout is
  // captcha-exempt by policy, so no V2 challenge is involved anymore).
  await page.evaluate(() => window.auth.logout())
  await page.waitForFunction(
    () => document.querySelectorAll('.markdown-body img').length === 0,
  )
  assert.equal(await page.locator('.markdown-body img').count(), 0)
  assert((await page.evaluate(() => window.revoked.length)) > 0)
  assert.equal(
    await page.evaluate(() => localStorage.getItem('oj.accessToken')),
    null,
  )
  assert(calls.every((c) => !c.path.includes('?')))
  console.log(
    'PASS: anonymous categories blocked; binary assets upload/display without CAPTCHA; SVG attachment; userdata ownership/history; testdata deny/allow/revoke; independent actions/tokens; logout cleanup',
  )
} finally {
  await browser.close()
}
