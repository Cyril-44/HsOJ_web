// Local browser regression: global Android click ripple, unified Google top bar + dim transition, zero visible Loading... text, and shared IDE/Submit code draft storage.
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { chromium } from 'playwright'

const base = process.env.SMOKE_URL
assert(base)
const screenshotDir =
  process.env.TRANSITION_SCREENSHOT_DIR || '/tmp/hsoj-transition-captures'
await mkdir(screenshotDir, { recursive: true })

const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const user = {
  id: id(1),
  displayName: 'Transition User',
  role: 'user',
  isActive: true,
  siteAllowPermissions: [],
  siteDenyPermissions: [],
}
const token = `header.${Buffer.from(
  JSON.stringify({ sub: user.id, exp: 1999999999 }),
).toString('base64url')}.signature`

const languages = [
  { language: 'cpp', version: '17', options: '-O2', template: '// C++17\nint main() {}\n' },
  { language: 'cpp', version: '20', options: '-O2', template: '// C++20\nint main() {}\n' },
  { language: 'python', version: '3', template: 'print(0)\n' },
]
const problemDetail = {
  id: id(10),
  slug: 'draft-demo',
  ownerId: user.id,
  languages,
  currentRevisionId: id(11),
  currentRevision: {
    id: id(11),
    revisionNo: 1,
    typeCode: 'traditional',
    typeConfig: {},
    timeLimitMs: 1000,
    memoryLimitKb: 262144,
    branches: [
      {
        branch: 'Default',
        language: 'zh-CN',
        title: 'Demo Problem',
        statementMode: 'markdown',
        statement: 'Statement content.',
        samples: [{ input: '1 2\n', output: '3\n' }],
      },
    ],
  },
  revisions: [],
  permissions: { edit: false, assignPermissions: false },
  tags: [],
}

const deferred = () => {
  let resolve
  const promise = new Promise((done) => {
    resolve = done
  })
  return { promise, resolve }
}

const gates = new Map()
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
      localStorage.setItem('oj.submission.disableAdvancedEditor', 'true')
      window.__rippleSpawns = 0
      window.addEventListener('DOMContentLoaded', () => {
        const observer = new MutationObserver((records) => {
          for (const record of records) {
            for (const node of record.addedNodes) {
              if (
                node instanceof Element &&
                (node.classList.contains('app-ripple-clip') ||
                  node.querySelector?.('.app-ripple-clip'))
              )
                window.__rippleSpawns += 1
            }
          }
        })
        observer.observe(document.body, { childList: true, subtree: true })
      })
    },
    { authToken: token },
  )

  await context.route(/\/api\//, async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    if (!url.pathname.startsWith('/api/')) return route.continue()
    const path = url.pathname.slice(4)
    const key = `${request.method()} ${path}${url.search}`
    if (gates.has(key)) {
      const gate = gates.get(key)
      gates.delete(key)
      await gate.promise
    } else if (gates.has(`${request.method()} ${path}`)) {
      const gate = gates.get(`${request.method()} ${path}`)
      gates.delete(`${request.method()} ${path}`)
      await gate.promise
    }

    let data = { items: [], total: 0, page: 1, pageSize: 20 }
    if (path === '/auth/me') data = user
    else if (path === '/auth/recaptcha-policy')
      data = {
        deploymentEnabled: false,
        groups: [],
        revision: { revisionNo: 1, enabled: {} },
        catalog: [],
      }
    else if (path === '/problems')
      data = { items: [problemDetail], total: 1, page: 1, pageSize: 50 }
    else if (path === '/problems/draft-demo') data = problemDetail
    else if (path === '/blogs')
      data = {
        items: [
          {
            id: id(20),
            slug: 'hello-blog',
            authorId: user.id,
            title: 'Hello Blog',
            body: 'Body text',
            createdAt: '2026-11-22T12:00:00Z',
            updatedAt: '2026-11-22T12:00:00Z',
            revisionNo: 1,
            moderationState: 'published',
            visibility: 'public',
            isPinned: false,
            commentsLocked: false,
            commentCount: 0,
          },
        ],
        total: 1,
        page: 1,
        pageSize: 20,
      }
    else if (path === '/blogs/hello-blog')
      data = {
        post: {
          id: id(20),
          slug: 'hello-blog',
          authorId: user.id,
          title: 'Hello Blog',
          body: 'Blog detail body.',
          createdAt: '2026-11-22T12:00:00Z',
          updatedAt: '2026-11-22T12:00:00Z',
          revisionNo: 1,
          moderationState: 'published',
          visibility: 'public',
          isPinned: false,
          commentsLocked: false,
          commentCount: 0,
        },
        revisions: [],
      }
    else if (path === '/site-pages/about')
      data = { title: 'About HsOJ', body: 'About page markdown.' }
    else if (path === '/submissions' && request.method() === 'POST') {
      const body = request.postDataJSON()
      data = {
        id: id(90),
        userId: user.id,
        problemSlug: body.problemSlug,
        problemId: problemDetail.id,
        language: body.language,
        source: body.source,
        sourceAvailable: true,
        codePermission: 'owner',
        currentRevision: {
          id: id(91),
          revisionNo: 1,
          status: 'done',
          verdict: 'accepted',
          verdictCode: 'accepted',
          score: 100,
          cases: [],
          createdAt: '2026-11-22T12:00:00Z',
        },
        revisions: [],
      }
    } else if (path === `/submissions/${id(90)}`) {
      data = {
        id: id(90),
        userId: user.id,
        problemSlug: 'draft-demo',
        problemId: problemDetail.id,
        language: 'cpp/20',
        source: '// submitted from submit page',
        sourceAvailable: true,
        codePermission: 'owner',
        currentRevision: {
          id: id(91),
          revisionNo: 1,
          status: 'done',
          verdict: 'accepted',
          verdictCode: 'accepted',
          score: 100,
          cases: [],
          createdAt: '2026-11-22T12:00:00Z',
        },
        revisions: [],
      }
    }
    await route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({ data }),
    })
  })

  const page = await context.newPage()
  page.setDefaultTimeout(15000)
  page.on('pageerror', (error) => pageErrors.push(error.message))

  const assertNoLoadingText = async (contextLabel) => {
    const visibleText = await page.locator('body').innerText()
    assert(
      !/Loading…|Loading\.\.\.|加载中…|正在加载页面…|正在加载…/.test(visibleText),
      `${contextLabel}: found forbidden visible Loading text in body`,
    )
  }

  // 1) Slow route navigation + ripple + global bar & dim + zero Loading... & zero false empty state
  await page.goto(`${base}/problems`)
  await page.getByText('Demo Problem', { exact: true }).waitFor()

  // Hold detail fetch when navigating from list -> detail
  const detailGate = deferred()
  gates.set('GET /problems/draft-demo', detailGate)
  await page.getByText('Demo Problem', { exact: true }).click()
  await page.waitForFunction(
    () =>
      document.querySelector('.page-transition-bar.is-visible') !== null &&
      document.querySelector('.page-transition-scrim.is-active') !== null,
  )
  assert((await page.evaluate(() => window.__rippleSpawns)) >= 1, 'clicking problem link must trigger Android ripple')
  await assertNoLoadingText('ProblemDetail loading')
  await page.screenshot({ path: `${screenshotDir}/transition-light-desktop.png` })

  detailGate.resolve()
  await page.getByText('Statement content.', { exact: true }).waitFor()
  await page.waitForFunction(
    () =>
      !document.querySelector('.page-transition-bar.is-visible') &&
      !document.querySelector('.page-transition-scrim.is-active'),
  )

  // 2) Navigate to blog detail -> click back-link to slow blogs list
  await page.goto(`${base}/blogs/hello-blog`)
  await page.getByText('Blog detail body.', { exact: true }).waitFor()
  const beforeBackRipples = await page.evaluate(() => window.__rippleSpawns)
  const blogsGate = deferred()
  gates.set('GET /blogs', blogsGate)
  await page.locator('a.back-link').click()
  await page.waitForFunction(
    () =>
      document.querySelector('.page-transition-bar.is-visible') !== null &&
      document.querySelector('.page-transition-scrim.is-active') !== null,
  )
  assert(
    (await page.evaluate(() => window.__rippleSpawns)) > beforeBackRipples,
    'clicking back-link must trigger Android ripple',
  )
  await assertNoLoadingText('Blogs list loading via back-link')
  assert.equal(
    await page.getByText('暂无数据', { exact: true }).count(),
    0,
    'Blogs list must not flash empty state while loading',
  )

  // Dark theme transition screenshot & mobile screenshot
  for (let i = 0; i < 3; i += 1) {
    if ((await page.locator('html').getAttribute('data-theme')) === 'dark') break
    await page.getByRole('button', { name: '切换明暗主题', exact: true }).click()
  }
  await page.waitForTimeout(200)
  await page.screenshot({ path: `${screenshotDir}/transition-dark-desktop.png` })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.screenshot({ path: `${screenshotDir}/transition-dark-mobile.png` })
  await page.setViewportSize({ width: 1440, height: 900 })

  // Mid-transition click redirection (non-blocking scrim) to /about
  const aboutGate = deferred()
  gates.set('GET /site-pages/about', aboutGate)
  await page.locator('.site-footer a[href="/about"]').click()
  blogsGate.resolve()
  await page.waitForFunction(
    () =>
      document.querySelector('.page-transition-bar.is-visible') !== null &&
      document.querySelector('.page-transition-scrim.is-active') !== null,
  )
  await assertNoLoadingText('SitePage about loading')
  aboutGate.resolve()
  await page.getByRole('heading', { name: 'About HsOJ', exact: true }).waitFor()
  await page.waitForFunction(
    () =>
      !document.querySelector('.page-transition-bar.is-visible') &&
      !document.querySelector('.page-transition-scrim.is-active'),
  )

  // 3) Sidebar nav ripple does NOT clip .nav-tooltip
  await page.locator('.mode-switch-btn').click()
  const sideNavItem = page.locator('.side-nav-item').first()
  await sideNavItem.waitFor()
  const overflowBefore = await sideNavItem.evaluate((el) => getComputedStyle(el).overflow)
  await sideNavItem.click()
  const overflowAfter = await sideNavItem.evaluate((el) => getComputedStyle(el).overflow)
  assert.equal(overflowAfter, overflowBefore, 'ripple must not mutate side-nav-item overflow')

  // 4) In-page slow query shows top bar WITHOUT global dim
  await page.goto(`${base}/problems`)
  await page.getByText('Demo Problem', { exact: true }).waitFor()
  await page.waitForFunction(
    () =>
      !document.querySelector('.page-transition-bar.is-visible') &&
      !document.querySelector('.page-transition-scrim.is-active'),
  )
  const searchGate = deferred()
  gates.set('GET /problems', searchGate)
  await page.locator('form.filter-bar input[type="search"]').fill('slow-query')
  await page.waitForFunction(
    () => document.querySelector('.page-transition-bar.is-visible') !== null,
  )
  assert.equal(
    await page.locator('.page-transition-scrim.is-active').count(),
    0,
    'in-page search activity must not dim the whole viewport',
  )
  searchGate.resolve()
  await page.waitForFunction(
    () => !document.querySelector('.page-transition-bar.is-visible'),
  )

  // 5) Online IDE & Submit page shared local code draft (single current-language entry)
  await page.goto(`${base}/problems/draft-demo/ide`)
  const plainEditor = page.locator('.plain-code-editor')
  await plainEditor.waitFor()
  assert.equal(await page.locator('.language-trigger').innerText(), 'C++ 17')

  // Switch to Python 3 and write custom code in IDE
  await page.locator('.language-trigger').click()
  await page.locator('.n-dropdown-option-body__label').getByText('Python', { exact: true }).hover()
  await page.locator('.n-dropdown-option-body__label').getByText('3', { exact: true }).click()
  await plainEditor.fill('print("from-ide-python")\n')
  await page.waitForTimeout(300)

  // Reload IDE -> retains Python 3 & code
  await page.reload()
  await plainEditor.waitFor()
  assert.equal(await page.locator('.language-trigger').innerText(), 'Python 3')
  assert.equal(await plainEditor.inputValue(), 'print("from-ide-python")\n')

  // Open Submit page for same problem -> shares exact Python 3 & code!
  await page.goto(`${base}/problems/draft-demo/submit`)
  await plainEditor.waitFor()
  assert.equal(await page.locator('.language-trigger').innerText(), 'Python 3')
  assert.equal(await plainEditor.inputValue(), 'print("from-ide-python")\n')

  // Switch to C++ 20 on Submit page, confirm replacing code, type new code and submit
  await page.locator('.language-trigger').click()
  await page.locator('.n-dropdown-option-body__label').getByText('C++', { exact: true }).hover()
  await page.locator('.n-dropdown-option-body__label').getByText('20', { exact: true }).click()
  await page.getByRole('dialog').getByRole('button', { name: '确定', exact: true }).click()
  await plainEditor.fill('// submitted from submit page\nint main() { return 0; }\n')
  await page.getByRole('button', { name: '提交', exact: true }).click()
  await page.waitForURL(`**/submissions/${id(90)}`)

  // Reopen IDE -> retains C++ 20 & submitted code, with only ONE current-language draft stored
  await page.goto(`${base}/problems/draft-demo/ide`)
  await plainEditor.waitFor()
  assert.equal(await page.locator('.language-trigger').innerText(), 'C++ 20')
  assert.equal(
    await plainEditor.inputValue(),
    '// submitted from submit page\nint main() { return 0; }\n',
  )
  const storedDraftKeys = await page.evaluate(() => {
    const keys = []
    for (let i = 0; i < localStorage.length; i += 1) {
      const k = localStorage.key(i)
      if (k?.startsWith('oj.submission-draft-v1:')) keys.push(k)
    }
    return keys
  })
  assert.equal(
    storedDraftKeys.length,
    1,
    'must store only one single current-language draft entry for the problem',
  )

  assert.deepEqual(pageErrors, [])
  await context.close()
  console.log(
    'PASS Global ripple, unified Google top bar + dim transition, zero Loading... text, and shared IDE/Submit code drafts',
  )
} finally {
  await browser.close()
}
