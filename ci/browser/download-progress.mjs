// Local browser regression: bottom-right file download progress bar, streaming bytes, cancel, public share, and stacking with UploadQueuePanel.
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { chromium } from 'playwright'

const base = process.env.SMOKE_URL
assert(base)
const screenshotDir =
  process.env.DOWNLOAD_PROGRESS_SCREENSHOT_DIR ||
  '/tmp/hsoj-download-progress-captures'
await mkdir(screenshotDir, { recursive: true })

const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const user = {
  id: id(1),
  displayName: 'Download User',
  role: 'user',
  isActive: true,
  siteAllowPermissions: [],
  siteDenyPermissions: [],
}
const token = `header.${Buffer.from(
  JSON.stringify({ sub: user.id, exp: 1999999999 }),
).toString('base64url')}.signature`

const fileA = {
  id: id(101),
  fileId: id(201),
  kind: 'file',
  name: 'report-large.bin',
  path: 'report-large.bin',
  size: 102400,
  contentType: 'application/octet-stream',
  updatedAt: '2026-11-22T12:00:00Z',
}
const fileB = {
  id: id(102),
  fileId: id(202),
  kind: 'file',
  name: 'cancel-me.bin',
  path: 'cancel-me.bin',
  size: 204800,
  contentType: 'application/octet-stream',
  updatedAt: '2026-11-22T12:00:00Z',
}

const pageErrors = []
const browser = await chromium.launch({ headless: true })
try {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
  })
  await context.addInitScript(
    ({ authToken }) => {
      localStorage.setItem('oj.accessToken', authToken)
      localStorage.setItem('oj.locale', 'zh-CN')
      localStorage.setItem('oj.theme', 'light')

      // Controlled progressive ReadableStream transport for download endpoints.
      const nativeFetch = window.fetch.bind(window)
      const controllers = new Map()
      const waiters = new Map()
      window.__streamControl = {
        async waitReady(key) {
          if (controllers.has(key)) return
          await new Promise((resolve) => {
            const list = waiters.get(key) ?? []
            list.push(resolve)
            waiters.set(key, list)
          })
        },
        async push(key, size) {
          await this.waitReady(key)
          const entry = controllers.get(key)
          if (!entry) throw new Error(`missing stream ${key}`)
          entry.controller.enqueue(new Uint8Array(size).fill(65))
        },
        async close(key) {
          await this.waitReady(key)
          const entry = controllers.get(key)
          if (!entry) throw new Error(`missing stream ${key}`)
          entry.controller.close()
          controllers.delete(key)
        },
        isAborted(key) {
          return controllers.get(key)?.aborted === true
        },
      }
      window.fetch = async (input, init) => {
        const url = typeof input === 'string' ? input : input.url
        const matchKey = url.includes(`/personal/files/${'00000000-0000-4000-8000-000000000201'}/raw`)
          ? 'known'
          : url.includes(`/personal/files/${'00000000-0000-4000-8000-000000000202'}/raw`)
            ? 'cancel'
            : url.includes('/personal/files/download-batch')
              ? 'batch'
              : url.includes('/personal/shares/share-token-1/download')
                ? 'share'
                : null
        if (!matchKey) return nativeFetch(input, init)

        const headers = new Headers({
          'Content-Type':
            matchKey === 'batch' || matchKey === 'share'
              ? 'application/zip'
              : 'application/octet-stream',
        })
        if (matchKey === 'known') headers.set('Content-Length', '102400')
        if (matchKey === 'cancel') headers.set('Content-Length', '204800')
        if (matchKey === 'share') {
          headers.set('Content-Length', '40960')
          headers.set('Content-Disposition', 'attachment; filename="shared-pack.zip"')
        }

        const entry = { controller: null, aborted: false }
        const signal = init?.signal
        const stream = new ReadableStream({
          start(controller) {
            entry.controller = controller
            controllers.set(matchKey, entry)
            for (const resolve of waiters.get(matchKey) ?? []) resolve()
            waiters.delete(matchKey)
            const onAbort = () => {
              entry.aborted = true
              try {
                controller.error(new DOMException('Aborted', 'AbortError'))
              } catch {
                // already closed
              }
            }
            if (signal?.aborted) onAbort()
            else signal?.addEventListener('abort', onAbort, { once: true })
          },
          cancel() {
            entry.aborted = true
          },
        })
        return new Response(stream, { status: 200, headers })
      }
    },
    { authToken: token },
  )

  await context.route(/\/api\//, async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    if (!url.pathname.startsWith('/api/')) return route.continue()
    const path = url.pathname.slice(4)
    let data = { items: [], total: 0, page: 1, pageSize: 20 }
    if (path === '/auth/me') data = user
    else if (path === '/auth/recaptcha-policy')
      data = {
        deploymentEnabled: false,
        groups: [],
        revision: { revisionNo: 1, enabled: {} },
        catalog: [],
      }
    else if (path === '/personal/drive')
      data = { usedBytes: 307200, quotaBytes: 1024 * 1024 * 100, revision: 1 }
    else if (path === '/personal/drive/entries')
      data = {
        items: [fileA, fileB],
        directory: '',
        revision: 1,
        total: 2,
        page: 1,
        pageSize: 50,
      }
    else if (path === '/personal/shares/share-token-1')
      data = {
        name: 'public-bundle.zip',
        fileCount: 2,
        passwordRequired: false,
      }
    await route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({ data }),
    })
  })

  const page = await context.newPage()
  page.setDefaultTimeout(15000)
  page.on('pageerror', (error) => pageErrors.push(error.message))

  await page.goto(`${base}/user/mine/drive`)
  await page.getByText('report-large.bin', { exact: true }).waitFor()

  // 1) Start determinate single-file download via context menu
  await page.getByText('report-large.bin', { exact: true }).click({ button: 'right' })
  await page.getByRole('menuitem', { name: /下载/ }).click()

  const panel = page.locator('aside.download-queue')
  await panel.waitFor({ state: 'visible' })
  await page.evaluate(() => window.__streamControl.push('known', 40960))
  await panel.getByText(/正在接收 \(40%\)/).waitFor()
  await panel.getByText(/已接收 40\.0 KiB \/ 100\.0 KiB/).waitFor()
  assert.equal(await panel.locator('progress').first().getAttribute('value'), '40')

  // Also inject a pending upload job to verify zero overlap between upload & download panels
  await page.evaluate(async () => {
    const { uploadQueue, uploadAccountKey } =
      window.__hsojCiHooks ??
      (await import('/src/features/file/upload-jobs.ts'))
    uploadQueue.enqueue({
      id: 'stack-check-upload',
      label: 'simultaneous-upload.zip',
      account: uploadAccountKey('00000000-0000-4000-8000-000000000001'),
      run: () => new Promise(() => undefined),
    })
  })
  const uploadPanel = page.locator('aside.upload-queue')
  await uploadPanel.waitFor({ state: 'visible' })
  const [uploadBox, downloadBox] = await Promise.all([
    uploadPanel.boundingBox(),
    panel.boundingBox(),
  ])
  const noOverlap = (a, b) =>
    a.x + a.width <= b.x + 1 ||
    b.x + b.width <= a.x + 1 ||
    a.y + a.height <= b.y + 1 ||
    b.y + b.height <= a.y + 1
  assert(
    uploadBox && downloadBox && noOverlap(uploadBox, downloadBox),
    'UploadQueuePanel and DownloadQueuePanel must lay out cleanly without overlap on desktop',
  )
  await page.screenshot({ path: `${screenshotDir}/tray-stack-light-desktop.png` })

  // Switch to dark theme via the real theme toggle button and mobile width to verify layout & contrast
  for (let i = 0; i < 3; i += 1) {
    if ((await page.locator('html').getAttribute('data-theme')) === 'dark') break
    await page.getByRole('button', { name: '切换明暗主题', exact: true }).click()
  }
  await page.waitForTimeout(200)
  await page.screenshot({ path: `${screenshotDir}/tray-stack-dark-desktop.png` })
  await page.setViewportSize({ width: 390, height: 844 })
  const [mobileUploadBox, mobileDownloadBox] = await Promise.all([
    uploadPanel.boundingBox(),
    panel.boundingBox(),
  ])
  assert(
    mobileUploadBox &&
      mobileDownloadBox &&
      noOverlap(mobileUploadBox, mobileDownloadBox) &&
      mobileDownloadBox.x >= 0 &&
      mobileDownloadBox.x + mobileDownloadBox.width <= 391,
    'UploadQueuePanel and DownloadQueuePanel must stack cleanly within mobile viewport width',
  )
  await page.screenshot({ path: `${screenshotDir}/tray-stack-dark-mobile.png` })
  await page.setViewportSize({ width: 1440, height: 900 })

  // Finish determinate download -> 100% completed
  await page.evaluate(() => {
    window.__streamControl.push('known', 61440)
    window.__streamControl.close('known')
  })
  await panel.locator('li[data-status="completed"]').first().waitFor()
  await panel.getByText('已完成').first().waitFor()

  // 2) Test mid-download cancellation
  await page.getByText('cancel-me.bin', { exact: true }).click({ button: 'right' })
  await page.getByRole('menuitem', { name: /下载/ }).click()
  await page.evaluate(() => window.__streamControl.push('cancel', 20480))
  const cancelRow = panel.locator('li').filter({ hasText: 'cancel-me.bin' })
  await cancelRow.getByText(/正在接收 \(10%\)/).waitFor()
  await cancelRow.getByRole('button', { name: /取消/ }).click()
  await cancelRow.getByText('已取消').waitFor()
  assert.equal(
    await page.locator('.notification-error').count(),
    0,
    'User-cancelled download must not emit an error toast',
  )

  // 3) Test unknown-length batch ZIP download
  await page.evaluate(async () => {
    const { downloadBatchFiles } =
      window.__hsojCiHooks ?? (await import('/src/features/file/api.ts'))
    window.__batchPromise = downloadBatchFiles(
      [{ name: 'a.txt', text: 'hello' }],
      'archive-stream.zip',
    )
  })
  const batchRow = panel.locator('li').filter({ hasText: 'archive-stream.zip' })
  await batchRow.waitFor()
  await page.evaluate(() => window.__streamControl.push('batch', 15360))
  await batchRow.getByText(/已接收 15\.0 KiB/).waitFor()
  assert.equal(
    await batchRow.locator('progress').getAttribute('value'),
    null,
    'Unknown-length stream must render indeterminate progress bar',
  )
  await page.evaluate(() => window.__streamControl.close('batch'))
  await batchRow.getByText('已完成').waitFor()

  // Clear finished works
  await panel.getByRole('button', { name: '清除已完成' }).click()
  await panel.waitFor({ state: 'hidden' })

  // 4) Anonymous guest public share download shows bottom-right progress bar & filename from Content-Disposition
  const guestContext = await browser.newContext({
    viewport: { width: 1280, height: 800 },
  })
  await guestContext.addInitScript(() => {
    localStorage.setItem('oj.locale', 'zh-CN')
    const nativeFetch = window.fetch.bind(window)
    let resolveReady
    window.__shareReady = new Promise((r) => {
      resolveReady = r
    })
    window.fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input.url
      if (!url.includes('/personal/shares/share-token-1/download'))
        return nativeFetch(input, init)
      const stream = new ReadableStream({
        start(c) {
          window.__shareCtrl = c
          resolveReady()
        },
      })
      return new Response(stream, {
        status: 200,
        headers: {
          'Content-Type': 'application/zip',
          'Content-Length': '40960',
          'Content-Disposition': 'attachment; filename="shared-pack.zip"',
        },
      })
    }
  })
  await guestContext.route(/\/api\//, async (route) => {
    const url = new URL(route.request().url())
    if (!url.pathname.startsWith('/api/')) return route.continue()
    const path = url.pathname.slice(4)
    if (path === '/auth/me')
      return route.fulfill({
        status: 401,
        contentType: 'application/json',
        body: JSON.stringify({ error: { code: 'unauthorized' } }),
      })
    if (path === '/auth/recaptcha-policy')
      return route.fulfill({
        contentType: 'application/json',
        body: JSON.stringify({
          data: {
            deploymentEnabled: false,
            groups: [],
            revision: { revisionNo: 1, enabled: {} },
            catalog: [],
          },
        }),
      })
    if (path === '/personal/shares/share-token-1')
      return route.fulfill({
        contentType: 'application/json',
        body: JSON.stringify({
          data: { name: 'public-bundle.zip', fileCount: 2, passwordRequired: false },
        }),
      })
    return route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({ data: {} }),
    })
  })
  const guestPage = await guestContext.newPage()
  guestPage.on('pageerror', (error) => pageErrors.push(error.message))
  await guestPage.goto(`${base}/file-shares/share-token-1`)
  await guestPage.getByRole('button', { name: '下载文件' }).click()
  const guestPanel = guestPage.locator('aside.download-queue')
  await guestPanel.waitFor({ state: 'visible' })
  await guestPage.evaluate(async () => {
    await window.__shareReady
    window.__shareCtrl.enqueue(new Uint8Array(20480).fill(66))
  })
  await guestPanel.getByText(/正在接收 \(50%\)/).waitFor()
  await guestPage.evaluate(() => {
    window.__shareCtrl.enqueue(new Uint8Array(20480).fill(67))
    window.__shareCtrl.close()
  })
  await guestPanel.getByText('shared-pack.zip').waitFor()
  await guestPanel.getByText('已完成', { exact: true }).waitFor()

  assert.deepEqual(pageErrors, [])
  await guestContext.close()
  await context.close()
  console.log(
    'PASS Download progress bar: determinate & indeterminate streaming, cancel, public share guest download, and non-overlapping tray stack',
  )
} finally {
  await browser.close()
}
