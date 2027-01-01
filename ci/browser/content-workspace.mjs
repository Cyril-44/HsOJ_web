// Local API fixture for content revision drawers, reply search and threaded context.
import assert from 'node:assert/strict'
import { chromium } from 'playwright'

const base = process.env.SMOKE_URL
assert(base)
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const owner = {
  id: id(1),
  displayName: 'Content Owner',
  role: 'user',
  isActive: true,
  siteAllowPermissions: [],
  siteDenyPermissions: [],
}
const viewer = {
  id: id(2),
  displayName: 'Content Viewer',
  role: 'user',
  isActive: true,
  siteAllowPermissions: [],
  siteDenyPermissions: [],
}
const moderator = {
  id: id(4),
  displayName: 'Content Moderator',
  role: 'admin',
  isActive: true,
  siteAllowPermissions: [],
  siteDenyPermissions: [],
}
const now = '2026-11-06T10:00:00Z'
const post = {
  id: id(10),
  authorId: owner.id,
  slug: 'content-fixture',
  title: 'Revision workspace',
  body: 'Latest blog body',
  visibility: 'public',
  moderationState: 'published',
  isPinned: false,
  commentsLocked: false,
  revisionNo: 2,
  commentCount: 3,
  createdAt: now,
  updatedAt: now,
}
const discussion = {
  id: id(20),
  authorId: owner.id,
  title: 'Discussion workspace',
  body: 'Latest discussion body',
  revisionNo: 2,
  floorCount: 3,
  isLocked: false,
  isPinned: false,
  moderationState: 'published',
  createdAt: now,
  updatedAt: now,
}
const replies = [
  {
    id: id(30),
    floor: 1,
    authorId: id(3),
    authorDisplayName: 'Other Author',
    body: 'Root reply with searchable phrase',
    revisionNo: 2,
    state: 'active',
    createdAt: now,
    updatedAt: now,
    childCount: 1,
  },
  {
    id: id(31),
    floor: 2,
    parentId: id(30),
    parent: {
      id: id(30),
      floor: 1,
      authorId: id(3),
      authorDisplayName: 'Other Author',
    },
    authorId: owner.id,
    authorDisplayName: 'Content Owner',
    body: 'Nested response',
    revisionNo: 1,
    state: 'active',
    createdAt: now,
    updatedAt: now,
    childCount: 1,
  },
  {
    id: id(32),
    floor: 3,
    parentId: id(31),
    parent: {
      id: id(31),
      floor: 2,
      authorId: owner.id,
      authorDisplayName: 'Content Owner',
    },
    authorId: viewer.id,
    authorDisplayName: 'Content Viewer',
    body: 'Deepest response',
    revisionNo: 1,
    state: 'active',
    createdAt: now,
    updatedAt: now,
    childCount: 0,
  },
]
replies[0].authorId = owner.id
replies[0].authorDisplayName = owner.displayName
const revision = (n, body, title = undefined) => ({
  id: id(100 + n),
  revisionNo: n,
  title,
  body,
  state: n === 2 ? 'active' : 'superseded',
  changedBy: owner.id,
  reason: `revision ${n}`,
  createdAt: now,
})
const revisionMeta = ({
  id: revisionId,
  revisionNo,
  state,
  changedBy,
  reason,
  createdAt,
  title,
  visibility,
}) => ({
  id: revisionId,
  revisionNo,
  state,
  changedBy,
  reason,
  createdAt,
  ...(title === undefined ? {} : { title }),
  ...(visibility === undefined ? {} : { visibility }),
})
const calls = []
const restoreWrites = []
let moderatorLockWrites = 0
let blogSettingWrites = 0
let holdDiscussionChild = false
const deferred = () => {
  let resolve
  const promise = new Promise((done) => {
    resolve = done
  })
  return { promise, resolve }
}
const discussionChildStarted = deferred()
const discussionChildGate = deferred()
const tokens = Object.fromEntries(
  [owner, viewer, moderator].map((user) => [
    user.id,
    `header.${Buffer.from(JSON.stringify({ sub: user.id, exp: 1999999999 })).toString('base64url')}.signature`,
  ]),
)
const actorFor = (request) => {
  const payload = request
    .headers()
    .authorization?.replace(/^Bearer\s+/i, '')
    ?.split('.')[1]
  try {
    const subject = JSON.parse(Buffer.from(payload, 'base64url').toString()).sub
    return (
      [owner, viewer, moderator].find((user) => user.id === subject) ?? owner
    )
  } catch {
    return owner
  }
}
const json = (data) => ({
  contentType: 'application/json',
  body: JSON.stringify({ data }),
})
const failure = (status, code) => ({
  status,
  contentType: 'application/json',
  body: JSON.stringify({ error: { code, message: code } }),
})
const browser = await chromium.launch({ headless: true })
try {
  const context = await browser.newContext({
    viewport: { width: 1400, height: 950 },
  })
  await context.addInitScript(
    ({ token }) => {
      localStorage.setItem('oj.accessToken', token)
      localStorage.setItem('oj.locale', 'en-US')
      localStorage.setItem('oj.theme', 'dark')
    },
    { token: tokens[viewer.id] },
  )
  await context.route(/\/api\//, async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    if (!url.pathname.startsWith('/api/')) return route.continue()
    const path = url.pathname.slice(4)
    const method = request.method()
    const actor = actorFor(request)
    calls.push({
      path,
      method,
      actor: actor.id,
      query: Object.fromEntries(url.searchParams),
    })
    let data = { items: [], total: 0, page: 1, pageSize: 20 }
    if (path === '/auth/me') data = actor
    else if (path === `/users/${owner.id}/profile`)
      data = { ...owner, avatarUrl: `/assets/${id(99)}` }
    else if (path === `/personal/files/${id(99)}/raw`)
      return route.fulfill({
        contentType: 'image/svg+xml',
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><circle fill="teal" cx="16" cy="16" r="16"/></svg>',
      })
    else if (path === '/auth/recaptcha-policy')
      data = {
        deploymentEnabled: false,
        groups: [],
        revision: { revisionNo: 1, enabled: {} },
        catalog: [],
      }
    else if (path === `/blogs/${post.slug}` && method === 'GET')
      data = { post, revisions: [] }
    else if (
      path.startsWith(`/blogs/${post.slug}/revisions/`) &&
      path.endsWith('/restore') &&
      method === 'POST'
    ) {
      restoreWrites.push(path)
      Object.assign(post, { revisionNo: 3, body: 'Earlier blog body' })
      data = { post }
    } else if (path === `/blogs/${post.slug}/revisions` && method === 'GET') {
      if (actor.id !== owner.id) return route.fulfill(failure(403, 'forbidden'))
      data = {
        items: [
          revision(2, post.body, post.title),
          revision(1, 'Earlier blog body', 'Earlier title'),
        ].map(revisionMeta),
        total: 2,
        page: Number(url.searchParams.get('page') || 1),
        pageSize: 20,
      }
    } else if (
      path.startsWith(`/blogs/${post.slug}/revisions/`) &&
      method === 'GET'
    ) {
      if (actor.id !== owner.id) return route.fulfill(failure(403, 'forbidden'))
      const n = Number(path.split('/').at(-1))
      data = {
        revision: revision(
          n,
          n === 1 ? 'Earlier blog body' : post.body,
          n === 1 ? 'Earlier title' : post.title,
        ),
      }
    } else if (path === `/discussions/${discussion.id}` && method === 'GET')
      data = { discussion, revisions: [] }
    else if (
      path === `/discussions/${discussion.id}/revisions` &&
      method === 'GET'
    )
      data = {
        items: [
          revision(2, discussion.body, discussion.title),
          revision(1, 'Earlier discussion body', 'Earlier discussion'),
        ].map(revisionMeta),
        total: 2,
        page: Number(url.searchParams.get('page') || 1),
        pageSize: 20,
      }
    else if (
      path.startsWith(`/discussions/${discussion.id}/revisions/`) &&
      method === 'GET'
    ) {
      const n = Number(path.split('/').at(-1))
      data = {
        revision: revision(
          n,
          n === 1 ? 'Earlier discussion body' : discussion.body,
          n === 1 ? 'Earlier discussion' : discussion.title,
        ),
      }
    } else if (
      path === `/blogs/${post.slug}/comments` ||
      path === `/discussions/${discussion.id}/replies`
    ) {
      const q = (url.searchParams.get('q') || '').toLowerCase()
      const parentId = url.searchParams.get('parentId')
      const view = url.searchParams.get('view') || 'linear'
      let selected = replies.filter(
        (reply) => !q || reply.body.toLowerCase().includes(q),
      )
      if (parentId)
        selected = replies.filter((reply) => reply.parentId === parentId)
      else if (view === 'tree' && !q)
        selected = replies.filter((reply) => !reply.parentId)
      const page = Number(url.searchParams.get('page') || 1)
      const pageSize = Number(url.searchParams.get('pageSize') || 20)
      data = {
        items: selected.slice((page - 1) * pageSize, page * pageSize),
        total: selected.length,
        page,
        pageSize,
      }
      if (
        holdDiscussionChild &&
        path === `/discussions/${discussion.id}/replies` &&
        parentId === id(30)
      ) {
        holdDiscussionChild = false
        discussionChildStarted.resolve()
        await discussionChildGate.promise
      }
    } else if (
      path.startsWith(`/blogs/${post.slug}/comments/`) ||
      path.startsWith(`/discussions/${discussion.id}/replies/`)
    ) {
      const floorId = path.split('/')[4]
      if (path.endsWith('/revisions') && method === 'GET')
        data = {
          items: [
            {
              id: id(201),
              revisionNo: 2,
              state: 'active',
              changedBy: replies[0].authorId,
              createdAt: now,
            },
            {
              id: id(200),
              revisionNo: 1,
              state: 'superseded',
              changedBy: replies[0].authorId,
              createdAt: now,
            },
          ],
          total: 2,
          page: 1,
          pageSize: 20,
        }
      else if (/\/revisions\/\d+$/.test(path) && method === 'GET') {
        const n = Number(path.split('/').at(-1))
        data = {
          revision: {
            id: id(200 + n - 1),
            revisionNo: n,
            body:
              n === 1
                ? 'Earlier reply body'
                : 'Root reply with searchable phrase',
            state: n === 2 ? 'active' : 'superseded',
            changedBy: replies[0].authorId,
            createdAt: now,
          },
        }
      } else data = replies.find((item) => item.id === floorId) ?? replies[0]
    } else if (
      path.startsWith(`/blogs/${post.slug}/revisions/`) &&
      method === 'POST'
    )
      data = { post }
    await route.fulfill(json(data))
  })

  const viewerPage = await context.newPage()
  await viewerPage.goto(`${base}/blogs/${post.slug}`)
  await viewerPage.getByText('Latest blog body', { exact: true }).waitFor()
  assert.equal(
    await viewerPage
      .getByRole('button', { name: 'Revision history', exact: true })
      .count(),
    0,
    'blog viewer must not get history controls',
  )
  assert.equal(
    await viewerPage.locator('.content-actions button').count(),
    0,
    'blog viewer must not get page management controls',
  )
  assert.equal(
    await viewerPage.locator('.blog-moderation').count(),
    0,
    'moderation is not shown in a separate card',
  )
  assert.equal(
    calls.filter((call) => call.path === `/blogs/${post.slug}/revisions`)
      .length,
    0,
    'blog viewer must not request private history',
  )
  const reply = viewerPage.locator(`#reply-${id(30)}`)
  const revisionInput = reply.getByRole('spinbutton', {
    name: 'Revision number',
  })
  assert.equal(await revisionInput.inputValue(), '2', 'latest is selected by default')
  assert.equal(await reply.locator('.message-avatar').count(), 0)
  assert.equal(
    calls.filter((call) => call.path.startsWith(`/blogs/${post.slug}/comments/${id(30)}/revisions`)).length,
    0,
    'showing the current reply does not fetch revision history',
  )
  assert.equal(
    await reply.locator('.markdown-body').count(),
    1,
    'reply history renders one body, not latest plus preview',
  )
  await reply
    .getByText('Root reply with searchable phrase', { exact: true })
    .last()
    .waitFor()
  await reply
    .getByRole('button', { name: 'Previous version', exact: true })
    .click()
  await reply.getByText('Historical preview · read only').waitFor()
  await reply.getByText('Earlier reply body', { exact: true }).waitFor()
  assert.equal(
    calls.filter((call) => call.path === `/blogs/${post.slug}/comments/${id(30)}/revisions/1` && call.actor === viewer.id).length,
    1,
    'authorized parent viewer loads only the selected older revision once',
  )
  await revisionInput.fill('2')
  await revisionInput.press('Enter')
  assert.equal(await revisionInput.inputValue(), '2')
  await reply.getByText('Root reply with searchable phrase', { exact: true }).last().waitFor()
  assert.equal(
    calls.filter((call) => call.path.startsWith(`/blogs/${post.slug}/comments/${id(30)}/revisions`)).length,
    1,
    'typing the latest version returns to the local current reply without another read',
  )
  await revisionInput.fill('1')
  await revisionInput.press('Enter')
  await reply.getByText('Earlier reply body', { exact: true }).waitFor()
  assert.equal(
    await revisionInput.evaluate((input) => input === document.activeElement),
    true,
    'revision input keeps keyboard focus while switching versions',
  )
  assert.equal(
    await reply.locator('.markdown-body').count(),
    1,
    'switching reply versions keeps a single displayed body',
  )
  assert.equal(
    await reply.getByRole('button', { name: 'Restore', exact: true }).count(),
    0,
    'viewer cannot restore reply history',
  )
  const search = viewerPage.getByRole('search').getByRole('searchbox')
  const searchButton = viewerPage
    .getByRole('search')
    .getByRole('button', { name: 'Search', exact: true })
  const connectedSearch = await search.evaluate((input) => {
    const button = input.parentElement?.querySelector('button')
    const inputRect = input.getBoundingClientRect()
    const buttonRect = button?.getBoundingClientRect()
    return {
      inputWidth: inputRect.width,
      buttonWidth: buttonRect?.width ?? 0,
      gap: buttonRect ? buttonRect.left - inputRect.right : Infinity,
    }
  })
  assert(connectedSearch.inputWidth > 200, 'reply search fills the workspace')
  assert(
    connectedSearch.buttonWidth >= 80,
    'reply search button keeps its target width',
  )
  assert(
    Math.abs(connectedSearch.gap) <= 1,
    'reply search field and button are joined',
  )
  await viewerPage.setViewportSize({ width: 390, height: 844 })
  const mobileLayout = await viewerPage.evaluate(() => {
    const input = document.querySelector('.reply-search input[type="search"]')
    const button = document.querySelector('.reply-search button')
    const list = document.querySelector('.reply-workspace')
    const composer = document.querySelector('.reply-composer')
    if (!input || !button || !list || !composer) return null
    const inputRect = input.getBoundingClientRect()
    const buttonRect = button.getBoundingClientRect()
    return {
      inputWidth: inputRect.width,
      joinedGap: buttonRect.left - inputRect.right,
      composerGap:
        composer.getBoundingClientRect().top -
        list.getBoundingClientRect().bottom,
    }
  })
  assert(mobileLayout, 'mobile reply workspace controls are present')
  assert(mobileLayout.inputWidth > 100, 'mobile reply search remains usable')
  assert(
    Math.abs(mobileLayout.joinedGap) <= 1,
    'mobile reply search controls remain joined',
  )
  assert(
    mobileLayout.composerGap >= 15,
    'mobile composer remains separated from replies',
  )
  await viewerPage.setViewportSize({ width: 1400, height: 950 })
  await search.fill('nested response')
  await searchButton.click()
  await viewerPage.waitForFunction(() =>
    new URL(location.href).pathname.includes('/blogs/'),
  )
  assert(
    calls.some(
      (call) =>
        call.path === `/blogs/${post.slug}/comments` &&
        call.query.q === 'nested response',
    ),
    'reply search must be sent to the server',
  )
  const searched = viewerPage
    .locator('.reply-item')
    .filter({ hasText: 'Nested response' })
    .first()
  await searched.locator('.reply-parent').click()
  assert(
    calls.some(
      (call) => call.path === `/blogs/${post.slug}/comments/${id(30)}` && call.method === 'GET',
    ),
    'an off-page parent target must be loaded directly',
  )

  // Hold A's vote response until another slug has loaded in this document.
  const delayedVote = Promise.withResolvers()
  await viewerPage.route('**/blogs/second-post', route =>
    route.fulfill(json({ post: { ...post, slug: 'second-post', id: id(81), likeCount: 7 }, revisions: [] })),
  )
  await viewerPage.route('**/blogs/second-post/comments*', route =>
    route.fulfill(json({ items: [], total: 0 })),
  )
  await viewerPage.route(`**/blogs/${post.slug}/vote`, async route => {
    await delayedVote.promise
    await route.fulfill(json({ likeCount: 999, dislikeCount: 0, myVote: 'like' }))
  })
  const voting = viewerPage.waitForRequest(`**/blogs/${post.slug}/vote`)
  await viewerPage.locator('.blog-vote-btn').first().click()
  await voting
  await viewerPage.evaluate(() => {
    history.pushState(history.state, '', '/blogs/second-post')
    dispatchEvent(new PopStateEvent('popstate', { state: history.state }))
  })
  const likes = viewerPage.locator('.blog-vote-btn').first()
  await likes.locator('.vote-count', { hasText: '7' }).waitFor()
  const response = viewerPage.waitForResponse(`**/blogs/${post.slug}/vote`)
  delayedVote.resolve()
  await (await response).finished()
  await viewerPage.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  assert.equal(await likes.locator('.vote-count').innerText(), '7')
  assert(await likes.isEnabled())
  await viewerPage.goto(`${base}/discussions/${discussion.id}`)
  await viewerPage
    .getByText('Latest discussion body', { exact: true })
    .waitFor()
  const bubbles = viewerPage.locator('.discussion-bubble')
  await bubbles.nth(3).waitFor()
  await bubbles.locator('.message-avatar img').nth(2).waitFor()
  assert.equal(
    calls.filter((call) => call.path === `/personal/files/${id(99)}/raw`).length,
    1,
    'the opening post and replies share one avatar per author',
  )
  assert.equal(await bubbles.locator('time[title]').count(), 4)
  assert(
    await bubbles.evaluateAll((rows) =>
      rows.every((row) => {
        const avatar = row.querySelector('.message-avatar').getBoundingClientRect()
        const bubble = row.querySelector('.message-bubble').getBoundingClientRect()
        return (
          avatar.right <= bubble.left &&
          Math.abs(avatar.top - bubble.top) < 1 &&
          Math.abs(bubble.right - row.getBoundingClientRect().right) < 1
        )
      }),
    ),
    'all discussion authors have a top-left avatar and a full-width bubble',
  )
  const discussionActions = viewerPage.locator('.content-actions')
  assert.equal(
    await discussionActions
      .getByRole('button', { name: 'Edit', exact: true })
      .count(),
    0,
    'discussion viewer must not get author editing controls',
  )
  assert.equal(
    await discussionActions
      .getByRole('button', { name: 'Lock', exact: true })
      .count(),
    0,
    'discussion viewer must not get moderation controls',
  )
  assert.equal(
    await viewerPage.locator('.discussion-moderation').count(),
    0,
    'discussion moderation is not shown in a separate card',
  )
  await viewerPage
    .getByRole('button', { name: 'Revision history', exact: true })
    .click()
  await viewerPage
    .getByRole('dialog', { name: 'Revision history' })
    .getByText('Latest discussion body', { exact: true })
    .waitFor()
  assert(
    calls.some(
      (call) =>
        call.path === `/discussions/${discussion.id}/revisions` &&
        call.actor === viewer.id,
    ),
    'authorized discussion viewer can read OP history',
  )
  await viewerPage.keyboard.press('Escape')
  await viewerPage
    .getByRole('button', { name: 'Threaded', exact: true })
    .click()
  await viewerPage
    .locator('.reply-item')
    .filter({ hasText: 'Root reply with searchable phrase' })
    .getByRole('button', { name: /1/ })
    .click()
  await viewerPage.getByText('Nested response', { exact: true }).waitFor()
  assert(
    calls.some(
      (call) =>
        call.path === `/discussions/${discussion.id}/replies` &&
        call.query.parentId === id(30),
    ),
    'thread expansion loads immediate children server-side',
  )
  await viewerPage.getByRole('button', { name: 'Collapse all' }).click()
  assert.equal(
    await viewerPage.getByText('Nested response', { exact: true }).count(),
    0,
    'collapse all hides the loaded nested branch',
  )
  await viewerPage.getByRole('button', { name: 'Expand all' }).click()
  await viewerPage.getByText('Deepest response', { exact: true }).waitFor()
  const cachedChildFetches = calls.filter(
    (call) =>
      call.path === `/discussions/${discussion.id}/replies` &&
      call.query.parentId,
  ).length
  await viewerPage.getByRole('button', { name: 'Collapse all' }).click()
  await viewerPage.getByRole('button', { name: 'Expand all' }).click()
  await viewerPage.getByText('Deepest response', { exact: true }).waitFor()
  assert.equal(
    calls.filter(
      (call) =>
        call.path === `/discussions/${discussion.id}/replies` &&
        call.query.parentId,
    ).length,
    cachedChildFetches,
    'reopening cached nested pages does not fetch them again',
  )
  await viewerPage.getByRole('button', { name: 'Linear', exact: true }).click()
  assert.equal(
    await viewerPage.getByRole('button', { name: 'Expand all' }).count(),
    0,
    'bulk thread controls are hidden in linear view',
  )
  await viewerPage.getByRole('button', { name: 'Threaded', exact: true }).click()
  const rootAfterViewChange = viewerPage
    .locator('.reply-item')
    .filter({ hasText: 'Root reply with searchable phrase' })
  await rootAfterViewChange.waitFor()
  holdDiscussionChild = true
  await viewerPage.getByRole('button', { name: 'Expand all' }).click()
  await discussionChildStarted.promise
  await viewerPage.getByRole('button', { name: 'Collapse all' }).click()
  discussionChildGate.resolve()
  await viewerPage.waitForTimeout(50)
  assert.equal(
    await viewerPage.getByText('Nested response', { exact: true }).count(),
    0,
    'collapsing during a pending child request does not reopen the branch',
  )
  await rootAfterViewChange.locator('.thread-toggle').click()
  await viewerPage.getByText('Nested response', { exact: true }).waitFor()
  await viewerPage
    .locator('.reply-item')
    .filter({ hasText: 'Nested response' })
    .getByRole('button', { name: 'Reply', exact: true })
    .first()
    .click()
  const replyListBottom = await viewerPage
    .locator('.reply-workspace')
    .evaluate((element) => element.getBoundingClientRect().bottom)
  const composerTop = await viewerPage
    .locator('.reply-composer')
    .evaluate((element) => element.getBoundingClientRect().top)
  assert(
    composerTop - replyListBottom >= 15,
    'composer has visible separation from reply list',
  )
  await viewerPage.getByText('Replying to floor #2').waitFor()
  const floor = viewerPage.locator(`#reply-${id(30)}`)
  const floorVersion = floor.getByRole('spinbutton', {
    name: 'Revision number',
  })
  assert.equal(await floorVersion.inputValue(), '2')
  assert.equal(
    calls.filter((call) => call.path.startsWith(`/discussions/${discussion.id}/replies/${id(30)}/revisions`)).length,
    0,
    'showing the current floor does not fetch its history',
  )
  const floorRevisionResponse = viewerPage.waitForResponse((response) =>
    new URL(response.url()).pathname ===
      `/api/discussions/${discussion.id}/replies/${id(30)}/revisions/1`,
  )
  await floor.getByRole('button', { name: 'Previous version', exact: true }).click()
  assert.equal((await floorRevisionResponse).status(), 200)
  await floor.getByText('Historical preview · read only').waitFor()
  assert(
    calls.some(
      (call) =>
        call.path === `/discussions/${discussion.id}/replies/${id(30)}/revisions/1` &&
        call.actor === viewer.id,
    ),
    'authorized discussion viewers can read the selected older floor revision',
  )

  const moderatorContext = await browser.newContext({
    viewport: { width: 1400, height: 950 },
  })
  await moderatorContext.addInitScript(
    ({ token }) => {
      localStorage.setItem('oj.accessToken', token)
      localStorage.setItem('oj.locale', 'en-US')
      localStorage.setItem('oj.theme', 'dark')
    },
    { token: tokens[moderator.id] },
  )
  await moderatorContext.route(/\/api\//, async (route) => {
    const url = new URL(route.request().url())
    if (!url.pathname.startsWith('/api/')) return route.continue()
    const path = url.pathname.slice(4)
    if (path === '/auth/me') return route.fulfill(json(moderator))
    if (path === '/auth/recaptcha-policy')
      return route.fulfill(
        json({
          deploymentEnabled: false,
          groups: [],
          revision: { revisionNo: 1, enabled: {} },
          catalog: [],
        }),
      )
    if (
      path === `/blogs/${post.slug}` &&
      route.request().method() === 'GET'
    )
      return route.fulfill(json({ post, revisions: [] }))
    if (path === `/blogs/${post.slug}/comments`)
      return route.fulfill(
        json({ items: replies, total: replies.length, page: 1, pageSize: 20 }),
      )
    if (
      path === `/admin/blogs/${post.slug}/settings` &&
      route.request().method() === 'PATCH'
    ) {
      blogSettingWrites++
      const settings = route.request().postDataJSON()
      if (typeof settings.pinned === 'boolean') post.isPinned = settings.pinned
      if (typeof settings.commentsLocked === 'boolean')
        post.commentsLocked = settings.commentsLocked
      return route.fulfill(
        json({
          isPinned: post.isPinned,
          commentsLocked: post.commentsLocked,
        }),
      )
    }
    if (path === `/discussions/${discussion.id}`)
      return route.fulfill(json({ discussion, revisions: [] }))
    if (path === `/discussions/${discussion.id}/replies`)
      return route.fulfill(json({ items: [], total: 0, page: 1, pageSize: 20 }))
    if (
      path === `/discussions/${discussion.id}/lock` &&
      route.request().method() === 'POST'
    ) {
      moderatorLockWrites++
      discussion.isLocked = true
      return route.fulfill(json({ discussion }))
    }
    return route.fulfill(json({ items: [], total: 0, page: 1, pageSize: 20 }))
  })
  const moderatorPage = await moderatorContext.newPage()
  await moderatorPage.goto(`${base}/blogs/${post.slug}`)
  await moderatorPage.getByText('Latest blog body', { exact: true }).waitFor()
  const blogActions = moderatorPage.locator('.content-actions')
  assert.equal(
    await blogActions
      .getByRole('button', { name: 'Pin post', exact: true })
      .count(),
    1,
    'platform admin can pin a blog post',
  )
  const pinResponse = moderatorPage.waitForResponse(
    (response) =>
      response.request().method() === 'PATCH' &&
      new URL(response.url()).pathname ===
        `/api/admin/blogs/${post.slug}/settings`,
  )
  await blogActions.getByRole('button', { name: 'Pin post', exact: true }).click()
  assert.equal(await moderatorPage.locator('.reason-panel:visible').count(), 0)
  await pinResponse
  assert.equal(blogSettingWrites, 1, 'pin setting sends one mutation')
  assert.equal(post.isPinned, true, 'pin setting updates post state')
  await blogActions.getByRole('button', { name: 'Disable comments', exact: true }).click()
  assert.equal(await moderatorPage.locator('.reason-panel:visible').count(), 0)
  await moderatorPage
    .getByText('Comments are read only for this post.', { exact: true })
    .waitFor()
  assert.equal(post.commentsLocked, true, 'comment lock setting updates post state')
  assert.equal(
    await moderatorPage.getByRole('button', { name: 'Reply to', exact: true }).count(),
    0,
    'locked comments hide reply-to actions',
  )
  assert.equal(
    await moderatorPage.locator('.reply-composer').count(),
    0,
    'locked comments hide the composer',
  )
  assert.equal(
    await moderatorPage
      .getByText('Root reply with searchable phrase', { exact: true })
      .count(),
    1,
    'locked comments keep existing comments visible',
  )
  assert.equal(await moderatorPage.locator('.revision-pager').count(), 1,
    'locked comments preserve comment history controls')
  assert.equal(await moderatorPage.locator('input[type="search"]').count(), 1,
    'locked comments preserve comment search')
  post.isPinned = false
  post.commentsLocked = false
  blogSettingWrites = 0

  await moderatorPage.goto(`${base}/discussions/${discussion.id}`)
  await moderatorPage
    .getByText('Latest discussion body', { exact: true })
    .waitFor()
  const moderatorActions = moderatorPage.locator('.content-actions')
  assert.equal(
    await moderatorActions
      .getByRole('button', { name: 'Lock', exact: true })
      .count(),
    1,
    'moderator lock action is in the header',
  )
  assert.equal(
    await moderatorActions
      .getByRole('button', { name: 'Delete discussion', exact: true })
      .count(),
    1,
    'moderator uses the single soft-delete action in the header',
  )
  assert.equal(
    await moderatorActions
      .getByRole('button', { name: 'Remove', exact: true })
      .count(),
    0,
    'moderator remove moderation action is consolidated into Delete',
  )
  assert.equal(
    await moderatorPage.locator('.discussion-moderation').count(),
    0,
    'moderator does not get a separate moderation card',
  )
  await moderatorPage.screenshot({
    path: '/tmp/hsoj-content-toolbar-desktop.png',
  })
  const lockResponse = moderatorPage.waitForResponse(
    (response) =>
      response.request().method() === 'POST' &&
      new URL(response.url()).pathname ===
        `/api/discussions/${discussion.id}/lock`,
  )
  await moderatorActions
    .getByRole('button', { name: 'Lock', exact: true })
    .click()
  assert.equal(await moderatorPage.locator('.reason-panel:visible').count(), 0)
  await lockResponse
  assert.equal(
    moderatorLockWrites,
    1,
    'moderator lock sends exactly one mutation',
  )
  assert.equal(discussion.isLocked, true, 'moderator lock mutation is applied')
  await moderatorActions
    .getByRole('button', { name: 'Unlock', exact: true })
    .waitFor()
  await moderatorPage.setViewportSize({ width: 390, height: 844 })
  await moderatorPage.screenshot({
    path: '/tmp/hsoj-content-toolbar-mobile.png',
  })

  const latestRevisionGate = deferred()
  const latestRevisionStarted = deferred()
  const oldRevisionGate = deferred()
  let holdLatestRevision = true
  let holdOldRevision = true
  const nextPost = {
    ...post,
    id: id(11),
    slug: 'content-next',
    title: 'Second resource',
    body: 'Second resource body',
    revisionNo: 1,
    commentCount: 0,
  }
  const ownerContext = await browser.newContext({
    viewport: { width: 1280, height: 900 },
  })
  await ownerContext.addInitScript(
    ({ token }) => {
      localStorage.setItem('oj.accessToken', token)
      localStorage.setItem('oj.locale', 'en-US')
      localStorage.setItem('oj.theme', 'dark')
    },
    { token: tokens[owner.id] },
  )
  await ownerContext.route(/\/api\//, async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    if (!url.pathname.startsWith('/api/')) return route.continue()
    const path = url.pathname.slice(4)
    const method = request.method()
    if (path === '/auth/me') return route.fulfill(json(owner))
    if (path === '/auth/recaptcha-policy')
      return route.fulfill(
        json({
          deploymentEnabled: false,
          groups: [],
          revision: { revisionNo: 1, enabled: {} },
          catalog: [],
        }),
      )
    if (
      path.startsWith(`/blogs/${post.slug}/revisions/`) &&
      path.endsWith('/restore') &&
      method === 'POST'
    ) {
      restoreWrites.push(path)
      Object.assign(post, { revisionNo: 3, body: 'Earlier blog body' })
      return route.fulfill(json({ post }))
    }
    if (path === `/blogs/${post.slug}` && method === 'GET')
      return route.fulfill(json({ post, revisions: [] }))
    if (path === `/blogs/${nextPost.slug}` && method === 'GET')
      return route.fulfill(json({ post: nextPost, revisions: [] }))
    if (path === `/blogs/${nextPost.slug}/revisions`)
      return route.fulfill(
        json({
          items: [
            {
              id: id(111),
              revisionNo: 1,
              title: nextPost.title,
              state: 'active',
              changedBy: owner.id,
              createdAt: now,
            },
          ],
          total: 1,
          page: 1,
          pageSize: 20,
        }),
      )
    if (path === `/blogs/${post.slug}/revisions`)
      return route.fulfill(
        json({
          items: [
            {
              id: id(102),
              revisionNo: 2,
              title: post.title,
              state: 'active',
              changedBy: owner.id,
              createdAt: now,
            },
            {
              id: id(101),
              revisionNo: 1,
              title: 'Earlier title',
              state: 'superseded',
              changedBy: owner.id,
              createdAt: now,
            },
          ],
          total: 2,
          page: 1,
          pageSize: 20,
        }),
      )
    if (path === `/blogs/${post.slug}/comments`)
      return route.fulfill(
        json({ items: [replies[0]], total: 1, page: 1, pageSize: 20 }),
      )
    if (path === `/blogs/${post.slug}/comments/${id(30)}/revisions`)
      return route.fulfill(
        json({
          items: [
            revisionMeta(revision(2, replies[0].body)),
            revisionMeta(revision(1, 'Earlier reply body')),
          ],
          total: 2,
          page: 1,
          pageSize: 20,
        }),
      )
    if (path === `/blogs/${post.slug}/comments/${id(30)}/revisions/1`)
      return route.fulfill(
        json({ revision: revision(1, 'Earlier reply body') }),
      )
    if (
      path.startsWith(`/blogs/${post.slug}/comments/${id(30)}/revisions/`) &&
      path.endsWith('/restore') &&
      method === 'POST'
    ) {
      restoreWrites.push(path)
      Object.assign(replies[0], {
        revisionNo: 3,
        body: 'Earlier reply body',
      })
      return route.fulfill(json(replies[0]))
    }
    if (path.startsWith(`/blogs/${post.slug}/revisions/`)) {
      const n = Number(path.split('/').at(-1))
      if (n === 2 && holdLatestRevision) {
        holdLatestRevision = false
        latestRevisionStarted.resolve()
        await latestRevisionGate.promise
      }
      if (n === 1 && holdOldRevision) await oldRevisionGate.promise
      return route.fulfill(
        json({
          revision: revision(
            n,
            n === 1 ? 'Earlier blog body' : post.body,
            n === 1 ? 'Earlier title' : post.title,
          ),
        }),
      )
    }
    if (path === `/blogs/${post.slug}/comments`)
      return route.fulfill(
        json({ items: [replies[0]], total: 1, page: 1, pageSize: 20 }),
      )
    return route.fulfill(json({ items: [], total: 0, page: 1, pageSize: 20 }))
  })
  const ownerPage = await ownerContext.newPage()
  await ownerPage.goto(`${base}/blogs/${post.slug}`)
  await ownerPage.getByText('Latest blog body', { exact: true }).waitFor()
  assert.equal(
    await ownerPage
      .locator('.content-actions')
      .getByRole('button', { name: 'Edit', exact: true })
      .count(),
    1,
    'blog owner keeps editing control',
  )
  const ownerActions = ownerPage.locator('.content-actions')
  await ownerActions.getByRole('button', { name: 'Edit', exact: true }).click()
  assert.equal(
    await ownerPage.locator('.blog-post > .markdown-body').isVisible(),
    false,
    'blog body renderer is hidden while editing',
  )
  assert.equal(
    await ownerPage.locator('.blog-comments-workspace').isVisible(),
    false,
    'blog comments and composer are hidden while editing',
  )
  assert.equal(
    await ownerActions
      .getByRole('button', { name: 'Save', exact: true })
      .count(),
    1,
    'blog owner gets save action in the header while editing',
  )
  assert.equal(
    await ownerActions
      .getByRole('button', { name: 'Cancel', exact: true })
      .count(),
    1,
    'blog owner gets cancel action in the header while editing',
  )
  const titleField = ownerPage.locator('.blog-edit-form input').first()
  await titleField.fill('Unsaved draft title')
  const historyButton = ownerPage.getByRole('button', {
    name: 'Revision history',
    exact: true,
  })
  await historyButton.click()
  const drawer = ownerPage.getByRole('dialog', { name: 'Revision history' })
  await latestRevisionStarted.promise
  assert.equal(
    await ownerPage.locator('.blog-edit-form input').first().inputValue(),
    'Unsaved draft title',
    'opening history while editing preserves the unsaved draft',
  )
  const initialMask = drawer.locator('.history-viewport-mask')
  await initialMask.waitFor({ state: 'visible' })
  assert(
    (await drawer.locator('.history-list').getAttribute('inert')) !== null,
    'revision controls become keyboard inert under the global mask',
  )
  await ownerPage.keyboard.press('Tab')
  assert(
    await ownerPage.evaluate(() =>
      Boolean(document.activeElement?.closest('dialog')),
    ),
    'keyboard focus stays inside the open drawer',
  )
  await ownerPage.keyboard.press('Escape')
  await drawer.waitFor({ state: 'hidden' })
  holdLatestRevision = false
  await historyButton.click()
  await drawer.getByText('Latest blog body', { exact: true }).waitFor()
  latestRevisionGate.resolve()
  await ownerPage.waitForTimeout(50)
  await drawer.getByText('Latest blog body', { exact: true }).waitFor()
  holdOldRevision = false
  await drawer.locator('.history-list button').nth(1).click()
  await drawer.getByText('Earlier blog body', { exact: true }).waitFor()
  await drawer.getByRole('button', { name: 'Restore', exact: true }).click()
  assert.equal(await ownerPage.locator('.reason-panel:visible').count(), 0)
  const restoreDialog = ownerPage.getByRole('dialog', { name: 'Restore', exact: true })
  await restoreDialog.waitFor({ state: 'visible' })
  await restoreDialog
    .getByRole('button', { name: 'Cancel', exact: true })
    .click()
  assert.equal(
    restoreWrites.length,
    0,
    'canceling OP restore performs no write',
  )
  await drawer.getByRole('button', { name: 'Restore', exact: true }).click()
  const blogRestoreResponse = ownerPage.waitForResponse(
    (response) =>
      response.request().method() === 'POST' &&
      new URL(response.url()).pathname ===
        `/api/blogs/${post.slug}/revisions/${id(101)}/restore`,
  )
  await ownerPage
    .getByRole('dialog', { name: 'Restore', exact: true })
    .getByRole('button', { name: 'Confirm', exact: true })
    .click()
  await blogRestoreResponse
  assert.equal(post.body, 'Earlier blog body')
  assert.equal(
    restoreWrites.length,
    1,
    'confirmed OP restore performs one append',
  )
  await drawer.getByRole('button', { name: 'Close', exact: true }).click()
  await ownerActions
    .getByRole('button', { name: 'Cancel', exact: true })
    .click()
  await ownerPage
    .locator('.blog-post > .markdown-body')
    .waitFor({ state: 'visible' })
  await ownerPage
    .locator('.blog-comments-workspace')
    .waitFor({ state: 'visible' })
  assert.equal(
    await ownerPage
      .locator(`#reply-${id(30)} .compact-action--danger`)
      .count(),
    1,
    'reply retract action uses the compact danger treatment',
  )
  const ownerReply = ownerPage.locator(`#reply-${id(30)}`)
  await ownerReply.getByRole('button', { name: 'Edit', exact: true }).click()
  await ownerReply.getByRole('button', { name: 'Cancel', exact: true }).click()
  assert.equal(
    await ownerReply.getByRole('spinbutton', { name: 'Revision number' }).inputValue(),
    '2',
    'canceling an edit keeps the inline pager on the latest version',
  )
  await ownerReply
    .getByRole('button', { name: 'Previous version', exact: true })
    .click()
  await ownerReply.getByText('Earlier reply body', { exact: true }).waitFor()
  await ownerPage.locator('body').hover()
  const editActionStyle = await ownerReply
    .getByRole('button', { name: 'Edit', exact: true })
    .evaluate((button) => {
      const style = getComputedStyle(button)
      return {
        borderRadius: style.borderRadius,
        backgroundColor: style.backgroundColor,
        minHeight: style.minHeight,
        padding: style.padding,
      }
    })
  const retractActionStyle = await ownerReply
    .getByRole('button', { name: 'Retract', exact: true })
    .evaluate((button) => {
      const style = getComputedStyle(button)
      return {
        borderRadius: style.borderRadius,
        backgroundColor: style.backgroundColor,
        minHeight: style.minHeight,
        padding: style.padding,
      }
    })
  const restoreActionStyle = await ownerReply
    .locator('.revision-controls .compact-action')
    .evaluate((button) => {
      const style = getComputedStyle(button)
      return {
        borderRadius: style.borderRadius,
        backgroundColor: style.backgroundColor,
        minHeight: style.minHeight,
        padding: style.padding,
      }
    })
  assert.equal(retractActionStyle.borderRadius, editActionStyle.borderRadius)
  assert.equal(retractActionStyle.minHeight, editActionStyle.minHeight)
  assert.equal(retractActionStyle.padding, editActionStyle.padding)
  assert.notEqual(
    retractActionStyle.backgroundColor,
    editActionStyle.backgroundColor,
    'retract keeps its themed danger background',
  )
  assert.deepEqual(
    restoreActionStyle,
    editActionStyle,
    'historical restore shares the compact pill dimensions and background',
  )
  await ownerReply.getByRole('button', { name: 'Restore', exact: true }).click()
  assert.equal(await ownerPage.locator('.reason-panel:visible').count(), 0)
  const replyConfirm = ownerPage.getByRole('dialog', { name: 'Restore', exact: true })
  await replyConfirm.waitFor({ state: 'visible' })
  await replyConfirm
    .getByRole('button', { name: 'Cancel', exact: true })
    .click()
  assert.equal(
    restoreWrites.length,
    1,
    'canceling reply restore performs no write',
  )
  await ownerReply.getByRole('button', { name: 'Restore', exact: true }).click()
  const replyRestoreResponse = ownerPage.waitForResponse(
    (response) =>
      response.request().method() === 'POST' &&
      new URL(response.url()).pathname ===
        `/api/blogs/${post.slug}/comments/${id(30)}/revisions/${id(101)}/restore`,
  )
  await ownerPage
    .getByRole('dialog', { name: 'Restore', exact: true })
    .getByRole('button', { name: 'Confirm', exact: true })
    .click()
  await replyRestoreResponse
  assert.equal(restoreWrites.length, 2, 'confirmed reply restore appends once')
  await historyButton.click()
  await drawer.locator('.history-list button').nth(1).waitFor()
  await drawer.locator('.history-viewport-mask').waitFor({ state: 'hidden' })
  assert.equal(
    await drawer.locator('.history-viewport-mask').count(),
    0,
    'revision loading mask clears after preview',
  )
  holdOldRevision = true
  await drawer.locator('.history-list button').nth(1).click()
  await drawer.locator('.history-viewport-mask').waitFor({ state: 'visible' })
  await ownerPage.evaluate((path) => {
    history.pushState({}, '', path)
    dispatchEvent(new PopStateEvent('popstate'))
  }, `/blogs/${nextPost.slug}`)
  await ownerPage.getByText('Second resource body', { exact: true }).waitFor()
  await oldRevisionGate.resolve()
  await ownerPage.waitForTimeout(50)
  assert.equal(
    await ownerPage.getByRole('dialog', { name: 'Revision history' }).count(),
    0,
    'resource changes close the drawer',
  )
  assert.equal(
    await ownerPage.getByText('Latest blog body', { exact: true }).count(),
    0,
    'old resource content cannot return after a delayed history response',
  )
  console.log(
    'PASS content workspace: blog privacy, discussion history, reply revisions/search/thread expansion and owner drawer preview',
  )
  await browser.close()
} catch (error) {
  await browser.close()
  throw error
}
