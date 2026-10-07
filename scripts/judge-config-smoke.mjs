// Actual Vue controls and API payloads; backend and CAPTCHA are mocked.
import { chromium } from 'playwright'
import { writeFile, rm } from 'node:fs/promises'
import assert from 'node:assert/strict'
const browser = await chromium.launch({ headless: true })
const calls = [],
  errors = []
const uuid = '00000000-0000-4000-8000-000000000009'
let config = {
  interactor: { text: 'SECRET_INTERACTOR' },
  communication: { mode: 'dual_source' },
}
let type = 'communication',
  revision = 1
function detail(slug) {
  return {
    id: 'p',
    slug,
    ownerId: 'u',
    bankId: 'bank',
    grants: [],
    revisions: [],
    currentRevisionId: 'r' + revision,
    currentRevision: {
      id: 'r' + revision,
      revisionNo: revision,
      state: 'active',
      publishedAt: new Date().toISOString(),
      typeCode: type,
      typeConfig: config,
      timeLimitMs: 1000,
      memoryLimitKb: 262144,
      visibility: 'public',
      branches: [
        { branch: 'en-US', language: 'en-US', title: 'Communication', statement: 'Statement' },
      ],
    },
  }
}
try {
  const page = await browser.newPage()
  page.on('pageerror', (e) => errors.push(e.message))
  await page.addInitScript(() => {
    localStorage.setItem('oj.accessToken', 'token')
    localStorage.setItem('oj.locale', 'en-US')
    localStorage.setItem('oj.submission.disableAdvancedEditor', 'true')
  })
  await page.route('https://www.recaptcha.net/recaptcha/api.js?**', (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      body: "window.n=0;window.grecaptcha={ready:cb=>cb(),render:()=>0,reset:()=>{},execute:async(k,{action})=>action+'-'+(++window.n)};window.__hsojRecaptchaOnload()",
    }),
  )
  // Match by regex: the app's axios base is VITE_API_BASE_URL=/api/.
  await page.route(/localhost:5175\/api\//, async (route) => {
    const req = route.request(),
      path = new URL(req.url()).pathname.replace('/api', ''),
      method = req.method(),
      body = path === '/files/upload' ? { raw: req.postData() ?? '' } : req.postDataJSON()
    calls.push({ path, method, body, headers: req.headers() })
    const reply = (data) =>
      route.fulfill({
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
    if (path === '/contests') return reply({ items: [], total: 0 })
    if (path.endsWith('/scoreboard'))
      return reply({ entries: [], freeze: { isFrozen: false } })
    if (path === '/contests/c/submit') return reply({ id: 'cs' })
    if (path === '/contests/c')
      return reply({
        id: 'c',
        name: 'Contest',
        format: 'fully_open',
        startsAt: new Date(Date.now() - 60000).toISOString(),
        endsAt: new Date(Date.now() + 3600000).toISOString(),
        problems: [
          { label: 'A', problemSlug: 'dual' },
          { label: 'B', problemSlug: 'plain' },
        ],
      })
    if (path.startsWith('/domains/'))
      return reply({ id: '0', kind: 'global', name: 'Global', role: 'owner' })
    if (path === '/teams') return reply({ items: [] })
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
          'traditional',
          'interactive',
          'communication',
          'output_only',
        ].map((code) => ({ code, displayName: code, isEnabled: true })),
      })
    if (path === '/files/upload') return reply({ id: uuid, category: 'testdata' })
    if (/^\/files\/[^/]+\/raw$/.test(path))
      return route.fulfill({ contentType: 'text/x-c++src', body: 'int main(){}' })
    if (path === '/files') return reply({ id: uuid, category: 'testdata' })
    if (path === '/submissions') return reply({ id: 's' })
    if (path.startsWith('/problems/')) {
      if (method === 'PATCH') {
        config = body.typeConfig
        type = body.typeCode
        revision++
      }
      return reply(detail(path.split('/')[2]))
    }
    throw Error(`Unexpected ${method} ${path}`)
  })
  await writeFile(
    '.judge-smoke-entry.js',
    `
import {createApp,h} from 'vue';import {createPinia} from 'pinia';import {createRouter,createMemoryHistory,RouterView} from 'vue-router';import {i18n} from '/src/shared/i18n/index.ts';import Contest from '/src/pages/ContestDetailPage.vue';import Edit from '/src/pages/ProblemEditPage.vue';import Submit from '/src/pages/ProblemSubmitPage.vue';import {notifications} from '/src/shared/notifications/notifications.ts';
const router=createRouter({history:createMemoryHistory(),routes:[{path:'/contests/:contestId',component:Contest},{path:'/problems/:slug/edit',component:Edit},{path:'/problems/:slug/submit',component:Submit},{path:'/submissions/:id',component:{render:()=>h('div','Submitted')}}]});window.router=router;window.notices=notifications;
const app=createApp({render:()=>h(RouterView,{key:router.currentRoute.value.path})});app.use(createPinia());app.use(i18n);app.use(router);await router.push('/problems/dual/submit');await router.isReady();app.mount('#app');`,
  )
  await page.route('**/judge-test', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<div id="app"></div><script type="module" src="/.judge-smoke-entry.js"></script>',
    }),
  )
  await page.goto('http://localhost:5175/judge-test')
  await page
    .getByRole('textbox', { name: 'Partner program', exact: true })
    .waitFor()
  assert.equal(await page.locator('.plain-code-editor').count(), 2)
  assert.ok(
    !(await page.locator('body').innerText()).includes('SECRET_INTERACTOR'),
  )
  await page
    .getByRole('textbox', { name: 'Main program', exact: true })
    .fill('int main(){return 0;}')
  await page
    .getByRole('textbox', { name: 'Partner program', exact: true })
    .fill('')
  await page.locator('.page-heading button').click()
  assert.equal(calls.filter((c) => c.path === '/submissions').length, 0)
  await page
    .getByRole('textbox', { name: 'Partner program', exact: true })
    .fill('int main(){return 1;}')
  await page.locator('.page-heading button').click()
  await page.getByText('Submitted', { exact: true }).waitFor()
  let submission = calls.find((c) => c.path === '/submissions')
  assert.equal(submission.body.partnerSource, 'int main(){return 1;}')
  assert.equal(submission.body.language, 'cpp17')
  assert.equal(submission.headers.authorization, 'Bearer token')
  assert.ok(submission.headers['x-recaptcha-token'])
  type = 'traditional'
  config = {}
  await page.evaluate(() => window.router.push('/problems/plain/submit'))
  await page.locator('.plain-code-editor').waitFor()
  assert.equal(await page.locator('.plain-code-editor').count(), 1)
  await page.locator('.cpp-upload input').setInputFiles({
    name: 'solution.py',
    mimeType: 'text/plain',
    buffer: Buffer.from('print(1)'),
  })
  await page.waitForFunction(
    () => document.querySelector('.plain-code-editor')?.value === 'print(1)',
  )
  await page.locator('.page-heading button').click()
  await page.getByText('Submitted', { exact: true }).waitFor()
  submission = calls.filter((c) => c.path === '/submissions').at(-1)
  assert.equal(submission.body.language, 'python3')
  assert.equal(Object.hasOwn(submission.body, 'partnerSource'), false)
  type = 'communication'
  config = {
    interactor: { text: 'SECRET_INTERACTOR' },
    communication: {
      mode: 'single_source',
      harness: { text: 'SECRET_HARNESS' },
    },
  }
  await page.evaluate(() => window.router.push('/problems/dual/edit'))
  await page
    .getByRole('tab', { name: 'Problem configuration', exact: true })
    .click()
  await page.locator('.code-nav button', { hasText: 'harness' }).click()
  await page
    .getByRole('textbox', { name: 'harness.cpp', exact: true })
    .waitFor()
  await page
    .locator('.judge-config select')
    .filter({ has: page.locator('option[value=dual_source]') })
    .selectOption('dual_source')
  await page.locator('.code-nav button', { hasText: 'Interactor library' }).click()
  await page
    .locator('.judge-asset input[type=file]')
    .first()
    .setInputFiles({
      name: 'interactor.cpp',
      mimeType: 'text/plain',
      buffer: Buffer.from('int main(){}'),
    })
  await page
    .locator('.judge-asset .upload-field .upload-submit')
    .first()
    .click()
  // 上传后：无 UUID 输入，编辑器直接内联展示上传的源码。
  await page.waitForFunction(
    () =>
      document.querySelector('.judge-asset textarea')?.value === 'int main(){}',
  )
  assert.equal(
    await page.locator('.judge-asset input[placeholder=UUID]').count(),
    0,
    'UUID input must not be shown',
  )
  assert.equal(
    await page.locator('.judge-asset > select').count(),
    0,
    'inline/file mode select must not be shown',
  )
  // 内联编辑已上传的资产 → 静默回存为新文件（再次 multipart 上传）。
  const uploadsBefore = calls.filter((c) => c.path === '/files/upload').length
  await page
    .locator('.judge-asset textarea')
    .first()
    .fill('int main(){return 42;}')
  const writebackDeadline = Date.now() + 15_000
  for (;;) {
    const uploads = calls.filter((c) => c.path === '/files/upload')
    if (uploads.length > uploadsBefore && uploads.at(-1).body.raw.includes('return 42'))
      break
    if (Date.now() > writebackDeadline)
      throw new Error('edited judge asset was never written back to a file')
    await page.waitForTimeout(250)
  }
  // The save-completion signal (#revision) lives in the statement panel.
  await page.getByRole('tab', { name: 'Statement', exact: true }).click()
  await page
    .locator('.page-heading button')
    .filter({ hasText: /Save & publish/ })
    .click()
  try {
    await page.waitForFunction(() =>
      document
        .querySelector('.locale-editor .section-heading')
        ?.textContent.includes('#2'),
    )
  } catch {
    throw new Error('save #2 never appeared')
  }
  const patch = calls.find((c) => c.method === 'PATCH')
  assert.deepEqual(patch.body.typeConfig, {
    interactor: { fileId: uuid },
    communication: { mode: 'dual_source' },
  })
  assert.match(patch.headers['x-recaptcha-token'], /^problem_write-/)
  const upload = calls.find((c) => c.path === '/files/upload')
  assert.ok(upload, 'judge asset uploaded via multipart')
  assert.match(upload.headers['content-type'], /^multipart\/form-data/)
  assert.ok(upload.body.raw.includes('interactor.cpp'))
  assert.ok(upload.body.raw.includes('testdata'))
  assert.ok(upload.body.raw.includes('dual'))
  assert.match(upload.headers['x-recaptcha-token'], /^file_write-/)
  type = 'communication'
  config = {
    interactor: { text: 'SECRET' },
    communication: { mode: 'dual_source' },
  }
  await page.evaluate(() => window.router.push('/contests/c'))
  await page
    .getByRole('textbox', { name: 'Partner program', exact: true })
    .waitFor()
  await page
    .getByRole('textbox', { name: 'Main program', exact: true })
    .fill('main code')
  await page
    .getByRole('textbox', { name: 'Partner program', exact: true })
    .fill('partner code')
  await page.locator('.contest-submit button.primary').click()
  await page.getByText('Submitted', { exact: true }).waitFor()
  let contestSubmission = calls
    .filter((c) => c.path === '/contests/c/submit')
    .at(-1)
  assert.equal(contestSubmission.body.partnerSource, 'partner code')
  assert.equal(contestSubmission.body.language, 'cpp17')
  assert.equal(contestSubmission.headers.authorization, 'Bearer token')
  assert.ok(contestSubmission.headers['x-recaptcha-token'])
  await page.evaluate(() => window.router.push('/contests/c'))
  await page
    .getByRole('textbox', { name: 'Partner program', exact: true })
    .waitFor()
  type = 'traditional'
  config = {}
  await page.locator('.contest-form-grid select').first().selectOption('B')
  await page.waitForFunction(
    () =>
      document.querySelectorAll('.contest-editors textarea').length === 1 &&
      !document.querySelector('.contest-submit button.primary').disabled,
  )
  await page.locator('.contest-submit button.primary').click()
  await page.getByText('Submitted', { exact: true }).waitFor()
  contestSubmission = calls
    .filter((c) => c.path === '/contests/c/submit')
    .at(-1)
  assert.equal(contestSubmission.body.problemLabel, 'B')
  assert.equal(Object.hasOwn(contestSubmission.body, 'partnerSource'), false)
  assert.deepEqual(errors, [])
  console.log('Judge configuration / dual-source browser smoke passed')
} finally {
  await browser.close()
  await rm('.judge-smoke-entry.js', { force: true })
}
