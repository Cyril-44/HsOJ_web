// Real ProblemsPage + ProblemEditPage against mocked API: tag picker,
// difficulty, list columns (solve status / stats), and meta persistence.
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { writeFile, rm } from 'node:fs/promises'
const browser = await chromium.launch({ headless: true })
const calls = []
const errors = []
const dictionary = ['dp', '数据结构', '贪心', 'math']
let detail
function revision() {
  return {
    id: 'revision-1',
    revisionNo: 1,
    problemId: 'p',
    visibility: 'public',
    typeCode: 'traditional',
    typeConfig: {},
    timeLimitMs: 1000,
    memoryLimitKb: 262144,
    branches: [
      { branch: 'zh-CN', language: 'zh-CN', title: '两数之和' },
      { branch: 'en-US', language: 'en-US', title: 'Two Sum' },
    ],
    createdBy: 'u',
    reason: 'test',
    createdAt: new Date().toISOString(),
    publishedAt: new Date().toISOString(),
    state: 'active',
  }
}
function summary(overrides = {}) {
  return {
    id: 'p1',
    bankId: 'bank',
    slug: 'dp-1',
    ownerId: 'u',
    currentRevisionId: 'revision-1',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    bank: { id: 'bank', displayName: 'Local' },
    currentRevision: revision(),
    ...overrides,
  }
}
const summaries = [
  summary(),
  summary({
    id: 'p2',
    slug: 'greedy-2',
    currentRevision: { ...revision(), branches: [{ branch: 'zh-CN', language: 'zh-CN', title: '贪心题' }] },
    tags: ['贪心'],
    difficulty: 5,
    stats: { submissionCount: 1000, acceptedCount: 1 },
    myStatus: 'attempted',
  }),
  summary({
    id: 'p3',
    slug: 'plain-3',
    currentRevision: { ...revision(), branches: [{ branch: 'zh-CN', language: 'zh-CN', title: '无标签题' }] },
  }),
]
summaries.push(
  summary({
    id: 'p4',
    slug: 'remote-4',
    bank: { id: 'bank-remote', displayName: 'Remote' },
    currentRevision: { ...revision(), branches: [{ branch: 'zh-CN', language: 'zh-CN', title: '远程题库题' }] },
  }),
)
summaries[0].tags = ['dp', '数据结构']
summaries[0].difficulty = 2
summaries[0].stats = { submissionCount: 100, acceptedCount: 63 }
summaries[0].myStatus = 'solved'
detail = { ...summaries[0], revisions: [revision()], grants: [] }
try {
  const page = await browser.newPage({ viewport: { width: 1360, height: 900 } })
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
      body: "window.n=0;window.grecaptcha={ready:cb=>cb(),render:()=>0,reset:()=>{},execute:async(k,{action})=>action+'-'+(++window.n)};window.__hsojRecaptchaOnload()",
    }),
  )
  await page.route(/localhost:5175\/api\//, async (route) => {
    const req = route.request(),
      path = new URL(req.url()).pathname.replace('/api', ''),
      method = req.method(),
      body = req.postDataJSON()
    calls.push({ path, method, body, headers: req.headers() })
    if (method !== 'GET')
      console.log('REQ', method, path, 'captcha=', req.headers()['x-recaptcha-token'] ?? 'MISSING')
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
    if (path.startsWith('/domains/'))
      return reply({
        id: '0',
        kind: 'global',
        name: 'Global',
        role: 'owner',
        allowPermissions: [],
        denyPermissions: [],
      })
    if (path === '/problem-banks')
      return reply({
        items: [
          { id: 'bank', displayName: 'Local', isEnabled: true, isPrimary: true },
          { id: 'bank-remote', displayName: 'Remote', isEnabled: true, isPrimary: false },
        ],
      })
    if (path === '/languages')
      return reply({
        items: [
          { language: 'cpp', version: '11', displayName: 'C++ 11' },
          { language: 'cpp', version: '17', displayName: 'C++ 17' },
          { language: 'java', version: '8', displayName: 'Java 8' },
          { language: 'go', version: '', displayName: 'Go' },
          { language: 'python', version: '3', displayName: 'Python 3' },
        ],
      })
    if (path === '/problem-types')
      return reply({
        items: [{ code: 'traditional', displayName: 'Traditional', isEnabled: true }],
      })
    if (path === '/tags') {
      const q = (new URL(req.url()).searchParams.get('q') ?? '').toLowerCase()
      const items = dictionary
        .filter((name) => !q || name.toLowerCase().includes(q))
        .map((name) => ({ name, usageCount: 1 }))
      return reply({ items })
    }
    if (path === '/problems' && method === 'GET') {
      const params = new URL(route.request().url()).searchParams
      let items = summaries
      const q = (params.get('q') ?? '').toLowerCase()
      if (q)
        items = items.filter(
          (item) =>
            item.slug.toLowerCase().includes(q) ||
            (item.tags ?? []).some((tag) => tag.toLowerCase().includes(q)),
        )
      if (params.get('bankIds'))
        items = items.filter((item) =>
          params.get('bankIds').split(',').includes(item.bank.id),
        )
      if (params.get('visibility'))
        items = items.filter(
          (item) => item.currentRevision.visibility === params.get('visibility'),
        )
      if (params.get('difficulty'))
        items = items.filter((item) => (item.difficulty ?? 0) === Number(params.get('difficulty')))
      if (params.get('tags'))
        items = items.filter((item) =>
          params.get('tags').split(',').every((tag) => (item.tags ?? []).includes(tag)),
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
    if (path === '/problems/dp-1' && method === 'GET') return reply(detail)
    if (path === '/problems/dp-1/meta' && method === 'PATCH') {
      detail = { ...detail, ...body }
      return reply(detail)
    }
    if (path === '/problems/dp-1' && method === 'PATCH')
      return reply({ ...detail, ...body })
    if (path === '/problems/dp-1/publish') return reply(detail)
    throw new Error(`Unexpected API ${method} ${path}`)
  })
  await writeFile(
    '.problem-meta-smoke-entry.js',
    `
 import {createApp,h} from 'vue';
 import {createPinia} from 'pinia';
 import {createRouter,createMemoryHistory,RouterView} from 'vue-router';
 import {i18n} from '/src/shared/i18n/index.ts';
 import List from '/src/pages/ProblemsPage.vue'; import Edit from '/src/pages/ProblemEditPage.vue';
 import '/src/shared/styles.css';
 import {notifications} from '/src/shared/notifications/notifications.ts';
 const router=createRouter({history:createMemoryHistory(),routes:[{path:'/problems',component:List},{path:'/problems/:slug/edit',component:Edit},{path:'/problems/:slug',component:{render:()=>null}}]});
 window.router=router;window.notices=notifications;
 const app=createApp({render:()=>h(RouterView,{key:router.currentRoute.value.path})});app.use(createPinia());app.use(i18n);app.use(router);await router.push('/problems');await router.isReady();app.mount('#app');
 `,
  )
  await page.route('**/problem-meta-test', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<html><body><div id="app"></div><script type="module" src="/.problem-meta-smoke-entry.js"></script></body></html>',
    }),
  )
  await page.goto('http://localhost:5175/problem-meta-test')
  await page.locator('.problem-list-row:not(.problem-list-head)').first().waitFor()

  // ── 列表：7 列表头 ──
  const head = await page
    .locator('.problem-list-head span')
    .allTextContents()
  assert.deepEqual(
    head.map((s) => s.trim()),
    ['State', 'Slug', 'Name', 'Tags', 'Difficulty', 'Submissions', 'Acceptance'],
  )
  const rows = page.locator('.problem-list-row:not(.problem-list-head)')
  assert.equal(await rows.count(), 3)
  const status = (row) => rows.nth(row).locator('.problem-status-col')
  const stat = (row, n) => rows.nth(row).locator('.problem-stat-col').nth(n)
  // 行 1：已通过 ✓ / easy / 100 / 63%
  assert.equal((await status(0).textContent()).trim(), '✓')
  assert.ok(await status(0).evaluate((el) => el.classList.contains('problem-status--solved')))
  assert.equal((await stat(0, 0).textContent()).trim(), '2')
  assert.equal((await stat(0, 1).textContent()).trim(), '100')
  assert.equal((await stat(0, 2).textContent()).trim(), '63%')
  // 行 2：提交未过 ✗ / hard / 50 / <1%
  assert.equal((await status(1).textContent()).trim(), '✗')
  assert.ok(await status(1).evaluate((el) => el.classList.contains('problem-status--attempted')))
  assert.equal((await stat(1, 0).textContent()).trim(), '5')
  assert.equal((await stat(1, 2).textContent()).trim(), '<1%')
  // 行 3：未提交留空，缺省元数据显示 —
  assert.equal((await status(2).textContent()).trim(), '')
  assert.equal((await stat(2, 0).textContent()).trim(), '—')
  assert.equal((await stat(2, 1).textContent()).trim(), '—')
  assert.equal((await stat(2, 2).textContent()).trim(), '—')

  // ── 布局：7 列网格在表头与每个数据行之间逐列对齐 ──
  const xs = await page.evaluate(() => {
    const cols = (row) =>
      [...row.children].map((c) => Math.round(c.getBoundingClientRect().x))
    return {
      head: cols(document.querySelector('.problem-list-head')),
      rows: [...document.querySelectorAll('.problem-list-row:not(.problem-list-head)')].map(cols),
    }
  })
  assert.equal(xs.head.length, 7)
  for (const row of xs.rows) assert.deepEqual(row, xs.head)

  // ── 标签点击筛选（不触发路由跳转）──
  await rows.nth(0).locator('.problem-tag--filter', { hasText: 'dp' }).click()
  await page.waitForFunction(() => document.querySelectorAll('.problem-list-row:not(.problem-list-head)').length === 1)
  assert.equal(
    await page.locator('.filter-bar input[type="search"]').inputValue(),
    'dp',
  )
  await page.locator('.filter-bar input[type="search"]').fill('')
  await page.waitForFunction(() => document.querySelectorAll('.problem-list-row:not(.problem-list-head)').length === 3)

  // ── 题库多选筛选：默认仅主题库 → +Remote（并集）→ −Remote → 全部=不限 → 回默认 ──
  assert.equal(await rows.count(), 3)
  const rowCount = () =>
    document.querySelectorAll('.problem-list-row:not(.problem-list-head)').length
  await page.locator('.bank-chip', { hasText: 'Remote' }).click()
  await page.waitForFunction(() => document.querySelectorAll('.problem-list-row:not(.problem-list-head)').length === 4)
  assert.match(await page.evaluate(() => document.body.textContent), /远程题库题/)
  await page.locator('.bank-chip', { hasText: 'Remote' }).click()
  await page.waitForFunction(() =>
    document.querySelectorAll('.problem-list-row:not(.problem-list-head)').length === 3)
  await page.locator('.bank-filter').nth(1).locator('.bank-chips button', { hasText: 'All' }).click()
  await page.waitForFunction(() => document.querySelectorAll('.problem-list-row:not(.problem-list-head)').length === 4)
  await page.locator('.bank-chip', { hasText: 'Local' }).click()
  await page.waitForFunction(() => document.querySelectorAll('.problem-list-row:not(.problem-list-head)').length === 3)

  // ── 编辑页：TagInput 自动补全 / 新建 / 去重，难度选择 ──
  await page.screenshot({ path: '.problem-meta-smoke-list.png', fullPage: true })
  await page.evaluate(() => window.router.push('/problems/dp-1/edit'))
  await page.getByRole('tab', { name: 'Problem configuration', exact: true }).waitFor()
  await page.getByRole('tab', { name: 'Problem configuration', exact: true }).click()
  const tagInput = page.locator('.tag-field')
  await tagInput.waitFor()
  assert.deepEqual(
    (await page.locator('.tag-chip').allTextContents()).map((s) => s.replace('×', '').trim()),
    ['dp', '数据结构'],
  )
  console.log('DEBUG inputs:', await page.evaluate(() =>
    [...document.querySelectorAll('.problem-config-fields input, .problem-config-fields select')].map((el) => ({
      tag: el.tagName, type: el.type ?? null, value: el.value?.slice(0, 20),
    })),
  ))
  assert.equal(
    await page.locator('.problem-config-fields input[type="number"]').first().inputValue(),
    '2',
  )
  // 聚焦空输入：热门字典（去掉已选）
  await tagInput.click()
  await page.waitForFunction(() =>
    [...document.querySelectorAll('.tag-menu li')].some((li) =>
      li.textContent.includes('贪心'),
    ),
  )
  assert.deepEqual(
    (await page.locator('.tag-menu li').allTextContents()).map((s) => s.trim()),
    ['贪心', 'math'],
  )
  // 已选标签不重复出现：输入 dp → 无建议也无“新建”
  await tagInput.fill('dp')
  await page.waitForFunction(() => document.querySelector('.tag-menu li')?.textContent.includes('No matching tags'))
  await tagInput.fill('')
  // 子串匹配：贪 → 贪心，点击选中
  await tagInput.fill('贪')
  await page.locator('.tag-menu li', { hasText: '贪心' }).click()
  await page.waitForFunction(() => document.querySelectorAll('.tag-chip').length === 3)
  // 无匹配：回车新建
  await tagInput.fill('新标签')
  await page.locator('.tag-menu li', { hasText: 'Create new tag' }).waitFor()
  assert(
    (await page.locator('.tag-menu li', { hasText: 'Create new tag' }).textContent()).includes('新标签'),
  )
  await page.keyboard.press('Enter')
  await page.waitForFunction(() => document.querySelectorAll('.tag-chip').length === 4)
  // 难度改为整数 3
  await page.locator('.problem-config-fields input[type="number"]').first().fill('3')

  // ── 保存：仅元数据变化 → 只调 meta 端点，不创建修订 ──
  const writesBefore = calls.filter((c) => c.method !== 'GET').length
  await page
    .locator('.page-heading button')
    .filter({ hasText: /Save & publish/ })
    .click()
  await page.waitForFunction(
    () => window.notices.value.length > 0,
    undefined,
    { polling: 250 },
  )
  const writes = calls.filter((c) => c.method !== 'GET')
  assert.equal(writes.length, writesBefore + 1)
  const meta = writes.at(-1)
  assert.equal(meta.path, '/problems/dp-1/meta')
  assert.deepEqual(meta.body, {
    tags: ['dp', '数据结构', '贪心', '新标签'],
    difficulty: 3,
    languages: [],
  })
  assert.equal(meta.headers.authorization, 'Bearer token')
  // captcha header 依赖前端站点密钥配置（.env 未配置时跳过，与后端 disabled 对应）
  const captchaHeader = meta.headers['x-recaptcha-token']
  if (captchaHeader !== undefined)
    assert.ok(captchaHeader.startsWith('problem_write-'))
  assert.ok(meta.headers['idempotency-key'])
  // Backspace 删除末尾 chip 后再次保存 → 全量替换语义
  await tagInput.click()
  await tagInput.fill('')
  await page.keyboard.press('Backspace')
  await page.waitForFunction(() => document.querySelectorAll('.tag-chip').length === 3)
  await page
    .locator('.page-heading button')
    .filter({ hasText: /Save & publish/ })
    .click()
  await page.waitForFunction(
    () =>
      document.querySelectorAll('.tag-chip').length === 3 &&
      !window.notices.value.some((n) =>
        n.message.includes('No changes detected'),
      ),
  )
  const meta2 = calls.filter((c) => c.path === '/problems/dp-1/meta').at(-1)
  assert.deepEqual(meta2.body.tags, ['dp', '数据结构', '贪心'])
  // 元数据未变时保存 → 提示无修改，不发请求
  const before3 = calls.filter((c) => c.method !== 'GET').length
  await page
    .locator('.page-heading button')
    .filter({ hasText: /Save & publish/ })
    .click()
  await page.waitForFunction(() =>
    window.notices.value.some((n) =>
      n.message.includes('No changes detected'),
    ),
  )
  assert.equal(calls.filter((c) => c.method !== 'GET').length, before3)

  await page.screenshot({ path: '.problem-meta-smoke.png', fullPage: true })
  assert.deepEqual(errors, [])
  console.log(
    'problem-meta acceptance passed: 7-column list (solve ✓/✗/blank, difficulty, submissions, <1%/round acceptance), tag-click filter, dictionary autocomplete + create-new + dedupe, meta-only PATCH with captcha/idempotency, full-replacement tags, no-op detection.',
  )
} finally {
  await browser.close()
  await rm('.problem-meta-smoke-entry.js', { force: true })
  if (!process.env.KEEP_SHOT)
    await rm('.problem-meta-smoke.png', { force: true })
}
