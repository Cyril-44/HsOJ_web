// Local API fixtures cover the testcase grid, lazy detail modal and restricted files.
import assert from 'node:assert/strict'
import { chromium } from 'playwright'

const base = process.env.SMOKE_URL
assert(base)
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const now = new Date().toISOString()
const user = { id: id(1), email: 'grid@example.test', displayName: 'Grid user', role: 'admin', isActive: true, preferredLocale: 'zh-CN' }
const token = [Buffer.from('{"alg":"HS256"}').toString('base64url'), Buffer.from(JSON.stringify({ sub: user.id, exp: Math.floor(Date.now()/1000)+3600 })).toString('base64url'), 'fixture'].join('.')
const directChecker = '<img src=x onerror="window.badMarkup=true"> checker says no'
const artifacts = {
  input: { fileId: id(21), bytes: 3000, truncated: false },
  output: { fileId: id(22), bytes: 2048, truncated: false },
  answer: { fileId: id(23), bytes: 1200, truncated: false },
  checkerOutput: { fileId: id(24), bytes: 300, preview: 'Checker recorded output', truncated: false },
}
const current = {
  id: id(4), revisionNo: 2, trigger: 'submit', status: 'done', verdict: 'wrong_answer', verdictCode: 'wrong_answer',
  score: 75, maxScore: 100, totalTimeMs: 18, peakMemoryKb: 2048, createdAt: now, finishedAt: now,
  subtaskResults: [{ name: 'Subtask A', ordinal: 1, score: 75, maxScore: 100, verdictCode: 'wrong_answer' }],
  cases: [
    { caseId: id(11), caseNo: 1, groupName: 'Subtask A', groupOrdinal: 1, status: 'done', verdict: 'accepted', verdictCode: 'accepted', score: 60, maxScore: 60, timeMs: 8, wallTimeMs: 9, memoryKb: 512, exitCode: 0, checkerMessage: directChecker, artifacts },
    { caseId: id(12), caseNo: 2, groupName: 'Subtask A', groupOrdinal: 1, status: 'done', verdict: 'ignored', score: 0, maxScore: 0, timeMs: 0, wallTimeMs: 0, memoryKb: 0, exitCode: 0 },
    { caseId: id(13), caseNo: 5, groupName: 'Subtask A', groupOrdinal: 1, status: 'done', verdict: 'wrong_answer', verdictCode: 'wrong_answer', score: 15, maxScore: 40, timeMs: 10, wallTimeMs: 11, memoryKb: 1024, exitCode: 0, artifacts: { checkerOutput: { fileId: id(25), preview: 'F'.repeat(1500), bytes: 1500, truncated: true } } },
  ],
}
const historical = { ...current, id: id(3), revisionNo: 1, cases: current.cases.map(item => ({ ...item, artifacts: item.artifacts ? structuredClone(item.artifacts) : item.artifacts })) }
const submissionId = id(2)
let filesAvailable = true
let delayCurrentPreview = false
const previewRequests = []
const browser = await chromium.launch({ headless: true })
try {
  const context = await browser.newContext({ viewport: { width: 1360, height: 920 } })
  await context.addInitScript(token => {
    localStorage.setItem('oj.accessToken', token)
    localStorage.setItem('oj.locale', 'zh-CN')
    localStorage.setItem('oj.theme', 'dark')
  }, token)
  await context.route(/\/api\//, async route => {
    const request = route.request()
    const pathname = new URL(request.url()).pathname
    if (!pathname.startsWith('/api/')) return route.continue()
    const path = pathname.replace(/^\/api/, '')
    let data = { items: [] }
    if (path === '/auth/me') data = user
    else if (path === '/auth/recaptcha-policy') data = { deploymentEnabled: false, revision: { revisionNo: 1, enabled: {} }, catalog: [] }
    else if (path === '/auth/refresh') data = { user, accessToken: token }
    else if (path === `/submissions/${submissionId}`) data = {
      id: submissionId, problemSlug: 'grid-fixture', userId: user.id, user, language: 'cpp/20', sourceAvailable: true, source: '',
      caseFilesAvailable: filesAvailable, currentRevisionId: current.id, currentRevision: current, revisions: [historical, current],
    }
    else if (path.endsWith('/result')) data = current
    else if (path === '/problems/grid-fixture') data = { slug: 'grid-fixture', currentRevision: { branches: [], languages: [{ language: 'cpp', version: '20' }] } }
    else if (path.endsWith('/previews')) {
      previewRequests.push(path)
      const isCurrent = path.includes(`/revisions/${current.id}/`)
      if (isCurrent && delayCurrentPreview) {
        delayCurrentPreview = false
        await new Promise(resolve => setTimeout(resolve, 400))
      }
      const prefix = isCurrent ? 'CURRENT' : 'HISTORICAL'
      data = { artifacts: {
        input: { status: 'ready', preview: `${prefix} INPUT`, bytes: 3000, truncated: true },
        output: { status: 'ready', preview: 'O'.repeat(1024), bytes: 2048, truncated: true },
        answer: { status: 'ready', preview: `${prefix} ANSWER`, bytes: 1200, truncated: true },
        checkerOutput: { status: 'ready', preview: 'Checker recorded output', bytes: 300, truncated: false },
      } }
    }
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data }) })
  })

  const page = await context.newPage()
  page.setDefaultTimeout(12000)
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.goto(`${base}/submissions/${submissionId}`)
  const tiles = page.locator('.case-tile')
  await tiles.first().waitFor()
  assert.equal(await tiles.count(), 2, 'the skipped testcase is hidden in grid view')
  assert.deepEqual(await tiles.evaluateAll(nodes => nodes.map(node => node.dataset.caseNo)), ['1', '5'], 'case numbers retain their server values')
  assert.match(await page.locator('.case-group-head').innerText(), /75\s*\/\s*100\s*pts/, 'the server subtask score survives skipped-case hiding')
  await tiles.nth(0).locator('.verdict--accepted').waitFor()
  await tiles.nth(1).locator('.verdict--wrong').waitFor()
  const viewButton = page.locator('.case-view-button')
  assert.equal(await viewButton.count(), 1, 'the view toggle uses one icon button')
  assert.equal(await viewButton.getAttribute('aria-label'), '列表视图', 'the icon announces the target view')
  assert.equal(await viewButton.getAttribute('aria-pressed'), 'true', 'grid is the default view')

  const beforeHover = previewRequests.length
  await tiles.nth(0).hover()
  assert.equal(await tiles.nth(0).getAttribute('title'), directChecker, 'checker message stays a plain text tooltip')
  assert.equal(await page.evaluate(() => window.badMarkup), undefined, 'tooltip text does not create markup')
  assert.equal(previewRequests.length, beforeHover, 'hover does not request artifact previews')
  await tiles.nth(1).hover()
  assert.equal((await tiles.nth(1).getAttribute('title')).length, 1024, 'artifact fallback tooltips are bounded')
  assert.equal(previewRequests.length, beforeHover, 'fallback tooltip does not request a preview')

  await tiles.nth(0).click()
  const modal = page.getByRole('dialog', { name: '测试点 #1 详情' })
  await modal.waitFor()
  await modal.getByText('CURRENT INPUT', { exact: true }).waitFor()
  assert.equal(previewRequests.length, beforeHover + 1, 'opening a case lazily makes one preview request')
  assert.equal((await modal.locator('.case-artifact-preview').nth(1).innerText()).length, 1024, 'artifact preview stays within 1 KiB')
  assert.equal(await modal.locator('.case-artifact').count(), 4, 'the detail modal renders only delivered artifacts')
  assert.equal(await page.locator('.case-message').count(), 0, 'checker text is not repeated as HTML or a generic message')
  const closeButton = modal.getByRole('button', { name: '关闭测试点详情', exact: true })
  await closeButton.focus()
  await page.keyboard.press('Shift+Tab')
  assert.equal(await modal.evaluate(element => element.contains(document.activeElement)), true, 'Shift+Tab remains within the native modal')
  await page.keyboard.press('Tab')
  assert.equal(await modal.evaluate(element => element.contains(document.activeElement)), true, 'Tab remains within the native modal')
  await closeButton.click()
  await page.waitForFunction(() => !document.querySelector('.case-modal'))
  await tiles.nth(0).focus()
  await page.keyboard.press('Enter')
  await modal.waitFor()
  await page.keyboard.press('Escape')
  await page.waitForFunction(() => !document.querySelector('.case-modal'))
  assert.equal(await tiles.nth(0).evaluate(element => document.activeElement === element), true, 'keyboard close restores tile focus')
  await page.keyboard.press('Space')
  await modal.waitFor()
  await modal.getByRole('button', { name: '关闭测试点详情', exact: true }).click()
  await page.waitForFunction(() => !document.querySelector('.case-modal'))
  assert.equal(previewRequests.length, beforeHover + 1, 'reopening a cached detail does not repeat the preview request')

  await tiles.nth(0).click()
  await modal.waitFor()
  const modalBounds = await modal.boundingBox()
  await page.mouse.click(modalBounds.x + 2, modalBounds.y + 2)
  assert.equal(await page.locator('.case-modal[open]').count(), 1, 'clicking panel padding keeps the modal open')
  await page.mouse.click(6, 6)
  await page.waitForFunction(() => !document.querySelector('.case-modal'))

  await viewButton.focus()
  await page.keyboard.press('Enter')
  assert.equal(await viewButton.getAttribute('aria-label'), '方格视图', 'view toggle is keyboard operable')
  assert.equal(await viewButton.getAttribute('aria-pressed'), 'false')
  assert.equal(await page.locator('.case-row').count(), 3, 'list view retains skipped cases')
  assert.deepEqual(await page.locator('.case-no').allTextContents(), ['#1', '#2', '#5'])
  await page.reload()
  assert.equal(await page.locator('.case-view-button').getAttribute('aria-label'), '方格视图', 'view preference persists locally')
  assert.equal(await viewButton.getAttribute('aria-pressed'), 'false')
  await viewButton.click()
  assert.equal(await viewButton.getAttribute('aria-label'), '列表视图')
  assert.equal(await viewButton.getAttribute('aria-pressed'), 'true')
  assert.equal(await page.locator('.case-modal[open]').count(), 0)
  await page.screenshot({ path: '/tmp/hsoj-submission-cases-dark.png', fullPage: true })
  await page.getByRole('button', { name: '切换明暗主题', exact: true }).click()
  await page.waitForFunction(() => document.documentElement.dataset.theme === 'light')
  assert.equal(await page.locator('.case-modal[open]').count(), 0)
  await page.waitForTimeout(350)
  await page.screenshot({ path: '/tmp/hsoj-submission-cases-light.png', fullPage: true })
  await page.setViewportSize({ width: 390, height: 844 })
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'grid fits a mobile viewport')
  await page.screenshot({ path: '/tmp/hsoj-submission-cases-mobile.png', fullPage: true })

  // A late current-revision response must not populate the historical detail.
  await page.setViewportSize({ width: 1360, height: 920 })
  delayCurrentPreview = true
  const slowPreviewStarted = page.waitForRequest(request =>
    request.url().includes(`/revisions/${current.id}/`) && request.url().endsWith('/previews'),
  )
  await page.locator('.case-tile[data-case-no="1"]').click()
  await slowPreviewStarted
  await page.getByRole('dialog').getByRole('button', { name: '关闭测试点详情', exact: true }).click()
  await page.locator('.submission-tabs button').nth(2).click()
  const revisions = page.locator('.submission-revision-grid.revision-row')
  await revisions.first().click()
  await page.locator('.case-tile[data-case-no="1"]').waitFor()
  await page.waitForTimeout(500)
  await page.locator('.case-tile[data-case-no="1"]').click()
  const historicalModal = page.getByRole('dialog', { name: '测试点 #1 详情' })
  await historicalModal.getByText('HISTORICAL INPUT', { exact: true }).waitFor()
  assert.equal(await historicalModal.getByText('CURRENT INPUT', { exact: true }).count(), 0, 'stale revision previews cannot leak into the new dialog')
  assert(previewRequests.at(-1).includes(`/revisions/${historical.id}/`), 'history preview uses its pinned revision')
  assert.equal(await historicalModal.locator('.case-artifact').nth(0).locator('button').count(), 0, 'historical input cannot be downloaded')
  assert.equal(await historicalModal.locator('.case-artifact').nth(2).locator('button').count(), 0, 'historical answer cannot be downloaded')
  assert.equal(await historicalModal.locator('.case-artifact').nth(1).locator('button').count(), 1, 'historical contestant output remains downloadable')
  await historicalModal.getByRole('button', { name: '关闭测试点详情', exact: true }).click()

  filesAvailable = false
  await page.reload()
  const restrictedTile = page.locator('.case-tile[data-case-no="1"]')
  await restrictedTile.waitFor()
  assert.equal(await restrictedTile.isDisabled(), true)
  assert.equal(await restrictedTile.getAttribute('title'), null, 'restricted tiles reveal no checker detail in hover text')
  const beforeRestrictedToggle = previewRequests.length
  await viewButton.click()
  await viewButton.click()
  await restrictedTile.hover()
  assert.equal(previewRequests.length, beforeRestrictedToggle, 'restricted views never request files')
  assert.equal(await page.locator('.case-modal[open]').count(), 0)
  assert.deepEqual(errors, [])
  console.log('PASS: default grid, verdict colors, skipped grouping, safe hover, lazy details, revision isolation, history downloads and restricted files')
  await context.close()
} finally { await browser.close() }
