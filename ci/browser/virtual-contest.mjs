import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { chromium } from 'playwright'

const base = process.env.SMOKE_URL
assert(base)

const captureDir = process.env.VIRTUAL_CAPTURE_DIR || ''
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const actor = {
  id: id(1),
  email: 'virtual@example.com',
  displayName: 'VirtualRunner',
  role: 'user',
  isActive: true,
  preferredLocale: 'zh-CN',
}
const rival = {
  id: id(2),
  email: 'rival@example.com',
  displayName: 'OfficialWinner',
  role: 'user',
  isActive: true,
  preferredLocale: 'zh-CN',
}
const token = `header.${Buffer.from(
  JSON.stringify({ sub: actor.id, exp: 1999999999 }),
).toString('base64url')}.signature`

const contestId = id(20)
const virtualId = id(30)
const problemSlug = 'virtual-dp'
const submissionId = id(40)
const nowMs = Date.now()
const contestStartsAt = new Date(nowMs - 4 * 3600_000).toISOString()
const contestEndsAt = new Date(nowMs - 2 * 3600_000).toISOString()

const endedContest = {
  id: contestId,
  name: 'NOIP 历史模拟赛',
  description: '已结束比赛，可发起虚拟参赛。',
  startsAt: contestStartsAt,
  endsAt: contestEndsAt,
  format: 'fully_open',
  scoreBasis: 'best',
  scoreboardVisibility: 'live',
  ownScoreVisible: true,
  problems: [{ label: 'A', problemSlug, points: 100 }],
  createdBy: rival.id,
  createdAt: contestStartsAt,
  permissions: {
    manage: false,
    readProblems: false,
    submit: false,
    scoreboard: true,
    registered: true,
    batchTest: false,
  },
}

const problemDetail = {
  id: id(10),
  slug: problemSlug,
  bankId: id(3),
  bank: { id: id(3), displayName: 'Main', kind: 'local' },
  ownerId: rival.id,
  currentRevisionId: id(11),
  permissions: { edit: false, assignPermissions: false },
  tags: ['dp'],
  languages: [
    { language: 'cpp', version: '17', isEnabled: true },
    { language: 'python', version: '3', isEnabled: true },
  ],
  grants: [],
  revisions: [],
  currentRevision: {
    id: id(11),
    revisionNo: 1,
    typeCode: 'traditional',
    typeConfig: {},
    state: 'active',
    visibility: 'public',
    timeLimitMs: 1000,
    memoryLimitKb: 262144,
    branches: [
      {
        branch: 'Default',
        language: 'zh-CN',
        title: '虚拟赛样题',
        statementMode: 'markdown',
        statement: '给定 $n$，求序列和。',
      },
    ],
  },
}

let virtualSession = null
const virtualCancelRequests = []
let scoreboardCalls = 0
let virtualSubmissions = []

if (captureDir) {
  await mkdir(captureDir, { recursive: true })
}

const errors = []
const browser = await chromium.launch({ headless: true })
try {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
  })
  await context.addInitScript((value) => {
    localStorage.setItem('oj.accessToken', value)
    localStorage.setItem('oj.locale', 'zh-CN')
    localStorage.setItem('oj.theme', 'light')
  }, token)

  await context.route(/\/api\//, async (route) => {
    const req = route.request()
    const url = new URL(req.url())
    if (!url.pathname.startsWith('/api/')) return route.continue()
    const path = url.pathname.slice(4)
    let data = { items: [] }

    if (path === '/auth/me') data = actor
    else if (path === '/auth/recaptcha-policy') {
      data = {
        deploymentEnabled: false,
        groups: [],
        revision: { revisionNo: 1, enabled: {} },
        catalog: [],
      }
    } else if (path === '/auth/refresh') {
      data = { user: actor, accessToken: token }
    } else if (path === '/domains/0') {
      data = { id: '0', kind: 'root', name: 'HsOJ' }
    } else if (path === '/domains/0/me') {
      data = {
        domainId: '0',
        userId: actor.id,
        isMember: true,
        role: 'member',
        allowPermissions: [],
        denyPermissions: [],
      }
    } else if (path === `/users/${actor.id}`) {
      data = actor
    } else if (path === `/contests/${contestId}`) {
      data = endedContest
    } else if (path === '/contests') {
      data = { items: [endedContest], total: 1, page: 1, pageSize: 50 }
    } else if (path === '/virtual-participations') {
      data = { items: virtualSession ? [virtualSession] : [] }
    } else if (
      path === `/contests/${contestId}/virtual` &&
      req.method() === 'POST'
    ) {
      const body = req.postDataJSON() || {}
      const startsAt = body.startsAt
        ? new Date(body.startsAt)
        : new Date(Date.now())
      const endsAt = new Date(startsAt.getTime() + 2 * 3600_000)
      virtualSession = {
        id: virtualId,
        contestId,
        userId: actor.id,
        startsAt: startsAt.toISOString(),
        endsAt: endsAt.toISOString(),
        createdAt: new Date().toISOString(),
        status: startsAt.getTime() > Date.now() ? 'upcoming' : 'running',
        contestName: endedContest.name,
        contestFormat: endedContest.format,
        contestDurationSeconds: 7200,
      }
      data = virtualSession
      await route.fulfill({
        status: 201,
        contentType: 'application/json',
        body: JSON.stringify({ data }),
      })
      return
    } else if (path === `/contests/${contestId}/virtual/${virtualId}`) {
      if (req.method() === 'PATCH') {
        const body = req.postDataJSON() || {}
        if (body.cancel && virtualSession) {
          virtualCancelRequests.push(body)
          virtualSession = {
            ...virtualSession,
            canceledAt: new Date().toISOString(),
            status: 'canceled',
          }
        }
        data = virtualSession
      } else {
        data = { virtual: virtualSession, contest: endedContest }
      }
    } else if (
      path === `/contests/${contestId}/virtual/${virtualId}/problems/A`
    ) {
      data = {
        contestId,
        virtualId,
        label: 'A',
        points: 100,
        problem: problemDetail,
      }
    } else if (
      path === `/contests/${contestId}/virtual/${virtualId}/submit` &&
      req.method() === 'POST'
    ) {
      virtualSubmissions = [
        {
          id: submissionId,
          userId: actor.id,
          problemSlug,
          language: 'cpp/17',
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          contestId,
          virtualParticipationId: virtualId,
          currentRevisionId: id(41),
          currentRevision: {
            id: id(41),
            revisionNo: 1,
            status: 'done',
            verdict: 'accepted',
            verdictCode: 'accepted',
            score: 100,
            totalTimeMs: 25,
            peakMemoryKb: 1024,
            cases: [],
          },
          sharing: { isPublic: false, isOpenSource: false },
        },
      ]
      data = { id: submissionId }
      await route.fulfill({
        status: 202,
        contentType: 'application/json',
        body: JSON.stringify({ data }),
      })
      return
    } else if (
      path === `/contests/${contestId}/virtual/${virtualId}/submissions`
    ) {
      data = {
        items: virtualSubmissions,
        total: virtualSubmissions.length,
        page: 1,
        pageSize: 20,
      }
    } else if (
      path === `/contests/${contestId}/virtual/${virtualId}/scoreboard`
    ) {
      scoreboardCalls++
      const entries = [
        {
          rank: 1,
          userId: rival.id,
          displayName: rival.displayName,
          totalScore: 100,
          solvedCount: 1,
          penaltyMinutes: 12,
          runtimeMs: 18,
          problems: [
            {
              label: 'A',
              score: 100,
              isSolved: true,
              attempts: 1,
              penaltyMinutes: 12,
              runtimeMs: 18,
            },
          ],
        },
        {
          rank: 1,
          userId: actor.id,
          displayName: actor.displayName,
          isVirtual: true,
          virtualParticipationId: virtualId,
          totalScore: 100,
          solvedCount: 1,
          penaltyMinutes: 5,
          runtimeMs: 25,
          problems: [
            {
              label: 'A',
              score: 100,
              isSolved: true,
              attempts: 1,
              penaltyMinutes: 5,
              runtimeMs: 25,
              submissionId,
            },
          ],
        },
      ]
      data = {
        contestId,
        format: 'fully_open',
        generatedAt: new Date().toISOString(),
        freeze: { isFrozen: false, bypassed: false },
        virtual: {
          id: virtualId,
          startsAt: virtualSession.startsAt,
          endsAt: virtualSession.endsAt,
          elapsedSeconds: scoreboardCalls > 1 ? 600 : 120,
          totalSeconds: 7200,
          status: 'running',
        },
        entries,
      }
    } else if (path === `/problems/${problemSlug}`) {
      data = problemDetail
    } else if (path === '/discussions') {
      data = { items: [], total: 0, page: 1, pageSize: 20 }
    } else if (path === '/submissions') {
      data = { items: [], total: 0, page: 1, pageSize: 20 }
    }

    await route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({ data }),
    })
  })

  const page = await context.newPage()
  page.setDefaultTimeout(10000)
  page.on('pageerror', (err) => errors.push(err.message))
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text())
  })

  // 1. Ended contest shows Virtual Contest button -> open modal -> schedule option visible -> start immediately
  await page.goto(`${base}/contests/${contestId}`)
  await page.locator('.virtual-start-btn').waitFor()
  await page.locator('.virtual-start-btn').click()
  await page.locator('.virtual-modal').waitFor()
  await page.getByLabel('预约开始时间', { exact: true }).check()
  await page.locator('.virtual-field input[type="datetime-local"]').waitFor()
  await page.getByLabel('立即开始', { exact: true }).check()
  await page.getByRole('button', { name: '立即开始虚拟参赛', exact: true }).click()

  await page.waitForURL(new RegExp(`/contests/${contestId}/virtual/${virtualId}$`))
  await page.locator('.virtual-mode-pill').waitFor()
  assert.equal(await page.getByRole('tab').count(), 4)

  // 2. Virtual problems tab shows virtual problem + main bank link
  await page.getByRole('tab', { name: '题目列表', exact: true }).click()
  await page.locator('.contest-problem-row').waitFor()
  assert.equal(
    await page.locator('.contest-problem-row').getAttribute('href'),
    `/contests/${contestId}/virtual/${virtualId}/problems/A`,
  )
  assert.equal(
    await page.locator('.virtual-bank-link').getAttribute('href'),
    `/problems/${problemSlug}`,
  )

  // 3. Real-time virtual scoreboard renders both official & virtual rows + replay badge + manual refresh
  await page.getByRole('tab', { name: '排行榜', exact: true }).click()
  await page.waitForURL(
    new RegExp(`/contests/${contestId}/virtual/${virtualId}/scoreboard$`),
  )
  await page.locator('.row-virtual .virtual-entry-badge').waitFor()
  assert.equal(await page.locator('.scoreboard-table tbody tr').count(), 2)
  await page.locator('.refresh-btn').click()
  assert(scoreboardCalls >= 2)

  if (captureDir) {
    await page.screenshot({
      path: `${captureDir}/virtual-scoreboard-light-desktop.png`,
      fullPage: true,
    })
    await page.getByRole('button', { name: '切换明暗主题', exact: true }).click()
    await page.waitForTimeout(150)
    await page.screenshot({
      path: `${captureDir}/virtual-scoreboard-dark-desktop.png`,
      fullPage: true,
    })
    await page.getByRole('button', { name: '切换明暗主题', exact: true }).click()
    await page.setViewportSize({ width: 390, height: 844 })
    await page.waitForTimeout(150)
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    )
    await page.screenshot({
      path: `${captureDir}/virtual-scoreboard-light-mobile.png`,
      fullPage: true,
    })
    await page.setViewportSize({ width: 1440, height: 1000 })
  }

  // 4. Main problem bank stays open directly
  await page.goto(`${base}/problems/${problemSlug}`)
  await page.locator('.problem-title').waitFor()

  // 5. Personal Center -> Contests shows active virtual contests list
  await page.goto(`${base}/users/mine/contests`)
  await page.locator('.virtual-profile-card .virtual-row').waitFor()
  assert.equal(
    await page.locator('.virtual-profile-card .virtual-row').getAttribute('href'),
    `/contests/${contestId}/virtual/${virtualId}`,
  )

  if (captureDir) {
    await page.screenshot({
      path: `${captureDir}/personal-virtual-contests-desktop.png`,
      fullPage: true,
    })
  }

  // 6. End early danger button requires a confirmation dialog before PATCH
  await page.goto(`${base}/contests/${contestId}/virtual/${virtualId}`)
  const endEarlyBtn = page.locator('.contest-actions .danger-action')
  await endEarlyBtn.waitFor()
  await endEarlyBtn.click()
  const confirmPopover = page.locator('.confirm-popover')
  await confirmPopover.waitFor()
  assert.equal(virtualCancelRequests.length, 0, 'opening confirmation must not send PATCH')
  await confirmPopover.getByRole('button', { name: '取消', exact: true }).click()
  await confirmPopover.waitFor({ state: 'hidden' })
  assert.equal(virtualCancelRequests.length, 0, 'canceling confirmation must not end virtual session')
  await endEarlyBtn.click()
  await confirmPopover.waitFor()
  await page.screenshot({
    path: '/home/cyril/.gemini/antigravity/brain/ac459888-8542-4278-8e1e-e3eb771cb6f5/captures/virtual-end-early-confirm.png',
    fullPage: true,
    animations: 'disabled',
  })
  const patchResponse = page.waitForResponse(
    (res) =>
      new URL(res.url()).pathname ===
        `/api/contests/${contestId}/virtual/${virtualId}` &&
      res.request().method() === 'PATCH',
  )
  await confirmPopover.getByRole('button', { name: '提前结束', exact: true }).click()
  await patchResponse
  assert.equal(virtualCancelRequests.length, 1)
  await page.getByText('已结束本次虚拟参赛', { exact: true }).waitFor()

  assert.deepEqual(errors, [])
  console.log(
    'Virtual contest modal, live replay scoreboard, unrestricted main bank, and personal center list passed',
  )
} finally {
  await browser.close()
}
