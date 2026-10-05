// ProblemsPage pagination acceptance: slicing, bar, URL sync, filter clamp.
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { writeFile, rm } from 'node:fs/promises'

const TOTAL = 120
const problems = Array.from({ length: TOTAL }, (_, i) => ({
  id: `p${i}`,
  domainId: '0',
  bankId: 'bank-main',
  slug: `slug-${String(i).padStart(3, '0')}`,
  ownerId: 'u',
  currentRevisionId: 'r',
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
  bank: { id: 'bank-main', displayName: 'Local' },
  currentRevision: {
    id: 'r',
    revisionNo: 1,
    problemId: 'p',
    visibility: 'public',
    typeCode: 'traditional',
    typeConfig: {},
    timeLimitMs: 1000,
    memoryLimitKb: 262144,
    branches: [{ branch: 'zh-CN', language: 'zh-CN', title: `题目 ${i}` }],
    createdBy: 'u',
    createdAt: new Date().toISOString(),
    publishedAt: new Date().toISOString(),
    state: 'active',
  },
}))

const listCalls = []
const browser = await chromium.launch({ headless: true })
try {
  const page = await browser.newPage({ viewport: { width: 1360, height: 900 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.addInitScript(() => {
    localStorage.setItem('oj.accessToken', 'token')
    localStorage.setItem('oj.locale', 'en-US')
  })
  await page.route(/localhost:5175\/api\//, (route) => {
    const path = new URL(route.request().url()).pathname.replace('/api', '')
    const reply = (data) =>
      route.fulfill({ contentType: 'application/json', body: JSON.stringify({ data }) })
    if (path === '/auth/me')
      return reply({
        id: 'u', email: 'probe@hsoj.local', displayName: 'Probe',
        preferredLocale: 'en-US', role: 'user', defaultCodeOpen: true,
      })
    if (path.startsWith('/domains/'))
      return reply({ id: '0', kind: 'global', name: 'Global', role: 'owner', allowPermissions: [], denyPermissions: [] })
    if (path === '/problems' && route.request().method() === 'GET') {
      const params = new URL(route.request().url()).searchParams
      listCalls.push({
        page: params.get('page'),
        pageSize: params.get('pageSize'),
        q: params.get('q') ?? '',
      })
      let items = problems
      const q = (params.get('q') ?? '').toLowerCase()
      if (q)
        items = items.filter(
          (item) =>
            item.slug.toLowerCase().includes(q) ||
            item.currentRevision.branches.some((locale) =>
              locale.title.toLowerCase().includes(q),
            ),
        )
      const size = Number(params.get('pageSize') ?? 50) || 50
      const target = Math.max(1, Number(params.get('page') ?? 1) || 1)
      return reply({
        items: items.slice((target - 1) * size, target * size),
        total: items.length,
        page: target,
        pageSize: size,
      })
    }
    if (path === '/problem-banks')
      return reply({
        items: [
          { id: 'bank-main', displayName: 'Main', isEnabled: true, isPrimary: true },
        ],
      })
    if (path === '/languages') return reply({ items: [] })
    if (path === '/contests') return reply({ items: [], total: 0 })
    if (path === '/tags') return reply({ items: [] })
    throw new Error(`Unexpected API ${path}`)
  })
  await writeFile(
    '.pagination-smoke-entry.js',
    `
 import {createApp,h} from 'vue';
 import {createPinia} from 'pinia';
 import {createRouter,createMemoryHistory,RouterView} from 'vue-router';
 import {i18n} from '/src/shared/i18n/index.ts';
 import List from '/src/pages/ProblemsPage.vue';
 import '/src/shared/styles.css';
 const router=createRouter({history:createMemoryHistory(),routes:[{path:'/problems',component:List}]});
 window.router=router;
 const app=createApp({render:()=>h(RouterView)});app.use(createPinia());app.use(i18n);app.use(router);await router.push('/problems');await router.isReady();app.mount('#app');
 `,
  )
  await page.route('**/pagination-test', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<html><body><div id="app"></div><script type="module" src="/.pagination-smoke-entry.js"></script></body></html>',
    }),
  )
  await page.goto('http://localhost:5175/pagination-test')

  const rows = page.locator('.problem-list-row:not(.problem-list-head)')
  await rows.first().waitFor()
  const bar = page.locator('.pagination-bar')

  // 第 1 页：50 行，汇总 120 条 3 页；每次请求恰好一页（pageSize=50）
  assert.equal(await rows.count(), 50)
  assert.deepEqual(
    listCalls.at(-1),
    { page: '1', pageSize: '50', q: '' },
    'one page per request',
  )
  assert.match(await bar.locator('.page-summary').textContent(), /120 items · page 1 of 3/)
  assert.equal(await bar.locator('.page-btn.active').textContent(), '1')

  // 点击第 2 页：服务端返回该页切片 + URL 同步 ?page=2
  await bar.locator('.page-btn', { hasText: '2' }).click()
  await page.waitForFunction(
    () =>
      document.querySelector('.problem-list-row:not(.problem-list-head) .mono')
        ?.textContent === 'slug-050',
    undefined,
    { polling: 250 },
  )
  assert.deepEqual(listCalls.at(-1), { page: '2', pageSize: '50', q: '' })
  assert.match(
    await rows.first().locator('.mono').textContent(),
    /^slug-050$/,
  )
  assert.equal(
    await page.evaluate(() => window.router.currentRoute.value.query.page),
    '2',
  )

  // 末页 »：第 3 页 20 行
  await bar.locator('.page-btn[title="Last page"]').click()
  await page.waitForFunction(() => document.querySelectorAll('.problem-list-row:not(.problem-list-head)').length === 20)
  assert.match(await rows.first().locator('.mono').textContent(), /^slug-100$/)

  // 回首页 «：URL 参数移除（保持干净默认 URL）
  await bar.locator('.page-btn[title="First page"]').click()
  await page.waitForFunction(() => document.querySelectorAll('.problem-list-row:not(.problem-list-head)').length === 50)
  assert.equal(
    await page.evaluate(() => window.router.currentRoute.value.query.page),
    undefined,
  )

  // 停在第 2 页时缩小结果集（关键词只匹配 1 条）→ 服务端搜索回第 1 页
  await bar.locator('.page-btn', { hasText: '2' }).click()
  await page.waitForFunction(
    () =>
      document.querySelector('.problem-list-row:not(.problem-list-head) .mono')
        ?.textContent === 'slug-050',
    undefined,
    { polling: 250 },
  )
  await page.locator('.filter-bar input[type="search"]').fill('slug-005')
  await page.waitForFunction(
    () => document.querySelectorAll('.problem-list-row:not(.problem-list-head)').length === 1,
    undefined,
    { polling: 250 },
  )
  assert.equal(await bar.count(), 0, 'single item should hide the bar')
  // 搜索走服务端：q 已随请求发出。
  assert.equal(listCalls.at(-1).q, 'slug-005')
  assert.equal(listCalls.at(-1).page, '1')

  assert.deepEqual(errors, [])
  console.log(
    'pagination acceptance passed: server-side 50/page (one request per page), page-2 navigation with URL sync, last-page 20 rows, clean first-page URL, server-side search resets to page 1.',
  )
} finally {
  await browser.close()
  await rm('.pagination-smoke-entry.js', { force: true })
}
