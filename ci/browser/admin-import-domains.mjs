import { chromium } from 'playwright'
import assert from 'node:assert/strict'

const base = process.env.SMOKE_URL
assert(base)
const user = {
  id: '00000000-0000-4000-8000-000000000001',
  email: 'admin@example.com',
  displayName: 'Admin',
  role: 'admin',
  isActive: true,
  preferredLocale: 'zh-CN',
}
const token = `header.${Buffer.from(JSON.stringify({ sub: user.id, exp: 1999999999 })).toString('base64url')}.signature`
const revisions = [
  {
    revisionNo: 1,
    domains: ['old.example.org'],
    changedBy: user.id,
    reason: 'Initial config',
    createdAt: new Date().toISOString(),
  },
]
const requests = []
let conflict = false
const browser = await chromium.launch({ headless: true })
try {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 900 },
  })
  await context.addInitScript(
    ({ token }) => {
      localStorage.setItem('oj.accessToken', token)
      localStorage.setItem('oj.locale', 'zh-CN')
    },
    { token },
  )
  await context.route(/\/api\//, async (route) => {
    const request = route.request(),
      url = new URL(request.url()),
      path = url.pathname.slice(4),
      method = request.method()
    if (!url.pathname.startsWith('/api/')) return route.continue()
    const current = revisions.at(-1)
    requests.push({
      path,
      method,
      body: request.postData() ? request.postDataJSON() : undefined,
    })
    let data = { items: [] }
    if (path === '/auth/me') data = user
    else if (path === '/auth/capabilities') data = { registrationEnabled: true }
    else if (path === '/admin/file-import-domains' && method === 'GET')
      data = current
    else if (path === '/admin/file-import-domains/revisions') {
      data = url.searchParams.has('before')
        ? { items: [], nextBefore: undefined }
        : { items: [...revisions].reverse(), nextBefore: 1 }
    } else if (
      (path === '/admin/file-import-domains' && method === 'PUT') ||
      (path.endsWith('/restore') &&
        path.startsWith('/admin/file-import-domains/revisions/'))
    ) {
      const payload = request.postDataJSON()
      assert(payload.reason.trim())
      if (conflict || payload.baseRevisionNo !== current.revisionNo)
        return route.fulfill({
          status: 409,
          contentType: 'application/json',
          body: JSON.stringify({ error: { code: 'history_conflict' } }),
        })
      const restoring = path.endsWith('/restore')
      const source = restoring
        ? revisions.find(
            (item) => item.revisionNo === Number(path.split('/').at(-2)),
          )
        : undefined
      data = {
        ...current,
        revisionNo: current.revisionNo + 1,
        domains: restoring ? source.domains : payload.domains,
        changedBy: user.id,
        reason: payload.reason,
        createdAt: new Date().toISOString(),
      }
      revisions.push(data)
    }
    await route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({ data }),
    })
  })
  const page = await context.newPage()
  page.setDefaultTimeout(10000)
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto(`${base}/admin/file-import-domains`)
  const editor = page.getByLabel('允许的域名（每行一个）')
  await editor.waitFor()
  await editor.fill('new-upload.example.net\nsubdomain.example.com.')
  await page.getByRole('button', { name: '保存', exact: true }).click()
  await page
    .getByRole('dialog', { name: '操作原因' })
    .getByRole('button', { name: '确认操作', exact: true })
    .click()
  await page.getByText('允许的域名已保存。').waitFor()
  assert.deepEqual(revisions.at(-1).domains, [
    'new-upload.example.net',
    'subdomain.example.com.',
  ])

  await editor.fill('draft.example.org')
  conflict = true
  await page.getByRole('button', { name: '保存', exact: true }).click()
  await page
    .getByRole('dialog', { name: '操作原因' })
    .getByRole('button', { name: '确认操作', exact: true })
    .click()
  await page
    .getByRole('alert')
    .filter({ hasText: '设置在读取后已被修改' })
    .waitFor()
  assert.equal(
    await editor.inputValue(),
    'draft.example.org',
    'conflict preserves the draft',
  )
  conflict = false
  await page.getByText('版本历史', { exact: true }).click()
  await page.getByRole('button', { name: '加载更多', exact: true }).waitFor()
  await page.getByRole('button', { name: '加载更多', exact: true }).click()
  const restoreRequest = page.waitForRequest(
    (request) =>
      new URL(request.url()).pathname.endsWith('/restore') &&
      request.method() === 'POST',
  )
  await page
    .getByRole('button', { name: '恢复此版本', exact: true })
    .last()
    .click()
  await page
    .getByRole('dialog', { name: '操作原因' })
    .last()
    .getByRole('button', { name: '确认操作', exact: true })
    .click()
  await restoreRequest
  assert.equal(
    await editor.inputValue(),
    'draft.example.org',
    'restore does not replace an unsaved draft',
  )
  assert(
    requests.some(
      (item) =>
        item.path === '/admin/file-import-domains/revisions' &&
        item.method === 'GET',
    ),
  )
  assert.deepEqual(errors, [])
  console.log(
    'External link domains: custom host save, stale conflict and draft retention, history paging and immutable restore',
  )
} finally {
  await browser.close()
}
