// Recon: render the TopCoder SRM archive, capture data endpoints + rendered structure.
import { chromium } from 'playwright'
import { writeFile } from 'node:fs/promises'

const browser = await chromium.launch({ headless: true })
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } })
const requests = []
page.on('request', (req) => {
  const type = req.resourceType()
  if (['xhr', 'fetch', 'document'].includes(type)) {
    requests.push({ method: req.method(), url: req.url(), post: req.postData()?.slice(0, 500) })
  }
})
page.on('response', async (res) => {
  const ct = res.headers()['content-type'] ?? ''
  if (/json/i.test(ct) && res.url().includes('api')) {
    try {
      const body = await res.text()
      requests.push({ api: res.url(), status: res.status(), sample: body.slice(0, 600) })
    } catch {}
  }
})
try {
  await page.goto('https://archive.topcoder.com/SRM/index.html', { waitUntil: 'networkidle', timeout: 60000 })
  await page.waitForTimeout(5000)
  // Rendered table/list?
  const info = await page.evaluate(() => {
    const tables = [...document.querySelectorAll('table')].map((t) => ({
      headers: [...t.querySelectorAll('th')].map((th) => th.textContent.trim()).slice(0, 20),
      rows: t.querySelectorAll('tbody tr').length,
      firstRow: [...t.querySelectorAll('tbody tr td')].slice(0, 25).map((td) => td.textContent.trim().slice(0, 40)),
    }))
    const links = [...document.querySelectorAll('a[href]')]
      .map((a) => ({ text: a.textContent.trim().slice(0, 60), href: a.href }))
      .filter((l) => l.href && !l.href.startsWith('javascript'))
      .slice(0, 40)
    return {
      title: document.title,
      bodyText: document.body.innerText.slice(0, 1200),
      tables,
      linkCount: links.length,
      links: links.slice(0, 25),
    }
  })
  await writeFile('/tmp/tc-recon.json', JSON.stringify({ info, requests }, null, 2))
  console.log(JSON.stringify(info, null, 2).slice(0, 3500))
  console.log('\n--- API/DOC REQUESTS ---')
  for (const r of requests.filter((x) => x.api || x.url.includes('api')).slice(0, 20))
    console.log(JSON.stringify(r).slice(0, 700))
} finally {
  await browser.close()
}
