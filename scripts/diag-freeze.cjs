/* 诊断脚本：复现「楼层加载中卡死」与「提交详情卡死」，收集 console 错误 */
const { chromium } = require('playwright')

const BASE = 'http://localhost:5174'

async function newDiagSession(browser, name) {
  const page = await browser.newPage()
  const logs = []
  page.on('console', (m) => {
    const t = m.type()
    if (t === 'error' || t === 'warning') logs.push(`[${t}] ${m.text().slice(0, 400)}`)
  })
  page.on('pageerror', (e) => logs.push(`[pageerror] ${String(e).slice(0, 600)}`))
  page.on('requestfailed', (r) =>
    logs.push(`[requestfailed] ${r.method()} ${r.url().slice(0, 120)} :: ${r.failure()?.errorText}`),
  )
  console.log(`\n===== ${name} =====`)
  return { page, logs }
}

async function isFrozen(page) {
  // 主线程若被同步死循环占用，evaluate 永不返回
  return Promise.race([
    page.evaluate(() => document.hidden !== undefined).then(() => false),
    new Promise((resolve) => setTimeout(() => resolve(true), 3000)),
  ])
}

;(async () => {
  const browser = await chromium.launch()

  // 登录 probe3
  const { page, logs } = await newDiagSession(browser, 'LOGIN')
  await page.goto(`${BASE}/login`, { waitUntil: 'domcontentloaded' })
  await page.fill('input[type="email"]', 'probe3@hsoj.local')
  await page.fill('input[type="password"]', 'probe3-passw0rd')
  await page.click('button[type="submit"]')
  await page.waitForURL('**/problems', { timeout: 8000 }).catch(() => {})
  console.log('after login url:', page.url())
  await page.context().cookies().then((c) => {
    localStorage // noop
  }).catch(() => {})
  // 保住登录态（storageState）
  const state = await page.context().storageState()
  await page.context().close()

  const ctx = await browser.newContext({ storageState: state })
  const d = await newDiagSession(browser, 'DISCUSSION-DETAIL')
  const p1 = await ctx.newPage()
  p1.on('console', (m) => {
    const t = m.type()
    if (t === 'error' || t === 'warning') d.logs.push(`[${t}] ${m.text().slice(0, 400)}`)
  })
  p1.on('pageerror', (e) => d.logs.push(`[pageerror] ${String(e).slice(0, 600)}`))

  await p1.goto(`${BASE}/discussions`, { waitUntil: 'domcontentloaded' })
  await p1.waitForTimeout(1500)
  console.log('discussions url:', p1.url())

  // 点进第一个讨论
  const firstThread = p1.locator('.discussion-row').first()
  const hasThread = (await firstThread.count()) > 0
  console.log('has threads:', hasThread)
  if (hasThread) {
    await firstThread.click()
    await p1.waitForTimeout(2500)
    console.log('detail url:', p1.url())
    console.log('frozen?', await isFrozen(p1))
    const bodyText = await p1.evaluate(() => document.body.innerText.slice(0, 800))
    console.log('---- body snapshot ----')
    console.log(bodyText)
  }
  console.log('---- console logs (discussion) ----')
  console.log(d.logs.slice(0, 30).join('\n') || '(none)')

  // 提交记录列表 + 详情
  const s = { logs: [] }
  const p2 = await ctx.newPage()
  p2.on('console', (m) => {
    const t = m.type()
    if (t === 'error' || t === 'warning') s.logs.push(`[${t}] ${m.text().slice(0, 400)}`)
  })
  p2.on('pageerror', (e) => s.logs.push(`[pageerror] ${String(e).slice(0, 600)}`))
  await p2.goto(`${BASE}/submissions`, { waitUntil: 'domcontentloaded' })
  await p2.waitForTimeout(1500)
  console.log('\n===== SUBMISSIONS LIST =====')
  console.log('frozen?', await isFrozen(p2))
  const listText = await p2.evaluate(() => document.body.innerText.slice(0, 500))
  console.log(listText)

  const firstSub = p2.locator('.data-row[href^="/submissions/"]').first()
  if ((await firstSub.count()) > 0) {
    await firstSub.click()
    await p2.waitForTimeout(2500)
    console.log('\n===== SUBMISSION DETAIL =====')
    console.log('detail url:', p2.url())
    console.log('frozen?', await isFrozen(p2))
    const subText = await p2.evaluate(() => document.body.innerText.slice(0, 800))
    console.log(subText)
  }
  console.log('---- console logs (submissions) ----')
  console.log(s.logs.slice(0, 30).join('\n') || '(none)')

  await browser.close()
})().catch((e) => {
  console.error('SCRIPT ERROR', e)
  process.exit(1)
})
