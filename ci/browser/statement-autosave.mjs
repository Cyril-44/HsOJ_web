// Real Vue editor, isolated HTTP fixtures: unified saves must preserve live input.
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
const base = process.env.SMOKE_URL
assert(base)
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const user = { id: id(1), email: 'author@example.test', displayName: 'Author', role: 'admin', isActive: true, preferredLocale: 'zh-CN' }
const token = `header.${Buffer.from(JSON.stringify({ sub: user.id, exp: 1999999999 })).toString('base64url')}.signature`
const bank = { id: id(2), slug: 'main', displayName: 'Main', kind: 'local', isEnabled: true, isPrimary: true }
let snapshot = { id: id(3), slug: 'autosave-fixture', ownerId: user.id, bankId: bank.id, bank, version: 1, currentRevisionId: id(4), publishedRevisionId: id(4), permissions: { edit: true, assignPermissions: true }, tags: [], difficulty: 0, languages: ['14', '17', '20'].map(version => ({ language: 'cpp', version })), currentRevision: { id: id(4), revisionNo: 1, typeCode: 'traditional', typeConfig: { checker: { kind: 'default' } }, timeLimitMs: 1000, memoryLimitKb: 262144, state: 'active', publishedAt: new Date().toISOString(), branches: ['Default', 'English', 'French'].map(branch => ({ branch, language: 'en-US', title: `${branch} title`, statementMode: 'markdown', statement: `${branch} text` })) } }
const writes = [], reads = [], errors = []
const sectionVersions = { statement: 1, config: 1, testdata: 1, acl: 1 }
let pending, failure = false
const hold = () => { let started, release; const gate = { ready: new Promise(resolve => { started = resolve }), wait: new Promise(resolve => { release = resolve }), started: () => started(), release: () => release() }; pending = gate; return gate }
const browser = await chromium.launch({ headless: true })
try {
 const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
 await context.addInitScript(token => { localStorage.setItem('oj.accessToken', token); localStorage.setItem('oj.locale', 'zh-CN'); localStorage.setItem('oj.theme', 'dark'); window.__notices = []; new MutationObserver(records => { for (const record of records) for (const node of record.addedNodes) if (node instanceof Element && (node.matches('.notification-card') || node.querySelector('.notification-card'))) window.__notices.push(node.textContent) }).observe(document, { childList: true, subtree: true }) }, token)
 await context.route(/\/api\//, async route => {
  const request = route.request(), pathname = new URL(request.url()).pathname, method = request.method()
  if (!pathname.startsWith('/api/')) return route.continue()
  const path = pathname.slice(4)
  let data = { items: [] }
  if (method === 'GET') reads.push(path)
  if (path === '/auth/recaptcha-policy') data = { deploymentEnabled: false, revision: { revisionNo: 1, enabled: { fixture: false } }, catalog: [{ operationId: 'fixture', family: 'read', method: 'GET', path: '/problems/{slug}', captcha: { action: 'read', version: 3, defaultEnabled: false, availability: 'enabled' } }] }
  else if (path === '/auth/me') data = user
  else if (path === '/auth/refresh') data = { user, accessToken: token }
  else if (path === '/auth/capabilities') data = { registrationEnabled: true }
  else if (path === '/domains/0') data = { id: '0', name: 'HsOJ', kind: 'global' }
  else if (path === '/domains/0/me') data = { domainId: '0', userId: user.id, role: 'owner', allowPermissions: [], denyPermissions: [] }
  else if (path === '/problems/catalog/banks') data = { items: [bank] }
  else if (path === '/problems/catalog/types') data = { items: [{ code: 'traditional', displayName: 'Traditional', isEnabled: true }] }
  else if (path === '/problems/catalog/languages') data = { items: ['14', '17', '20'].map(version => ({ language: 'cpp', version })) }
  else if (path === '/problems/autosave-fixture/editor/testdata') data = { version: snapshot.version, typeCode: 'interactive', subtaskMode: false, groups: [{ name: 'Default', scoringType: 'sum', score: 100, cases: [] }] }
  else if (path === '/problems/autosave-fixture/editor' && method === 'GET') data = { ...structuredClone(snapshot), sectionVersions: { ...sectionVersions } }
  else if (path === '/problems/autosave-fixture/editor' && method === 'PATCH') {
   const body = request.postDataJSON(); writes.push({ path, body })
   const gate = pending; pending = undefined; if (gate) { gate.started(); await gate.wait }
   if (failure) { failure = false; return route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: { code: 'database_error', message: 'Fixture save failed' } }) }) }
   const expectedSections = {}
   if (body.branches !== undefined) expectedSections.statement = sectionVersions.statement
   if (['typeCode', 'typeConfig', 'timeLimitMs', 'memoryLimitKb'].some(key => key in body) || body.metadata !== undefined) expectedSections.config = sectionVersions.config
   assert.deepEqual(body.expectedRevisions, expectedSections)
   snapshot = { ...snapshot, ...body.metadata, version: snapshot.version + 1, currentRevisionId: id(10 + snapshot.version), currentRevision: { ...snapshot.currentRevision, ...Object.fromEntries(Object.entries(body).filter(([key]) => ['branches', 'typeCode', 'typeConfig', 'timeLimitMs', 'memoryLimitKb'].includes(key))), revisionNo: snapshot.version + 1, state: 'draft' } }
   for (const section of Object.keys(body.expectedRevisions)) sectionVersions[section]++
   data = { version: snapshot.version, sectionVersions: { ...sectionVersions }, revisionId: snapshot.currentRevisionId, publishedRevisionId: snapshot.publishedRevisionId, updatedAt: new Date().toISOString() }
  } else if (path === '/problems/autosave-fixture/publish') {
   const body = request.postDataJSON(); writes.push({ path, body })
   if (
    body.expectedRevisions?.statement !== sectionVersions.statement ||
    body.expectedRevisions?.config !== sectionVersions.config ||
    body.expectedRevisions?.testdata !== sectionVersions.testdata
   ) {
    return route.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ error: { code: 'revision_conflict', message: 'Section version changed' } }) })
   }
   snapshot.version++; snapshot.currentRevision.revisionNo = snapshot.version
   for (const section of Object.keys(body.expectedRevisions)) sectionVersions[section]++
   data = { version: snapshot.version, sectionVersions: { ...sectionVersions }, revisionId: id(50), publishedRevisionId: id(50), updatedAt: new Date().toISOString() }
  }
  await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ data }) })
 })
 const page = await context.newPage(); page.setDefaultTimeout(12000); page.on('pageerror', error => errors.push(error.message)); page.on('console', message => { if (message.type() === 'error') console.error(message.text()) }); page.on('requestfailed', request => console.error(request.url(), request.failure())); await page.clock.install()
 await page.goto(`${base}/problems/autosave-fixture/edit`)
 const title = page.locator('.statement-title-input'), tabs = page.locator('.editor-tabs [role=tab]')
 try { await title.waitFor() } catch (error) { console.error({ errors, reads, body: (await page.locator('body').innerText()).slice(0,4000) }); throw error }; assert(!reads.some(path => /\/(history|testdata|acl)(\/|$)/.test(path)))
 await page.clock.fastForward(65_000)
 assert.equal(writes.length, 0, 'Opening an untouched editor must not autosave')
 await tabs.nth(1).click()
 await page.clock.fastForward(65_000)
 assert.equal(writes.length, 0, 'Viewing configuration must not autosave')
 await tabs.nth(2).click()
 await page.locator('.workspace-editor').waitFor()
 await page.clock.fastForward(65_000)
 assert.equal(writes.length, 0, 'Initializing testdata must not autosave')
 await tabs.nth(0).click()
 await title.fill('Captured title'); const gate = hold()
 await page.clock.fastForward(30_000)
 assert.equal(writes.length, 0, 'Edits must wait for the 1-minute autosave interval')
 await page.clock.fastForward(30_100); await gate.ready
 await title.fill('New text during save'); await title.evaluate(node => { node.focus(); node.setSelectionRange(4, 11) })
 const before = await title.evaluate(node => ({ start: node.selectionStart, end: node.selectionEnd }))
 const response = page.waitForResponse(response => response.request().method() === 'PATCH'); gate.release(); await (await response).finished()
 await page.evaluate(() => new Promise(resolve => requestAnimationFrame(resolve))); assert.equal(await title.inputValue(), 'New text during save'); assert.deepEqual(await title.evaluate(node => ({ start: node.selectionStart, end: node.selectionEnd })), before)
 assert.equal(await tabs.nth(0).getAttribute('aria-selected'), 'true'); assert.equal(await page.evaluate(() => window.__notices.length), 0)
 const secondSave = page.waitForResponse(response => response.request().method() === 'PATCH')
 await page.clock.fastForward(60_100); await (await secondSave).finished()
 failure = true; await title.fill('Keep failed input'); await page.clock.fastForward(60_100)
 await page.locator('[role=alert]').filter({ hasText: '草稿保存失败' }).waitFor(); assert.equal(await title.inputValue(), 'Keep failed input')
 const retry = page.waitForResponse(response => response.request().method() === 'PATCH'); await page.locator('[role=alert]').getByRole('button', { name: '重试', exact: true }).click(); await (await retry).finished(); assert.equal(await title.inputValue(), 'Keep failed input')
 await title.fill('Before publication'); const publishGate = hold(); await page.clock.fastForward(60_100); await publishGate.ready
 await title.fill('Latest publication input'); const publishedResponse = page.waitForResponse(response => response.url().endsWith('/publish')); await page.getByRole('button', { name: '发布', exact: true }).click()
 assert.equal(await page.locator('.reason-panel:visible').count(), 0, 'non-danger publish button must not open reason confirmation')
 publishGate.release()
 try { await (await publishedResponse).finished() } catch (error) { console.error({ writes, errors, body: (await page.locator('body').innerText()).slice(-3000) }); throw error }
 const publishedIndex = writes.findIndex(write => write.path.endsWith('/publish')); assert(publishedIndex > 0); assert.equal(writes[publishedIndex - 1].body.branches[0].title, 'Latest publication input')
 assert.equal(await title.inputValue(), 'Latest publication input')
 // Multi-tab sync: a second open tab receives BroadcastChannel updates cleanly and edits without 409 or draft-save-failed banner.
 const page2 = await context.newPage(); page2.setDefaultTimeout(12000); page2.on('pageerror', error => errors.push(error.message)); await page2.clock.install()
 await page2.goto(`${base}/problems/autosave-fixture/edit`)
 const title2 = page2.locator('.statement-title-input')
 await title2.waitFor()
 assert.equal(await title2.inputValue(), 'Latest publication input')
 const syncFetch = page2.waitForResponse(response => response.url().endsWith('/editor') && response.request().method() === 'GET')
 await title.fill('Synced across tabs')
 await page.clock.fastForward(60_100)
 await (await syncFetch).finished()
 await page2.waitForFunction(() => document.querySelector('.statement-title-input')?.value === 'Synced across tabs')
 const tab2Patch = page2.waitForResponse(response => response.url().endsWith('/editor') && response.request().method() === 'PATCH')
 await title2.fill('Follow-up from tab 2')
 await page2.clock.fastForward(60_100)
 assert.equal((await tab2Patch).status(), 200)
 assert.equal(await page2.locator('[role=alert]').filter({ hasText: '草稿保存失败' }).count(), 0)
 await page2.close()
 // Collaborator advancing an untouched section before Publish must not trigger the "草稿保存失败" banner; auto-sync lets retry publish cleanly.
 sectionVersions.config++
 snapshot.version++; snapshot.currentRevision.revisionNo = snapshot.version; snapshot.currentRevision.timeLimitMs = 2500
 const conflictPublish = page.waitForResponse(response => response.url().endsWith('/publish'))
 const postConflictSync = page.waitForResponse(response => response.url().endsWith('/editor') && response.request().method() === 'GET')
 await page.getByRole('button', { name: '发布', exact: true }).click()
 assert.equal((await conflictPublish).status(), 409)
 await (await postConflictSync).finished()
 assert.equal(await page.locator('[role=alert]').filter({ hasText: '草稿保存失败' }).count(), 0, 'publish conflict must not show draft save failed banner')
 const retryPublish = page.waitForResponse(response => response.url().endsWith('/publish'))
 await page.getByRole('button', { name: '发布', exact: true }).click()
 assert.equal((await retryPublish).status(), 200)
 await tabs.nth(0).click()
 await page.locator('.branch-tab').filter({ hasText: 'English' }).click()
 await page.getByRole('button', { name: '设为默认分支' }).click()
 await page.locator('.branch-tab').filter({ hasText: 'Default' }).click()
 await page.getByRole('button', { name: '左移（最左分支为默认展示）' }).click()
 await page.locator('.branch-tab').filter({ hasText: 'French' }).click()
 await page.getByRole('button', { name: '左移（最左分支为默认展示）' }).click()
 const reorderedSave = page.waitForResponse(response => response.url().endsWith('/editor') && response.request().method() === 'PATCH')
 await page.getByRole('button', { name: '保存草稿', exact: true }).click()
 assert.equal((await reorderedSave).status(), 200)
 const reorderedWrite = writes.at(-1).body
 assert.equal(reorderedWrite.defaultBranch, undefined, 'manual reorder cancels a stale explicit default request')
 assert.deepEqual(reorderedWrite.branches.map(branch => branch.branch), ['Default', 'French', 'English'])
 await page.locator('.branch-tab').filter({ hasText: 'English' }).click()
 const defaultSave = page.waitForResponse(response => response.url().endsWith('/editor') && response.request().method() === 'PATCH')
 await page.getByRole('button', { name: '设为默认分支' }).click()
 await page.getByRole('button', { name: '保存草稿', exact: true }).click()
 assert.equal((await defaultSave).status(), 200)
 const defaultWrite = writes.at(-1).body
 assert.equal(defaultWrite.defaultBranch, 'English')
 assert.deepEqual(defaultWrite.branches.map(branch => branch.branch), ['English', 'Default', 'French'])
 assert.deepEqual(defaultWrite.expectedRevisions, { statement: sectionVersions.statement - 1 })
 assert.deepEqual(errors, [])
 console.log('Untouched editor/tab visits send no writes; unified two-second queue preserves input/selection, retries failures, syncs across tabs/collaborators, and publishes the newest saved revision')
} finally { await browser.close() }
