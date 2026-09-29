import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { writeFile, rm } from 'node:fs/promises'
const importUrls = []
const browser = await chromium.launch({ headless: true })
const uid = '00000000-0000-4000-8000-000000000001',
  small = '00000000-0000-4000-8000-000000000002',
  large = '00000000-0000-4000-8000-000000000003'
let snapshot = {
  version: 1,
  typeCode: 'traditional',
  subtaskMode: false,
  groups: [
    {
      name: 'default',
      scoringType: 'sum',
      scoreWeight: 100,
      cases: [
        {
          type: 'traditional',
          weight: 1,
          input: { fileId: small },
          expectedOutput: { fileId: large },
        },
      ],
    },
  ],
  updatedAt: new Date().toISOString(),
  updatedBy: uid,
  reason: 'Initial',
}
const history = [structuredClone(snapshot)],
  calls = [],
  errors = []
let failSave = false,
  uploaded = 10
function store(body) {
  snapshot = {
    ...structuredClone(body),
    version: snapshot.version + 1,
    updatedAt: new Date().toISOString(),
    updatedBy: uid,
  }
  delete snapshot.expectedVersion
  history.push(structuredClone(snapshot))
  return snapshot
}
try {
  await writeFile(
    '.workspace-smoke.js',
    `
 import {createApp,h} from 'vue';import {createPinia} from 'pinia';import {createRouter,createMemoryHistory,RouterView} from 'vue-router';
 import '/src/shared/styles.css';import {i18n} from '/src/shared/i18n/index.ts';import {createDomainRoutes} from '/src/app/domain-routes.ts';import TeamCreate from '/src/pages/TeamCreatePage.vue';import Teams from '/src/pages/TeamsPage.vue';import SourceCode from '/src/shared/components/SourceCode.vue';import {useAuthStore} from '/src/features/auth/stores/auth.ts';import {clearFileResources} from '/src/shared/files/resources.ts';import {notifications} from '/src/shared/notifications/notifications.ts';
 const routes=[...createDomainRoutes('global').map(r=>({...r,path:'/'+r.path})),{path:'/personal',children:createDomainRoutes('personal')},{path:'/team/:teamUuid',children:createDomainRoutes('team')},{path:'/teams/new',component:TeamCreate},{path:'/teams',component:Teams},{path:'/copy',component:{render:()=>h(SourceCode,{source:'int main() { return 0; }\\n',language:'cpp17'})}}];
 const router=createRouter({history:createMemoryHistory(),routes});const pinia=createPinia();const app=createApp({render:()=>h(RouterView)});app.use(pinia);app.use(i18n);app.use(router);const auth=useAuthStore(pinia);auth.user={id:'${uid}',role:'admin'};window.auth=auth;window.router=router;window.clearResources=clearFileResources;window.notices=notifications;await router.push('/problems/sum/testdata');await router.isReady();app.mount('#app');
 `,
  )
  const page = await browser.newPage({
    permissions: ['clipboard-read', 'clipboard-write'],
  })
  page.on('pageerror', (e) => {
    errors.push(e.message)
    console.error(e.message)
  })
  await page.addInitScript(() => {
    localStorage.setItem('oj.accessToken', 'token')
    localStorage.setItem('oj.locale', 'en-US')
  })
  await page.route('https://www.recaptcha.net/recaptcha/api.js?**', (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      body: "window.counter=0;window.grecaptcha={ready:cb=>cb(),render:()=>0,reset:()=>{},execute:async(k,{action})=>action+'-'+(++window.counter)};window.__hsojRecaptchaOnload()",
    }),
  )
  await page.route('https://api.pixeldrain.com/**', (route) =>
    route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({ id: 'pdabc' }),
    }),
  )
  await page.route(/localhost:5175\/api\//, async (route) => {
    const req = route.request(),
      path = new URL(req.url()).pathname.replace('/api', ''),
      method = req.method(),
      // multipart uploads have no JSON body — capture raw text for those.
      body =
        path === '/files/upload'
          ? { raw: req.postData() ?? '' }
          : req.postDataJSON(),
      headers = req.headers()
    calls.push({ path, method, body, headers })
    const reply = (data, status = 200) =>
      route.fulfill({
        status,
        contentType: 'application/json',
        body: JSON.stringify({ data }),
      })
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
    if (path.startsWith('/domains/'))
      return reply({
        id: path.split('/')[2],
        name: 'Domain',
        role: 'owner',
        isMember: true,
        ownerId: uid,
        allowPermissions: [],
        denyPermissions: [],
      })
    if (path.endsWith('/draft/history'))
      return reply({ items: history.slice().reverse() })
    if (path.endsWith('/draft/restore')) {
      assert.equal(body.expectedVersion, snapshot.version)
      return reply(
        store({
          ...history.find((h) => h.version === body.version),
          reason: body.reason,
        }),
      )
    }
    if (path.endsWith('/draft')) {
      if (method === 'GET') return reply(snapshot)
      if (failSave) return reply({}, 503)
      assert.equal(body.expectedVersion, snapshot.version)
      assert.ok(body.reason)
      return reply(store(body))
    }
    if (path.endsWith('/publish')) {
      assert.equal(body.expectedVersion, snapshot.version)
      assert.ok(body.reason)
      return reply({ draft: store(body), publishedRevisionId: 'published' })
    }
    if (path.endsWith('/preview')) {
      const id = path.split('/').at(-2)
      assert.ok(headers['x-recaptcha-token'].startsWith('file_read-'))
      return reply({
        fileId: id,
        size: id === large ? 1024 : 6,
        editable: id !== large,
        ...(id === large ? {} : { text: '1 2\n' }),
        contentType: 'text/plain',
      })
    }
    if (path === '/files/upload') {
      const raw = body.raw
      assert.match(req.headers()['content-type'], /^multipart\/form-data/)
      assert.ok(raw.includes('name="category"'))
      assert.ok(raw.includes('testdata'))
      assert.ok(raw.includes('name="file"'))
      assert.ok(req.headers()['x-recaptcha-token'].startsWith('file_write-'))
      return reply({
        id: '00000000-0000-4000-8000-000000000011',
        category: 'testdata',
      })
    }
    if (path === '/files/import') {
      assert.equal(body.category, 'testdata')
      assert.equal(body.problemSlug, 'sum')
      if (body.url === 'https://pixeldrain.com/u/pdabc') importUrls.push(body.url)
      assert.ok(headers['x-recaptcha-token'].startsWith('file_write-'))
      return reply({
        id: '00000000-0000-4000-8000-00000000000f',
        category: 'testdata',
      })
    }
    if (path === '/files') {
      assert.equal(body.category, 'testdata')
      assert.equal(body.problemSlug, 'sum')
      assert.ok(headers['x-recaptcha-token'].startsWith('file_write-'))
      return reply({
        id: `00000000-0000-4000-8000-${String(uploaded++).padStart(12, '0')}`,
      })
    }
    if (path === '/problems/sum')
      return reply({
        id: 'p',
        slug: 'sum',
        ownerId: uid,
        bankId: 'bank',
        grants: [],
        revisions: [],
        currentRevisionId: 'r1',
        currentRevision: {
          id: 'r1',
          revisionNo: 1,
          problemId: 'p',
          visibility: 'public',
          typeCode: 'traditional',
          typeConfig: {},
          timeLimitMs: 1000,
          memoryLimitKb: 262144,
          locales: [{ locale: 'en-US', title: 'Sum' }],
          createdBy: uid,
          createdAt: new Date().toISOString(),
          publishedAt: new Date().toISOString(),
          state: 'active',
        },
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      })
    return reply({ items: [] })
  })
  await page.route('**/workspace-test', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<div id="app"></div><script type="module" src="/.workspace-smoke.js"></script>',
    }),
  )
  await page.goto('http://localhost:5175/workspace-test')
  const go = async (path) =>
    page.evaluate((path) => window.router.push(path), path)
  await page.locator('.case-tile').first().waitFor()
  const beforeEmpty = calls.length
  await page.locator('.case-tile').last().click()
  await page.locator('dialog[open]').waitFor()
  // Staying in an untouched new case must not trigger autosave or uploads.
  await page.waitForTimeout(1900)
  await page.keyboard.press('Escape')
  assert.equal(await page.locator('.case-tile').count(), 2)
  assert.equal(
    calls.slice(beforeEmpty).filter((c) => c.method !== 'GET').length,
    0,
  )
  await page.screenshot({
    path: '/tmp/hsoj-testdata-workspace.png',
    fullPage: true,
  })
  await page.locator('.case-tile').first().click()
  await page.locator('dialog[open] textarea').waitFor()
  assert.equal(await page.locator('dialog[open] textarea').count(), 1)
  assert.ok(
    (await page.locator('dialog[open]').textContent()).includes('1024 B'),
  )
  await page.locator('dialog[open] textarea').fill(' edited\n')
  await page.getByRole('button', { name: 'Done', exact: true }).click()
  await page.waitForFunction(() =>
    document.querySelector('.testdata-status')?.textContent.includes('#2'),
  )
  assert.equal(snapshot.groups[0].cases[0].input.text, ' edited\n')
  assert.equal(calls.filter((c) => c.path === '/files').length, 0)
  assert.ok(snapshot.reason.startsWith('Autosave'))
  await page
    .locator('.workspace-editor select')
    .first()
    .selectOption('interactive')
  await page.getByRole('checkbox', { name: 'Enable subtasks' }).check()
  await page
    .locator('.page-heading button')
    .filter({ hasText: /Save & publish/ })
    .click()
  await page.waitForFunction(() =>
    document.querySelector('.testdata-status')?.textContent.includes('#3'),
  )
  assert.equal(snapshot.typeCode, 'interactive')
  assert.equal(snapshot.subtaskMode, true)
  await page.getByRole('button', { name: 'Restore draft', exact: true }).click()
  const row = page.locator('.history-row').filter({ hasText: '#1 ·' })
  await row.locator('input').fill('Restore for acceptance')
  await row.getByRole('button', { name: 'Restore', exact: true }).click()
  await page.waitForFunction(() =>
    document.querySelector('.testdata-status')?.textContent.includes('#4'),
  )
  assert.equal(snapshot.typeCode, 'traditional')
  assert.equal(snapshot.reason, 'Restore for acceptance')
  await page
    .locator('.workspace-editor select')
    .first()
    .selectOption('output_only')
  await go('/blogs/new')
  assert.equal(snapshot.typeCode, 'output_only')
  assert.ok(snapshot.reason.includes('leaving'))
  await page.locator('.blog-new-form').waitFor()
  // All standalone creation routes retain the intended domain; list pages have no inline creation form.
  for (const [path, selector] of [
    ['/blogs/new', '.blog-new-form'],
    ['/personal/blogs/new', '.blog-new-form'],
    ['/team/' + uid + '/blogs/new', '.blog-new-form'],
    ['/discussions/new', '.discussion-new-form'],
    ['/team/' + uid + '/discussions/new', '.discussion-new-form'],
    ['/personal/contests/new', '.contest-create-form'],
    ['/team/' + uid + '/contests/new', '.contest-create-form'],
    ['/teams/new', '.team-create-form'],
  ]) {
    await go(path)
    await page.locator(selector).waitFor()
  }
  for (const path of ['/blogs', '/discussions', '/contests', '/teams']) {
    await go(path)
    assert.equal(
      await page
        .locator(
          '.blog-new-form,.discussion-new-form,.contest-create-form,.team-create-form',
        )
        .count(),
      0,
    )
    assert.ok(await page.locator('a[href$="/new"]').count())
  }
  await go('/copy')
  await page.getByRole('button', { name: 'Copy code' }).click()
  assert.equal(
    await page.evaluate(() => navigator.clipboard.readText()),
    'int main() { return 0; }\n',
  )
  await go('/problems/sum/testdata')
  await page.locator('.workspace-editor select').first().waitFor()
  failSave = true
  await page
    .locator('.workspace-editor select')
    .first()
    .selectOption('communication')
  await page.waitForFunction(() =>
    window.notices.value.some((n) => n.kind === 'error'),
  )
  assert.ok(
    await page.evaluate(() =>
      Object.keys(localStorage).some((key) =>
        key.startsWith('oj.testdata-draft:'),
      ),
    ),
  )
  page.on('dialog', (dialog) => dialog.accept())
  await page.reload()
  await page.waitForFunction(
    () =>
      document.querySelector('.workspace-editor select')?.value ===
      'communication',
  )
  await go('/blogs')
  // 旧 /testdata 地址已重定向到编辑页 testdata 选项卡；被离开守卫拦下后仍停在编辑页。
  assert.equal(
    await page.evaluate(() => window.router.currentRoute.value.path),
    '/problems/sum/edit',
  )
  failSave = false
  // 手动保存按钮已移除：离开守卫现在负责落盘（failSave 已恢复）。
  const currentVersion = snapshot.version
  await go('/blogs')
  await page.waitForFunction(
    () => window.router.currentRoute.value.path === '/blogs',
    undefined,
    { polling: 250 },
  )
  await go('/problems/sum/edit?tab=testdata')
  await page.locator('.workspace-editor').waitFor()
  await page.waitForFunction(
    (version) =>
      document
        .querySelector('.testdata-status')
        ?.textContent.includes('#' + (version + 1)),
    currentVersion,
    { polling: 250 },
  )
  await page.waitForFunction(
    () =>
      !Object.keys(localStorage).some((key) =>
        key.startsWith('oj.testdata-draft:'),
      ),
  )
  const caseCount = snapshot.groups.reduce((n, g) => n + g.cases.length, 0)
  await page.locator('.case-tile').last().click()
  await page.locator('dialog[open] textarea').first().fill(' 42\n')
  await page.getByRole('button', { name: 'Done', exact: true }).click()
  await page.waitForFunction(version => document.querySelector('.testdata-status')?.textContent.includes('#' + (version + 2)), currentVersion)
  // Link import: paste a supported file-host link; the backend fetches it into the case.
  await page.locator('.case-tile').first().click()
  // Unified upload control, provider method: pixeldrain browser upload
  // (mocked) → returned link goes to /files/import.
  const inputField = page.locator('dialog[open] .upload-field').first()
  await inputField.locator('select').selectOption('pixeldrain')
  await inputField
    .locator('input[type="file"]')
    .setInputFiles({ name: 'case.in', mimeType: 'text/plain', buffer: Buffer.from('42\n') })
  await inputField.locator('button').click()

  await page.locator('dialog[open] .asset-editor details').first().waitFor()
  await page.getByRole('button', { name: 'Done', exact: true }).click()
  assert.deepEqual(importUrls, ['https://pixeldrain.com/u/pdabc'])
  // Direct method: streaming multipart to /files/upload (same-origin, no CORS).
  await page.locator('.case-tile').last().click()
  await page.locator('dialog[open]').waitFor()
  await inputField.locator('select').selectOption('direct')
  await inputField
    .locator('input[type="file"]')
    .setInputFiles({ name: 'direct.in', mimeType: 'text/plain', buffer: Buffer.from('7\n') })
  await inputField.locator('button').click()
  await page.waitForFunction(
    () => document.querySelectorAll('.case-tile').length === 3,
    { polling: 250 },
  )
  await page.keyboard.press('Escape')
  assert.equal(snapshot.groups.reduce((n, g) => n + g.cases.length, 0), caseCount + 1)
  assert.equal(snapshot.groups.at(-1).cases.at(-1).input.text, ' 42\n')
  assert.equal(snapshot.groups.at(-1).cases.at(-1).expectedOutput.text, '')
  assert.equal(calls.filter(c => c.path === '/files').length, 0)
  await page
    .locator('.workspace-editor select')
    .first()
    .selectOption('traditional')
  await page.evaluate(() => {
    localStorage.removeItem('oj.accessToken')
    window.clearResources()
  })
  assert.equal(
    await page.evaluate(() =>
      Object.keys(localStorage).some((key) =>
        key.startsWith('oj.testdata-draft:'),
      ),
    ),
    false,
  )
  assert.equal(await page.locator('.workspace-editor').count(), 0)
  const writes = calls.filter(
    (c) => ['PUT', 'POST'].includes(c.method) && c.path.includes('/testdata/'),
  )
  assert.ok(
    writes.every(
      (c) =>
        c.headers.authorization === 'Bearer token' &&
        c.headers['x-recaptcha-token']?.startsWith('problem_write-') &&
        c.headers['idempotency-key'],
    ),
  )
  assert.deepEqual(errors, [])
  console.log(
    'Workspace acceptance passed: copy, creation routes/domain/list separation, <1KiB preview, autosave, atomic publish, restore reasons, leave guard, recovery and logout cleanup.',
  )
} finally {
  await browser.close()
  await rm('.workspace-smoke.js', { force: true })
}
