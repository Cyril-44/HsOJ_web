// URL-state acceptance: search/visibility/banks/tags synced to the query
// string, tag modal multi-select, and full restoration via history.back.
import { chromium } from 'playwright'
import assert from 'node:assert/strict'

const ME = { id: '00000000-0000-4000-8000-000000000001', email: 'probe@hsoj.local', displayName: 'Probe', preferredLocale: 'en-US', role: 'user', defaultCodeOpen: true }
const mk = (i, overrides = {}) => ({
  id: `p${i}`, bankId: 'bank', slug: `slug-${String(i).padStart(3, '0')}`, ownerId: 'u',
  currentRevisionId: 'r', createdAt: '2024-01-01T00:00:00Z', updatedAt: '2024-01-01T00:00:00Z',
  bank: { id: 'bank', displayName: 'Local' },
  currentRevision: {
    id: 'r', revisionNo: 1, problemId: 'p', visibility: 'public', typeCode: 'traditional',
    typeConfig: {}, timeLimitMs: 1000, memoryLimitKb: 262144,
    branches: [{ branch: 'zh-CN', language: 'zh-CN', title: `题目 ${i}` }],
    createdBy: 'u', createdAt: '2024-01-01T00:00:00Z', publishedAt: '2024-01-01T00:00:00Z', state: 'active',
  },
  ...overrides,
})
const problems = [
  mk(1, { tags: ['dp'] }),
  mk(2, { tags: ['dp', 'greedy'] }),
  mk(3, { tags: ['greedy'] }),
  mk(4, { tags: ['math'] }),
]

const browser = await chromium.launch({ headless: true })
try {
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } })
  const errors = []
  page.on('pageerror', (e) => {
    errors.push(e.message)
    console.log('PAGEERROR:', e.message, (e.stack ?? '').split('\n').slice(1, 4).join(' | ').slice(0, 300))
  })
  await page.addInitScript(() => {
    localStorage.setItem('oj.accessToken', 'token')
    localStorage.setItem('oj.locale', 'en-US')
  })
  await page.route(/localhost:5175\/api\//, (route) => {
    const path = new URL(route.request().url()).pathname.replace('/api', '')
    const reply = (data) =>
      route.fulfill({ contentType: 'application/json', body: JSON.stringify({ data }) })
    if (path === '/auth/me') return reply(ME)
    if (path.startsWith('/domains/'))
      return reply({ id: '0', kind: 'global', name: 'Global', role: 'owner', allowPermissions: [], denyPermissions: [] })
    if (path === '/problems' && route.request().method() === 'GET') {
      const params = new URL(route.request().url()).searchParams
      let items = problems
      const q = (params.get('q') ?? '').toLowerCase()
      if (q)
        items = items.filter(
          (item) =>
            item.slug.toLowerCase().includes(q) ||
            (item.tags ?? []).some((tag) => tag.toLowerCase().includes(q)) ||
            item.currentRevision.branches.some((locale) =>
              locale.title.toLowerCase().includes(q),
            ),
        )
      if (params.get('tags'))
        items = items.filter((item) =>
          params.get('tags').split(',').every((tag) => (item.tags ?? []).includes(tag)),
        )
      if (params.get('bankIds'))
        items = items.filter((item) =>
          params.get('bankIds').split(',').includes(item.bank.id),
        )
      if (params.get('visibility'))
        items = items.filter(
          (item) => item.currentRevision.visibility === params.get('visibility'),
        )
      const size = Number(params.get('pageSize') ?? 50) || 50
      const target = Math.max(1, Number(params.get('page') ?? 1) || 1)
      return reply({
        items: items.slice((target - 1) * size, target * size),
        total: items.length,
        page: target,
        pageSize: size,
      })
    }
    if (path === '/tags') {
      const q = (new URL(route.request().url()).searchParams.get('q') ?? '').toLowerCase()
      const dictionary = ['dp', 'greedy', 'math']
      const items = dictionary
        .filter((name) => !q || name.toLowerCase().includes(q))
        .map((name) => ({ name, usageCount: 1 }))
      return reply({ items })
    }
    if (path === '/problem-banks')
      return reply({ items: [{ id: 'bank', displayName: 'Local', isEnabled: true, isPrimary: true }] })
    if (/^\/problems\/slug-\d+$/.test(path)) return reply(problems.find((p) => p.slug === path.split('/')[2]))
    if (path === '/auth/refresh') return reply({ accessToken: 'token' })
    if (path === '/submissions') return reply({ items: [], nextCursor: null })
    if (path === '/contests') return reply({ items: [] })
    return reply({ items: [] })
  })
  await page.goto('http://localhost:5175/problems')
  const rows = page.locator('.problem-list-row:not(.problem-list-head)')
  await rows.first().waitFor()
  const rowCount = () => page.evaluate(() => document.querySelectorAll('.problem-list-row:not(.problem-list-head)').length)
  const waitRows = (n) => page.waitForFunction(
    (n) => document.querySelectorAll('.problem-list-row:not(.problem-list-head)').length === n,
    n, { polling: 250 },
  )
  const query = () => page.evaluate(() => window.location.search)

  // 1. 搜索 → ?search=
  await page.locator('.filter-bar input[type="search"]').fill('题目 2')
  await page.waitForFunction(
    () => new URLSearchParams(window.location.search).get('search') === '题目 2',
    undefined, { polling: 250 },
  )
  await waitRows(1)

  // 2. 标签弹窗：候选聚合 + 搜索过滤 + 多选应用 → ?tags=dp,greedy
  await page.locator('.filter-bar input[type="search"]').fill('')
  await page.locator('button', { hasText: 'Choose tags…' }).click()
  const modal = page.locator('dialog[open]')
  await modal.waitFor()
  await modal.locator('input[type="search"]').fill('greedy')
  assert.equal(await modal.locator('.tag-modal-chip').count(), 1)
  await modal.locator('input[type="search"]').fill('')
  await modal.locator('.tag-modal-chip', { hasText: 'dp' }).click()
  await modal.locator('.tag-modal-chip', { hasText: 'greedy' }).click()
  assert.match(await modal.locator('.tag-modal-actions').textContent(), /2 selected/)
  await modal.locator('button.primary', { hasText: 'Apply' }).click()
  await page.waitForFunction(
    () => new URLSearchParams(window.location.search).get('tags') === 'dp,greedy',
    undefined, { polling: 250 },
  )
  await waitRows(1) // dp AND greedy → 题目 2

  // 3. 移除 dp chip → tags=greedy → 2 题
  await page.locator('.tag-chip-remove').first().click()
  await page.waitForFunction(
    () => new URLSearchParams(window.location.search).get('tags') === 'greedy',
    undefined, { polling: 250 },
  )
  await waitRows(2)

  // 4. banks 三态：默认（未触碰）不写 banks → 取消勾选 → banks=all → 勾回 → banks=bank
  // "All" 按钮 = 显式不限（banks=all）
  await page.locator('.bank-filter').nth(1).locator('button', { hasText: 'All' }).click()
  await page.waitForFunction(
    () => new URLSearchParams(window.location.search).get('banks') === 'all',
    undefined, { polling: 250 },
  )
  await waitRows(2) // banks=不限，tags=greedy 仍在 → 2 题
  await page.locator('.bank-chip', { hasText: 'Local' }).locator('input').check()
  await page.waitForFunction(
    () => new URLSearchParams(window.location.search).get('banks') === 'bank',
    undefined, { polling: 250 },
  )
  await page.waitForFunction(
    () => document.querySelectorAll('.problem-list-row:not(.problem-list-head)').length === 2,
    undefined, { polling: 250 },
  )

  // 5. visibility → ?visibility=private → 空；改回 all
  await page.locator('.filter-bar select').selectOption('private')
  await page.waitForFunction(
    () => new URLSearchParams(window.location.search).get('visibility') === 'private',
    undefined, { polling: 250 },
  )
  await page.locator('.filter-bar select').selectOption('all')
  await page.waitForFunction(
    () => !new URLSearchParams(window.location.search).get('visibility'),
    undefined, { polling: 250 },
  )
  // 勾回 Local → banks=bank → 回到仅主库
  await page.locator('.bank-chip', { hasText: 'Local' }).locator('input').check()
  await page.waitForFunction(
    () => new URLSearchParams(window.location.search).get('banks') === 'bank',
    undefined, { polling: 250 },
  )
  await waitRows(2)

  // 6. 进详情 → history.back → 筛选完整追溯
  const listQuery = await query()
  assert.match(listQuery, /tags=greedy/)
  assert.match(listQuery, /banks=bank/)
  await rows.first().click()
  await page.waitForFunction(
    () => window.location.pathname.startsWith('/problems/slug-'),
    undefined, { polling: 250 },
  )
  await page.locator('a.back-link').click()
  await page.waitForFunction(
    () => window.location.pathname === '/problems',
    undefined, { polling: 250 },
  )
  await rows.first().waitFor()
  const backQuery = await query()
  assert.equal(backQuery, listQuery, 'list query fully restored on back')
  assert.equal(await rows.count(), 2)

  // 7. 直接打开干净列表：无参数
  await page.goto('http://localhost:5175/problems')
  await waitRows(4)
  assert.equal(await query(), '')

  assert.deepEqual(errors.filter((e) => !e.includes('anonymous define')), [])
  console.log(
    'URL-state acceptance passed: search/visibility/banks(three-state)/tags synced to query, tag modal aggregate+multi-select+apply+remove, full restoration via history.back, clean default URL.',
  )
} finally {
  await browser.close()
}
