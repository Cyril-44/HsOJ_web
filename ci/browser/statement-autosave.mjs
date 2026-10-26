// Slow and failing API fixtures must never disturb the editor's live drafts.
import { chromium } from 'playwright'
import assert from 'node:assert/strict'

const base = process.env.SMOKE_URL
assert(base)
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const actor = { id: id(1), email: 'author@example.com', displayName: 'Author', role: 'admin', isActive: true, preferredLocale: 'zh-CN' }
const token = `header.${Buffer.from(JSON.stringify({ sub: actor.id, exp: 1999999999 })).toString('base64url')}.signature`
const bank = { id: id(2), slug: 'main', displayName: 'Main', kind: 'local', isEnabled: true, isPrimary: true }
let detail = {
  id: id(3), slug: 'autosave-fixture', bankId: bank.id, bank, ownerId: actor.id,
  currentRevisionId: id(4), grants: [], permissions: { edit: true, assignPermissions: true },
  tags: [], difficulty: 0, languages: ['14', '17', '20'].map(version => ({ language: 'cpp', version })),
  currentRevision: { id: id(4), revisionNo: 1, typeCode: 'traditional', typeConfig: {}, timeLimitMs: 1000, memoryLimitKb: 262144, visibility: 'public', state: 'active', publishedAt: '2026-10-25T00:00:00Z',
    branches: ['Default', 'English'].map(branch => ({ branch, language: 'en-US', title: `${branch} title`, statementMode: 'markdown', statement: `${branch} text` })) },
}
const writes = [], gates = [], errors = []
function hold(kind, fail = false) {
  let started, release
  const gate = { kind, fail, ready: new Promise(resolve => { started = resolve }), wait: new Promise(resolve => { release = resolve }), started: () => started(), release: () => release() }
  gates.push(gate)
  return gate
}
const browser = await chromium.launch({ headless: true })
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
  await context.addInitScript(token => {
    localStorage.setItem('oj.accessToken', token)
    localStorage.setItem('oj.locale', 'zh-CN')
    localStorage.setItem('oj.theme', 'dark')
    window.__notices = []
    new MutationObserver(records => {
      for (const record of records) for (const node of record.addedNodes) {
        if (node instanceof Element && (node.matches('.notification-card') || node.querySelector('.notification-card'))) window.__notices.push(node.textContent)
      }
    }).observe(document, { childList: true, subtree: true })
  }, token)
  await context.route(/\/api\//, async route => {
    const request = route.request(), url = new URL(request.url()), path = url.pathname.slice(4).replace(/\/editor$/, ''), method = request.method()
    if (!url.pathname.startsWith('/api/')) return route.continue()
    let data = { items: [] }
    if (path === '/auth/me') data = actor
    else if (path === '/auth/refresh') data = { user: actor, accessToken: token }
    else if (path === '/domains/0') data = { id: '0', name: 'HsOJ', kind: 'root' }
    else if (path === '/domains/0/me') data = { domainId: '0', userId: actor.id, role: 'owner', allowPermissions: [], denyPermissions: [] }
    else if (path === '/problem-banks') data = { items: [bank] }
    else if (path === '/problem-types') data = { items: ['traditional', 'interactive', 'communication'].map(code => ({ code, displayName: code, isEnabled: true })) }
    else if (path === '/languages') data = { items: ['14', '17', '20'].map(version => ({ language: 'cpp', version })) }
    else if (path === '/problems/autosave-fixture' && method === 'GET') data = { ...detail, revisions: [detail.currentRevision] }
    else if (path.startsWith('/problems/autosave-fixture') && ['PATCH', 'PUT', 'POST'].includes(method)) {
      const body = request.postDataJSON()
      writes.push({ path, method, body })
      const kind = path.endsWith('/meta') ? 'meta' : 'revision'
      const gate = gates.find(item => item.kind === kind && !item.used)
      if (gate) { gate.used = true; gate.started(); await gate.wait }
      if (gate?.fail) return route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: { code: 'database_error', message: 'Fixture unavailable' } }) })
      if (kind === 'meta') detail = { ...detail, ...body }
      else if (path.endsWith('/publish')) detail.currentRevision = { ...detail.currentRevision, state: 'active', publishedAt: new Date().toISOString() }
      else {
        const branches = path.includes('/branches') ? detail.currentRevision.branches.map(branch => branch.branch === body.branch ? body : branch) : body.branches ?? detail.currentRevision.branches
        detail.currentRevision = { ...detail.currentRevision, ...body, branches, state: 'draft', publishedAt: null, revisionNo: detail.currentRevision.revisionNo + 1 }
      }
      data = { ...detail, revisions: [detail.currentRevision] }
    } else if (path.endsWith('/testdata/draft')) data = { version: 1, typeCode: 'traditional', subtaskMode: false, groups: [] }
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ data }) })
  })
  const page = await context.newPage()
  page.setDefaultTimeout(12000)
  page.on('pageerror', error => errors.push(error.message))
  await page.clock.install()
  await page.goto(`${base}/problems/autosave-fixture/edit`)
  const tabs = page.locator('.editor-tabs [role=tab]'), title = page.locator('.statement-title-input')
  const branch = name => page.locator('.branch-tab').filter({ hasText: new RegExp(`^${name}`) })
  const editor = page.locator('.cm-content').first()
  const settings = page.locator('.language-settings')
  const checkbox = settings.locator('input[type=checkbox]')
  await title.waitFor()
  await tabs.nth(1).click()
  await settings.locator(':scope > summary').click()
  await checkbox.nth(0).uncheck()
  await tabs.nth(0).click()
  await title.fill('First autosave snapshot')
  const revisionGate = hold('revision'), metaGate = hold('meta')
  await page.clock.fastForward(60_001)
  await revisionGate.ready
  assert(await page.getByRole('button', { name: '保存草稿', exact: true }).isEnabled())
  await title.fill('Typed while saving')
  await editor.fill('Markdown typed while saving; undo and selection must survive')
  await tabs.nth(1).click()
  await settings.locator(':scope > summary').click()
  await checkbox.nth(1).uncheck()
  await page.locator('.judge-config select').first().selectOption('token')
  await tabs.nth(0).click()
  await branch('English').click()
  await title.fill('English edit made during autosave')
  await title.evaluate(input => { window.__titleNode = input; input.focus(); input.setSelectionRange(3, 7) })
  await page.evaluate(() => window.scrollTo(0, 150))
  const beforeScroll = await page.evaluate(() => window.scrollY)
  const revisionDone = page.waitForResponse(response => ['PUT', 'PATCH', 'POST'].includes(response.request().method()) && !new URL(response.url()).pathname.endsWith('/meta'))
  revisionGate.release()
  await (await revisionDone).finished()
  await metaGate.ready
  assert.equal(await title.inputValue(), 'English edit made during autosave')
  const metaDone = page.waitForResponse(response => new URL(response.url()).pathname.endsWith('/meta'))
  metaGate.release()
  await (await metaDone).finished()
  await page.waitForFunction(() => localStorage.getItem(Object.keys(localStorage).find(key => key.startsWith('oj.problem-draft-v2:')))?.includes('English edit made during autosave'))
  assert.equal(await title.inputValue(), 'English edit made during autosave')
  assert.deepEqual(await title.evaluate(input => [input === window.__titleNode, document.activeElement === input, input.selectionStart, input.selectionEnd]), [true, true, 3, 7])
  assert.equal(await page.evaluate(() => window.scrollY), beforeScroll)
  assert.match(await page.locator('.branch-tab.active').innerText(), /English/)
  assert.equal(await page.evaluate(() => window.__notices.length), 0)
  await branch('Default').click()
  assert.equal(await title.inputValue(), 'Typed while saving')
  assert.match(await editor.innerText(), /Markdown typed while saving/)
  await tabs.nth(1).click()
  await settings.locator(':scope > summary').click()
  assert.equal(await checkbox.filter({ visible: true }).count(), 3)
  assert.equal(await settings.locator('input[type=checkbox]:checked').count(), 1)
  assert.equal(await page.locator('.judge-config select').first().inputValue(), 'token')
  await tabs.nth(0).click()
  const latestSaved = page.waitForResponse(response => new URL(response.url()).pathname.endsWith('/meta'))
  await page.clock.fastForward(60_001)
  await (await latestSaved).finished()
  assert.deepEqual(detail.currentRevision.branches.map(item => item.title), ['Typed while saving', 'English edit made during autosave'])
  assert.equal(detail.languages.length, 1)
  assert.equal(detail.currentRevision.typeConfig.checker.kind, 'token')
  const stableCount = writes.length
  await page.clock.fastForward(60_001)
  assert.equal(writes.length, stableCount, 'unchanged drafts must not create another revision')

  // Failure stays silent; all keystrokes remain available to the next retry.
  await title.fill('Retry snapshot')
  const failed = hold('revision', true)
  await page.clock.fastForward(60_001)
  await failed.ready
  await title.fill('Latest input after failed snapshot')
  const failureDone = page.waitForResponse(response => response.status() === 500)
  failed.release()
  await (await failureDone).finished()
  await page.waitForFunction(() => localStorage.getItem(Object.keys(localStorage).find(key => key.startsWith('oj.problem-draft-v2:')))?.includes('Latest input after failed snapshot'))
  assert.equal(await title.inputValue(), 'Latest input after failed snapshot')
  assert.equal(await page.evaluate(() => window.__notices.length), 0)
  const retried = page.waitForResponse(response => ['PUT', 'PATCH', 'POST'].includes(response.request().method()))
  await page.clock.fastForward(60_001)
  await (await retried).finished()
  assert.equal(detail.currentRevision.branches[0].title, 'Latest input after failed snapshot')

  // Invalid drafts do not switch tabs, focus an invalid field, or show a toast.
  await title.fill('')
  await tabs.nth(1).click()
  const checker = page.locator('.judge-config select').first()
  await checker.focus()
  const invalidCount = writes.length
  await page.clock.fastForward(60_001)
  assert.equal(writes.length, invalidCount)
  assert(await checker.evaluate(node => document.activeElement === node))
  assert.equal(await tabs.nth(1).getAttribute('aria-selected'), 'true')
  assert.equal(await page.evaluate(() => window.__notices.length), 0)

  // Explicit publication waits for autosave, then saves the newest edits.
  await tabs.nth(0).click()
  await title.fill('Before publish snapshot')
  const beforePublish = hold('revision')
  await page.clock.fastForward(60_001)
  await beforePublish.ready
  await title.fill('Newest explicit publication')
  const publishCount = writes.filter(write => write.path.endsWith('/publish')).length
  await page.getByRole('button', { name: '发布', exact: true }).click()
  assert.equal(writes.filter(write => write.path.endsWith('/publish')).length, publishCount)
  const published = page.waitForResponse(response => new URL(response.url()).pathname.endsWith('/publish'))
  beforePublish.release()
  await (await published).finished()
  assert.equal(detail.currentRevision.branches[0].title, 'Newest explicit publication')
  assert.equal(detail.currentRevision.state, 'active')
  assert.deepEqual(errors, [])
  console.log('Silent autosave: delayed revision and metadata responses preserve input, selection, branch, scroll and configuration; failures retry; invalid drafts stay put; publication waits for latest edits')
} finally {
  for (const gate of gates) gate.release()
  await browser.close()
}
