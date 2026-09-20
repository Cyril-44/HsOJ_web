// Recon 3: full index extraction (all rows), duplicate names, category vocabulary,
// plus statement-fetch sanity on an old problem via plain HTTP (no browser).
import { chromium } from 'playwright'
import { writeFile } from 'node:fs/promises'

const browser = await chromium.launch({ headless: true })
const page = await browser.newPage()
const rows = []
try {
  await page.goto('https://archive.topcoder.com/SRM/index.html', { waitUntil: 'networkidle', timeout: 90000 })
  await page.waitForFunction(() => document.querySelectorAll('table tbody tr').length > 5000)
  const extracted = await page.evaluate(() =>
    [...document.querySelectorAll('table tbody tr')].map((tr) => {
      const tds = [...tr.children]
      const href = tds[0]?.querySelector('a')?.getAttribute('href') ?? ''
      return {
        name: tds[0]?.textContent.trim() ?? '',
        pmId: (href.match(/pm\/(\d+)/) ?? [])[1] ?? '',
        round: tds[1]?.textContent.trim() ?? '',
        rdHref: tds[1]?.querySelector('a')?.getAttribute('href') ?? '',
        date: tds[2]?.textContent.trim() ?? '',
        writer: tds[3]?.textContent.trim() ?? '',
        categories: tds[4]?.textContent.trim() ?? '',
        d1Level: tds[5]?.textContent.trim() ?? '',
        d1Rate: tds[6]?.textContent.trim() ?? '',
        d2Level: tds[7]?.textContent.trim() ?? '',
        d2Rate: tds[8]?.textContent.trim() ?? '',
      }
    }),
  )
  rows.push(...extracted)
} finally {
  await browser.close()
}

console.log('rows:', rows.length)
console.log('with pmId:', rows.filter((r) => r.pmId).length)
console.log('sample:', JSON.stringify(rows[0]))
console.log('oldest:', JSON.stringify(rows.at(-1)))
const names = rows.map((r) => r.name)
const dupes = names.filter((n, i) => names.indexOf(n) !== i)
console.log('duplicate names:', new Set(dupes).size, [...new Set(dupes)].slice(0, 10))
const cats = new Map()
for (const r of rows) for (const c of r.categories.split(/,\s*/)) if (c) cats.set(c, (cats.get(c) ?? 0) + 1)
console.log('category vocabulary:', [...cats.entries()].sort((a, b) => b[1] - a[1]).slice(0, 25))
console.log('distinct categories:', cats.size)
console.log('empty categories rows:', rows.filter((r) => !r.categories).length)
console.log('d1 levels:', [...new Set(rows.map((r) => r.d1Level))])
console.log('d2 levels:', [...new Set(rows.map((r) => r.d2Level))])
await writeFile('/tmp/tc-index-rows.json', JSON.stringify(rows))
console.log('saved /tmp/tc-index-rows.json')
