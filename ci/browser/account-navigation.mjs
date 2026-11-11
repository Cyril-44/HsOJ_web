// Account navigation and self-only settings regression; every API response is local.
import assert from 'node:assert/strict'
import { chromium } from 'playwright'

const base = process.env.SMOKE_URL
assert(base)

const id = (number) =>
  `00000000-0000-4000-8000-${String(number).padStart(12, '0')}`
const now = '2026-11-05T08:00:00Z'
const ownId = id(1)
const otherId = id(2)
const tokenFor = (user) =>
  `header.${Buffer.from(
    JSON.stringify({ sub: user.id, exp: 1999999999 }),
  ).toString('base64url')}.signature`

const makeUser = () => ({
  id: ownId,
  email: 'ada@example.com',
  displayName: 'Ada Lovelace',
  role: 'user',
  isActive: true,
  preferredLocale: 'zh-CN',
  defaultCodeOpen: false,
})

const profileOf = (userId, displayName, signature = '') => ({
  userId,
  displayName,
  bio: `${displayName} fixture bio`,
  signature,
  avatarUrl: '',
  updatedAt: now,
})

const sleep = (milliseconds) =>
  new Promise((resolve) => setTimeout(resolve, milliseconds))

function waitForListResponses(page, endpoint, expectedCount) {
  return new Promise((resolve, reject) => {
    const responses = []
    const timeout = setTimeout(() => {
      page.off('response', onResponse)
      reject(new Error(`Timed out waiting for ${endpoint} list responses`))
    }, 30_000)
    const onResponse = (response) => {
      const url = new URL(response.url())
      if (
        response.request().method() !== 'GET' ||
        url.pathname !== `/api${endpoint}`
      )
        return
      responses.push(response)
      if (responses.length === expectedCount) {
        clearTimeout(timeout)
        page.off('response', onResponse)
        resolve(responses)
      }
    }
    page.on('response', onResponse)
  })
}

function envelope(route, data, status = 200) {
  return route.fulfill({
    status,
    contentType: 'application/json',
    body: JSON.stringify(status >= 400 ? data : { data }),
  })
}

function failure(route, message, status = 400) {
  return envelope(
    route,
    { error: { code: 'fixture_failure', message } },
    status,
  )
}

function makeContextMocks({ authenticated }) {
  const user = makeUser()
  const token = tokenFor(user)
  const trace = []
  const writes = []
  const pageErrors = []
  let failProfile = false
  let failProfileRead = false
  let failEmail = false
  let failPassword = false
  let slowOtherProfile = false
  let delayPreferences = false

  return {
    user,
    trace,
    writes,
    pageErrors,
    get failProfile() {
      return failProfile
    },
    set failProfile(value) {
      failProfile = value
    },
    get failProfileRead() {
      return failProfileRead
    },
    set failProfileRead(value) {
      failProfileRead = value
    },
    get failEmail() {
      return failEmail
    },
    set failEmail(value) {
      failEmail = value
    },
    get failPassword() {
      return failPassword
    },
    set failPassword(value) {
      failPassword = value
    },
    get slowOtherProfile() {
      return slowOtherProfile
    },
    set slowOtherProfile(value) {
      slowOtherProfile = value
    },
    get delayPreferences() {
      return delayPreferences
    },
    set delayPreferences(value) {
      delayPreferences = value
    },
    token,
    async attach(context) {
      if (authenticated) {
        await context.addInitScript((value) => {
          localStorage.setItem('oj.accessToken', value)
          localStorage.setItem('oj.locale', 'zh-CN')
          localStorage.setItem('oj.theme', 'light')
        }, token)
      } else {
        await context.addInitScript(() => {
          localStorage.setItem('oj.locale', 'zh-CN')
          localStorage.setItem('oj.theme', 'light')
        })
      }
      await context.route('**/quotes.fixture.invalid/**', (route) =>
        route.fulfill({
          contentType: 'application/json',
          body: JSON.stringify({ hitokoto: '保持好奇，继续前行。' }),
        }),
      )
      await context.route(/\/api\//, async (route) => {
        const request = route.request()
        const url = new URL(request.url())
        if (!url.pathname.startsWith('/api/')) return route.continue()
        const path = url.pathname.slice(4)
        const method = request.method()
        trace.push(`${method} ${path}`)

        if (path === '/auth/refresh') {
          if (authenticated)
            return envelope(route, { user, accessToken: token })
          return failure(route, 'fixture refresh rejected', 401)
        }
        if (path === '/auth/me') return envelope(route, user)
        if (path === '/auth/logout') {
          writes.push({ path, body: null })
          return route.fulfill({ status: 204, body: '' })
        }
        if (path === '/auth/capabilities')
          return envelope(route, { registrationEnabled: true })
        if (path === '/security/recaptcha-policy')
          return envelope(route, {
            deploymentEnabled: false,
            groups: [],
            revision: { revisionNo: 1, enabled: {} },
            catalog: [],
          })
        if (path === '/domains/0')
          return envelope(route, {
            id: '0',
            kind: 'global',
            name: 'HsOJ',
            description: 'Fixture home',
            countdowns: [],
          })
        if (path === '/domains/0/me')
          return envelope(route, {
            domainId: '0',
            isMember: true,
            role: 'member',
            allowPermissions: [],
            denyPermissions: [],
          })
        if (path === '/users')
          return envelope(route, {
            items: [
              { id: ownId, displayName: user.displayName, isActive: true },
              {
                id: otherId,
                displayName: 'Alice Fixture',
                signature: 'Other signature',
                isActive: true,
              },
            ],
            total: 2,
            page: 1,
            pageSize: 20,
          })
        if (path === `/users/${ownId}/profile`) {
          if (failProfileRead)
            return failure(route, 'fixture profile load failed')
          return envelope(
            route,
            profileOf(ownId, user.displayName, 'Ada signature'),
          )
        }
        if (path === `/users/${otherId}/profile`) {
          if (slowOtherProfile) await sleep(450)
          return envelope(
            route,
            profileOf(otherId, 'Alice Fixture', 'Other signature'),
          )
        }
        if (
          method === 'GET' &&
          ['/problems', '/discussions', '/contests', '/posts'].includes(path)
        )
          return envelope(route, {
            items: [],
            total: 0,
            page: Number(url.searchParams.get('page') ?? 1),
            pageSize: Number(url.searchParams.get('pageSize') ?? 20),
          })
        if (path === '/drives/me')
          return envelope(route, {
            id: id(20),
            ownerId: ownId,
            name: 'Fixture drive',
            revision: 1,
            createdAt: now,
          })
        if (path === '/drives/me/entries')
          return envelope(route, {
            items: [],
            directory: url.searchParams.get('path') ?? '',
            revision: 1,
            total: 0,
            page: 1,
            pageSize: 50,
          })
        if (path === '/chat/events')
          return route.fulfill({
            contentType: 'text/event-stream',
            body: 'event: chat.sync\ndata: {"sync":true}\n\n',
          })
        if (path === '/chat/conversations')
          return envelope(route, {
            items: [],
            total: 0,
            page: 1,
            pageSize: 30,
          })
        if (path === '/auth/profile' && method === 'PATCH') {
          const body = request.postDataJSON()
          writes.push({ path, body })
          if (failProfile) {
            failProfile = false
            return failure(route, 'fixture profile rejected')
          }
          user.displayName = body.displayName ?? user.displayName
          return envelope(route, {
            id: id(30),
            revisionNo: 2,
            profile: {
              ...profileOf(ownId, body.displayName ?? user.displayName),
              bio: body.bio ?? '',
              signature: body.signature ?? '',
              avatarUrl: body.avatarUrl ?? '',
            },
            changedBy: ownId,
            reason: body.reason ?? '',
            createdAt: now,
          })
        }
        if (path === '/auth/profile/revisions') {
          writes.push({ path, body: 'unexpected read' })
          return envelope(route, { items: [] })
        }
        if (path === '/auth/preferences' && method === 'PATCH') {
          const body = request.postDataJSON()
          writes.push({ path, body })
          Object.assign(user, body)
          if (delayPreferences) {
            delayPreferences = false
            await sleep(220)
          }
          return envelope(route, { ...user })
        }
        if (path === '/auth/email' && method === 'PATCH') {
          const body = request.postDataJSON()
          writes.push({ path, body })
          if (failEmail) {
            failEmail = false
            return failure(route, 'fixture email rejected')
          }
          user.email = body.newEmail
          return envelope(route, { user, accessToken: tokenFor(user) })
        }
        if (path === '/auth/password' && method === 'PATCH') {
          const body = request.postDataJSON()
          writes.push({ path, body })
          if (failPassword) {
            failPassword = false
            return failure(route, 'fixture password rejected')
          }
          return envelope(route, {
            accessToken: tokenFor(user),
            passwordChanged: true,
          })
        }
        // Unknown endpoints also stay local and return an inert successful value.
        return envelope(route, {})
      })
    },
  }
}

const browser = await chromium.launch({ headless: true })
try {
  // Anonymous visitors retain global navigation, but receive neither Chat nor the account menu.
  const anonymousMocks = makeContextMocks({ authenticated: false })
  const anonymousContext = await browser.newContext({
    viewport: { width: 1280, height: 900 },
  })
  await anonymousMocks.attach(anonymousContext)
  const anonymousPage = await anonymousContext.newPage()
  anonymousPage.on('pageerror', (error) =>
    anonymousMocks.pageErrors.push(String(error)),
  )
  await anonymousPage.goto(`${base}/home`)
  await anonymousPage.getByRole('heading', { name: 'HsOJ' }).waitFor()
  const anonymousHrefs = await anonymousPage
    .locator('.top-navigation a')
    .evaluateAll((links) => links.map((link) => link.getAttribute('href')))
  assert.deepEqual(
    anonymousHrefs.filter((href) =>
      ['/chat', '/workspace', '/settings'].includes(href),
    ),
    [],
    'anonymous primary navigation still exposes personal entries',
  )
  assert(
    anonymousHrefs.includes('/problems') && anonymousHrefs.includes('/users'),
  )
  assert.equal(await anonymousPage.locator('.chat-link').count(), 0)
  assert.equal(await anonymousPage.locator('.user-avatar').count(), 0)
  await anonymousPage.locator('.login-link').waitFor()
  await anonymousPage.goto(`${base}/settings`)
  await anonymousPage.waitForURL((url) => {
    const loginUrl = new URL(url)
    return (
      loginUrl.pathname === '/login' &&
      loginUrl.searchParams.get('redirect') === '/settings'
    )
  })
  await anonymousPage.goto(`${base}/workspace?path=folder#entry`)
  await anonymousPage.waitForURL((url) => {
    const loginUrl = new URL(url)
    return (
      loginUrl.pathname === '/login' &&
      loginUrl.searchParams.get('redirect') === '/workspace?path=folder#entry'
    )
  })
  assert.equal(
    anonymousMocks.trace.filter((item) =>
      item.includes('/auth/profile/revisions'),
    ).length,
    0,
  )
  await anonymousContext.close()

  // A persisted token must hydrate before legacy personal aliases resolve.
  for (const [legacy, expected] of [
    ['/settings', '/user/mine/settings'],
    ['/drive', '/user/mine/drive'],
    ['/workspace', '/user/mine/drive'],
  ]) {
    const directMocks = makeContextMocks({ authenticated: true })
    const directContext = await browser.newContext({
      viewport: { width: 1280, height: 900 },
    })
    await directMocks.attach(directContext)
    const directPage = await directContext.newPage()
    directPage.on('pageerror', (error) =>
      directMocks.pageErrors.push(String(error)),
    )
    await directPage.goto(`${base}${legacy}`)
    await directPage.waitForURL(`**${expected}`)
    await directPage
      .getByRole('heading', {
        name: expected.endsWith('/settings')
          ? '安全/偏好设置'
          : 'Fixture drive',
      })
      .waitFor()
    assert(directMocks.trace.includes('GET /auth/me'))
    assert(!directPage.url().includes('/login'))
    assert.deepEqual(directMocks.pageErrors, [])
    await directContext.close()
  }

  // Authenticated shell: global entries remain; personal entries move into compact controls.
  const mocks = makeContextMocks({ authenticated: true })
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
  })
  await mocks.attach(context)
  const page = await context.newPage()
  page.on('pageerror', (error) => mocks.pageErrors.push(String(error)))
  await page.goto(`${base}/home`)
  await page.getByRole('heading', { name: 'HsOJ' }).waitFor()
  const topHrefs = await page
    .locator('.top-navigation a')
    .evaluateAll((links) => links.map((link) => link.getAttribute('href')))
  assert(
    !topHrefs.some((href) =>
      ['/chat', '/workspace', '/settings'].includes(href),
    ),
  )
  assert(topHrefs.includes('/problems') && topHrefs.includes('/users'))

  await page.getByRole('button', { name: '切换侧边导航' }).click()
  const sideHrefs = await page
    .locator('.side-nav-list a')
    .evaluateAll((links) => links.map((link) => link.getAttribute('href')))
  assert(
    !sideHrefs.some((href) =>
      ['/chat', '/workspace', '/settings'].includes(href),
    ),
  )
  assert(sideHrefs.includes('/problems') && sideHrefs.includes('/users'))
  await page.getByRole('button', { name: '展开侧栏', exact: true }).click()
  await page.getByRole('button', { name: '切换顶部导航' }).click()

  const chatLink = page.locator('.chat-link')
  await chatLink.focus()
  assert(await chatLink.evaluate((link) => link === document.activeElement))
  await chatLink.click()
  await page.waitForURL(`**/chat`)
  await page.getByRole('heading', { name: '聊天' }).waitFor()
  assert(
    await chatLink.evaluate((link) =>
      link.classList.contains('router-link-active'),
    ),
  )
  await page.goto(`${base}/home`)

  const accountButton = page.locator('.user-avatar')
  await accountButton.click()
  assert.deepEqual(await page.getByRole('menuitem').allTextContents(), [
    '个人中心',
    '我出的题目',
    '题单',
    '收藏夹',
    '云盘',
    '安全/偏好设置',
    '退出登录',
  ])
  await page.waitForFunction(
    () =>
      document.querySelector('.user-avatar')?.getAttribute('aria-expanded') ===
      'true',
  )
  await page.keyboard.press('Escape')
  await page.waitForFunction(
    () =>
      document.querySelector('.user-avatar')?.getAttribute('aria-expanded') ===
      'false',
  )
  assert(
    await accountButton.evaluate((button) => button === document.activeElement),
  )
  await accountButton.click()
  await page.locator('.home-intro').click({ position: { x: 12, y: 12 } })
  await page.waitForFunction(
    () =>
      document.querySelector('.user-avatar')?.getAttribute('aria-expanded') ===
      'false',
  )
  await accountButton.click()
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Enter')
  await page.waitForURL('**/user/mine/profile')
  assert.equal(
    await accountButton.getAttribute('aria-expanded'),
    'false',
    'navigation must dismiss menu',
  )

  const destinations = [
    ['个人中心', '/user/mine/profile'],
    ['我出的题目', '/user/mine/problems'],
    ['云盘', '/user/mine/drive'],
    ['安全/偏好设置', '/user/mine/settings'],
  ]
  for (const [label, expected] of destinations) {
    await page.goto(`${base}/home`)
    await accountButton.click()
    await page.getByRole('menuitem', { name: label, exact: true }).click()
    await page.waitForURL(`**${expected}`)
  }

  // Legacy direct addresses converge on the same own Drive/Settings hub.
  for (const legacy of ['/workspace', '/drive', '/settings']) {
    await page.goto(`${base}${legacy}`)
    await page.waitForURL(
      legacy === '/settings' ? '**/user/mine/settings' : '**/user/mine/drive',
    )
  }
  await page.goto(`${base}/users/${ownId}/settings?section=security#email`)
  await page.waitForURL(`**/user/mine/settings?section=security#email`)

  // A slow old profile response cannot overwrite a newer param-only user navigation.
  mocks.slowOtherProfile = true
  await page.goto(`${base}/users`)
  await page.getByRole('link', { name: /Alice Fixture/ }).click()
  await page.waitForURL(`**/users/${otherId}/profile`)
  await accountButton.click()
  await page.getByRole('menuitem', { name: '个人中心', exact: true }).click()
  await page.waitForURL('**/user/mine/profile')
  await page.waitForFunction(
    () =>
      document.querySelector('.profile-identity strong')?.textContent ===
      'Ada Lovelace',
  )
  await sleep(550)
  assert.equal(
    await page.locator('.profile-identity strong').innerText(),
    'Ada Lovelace',
  )
  mocks.slowOtherProfile = false

  // Visitor profiles expose only identity and signature. Content routes redirect
  // before mounting their pages or requesting any content.
  for (const section of [
    'problems',
    'discussions',
    'contests',
    'blogs',
    'problem-sets',
    'favorites',
    'drive',
    'settings',
  ]) {
    const before = mocks.trace.length
    await page.goto(`${base}/users/${otherId}/${section}`)
    await page.waitForURL(`**/users/${otherId}/profile`)
    await page.getByRole('heading', { name: 'Alice Fixture' }).waitFor()
    assert.equal(await page.locator('.profile-tabs').count(), 0)
    assert.equal(await page.locator('.profile-identity').count(), 0)
    assert.equal(
      await page.locator('.profile-signature').innerText(),
      'Other signature',
    )
    assert.equal(await page.getByText('Alice Fixture fixture bio').count(), 0)
    assert.equal(await page.getByText(/更新于/).count(), 0)
    assert.equal(await page.getByRole('link', { name: '发送消息' }).count(), 1)
    assert.deepEqual(
      mocks.trace
        .slice(before)
        .filter(
          (item) =>
            !item.endsWith(`/users/${otherId}/profile`) &&
            item !== 'GET /auth/me',
        ),
      [],
      `${section} must redirect without loading its content`,
    )
  }
  await page.goto(`${base}/users/${otherId}/profile`)
  await page.getByRole('heading', { name: 'Alice Fixture' }).waitFor()
  await page.waitForFunction(() => document.title.includes('Alice Fixture'))
  assert.equal(
    await page.locator('.profile-signature').innerText(),
    'Other signature',
  )

  // Self profile retains all content and account navigation.
  await page.goto(`${base}/user/mine/profile`)
  await page.getByRole('heading', { name: 'Ada Lovelace' }).waitFor()
  await page.waitForFunction(() => document.title.includes('Ada Lovelace'))
  const ownTabHrefs = await page
    .locator('.profile-tabs a')
    .evaluateAll((links) => links.map((link) => link.getAttribute('href')))
  assert.deepEqual(ownTabHrefs, [
    '/user/mine/profile',
    '/user/mine/problems',
    '/user/mine/discussions',
    '/user/mine/contests',
    '/user/mine/blogs',
    '/user/mine/problem-sets',
    '/user/mine/favorites',
    '/user/mine/drive',
    '/user/mine/settings',
  ])
  for (const path of ['problems', 'discussions', 'contests', 'blogs']) {
    const endpoint = {
      problems: '/problems',
      discussions: '/discussions',
      contests: '/contests',
      blogs: '/posts',
    }[path]
    const responseCount = path === 'contests' ? 2 : 1
    const responses = waitForListResponses(page, endpoint, responseCount)
    await page.goto(`${base}/user/mine/${path}`)
    await page.waitForURL(`**/user/mine/${path}`)
    const listResponses = await responses
    assert(listResponses.every((response) => response.ok()))
    assert.equal(await page.locator('.page-heading h1:not(.sr-only)').count(), 0, `${path} uses the active profile tab as its visible title`)
    assert.equal(await page.locator('.page-heading h1.sr-only').count(), 1, `${path} keeps a screen-reader heading`)
    assert(await page.locator('.profile-tabs .router-link-exact-active').innerText())
    await page.getByText('暂无数据', { exact: true }).first().waitFor()
  }

  // Canonical settings: one page, one profile load, no immutable-history viewer or request.
  await page.goto(`${base}/home`)
  const profileReadsBefore = mocks.trace.filter(
    (item) => item === `GET /users/${ownId}/profile`,
  ).length
  mocks.failProfileRead = true
  await page.goto(`${base}/settings`)
  await page.waitForURL('**/user/mine/settings')
  await page
    .getByRole('heading', { name: '安全/偏好设置', exact: true })
    .waitFor()
  for (const heading of ['个人资料', '偏好', '更换邮箱', '更换密码'])
    await page.getByRole('heading', { name: heading, exact: true }).waitFor()
  assert.equal(await page.locator('.profile-tabs').count(), 1)
  assert.equal(await page.locator('.profile-tabs .router-link-exact-active').getAttribute('href'), '/user/mine/settings')
  assert.equal(await page.getByText('资料历史').count(), 0)
  assert.equal(await page.getByRole('button', { name: /恢复/ }).count(), 0)
  await page.waitForFunction(() => !document.querySelector('.status-card'))
  await page
    .locator('.notification-error .notification-copy p')
    .filter({ hasText: '操作失败（错误码 fixture_failure）' })
    .first()
    .waitFor()
  const profileReadsAfter = mocks.trace.filter(
    (item) => item === `GET /users/${ownId}/profile`,
  ).length
  assert.equal(
    profileReadsAfter,
    profileReadsBefore + 1,
    'settings duplicated profile loading',
  )
  assert.equal(
    mocks.trace.filter((item) => item.includes('/auth/profile/revisions'))
      .length,
    0,
  )

  const profileCard = page.locator('.profile-card')
  const saveProfileButton = profileCard.getByRole('button', {
    name: '保存',
    exact: true,
  })
  assert.equal(
    await profileCard.getByLabel('简介', { exact: true }).inputValue(),
    '',
    'a failed profile read must not look like an empty saved profile',
  )
  assert(await saveProfileButton.isDisabled())
  const writesBeforeBlockedSave = mocks.writes.length
  await profileCard.getByLabel('显示名称', { exact: true }).fill('Ada King')
  await profileCard.getByLabel('简介', { exact: true }).fill('Retry keeps bio')
  await profileCard
    .getByLabel('个人主页签名', { exact: true })
    .fill('Retry keeps signature')
  await profileCard.getByLabel('头像 URL', { exact: true }).fill('not-a-url')
  assert(await saveProfileButton.isDisabled())

  mocks.failProfileRead = false
  await profileCard.getByRole('button', { name: '重试', exact: true }).click()
  await page.waitForFunction(() =>
    [...document.querySelectorAll('.profile-card button')].some(
      (button) => !button.disabled && button.textContent?.includes('保存'),
    ),
  )
  assert.equal(
    await profileCard.getByLabel('显示名称', { exact: true }).inputValue(),
    'Ada King',
  )
  assert.equal(
    await profileCard.getByLabel('简介', { exact: true }).inputValue(),
    'Retry keeps bio',
  )
  assert.equal(
    await profileCard.getByLabel('个人主页签名', { exact: true }).inputValue(),
    'Retry keeps signature',
  )
  assert.equal(mocks.writes.length, writesBeforeBlockedSave)
  assert.equal(
    mocks.trace.filter((item) => item === `GET /users/${ownId}/profile`).length,
    profileReadsBefore + 2,
  )

  const avatarInput = profileCard.getByLabel('头像 URL', { exact: true })
  assert.equal(
    await avatarInput.evaluate((input) => input.checkValidity()),
    false,
  )
  await saveProfileButton.click()
  const invalidReason = page.locator('.reason-panel:visible')
  await invalidReason.locator('input').waitFor()
  await invalidReason.locator('.reason-submit').click()
  assert(await avatarInput.evaluate((input) => input.validationMessage))
  await sleep(100)
  assert.equal(mocks.writes.length, writesBeforeBlockedSave)

  mocks.failProfile = true
  await avatarInput.fill('https://example.com/ada.png')
  await saveProfileButton.click()
  const failedPatch = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === '/api/auth/profile' &&
      response.request().method() === 'PATCH',
  )
  const failedReason = page.locator('.reason-panel:visible')
  await failedReason.locator('input').waitFor()
  await failedReason.locator('.reason-submit').click()
  assert.equal((await failedPatch).status(), 400)
  await page
    .locator('.notification-error .notification-copy p')
    .filter({ hasText: '操作失败（错误码 fixture_failure）' })
    .first()
    .waitFor()
  assert.equal(
    await profileCard.getByLabel('简介', { exact: true }).inputValue(),
    'Retry keeps bio',
  )

  await profileCard.getByRole('button', { name: '保存', exact: true }).click()
  const reasonDialog = page.getByRole('dialog', { name: '操作原因' })
  await reasonDialog.locator('input').fill('Fixture profile reason')
  const successfulPatch = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === '/api/auth/profile' &&
      response.request().method() === 'PATCH',
  )
  await reasonDialog.locator('.reason-submit').click()
  assert((await successfulPatch).ok())
  await page
    .locator('.notification-success')
    .getByText('资料修订已创建')
    .waitFor()
  assert.equal(mocks.writes.at(-1).body.reason, 'Fixture profile reason')
  assert.equal(mocks.writes.at(-1).body.displayName, 'Ada King')
  assert.equal(mocks.writes.at(-1).body.bio, 'Retry keeps bio')
  assert.equal(mocks.writes.at(-1).body.signature, 'Retry keeps signature')
  assert.equal(
    mocks.writes.at(-1).body.avatarUrl,
    'https://example.com/ada.png',
  )
  assert.equal(await page.locator('.user-name').innerText(), 'Ada King')
  assert.equal(
    await page.locator('.profile-identity strong').innerText(),
    'Ada King',
  )

  mocks.delayPreferences = true
  const preferenceCard = page.locator('form', { hasText: '偏好' }).first()
  await preferenceCard.getByLabel('新提交默认开源').check()
  await preferenceCard.getByLabel('界面 / 账户语言').selectOption('en-US')
  const preferenceCardEnglish = page
    .locator('form', { hasText: 'Preferences' })
    .first()
  const savePreferences = preferenceCardEnglish.getByRole('button', {
    name: 'Save',
    exact: true,
  })
  await savePreferences.waitFor()
  assert.equal(await savePreferences.isDisabled(), false)
  await savePreferences.click()
  const savingPreferences = preferenceCardEnglish.getByRole('button', {
    name: 'Saving…',
    exact: true,
  })
  await savingPreferences.waitFor()
  assert.equal(await savingPreferences.isDisabled(), true)
  await page
    .locator('.notification-success')
    .getByText('Preferences updated')
    .waitFor()
  assert.equal(mocks.writes.at(-1).body.preferredLocale, 'en-US')
  assert.equal(mocks.writes.at(-1).body.defaultCodeOpen, true)
  await page
    .getByRole('heading', { name: 'Security / preferences', exact: true })
    .waitFor()

  const emailCard = page.locator('form', { hasText: 'Change email' }).first()
  mocks.failEmail = true
  await emailCard
    .getByLabel('Current password', { exact: true })
    .fill('old-password')
  await emailCard
    .getByLabel('New email', { exact: true })
    .fill('new-ada@example.com')
  await emailCard
    .getByRole('button', { name: 'Update email', exact: true })
    .click()
  await page
    .locator('.notification-error .notification-copy p')
    .filter({ hasText: 'Request failed (code fixture_failure)' })
    .first()
    .waitFor()
  assert.equal(
    await emailCard.getByLabel('New email', { exact: true }).inputValue(),
    'new-ada@example.com',
  )
  await emailCard
    .getByRole('button', { name: 'Update email', exact: true })
    .click()
  await page
    .locator('.notification-success')
    .getByText('Email updated')
    .waitFor()
  assert.equal(
    await emailCard.getByLabel('New email', { exact: true }).inputValue(),
    '',
  )

  const passwordCard = page
    .locator('form', { hasText: 'Change password' })
    .first()
  mocks.failPassword = true
  await passwordCard
    .getByLabel('Current password', { exact: true })
    .fill('old-password')
  await passwordCard
    .getByLabel('New password', { exact: true })
    .fill('secure-new-password')
  await passwordCard
    .getByLabel('Confirm new password', { exact: true })
    .fill('secure-new-password')
  await passwordCard
    .getByRole('button', { name: 'Update password', exact: true })
    .click()
  await page
    .locator('.notification-error .notification-copy p')
    .filter({ hasText: 'Request failed (code fixture_failure)' })
    .first()
    .waitFor()
  assert.equal(
    await passwordCard.getByLabel('New password', { exact: true }).inputValue(),
    'secure-new-password',
  )
  await passwordCard
    .getByRole('button', { name: 'Update password', exact: true })
    .click()
  await page
    .locator('.notification-success')
    .getByText('Password updated')
    .waitFor()
  assert.equal(
    await passwordCard.getByLabel('New password', { exact: true }).inputValue(),
    '',
  )

  // Account controls fit narrow and dark layouts, and return to Chinese without state loss.
  await page.getByRole('button', { name: 'Toggle color theme' }).click()
  await page.waitForFunction(
    () => document.documentElement.dataset.theme === 'dark',
  )
  await page.setViewportSize({ width: 390, height: 844 })
  await page.waitForFunction(
    () => document.documentElement.scrollWidth <= window.innerWidth,
  )
  const overflow = await page.evaluate(() => {
    const bounds = (element) => element.getBoundingClientRect()
    return {
      document: document.documentElement.scrollWidth,
      viewport: window.innerWidth,
      toolbarRight: bounds(document.querySelector('.toolbar')).right,
      viewportLeft: 0,
    }
  })
  assert(
    overflow.toolbarRight <= overflow.viewport + 1,
    JSON.stringify(overflow),
  )
  const switchBackPreferenceCard = page
    .locator('form', { hasText: 'Preferences' })
    .first()
  await switchBackPreferenceCard
    .getByLabel('UI / account language')
    .selectOption('zh-CN')
  const preferenceCardChinese = page
    .locator('form', { hasText: '偏好' })
    .first()
  await preferenceCardChinese
    .getByRole('button', { name: '保存', exact: true })
    .click()
  await page
    .getByRole('heading', { name: '安全/偏好设置', exact: true })
    .waitFor()

  await accountButton.click()
  await page.getByRole('menuitem', { name: '退出登录', exact: true }).click()
  await page.waitForURL(`**/home`)
  await page.locator('.login-link').waitFor()
  assert.equal(
    await page.evaluate(() => localStorage.getItem('oj.accessToken')),
    null,
  )
  assert(mocks.writes.some((write) => write.path === '/auth/logout'))
  assert.deepEqual(mocks.pageErrors, [])
  await context.close()

  console.log(
    'Account navigation: auth-gated shell, self routes, compact settings, saves, locales, keyboard and mobile passed',
  )
} finally {
  await browser.close()
}
