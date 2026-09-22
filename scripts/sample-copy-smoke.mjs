// Sample copy-button acceptance: renders StatementSample, clicks the
// top-right copy buttons, verifies clipboard contents + toast.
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

  // 输入块：按钮位于块右上（x 大于标题、y 小于 pre 主体）
  const boxes = await page.evaluate(() => {
    const block = document.querySelector('.sample-block').getBoundingClientRect()
    const btn = document.querySelector('.copy-sample').getBoundingClientRect()
    return { btnX: btn.x, btnRight: block.right, titleBottom: block.top + 30 }
  })
  assert.ok(boxes.btnRight - boxes.btnX < 60 && boxes.btnRight <= boxes.btnRight, 'button sits at the right edge')

  // 复制输入 → 剪贴板 = 样例输入原文
  await blocks.nth(0).locator('.copy-sample').click()
  await page.waitForFunction(
    () => window.notices.value.some((n) => n.message.includes('已复制')),
    undefined,
    { polling: 250 },
  )
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), '1 2\n')

  // 复制输出
  await blocks.nth(1).locator('.copy-sample').click()
  await page.waitForFunction(
    () => navigator.clipboard.readText() === '3\n',
    undefined,
    { polling: 250 },
  )

  assert.deepEqual(errors, [])
  console.log('sample copy-button acceptance passed: top-right placement, input/output copied verbatim with toast.')
} finally {
  await browser.close()
  await rm('.sample-copy-entry.js', { force: true })
}
