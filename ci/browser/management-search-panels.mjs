// SearchPanel integrations use only local API fixtures; no admin, team or drive data is written.
import assert from 'node:assert/strict'
import { chromium } from 'playwright'

const base = process.env.SMOKE_URL
assert(base)
const id = (number) =>
  `00000000-0000-4000-8000-${String(number).padStart(12, '0')}`
const actor = {
  id: id(1),
  email: 'admin@example.test',
  displayName: 'Fixture administrator',
  role: 'admin',
  isActive: true,
  preferredLocale: 'zh-CN',
}
const teamId = id(10)
const team = {
  id: teamId,
  kind: 'team',
  name: 'Search fixture team',
  ownerId: actor.id,
  isPublic: true,
  joinType: 'open',
  createdAt: '2026-10-01T00:00:00Z',
}
const now = '2026-11-04T08:00:00Z'
const token = `header.${Buffer.from(JSON.stringify({ sub: actor.id, exp: 1999999999 })).toString('base64url')}.signature`
const adminUsers = [
  {
    id: actor.id,
    displayName: actor.displayName,
    email: actor.email,
    role: 'admin',
    isActive: true,
    createdAt: now,
    allowPermissions: [],
    denyPermissions: [],
  },
  ...Array.from({ length: 54 }, (_, index) => ({
    id: id(index + 20),
    displayName:
      index === 0 ? 'Needle account' : `Admin directory ${index + 1}`,
    email:
      index === 0
        ? 'needle@example.test'
        : `directory${index + 1}@example.test`,
    role: index === 0 ? 'moderator' : 'user',
    isActive: index !== 0,
    createdAt: now,
    allowPermissions: [],
    denyPermissions: [],
  })),
]
const members = [
  {
    userId: actor.id,
    displayName: actor.displayName,
    role: 'owner',
    isActive: true,
  },
  ...Array.from({ length: 54 }, (_, index) => ({
    userId: id(index + 100),
    displayName: `Member ${String(index).padStart(2, '0')}`,
    role: index === 0 ? 'admin' : 'member',
    isActive: true,
    allowPermissions: [],
    denyPermissions: [],
  })),
]
const deletedProblems = Array.from({ length: 55 }, (_, index) => ({
  type: 'problems',
  id: index === 0 ? 'needle-problem' : `deleted-problem-${index}`,
  title: index === 0 ? 'Needle problem title' : `Deleted problem ${index}`,
  deletedAt: now,
  reason: 'Search fixture',
}))
const driveEntries = [
  {
    id: 'drive-docs',
    path: 'docs',
    name: 'docs',
    kind: 'directory',
    size: 0,
    createdAt: now,
  },
  {
    id: 'drive-readme',
    path: 'root.txt',
    name: 'root.txt',
    kind: 'file',
    size: 10,
    createdAt: now,
  },
  ...Array.from({ length: 54 }, (_, index) => ({
    id: `docs-${index}`,
    path: `docs/note-${String(index).padStart(2, '0')}.txt`,
    name: `note-${String(index).padStart(2, '0')}.txt`,
    kind: 'file',
    size: 10,
    createdAt: now,
  })),
  {
    id: 'docs-target',
    path: 'docs/find-this-file.md',
    name: 'find-this-file.md',
    kind: 'file',
    size: 12,
    createdAt: now,
  },
]
const reads = []
const permissionWrites = []
const readWaiters = []
const errors = []

function recordRead(read) {
  reads.push(read)
  for (let index = readWaiters.length - 1; index >= 0; index--) {
    const waiter = readWaiters[index]
    if (reads.length > waiter.start && waiter.predicate(read)) {
      readWaiters.splice(index, 1)
      waiter.resolve(read)
    }
  }
}

function waitForRead(start, predicate) {
  const found = reads.slice(start).find(predicate)
  if (found) return Promise.resolve(found)
  return new Promise((resolve) =>
    readWaiters.push({ start, predicate, resolve }),
  )
}

const response = (route, data, status = 200) =>
  route.fulfill({
    status,
    contentType: 'application/json',
    body: JSON.stringify(
      status >= 400 ? { error: { code: 'fixture_error' } } : { data },
    ),
  })

const browser = await chromium.launch({ headless: true })
try {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
  })
  await context.addInitScript((value) => {
    localStorage.setItem('oj.accessToken', value)
    localStorage.setItem('oj.locale', 'zh-CN')
    localStorage.setItem('oj.theme', 'dark')
  }, token)
  await context.route(/\/api\//, async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    if (!url.pathname.startsWith('/api/')) return route.continue()
    const path = url.pathname.slice(4)
    const method = request.method()
    let data = { items: [], total: 0, page: 1, pageSize: 20 }

    if (path === '/auth/me') data = actor
    else if (path === '/auth/refresh')
      data = { user: actor, accessToken: token }
    else if (path === '/auth/recaptcha-policy')
      data = {
        deploymentEnabled: false,
        groups: [],
        revision: { revisionNo: 1, enabled: {} },
        catalog: [],
      }
    else if (path === `/teams/${teamId}`) data = team
    else if (path === `/teams/${teamId}/me`)
      data = {
        teamId: teamId,
        userId: actor.id,
        isMember: true,
        role: 'owner',
        allowPermissions: [],
        denyPermissions: [],
      }
    else if (path === '/admin/users' && method === 'GET') {
      const q = url.searchParams.get('q') || ''
      const role = url.searchParams.get('role')
      const active = url.searchParams.get('active')
      const page = Number(url.searchParams.get('page') || 1)
      const pageSize = Number(url.searchParams.get('pageSize') || 50)
      recordRead({ path, q, role, active, page, pageSize })
      const filtered = adminUsers.filter(
        (user) =>
          (!q ||
            `${user.displayName} ${user.email}`
              .toLowerCase()
              .includes(q.toLowerCase())) &&
          (!role || user.role === role) &&
          (active === null || user.isActive === (active === 'true')),
      )
      data = {
        items: filtered.slice((page - 1) * pageSize, page * pageSize),
        total: filtered.length,
        page,
        pageSize,
      }
    } else if (path === `/teams/${teamId}/users` && method === 'GET') {
      const q = url.searchParams.get('q') || ''
      const role = url.searchParams.get('role')
      const page = Number(url.searchParams.get('page') || 1)
      const pageSize = Number(url.searchParams.get('pageSize') || 50)
      recordRead({ path, q, role, page, pageSize })
      const filtered = members.filter(
        (member) =>
          (!q ||
            `${member.displayName} ${member.userId}`
              .toLowerCase()
              .includes(q.toLowerCase())) &&
          (!role || member.role === role),
      )
      data = {
        items: filtered.slice((page - 1) * pageSize, page * pageSize),
        total: filtered.length,
        page,
        pageSize,
      }
    } else if (path === `/teams/${teamId}/members/permissions` && method === 'POST') {
      const body = request.postDataJSON()
      permissionWrites.push(body)
      data = { items: body.updates.map((update) => ({ userId: update.userId, allowPermissions: update.allow ?? [], denyPermissions: update.deny ?? [] })) }
    } else if (path === `/teams/${teamId}/join-requests`)
      data = { items: [], total: 0, page: 1, pageSize: 30 }
    else if (path === `/teams/${teamId}/blacklist`) data = { items: [] }
    else if (path === '/admin/trash' && method === 'GET') {
      const q = url.searchParams.get('q') || ''
      const type = url.searchParams.get('type')
      const page = Number(url.searchParams.get('page') || 1)
      const pageSize = Number(url.searchParams.get('pageSize') || 20)
      recordRead({ path, type, q, page, pageSize })
      const filtered = deletedProblems.filter(
        (item) =>
          item.type === type &&
          (!q ||
            `${item.id} ${item.title}`
              .toLowerCase()
              .includes(q.toLowerCase())),
      )
      data = {
        items: filtered.slice((page - 1) * pageSize, page * pageSize),
        total: filtered.length,
        page,
        pageSize,
      }
    } else if (path === '/personal/drive' && method === 'GET') {
      data = {
        id: id(300),
        ownerId: actor.id,
        name: 'Search fixture drive',
        createdAt: now,
        revision: 1,
      }
    } else if (path === '/personal/drive/entries' && method === 'GET') {
      const directory = url.searchParams.get('path') || ''
      const q = url.searchParams.get('q') || ''
      const page = Number(url.searchParams.get('page') || 1)
      const pageSize = Number(url.searchParams.get('pageSize') || 30)
      recordRead({ path, directory, q, page, pageSize })
      const filtered = driveEntries.filter((entry) => {
        const parent = entry.path.includes('/')
          ? entry.path.slice(0, entry.path.lastIndexOf('/'))
          : ''
        return (
          parent === directory &&
          (!q || entry.name.toLowerCase().includes(q.toLowerCase()))
        )
      })
      data = {
        items: filtered.slice((page - 1) * pageSize, page * pageSize),
        directory,
        revision: 1,
        total: filtered.length,
        page,
        pageSize,
      }
    }

    await response(route, data)
  })

  const page = await context.newPage()
  page.setDefaultTimeout(15000)
  page.on('pageerror', (error) => errors.push(error.message))

  const geometry = async (panel) => {
    const result = await panel.evaluate((form) => {
      const row = form.querySelector('.search-row')
      const input = row?.querySelector('input[type="search"]')
      const button = row?.querySelector('button[type="submit"]')
      const formRect = form.getBoundingClientRect()
      const rowRect = row?.getBoundingClientRect()
      const inputRect = input?.getBoundingClientRect()
      const buttonRect = button?.getBoundingClientRect()
      return {
        width: formRect.width,
        rowWidth: rowRect?.width ?? 0,
        rowX: rowRect?.x ?? 0,
        inputX: inputRect?.x ?? 0,
        inputRight: inputRect?.right ?? 0,
        buttonX: buttonRect?.x ?? 0,
      }
    })
    assert(result.width > 0)
    assert(
      result.rowWidth >= result.width * 0.75,
      `search row should use available width: ${JSON.stringify(result)}`,
    )
    assert(Math.abs(result.inputX - result.rowX) < 3)
    assert(
      Math.abs(result.inputRight - result.buttonX) < 4,
      `search input and button should be joined: ${JSON.stringify(result)}`,
    )
  }
  const assertNoNestedForms = async () => {
    assert.equal(
      await page.locator('form form').count(),
      0,
      'search panel must never be nested in an existing form',
    )
  }
  const waitForSingleQuery = async (start, predicate) => {
    const result = waitForRead(start, predicate)
    await result
    await page.waitForTimeout(380)
    assert.equal(
      reads.slice(start).filter(predicate).length,
      1,
      'explicit Search must issue one server query',
    )
  }
  const fillAndSubmit = (searchInput, value) =>
    searchInput.evaluate((input, nextValue) => {
      input.value = nextValue
      input.dispatchEvent(new Event('input', { bubbles: true }))
      input.form?.querySelector('button[type="submit"]')?.click()
    }, value)
  const assertPrimarySearchColor = async (panel) => {
    const colors = await panel
      .locator('.search-row button[type="submit"]')
      .evaluate((button) => {
        const reference = document.createElement('button')
        reference.style.backgroundColor = 'var(--primary)'
        document.body.append(reference)
        const expected = getComputedStyle(reference).backgroundColor
        reference.remove()
        return {
          actual: getComputedStyle(button).backgroundColor,
          expected,
        }
      })
    assert.equal(
      colors.actual,
      colors.expected,
      'Search button should use the theme primary color',
    )
  }

  // Site administration: query, role and active status all reach the server.
  await page.goto(`${base}/admin/users`)
  const adminPanel = page.locator('.user-permission-management')
  const adminSearchPanel = adminPanel.locator('.search-panel')
  await adminPanel
    .getByRole('row')
    .filter({ hasText: 'Needle account' })
    .waitFor()
  await geometry(adminSearchPanel)
  await assertPrimarySearchColor(adminSearchPanel)
  await assertNoNestedForms()
  const filterOrder = await adminPanel.evaluate((panel) => {
    const search = panel.querySelector('.search-panel')
    const local = panel.querySelector('.permission-filter-bar')
    return search && local
      ? search.compareDocumentPosition(local) & Node.DOCUMENT_POSITION_FOLLOWING
      : 0
  })
  assert(
    filterOrder,
    'server search panel should appear before the independent permission filters',
  )
  const adminPageTwoStart = reads.length
  await adminPanel.getByRole('button', { name: '下一页', exact: true }).click()
  await waitForRead(
    adminPageTwoStart,
    (read) => read.path === '/admin/users' && read.page === 2,
  )
  const adminSearch = adminSearchPanel.getByRole('searchbox')
  const adminRole = adminSearchPanel
    .locator('.additional-filters select')
    .nth(0)
  const adminStatus = adminSearchPanel
    .locator('.additional-filters select')
    .nth(1)
  const adminFilterStart = reads.length
  await adminRole.selectOption('moderator')
  await adminStatus.selectOption('suspended')
  const adminFiltered = await waitForRead(
    adminFilterStart,
    (read) =>
      read.path === '/admin/users' &&
      read.role === 'moderator' &&
      read.active === 'false' &&
      read.page === 1,
  )
  assert.equal(adminFiltered.q, '')
  const adminSearchStart = reads.length
  await fillAndSubmit(adminSearch, 'needle')
  await waitForSingleQuery(
    adminSearchStart,
    (read) => read.path === '/admin/users' && read.q === 'needle',
  )
  const adminCombined = reads.at(-1)
  assert.deepEqual(
    {
      role: adminCombined.role,
      active: adminCombined.active,
      page: adminCombined.page,
    },
    { role: 'moderator', active: 'false', page: 1 },
  )
  await adminSearchPanel.screenshot({
    path: '/tmp/hsoj-management-search-dark.png',
  })
  await page.getByRole('button', { name: '切换明暗主题', exact: true }).click()
  await page.waitForFunction(
    () => document.documentElement.dataset.theme === 'light',
  )
  await adminSearchPanel.screenshot({
    path: '/tmp/hsoj-management-search-light.png',
  })
  await page.setViewportSize({ width: 390, height: 844 })
  await geometry(adminSearchPanel)
  assert(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
    'admin user search must fit a mobile viewport',
  )
  await adminSearchPanel.screenshot({
    path: '/tmp/hsoj-management-search-mobile.png',
  })

  // Team members: server q/role filters live outside the wrapper's local form.
  await page.setViewportSize({ width: 1440, height: 1000 })
  await page.goto(`${base}/team/${teamId}/members`)
  const memberPanel = page.locator('.user-permission-management')
  const memberSearchPanel = memberPanel.locator('.search-panel')
  await memberPanel.getByRole('row').filter({ hasText: 'Member 00' }).waitFor()
  await geometry(memberSearchPanel)
  await assertPrimarySearchColor(memberSearchPanel)
  assert.equal(
    await memberPanel.locator('.permission-filter-bar').count(),
    0,
    'no empty local filter form/gap should remain for members',
  )
  await assertNoNestedForms()
  const memberPageTwoStart = reads.length
  await memberPanel.getByRole('button', { name: '下一页', exact: true }).click()
  await waitForRead(
    memberPageTwoStart,
    (read) => read.path === `/teams/${teamId}/users` && read.page === 2,
  )
  const memberSearch = memberSearchPanel.getByRole('searchbox')
  const memberSearchStart = reads.length
  await fillAndSubmit(memberSearch, 'Member 00')
  await waitForSingleQuery(
    memberSearchStart,
    (read) =>
      read.path === `/teams/${teamId}/users` && read.q === 'Member 00',
  )
  assert.equal(reads.at(-1).page, 1, 'member q search resets server paging')
  const memberRoleStart = reads.length
  await memberSearchPanel.locator('.n-base-selection').click()
  await page
    .locator('.n-base-select-option')
    .filter({ hasText: /^普通成员$/ })
    .click()
  const memberRoleRead = await waitForRead(
    memberRoleStart,
    (read) =>
      read.path === `/teams/${teamId}/users` &&
      read.role === 'member' &&
      read.q === 'Member 00',
  )
  assert.equal(memberRoleRead.page, 1)

  // Team permissions: q stays scoped to the team domain and explicit search returns to page 1.
  await page.goto(`${base}/team/${teamId}/permissions`)
  const permissionPanel = page.locator('.search-panel')
  await page
    .getByRole('row')
    .filter({ hasText: 'Member 00' })
    .waitFor()
  await geometry(permissionPanel)
  await assertNoNestedForms()
  const permissionPageTwoStart = reads.length
  await page
    .locator('.pagination-bar')
    .last()
    .getByRole('button', { name: '下一页', exact: true })
    .click()
  await waitForRead(
    permissionPageTwoStart,
    (read) => read.path === `/teams/${teamId}/users` && read.page === 2,
  )
  const permissionSearchStart = reads.length
  await fillAndSubmit(
    permissionPanel.getByRole('searchbox'),
    'Member 04',
  )
  await waitForSingleQuery(
    permissionSearchStart,
    (read) =>
      read.path === `/teams/${teamId}/users` &&
      read.q === 'Member 04',
  )
  assert.equal(reads.at(-1).page, 1)
  const memberRow = page.getByRole('row').filter({ hasText: 'Member 04' })
  await memberRow.getByRole('checkbox').check()
  await page.getByRole('button', { name: '批量调整权限', exact: true }).click()
  const permissionMatrix = page.locator('.permission-dialog')
  await permissionMatrix.waitFor()
  await permissionMatrix.getByPlaceholder(/搜索权限/).fill('discussion.create')
  const permissionRow = permissionMatrix.locator('.permission-item-row').first()
  await permissionRow.locator('.n-base-selection').click()
  await page.locator('.n-base-select-option').filter({ hasText: /^允许$/ }).click()
  await permissionMatrix.getByRole('button', { name: '应用变更', exact: true }).click()
  const permissionReason = permissionMatrix.locator('.reason-panel')
  await permissionReason.waitFor()
  await permissionReason.locator('input').fill('Team permission fixture')
  await permissionReason.locator('input').press('Enter')
  await permissionMatrix.waitFor({ state: 'hidden' })
  assert.equal(permissionWrites.length, 1)
  assert.deepEqual(permissionWrites[0].updates.map((update) => update.userId), [id(104)])
  assert.deepEqual(permissionWrites[0].updates[0].allow, ['discussion.create'])
  assert.equal(permissionWrites[0].reason, 'Team permission fixture')

  // Trash: q-only SearchPanel preserves the trash endpoint and resets pagination.
  await page.goto(`${base}/admin/problems/trash`)
  const trashPanel = page.locator('.search-panel')
  await page.getByText('Needle problem title', { exact: true }).waitFor()
  await geometry(trashPanel)
  await assertNoNestedForms()
  const trashPageTwoStart = reads.length
  await page
    .locator('.pagination-bar')
    .getByRole('button', { name: '下一页', exact: true })
    .click()
  await waitForRead(
    trashPageTwoStart,
    (read) =>
      read.path === '/admin/trash' &&
      read.type === 'problems' &&
      read.page === 2,
  )
  const trashSearchStart = reads.length
  await fillAndSubmit(trashPanel.getByRole('searchbox'), 'needle')
  await waitForSingleQuery(
    trashSearchStart,
    (read) =>
      read.path === '/admin/trash' &&
      read.type === 'problems' &&
      read.q === 'needle',
  )
  assert.equal(reads.at(-1).page, 1)

  // Drive: filename query stays scoped to the current directory and is server-paged.
  await page.goto(`${base}/drive`)
  const driveSearchPanel = page.locator('.drive-search-panel')
  await page.locator('.file-manager-row[data-entry-id="drive-docs"]').dblclick()
  await page
    .locator('.file-manager-breadcrumbs')
    .getByRole('button', { name: 'docs' })
    .waitFor()
  const drivePageTwoStart = reads.length
  await page
    .locator('.drive-manager-card .pagination-bar')
    .getByRole('button', { name: '下一页', exact: true })
    .click()
  await waitForRead(
    drivePageTwoStart,
    (read) =>
      read.path === '/personal/drive/entries' &&
      read.directory === 'docs' &&
      read.page === 2,
  )
  const driveSearchStart = reads.length
  await fillAndSubmit(
    driveSearchPanel.getByRole('searchbox', {
      name: '搜索文件和文件夹',
      exact: true,
    }),
    'find-this',
  )
  await waitForSingleQuery(
    driveSearchStart,
    (read) =>
      read.path === '/personal/drive/entries' &&
      read.directory === 'docs' &&
      read.q === 'find-this',
  )
  const driveSearch = reads.at(-1)
  assert.equal(driveSearch.page, 1)
  await page.getByText('find-this-file.md', { exact: true }).waitFor()
  await geometry(driveSearchPanel)
  await assertNoNestedForms()
  await page.setViewportSize({ width: 390, height: 844 })
  await geometry(driveSearchPanel)
  assert(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
    'drive search must fit a mobile viewport',
  )
  await driveSearchPanel.screenshot({
    path: '/tmp/hsoj-management-drive-mobile.png',
  })

  assert.deepEqual(errors, [])
  await context.close()
  console.log(
    'PASS management SearchPanels: width and joined controls, form boundaries, server q/role/status/path filters, page reset, single submit, and mobile layout',
  )
  console.log(
    'Screenshots: /tmp/hsoj-management-search-dark.png, /tmp/hsoj-management-search-light.png, /tmp/hsoj-management-search-mobile.png, /tmp/hsoj-management-drive-mobile.png',
  )
} finally {
  await browser.close()
}
