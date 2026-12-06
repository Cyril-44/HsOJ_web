// Judge-mode guidance appears beside the title, on hover, focus and touch.
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
const base = process.env.SMOKE_URL
assert(base)
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const actor = { id: id(1), email: 'reader@example.com', displayName: 'Reader', role: 'user', isActive: true, preferredLocale: 'zh-CN' }
const token = `header.${Buffer.from(JSON.stringify({ sub: actor.id, exp: 1999999999 })).toString('base64url')}.signature`
const bank = { id: id(2), displayName: 'Main', kind: 'local' }
let type = 'traditional', config = {}, sidebarSubmissions = [], heldScores
let extraBranches = []
let problemPermissions = { edit: false, assignPermissions: false }
const discussionQueries = []
let translationListRequests = 0, translationPosts = [], translationTaskStatus = 'pending', detailRequests = 0
const browser = await chromium.launch({ headless: true })
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
  await context.addInitScript(token => { localStorage.setItem('oj.accessToken', token); localStorage.setItem('oj.locale', 'zh-CN'); localStorage.setItem('oj.theme', 'dark') }, token)
  await context.route(/\/api\//, async route => {
    const url = new URL(route.request().url())
    if (!url.pathname.startsWith('/api/')) return route.continue()
    const path = url.pathname.slice(4)
    let data = { items: [] }
    if (path === '/auth/me') data = actor
    else if (path === '/auth/recaptcha-policy') data = { revision: { revisionNo: 1, enabled: { fixture: false } }, catalog: [{ operationId: 'fixture', family: 'read', method: 'GET', path: '/problems/{slug}', captcha: { version: 3, action: 'read', defaultEnabled: false, availability: 'enabled' } }], groups: ['read'], deploymentEnabled: false }
    else if (path === '/auth/refresh') data = { user: actor, accessToken: token }
    else if (path === '/domains/0') data = { id: '0', name: 'HsOJ', kind: 'root' }
    else if (path === '/domains/0/me') data = { domainId: '0', userId: actor.id, role: 'member', allowPermissions: ['discussion.create'], denyPermissions: [] }
    else if (path === '/problems/info-fixture/translation-tasks') {
      translationListRequests++
      data = { items: translationPosts.length ? [{ id: id(80), problemSlug: 'info-fixture', sourceBranch: 'Custom', targetLocale: 'en-US', actor: actor.id, status: translationTaskStatus, queuePosition: translationTaskStatus === 'pending' ? 2 : 0, createdAt: new Date().toISOString() }] : [] }
    }
    else if (path === '/problems/info-fixture/translate' && route.request().method() === 'POST') {
      translationPosts.push(route.request().postDataJSON())
      data = { id: id(80), problemSlug: 'info-fixture', sourceBranch: 'Custom', targetLocale: 'en-US', actor: actor.id, status: 'pending', queuePosition: 2, createdAt: new Date().toISOString() }
    }
    else if (path === '/discussions') {
      discussionQueries.push(url.searchParams.get('q'))
      data = { items: [], total: 0, page: 1, pageSize: 20 }
    }
    else if (path === '/submissions') {
      assert.equal(url.searchParams.get('problemSlug'),'info-fixture')
      assert(['mine', 'public'].includes(url.searchParams.get('scope')))
      if (url.searchParams.get('scope') === 'mine' && heldScores) { const gate=heldScores;heldScores=undefined;gate.started();await gate.wait }
      data={items:sidebarSubmissions,total:sidebarSubmissions.length,page:1,pageSize:20}
    }
    else if (path === '/problems/info-fixture') {
      detailRequests++
      data = {
      id: id(3), slug: 'info-fixture', bankId: bank.id, bank, ownerId: id(4), difficulty: 3, stats: { submissionCount: 12, acceptedCount: 9 }, currentRevisionId: id(5), permissions: problemPermissions, tags: [], grants: [],
      currentRevision: { id: id(5), revisionNo: 1, typeCode: type, typeConfig: config, state: 'active', visibility: 'public', timeLimitMs: 1000, memoryLimitKb: 262144, branches: [{ branch: 'Default', language: 'zh-CN', title: 'Judge guidance fixture', statementMode: 'markdown', statement: 'Statement body remains readable' }, ...extraBranches, ...(translationTaskStatus === 'done' && translationPosts.length ? [{ branch: 'AI translated', language: 'en-US', title: 'AI translated fixture', statementMode: 'markdown', statement: 'Translated body' }] : [])] },
      }
    }
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ data }) })
  })
  const page = await context.newPage(), errors = []
  page.setDefaultTimeout(10000)
  page.on('pageerror', error => errors.push(error.message))
  page.on('console', message => { if (message.type()==='error') errors.push(message.text()) })
  const openPage = async () => { await page.goto(`${base}/problems/info-fixture`); await page.locator('.problem-title').waitFor() }
  await openPage()
  assert.equal(await page.locator('.side-action--submissions').count(), 0, 'top Submissions action button is removed')
  assert.deepEqual(await page.locator('.problem-header-metrics dt').allInnerTexts(), ['时间限制', '内存限制', '难度', '通过率'])
  assert.deepEqual(await page.locator('.problem-header-metrics dd').allInnerTexts(), ['1.00s', '256.00MB', '3', '75%'])
  assert.equal(await page.locator('.side-action--translate').count(), 0, 'translation is hidden from users without edit permission')
  assert.equal(await page.locator('.judge-info-trigger').count(), 0)
  for (const mode of ['interactive', 'communication']) {
    type = mode
    config = mode === 'communication' ? { communication: { mode: 'dual_source' } } : {}
    await openPage()
    const trigger = page.locator('.problem-title .judge-info-trigger')
    assert(await trigger.isVisible())
    assert.equal(await page.locator('.problem-detail-main .judge-notice').count(), 0)
    const bounds = await trigger.boundingBox(), title = await page.locator('.problem-title-text').boundingBox()
    assert(bounds.x + bounds.width <= title.x, 'info icon must precede the title')
    await trigger.hover()
    await page.locator('.judge-info-content').waitFor()
    assert.equal(await trigger.getAttribute('aria-expanded'), 'true')
    const description = await trigger.getAttribute('aria-describedby')
    assert(description && await page.locator(`[id="${description}"]`).isVisible())
    if (mode === 'communication') assert.equal(await page.locator('.judge-info-content p').count(), 2)
    await page.mouse.move(0, 0)
    await trigger.focus()
    await page.locator('.judge-info-content').waitFor()
    await page.keyboard.press('Escape')
    await page.locator('.judge-info-content').waitFor({ state: 'hidden' })
  }
  await page.getByRole('button', { name: '切换明暗主题', exact: true }).click()
  await page.setViewportSize({ width: 390, height: 844 })
  await page.locator('.judge-info-trigger').click()
  await page.locator('.judge-info-content').waitFor()
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  const popup = await page.locator('.judge-info-content').boundingBox()
  assert(popup.x >= 0 && popup.x + popup.width <= 390)
  await page.screenshot({ path: '/tmp/hsoj-problem-info-mobile.png', fullPage: true })
  type = 'traditional'
  config = { fileIO: { input: 'task.in', output: 'task.out' } }
  for (const theme of ['light', 'dark']) {
    await page.evaluate(theme => localStorage.setItem('oj.theme', theme), theme)
    await page.setViewportSize({ width: 1440, height: 1000 })
    await openPage()
    const trigger = page.getByRole('button', { name: '本题使用文件 IO', exact: true })
    assert(await trigger.isVisible())
    assert.equal(await page.locator('.judge-info-trigger:not(.fileio-info-trigger)').count(), 0)
    const icon = await trigger.boundingBox(), title = await page.locator('.problem-title-text').boundingBox()
    assert(icon.x + icon.width <= title.x, 'file IO badge must precede the title')
    await trigger.hover()
    const tooltip = page.locator('.fileio-info-content')
    await tooltip.waitFor()
    assert.deepEqual(await tooltip.locator('code').allTextContents(), ['task.in', 'task.out'])
    assert.match(await tooltip.innerText(), /程序必须从指定文件读取输入/)
    await page.mouse.move(0, 0)
    await trigger.focus()
    await tooltip.waitFor()
    await page.keyboard.press('Escape')
    await tooltip.waitFor({ state: 'hidden' })
    await page.screenshot({ path: `/tmp/hsoj-fileio-${theme}.png`, fullPage: true })
  }
  config = { ...config, wrap: { prepend: true } }
  await page.setViewportSize({ width: 390, height: 844 })
  await openPage()
  assert.equal(await page.locator('.problem-title .judge-info-trigger').count(), 2, 'file IO and compile hints coexist')
  await page.locator('.fileio-info-trigger').click()
  await page.locator('.fileio-info-content').waitFor()
  assert.deepEqual(await page.locator('.fileio-info-content code').allTextContents(), ['task.in', 'task.out'])
  const fileIOPopup = await page.locator('.fileio-info-content').boundingBox()
  assert(fileIOPopup.x >= 0 && fileIOPopup.x + fileIOPopup.width <= 390)
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await page.locator('.problem-title-text').click()
  await page.locator('.fileio-info-content').waitFor({ state: 'hidden' })
  await page.screenshot({ path: '/tmp/hsoj-fileio-mobile.png', fullPage: true })
  config = {}
  await openPage()
  assert.equal(await page.locator('.fileio-info-trigger').count(), 0, 'ordinary stdin/stdout problems have no file IO badge')
  const discussionAction = page.locator('.side-action--discussion')
  assert.equal(await discussionAction.count(), 1)
  const discussionMask = await discussionAction.evaluate(element => getComputedStyle(element, '::before').maskImage)
  assert.match(discussionMask, /^url\("?data:image\/svg\+xml/)

  // A normal problem detail links to same-domain discussions with the slug filter.
  await page.getByRole('link', { name: '讨论区', exact: true }).click()
  await page.waitForURL(url => url.pathname.endsWith('/discussions') && url.searchParams.get('problem') === 'info-fixture')
  assert.equal(discussionQueries.at(-1), '【info-fixture】')
  await page.getByRole('link', { name: '发布新讨论', exact: true }).click()
  await page.waitForURL(url => url.pathname.endsWith('/discussions/new') && url.searchParams.get('problem') === 'info-fixture')
  await page.locator('input[maxlength="200"]').waitFor()
  assert.equal(await page.locator('input[maxlength="200"]').inputValue(), '【info-fixture】 ')
  await page.getByRole('link', { name: 'Judge guidance fixture', exact: true }).waitFor()

  console.log('Problem sidebar: delayed sealed scores preserve the statement and remain undisclosed')
  const item=(number,revision,extra={})=>({id:id(100+number),userId:actor.id,problemSlug:'info-fixture',currentRevision:revision,...extra})
  const full=(score,maxScore=100)=>({status:'done',verdictCode:'accepted',score,maxScore})
  const sealed=item(1,{status:'running',resultVisibility:'compile_only',compilationStatus:'succeeded'},{resultVisibility:'compile_only'})
  sidebarSubmissions=[sealed,item(2,full(100))]
  let releaseScores
  const started=new Promise(resolve=>{heldScores={started:resolve,wait:new Promise(release=>{releaseScores=release})}})
  await openPage();await started
  const statement=page.getByText('Statement body remains readable',{exact:true})
  await statement.waitFor({ state: 'visible' })
  assert(await statement.isVisible(),'statement loads before sidebar results')
  const scoresReady=page.waitForResponse(response=>new URL(response.url()).pathname==='/api/submissions')
  releaseScores();await (await scoresReady).finished()
  const field=label=>page.locator('.side-info-list > div').filter({has:page.getByText(label,{exact:true})}).locator('dd')
  const best=field('我的最高分'),submissionsField=field('提交次数')
  assert.deepEqual(await page.locator('.side-info-list dt').allInnerTexts(), ['最后修改', '提交次数', '我的最高分'])
  assert.equal(await field('最近得分').count(), 0, 'myLatest is removed from Problem info')
  await page.waitForFunction(()=>[...document.querySelectorAll('.side-info-list > div')].find(row=>row.querySelector('dt')?.textContent==='我的最高分')?.querySelector('dd')?.textContent.includes('100'))
  assert.match(await best.innerText(),/^100\s*\/ 100$/)
  assert.equal((await submissionsField.innerText()).trim(), '12')
  assert(await statement.isVisible(),'sealed sidebar responses must not remove the page')
  const cases=[
    {items:[sealed],best:'—'},
    {items:[item(3,full(999),{resultVisibility:'compile_only'}),item(4,full(33.335))],best:'33.34 / 100'},
    {items:[item(5,{...full(999),resultVisibility:'compile_only'}),item(6,full(0,0))],best:'0 / 0'},
    {items:[item(7,{status:'running'}),item(8,full(20))],best:'20 / 100'},
    {items:[item(9,{...full(0),verdictCode:'compile_error'}),item(10,full(80))],best:'80 / 100'},
    {items:[item(11,full(33.5))],best:'33.5 / 100'},
  ]
  const scoreText=async node=>(await node.innerText()).replace(/\s+/g,' ').trim()
  for (const test of cases) {
    sidebarSubmissions=test.items
    const ready=page.waitForResponse(response=>new URL(response.url()).pathname==='/api/submissions')
    await openPage();await (await ready).finished()
    await statement.waitFor({ state: 'visible' })
    await page.waitForFunction(expected=>{
      const value=label=>[...document.querySelectorAll('.side-info-list > div')].find(row=>row.querySelector('dt')?.textContent===label)?.querySelector('dd')?.textContent.replace(/\s+/g,' ').trim()
      return value('我的最高分')===expected.best
    },{best:test.best})
    assert.equal(await scoreText(best),test.best)
  }
  await submissionsField.getByRole('link').click()
  await page.waitForURL(url => url.pathname.endsWith('/problems/info-fixture/submissions') && !url.searchParams.has('scope'))
  await openPage()
  await best.getByRole('link').click()
  await page.waitForURL(url => url.pathname.endsWith('/problems/info-fixture/submissions') && url.searchParams.get('scope') === 'mine')
  const codeSamples = ['#include <iostream>\nint main() { std::cout << "<tag>&中文"; }\n', '<script>window.codeExecuted = true</script>\n' + 'long-code-'.repeat(300) + '\n', 'indented code\n  keeps spaces\n']
  extraBranches = [{ branch: 'Copy', language: 'en-US', title: 'Copy fixture', statementMode: 'markdown', statement: ['Inline `code` has no button.', '```cpp\n' + codeSamples[0] + '```', '```unknown-language\n' + codeSamples[1] + '```', '    indented code\n      keeps spaces'].join('\n\n') }]
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.setViewportSize({width:1440,height:1000})
  await openPage()
  await page.locator('.branch-select').selectOption('Copy')
  const blocks = page.locator('.markdown-code-block')
  await blocks.nth(2).getByRole('button', {name:'复制代码',exact:true}).waitFor()
  assert.equal(await blocks.count(),3,'only block code receives copy controls')
  for(let index=0;index<codeSamples.length;index++) {
    const block=blocks.nth(index)
    assert.equal(await block.locator('pre > code').textContent(),codeSamples[index])
    await block.getByRole('button',{name:'复制代码',exact:true}).click()
    assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),codeSamples[index],'copy must retain complete text, Unicode, indentation and final newline')
    await block.getByText('已复制',{exact:true}).waitFor()
  }
  assert.equal(await page.evaluate(()=>window.codeExecuted),undefined)
  await page.screenshot({path:'/tmp/hsoj-markdown-copy-desktop.png',fullPage:true})
  // Reopening the branch replaces its content and resets feedback without duplicate controls.
  await page.locator('.branch-select').selectOption('Default')
  await page.getByText('Statement body remains readable',{exact:true}).waitFor()
  assert.equal(await page.locator('.code-copy-button').count(),0)
  await page.locator('.branch-select').selectOption('Copy')
  await blocks.nth(2).getByRole('button',{name:'复制代码',exact:true}).waitFor()
  assert.equal(await blocks.count(),3)
  assert.equal(await page.getByText('已复制',{exact:true}).count(),0)
  // Exercise the existing non-secure-context clipboard fallback with the real browser selection.
  await page.evaluate(()=>{window.originalClipboard=navigator.clipboard;Object.defineProperty(navigator,'clipboard',{configurable:true,value:undefined})})
  await blocks.nth(0).getByRole('button',{name:'复制代码',exact:true}).focus()
  await page.keyboard.press('Enter')
  assert.equal(await page.evaluate(()=>window.originalClipboard.readText()),codeSamples[0])
  await page.setViewportSize({width:390,height:844})
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'long code must scroll inside its own block')
  await blocks.nth(1).locator('pre').evaluate(element=>{element.scrollLeft=element.scrollWidth})
  const bounds=await blocks.nth(1).boundingBox(),button=await blocks.nth(1).getByRole('button',{name:'复制代码',exact:true}).boundingBox()
  assert(button.x>=bounds.x&&button.x+button.width<=bounds.x+bounds.width,'copy control must stay at the upper right while code scrolls')
  await page.screenshot({path:'/tmp/hsoj-markdown-copy-mobile.png',fullPage:true})

  // Side actions: fork button displays fork icon and copy-markdown exports title as H1 and section headings as H2.
  const extractHeadingsOutsideFences = (markdown) => {
    const headings = []
    let activeFence = ''
    for (const line of markdown.split('\n')) {
      const fenceMatch = line.match(/^(`{3,})/)
      if (fenceMatch) {
        if (!activeFence) activeFence = fenceMatch[1]
        else if (line.trim() === activeFence) activeFence = ''
        continue
      }
      if (!activeFence && /^#{1,6}\s/.test(line)) headings.push(line)
    }
    return headings
  }
  problemPermissions = { edit: true, assignPermissions: false }
  extraBranches = [
    {
      branch: 'Standard',
      language: 'zh-CN',
      title: '标准题面',
      statementMode: 'standard',
      statement: '给定两个整数 $a, b$。',
      inputSpec: '一行两个整数。',
      outputSpec: '输出它们的和。',
      samples: [
        { input: '1 2\n', output: '3\n' },
        { input: '10 20\n', output: '30\n', explanation: '两数之和为 $30$。' },
      ],
      constraints: '$1 \\le a, b \\le 10^9$',
    },
    {
      branch: 'Custom',
      language: 'zh-CN',
      title: '自定义题面',
      statementMode: 'custom',
      sections: [
        { type: 'markdown', title: '背景介绍', markdown: '自定义正文内容。' },
        { type: 'pdf', title: 'PDF 附件', pdfFileId: '' },
        { type: 'sample', sample: { input: 'foo\n', output: 'bar\n', explanation: '自定义解释。' } },
      ],
    },
    {
      branch: 'PdfOnly',
      language: 'zh-CN',
      title: '纯 PDF 题面',
      statementMode: 'pdf',
      pdfFileId: '',
    },
  ]
  sidebarSubmissions = []
  await page.setViewportSize({ width: 1440, height: 1000 })
  await openPage()
  assert.equal(await page.locator('.side-action--fork').count(), 0, 'Clone problem moved to edit page only')
  const translateButton = page.locator('.side-action--translate').first()
  await translateButton.waitFor()
  assert.equal(await page.locator('.side-action--translate').count(), 1, 'one translation action opens the translation modal')
  const displayedBranchBeforeModal = await page.locator('.branch-select').inputValue()
  const beforeOpenRequests = translationListRequests
  await translateButton.click()
  await page.getByRole('dialog').waitFor()
  assert.equal(translationListRequests, beforeOpenRequests + 1, 'task list loads when modal opens')
  await page.locator('.translation-field select').nth(0).selectOption('Custom')
  await page.locator('.translation-field select').nth(1).selectOption('en-US')
  await page.getByRole('button', { name: '加入翻译队列' }).click()
  await page.waitForFunction(() => document.querySelector('.translation-task-list')?.textContent?.includes('排队中'))
  assert.deepEqual(translationPosts.at(-1), { targetLocale: 'en-US', sourceBranch: 'Custom' })
  assert.equal(await page.locator('.branch-select').inputValue(), displayedBranchBeforeModal, 'modal source selection does not change the displayed branch')
  translationTaskStatus = 'running'
  await page.waitForFunction(() => document.querySelector('.translation-task-list')?.textContent?.includes('执行中'), null, { timeout: 5000 })
  await page.keyboard.press('Escape')
  await page.getByRole('dialog').waitFor({ state: 'hidden' })
  assert.equal(await translateButton.evaluate((element) => document.activeElement === element), true, 'Escape closes the native dialog and restores focus')
  const closedCount = translationListRequests
  await page.waitForTimeout(2200)
  assert.equal(translationListRequests, closedCount, 'task polling stops when modal closes')
  const detailsBeforeReopen = detailRequests
  translationTaskStatus = 'done'
  await translateButton.click()
  await page.getByRole('dialog').waitFor()
  await page.locator('.branch-select option[value="AI translated"]').waitFor({ state: 'attached' })
  assert(detailRequests > detailsBeforeReopen, 'reopening after completion reloads the draft detail')
  assert.equal(await page.locator('.branch-select').inputValue(), displayedBranchBeforeModal, 'refresh preserves the selected branch')
  await page.keyboard.press('Escape')
  await page.getByRole('dialog').waitFor({ state: 'hidden' })

  assert.equal(await page.locator('.side-action--copy-markdown').count(), 0, 'Copy Markdown moved out of sidebar')
  const copyMarkdownButton = page.locator('.statement-copy-markdown')
  const branchSelect = page.locator('.branch-select')
  await branchSelect.selectOption('Standard')
  await copyMarkdownButton.waitFor()
  assert.equal((await copyMarkdownButton.innerText()).trim(), '复制 Markdown')
  const copyBox = await copyMarkdownButton.boundingBox()
  const branchBox = await branchSelect.boundingBox()
  assert(copyBox && branchBox && copyBox.x + copyBox.width <= branchBox.x, 'Copy Markdown must sit to the left of branch selector')
  await page.screenshot({ path: '/tmp/hsoj-side-actions-dark.png' })
  await copyMarkdownButton.click()
  const standardMarkdown = await page.evaluate(() => navigator.clipboard.readText())
  assert.equal(standardMarkdown, [
    '# 标准题面',
    '## 题面\n\n给定两个整数 $a, b$。',
    '## 输入说明\n\n一行两个整数。',
    '## 输出说明\n\n输出它们的和。',
    '## 样例输入 1\n\n```\n1 2\n```',
    '## 样例输出 1\n\n```\n3\n```',
    '## 样例输入 2\n\n```\n10 20\n```',
    '## 样例输出 2\n\n```\n30\n```',
    '两数之和为 $30$。',
    '## 约定\n\n$1 \\le a, b \\le 10^9$',
  ].join('\n\n'))
  const standardHeadings = extractHeadingsOutsideFences(standardMarkdown)
  assert.equal(standardHeadings[0], '# 标准题面')
  assert(standardHeadings.slice(1).every((line) => line.startsWith('## ')))
  assert.equal((await copyMarkdownButton.innerText()).trim(), '已复制')
  assert(await copyMarkdownButton.evaluate((element) => element.classList.contains('is-copied')))

  await page.locator('.branch-select').selectOption('Custom')
  assert.equal((await copyMarkdownButton.innerText()).trim(), '复制 Markdown', 'branch switch resets copied state')
  assert(!(await copyMarkdownButton.evaluate((element) => element.classList.contains('is-copied'))))
  await copyMarkdownButton.click()
  const customMarkdown = await page.evaluate(() => navigator.clipboard.readText())
  assert.equal(customMarkdown, [
    '# 自定义题面',
    '## 背景介绍\n\n自定义正文内容。',
    '## 样例输入\n\n```\nfoo\n```',
    '## 样例输出\n\n```\nbar\n```',
    '自定义解释。',
  ].join('\n\n'))
  const customHeadings = extractHeadingsOutsideFences(customMarkdown)
  assert.equal(customHeadings[0], '# 自定义题面')
  assert(customHeadings.slice(1).every((line) => line.startsWith('## ')))

  await page.locator('.branch-select').selectOption('PdfOnly')
  assert.equal(await copyMarkdownButton.count(), 0, 'PDF-only branches hide copy-markdown action')

  await page.locator('.branch-select').selectOption('Standard')
  await page.getByRole('button', { name: '切换明暗主题', exact: true }).click()
  await page.waitForFunction(() => document.documentElement.dataset.theme === 'light')
  await page.evaluate(() => Promise.allSettled(document.getAnimations({ subtree: true }).map((animation) => animation.finished)))
  await page.waitForFunction(() => getComputedStyle(document.querySelector('.app-shell')).backgroundColor === 'rgb(249, 250, 251)')
  assert.equal(
    await translateButton.evaluate((element) => getComputedStyle(element).color),
    await discussionAction.evaluate((element) => getComputedStyle(element).color),
    'button and link side actions must share foreground color in light theme',
  )
  await page.screenshot({ path: '/tmp/hsoj-side-actions-light.png' })
  await page.setViewportSize({ width: 390, height: 844 })
  await copyMarkdownButton.scrollIntoViewIfNeeded()
  await page.screenshot({ path: '/tmp/hsoj-side-actions-mobile-light.png' })
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))

  assert.deepEqual(errors, [])
  console.log('Judge info: title-leading icon for interactive/communication guidance; file IO filenames and independent amber badge; no plain traditional icon; hover, keyboard, Escape, touch, themes and narrow screens')
} finally { await browser.close() }
