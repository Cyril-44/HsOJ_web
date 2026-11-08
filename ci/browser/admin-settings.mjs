// Fixture-only settings, including an emulated Google API. No external writes.
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
const base = process.env.SMOKE_URL
assert(base)
const user = { id: '00000000-0000-4000-8000-000000000001', email: 'admin@example.com', displayName: 'Admin', role: 'admin', isActive: true, preferredLocale: 'zh-CN' }
const token = `header.${Buffer.from(JSON.stringify({ sub: user.id, exp: 1999999999 })).toString('base64url')}.signature`
const make = (id, group, action, methods, pattern, version = 3) => ({ id, group, action, methods: methods.split(','), pattern: `^${pattern}$`, version, defaultEnabled: true })
const catalog = [
  make('login', 'account', 'auth', 'POST', '/auth/login', 2), make('register', 'account', 'auth', 'POST', '/auth/register', 2),
  make('problem_list', 'search', 'search', 'GET', '/problems'), make('problem_read', 'read', 'read', 'GET', '/problems/[^/]+'),
  make('problem_edit', 'problems', 'problem_write', 'PATCH', '/problems/[^/]+/editor'), make('submission_create', 'judge', 'submission', 'POST', '/submissions'),
  make('drive_write', 'files', 'file_write', 'POST,PATCH,PUT,DELETE', '/drives/.*'),
  make('file_share_download', 'files', 'file_download', 'POST', '/file-shares/[^/]+/download'), make('post_write', 'content', 'content_publish', 'POST', '/posts'),
  make('team_manage', 'teams', 'team_write', 'POST', '/teams'), make('recaptcha_settings', 'admin', 'admin', 'PUT,POST', '/admin/recaptcha(/.*)?'),
]
const groups = ['account', 'search', 'read', 'problems', 'judge', 'files', 'content', 'teams', 'admin']
const initial = { id: 'initial', revisionNo: 1, enabled: Object.fromEntries(catalog.map(o => [o.id, true])), changedBy: user.id, reason: 'Initial policy', createdAt: new Date().toISOString() }
const revisions = [initial], requests = [], errors = []
let llm = { provider: 'codex', baseUrl: '', model: '', apiKey: '' }
let conflict = false
const browser = await chromium.launch({ headless: true })
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
  await context.addInitScript(({ token }) => {
    localStorage.setItem('oj.accessToken', token)
    localStorage.setItem('oj.locale', 'zh-CN')
    window.__captchaCalls = []
    window.grecaptcha = {
      ready: callback => callback(),
      execute: async (_key, { action }) => { window.__captchaCalls.push(action); return `v3-${action}` },
      render: (node, options) => { const button = document.createElement('button'); button.type = 'button'; button.textContent = 'Fixture checkbox'; button.onclick = () => options.callback('v2-fixture'); node.appendChild(button); return 1 },
      reset: () => {},
    }
  }, { token })
  await context.route('https://www.recaptcha.net/recaptcha/api.js*', route => route.fulfill({ contentType: 'application/javascript', body: 'window.__hsojRecaptchaOnload()' }))
  await context.route(/\/api\//, async route => {
    const request = route.request(), url = new URL(request.url()), path = url.pathname.slice(4), method = request.method()
    if (!url.pathname.startsWith('/api/')) return route.continue()
    requests.push({ path, method, headers: request.headers(), body: request.postData() ? request.postDataJSON() : undefined })
    const current = revisions.at(-1)
    let data = { items: [] }
    if (path === '/auth/me') data = user
    else if (path === '/auth/capabilities') data = { registrationEnabled: true }
    else if (path === '/domains/0') data = { id: '0', name: 'HsOJ', kind: 'root' }
    else if (path === '/domains/0/me') data = { domainId: '0', userId: user.id, role: 'owner', allowPermissions: [], denyPermissions: [] }
    else if (path.startsWith('/security/recaptcha/')) data = { proof: `proof-${path.split('/').at(-1)}`, expiresIn: 60 }
    else if (path === '/security/recaptcha-policy' || path === '/admin/recaptcha' && method === 'GET') data = { revision: current, catalog, groups, deploymentEnabled: true }
    else if (path === '/admin/recaptcha/revisions') data = { items: [...revisions].reverse() }
    else if (path === '/admin/recaptcha' && method === 'PUT' || path.endsWith('/restore') && path.startsWith('/admin/recaptcha/')) {
      const payload = request.postDataJSON()
      assert(payload.reason.trim())
      if (current.enabled.recaptcha_settings) assert.equal(request.headers()['x-recaptcha-token'], 'v3-admin', 'settings changes must use the old policy')
      else assert.equal(request.headers()['x-recaptcha-token'], undefined)
      if (conflict || payload.baseRevisionNo !== current.revisionNo) return route.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ error: { code: 'history_conflict' } }) })
      const enabled = path.endsWith('/restore') ? revisions.find(r => r.id === path.split('/').at(-2)).enabled : payload.enabled
      data = { ...current, id: `revision-${revisions.length + 1}`, revisionNo: revisions.length + 1, enabled: { ...enabled }, reason: payload.reason }
      revisions.push(data)
    } else if (path === '/admin/llm') {
      if (method === 'PUT') llm = request.postDataJSON()
      data = llm
    } else if (path === '/admin/auth/settings') data = { revisionNo: 1, persistenceDays: 30, registrationEnabled: true }
    else if (path === '/problems') data = { items: [], total: 0 }
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ data }) })
  })
  const page = await context.newPage()
  page.setDefaultTimeout(12000)
  page.on('pageerror', error => errors.push(error.message))
  await page.goto(`${base}/admin`)
  const form = page.locator('form.admin-llm')
  await form.getByLabel('模型', { exact: true }).waitFor()
  assert.equal(await form.getByLabel('模型', { exact: true }).inputValue(), 'gpt-6-luna')
  assert.equal(await page.getByRole('heading', { name: '题库', exact: true }).count(), 0)
  assert.equal(await page.getByRole('heading', { name: '题型注册表', exact: true }).count(), 0)
  assert(!requests.some(r => r.path === '/problem-banks' || r.path === '/problem-types'))
  await form.getByRole('button', { name: '保存', exact: true }).click()
  await page.waitForFunction(() => document.querySelector('.notification-success'))
  assert.equal(llm.model, 'gpt-6-luna')
  await form.getByLabel('模型', { exact: true }).fill('')
  const writesBefore = requests.filter(r => r.path === '/admin/llm' && r.method === 'PUT').length
  await form.getByRole('button', { name: '保存', exact: true }).click()
  assert.equal(await form.getByLabel('模型', { exact: true }).evaluate(input => input.validity.valueMissing), true)
  assert.equal(requests.filter(r => r.path === '/admin/llm' && r.method === 'PUT').length, writesBefore)

  await page.getByRole('link', { name: 'reCAPTCHA 验证', exact: true }).click()
  await page.locator('.captcha-group').last().waitFor()
  assert.equal(await page.locator('.captcha-group').count(), 9)
  const operation = id => page.locator('.captcha-operation').filter({ has: page.locator('small', { hasText: new RegExp(`^${id} ·`) }) }).getByRole('checkbox')
  await operation('login').uncheck()
  await operation('problem_list').uncheck()
  await operation('recaptcha_settings').uncheck()
  const saveResponse = page.waitForRequest(request => new URL(request.url()).pathname.endsWith('/admin/recaptcha') && request.method() === 'PUT')
  await page.getByRole('button', { name: '保存', exact: true }).click()
  const reasonPanel = page.getByRole('dialog', { name: '操作原因' })
  await reasonPanel.getByRole('button', { name: '确认操作', exact: true }).click()
  await reasonPanel.waitFor({ state: 'detached' })
  await saveResponse
  await page.waitForFunction(() => document.querySelector('.captcha-revision')?.textContent.includes('#2'))
  assert.equal(revisions.length, 2)
  assert.equal(revisions[0].enabled.login, true, 'save must preserve initial selections')
  assert.equal(revisions[1].enabled.login, false)
  await Promise.all([page.waitForResponse(response => new URL(response.url()).pathname === '/api/problems'), page.goto(`${base}/problems`)])
  await page.getByText('暂无题目', { exact: true }).first().waitFor()
  const listRequest = requests.filter(r => r.path === '/problems').at(-1)
  assert.equal(listRequest.headers['x-recaptcha-token'], undefined)
  assert.equal(listRequest.headers['x-recaptcha-proof'], undefined, 'disabled list must not reuse a cached proof')
  await page.goto(`${base}/login`)
  await page.getByRole('button', { name: '登录', exact: true }).waitFor()
  assert.equal(await page.getByRole('button', { name: 'Fixture checkbox' }).count(), 0)
  assert.equal(await page.getByRole('button', { name: '登录', exact: true }).isEnabled(), true)
  await page.goto(`${base}/register`)
  await page.getByRole('button', { name: 'Fixture checkbox' }).click()
  assert.equal(await page.getByRole('button', { name: '注册', exact: true }).isEnabled(), true)

  await page.goto(`${base}/admin/recaptcha`)
  await page.getByText('策略修订历史', { exact: true }).click()
  const restoreRequest = page.waitForRequest(request => new URL(request.url()).pathname.endsWith('/restore') && request.method() === 'POST')
  await page.locator('.captcha-revision').filter({ hasText: 'Initial policy' }).getByRole('button', { name: '恢复此版本', exact: true }).click()
  const restoreReason = page.getByRole('dialog', { name: '操作原因' }).last()
  await restoreReason.getByRole('button', { name: '确认操作', exact: true }).click()
  await restoreReason.waitFor({ state: 'detached' })
  await restoreRequest
  await page.waitForFunction(() => document.querySelector('.captcha-revision')?.textContent.includes('#3'))
  assert.equal(revisions.length, 3)
  assert.equal(revisions[2].enabled.login, true)
  assert.equal(revisions[1].enabled.login, false)
  conflict = true
  const writesBeforeConflict = requests.filter(r => r.path === '/admin/recaptcha' && r.method === 'PUT').length
  await operation('login').uncheck()
  await page.getByRole('button', { name: '保存', exact: true }).click()
  const conflictReason = page.getByRole('dialog', { name: '操作原因' }).last()
  await conflictReason.getByRole('button', { name: '确认操作', exact: true }).click()
  await conflictReason.waitFor({ state: 'detached' })
  await page.locator('.notification-error').waitFor()
  assert.equal(requests.filter(r => r.path === '/admin/recaptcha' && r.method === 'PUT').length, writesBeforeConflict + 1, 'conflict save reaches the API')
  assert.equal(revisions.length, 3)
  assert.equal(await operation('login').isChecked(), false, 'a conflict keeps the editable selection')
  await page.setViewportSize({ width: 390, height: 844 })
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'policy settings overflow mobile viewport')
  await page.screenshot({ path: '/tmp/hsoj-recaptcha-settings-mobile.png', fullPage: true })
  assert.deepEqual(errors, [])
  console.log('Admin settings: nine categories; child selection; old-policy verification; immutable restore/conflict; V2 login/register toggle; disabled V3 list; model defaults/non-empty; removed registry tables; mobile')
} finally { await browser.close() }
