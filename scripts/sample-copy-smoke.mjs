// Sample copy-button acceptance: renders StatementSample, clicks the copy
// buttons next to the titles, verifies clipboard contents + toast; also
// exercises the execCommand fallback used on non-secure (http LAN) origins.
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { writeFile, rm } from 'node:fs/promises'

const browser = await chromium.launch({ headless: true })
try {
  const ctx = await browser.newContext({
    viewport: { width: 1200, height: 800 },
    permissions: ['clipboard-read', 'clipboard-write'],
  })
  const page = await ctx.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.addInitScript(() => {
    localStorage.setItem('oj.locale', 'zh-CN')
    // headless 下真实剪贴板不可靠：stub 记录 writeText 内容用于断言。
    window.__copied = []
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: (text) => { window.__copied.push(String(text)); return Promise.resolve() },
        readText: () => window.__copied.at(-1) ?? '',
      },
    })
  })
  await writeFile(
    '.sample-copy-entry.js',
    `
 import {createApp,h,reactive} from 'vue';
 import {i18n} from '/src/shared/i18n/index.ts';
 import StatementSample from '/src/features/problem/components/StatementSample.vue';
 import {notifications} from '/src/shared/notifications/notifications.ts';
 import '/src/shared/styles.css';
 const sample = reactive({ input: '1 2\\n', output: '3\\n', explanation: '' });
 window.notices = notifications;
 const app = createApp({ render: () => h(StatementSample, { sample }) });
 app.use(i18n); app.mount('#app');
 `,
  )
  await page.route('**/sample-copy-test', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<html><body><div id="app"></div><script type="module" src="/.sample-copy-entry.js"></script></body></html>',
    }),
  )
  await page.goto('http://localhost:5175/sample-copy-test')

  const blocks = page.locator('.sample-block')
  await blocks.first().waitFor()
  assert.equal(await blocks.count(), 2)

  // 标题与复制按钮同一行：垂直中心对齐（≤4px），且按钮在标题右侧。
  const row = await page.evaluate(() => {
    const head = document.querySelector('.sample-head')
    const title = head.querySelector('h3').getBoundingClientRect()
    const btn = head.querySelector('button').getBoundingClientRect()
    return {
      titleCenterY: title.top + title.height / 2,
      btnCenterY: btn.top + btn.height / 2,
      btnRightOfTitle: btn.left > title.right,
    }
  })
  assert.ok(
    Math.abs(row.titleCenterY - row.btnCenterY) < 4,
    `title and button share one line (${row.titleCenterY} vs ${row.btnCenterY})`,
  )
  assert.ok(row.btnRightOfTitle, 'button sits right of the title')

  // 复制输入 → 剪贴板 = 样例输入原文
  await blocks.nth(0).locator('.sample-head button').click()
  await page.waitForFunction(
    () => window.notices.value.some((n) => n.message.includes('已复制')),
    undefined,
    { polling: 250 },
  )
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), '1 2\n')

  // 复制输出
  await blocks.nth(1).locator('.sample-head button').click()
  await page.waitForFunction(
    () => navigator.clipboard.readText() === '3\n',
    undefined,
    { polling: 250 },
  )

  // 降级路径：模拟内网 http（navigator.clipboard 不可用）→ execCommand。
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: undefined,
    })
    window.__execCopied = []
    document.execCommand = (command) => {
      if (command === 'copy') {
        window.__execCopied.push(
          document.querySelector('textarea')?.value ?? '',
        )
        return true
      }
      return false
    }
  })
  await blocks.nth(0).locator('.sample-head button').click()
  await page.waitForFunction(
    () => window.__execCopied.length === 1,
    undefined,
    { polling: 250 },
  )
  assert.equal(await page.evaluate(() => window.__execCopied[0]), '1 2\n')
  await page.waitForFunction(
    () => window.notices.value.filter((n) => n.message.includes('已复制')).length >= 2,
    undefined,
    { polling: 250 },
  )

  assert.deepEqual(errors, [])
  console.log(
    'sample copy-button acceptance passed: title+button on one line, input/output copied verbatim (async clipboard and http execCommand fallback) with toasts.',
  )
} finally {
  await browser.close()
  await rm('.sample-copy-entry.js', { force: true })
}
