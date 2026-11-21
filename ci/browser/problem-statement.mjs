// Exercise the actual editor with intercepted API responses and no real writes.
import { chromium } from 'playwright'
import assert from 'node:assert/strict'

const base = process.env.SMOKE_URL
assert(base, 'SMOKE_URL is required')
const user = {
  id: '00000000-0000-4000-8000-000000000001', email: 'editor@example.com',
  displayName: 'Editor smoke', role: 'admin', isActive: true, preferredLocale: 'zh-CN',
}
const token = [
  Buffer.from('{"alg":"HS256"}').toString('base64url'),
  Buffer.from(JSON.stringify({ sub: user.id, exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64url'),
  'signature',
].join('.')
const bank = { id: 'bank', name: 'Smoke', isEnabled: true, isPrimary: true }
const revision = {
  id: 'revision', revisionNo: 1, typeCode: 'traditional', typeConfig: {},
  timeLimitMs: 1000, memoryLimitKb: 262144, visibility: 'public', state: 'draft',
  createdAt: new Date().toISOString(), publishedAt: null,
  branches: [
    { branch: 'Default', language: 'zh-CN', title: '编辑验证题目', statementMode: 'custom', sections: [
      { type: 'markdown', title: '题目描述', markdown: 'Original description' },
      { type: 'markdown', title: '输入格式', markdown: 'Original input' },
      { type: 'markdown', title: '输出格式', markdown: 'Original output' },
    ] },
    { branch: 'English', language: 'en-US', title: 'English title', statementMode: 'markdown', statement: 'Other branch content' },
  ],
}
const problem = {
  id: 'problem', slug: 'statement-smoke', bankId: bank.id, bank,
  ownerId: user.id, currentRevisionId: revision.id, currentRevision: revision,
  revisions: [revision], grants: [], tags: [], difficulty: 0,
}
const browser = await chromium.launch({ headless: true })
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
  const writes = []
  const requests = []
  await context.route(/\/api\//, async (route) => {
    const request = route.request()
    const pathname = new URL(request.url()).pathname
    if (!pathname.startsWith('/api/')) return route.continue()
    const path = pathname.replace(/^\/api/, '').replace(/\/editor$/, '')
    requests.push(path)
    if (request.method() !== 'GET' && path !== '/auth/refresh') writes.push(path)
    let data = { items: [] }
    if (path === '/auth/recaptcha-policy') data = { deploymentEnabled: false, revision: { revisionNo: 1, enabled: {} }, catalog: [] }
    else if (path === '/auth/me') data = user
    else if (path === '/auth/refresh') data = { user, accessToken: token }
    else if (path === '/problems/catalog/banks') data = { items: [bank] }
    else if (path === '/problems/catalog/types') data = { items: [{ code: 'traditional', displayName: '传统题', isEnabled: true }] }
    else if (path === '/problems/statement-smoke' && request.method() === 'PATCH') data = { version: ++problem.currentRevision.revisionNo, revisionId: problem.currentRevisionId, publishedRevisionId: problem.publishedRevisionId, updatedAt: new Date().toISOString() }
    else if (path === '/problems/statement-smoke') data = problem
    else if (path === '/domains/0') data = { id: '0', name: 'HsOJ', kind: 'root' }
    else if (path === '/domains/0/me') data = { domainId: '0', userId: user.id, role: 'owner', allowPermissions: [], denyPermissions: [] }
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data }) })
  })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.addInitScript((token) => {
    localStorage.setItem('oj.accessToken', token)
    localStorage.setItem('oj.locale', 'zh-CN')
    localStorage.setItem('oj.theme', 'light')
  }, token)
  await page.goto(`${base}/problems/statement-smoke/edit`)
  const panel = page.locator('.locale-editor')
  const title = panel.getByRole('textbox', { name: '标题', exact: true })
  const saveDraft = async () => {
    await page.getByRole('button', { name: '保存草稿', exact: true }).click()
    const reason = page.getByRole('dialog', { name: '操作原因' })
    await reason.waitFor()
    await reason.locator('.reason-submit').click()
  }
  try { await title.waitFor({ timeout: 15_000 }) }
  catch (error) {
    console.error({ url: page.url(), requests, errors, body: (await page.locator('body').innerText()).slice(0, 2200) })
    throw error
  }
  assert.equal(await title.inputValue(), '编辑验证题目')
  assert.equal(await panel.locator('h2').filter({ hasText: /^Default$/ }).count(), 0)
  // Every branch needs a title; clearing one must never silently remove it on save.
  await title.fill(' \t ')
  assert.equal(await title.getAttribute('aria-invalid'), 'true')
  assert(await panel.locator('#statement-title-error').isVisible())
  assert(await panel.locator('.statement-title').evaluate((node) => {
    const [r, g, b] = getComputedStyle(node).borderBottomColor.match(/\d+/g).map(Number)
    return r > g * 2 && r > b * 2
  }), 'blank title input must turn red')
  await page.screenshot({ path: '/tmp/hsoj-title-required.png' })
  await saveDraft()
  assert.deepEqual(writes, [], 'empty titles must be blocked before sending any writes')
  await title.fill('编辑验证题目')
  await page.locator('.branch-tab-name').filter({ hasText: /^English$/ }).click()
  await title.fill('')
  await page.locator('.branch-tab-name').filter({ hasText: /^Default$/ }).click()
  await saveDraft()
  await page.waitForFunction(() => document.querySelector('.statement-title-input')?.value === '')
  assert(await page.locator('.branch-tab.active').innerText().then((text) => /English/.test(text)), 'save must locate the untitled branch')
  assert.equal(await title.getAttribute('aria-invalid'), 'true')
  assert.deepEqual(writes, [], 'a titled sibling must not let an untitled branch through')
  await title.fill('English title')
  assert.equal(await title.getAttribute('aria-invalid'), 'false')
  assert.equal(await panel.locator('#statement-title-error').count(), 0)
  assert.match(await panel.locator('.cm-content').first().innerText(), /Other branch content/)
  await page.locator('.branch-tab-name').filter({ hasText: /^Default$/ }).click()
  const presets = panel.getByRole('combobox', { name: '选取预设模板' })
  assert.equal(await presets.locator('option:not([value=""])').count(), 3)
  const titleBox = await title.boundingBox()
  const toolbarBox = await panel.locator('.statement-toolbar').boundingBox()
  assert(titleBox.y + titleBox.height <= toolbarBox.y, 'title must precede the toolbar')
  const presetBox = await presets.boundingBox()
  const arrowsBox = await panel.locator('.branch-tools').boundingBox()
  assert(presetBox.x + presetBox.width <= arrowsBox.x, 'presets must precede branch arrows')
  const dialog = page.locator('.confirm-popover')
  const sections = panel.locator('.ordered-item')
  await panel.locator('.cm-content').first().waitFor()
  await presets.selectOption('markdown')
  await dialog.waitFor()
  assert.equal(await sections.count(), 3, 'opening confirmation must preserve the current content')
  await dialog.getByRole('button', { name: '取消', exact: true }).click()
  assert.match(await panel.locator('.cm-content').first().innerText(), /Original description/)
  assert.equal(await presets.inputValue(), '')
  await presets.selectOption('pdf')
  await page.keyboard.press('Escape')
  assert.equal(await sections.count(), 3)
  async function apply(preset) {
    await presets.selectOption(preset)
    await dialog.getByRole('button', { name: '覆盖题面', exact: true }).click()
    await dialog.waitFor({ state: 'hidden' })
    // Let the outgoing blocks finish leaving before counting the new template.
    await page.waitForFunction(() => !document.querySelector('.block-leave-active'))
  }
  await apply('standard')
  assert.equal(await panel.locator('.ordered-item').count(), 1, 'standard starts with one blank sample')
  assert.equal(await panel.locator('.section-title-input, .section-type').count(), 0, 'standard uses fixed format fields instead of section controls')
  for (const label of ['题面', '输入说明', '输出说明', '样例', '约定']) {
    assert(await panel.getByText(label, { exact: true }).count() > 0, `standard format must show ${label}`)
  }
  assert.equal(await title.inputValue(), '编辑验证题目')
  await panel.locator('.cm-content').first().click()
  await page.keyboard.type('Unsaved statement')
  await presets.selectOption('standard')
  await dialog.waitFor()
  await dialog.getByRole('button', { name: '取消', exact: true }).click()
  assert.match(await panel.locator('.cm-content').first().innerText(), /Unsaved statement/, 'cancelling replacement must preserve current standard content')
  await apply('standard')
  const statementEditor = panel.locator('.cm-content').first()
  await page.waitForFunction(() => {
    const content = document.querySelector('.locale-editor .cm-content')
    return content && !content.textContent?.includes('Unsaved statement')
  }, null, { timeout: 5_000 })
  assert.doesNotMatch(await statementEditor.innerText(), /Unsaved statement/, 'reapplying a preset must clear the rendered statement editor')
  await panel.getByRole('button', { name: '将当前内容转换为自定义板块', exact: true }).click()
  await page.waitForFunction(() => document.querySelectorAll('.section-title-input').length === 5)
  const removal = page.locator('.n-popconfirm').filter({ hasText: '是否确认删除这个板块？' })
  const remove = sections.first().getByRole('button', { name: '删除', exact: true })
  await sections.first().locator('.cm-content').fill('Retain until confirmed')
  await remove.scrollIntoViewIfNeeded()
  const removeBox = await remove.boundingBox()
  await remove.click()
  await removal.waitFor()
  assert.equal(await sections.count(), 5, 'opening removal confirmation must preserve every section')
  assert((await removal.boundingBox()).y >= removeBox.y + removeBox.height, 'removal confirmation must open below its button')
  await page.waitForFunction(() => {
    const popup = document.querySelector('.n-popconfirm')
    return popup && getComputedStyle(popup).opacity === '1'
  })
  await page.screenshot({ path: '/tmp/hsoj-section-delete-confirm.png' })
  await removal.getByRole('button', { name: '取消', exact: true }).click()
  assert.match(await sections.first().locator('.cm-content').innerText(), /Retain until confirmed/)
  await remove.click()
  await removal.waitFor()
  await page.keyboard.press('Escape')
  await removal.waitFor({ state: 'hidden' })
  assert.equal(await sections.count(), 5, 'Escape must cancel removal')
  await remove.click()
  await removal.getByRole('button', { name: '确认删除', exact: true }).click()
  await page.waitForFunction(() => !document.querySelector('.block-leave-active'))
  assert.equal(await sections.count(), 4, 'confirmed removal must remove exactly the selected section')
  assert.doesNotMatch(await panel.innerText(), /Retain until confirmed/)
  await apply('markdown')
  assert.equal(await sections.count(), 1)
  assert(await sections.first().getByRole('button', { name: '删除', exact: true }).isDisabled(), 'the last section cannot be removed')
  await page.locator('.branch-tab-name').filter({ hasText: /^English$/ }).click()
  assert.equal(await title.inputValue(), 'English title')
  assert.match(await panel.locator('.cm-content').first().innerText(), /Other branch content/)
  await page.locator('.branch-tab-name').filter({ hasText: /^Default$/ }).click()
  await apply('pdf')
  assert.equal(await sections.count(), 1)
  assert.equal(await panel.locator('.section-type').inputValue(), 'pdf')
  assert((await panel.locator('.upload-submit').boundingBox()).height <= 30, 'PDF upload must be compact')
  await apply('standard')
  await panel.getByRole('button', { name: '将当前内容转换为自定义板块', exact: true }).click()
  async function checkMovement(className) {
    const state = await sections.evaluateAll((nodes, className) => nodes.map((node) => ({
      active: node.classList.contains(className),
      filter: getComputedStyle(node).filter,
      opacity: getComputedStyle(node).opacity,
      backdrop: getComputedStyle(node).backdropFilter,
      body: getComputedStyle(node.querySelector('.ordered-item-body > :not(.section-head):not(.section-actions)')).filter,
      inert: node.inert,
      pointerEvents: getComputedStyle(node).pointerEvents,
    })), className)
    assert.equal(state.filter((item) => item.active).length, 1)
    const active = state.find((item) => item.active)
    assert.equal(active.body, 'none', 'moving content must stay sharp')
    assert.equal(active.filter, 'none')
    assert.equal(active.opacity, '1')
    assert.equal(active.backdrop, 'blur(8px)')
    assert.equal(active.inert, className === 'is-dragging')
    if (className === 'is-dragging') assert.equal(active.pointerEvents, 'none')
    for (const item of state.filter((item) => !item.active)) {
      assert.equal(item.filter, 'none')
      assert.equal(item.body, 'none')
      assert.equal(item.opacity, '1')
    }
  }
  async function checkMoveFollow(index, direction) {
    const section = sections.nth(index)
    const button = section.getByRole('button', { name: direction, exact: true })
    await button.scrollIntoViewIfNeeded()
    const box = await button.boundingBox()
    await page.evaluate((y) => window.scrollBy(0, y - 230), box.y)
    const anchor = (await button.boundingBox()).y
    const beforeScroll = await page.evaluate(() => window.scrollY)
    const beforeEditors = await panel.locator('.cm-scroller').evaluateAll((nodes) => nodes.map((node) => node.scrollTop))
    const title = await section.locator('.section-title-input').inputValue()
    const sampleId = `follow-${index}-${direction}`
    await button.evaluate((node, value) => node.setAttribute('data-follow-sample', value), sampleId)
    const samplesPromise = page.evaluate((value) => new Promise((resolve, reject) => {
      const samples = []
      const started = performance.now()
      function record() {
        const node = document.querySelector(`[data-follow-sample="${value}"]`)
        if (node?.closest('.is-moving')) {
          samples.push({ y: node.getBoundingClientRect().top, scrollY: window.scrollY })
          setTimeout(() => requestAnimationFrame(record), 0)
          return
        }
        if (samples.length) return resolve(samples)
        if (performance.now() - started > 2000) return reject(new Error('section movement animation did not start'))
        requestAnimationFrame(waitForMovement)
      }
      function waitForMovement() {
        const node = document.querySelector(`[data-follow-sample="${value}"]`)
        if (node?.closest('.is-moving')) {
          // Let the app's follow rAF correct the position before each sample.
          setTimeout(() => requestAnimationFrame(record), 0)
          return
        }
        if (performance.now() - started > 2000) return reject(new Error('section movement animation did not start'))
        requestAnimationFrame(waitForMovement)
      }
      requestAnimationFrame(waitForMovement)
    }), sampleId)
    await button.click()
    await checkMovement('is-moving')
    const samples = await samplesPromise
    assert(samples.length > 10, 'follow check must sample the movement animation')
    assert(samples.every((sample) => Math.abs(sample.y - anchor) < 3), 'page must track the section throughout its animation')
    const afterScroll = await page.evaluate(() => window.scrollY)
    assert(direction === '↓' ? afterScroll > beforeScroll + 200 : afterScroll < beforeScroll - 200,
      'page must scroll in the same direction as the section')
    const target = index + (direction === '↓' ? 1 : -1)
    assert.equal(await sections.nth(target).locator('.section-title-input').inputValue(), title)
    assert.deepEqual(await panel.locator('.cm-scroller').evaluateAll((nodes) => nodes.map((node) => node.scrollTop)), beforeEditors,
      'following a section must leave editor scroll positions intact')
  }
  await checkMoveFollow(0, '↓')
  await checkMoveFollow(1, '↑')
  const first = sections.first()
  await first.locator('.cm-content').fill(Array.from({ length: 100 }, (_, i) => `Line ${i}`).join('\n'))
  const dragHandle = first.locator('.drag-handle')
  await dragHandle.scrollIntoViewIfNeeded()
  const beforeScroll = await dragHandle.boundingBox()
  await page.evaluate((y) => window.scrollBy(0, y - 220), beforeScroll.y)
  const handle = await dragHandle.boundingBox()
  const originalBox = await first.boundingBox()
  // Grab off-center within the handle so the anchor cannot be approximated by its center.
  const grab = { x: handle.x + handle.width * 0.3, y: handle.y + handle.height * 0.35 }
  await page.mouse.move(grab.x, grab.y)
  await page.mouse.down()
  await page.waitForFunction(() => document.querySelector('.is-dragging'))
  const dragged = panel.locator('.is-dragging')
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  assert(Math.abs((await dragged.boundingBox()).y - originalBox.y) < 1.5, 'grabbing must not jump the card')
  await checkMovement('is-dragging')
  await page.mouse.move(grab.x, grab.y + 90, { steps: 6 })
  assert(Math.abs((await dragged.boundingBox()).y - originalBox.y - 90) < 1.5, 'card must follow the original grab point')
  const editorScroll = () => panel.locator('.cm-scroller, .md-editor-preview-wrapper').evaluateAll((nodes) => nodes.map((node) => node.scrollTop))
  const scroller = dragged.locator('.cm-scroller').first()
  assert(await scroller.evaluate((node) => node.scrollHeight > node.clientHeight), 'wheel check needs a scrollable editor')
  const scrollBefore = await editorScroll()
  const pageBefore = await page.evaluate(() => window.scrollY)
  await page.mouse.wheel(0, 160)
  await page.waitForFunction((before) => window.scrollY > before, pageBefore)
  assert.deepEqual(await editorScroll(), scrollBefore, 'wheel must scroll the page instead of any editor')
  const handleAfterWheel = await dragged.locator('.drag-handle').boundingBox()
  assert(Math.abs(handleAfterWheel.y + handleAfterWheel.height * 0.35 - grab.y - 90) < 1.5,
    'page scrolling must retain the handle under the pointer')
  await page.screenshot({ path: '/tmp/hsoj-statement-drag.png' })
  await page.mouse.up()
  await page.waitForFunction(() => !document.querySelector('.is-dragging'))
  assert.equal(await first.evaluate((node) => node.inert), false, 'release must restore editor interaction')
  // A real reorder must keep both the anchor and the section content intact.
  await apply('pdf')
  await sections.first().getByRole('button', { name: '在下方插入', exact: true }).click()
  await page.waitForFunction(() => !document.querySelector('.block-enter-active'))
  await sections.nth(0).locator('.section-title-input').fill('Drag A')
  await sections.nth(1).locator('.section-title-input').fill('Drag B')
  await sections.first().locator('.drag-handle').scrollIntoViewIfNeeded()
  const a = await sections.first().locator('.drag-handle').boundingBox()
  const b = await sections.nth(1).boundingBox()
  const card = await sections.first().boundingBox()
  const start = { x: a.x + a.width / 2, y: a.y + a.height / 2 }
  const targetY = b.y + b.height / 2 + 30 - card.height / 2 + start.y - card.y
  await page.mouse.move(start.x, start.y)
  await page.mouse.down()
  await page.mouse.move(start.x, targetY, { steps: 8 })
  await page.waitForFunction(() => document.querySelectorAll('.section-title-input')[1]?.value === 'Drag A')
  const reorderedHandle = await panel.locator('.is-dragging .drag-handle').boundingBox()
  assert(Math.abs(reorderedHandle.y + reorderedHandle.height / 2 - targetY) < 1.5,
    'reordering must retain the grab point')
  await page.mouse.up()
  assert.deepEqual(await panel.locator('.section-title-input').evaluateAll((nodes) => nodes.map((node) => node.value)), ['Drag B', 'Drag A'])
  await apply('standard')
  await panel.getByRole('button', { name: '将当前内容转换为自定义板块', exact: true }).click()
  await page.waitForFunction(() => !document.querySelector('.block-move, .block-enter-active, .block-leave-active'))
  assert(await sections.first().locator('.section-title-input').evaluate((node) => parseFloat(getComputedStyle(node).fontSize) >= 18),
    'section titles must be larger than body text')
  assert((await sections.first().locator('.upload-submit').boundingBox()).height <= 30, 'Markdown upload must be compact')
  const actions = sections.first().locator('.section-actions')
  const buttons = actions.locator('button')
  const actionBoxes = await actions.locator(':scope > *').evaluateAll((nodes) => nodes.map((node) => {
    const box = node.getBoundingClientRect()
    return { x: box.x, right: box.right, y: box.y }
  }))
  for (let i = 1; i < actionBoxes.length; i++) {
    if (actionBoxes[i].y === actionBoxes[i - 1].y) assert(Math.abs(actionBoxes[i].x - actionBoxes[i - 1].right) < 1, 'section actions must touch')
  }
  assert.equal(await buttons.first().evaluate((node) => getComputedStyle(node).boxShadow), 'none')
  await page.screenshot({ path: '/tmp/hsoj-statement-desktop.png' })
  await page.getByRole('button', { name: '切换明暗主题', exact: true }).click()
  await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark')
  assert(await actions.evaluate((node) => {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 1
    const context = canvas.getContext('2d')
    context.fillStyle = getComputedStyle(node).backgroundColor
    context.fillRect(0, 0, 1, 1)
    const [r, , b] = context.getImageData(0, 0, 1, 1).data
    return b > r + 20
  }), 'dark section actions must use blue rather than gray')
  await page.screenshot({ path: '/tmp/hsoj-statement-dark.png' })
  await page.setViewportSize({ width: 390, height: 844 })
  const mobilePreset = await presets.boundingBox()
  const mobileArrows = await panel.locator('.branch-tools').boundingBox()
  assert(Math.abs(mobilePreset.y + mobilePreset.height / 2 - mobileArrows.y - mobileArrows.height / 2) < 3,
    'mobile presets and branch arrows must stay on one row')
  await page.screenshot({ path: '/tmp/hsoj-statement-mobile.png' })
  await checkMoveFollow(0, '↓')
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await checkMoveFollow(1, '↑')
  assert(writes.every(path => path === '/problems/statement-smoke'), 'all writes must use the intercepted unified editor endpoint')
  assert.deepEqual(errors, [], 'editor emitted browser errors')
  console.log('PASS: required branch titles, anchored removal confirmation, presets/branch isolation, page following up/down, drag anchor/reorder/wheel, compact controls and light/dark/mobile/reduced-motion layout')
} finally {
  await browser.close()
}
