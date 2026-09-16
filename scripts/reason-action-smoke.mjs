import { chromium } from 'playwright'
import assert from 'node:assert/strict'
const browser = await chromium.launch({ headless: true })
try {
  const page = await browser.newPage({ viewport: { width: 1000, height: 800 } })
  await page.route('**/reason-action-test', route => route.fulfill({ contentType: 'text/html', body: `
    <html><body><div id="test"></div><script type="module">
    import { createApp, h } from '/node_modules/.vite/deps/vue.js';
    import ReasonAction from '/src/shared/components/ReasonAction.vue';
    import '/src/shared/styles.css';
    const app = createApp({ render: () => h('div', { style: 'padding: 250px 40px 1000px' }, [
      h(ReasonAction, { actionLabel: 'Save', autoReason: 'Automatic reason', onRun: reason => window.savedReason = reason }),
      h('input', { id: 'outside', placeholder: 'Outside focus' }),
      h('div', { id: 'blank', style: 'height: 200px' }, 'Outside blank space')
    ]) });
    app.config.globalProperties.$t = key => key;
    app.mount('#test');
    </script></body></html>` }))
  await page.goto('http://localhost:5175/reason-action-test')
  const trigger = page.locator('.reason-caret')
  const panel = page.locator('.reason-panel')
  await trigger.click()
  await panel.waitFor()
  let before = await panel.boundingBox()
  await page.evaluate(() => window.scrollBy(0, 100))
  await page.waitForTimeout(80)
  const after = await panel.boundingBox()
  assert(Math.abs(before.y - after.y - 100) < 2)
  await panel.locator('.field-label').click()
  assert.equal(await panel.count(), 1)
  await panel.locator('input[type=checkbox]').check()
  await panel.locator('textarea').fill('Manual reason')
  assert.equal(await panel.count(), 1)
  await page.locator('#blank').click({ position: { x: 800, y: 150 } })
  assert.equal(await panel.count(), 0)
  await trigger.click()
  await page.locator('#outside').focus()
  assert.equal(await panel.count(), 0)
  await trigger.click()
  assert.equal(await panel.locator('textarea').inputValue(), 'Manual reason')
  await page.keyboard.press('Escape')
  assert.equal(await panel.count(), 0)
  assert(await trigger.evaluate(el => document.activeElement === el))
  await trigger.click()
  await panel.locator('button').click()
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  assert.equal(await page.evaluate(() => window.savedReason), 'Manual reason')
  await page.setViewportSize({ width: 375, height: 812 })
  await trigger.click()
  before = await panel.boundingBox()
  assert(before.x >= 0 && before.x + before.width <= 375)
  console.log('PASS: scroll anchoring, inside interaction, outside click/focus dismissal, Escape, draft retention, submission, mobile bounds')
} finally { await browser.close() }
