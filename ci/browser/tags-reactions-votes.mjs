// Exercise user tags, comment/floor emoji reactions, blog votes, and mixed tri-toggle states across light/dark and desktop/mobile.
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { chromium } from 'playwright'

const base = process.env.SMOKE_URL
const captureDir = process.env.CAPTURE_DIR || '/tmp/hsoj-captures'
assert(base)
await mkdir(captureDir, { recursive: true })

const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const actor = {
  id: id(1),
  email: 'admin@example.com',
  displayName: 'SiteAdmin',
  preferredLocale: 'zh-CN',
  role: 'admin',
  tags: ['维护者'],
  defaultCodeOpen: true,
  isActive: true,
  allowPermissions: [],
  denyPermissions: [],
}
const author = {
  id: id(2),
  email: 'setter@example.com',
  displayName: 'ProblemSetter',
  role: 'moderator',
  tags: ['出题人', 'ICPC'],
  isActive: true,
  createdAt: '2026-11-01T00:00:00Z',
  allowPermissions: [],
  denyPermissions: ['problem.create'],
  defaultPermissions: ['problem.create', 'contest.create', 'blog.create'],
}
const member = {
  id: id(3),
  email: 'member@example.com',
  displayName: 'Contestant',
  role: 'user',
  tags: ['ACM'],
  isActive: true,
  createdAt: '2026-11-02T00:00:00Z',
  allowPermissions: ['blog.create'],
  denyPermissions: [],
  defaultPermissions: ['problem.create'],
}
const users = [actor, author, member]

const postState = {
  id: id(10),
  authorId: author.id,
  authorDisplayName: author.displayName,
  authorRole: author.role,
  authorTags: author.tags,
  slug: 'tags-and-votes-post',
  title: 'User Tags & Reactions Showcase',
  body: 'Testing public **like / dislike** counts and user tags.',
  visibility: 'public',
  moderationState: 'published',
  isPinned: false,
  commentsLocked: false,
  revisionNo: 1,
  commentCount: 2,
  likeCount: 5,
  dislikeCount: 1,
  myVote: '',
  createdAt: '2026-11-20T00:00:00Z',
  updatedAt: '2026-11-20T00:00:00Z',
}

const sortReactions = (list) =>
  [...list].sort((a, b) => b.count - a.count || a.emoji.localeCompare(b.emoji))

const comments = [
  {
    id: id(20),
    floor: 1,
    authorId: author.id,
    authorDisplayName: author.displayName,
    authorRole: author.role,
    authorTags: author.tags,
    reactions: [
      { emoji: '🔥', count: 3, reacted: false },
      { emoji: '👍', count: 2, reacted: true },
    ],
    body: 'First comment with pre-sorted reactions.',
    revisionNo: 1,
    state: 'active',
    createdAt: '2026-11-20T01:00:00Z',
    updatedAt: '2026-11-20T01:00:00Z',
    childCount: 0,
  },
  {
    id: id(21),
    floor: 2,
    authorId: member.id,
    authorDisplayName: member.displayName,
    authorRole: member.role,
    authorTags: member.tags,
    reactions: [],
    body: 'Second comment ready for new emoji.',
    revisionNo: 1,
    state: 'active',
    createdAt: '2026-11-20T02:00:00Z',
    updatedAt: '2026-11-20T02:00:00Z',
    childCount: 0,
  },
]

const discussion = {
  id: id(30),
  authorId: author.id,
  authorDisplayName: author.displayName,
  authorRole: author.role,
  authorTags: author.tags,
  title: 'Discussion Tags & Floor Reactions',
  body: 'Discussion body.',
  isLocked: false,
  isPinned: false,
  moderationState: 'published',
  revisionNo: 1,
  floorCount: 1,
  createdAt: '2026-11-20T00:00:00Z',
  updatedAt: '2026-11-20T00:00:00Z',
}

const floors = [
  {
    id: id(31),
    floor: 1,
    authorId: member.id,
    authorDisplayName: member.displayName,
    authorRole: member.role,
    authorTags: member.tags,
    reactions: [{ emoji: '🚀', count: 4, reacted: false }],
    body: 'Floor one body.',
    revisionNo: 1,
    state: 'active',
    createdAt: '2026-11-20T01:00:00Z',
    updatedAt: '2026-11-20T01:00:00Z',
    childCount: 0,
  },
]

const token = `header.${Buffer.from(JSON.stringify({ sub: actor.id, exp: 1999999999 })).toString('base64url')}.signature`
const browser = await chromium.launch({ headless: true })
try {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1100 },
  })
  await context.addInitScript((tk) => {
    localStorage.setItem('oj.accessToken', tk)
    localStorage.setItem('oj.locale', 'zh-CN')
    if (!localStorage.getItem('oj.theme')) {
      localStorage.setItem('oj.theme', 'light')
    }
  }, token)

  await context.route(/\/api\//, async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    if (!url.pathname.startsWith('/api/')) return route.continue()
    const path = url.pathname.slice(4)
    const method = request.method()
    let data = { items: [] }

    if (path === '/auth/recaptcha-policy') {
      data = {
        deploymentEnabled: false,
        revision: { revisionNo: 1, enabled: {} },
        catalog: [],
      }
    } else if (path === '/auth/me') {
      data = actor
    } else if (path === '/auth/refresh') {
      data = { user: actor, accessToken: token }
    } else if (path === '/domains/0') {
      data = { id: '0', name: 'HsOJ', kind: 'global' }
    } else if (path === '/domains/0/me') {
      data = {
        domainId: '0',
        userId: actor.id,
        role: 'super_admin',
        allowPermissions: [],
        denyPermissions: [],
      }
    } else if (path === '/users') {
      data = { items: users, total: users.length, page: 1, pageSize: 20 }
    } else if (path.startsWith('/users/') && path.endsWith('/profile')) {
      const targetId = path.split('/')[2]
      const u = users.find((x) => x.id === targetId) ?? author
      data = {
        userId: u.id,
        displayName: u.displayName,
        bio: '',
        signature: 'Fixture bio',
        avatarUrl: '',
        role: u.role,
        tags: u.tags,
        updatedAt: '2026-11-20T00:00:00Z',
      }
    } else if (path === '/admin/users' && method === 'GET') {
      data = { items: users, total: users.length, page: 1, pageSize: 50 }
    } else if (path.endsWith('/tags') && method === 'PUT') {
      const targetId = path.split('/')[3]
      const body = request.postDataJSON()
      const u = users.find((x) => x.id === targetId)
      if (u) u.tags = [...(body.tags || [])]
      data = { userId: targetId, tags: body.tags || [] }
    } else if (path === '/blogs' && method === 'GET') {
      data = { items: [postState], nextCursor: '', total: 1 }
    } else if (path === '/submissions' && method === 'GET') {
      data = {
        items: [
          {
            id: id(90),
            userId: actor.id,
            problemId: id(91),
            problemSlug: 'p1000',
            problemTitle: 'A + B Problem',
            language: 'cpp/17',
            codeBytes: 1280,
            createdAt: '2026-11-20T03:00:00Z',
            updatedAt: '2026-11-20T03:00:02Z',
            currentRevisionId: id(92),
            currentRevision: {
              id: id(92),
              revisionNo: 1,
              trigger: 'submit',
              status: 'done',
              verdict: 'Accepted',
              verdictCode: 'accepted',
              score: 100,
              maxScore: 100,
              totalTimeMs: 12,
              maxTimeMs: 12,
              peakMemoryKb: 1024,
              createdAt: '2026-11-20T03:00:00Z',
              finishedAt: '2026-11-20T03:00:02Z',
              cases: [],
            },
            revisions: [],
          },
          {
            id: id(93),
            userId: author.id,
            problemId: id(91),
            problemSlug: 'p1000',
            problemTitle: 'A + B Problem',
            language: 'cpp/17',
            codeBytes: 512,
            createdAt: '2026-11-20T02:00:00Z',
            updatedAt: '2026-11-20T02:00:02Z',
            currentRevisionId: id(94),
            currentRevision: {
              id: id(94),
              revisionNo: 1,
              trigger: 'submit',
              status: 'done',
              verdict: 'Wrong Answer',
              verdictCode: 'wrong_answer',
              score: 0,
              maxScore: 100,
              totalTimeMs: 18,
              maxTimeMs: 18,
              peakMemoryKb: 1024,
              createdAt: '2026-11-20T02:00:00Z',
              finishedAt: '2026-11-20T02:00:02Z',
              cases: [],
            },
            revisions: [],
          },
        ],
        nextCursor: '',
        total: 2,
      }
    } else if (path === `/blogs/${postState.slug}` && method === 'GET') {
      data = { post: postState, revisions: [] }
    } else if (path === `/blogs/${postState.slug}/vote` && method === 'PUT') {
      const { vote } = request.postDataJSON()
      if (postState.myVote === 'like') postState.likeCount--
      if (postState.myVote === 'dislike') postState.dislikeCount--
      if (vote === 'like') {
        postState.likeCount++
        postState.myVote = 'like'
      } else if (vote === 'dislike') {
        postState.dislikeCount++
        postState.myVote = 'dislike'
      } else {
        postState.myVote = ''
      }
      data = {
        likeCount: postState.likeCount,
        dislikeCount: postState.dislikeCount,
        myVote: postState.myVote,
      }
    } else if (path === `/blogs/${postState.slug}/comments` && method === 'GET') {
      data = { items: comments, nextCursor: '', total: comments.length }
    } else if (
      path.startsWith(`/blogs/${postState.slug}/comments/`) &&
      path.endsWith('/reactions') &&
      method === 'PUT'
    ) {
      const replyId = path.split('/')[4]
      const { emoji, reacted } = request.postDataJSON()
      const c = comments.find((x) => x.id === replyId)
      let entry = c.reactions.find((r) => r.emoji === emoji)
      if (reacted) {
        if (!entry) {
          entry = { emoji, count: 0, reacted: false }
          c.reactions.push(entry)
        }
        if (!entry.reacted) {
          entry.count++
          entry.reacted = true
        }
      } else if (entry && entry.reacted) {
        entry.count--
        entry.reacted = false
        c.reactions = c.reactions.filter((r) => r.count > 0)
      }
      c.reactions = sortReactions(c.reactions)
      data = { reactions: c.reactions }
    } else if (path === '/discussions' && method === 'GET') {
      data = { items: [discussion], nextCursor: '', total: 1 }
    } else if (path === `/discussions/${discussion.id}` && method === 'GET') {
      data = { discussion, revisions: [] }
    } else if (
      path === `/discussions/${discussion.id}/replies` &&
      method === 'GET'
    ) {
      data = { items: floors, nextCursor: '', total: floors.length }
    } else if (
      path.startsWith(`/discussions/${discussion.id}/replies/`) &&
      path.endsWith('/reactions') &&
      method === 'PUT'
    ) {
      const replyId = path.split('/')[4]
      const { emoji, reacted } = request.postDataJSON()
      const f = floors.find((x) => x.id === replyId)
      let entry = f.reactions.find((r) => r.emoji === emoji)
      if (reacted && (!entry || !entry.reacted)) {
        if (!entry) {
          entry = { emoji, count: 0, reacted: false }
          f.reactions.push(entry)
        }
        entry.count++
        entry.reacted = true
      }
      f.reactions = sortReactions(f.reactions)
      data = { reactions: f.reactions }
    }

    await route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({ data }),
    })
  })

  const page = await context.newPage()
  page.setDefaultTimeout(12000)
  const errors = []
  const externalCdnHits = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('request', (req) => {
    if (req.url().includes('cdn.jsdelivr.net')) externalCdnHits.push(req.url())
  })

  // 1. Directory user tags & role colors (no role pill badges; topbar shows colored name + custom tags)
  await page.goto(`${base}/users`)
  await page.locator('.user-menu .user-identity-name.role-admin', { hasText: 'SiteAdmin' }).waitFor()
  await page.locator('.user-menu .user-custom-tag', { hasText: '维护者' }).waitFor()
  await page.locator('.user-list .user-identity-name.role-moderator', { hasText: 'ProblemSetter' }).first().waitFor()
  await page.locator('.user-list .user-identity-name.role-admin', { hasText: 'SiteAdmin' }).first().waitFor()
  await page.locator('.user-list .user-custom-tag', { hasText: '出题人' }).first().waitFor()
  assert.equal(await page.locator('.user-role-badge').count(), 0, 'role pill badges must be removed on non-ACL pages')

  // 1b. Submissions table preserves avatars AND shows colored usernames + custom tags + code length in KB
  await page.goto(`${base}/submissions`)
  await page.locator('.submission-row .record-avatar').first().waitFor()
  await page.locator('.submission-row .record-code-length', { hasText: '1.25 KB' }).waitFor()
  await page.locator('.submission-row .record-code-length', { hasText: '0.50 KB' }).waitFor()
  await page.locator('.submission-row .user-identity-name.role-admin', { hasText: 'SiteAdmin' }).waitFor()
  await page.locator('.submission-row .user-identity-name.role-moderator', { hasText: 'ProblemSetter' }).waitFor()
  await page.locator('.submission-row .user-custom-tag', { hasText: '出题人' }).waitFor()
  assert.equal(await page.locator('.user-role-badge').count(), 0)
  await page.screenshot({
    path: `${captureDir}/submissions-identity-light-desktop.png`,
    fullPage: true,
  })

  // 2. Blogs list + blog detail votes + comment reactions (light desktop)
  await page.goto(`${base}/blogs`)
  await page.locator('.blog-row-votes').getByText('5').first().waitFor()
  await page.locator('.blog-row-votes').getByText('1').first().waitFor()
  await page.goto(`${base}/blogs/${postState.slug}`)
  await page.locator('.blog-vote-bar').waitFor()
  const likeBtn = page.locator('.blog-vote-btn').first()
  const dislikeBtn = page.locator('.blog-vote-btn--dislike')
  await likeBtn.click()
  await likeBtn.locator('.vote-count', { hasText: '6' }).waitFor()
  await dislikeBtn.click()
  await likeBtn.locator('.vote-count', { hasText: '5' }).waitFor()
  await dislikeBtn.locator('.vote-count', { hasText: '2' }).waitFor()

  // Comment #1 pre-sorted descending (🔥 3 before 👍 2)
  const firstComment = page.locator('.reply-item').first()
  const counts1 = await firstComment
    .locator('.reaction-pill')
    .allInnerTexts()
  assert(counts1[0].includes('🔥') && counts1[0].includes('3'))
  assert(counts1[1].includes('👍') && counts1[1].includes('2'))
  // Follow-along 👍 changes count to 3; or toggle existing off -> 1 and 🔥 follow-along -> 4
  await firstComment.locator('.reaction-pill', { hasText: '🔥' }).click()
  await firstComment.locator('.reaction-pill', { hasText: '4' }).waitFor()

  // Comment #2 searchable full emoji-picker-element adds 🦄 (non-24-list emoji) offline via local JSON
  const secondComment = page.locator('.reply-item').nth(1)
  await secondComment.locator('.reaction-add-btn').click()
  const pickerPopover = page.locator('.reaction-picker-popover')
  await pickerPopover.waitFor()
  const pickerEl = pickerPopover.locator('emoji-picker')
  await pickerEl.waitFor()
  // Wait for emoji grid buttons inside shadow DOM to render from bundled Chinese CLDR data
  await pickerEl.locator('button.emoji').first().waitFor()
  const searchInput = pickerEl.locator('input[type="search"], #search')
  await searchInput.fill('独角兽')
  await pickerEl.locator('button.emoji', { hasText: '🦄' }).first().waitFor()
  await page.screenshot({
    path: `${captureDir}/emoji-picker-search-light-desktop.png`,
    fullPage: true,
  })
  await pickerEl.locator('button.emoji', { hasText: '🦄' }).first().click()
  await secondComment.locator('.reaction-pill', { hasText: '🦄' }).waitFor()
  assert.deepEqual(externalCdnHits, [], 'emoji picker must load bundled data locally without cdn.jsdelivr.net')
  await page.screenshot({
    path: `${captureDir}/blog-tags-reactions-light-desktop.png`,
    fullPage: true,
  })

  // Dark theme & mobile check for blog + reactions + open emoji picker clamping
  await page.getByRole('button', { name: '切换明暗主题', exact: true }).click()
  await page.waitForFunction(
    () => document.documentElement.dataset.theme === 'dark',
  )
  await page.setViewportSize({ width: 390, height: 844 })
  await secondComment.locator('.reaction-add-btn').click()
  await pickerEl.locator('button.emoji').first().waitFor()
  const pickerBox = await pickerPopover.boundingBox()
  assert(pickerBox && pickerBox.x >= 4 && pickerBox.x + pickerBox.width <= 388, 'mobile emoji picker must stay within viewport')
  await page.screenshot({
    path: `${captureDir}/emoji-picker-dark-mobile.png`,
    fullPage: true,
  })
  await page.keyboard.press('Escape')
  await pickerPopover.waitFor({ state: 'hidden' })
  assert(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
    'blog detail mobile horizontal overflow',
  )
  await page.screenshot({
    path: `${captureDir}/blog-tags-reactions-dark-mobile.png`,
    fullPage: true,
  })

  // 3. Mixed batch slider state in Admin Users Adjust dialog (desktop dark & light)
  await page.setViewportSize({ width: 1440, height: 1100 })
  await page.goto(`${base}/admin/users`)
  const row = (name) =>
    page.locator('.user-permission-management').getByRole('row').filter({ hasText: name }).last()
  await row('ProblemSetter').waitFor()
  await row('ProblemSetter').getByRole('checkbox').click()
  await row('Contestant').getByRole('checkbox').click()
  await page.getByRole('button', { name: '批量调整权限', exact: true }).click()
  const matrix = page.locator('.permission-dialog')
  await matrix.waitFor()
  const rowFor = (text) =>
    matrix.locator('.permission-item-row').filter({
      has: page.locator('.permission-item-name', { hasText: text }),
    })

  // Mixed defaults with NO manual overrides must remain uncolored default (pos-center)
  const contestCreateSlider = rowFor(/^创建$/).nth(1).locator('.permission-tri-toggle')
  assert.equal(await contestCreateSlider.getAttribute('data-state'), 'default')
  assert.equal(await contestCreateSlider.getAttribute('data-unchanged'), 'true')
  assert(
    await contestCreateSlider.evaluate(
      (el) =>
        el.classList.contains('state-default') &&
        el.classList.contains('pos-center'),
    ),
    'mixed defaults with no overrides stay uncolored centered default',
  )

  // Mixed overrides render blue center + unchanged badge, cycle back to mixed, and revert via button
  const blogCreateRow = rowFor(/^发布$/)
  const blogCreateSlider = blogCreateRow.locator('.permission-tri-toggle')
  assert.equal(
    await blogCreateSlider.getAttribute('data-state'),
    'mixed',
    'differing overrides render as blue centered mixed slider',
  )
  assert.equal(await blogCreateSlider.getAttribute('data-unchanged'), 'true')
  assert(
    await blogCreateSlider.evaluate((el) => el.classList.contains('pos-center')),
  )
  await blogCreateSlider.click()
  assert.equal(await blogCreateSlider.getAttribute('data-state'), 'default')
  assert.equal(await blogCreateSlider.getAttribute('data-unchanged'), 'false')
  await blogCreateSlider.click()
  assert.equal(await blogCreateSlider.getAttribute('data-state'), 'allow')
  await blogCreateSlider.click()
  assert.equal(await blogCreateSlider.getAttribute('data-state'), 'deny')
  await blogCreateSlider.click()
  assert.equal(
    await blogCreateSlider.getAttribute('data-state'),
    'mixed',
    'mixed stays reachable in click cycle',
  )
  assert.equal(await blogCreateSlider.getAttribute('data-unchanged'), 'true')

  // Toggle Problem.create to allow so one changed row + mixed/default rows appear in capture
  const problemCreateSlider = rowFor(/^创建$/).first().locator('.permission-tri-toggle')
  await problemCreateSlider.click()
  assert.equal(await problemCreateSlider.getAttribute('data-unchanged'), 'false')
  await blogCreateRow.scrollIntoViewIfNeeded()
  await page.screenshot({
    path: `${captureDir}/adjust-modal-mixed-dark-desktop.png`,
    fullPage: true,
  })
  await problemCreateSlider.locator('..').locator('.tri-reset-btn').click()
  assert.equal(await problemCreateSlider.getAttribute('data-unchanged'), 'true')
  await matrix.getByRole('button', { name: '取消', exact: true }).click()
  await matrix.waitFor({ state: 'hidden' })

  // Switch back to light, inspect single-user Adjust with Tags + sliders + capture mobile
  await page.getByRole('button', { name: '切换明暗主题', exact: true }).click()
  await page.waitForFunction(
    () => document.documentElement.dataset.theme === 'light',
  )
  await row('ProblemSetter')
    .getByRole('button', { name: '调整权限', exact: true })
    .click()
  await matrix.waitFor()
  await page.screenshot({
    path: `${captureDir}/adjust-modal-light-desktop.png`,
    fullPage: true,
  })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.screenshot({
    path: `${captureDir}/adjust-modal-light-mobile.png`,
    fullPage: true,
  })

  // 4. Discussion detail floor reaction & tags
  await page.setViewportSize({ width: 1440, height: 1100 })
  await page.goto(`${base}/discussions/${discussion.id}`)
  const floorRow = page.locator('.reply-item').first()
  await floorRow.locator('.user-custom-tag', { hasText: 'ACM' }).waitFor()
  await floorRow.locator('.reaction-pill', { hasText: '🚀' }).click()
  await floorRow.locator('.reaction-pill', { hasText: '5' }).waitFor()

  assert.deepEqual(errors, [])
  console.log('PASS user tags, comment/floor emoji reactions, blog votes, and mixed tri-toggle sliders')
} finally {
  await browser.close()
}
