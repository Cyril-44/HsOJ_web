// Recon 2: render one ProblemStatement + one ProblemDetail page, find data endpoints.
import { chromium } from 'playwright'
import { writeFile } from 'node:fs/promises'

const browser = await chromium.launch({ headless: true })
const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } })
const page = await ctx.newPage()
const hits = []
page.on('response', async (res) => {
  const url = res.url()
  const ct = res.headers()['content-type'] ?? ''
  if (/\.(txt|json)\b/.test(url) || /json|text\/plain/i.test(ct)) {
    if (!/\.js|\.css|\.png|\.svg|\.woff/.test(url)) {
      try {
        const body = await res.text()
        hits.push({ url: url.slice(0, 160), status: res.status(), ct, size: body.length, sample: body.slice(0, 400) })
      } catch {}
    }
  }
})
try {
  await page.goto('https://archive.topcoder.com/ProblemStatement/pm/18239', { waitUntil: 'networkidle', timeout: 60000 })
  await page.waitForTimeout(3000)
  const stmt = await page.evaluate(() => ({
    text: document.body.innerText.slice(0, 2200),
    html: document.querySelector('.problem, #problem, main')?.innerHTML?.slice(0, 300) ?? null,
    imgCount: document.images.length,
  }))
  console.log('=== STATEMENT PAGE ===')
  console.log(stmt.text)
  await writeFile('/tmp/tc-stmt-rendered.txt', stmt.text)

  await page.goto('https://archive.topcoder.com/ProblemDetail/rd/19800/pm/18239', { waitUntil: 'networkidle', timeout: 60000 })
  await page.waitForTimeout(2000)
  const detail = await page.evaluate(() => document.body.innerText.slice(0, 1200))
  console.log('\n=== DETAIL PAGE ===')
  console.log(detail)

  console.log('\n=== DATA ENDPOINTS ===')
  for (const h of hits) console.log(JSON.stringify(h).slice(0, 500))
} finally {
  await browser.close()
}
