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
  bankId: id(2),
  bank: { id: id(2), slug: 'main', displayName: 'Main', isPrimary: true, isEnabled: true },
  languages,
  currentRevisionId: id(11),
  currentRevision: {
    id: id(11),
    revisionNo: 1,
    state: 'active',
    typeCode: 'traditional',
    typeConfig: {},
    timeLimitMs: 1000,
    memoryLimitKb: 262144,
    branches: [
      {
        branch: 'Default',
        language: 'zh-CN',
        title: 'Demo Problem',
        statementMode: 'standard',
        statement: 'Statement content.',
        inputSpec: 'Two integers $a, b$.',
        outputSpec: 'Print $a + b$.',
        constraints: '$1 \\le a, b \\le 10^9$',
        samples: [{ input: '1 2\n', output: '3\n' }],
      },
    ],
  },
  revisions: [],
  permissions: { edit: true, assignPermissions: false },
  tags: [],
}

const sampleSubmissionId = id(80)
const failingSubmissionId = id(89)
const sampleSubmission = {
  id: sampleSubmissionId,
  userId: user.id,
  problemSlug: 'draft-demo',
  problemId: problemDetail.id,
  problemTitle: 'Demo Problem',
  language: 'cpp/17',
  source: 'int main() { return 0; }',
  sourceAvailable: true,
  codePermission: 'owner',
  createdAt: '2026-11-22T12:00:00Z',
  currentRevision: {
    id: id(81),
    revisionNo: 1,
    trigger: 'submit',
    status: 'done',
    verdict: 'accepted',
    verdictCode: 'accepted',
    score: 100,
    maxScore: 100,
    totalTimeMs: 44,
    maxTimeMs: 14,
    peakMemoryKb: 2048,
    createdAt: '2026-11-22T12:00:00Z',
    finishedAt: '2026-11-22T12:00:01Z',
    cases: [
      { caseId: id(82), caseNo: 1, status: 'done', verdictCode: 'accepted', verdict: 'accepted', score: 25, maxScore: 25, timeMs: 10, memoryKb: 1024 },
      { caseId: id(83), caseNo: 2, status: 'done', verdictCode: 'accepted', verdict: 'accepted', score: 25, maxScore: 25, timeMs: 11, memoryKb: 1024 },
      { caseId: id(84), caseNo: 3, status: 'done', verdictCode: 'accepted', verdict: 'accepted', score: 25, maxScore: 25, timeMs: 12, memoryKb: 2048 },
      { caseId: id(85), caseNo: 4, status: 'done', verdictCode: 'accepted', verdict: 'accepted', score: 25, maxScore: 25, timeMs: 14, memoryKb: 2048 },
    ],
  },
  revisions: [],
}

const deferred = () => {
  let resolve
  const promise = new Promise((done) => {
    resolve = done
  })
  return { promise, resolve }
}

const gates = new Map()
const getCounts = new Map()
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
    if (request.method() === 'GET') {
      getCounts.set(path, (getCounts.get(path) ?? 0) + 1)
    }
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

    if (path === `/submissions/${failingSubmissionId}`) {
      return route.fulfill({
        status: 500,
        contentType: 'application/json',
        body: JSON.stringify({ error: { code: 'internal_error', message: 'fixture failure' } }),
      })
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
    else if (path === '/problems/catalog/banks')
      data = { items: [problemDetail.bank] }
    else if (path === '/problems/catalog/types')
      data = { items: [{ code: 'traditional', displayName: 'Traditional', isEnabled: true }] }
    else if (path === '/problems/catalog/languages')
      data = { items: languages }
    else if (path === '/problems')
      data = { items: [problemDetail], total: 1, page: 1, pageSize: 50 }
    else if (path === '/problems/draft-demo') data = problemDetail
    else if (path === '/problems/draft-demo/editor') data = problemDetail
    else if (path === '/submissions' && request.method() === 'GET')
      data = {
        items: [
          sampleSubmission,
          { ...sampleSubmission, id: failingSubmissionId },
        ],
        total: 2,
        page: 1,
        pageSize: 50,
      }
    else if (path === `/submissions/${sampleSubmissionId}`) data = sampleSubmission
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

  // 1) Slow route navigation stays on old page + native Navigation API spinner + ripple + global bar & dim
  await page.goto(`${base}/problems`)
  await page.getByText('Demo Problem', { exact: true }).waitFor()

  // Hold detail fetch when navigating from list -> detail
  const detailCountBefore = getCounts.get('/problems/draft-demo') ?? 0
  const detailGate = deferred()
  gates.set('GET /problems/draft-demo', detailGate)
  await page.getByText('Demo Problem', { exact: true }).click()
  await page.waitForFunction(
    () =>
      document.querySelector('.page-transition-bar.is-visible') !== null &&
      document.querySelector('.page-transition-scrim.is-active') !== null,
  )
  assert((await page.evaluate(() => window.__rippleSpawns)) >= 1, 'clicking problem link must trigger Android ripple')
  assert.equal(
    await page.evaluate(() => new URL(window.location.href).pathname),
    '/problems',
    'must remain on previous page (/problems) until target API completes',
  )
  assert(
    await page.getByText('Demo Problem', { exact: true }).isVisible(),
    'previous page content must stay visible while waiting for next page API',
  )
  assert.equal(
    await page.evaluate(() => Boolean(window.navigation?.transition)),
    true,
    'browser native Navigation API transition must be active while waiting for API',
  )
  await assertNoLoadingText('ProblemDetail loading')
  await page.screenshot({ path: `${screenshotDir}/transition-light-desktop.png` })

  detailGate.resolve()
  await page.getByText('Statement content.', { exact: true }).waitFor()
  await page.waitForFunction(
    () =>
      !document.querySelector('.page-transition-bar.is-visible') &&
      !document.querySelector('.page-transition-scrim.is-active'),
  )
  assert.equal(
    (getCounts.get('/problems/draft-demo') ?? 0) - detailCountBefore,
    1,
    'prefetched problem detail must be consumed once without duplicate GET',
  )
  assert.equal(
    await page.evaluate(() => Boolean(window.navigation?.transition)),
    false,
    'browser native Navigation API transition must stop once page switches',
  )

  // 1b) ProblemDetail -> ProblemEdit: stays on ProblemDetail until editor API completes, then renders ALL sections + md-editor-v3 immediately!
  const editorCountBefore = getCounts.get('/problems/draft-demo/editor') ?? 0
  const editGate = deferred()
  gates.set('GET /problems/draft-demo/editor', editGate)
  await page.locator('.side-action--edit').click()
  await page.waitForFunction(
    () =>
      document.querySelector('.page-transition-bar.is-visible') !== null &&
      document.querySelector('.page-transition-scrim.is-active') !== null,
  )
  assert(
    await page.getByText('Statement content.', { exact: true }).isVisible(),
    'must stay on ProblemDetail while editor snapshot is still loading',
  )
  assert.equal(
    await page.locator('.statement-title-input').count(),
    0,
    'must not expose partial ProblemEditPage before editor snapshot arrives',
  )
  assert.equal(
    await page.evaluate(() => Boolean(window.navigation?.transition)),
    true,
    'browser native loading transition must run while ProblemEdit API is pending',
  )
  editGate.resolve()
  await page.waitForURL('**/problems/draft-demo/edit')
  await page.locator('.statement-title-input').waitFor()
  assert.equal(
    await page.locator('.statement-title-input').inputValue(),
    'Demo Problem',
    'ProblemEdit title must be immediately populated on switch',
  )
  assert.equal(
    await page.locator('.statement-editor .md-editor').count(),
    5,
    'all 5 statement/input/output/sample-explanation/constraints md-editor sections must render immediately on switch',
  )
  assert.equal(
    (getCounts.get('/problems/draft-demo/editor') ?? 0) - editorCountBefore,
    1,
    'ProblemEdit must consume prefetched snapshot without duplicate GET',
  )

  // 1c) Submissions list -> SubmissionDetail: stays on Submissions list until API returns, then shows ALL 4 .case-tile blocks immediately!
  await page.goto(`${base}/submissions`)
  const subLink = page.locator(`a[href="/submissions/${sampleSubmissionId}"]`).first()
  await subLink.waitFor()
  const subCountBefore = getCounts.get(`/submissions/${sampleSubmissionId}`) ?? 0
  const subGate = deferred()
  gates.set(`GET /submissions/${sampleSubmissionId}`, subGate)
  await subLink.click()
  await page.waitForFunction(
    () =>
      document.querySelector('.page-transition-bar.is-visible') !== null &&
      document.querySelector('.page-transition-scrim.is-active') !== null,
  )
  assert.equal(
    await page.evaluate(() => new URL(window.location.href).pathname),
    '/submissions',
    'must stay on Submissions list while submission detail API is pending',
  )
  assert.equal(
    await page.locator('.case-tile').count(),
    0,
    'submission detail must not mount before API response arrives',
  )
  assert.equal(
    await page.evaluate(() => Boolean(window.navigation?.transition)),
    true,
    'browser native loading transition must run while submission API is pending',
  )
  subGate.resolve()
  await page.waitForURL(`**/submissions/${sampleSubmissionId}`)
  assert.equal(
    await page.locator('.case-tile').count(),
    4,
    'all 4 test-case tiles must already be rendered immediately on entering SubmissionDetail',
  )
  assert.equal(
    (getCounts.get(`/submissions/${sampleSubmissionId}`) ?? 0) - subCountBefore,
    1,
    'SubmissionDetail must consume prefetched response without duplicate GET',
  )
  assert(
    await page.evaluate(() => Boolean(window.history.state?.back)),
    'history.state.back must remain intact after native Navigation API transition',
  )

  // 1d) Error path (500): stays on Submissions list while pending, then cleanly switches to error/retry UI with single GET
  await page.goto(`${base}/submissions`)
  const failLink = page.locator(`a[href="/submissions/${failingSubmissionId}"]`).first()
  await failLink.waitFor()
  const failCountBefore = getCounts.get(`/submissions/${failingSubmissionId}`) ?? 0
  const failGate = deferred()
  gates.set(`GET /submissions/${failingSubmissionId}`, failGate)
  await failLink.click()
  await page.waitForFunction(
    () => document.querySelector('.page-transition-scrim.is-active') !== null,
  )
  failGate.resolve()
  await page.waitForURL(`**/submissions/${failingSubmissionId}`)
  await page.locator('.status-card button').waitFor()
  assert.equal(
    (getCounts.get(`/submissions/${failingSubmissionId}`) ?? 0) - failCountBefore,
    1,
    'prefetched error must be handed off once without duplicate GET',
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
    await page.getByText('Blog detail body.', { exact: true }).isVisible(),
    'blog detail must stay visible while slow blogs list is loading',
  )
  assert(
    (await page.evaluate(() => window.__rippleSpawns)) > beforeBackRipples,
    'clicking back-link must trigger Android ripple',
  )
  await assertNoLoadingText('Blogs list loading via back-link')
  assert.equal(
    await page.evaluate(() => new URL(window.location.href).pathname),
    '/blogs/hello-blog',
    'must remain on blog detail URL until blogs list API completes',
  )
  assert.equal(
    await page.getByRole('heading', { name: '博客', exact: true }).count(),
    0,
    'Blogs list must not mount or flash empty state while loading',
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
