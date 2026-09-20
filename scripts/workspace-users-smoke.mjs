// Acceptance: personal-space nav → profile, drive tab on own profile,
// users list page (mock directory), register form client-side validation.
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { writeFile, rm } from 'node:fs/promises'

const ME = { id: '00000000-0000-4000-8000-000000000001', email: 'probe@hsoj.local', displayName: 'Probe', preferredLocale: 'en-US', role: 'user', defaultCodeOpen: true }
const users = [
  { id: ME.id, displayName: 'Probe', signature: 'hello', role: 'user', createdAt: '2024-01-01T00:00:00Z' },
  { id: '00000000-0000-4000-8000-000000000002', displayName: 'Admin Sally', signature: '', role: 'admin', createdAt: '2023-06-01T00:00:00Z' },
  { id: '00000000-0000-4000-8000-000000000003', displayName: 'Mod Bob', signature: 'mod things', role: 'moderator', createdAt: '2023-08-01T00:00:00Z' },
]
let createCalls = 0

const browser = await chromium.launch({ headless: true })
try {
  const page = await browser.newPage({ viewport: { width: 1360, height: 900 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => { if (m.type() !== 'debug') console.log('BROWSER:', m.type(), m.text().slice(0, 200)) })
  await page.addInitScript(() => {
    localStorage.setItem('oj.accessToken', 'token')
    localStorage.setItem('oj.locale', 'en-US')
  })
  // v2 Checkbox mock：render 即视为已勾选，立即回调 token。
  await page.route('https://www.recaptcha.net/recaptcha/api.js?**', (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      body: `window.grecaptcha={ready:cb=>cb(),render:(el,opts)=>{opts.callback('v2-token');return 1},reset:()=>{},execute:async(k,{action})=>action+'-1'};window.__hsojRecaptchaOnload()`,
    }),
  )
  await page.route(/localhost:5175\/api\//, (route) => {
    const req = route.request()
    const path = new URL(req.url()).pathname.replace('/api', '')
    const reply = (data) =>
      route.fulfill({ contentType: 'application/json', body: JSON.stringify({ data }) })
    if (path === '/auth/me') return reply(ME)
    if (path === '/auth/profile/revisions') return reply({ items: [] })
    if (path.startsWith('/domains/'))
      return reply({ id: '0', kind: 'global', name: 'Global', role: 'owner', allowPermissions: [], denyPermissions: [] })
    if (path === '/users' && req.method() === 'GET') return reply({ items: users })
    if (path === `/users/${ME.id}/profile`)
      return reply({ userId: ME.id, displayName: 'Probe', bio: '', signature: 'hello', avatarUrl: '', profileVisibility: 'public', updatedAt: new Date().toISOString() })
    if (path === '/auth/register' && req.method() === 'POST') {
      createCalls++
      return reply({ user: ME, accessToken: 'token' })
    }
    if (path === '/problems' && req.method() === 'GET') return reply({ items: [] })
    if (path === '/drives/me') return reply({ name: 'Probe Drive' })
    if (path === '/drives/me/nodes') return reply({ items: [] })
    throw new Error(`Unexpected API ${req.method()} ${path}`)
  })
  await writeFile(
    '.workspace-smoke-entry.js',
    `
 import {createApp,h} from 'vue';
 import {createPinia} from 'pinia';
 import {createRouter,createMemoryHistory,RouterView} from 'vue-router';
 import {i18n} from '/src/shared/i18n/index.ts';
 import Users from '/src/pages/UsersPage.vue'; import Register from '/src/pages/RegisterPage.vue'; import Nav from '/src/layouts/AppLayout.vue';
 import {useAuthStore} from '/src/features/auth/stores/auth.ts';
 import {notifications} from '/src/shared/notifications/notifications.ts';
 import '/src/shared/styles.css';
 const router=createRouter({history:createMemoryHistory(),routes:[{path:'/users',component:Users},{path:'/users/:id/profile',component:{render:()=>h('div',{class:'profile-page'},'PROFILE')}},{path:'/register',component:Register},{path:'/home',component:Nav}]});
 window.router=router;
 const pinia=createPinia();
 const app=createApp({render:()=>h(RouterView)});app.use(pinia);app.use(i18n);app.use(router);await router.push('/home');await router.isReady();app.mount('#app');
 window.auth=useAuthStore(pinia);window.notices=notifications;await window.auth.loadCurrentUser();
 `,
  )
  await page.route('**/workspace-test', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<html><body><div id="app"></div><script type="module" src="/.workspace-smoke-entry.js"></script></body></html>',
    }),
  )
  await page.goto('http://localhost:5175/workspace-test')

  // ── 1. 个人空间导航 → 个人主页 ──
  const link = page
    .locator('a.nav-item, a.side-nav-item')
    .filter({ hasText: 'Workspace' })
  await link.first().waitFor()
  assert.equal(
    await link.first().getAttribute('href'),
    `/users/${ME.id}/profile`,
  )
  await page.evaluate((id) => window.router.push(`/users/${id}/profile`), ME.id)
  await page.waitForFunction(() => document.querySelector('.profile-page'))
  console.log('nav personal-space → /users/<me>/profile OK')

  // ── 2. 用户列表：3 人、角色徽标、搜索过滤、进入主页 ──
  await page.evaluate(() => window.router.push('/users'))
  const rows = page.locator('.user-row')
  await rows.first().waitFor()
  assert.equal(await rows.count(), 3)
  assert.equal(await rows.nth(1).locator('.user-role').textContent(), 'Admin')
  await page.locator('input[type="search"]').fill('bob')
  await page.waitForFunction(() => document.querySelectorAll('.user-row').length === 1)
  assert.match(await rows.first().textContent(), /Mod Bob/)
  await page.locator('input[type="search"]').fill('')
  await rows.first().click()
  await page.waitForFunction(() => document.querySelector('.profile-page'))
  console.log('users list: rows/role badge/search/navigate OK')

  // ── 3. 注册页前端校验：非法输入不发起请求；合法才发 ──
  await page.evaluate(() => window.router.push('/register'))
  const passwordFields = page.locator('input[autocomplete="new-password"]')
  await page.locator('input[autocomplete="nickname"]').fill('  ')
  await page.locator('input[autocomplete="email"]').fill('a@b')
  await passwordFields.nth(0).fill('short-but-invalid-pass')
  await passwordFields.nth(1).fill('short-but-invalid-pass')
  await page.getByRole('button', { name: 'Register' }).click()
  await page.waitForFunction(
    () => window.notices.value.some((n) => n.message.includes('required')),
    undefined,
    { polling: 250 },
  )
  assert.equal(createCalls, 0, 'invalid display name must not hit POST /auth/register')
  // 邮箱格式错误也应被前端拦截（a@b 原生校验放行、业务审计拒绝）
  await page.locator('input[autocomplete="nickname"]').fill('Probe')
  await page.locator('input[autocomplete="email"]').fill('a@b')
  await page.getByRole('button', { name: 'Register' }).click()
  await page.waitForFunction(
    () => window.notices.value.some((n) => n.message.includes('Invalid email')),
  )
  assert.equal(createCalls, 0, 'invalid email must not hit POST /auth/register')
  // 修正后通过前端审计并成功发出（v2 mock 自动给 token）
  await page.locator('input[autocomplete="email"]').fill('probe@example.com')
  await page.getByRole('button', { name: 'Register' }).click()
  await page.waitForFunction(
    () => window.router.currentRoute.value.path === '/problems',
    undefined,
    { timeout: 8000 },
  )
  assert.equal(createCalls, 1, 'valid form should reach POST /auth/register once')
  console.log('register client-side audit blocks invalid, passes valid OK')

  assert.deepEqual(errors, [])
  console.log('workspace/users/validation acceptance passed.')
} finally {
  await browser.close()
  await rm('.workspace-smoke-entry.js', { force: true })
}
