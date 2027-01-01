// Local fixtures only: no real team, document, message or membership is written.
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
const base = process.env.SMOKE_URL
assert(base)
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const now = '2026-11-02T06:00:00Z',
  owner = { id: id(1), displayName: 'Owner', role: 'user', isActive: true, siteAllowPermissions: [], siteDenyPermissions: [] }
let emptyChat = false,
  chatServiceOffline = false,
  failedConnections = 0
let viewer = false,
  viewerId = id(2),
  paste,
  versions = [],
  failSend = false,
  sequence = 1
const team = {
  id: id(10),
  name: 'Admission team',
  kind: 'team',
  ownerId: owner.id,
  isPublic: true,
  joinType: 'invite',
}
let members = [{ userId: owner.id, displayName: 'Owner', role: 'owner' }],
  requests = [
    {
      id: id(20),
      userId: id(2),
      displayName: 'Alice',
      message: 'First application',
      status: 'pending',
      createdAt: now,
    },
  ],
  invitations = []
const messages = [
  {
    id: id(30),
    conversationId: id(11),
    sequence: 1,
    senderId: id(2),
    clientId: id(31),
    body: 'Offline hello',
    createdAt: now,
  },
]
const writes = [],
  reads = [],
  errors = []
let releaseLive,
  liveGate = new Promise((resolve) => {
    releaseLive = resolve
  }),
  liveSent = false
let nextLiveNotices = []
const currentUser = () =>
  viewer
    ? {
        ...owner,
        id: viewerId,
        displayName: viewerId === id(2) ? 'Alice' : 'Guest',
      }
    : owner
const conversation = () => ({
  id: id(11),
  peerId: id(2),
  peerName: 'Alice',
  lastSequence: sequence,
  preview: messages.at(-1).body,
  updatedAt: now,
})
const token = `header.${Buffer.from(JSON.stringify({ sub: owner.id, exp: 1999999999 })).toString('base64url')}.signature`
const browser = await chromium.launch({ headless: true })
try {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
  })
  await context.addInitScript((token) => {
    localStorage.setItem('oj.accessToken', token)
    localStorage.setItem('oj.locale', 'zh-CN')
    localStorage.setItem('oj.theme', 'dark')
    window.__chatNotifications = []
    class ChatTestNotification {
      static permission = 'default'
      static requestPermission = async () => {
        ChatTestNotification.permission = 'granted'
        return 'granted'
      }
      constructor(title, options) {
        this.title = title
        this.options = options
        window.__chatNotifications.push(this)
      }
      close() {}
    }
    window.Notification = ChatTestNotification
  }, token)
  await context.route(/\/api\//, async (route) => {
    const request = route.request(),
      url = new URL(request.url()),
      path = url.pathname.slice(4),
      method = request.method()
    if (!url.pathname.startsWith('/api/')) return route.continue()
    if (method === 'GET') reads.push(path + url.search)
    const failure = (status, code) =>
      route.fulfill({
        status,
        contentType: 'application/json',
        body: JSON.stringify({ error: { code, message: code } }),
      })
    let data = { items: [] }
    if (path === '/auth/me') data = currentUser()
    else if (path === `/users/${id(2)}/profile`)
      data = {
        userId: id(2),
        displayName: 'Alice',
        avatarUrl: `/assets/${id(99)}`,
      }
    else if (path === `/personal/files/${id(99)}/raw`)
      return route.fulfill({
        contentType: 'image/svg+xml',
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><circle fill="teal" cx="16" cy="16" r="16"/></svg>',
      })
    else if (path === '/personal/files/upload' || path === '/personal/files/import')
      data = { id: id(98), name: path.endsWith('upload') ? 'chat-note.txt' : 'linked.txt', contentType: 'text/plain' }
    else if (path === '/auth/recaptcha-policy')
      data = {
        deploymentEnabled: false,
        revision: { revisionNo: 1, enabled: {} },
        catalog: [],
      }
    else if (path === `/teams/${team.id}`) data = team
    else if (path === `/teams/${team.id}/me`) {
      const member = members.find((item) => item.userId === currentUser().id)
      data = {
        teamId: team.id,
        isMember: !!member,
        role: member?.role ?? null,
        allowPermissions: [],
        denyPermissions: [],
      }
    } else if (path === '/users')
      data = {
        items: [
          owner,
          { ...owner, id: id(2), displayName: 'Alice' },
          { ...owner, id: id(3), displayName: 'Cara' },
        ],
        total: 3,
        page: 1,
        pageSize: 20,
      }
    else if (path === '/pastes' && method === 'GET')
      data = {
        items: paste ? [{ ...paste, body: paste.body.slice(0, 120) }] : [],
        total: paste ? 1 : 0,
        page: 1,
        pageSize: 30,
      }
    else if (
      path === '/pastes' ||
      (path === `/pastes/${id(40)}` && method === 'PATCH')
    ) {
      const body = request.postDataJSON()
      writes.push({ path, body })
      assert.equal(body.expectedVersion, paste?.version ?? 0)
      const source = body.restoreVersion
        ? versions.find((item) => item.version === body.restoreVersion)
        : body
      paste = {
        id: id(40),
        ownerId: owner.id,
        version: (paste?.version ?? 0) + 1,
        body: source.body,
        isPublic: body.restoreVersion ? paste.isPublic : !!body.isPublic,
        createdAt: now,
        updatedAt: now,
      }
      versions.push({ ...paste })
      data = paste
    } else if (path === `/pastes/${id(40)}`) data = paste
    else if (path === `/pastes/${id(40)}/history`)
      data = {
        items: [...versions].reverse(),
        total: versions.length,
        page: 1,
        pageSize: 30,
      }
    else if (path.startsWith(`/pastes/${id(40)}/history/`))
      data = versions.find(
        (item) => item.version === Number(path.split('/').at(-1)),
      )
    else if (path === '/chat/events') {
      const presence = `event: chat.presence\ndata: ${JSON.stringify({ onlinePeerIds: [id(2)] })}\n\n`
      if (chatServiceOffline) {
        failedConnections++
        return failure(503, 'live_unavailable')
      }
      if (emptyChat && url.searchParams.get('peerId') === id(2))
        return route.fulfill({ contentType: 'text/event-stream', body: presence })
      if (liveSent && nextLiveNotices.length) {
        const notices = nextLiveNotices
        nextLiveNotices = []
        return route.fulfill({
          contentType: 'text/event-stream',
          body: notices
            .map(
              (sequence) =>
                `event: chat.changed\ndata: ${JSON.stringify({ notice: JSON.stringify({ conversationId: id(11), sequence }) })}\n\n`,
            )
            .join(''),
        })
      }
      if (liveSent)
        return route.fulfill({
          contentType: 'text/event-stream',
          body: presence + 'event: chat.sync\ndata: {"sync":true}\n\n',
        })
      await liveGate
      liveSent = true
      return route.fulfill({
        contentType: 'text/event-stream',
        body: [
          presence,
          `event: chat.changed\ndata: ${JSON.stringify({ notice: JSON.stringify({ conversationId: id(11), sequence: 2 }) })}\n\n`,
          `event: chat.changed\ndata: ${JSON.stringify({ notice: JSON.stringify({ conversationId: id(11), sequence: 2 }) })}\n\n`,
          `event: chat.changed\ndata: ${JSON.stringify({ notice: JSON.stringify({ conversationId: id(11), sequence: 3 }) })}\n\n`,
        ].join(''),
      })
    } else if (path === '/chat/conversations')
      data = {
        items: emptyChat ? [] : [conversation()],
        total: emptyChat ? 0 : 1,
        page: 1,
        pageSize: 30,
      }
    else if (path === `/chat/conversations/with/${id(2)}`)
      data = emptyChat ? null : conversation()
    else if (path === `/chat/conversations/${id(11)}/messages`) {
      const q = url.searchParams.get('q') ?? ''
      const before = Number(url.searchParams.get('before') ?? 0)
      const pageSize = Number(url.searchParams.get('pageSize') ?? 0)
      let items = [...messages]
        .reverse()
        .filter(
          (item) =>
            item.body.toLowerCase().includes(q.toLowerCase()) &&
            (!before || item.sequence < before),
        )
      if (pageSize) items = items.slice(0, pageSize)
      data = {
        items,
        nextBefore: 0,
      }
    } else if (path === '/chat/messages') {
      const body = request.postDataJSON()
      writes.push({ path, body })
      if (failSend) {
        failSend = false
        return failure(503, 'fixture_send_failed')
      }
      data = {
        id: id(60 + ++sequence),
        conversationId: id(11),
        sequence,
        senderId: owner.id,
        clientId: body.clientId,
        body: body.body,
        createdAt: now,
      }
      messages.push(data)
    } else if (path === `/teams/${team.id}/members`)
      data = { items: members, total: members.length, page: 1, pageSize: 50 }
    else if (path === `/teams/${team.id}/blacklist`) data = { items: [] }
    else if (path === `/teams/${team.id}` && method === 'PATCH') {
      const body = request.postDataJSON()
      writes.push({ path, body })
      Object.assign(team, body)
      data = team
    } else if (path === `/teams/${team.id}/join-requests`) {
      const status = url.searchParams.get('status') ?? 'pending'
      const items = requests.filter((item) => item.status === status)
      data = { items, total: items.length, page: 1, pageSize: 30 }
    } else if (path.endsWith('/decision')) {
      const body = request.postDataJSON()
      writes.push({ path, body })
      const application = requests.find((item) => path.includes(item.id))
      assert(application)
      application.status = body.decision
      if (body.decision === 'approved')
        members.push({
          userId: application.userId,
          displayName: application.displayName,
          role: 'member',
        })
      data = { decided: true }
    } else if (path === '/teams/join-by-uuid') {
      const body = request.postDataJSON()
      writes.push({ path, body })
      requests.push({
        id: id(21),
        userId: currentUser().id,
        displayName: currentUser().displayName,
        message: body.message,
        status: 'pending',
        createdAt: now,
      })
      data = { team, status: 'pending' }
    } else if (path === `/teams/${team.id}/invitations`) {
      if (method === 'POST') {
        const body = request.postDataJSON()
        writes.push({ path, body })
        data = {
          ...body,
          id: id(50),
          teamId: team.id,
          teamName: team.name,
          version: 1,
          uses: 0,
          createdAt: now,
        }
        invitations.push(data)
      } else
        data = {
          items: invitations,
          total: invitations.length,
          page: 1,
          pageSize: 30,
        }
    } else if (path === `/teams/${team.id}/invitations/${id(50)}`) {
      const body = request.postDataJSON()
      writes.push({ path, body })
      assert.equal(body.expectedVersion, invitations[0].version)
      Object.assign(invitations[0], body, {
        version: invitations[0].version + 1,
      })
      data = invitations[0]
    } else if (path === `/teams/invitations/${id(50)}`) data = invitations[0]
    else if (path === `/teams/invitations/${id(50)}/accept`) {
      writes.push({ path })
      members.push({
        userId: currentUser().id,
        displayName: currentUser().displayName,
        role: 'member',
      })
      data = { teamId: team.id }
    }
    await route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({ data }),
    })
  })
  const page = await context.newPage()
  page.setDefaultTimeout(15000)
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto(`${base}/pastebin/new`)
  try {
    await page.locator('.cm-content').waitFor()
  } catch (error) {
    console.error({
      url: page.url(),
      errors,
      body: (await page.locator('body').innerText()).slice(0, 2500),
    })
    throw error
  }
  await page
    .locator('.cm-content')
    .fill('# Private paste\n\nOriginal **Markdown**')
  await page
    .locator('.paste-actions')
    .getByRole('button', { name: '保存', exact: true })
    .click()
  await page.waitForURL(`**/pastebin/${id(40)}`)
  await page.getByText('Original Markdown', { exact: false }).waitFor()
  assert.equal(paste.isPublic, false)
  await page.getByRole('button', { name: '编辑', exact: true }).click()
  await page.getByRole('switch').click()
  await page
    .locator('.cm-content')
    .fill('# Public paste\n\nRevised **Markdown**')
  await page
    .locator('.paste-actions')
    .getByRole('button', { name: '保存', exact: true })
    .click()
  await page
    .getByRole('heading', { name: 'Public paste', exact: true })
    .waitFor()
  assert.equal(paste.version, 2)
  assert.equal(paste.isPublic, true)
  await page.getByRole('button', { name: '历史记录', exact: true }).click()
  const pasteHistory = page.getByRole('dialog', {
    name: '历史记录',
    exact: true,
  })
  await pasteHistory.locator('.history-list > button').last().click()
  const restoreAction = pasteHistory.getByRole('button', {
    name: '恢复',
    exact: true,
  }).first()
  const requestRestore = async () => {
    await restoreAction.click()
    assert.equal(await page.locator('.reason-panel:visible').count(), 0)
  }
  await requestRestore()
  const restoreConfirm = page.getByRole('dialog', { name: '恢复', exact: true })
  await restoreConfirm.waitFor({ state: 'visible' })
  const beforeCancel = writes.length
  await restoreConfirm
    .getByRole('button', { name: '取消', exact: true })
    .click()
  assert.equal(writes.length, beforeCancel)
  assert.equal(paste.version, 2)
  await requestRestore()
  await page
    .getByRole('dialog', { name: '恢复', exact: true })
    .getByRole('button', { name: '确定', exact: true })
    .click()
  await page.waitForFunction(
    () =>
      document.querySelector('.paste-body h1')?.textContent === 'Private paste',
  )
  assert.equal(paste.version, 3)
  assert.equal(paste.isPublic, true)
  viewer = true
  await page.reload()
  await page.locator('.paste-body h1').waitFor()
  assert.equal(
    await page.getByRole('button', { name: '编辑', exact: true }).count(),
    0,
  )
  assert.equal(
    await page.getByRole('button', { name: '历史记录', exact: true }).count(),
    0,
  )
  console.log(
    'PASS Pastebin private creation, Markdown editing, public switch, immutable history restore confirmation and owner-only controls',
  )

  viewer = false
  const externalEmojiRequests = []
  await page.route('https://cdn.jsdelivr.net/**', async (route) => {
    if (route.request().url().includes('emoji-picker-element-data')) {
      externalEmojiRequests.push(route.request().url())
      return route.abort()
    }
    await route.continue()
  })
  emptyChat = true
  await page.goto(`${base}/chat?user=${id(2)}`)
  await page.getByRole('region', { name: '聊天', exact: true }).waitFor()
  assert.equal(await page.locator('.chat-page h1').count(), 0)
  await page.getByText('暂无会话，搜索用户开始聊天', { exact: true }).waitFor()
  await page.getByText('暂无消息', { exact: true }).waitFor()
  const onlineHeader = page.locator('.chat-heading .presence-dot.online[aria-label="在线"]')
  await onlineHeader.waitFor()
  await page
    .locator('vue-advanced-chat .vac-loader-wrapper:visible')
    .waitFor({ state: 'hidden' })
  await page.locator('.conversation-list .n-base-selection').click()
  await page
    .locator('.n-base-select-option')
    .filter({ hasText: /^Alice$/ })
    .waitFor()
  assert.equal(
    await page
      .locator('.n-base-select-option')
      .filter({ hasText: /^Owner$/ })
      .count(),
    0,
    'the user picker must exclude the signed-in user',
  )
  await page.keyboard.press('Escape')
  emptyChat = false
  await page.goto(`${base}/chat?user=${id(2)}`)
  try {
    await page
      .locator('.chat-message')
      .getByText('Offline hello', { exact: true })
      .waitFor()
  } catch (error) {
    console.error({
      errors,
      widget: await page.locator('vue-advanced-chat').evaluate((element) => ({
        text: element.shadowRoot?.textContent?.slice(-2000),
        html: element.shadowRoot?.innerHTML.slice(-4000),
        attributes: [...element.attributes].map((item) => [
          item.name,
          item.value,
        ]),
      })),
    })
    await page.screenshot({
      path: '/tmp/hsoj-chat-widget-debug.png',
      fullPage: true,
    })
    throw error
  }
  async function checkChatLayout() {
    await page.locator('.chat-heading input').waitFor()
    const layout = await page.evaluate(async () => {
      await new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      )
      const rect = (selector) =>
        document.querySelector(selector).getBoundingClientRect()
      const field = rect('.chat-heading input')
      const button = rect('.chat-heading form button')
      const contacts = rect('.conversation-list')
      const thread = rect('.chat-thread')
      const upload = rect('.chat-composer .upload-row')
      const send = rect('.send-message')
      return {
        paneGap:
          innerWidth > 760
            ? thread.left - contacts.right
            : thread.top - contacts.bottom,
        actionOffset: send.top - upload.top,
        actionGap: send.left - upload.right,
        overflow: document.documentElement.scrollHeight - innerHeight,
        sendBottom: send.bottom,
        viewport: innerHeight,
        gap: button.left - field.right,
        offset: button.top - field.top,
        inputHeight: field.height,
        buttonHeight: button.height,
      }
    })
    assert(
      layout.overflow <= 1 && layout.sendBottom <= layout.viewport,
      JSON.stringify(layout),
    )
    assert.equal(layout.gap, 0)
    assert.equal(layout.paneGap, 0)
    assert.equal(layout.actionOffset, 0)
    assert(layout.actionGap >= 0)
    assert.equal(layout.offset, 0)
    assert.equal(layout.inputHeight, layout.buttonHeight)
    assert(layout.inputHeight <= 32)
  }
  await checkChatLayout()
  await page.locator('.chat-heading .presence-dot[aria-label="离线"]').waitFor()
  const composer = page.locator('.chat-composer')
  await composer.locator('input[type=file]').setInputFiles({
    name: 'chat-note.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('Draft attachment'),
  })
  await composer.locator('.cm-content').getByText(/chat-note/).first().waitFor()
  await checkChatLayout()
  await composer.locator('.upload-method').selectOption('link')
  await composer.locator('.upload-url').fill('https://tmpfile.link/linked.txt')
  await composer.locator('.upload-link-action').click()
  await composer.locator('.cm-content').getByText(/linked/).first().waitFor()
  await composer.locator('.upload-method').selectOption('direct')
  assert.equal(await composer.locator('.upload-queue').count(), 0)
  const firstBubble = page.locator('.chat-message .message-bubble').first()
  await page.locator('.chat-message .message-avatar img').first().waitFor()
  await page
    .locator('vue-advanced-chat .vac-text-started')
    .filter({ hasText: /\d{2}:\d{2}/ })
    .waitFor()
  assert.equal(await page.locator('.chat-message time').count(), 0)
  await firstBubble.hover()
  await page.locator(`time.message-time[datetime="${now}"]`).waitFor()
  assert.match(
    await page.locator('.message-time').innerText(),
    /\d{2}:\d{2}:\d{2}/,
  )
  await page.locator('.cm-content').fill('**Unsent draft**')
  const chatSeparator = page.getByRole('separator', {
    name: '拖动调整聊天记录与消息输入区域高度',
  })
  const initialHistoryHeight = Number(
    await chatSeparator.getAttribute('aria-valuenow'),
  )
  const desktopHandle = await chatSeparator.boundingBox()
  assert(desktopHandle)
  await page.mouse.move(
    desktopHandle.x + desktopHandle.width / 2,
    desktopHandle.y + 6,
  )
  await page.mouse.down()
  await page.mouse.move(
    desktopHandle.x + desktopHandle.width / 2,
    desktopHandle.y + 46,
  )
  await page.mouse.up()
  const enlargedHistoryHeight = Number(
    await chatSeparator.getAttribute('aria-valuenow'),
  )
  assert(
    enlargedHistoryHeight > initialHistoryHeight,
    `drag should grow history (${initialHistoryHeight} -> ${enlargedHistoryHeight})`,
  )
  assert.match(await page.locator('.cm-content').innerText(), /Unsent draft/)
  assert(
    await page.locator('.cm-scroller').evaluate((element) => {
      const lineHeight = Number.parseFloat(getComputedStyle(element).lineHeight)
      return element.clientHeight >= lineHeight * 2
    }),
    'desktop editor must retain a two-line code viewport',
  )
  await chatSeparator.focus()
  for (let i = 0; i < 40; i++) await page.keyboard.press('ArrowUp')
  assert.equal(
    Number(await chatSeparator.getAttribute('aria-valuenow')),
    Number(await chatSeparator.getAttribute('aria-valuemin')),
    'keyboard resizing must clamp at the history minimum',
  )
  await page.keyboard.press('ArrowDown')
  assert.match(await page.locator('.cm-content').innerText(), /Unsent draft/)
  messages.push({
    id: id(61),
    conversationId: id(11),
    sequence: ++sequence,
    senderId: id(2),
    clientId: id(62),
    body: 'Live arrival',
    createdAt: now,
  })
  messages.push({
    id: id(63),
    conversationId: id(11),
    sequence: ++sequence,
    senderId: owner.id,
    clientId: id(64),
    body: 'My own message',
    createdAt: now,
  })
  await page.getByRole('button', { name: '启用聊天通知' }).click()
  await page.waitForFunction(() => window.Notification.permission === 'granted')
  releaseLive()
  await page
    .locator('.chat-message')
    .getByText('Live arrival', { exact: true })
    .waitFor()
  await page.locator('.own-message .message-avatar').first().waitFor()
  await page.locator('.conversation-row .presence-dot.online').waitFor()
  await onlineHeader.hover()
  await page.getByText('在线', { exact: true }).waitFor()
  await page.mouse.move(0, 0)
  assert.equal(
    await page.locator('.chat-message').evaluateAll((rows) =>
      rows.every((row) => {
        const avatar = row
          .querySelector('.message-avatar')
          .getBoundingClientRect()
        const bubble = row
          .querySelector('.message-bubble')
          .getBoundingClientRect()
        return row.classList.contains('own-message')
          ? avatar.left >= bubble.right
          : avatar.right <= bubble.left
      }),
    ),
    true,
  )
  assert.equal(
    reads.filter((path) => path === `/personal/files/${id(99)}/raw`).length,
    1,
  )
  await page.waitForTimeout(250)
  assert.equal(
    await page.evaluate(() => window.__chatNotifications.length),
    0,
    'foreground messages and own messages must not show system notifications',
  )
  await page.waitForTimeout(600)
  assert.equal(
    await page.evaluate(() => window.__chatNotifications.length),
    0,
    'chat.sync reconnect events must not show system notifications',
  )
  messages.push({
    id: id(65),
    conversationId: id(11),
    sequence: ++sequence,
    senderId: id(2),
    clientId: id(66),
    body: 'Background arrival',
    createdAt: now,
  })
  messages.push({
    id: id(67),
    conversationId: id(11),
    sequence: ++sequence,
    senderId: owner.id,
    clientId: id(68),
    body: 'Another own message',
    createdAt: now,
  })
  nextLiveNotices = [sequence - 1, sequence - 1, sequence]
  await page.evaluate(() => {
    Object.defineProperty(document, 'hasFocus', { value: () => false })
  })
  await page
    .locator('.chat-message')
    .getByText('Another own message', { exact: true })
    .waitFor()
  await page.waitForTimeout(250)
  assert.equal(
    await page.evaluate(() => window.__chatNotifications.length),
    1,
    'duplicate and own-message notices must not create notifications',
  )
  assert.equal(
    await page.evaluate(() => window.__chatNotifications[0].options.body),
    '打开聊天查看消息。',
  )
  assert.equal(
    await page.evaluate(() => window.__chatNotifications[0].options.tag),
    `hsoj-chat-${id(11)}-${sequence - 1}`,
  )
  assert.match(await page.locator('.cm-content').innerText(), /Unsent draft/)
  failSend = true
  await page.getByRole('button', { name: '发送', exact: true }).click()
  await page.locator('.notification-error').waitFor()
  assert.match(await page.locator('.cm-content').innerText(), /Unsent draft/)
  await page.locator('.notification-error .notification-close').click()
  await page.getByRole('button', { name: '发送', exact: true }).click()
  await page
    .locator('.chat-message')
    .getByText('Unsent draft', { exact: true })
    .waitFor()
  const sends = writes.filter((item) => item.path === '/chat/messages')
  assert.equal(sends[0].body.clientId, sends[1].body.clientId)
  await page
    .getByRole('searchbox', { name: '搜索聊天记录', exact: true })
    .fill('Offline')
  await page
    .locator('.chat-heading')
    .getByRole('button', { name: '搜索', exact: true })
    .click()
  await page.waitForFunction(
    () => document.querySelectorAll('.chat-message').length === 1,
  )
  assert(reads.some((path) => path.includes('q=Offline')))
  await page.screenshot({
    path: '/tmp/hsoj-chat-desktop.png',
    fullPage: true,
    animations: 'disabled',
  })
  await page.setViewportSize({ width: 390, height: 844 })
  await checkChatLayout()
  assert(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  )
  await page.locator('.cm-content').fill('Mobile resize draft')
  const mobileHandle = await chatSeparator.boundingBox()
  assert(mobileHandle)
  await page.mouse.move(
    mobileHandle.x + mobileHandle.width / 2,
    mobileHandle.y + 6,
  )
  await page.mouse.down()
  await page.mouse.move(
    mobileHandle.x + mobileHandle.width / 2,
    mobileHandle.y - 36,
  )
  await page.mouse.up()
  assert.match(
    await page.locator('.cm-content').innerText(),
    /Mobile resize draft/,
  )
  assert(
    await page.locator('.cm-scroller').evaluate((element) => {
      const lineHeight = Number.parseFloat(getComputedStyle(element).lineHeight)
      return element.clientHeight >= lineHeight * 2
    }),
    'mobile editor must retain a two-line code viewport',
  )
  assert(
    Number(await chatSeparator.getAttribute('aria-valuenow')) >= 200,
    'mobile history must remain above its minimum height',
  )
  await page.screenshot({ path: '/tmp/hsoj-chat-mobile.png', fullPage: true })
  assert.equal(
    await page.locator('.connection-state').count(),
    0,
    'healthy Chat must not display a server outage',
  )
  assert.equal(
    await page.locator('.notification-error').count(),
    0,
    'normal stream renewal must stay silent',
  )
  await page.locator('.cm-content').fill('Draft retained through disconnection')
  const emojiSource = await page.locator('vue-advanced-chat').evaluate(el => el.emojiDataSource)
  assert(emojiSource && new URL(emojiSource, base).origin === new URL(base).origin)
  assert.deepEqual(externalEmojiRequests, [])
  chatServiceOffline = true
  await page.getByText('离线', { exact: true }).waitFor()
  assert.equal(await page.locator('.presence-dot.online').count(), 0)
  await page
    .locator('.notification-error')
    .getByText('聊天服务器连接失败，正在自动重连。', { exact: true })
    .waitFor()
  await page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === '/api/chat/events' &&
      response.status() === 503,
  )
  assert(failedConnections >= 2)
  assert.equal(
    await page.locator('.notification-error').count(),
    1,
    'retries must not repeat the outage notification',
  )
  chatServiceOffline = false
  await page.locator('.connection-state').waitFor({ state: 'hidden' })
  await onlineHeader.waitFor()
  await page.locator('.notification-error').waitFor({ state: 'hidden' })
  assert.match(
    await page.locator('.cm-content').innerText(),
    /Draft retained through disconnection/,
  )
  console.log(
    'PASS offline chat history, live invalidation without losing a draft, idempotent send retry, server search and mobile layout',
  )

  await page.setViewportSize({ width: 1440, height: 1000 })
  await page.goto(`${base}/team/${team.id}/members`)
  await page.getByRole('button', { name: /申请与邀请/ }).click()
  const admissions = page.locator('.team-admissions')
  await admissions.locator('.application-row').waitFor()
  await admissions
    .getByRole('button', { name: '拒绝一次', exact: true })
    .click()
  await page.waitForFunction(
    () => !document.querySelector('.team-admissions .application-row'),
  )
  viewer = true
  await page.goto(`${base}/team/${team.id}/home`)
  await page.locator('.team-join input').fill('Second application')
  await page.getByRole('button', { name: '申请加入', exact: true }).click()
  await page.getByRole('button', { name: '等待审批', exact: true }).waitFor()
  viewer = false
  await page.goto(`${base}/team/${team.id}/members`)
  await page.getByRole('button', { name: /申请与邀请/ }).click()
  await admissions.locator('.application-row').waitFor()
  await admissions.getByRole('button', { name: '批准', exact: true }).click()
  await page.waitForFunction(
    () => !document.querySelector('.team-admissions .application-row'),
  )
  assert(members.some((item) => item.userId === id(2)))
  requests.push({
    id: id(22),
    userId: id(3),
    displayName: 'Cara',
    status: 'pending',
    createdAt: now,
  })
  await page.reload()
  await page.getByRole('button', { name: /申请与邀请/ }).click()
  await admissions
    .getByRole('button', { name: '永久拉黑', exact: true })
    .click()
  const ban = page.getByRole('dialog', { name: '永久拉黑', exact: true })
  await ban.getByRole('button', { name: '取消', exact: true }).click()
  assert.equal(requests.at(-1).status, 'pending')
  await admissions
    .getByRole('button', { name: '永久拉黑', exact: true })
    .click()
  await ban.getByRole('button', { name: '确定', exact: true }).click()
  await page.waitForFunction(
    () => !document.querySelector('.team-admissions .application-row'),
  )
  assert.equal(requests.at(-1).status, 'blocked')
  await admissions.locator('summary').click()
  await admissions
    .getByRole('button', { name: '创建邀请链接', exact: true })
    .click()
  await admissions.locator('.invitation-row a').waitFor()
  assert.equal(
    await admissions.locator('.invitation-row a').getAttribute('href'),
    `${base}/team-invitations/${id(50)}`,
  )
  await admissions.getByRole('button', { name: '停用', exact: true }).click()
  await admissions.getByRole('button', { name: '启用', exact: true }).waitFor()
  assert.equal(invitations[0].enabled, false)
  await page.screenshot({
    path: '/tmp/hsoj-team-admissions.png',
    fullPage: true,
    animations: 'disabled',
  })
  await admissions.getByRole('button', { name: '启用', exact: true }).click()
  await admissions.getByRole('button', { name: '停用', exact: true }).waitFor()
  viewer = true
  viewerId = id(4)
  await page.goto(`${base}/team-invitations/${id(50)}`)
  await page
    .getByRole('button', { name: '接受邀请并加入团队', exact: true })
    .click()
  await page.waitForURL(`**/team/${team.id}/home`)
  assert(members.some((item) => item.userId === id(4)))
  console.log(
    'PASS team apply/reapply, approval, one-time rejection, permanent block confirmation, bounded invitation links, revocation and acceptance',
  )
  assert.deepEqual(errors, [])
} finally {
  releaseLive?.()
  await browser.close()
}
