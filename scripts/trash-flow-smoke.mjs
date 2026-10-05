// Trash-flow acceptance: delete confirm dialog → retract API → admin
// recycle bin tab lists deleted problems → restore calls restore API.
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { writeFile, rm } from 'node:fs/promises'

const ME = { id: '00000000-0000-4000-8000-000000000001', email: 'probe@hsoj.local', displayName: 'Probe', preferredLocale: 'en-US', role: 'admin', defaultCodeOpen: true }
const detail = () => ({
  id: 'p1', bankId: 'bank', slug: 'two-sum', ownerId: ME.id, currentRevisionId: 'r1',
  createdAt: '2024-01-01T00:00:00Z', updatedAt: '2024-05-01T00:00:00Z',
  bank: { displayName: 'Local' }, stats: undefined,
  currentRevision: {
    id: 'r1', revisionNo: 3, problemId: 'p1', visibility: 'public', typeCode: 'traditional',
    typeConfig: {}, timeLimitMs: 1000, memoryLimitKb: 262144,
    branches: [{ branch: 'en-US', language: 'en-US', title: 'Two Sum' }],
    createdBy: 'u', createdAt: '2024-01-01T00:00:00Z', publishedAt: '2024-01-01T00:00:00Z', state: 'active',
  },
  revisions: [], grants: [],
})
const trashItems = [
  { slug: 'two-sum', title: 'Two Sum', deletedAt: '2024-06-01T00:00:00Z', reason: 'Delete the problem and retain complete history (recycle bin)' },
  { slug: 'old-one', title: 'Old One', deletedAt: '2024-05-01T00:00:00Z', reason: '' },
]
let retracted = false
let restoredCalls = []

const browser = await chromium.launch({ headless: true })
try {
  const page = await browser.newPage({ viewport: { width: 1360, height: 900 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.addInitScript(() => {
    localStorage.setItem('oj.accessToken', 'token')
    localStorage.setItem('oj.locale', 'en-US')
  })
  // grecaptcha mock（v3 execute + v2 render）；无 render 方法会被加载器校验拒绝
  await page.route('https://www.recaptcha.net/recaptcha/api.js?**', (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      body: "window.n=0;window.grecaptcha={ready:cb=>cb(),render:()=>0,reset:()=>{},execute:async(k,{action})=>action+'-'+(++window.n)};window.__hsojRecaptchaOnload()",
    }),
  )
  await page.route(/localhost:5175\/api\//, (route) => {
    const req = route.request()
    const path = new URL(req.url()).pathname.replace('/api', '')
    const body = (() => { try { return req.postDataJSON() } catch { return {} } })()
    const reply = (data) =>
      route.fulfill({ contentType: 'application/json', body: JSON.stringify({ data }) })
    if (path === '/auth/me') return reply(ME)
    if (path.startsWith('/domains/'))
      return reply({ id: '0', kind: 'global', name: 'Global', role: 'owner', allowPermissions: [], denyPermissions: [] })
    if (path === '/problem-banks')
      return reply({ items: [{ id: 'b1', displayName: 'Local', isEnabled: true, isPrimary: true }] })
    if (path === '/problem-types')
      return reply({ items: [{ code: 'traditional', displayName: 'Traditional', isEnabled: true }] })
    if (path === '/languages') return reply({ items: [] })
    if (path === '/problems/two-sum' && req.method() === 'GET') return reply({ ...detail(), currentRevision: { ...detail().currentRevision, state: retracted ? 'retracted' : 'active' }, deletedAt: retracted ? '2024-06-01T00:00:00Z' : null })
    if (path === '/problems/two-sum/restore' && req.method() === 'POST') {
      restoredCalls.push(body)
      retracted = false
      return reply(detail())
    }
    if (path === '/problems/two-sum' && req.method() === 'DELETE') {
      assert.ok(body.reason && body.reason.length > 0, 'retract requires a reason')
      retracted = true
      return reply({})
    }
    if (path === '/contests') return reply({ items: [] })
    if (path === '/submissions') return reply({ items: [], nextCursor: null })
    if (path === '/admin/problems/trash')
      return reply({ items: retracted ? trashItems : trashItems.slice(1) })
    throw new Error(`Unexpected API ${req.method()} ${path}`)
  })
  await writeFile(
    '.trash-smoke-entry.js',
    `
 import {createApp,h} from 'vue';
 import {createPinia} from 'pinia';
 import {createRouter,createMemoryHistory,RouterView} from 'vue-router';
 import {i18n} from '/src/shared/i18n/index.ts';
 import Detail from '/src/pages/ProblemDetailPage.vue'; import Trash from '/src/pages/AdminTrashPage.vue'; import Edit from '/src/pages/ProblemEditPage.vue';
 import {useAuthStore} from '/src/features/auth/stores/auth.ts';
 import {notifications} from '/src/shared/notifications/notifications.ts';
 import '/src/shared/styles.css';
 const router=createRouter({history:createMemoryHistory(),routes:[{path:'/problems/:slug',component:Detail},{path:'/problems/:slug/edit',component:Edit},{path:'/admin/problems/trash',component:Trash}]});
 window.router=router;
 const pinia=createPinia();window.auth=useAuthStore(pinia);window.notices=notifications;await window.auth.loadCurrentUser();
 const app=createApp({render:()=>h(RouterView)});app.use(pinia);app.use(i18n);app.use(router);await router.push('/problems/two-sum');await router.isReady();app.mount('#app');
 `,
  )
  await page.route('**/trash-test', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<html><body><div id="app"></div><script type="module" src="/.trash-smoke-entry.js"></script></body></html>',
    }),
  )
  await page.goto('http://localhost:5175/trash-test')

  // ── 1. 编辑页（题目配置 → 题目管理）：删除按钮 → 确认窗 → 确认后调 DELETE ──
  await page.waitForFunction(() => window.router, undefined, { polling: 250 })
  await page.evaluate(() => window.router.push('/problems/two-sum/edit'))
  await page.getByRole('tab', { name: 'Problem configuration', exact: true }).click()
  const deleteBtn = page.locator('.problem-management .danger')
  await deleteBtn.waitFor()
  await deleteBtn.click()
  const dialog = page.locator('dialog[open]')
  await dialog.waitFor()
  assert.match(await dialog.locator('h2').textContent(), /Delete this problem\?/)
  assert.match(await dialog.locator('.confirm-message').textContent(), /Two Sum/)
  assert.match(await dialog.locator('.confirm-message').textContent(), /recycle bin/)
  // 先取消：不发生任何请求
  await dialog.locator('button', { hasText: 'Cancel' }).click()
  await page.waitForTimeout(300)
  assert.equal(retracted, false)
  // 再删：确认
  await deleteBtn.click()
  await dialog.waitFor()
  await dialog.locator('button.danger').click()
  // 删除态：管理区切换为「恢复题目」（等 retract 往返 + 详情刷新）。
  await page
    .locator('.problem-management button', { hasText: 'Restore problem' })
    .waitFor()
  assert.equal(retracted, true)

  // ── 2. 回收站：选项卡页列出已删除题目 + 搜索 + 恢复 ──
  await page.evaluate(() => window.router.push('/admin/problems/trash'))
  await page.waitForTimeout(1200)
  const rows = page.locator('.trash-grid:not(.data-head)')
  await rows.first().waitFor()
  assert.equal(await rows.count(), 2)
  await page.locator('input[type="search"]').fill('old')
  await page.waitForFunction(() => document.querySelectorAll('.trash-grid:not(.data-head)').length === 1)
  assert.match(await rows.first().textContent(), /old-one/)
  await page.locator('input[type="search"]').fill('')
  await page.waitForFunction(() => document.querySelectorAll('.trash-grid:not(.data-head)').length === 2)
  // 恢复 two-sum → 调 restore API 且从列表消失
  await rows.nth(0).locator('button', { hasText: 'Restore' }).click()
  await page.waitForFunction(() => document.querySelectorAll('.trash-grid:not(.data-head)').length === 1)
  assert.equal(restoredCalls.length, 1)
  assert.ok(restoredCalls[0].reason.includes('recycle bin'))

  assert.deepEqual(errors, [])
  console.log('trash-flow acceptance passed: confirm dialog cancels/confirms retract with reason, deleted view shows restore, recycle bin lists/filters/restores.')
} finally {
  await browser.close()
  await rm('.trash-smoke-entry.js', { force: true })
}
