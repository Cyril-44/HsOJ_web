// ProblemDetailPage sidebar acceptance: LOJ-style stacked actions on the
// right, info card below (status/difficulty/acceptance/my scores), related
// contests, and single-column stacking on narrow viewports.
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { writeFile, rm } from 'node:fs/promises'

const ME = { id: '00000000-0000-4000-8000-000000000001', email: 'probe@hsoj.local', displayName: 'Probe', preferredLocale: 'en-US', role: 'admin', defaultCodeOpen: true }
const detail = {
  id: 'p1', bankId: 'bank', slug: 'two-sum', ownerId: 'u', currentRevisionId: 'r1',
  createdAt: '2024-01-01T00:00:00Z', updatedAt: '2024-05-01T00:00:00Z',
  bank: { displayName: 'Local' },
  tags: ['dp'], difficulty: 3,
  stats: { submissionCount: 200, acceptedCount: 50 },
  myStatus: 'attempted',
  currentRevision: {
    id: 'r1', revisionNo: 3, problemId: 'p1', visibility: 'public', typeCode: 'traditional',
    typeConfig: {}, timeLimitMs: 1000, memoryLimitKb: 262144,
    branches: [{ branch: 'en-US', language: 'en-US', title: 'Two Sum' }],
    createdBy: 'u', createdAt: '2024-01-01T00:00:00Z', publishedAt: '2024-01-01T00:00:00Z', state: 'active',
  },
  revisions: [], grants: [],
}
const mySubs = [
  { id: 's2', userId: ME.id, problemSlug: 'two-sum', currentRevision: { score: 40, maxScore: 100, verdictCode: 'wrong_answer', verdict: 'Wrong Answer' } },
  { id: 's1', userId: ME.id, problemSlug: 'two-sum', currentRevision: { score: 70, maxScore: 100, verdictCode: 'time_limit_exceeded', verdict: 'TLE' } },
]
const contests = [
  { id: 'c1', name: 'Weekly 1', startsAt: '2024-03-01T00:00:00Z', problems: [{ label: 'A', problemSlug: 'two-sum' }] },
  { id: 'c2', name: 'Weekly 2', startsAt: '2024-04-01T00:00:00Z', problems: [{ label: 'B', problemSlug: 'other' }] },
]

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
    const req = route.request()
    const path = new URL(req.url()).pathname.replace('/api', '')
    const reply = (data) =>
      route.fulfill({ contentType: 'application/json', body: JSON.stringify({ data }) })
    if (path === '/auth/me') return reply(ME)
    if (path.startsWith('/domains/'))
      return reply({ id: '0', kind: 'global', name: 'Global', role: 'owner', allowPermissions: [], denyPermissions: [] })
    if (path === '/problems/two-sum') return reply(detail)
    if (path === '/submissions') {
      assert.equal(new URL(req.url()).searchParams.get('problemSlug'), 'two-sum')
      return reply({ items: mySubs, nextCursor: null })
    }
    if (path === '/contests') return reply({ items: contests })
    throw new Error(`Unexpected API ${req.method()} ${path}`)
  })
  await writeFile(
    '.detail-smoke-entry.js',
    `
 import {createApp,h} from 'vue';
 import {createPinia} from 'pinia';
 import {createRouter,createMemoryHistory,RouterView} from 'vue-router';
 import {i18n} from '/src/shared/i18n/index.ts';
 import Detail from '/src/pages/ProblemDetailPage.vue';
 import {useAuthStore} from '/src/features/auth/stores/auth.ts';
 import '/src/shared/styles.css';
 const router=createRouter({history:createMemoryHistory(),routes:[{path:'/problems/:slug',component:Detail}]});
 window.router=router;
 const pinia=createPinia();window.auth=useAuthStore(pinia);await window.auth.loadCurrentUser();
 const app=createApp({render:()=>h(RouterView)});app.use(pinia);app.use(i18n);app.use(router);await router.push('/problems/two-sum');await router.isReady();app.mount('#app');
 `,
  )
  await page.route('**/detail-test', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<html><body><div id="app"></div><script type="module" src="/.detail-smoke-entry.js"></script></body></html>',
    }),
  )
  await page.goto('http://localhost:5175/detail-test')
  const sidebar = page.locator('.problem-sidebar')
  await sidebar.locator('.side-action--primary').waitFor()

  // ── 布局：侧栏在主列右侧，按钮竖排对齐（x 坐标一致、y 递增） ──
  const boxes = await page.evaluate(() => {
    const s = document.querySelector('.problem-sidebar').getBoundingClientRect()
    const main = document.querySelector('.problem-detail-main').getBoundingClientRect()
    const btns = [...document.querySelectorAll('.side-actions > a, .side-actions > div, .side-actions > button')]
      .map((b) => { const r = b.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width) } })
    return { sidebarX: Math.round(s.x), mainRight: Math.round(main.x + main.width), btns }
  })
  assert.ok(boxes.sidebarX >= boxes.mainRight, 'sidebar must sit right of main column')
  // 扁平化：首行无边框；caret 无白色分隔线；行图标存在；相邻行零间距（连续整块）
  const flat = await page.evaluate(() => {
    const rows = [...document.querySelectorAll('.side-actions > a')]
    const first = getComputedStyle(rows[0])
    const primary = getComputedStyle(rows[0]).backgroundColor
    const icon = getComputedStyle(rows[0], '::before').maskImage
    const prevY = rows[1].getBoundingClientRect().y - rows[0].getBoundingClientRect().bottom
    const caret = document.querySelector('.split-button-group > .reason-caret')
    const caretStyle = caret ? getComputedStyle(caret) : null
    return {
      firstBorder: first.borderTopWidth,
      primaryBg: primary,
      icon,
      gap: Math.round(prevY),
      caretBorderLeft: caretStyle?.borderLeftColor,
      rowWidths: rows.map((r) => Math.round(r.getBoundingClientRect().width)),
    }
  })
  assert.equal(flat.firstBorder, '0px', 'rows must be borderless (flat, not Win98)')
  assert.ok(flat.icon.includes('svg'), 'row icon mask must be applied')
  assert.equal(flat.gap, 0, 'rows must be contiguous (no gaps)')
  assert.ok(
    !flat.caretBorderLeft || flat.caretBorderLeft.includes('rgb(') === true,
    'caret border uses theme color',
  )
  assert.ok(new Set(flat.rowWidths).size === 1, 'all link rows share equal width')
  assert.ok(boxes.btns.length >= 5, 'action buttons present')  // 3 links + edit + translate
  for (const b of boxes.btns) assert.equal(b.x, boxes.btns[0].x, 'buttons left-aligned vertically')
  for (let i = 1; i < boxes.btns.length; i++)
    assert.ok(boxes.btns[i].y > boxes.btns[i - 1].y, 'buttons stacked downward')

  // ── 按钮文案与指向 ──
  assert.equal((await sidebar.locator('.side-action--primary').textContent()).trim(), 'Submit solution')
  const hrefs = await sidebar
    .locator('a.side-action:not(.side-action--primary)')
    .evaluateAll((els) => els.map((a) => a.getAttribute('href')))
  assert.deepEqual(hrefs, ['/problems/two-sum/submissions', '/problems/two-sum/ide', '/problems/two-sum/edit'])

  // ── 信息卡：状态徽标/难度/通过率/提交数/我的分数 ──
  const info = await sidebar.locator('.side-info').first().textContent()
  assert.match(info, /Attempted \(not solved\)/)
  assert.match(info, /Difficulty3/)
  assert.match(info, /25%/)
  assert.match(info, /50\/200/)
  assert.match(info, /My best score/)
  assert.match(info, /70\s*\/\s*100/) // 最高 70（非最新的 40）
  const latest = await sidebar.locator('.side-info-list > div').nth(7).textContent()
  assert.match(latest, /40/) // 最近一次 = 最新提交 40

  // ── 相关比赛：只列包含该题的（Weekly 1，不出现 Weekly 2） ──
  const contestCard = sidebar.locator('.side-info').nth(1)
  await contestCard.locator('a', { hasText: 'Weekly 1' }).waitFor()
  assert.equal(await contestCard.locator('a', { hasText: 'Weekly 2' }).count(), 0)

  // ── 窄屏：单列堆叠，侧栏移到上方 ──
  await page.setViewportSize({ width: 700, height: 900 })
  await page.waitForTimeout(200)
  const stacked = await page.evaluate(() => {
    const s = document.querySelector('.problem-sidebar').getBoundingClientRect()
    const m = document.querySelector('.problem-detail-main').getBoundingClientRect()
    return { sidebarTop: s.top, mainTop: m.top }
  })
  assert.ok(stacked.sidebarTop < stacked.mainTop, 'sidebar stacks above main on narrow screens')

  await page.setViewportSize({ width: 1360, height: 900 })
  await page.waitForTimeout(300)
  await page.screenshot({ path: '/tmp/detail-wide.png', fullPage: true })
  assert.deepEqual(errors, [])
  console.log(
    'problem-detail sidebar acceptance passed: right sidebar with stacked LOJ buttons, info card (status/difficulty/25% acceptance/50-of-200/best 70/latest 40), related-contest filtering, narrow-screen stacking.',
  )
} finally {
  await browser.close()
  await rm('.detail-smoke-entry.js', { force: true })
}
