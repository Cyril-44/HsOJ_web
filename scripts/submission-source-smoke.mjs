import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { writeFile, rm } from 'node:fs/promises'
const browser = await chromium.launch({ headless: true })
try {
  await writeFile(
    '.submission-source-smoke.js',
    `
    import {createApp,h} from 'vue'; import {createPinia} from 'pinia';
    import {createRouter,createMemoryHistory,RouterView} from 'vue-router';
    import {i18n} from '/src/shared/i18n/index.ts';
    import Submit from '/src/pages/ProblemSubmitPage.vue'; import Detail from '/src/pages/SubmissionDetailPage.vue';
    const router=createRouter({history:createMemoryHistory(),routes:[{path:'/problems/:slug/submit',component:Submit},{path:'/submissions/:id',component:Detail}]});
    window.router=router;const app=createApp({render:()=>h(RouterView)});app.use(createPinia());app.use(i18n);app.use(router);await router.push('/problems/sum/submit');await router.isReady();app.mount('#app');
  `,
  )
  const page = await browser.newPage()
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.addInitScript(() => {
    localStorage.setItem('oj.submission.disableAdvancedEditor', 'true')
    localStorage.setItem('oj.locale', 'en-US')
  })
  const source = '// <img src=x onerror=alert(1)>\nint main() { return 0; }\n'
  await page.route(/localhost:5175\/api\//, (route) => {
    const path = new URL(route.request().url()).pathname.replace('/api', '')
    if (path === '/auth/me')
      return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ data: { id: 'u', email: 'p@h', displayName: 'P', preferredLocale: 'en-US', role: 'user', defaultCodeOpen: true } }) })
    if (path.endsWith('/events'))
      return route.fulfill({ contentType: 'text/event-stream', body: '' })
    const data = path.startsWith('/domains/')
      ? { id: '0', name: 'Global' }
      : path === '/teams'
        ? { items: [] }
        : path === '/problems/sum'
          ? {
              slug: 'sum',
              currentRevision: { locales: [{ branch: 'en-US', language: 'en-US', title: 'Sum' }] },
            }
          : {
              id: 's',
              problemSlug: 'sum',
              language: 'cpp17',
              source,
              sourceAvailable: true,
              revisions: [],
            }
    return route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({ data }),
    })
  })
  await page.route('**/source-test', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<div id="app"></div><script type="module" src="/.submission-source-smoke.js"></script>',
    }),
  )
  await page.goto('http://localhost:5175/source-test')
  const language = page.locator('.submit-options select').first(),
    editor = page.locator('.plain-code-editor')
  await editor.waitFor()
  assert.equal(await language.inputValue(), 'cpp17')
  assert.ok((await editor.inputValue()).startsWith('#include'))
  await language.selectOption('python3')
  assert.ok((await editor.inputValue()).startsWith('import sys'))
  await editor.fill('my draft\n')
  await language.selectOption('go')
  assert.equal(await editor.inputValue(), 'my draft\n')
  const file = page.locator('input[type="file"]')
  for (const [name, expected] of [
    ['main.PY', 'python3'],
    ['main.Go', 'go'],
    ['main.CXX', 'cpp17'],
    ['main.txt', 'cpp17'],
  ]) {
    await file.setInputFiles({
      name,
      mimeType: 'text/plain',
      buffer: Buffer.from('uploaded ' + name + '\n'),
    })
    await page.waitForFunction(
      (value) => document.querySelector('.plain-code-editor')?.value === value,
      'uploaded ' + name + '\n',
    )
    assert.equal(await language.inputValue(), expected)
  }
  await page.evaluate(() => window.router.push('/submissions/s'))
  await page.getByRole('button', { name: 'Source', exact: true }).click()
  await page.locator('.source-code .hljs-keyword').first().waitFor()
  assert.equal(await page.locator('.source-code code').textContent(), source)
  assert.equal(await page.locator('.source-code img').count(), 0)
  assert.deepEqual(errors, [])
  console.log(
    'Submission source checks passed: default/template, extension detection/fallback, draft preservation, highlighted code and safe exact text.',
  )
} finally {
  await browser.close()
  await rm('.submission-source-smoke.js', { force: true })
}
