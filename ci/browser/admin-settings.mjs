// Fixture-only settings, including an emulated Google API. No external writes.
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
const base = process.env.SMOKE_URL
assert(base)
const user = { id: '00000000-0000-4000-8000-000000000001', email: 'admin@example.com', displayName: 'Admin', role: 'admin', isActive: true, preferredLocale: 'zh-CN' }
const token = `header.${Buffer.from(JSON.stringify({ sub: user.id, exp: 1999999999 })).toString('base64url')}.signature`
const make = (operationId, family, method, path, action = 'read', version = 3) => ({ operationId, family, method, path, captcha: { action, version, defaultEnabled: true, availability: 'enabled' } })
const catalog = [
  make('login', 'account', 'POST', '/auth/login', 'auth', 2), make('register', 'account', 'POST', '/auth/register', 'auth', 2),
  make('problem_list', 'search', 'GET', '/problems', 'search'), make('problem_read', 'read', 'GET', '/problems/{slug}'),
  make('problem_edit', 'problems', 'PATCH', '/problems/{slug}/editor', 'problem_write'), make('submission_create', 'judge', 'POST', '/submissions', 'submission'),
  make('drive_write', 'files', 'POST', '/personal/drive/entries', 'file_write'),
  make('file_share_download', 'files', 'POST', '/personal/shares/{token}/download', 'file_download'), make('post_write', 'content', 'POST', '/blogs', 'content_publish'),
  make('team_manage', 'teams', 'POST', '/teams', 'team_write'), make('recaptcha_settings', 'admin', 'PUT', '/admin/recaptcha', 'admin'),
]
const serverCatalog = [
  ...catalog,
  { operationId: 'get_healthz', family: 'healthz', method: 'GET', path: '/healthz', captcha: null },
  { operationId: 'get_auth_recaptcha_policy', family: 'auth', method: 'GET', path: '/auth/recaptcha-policy', captcha: null },
]
const initial = { revisionNo: 1, enabled: Object.fromEntries(catalog.map(o => [o.operationId, true])) }
const requests = [], errors = []
let llm = { provider: 'codex', baseUrl: '', model: '', apiKey: '' }
let current = initial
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
    let data = { items: [] }
    if (path === '/auth/me') data = user
    else if (path === '/auth/capabilities') data = { registrationEnabled: true }
    else if (path === '/domains/0') data = { id: '0', name: 'HsOJ', kind: 'root' }
    else if (path === '/domains/0/me') data = { domainId: '0', userId: user.id, role: 'owner', allowPermissions: [], denyPermissions: [] }
    else if (path.startsWith('/auth/recaptcha/')) {
      assert.equal(method, 'POST', 'proof transport is an explicit operation POST')
      assert.match(path, /^\/auth\/recaptcha\/[a-z0-9_-]+$/)
      data = { proof: `proof-${path.split('/').at(-1)}`, expiresIn: 60 }
    }
    else if (path === '/auth/recaptcha-policy' || path === '/admin/recaptcha' && method === 'GET') data = { revision: current, catalog: serverCatalog, deploymentEnabled: true }
    else if (path === '/admin/recaptcha' && method === 'PUT') {
      const payload = request.postDataJSON()
      assert(payload.reason.trim())
      if (current.enabled.recaptcha_settings)
        assert.equal(request.headers()['x-recaptcha-token'], 'v3-admin', 'settings changes use the policy before changing it')
      else
        assert.equal(request.headers()['x-recaptcha-token'], undefined, 'a disabled operation does not verify itself')
      if (conflict || payload.baseRevisionNo !== current.revisionNo) return route.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ error: { code: 'history_conflict' } }) })
      current = { revisionNo: current.revisionNo + 1, enabled: { ...payload.enabled } }
      data = current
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
  assert(!requests.some(r => r.path === '/problems/catalog/banks' || r.path === '/problems/catalog/types'))
  await form.getByRole('button', { name: '保存', exact: true }).click()
  await page.waitForFunction(() => document.querySelector('.notification-success'))
  assert.equal(llm.model, 'gpt-6-luna')
  await form.getByLabel('模型', { exact: true }).fill('')
  const writesBefore = requests.filter(r => r.path === '/admin/llm' && r.method === 'PUT').length
  await form.getByRole('button', { name: '保存', exact: true }).click()
  assert.equal(await form.getByLabel('模型', { exact: true }).evaluate(input => input.validity.valueMissing), true)
  assert.equal(requests.filter(r => r.path === '/admin/llm' && r.method === 'PUT').length, writesBefore)

  await page.getByRole('link', { name: 'reCAPTCHA 验证', exact: true }).click()
  const chips = page.locator('.op-tree [data-operation-id]')
  await chips.last().waitFor()
  assert.equal(await chips.count(), catalog.length)
  assert.equal(await page.locator('.op-tree [aria-disabled="true"]').count(), 0, 'system-reserved operations are hidden rather than greyed out')
  assert.equal(await page.getByRole('button', { name: '重试', exact: true }).count(), 0, 'recaptcha page has no top retry button')
  const operation = id => page.locator(`.op-tree [data-operation-id="${id}"]`)
  const pressed = async id => (await operation(id).getAttribute('aria-pressed')) === 'true'
  const setOperation = async (id, on) => {
    if (await pressed(id) !== on) await operation(id).click()
    assert.equal(await pressed(id), on, `${id} selection`)
  }
  const states = async ids => Promise.all(ids.map(pressed))
  assert.equal(await operation('login').locator('sup').textContent(), 'V2', 'V2 operations are marked on their method button')
  assert.equal(await operation('problem_edit').getAttribute('aria-label'), 'PATCH /problems/{slug}/editor · problem_edit')
  // Shift-click selects a continuous range in tree order.
  await operation('post_write').click()
  await operation('problem_read').click({ modifiers: ['Shift'] })
  assert.deepEqual(await states(['post_write', 'drive_write', 'file_share_download', 'problem_list', 'problem_read', 'problem_edit']), [false, false, false, false, false, true])
  // Dragging across method buttons applies the first button's new state.
  await operation('post_write').hover()
  await page.mouse.down()
  await operation('drive_write').hover()
  await operation('file_share_download').hover()
  await page.mouse.up()
  assert.deepEqual(await states(['post_write', 'drive_write', 'file_share_download', 'problem_list']), [true, true, true, false])
  // A folder checkbox selects its whole branch; search filters by method.
  await page.getByRole('checkbox', { name: '选择 /problems 下的全部 API', exact: true }).check()
  assert.deepEqual(await states(['problem_list', 'problem_read', 'problem_edit']), [true, true, true])
  await page.getByPlaceholder('搜索路径、方法或操作 ID').fill('patch')
  assert.equal(await chips.count(), 1)
  await page.getByPlaceholder('搜索路径、方法或操作 ID').fill('')
  assert.equal(await chips.count(), catalog.length)
  assert.equal(await page.getByRole('button', { name: '保存', exact: true }).isDisabled(), true, 'restored selection is not dirty')
  await setOperation('login', false)
  await setOperation('problem_list', false)
  await setOperation('recaptcha_settings', false)
  const saveResponse = page.waitForRequest(request => new URL(request.url()).pathname.endsWith('/admin/recaptcha') && request.method() === 'PUT')
  await page.getByRole('button', { name: '保存', exact: true }).click()
  const reasonPanel = page.getByRole('dialog', { name: '操作原因' })
  await reasonPanel.getByRole('button', { name: '确认操作', exact: true }).click()
  await reasonPanel.waitFor({ state: 'detached' })
  await saveResponse
  await page.getByText('版本 #2', { exact: true }).waitFor()
  await page.locator('.notification-success').filter({ hasText: '验证策略已保存' }).waitFor()
  assert.equal(await page.locator('.stack-form .status-card.success').count(), 0, 'save confirmation uses NotificationCenter instead of inline card')
  assert.equal(current.revisionNo, 2)
  assert.equal(initial.enabled.login, true, 'save must preserve initial selections')
  assert.equal(current.enabled.login, false)
  const adminWrite = requests.find((request) => request.path === '/admin/recaptcha' && request.method === 'PUT')
  assert(adminWrite, 'settings update reaches its exact route')
  assert.equal(adminWrite.headers['x-recaptcha-token'], 'v3-admin', 'admin write obtains a Google token using the operation action')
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

  await page.goto(`${base}/admin`)
  await page.getByRole('link', { name: 'reCAPTCHA 验证', exact: true }).click()
  await chips.last().waitFor()
  assert.equal(await page.locator('.captcha-revision, [aria-label="策略修订历史"]').count(), 0, 'removed policy history/restore UI is absent')
  assert(!requests.some(r => /\/admin\/recaptcha\/.*(?:history|restore|revisions)/.test(r.path)), 'removed settings restores are not requested')
  conflict = true
  const writesBeforeConflict = requests.filter(r => r.path === '/admin/recaptcha' && r.method === 'PUT').length
  await setOperation('login', true)
  await page.getByRole('button', { name: '保存', exact: true }).click()
  const conflictReason = page.getByRole('dialog', { name: '操作原因' }).last()
  await conflictReason.getByRole('button', { name: '确认操作', exact: true }).click()
  await conflictReason.waitFor({ state: 'detached' })
  await page.locator('.notification-error[role="alert"]').last().waitFor()
  assert.equal(requests.filter(r => r.path === '/admin/recaptcha' && r.method === 'PUT').length, writesBeforeConflict + 1, 'conflict save reaches the API')
  assert.equal(await pressed('login'), true, 'a conflict keeps the editable selection')
  await page.setViewportSize({ width: 390, height: 844 })
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'policy settings overflow mobile viewport')
  await page.screenshot({ path: '/tmp/hsoj-recaptcha-settings-mobile.png', fullPage: true })
  assert.deepEqual(errors, [])
  console.log('Admin settings: exact operation tree with range/drag/branch selection and search; current-policy verification; conflict retention; V2 login/register toggle; disabled list exemption; model defaults/non-empty; removed history restore; mobile')
} finally { await browser.close() }
