import type { LocationQuery, RouteLocationNormalized } from 'vue-router'
import { PAGE_SIZES } from '../pagination'
import { parsePageQuery } from '../composables/useServerPagination'
import { parseProblemSlugQuery } from '../../features/discussion/problem-query'
import type { SitePageSlug } from '../../features/site-pages/api'
import { ADMIN_CAPABILITY_ROUTES, type AdminCapability } from '../../features/admin/capabilities'

type ProblemScope = 'public' | 'owned' | 'shared' | 'all'

export type PlannedGetRequest = {
  url: string
  params?: Record<string, unknown>
  paramsSerializer?: { indexes: null }
}

export type RoutePrefetchContext = {
  userId?: string
  userRole?: string
  userIsActive?: boolean
  adminPermissions?: AdminCapability[]
  locale: 'zh-CN' | 'en-US'
  advancedEditorEnabled: boolean
  enteringUserProfileLayout: boolean
}

export type RoutePrefetchPlan = {
  gets: PlannedGetRequest[]
  problemsDefaultBanks?: {
    scope?: ProblemScope
    teamId?: string
    q?: string
    difficulty?: number
    tags?: string
    page: number
    pageSize: number
  }
  sitePage?: SitePageSlug
  publicShareToken?: string
  teamUuid?: string
  loadMonaco?: boolean
  loadChat?: boolean
}

function queryString(value: LocationQuery[string]): string {
  const raw = Array.isArray(value) ? value[0] : value
  return typeof raw === 'string' ? raw : ''
}

function stringList(value: LocationQuery[string]): string[] {
  const raw = queryString(value)
  return raw ? raw.split(',').filter(Boolean) : []
}

function nonNegativeInt(value: LocationQuery[string]): number | null {
  const raw = queryString(value)
  if (!raw) return null
  const n = Number(raw)
  return Number.isInteger(n) && n >= 0 ? n : null
}

function stripWorkspacePrefix(path: string): {
  stripped: string
  teamUuid?: string
  isPersonal: boolean
} {
  const teamMatch = path.match(/^\/team\/([^/]+)(\/.*)?$/)
  if (teamMatch) {
    return {
      stripped: teamMatch[2] || '/',
      teamUuid: decodeURIComponent(teamMatch[1]!),
      isPersonal: false,
    }
  }
  if (path === '/personal' || path.startsWith('/personal/')) {
    return {
      stripped: path.slice('/personal'.length) || '/',
      isPersonal: true,
    }
  }
  return { stripped: path, isPersonal: false }
}

export function isUserProfilePath(path: string): boolean {
  return /^\/(?:user\/mine|users\/[^/]+)(?:\/|$)/.test(path)
}

/**
 * Pure URL -> initial page API planner. Mirrors each page's exact mount-time
 * GET endpoints & query parameters so the page consumes the one-shot handoff
 * with zero duplicate requests.
 */
export function buildRoutePrefetchPlan(
  to: Pick<RouteLocationNormalized, 'path' | 'params' | 'query' | 'meta'>,
  context: RoutePrefetchContext,
): RoutePrefetchPlan {
  const plan: RoutePrefetchPlan = { gets: [] }
  const { stripped, teamUuid, isPersonal } = stripWorkspacePrefix(to.path)
  const isTeam = Boolean(teamUuid)
  if (teamUuid) plan.teamUuid = teamUuid

  const param = (key: string) => {
    const value = to.params[key]
    return typeof value === 'string'
      ? value
      : Array.isArray(value)
        ? (value[0] ?? '')
        : ''
  }

  // Public site pages (/about, /about/terms-of-service, ...)
  if (to.path === '/about') {
    plan.sitePage = 'about'
    return plan
  }
  if (to.path === '/about/terms-of-service') {
    plan.sitePage = 'terms-of-service'
    return plan
  }
  if (to.path === '/about/privacy-policy') {
    plan.sitePage = 'privacy-policy'
    return plan
  }
  if (to.path === '/about/disclaimer') {
    plan.sitePage = 'disclaimer'
    return plan
  }

  // Public file share page
  const shareMatch = to.path.match(/^\/file-shares\/([^/]+)$/)
  if (shareMatch) {
    plan.publicShareToken = param('token') || decodeURIComponent(shareMatch[1]!)
    return plan
  }

  // Home page
  if (to.path === '/home') {
    plan.gets.push({ url: '/site-pages/home' })
    return plan
  }

  // Submissions: temporary / detail / global list
  if (to.path === '/submissions/temporary/new') {
    plan.gets.push({ url: '/problems/catalog/languages' })
    const forkId = queryString(to.query.fork)
    if (forkId) {
      plan.gets.push({ url: `/submissions/${forkId}` })
    }
    if (context.advancedEditorEnabled) plan.loadMonaco = true
    return plan
  }
  const submissionDetailMatch = to.path.match(/^\/submissions\/([^/]+)$/)
  if (submissionDetailMatch) {
    const id = param('id') || decodeURIComponent(submissionDetailMatch[1]!)
    plan.gets.push({ url: `/submissions/${id}` })
    return plan
  }
  if (to.path === '/submissions') {
    plan.gets.push({
      url: '/submissions',
      params: {
        scope: 'public',
        page: parsePageQuery(to.query.page),
        pageSize: PAGE_SIZES.submissions,
      },
      paramsSerializer: { indexes: null },
    })
    return plan
  }

  // Admin routes: denied pages keep the layout denial and must not fetch protected data.
  if (to.path === '/admin' || to.path.startsWith('/admin/')) {
    if (context.userIsActive === false) return plan
    const required = ADMIN_CAPABILITY_ROUTES[to.path]
    if (context.userRole !== 'admin' && (!required || context.userRole !== 'moderator' || !context.adminPermissions?.includes(required))) return plan
    if (to.path === '/admin') {
      plan.gets.push({ url: '/admin/llm' })
    } else if (to.path === '/admin/users') {
      plan.gets.push({
        url: '/admin/users',
        params: { page: 1, pageSize: 50 },
      })
    } else if (to.path === '/admin/recaptcha') {
      plan.gets.push({ url: '/admin/recaptcha' })
    } else if (to.path === '/admin/file-import-domains') {
      plan.gets.push({ url: '/admin/file-import-domains' })
    } else if (to.path === '/admin/logs') {
      plan.gets.push({
        url: '/admin/logs',
        params: {
          page: parsePageQuery(to.query.page),
          pageSize: PAGE_SIZES.users,
        },
      })
    } else if (to.path === '/admin/submissions') {
      plan.gets.push({
        url: '/admin/submissions',
        params: {
          page: parsePageQuery(to.query.page),
          pageSize: PAGE_SIZES.submissions,
        },
        paramsSerializer: { indexes: null },
      })
    } else if (to.path === '/admin/judge') {
      plan.gets.push(
        { url: '/admin/judge/workers' },
        {
          url: '/admin/judge/queue',
          params: {
            page: parsePageQuery(to.query.page),
            pageSize: 50,
          },
        },
      )
    } else if (to.path === '/admin/translate') {
      plan.gets.push(
        { url: '/admin/translate/concurrency' },
        {
          url: '/admin/translate/tasks',
          params: { page: 1, pageSize: 50, activeOnly: false },
        },
      )
    } else if (to.path === '/admin/problems/trash') {
      plan.gets.push({
        url: '/admin/trash',
        params: { type: 'problems', page: 1, pageSize: 20 },
      })
    } else if (to.path === '/admin/problem-banks') {
      plan.gets.push({ url: '/problems/catalog/banks' })
    }
    return plan
  }

  // Pastebin
  if (to.path === '/pastebin') {
    const scope = queryString(to.query.scope) === 'global' ? 'public' : 'mine'
    plan.gets.push({
      url: '/pastes',
      params: { scope, page: 1 },
    })
    return plan
  }
  const pasteDetailMatch = to.path.match(/^\/pastebin\/([^/]+)$/)
  if (pasteDetailMatch && pasteDetailMatch[1] !== 'new') {
    const id = param('id') || decodeURIComponent(pasteDetailMatch[1]!)
    plan.gets.push({ url: `/pastes/${id}` })
    return plan
  }

  // Chat
  if (to.path === '/chat') {
    plan.gets.push({ url: '/chat/conversations', params: { page: 1 } })
    const peer = queryString(to.query.peer)
    if (peer) {
      plan.gets.push({
        url: `/chat/conversations/with/${encodeURIComponent(peer)}`,
      })
    }
    plan.loadChat = true
    return plan
  }

  // Invitations (top-level)
  const teamInviteMatch = to.path.match(/^\/team-invitations\/([^/]+)$/)
  if (teamInviteMatch) {
    const id = param('id') || decodeURIComponent(teamInviteMatch[1]!)
    plan.gets.push({ url: `/teams/invitations/${id}` })
    return plan
  }
  const topContestInviteMatch = to.path.match(
    /^\/contest-invitations\/([^/]+)$/,
  )
  if (topContestInviteMatch) {
    const id =
      param('invitationId') || decodeURIComponent(topContestInviteMatch[1]!)
    plan.gets.push({
      url: `/contests/invitations/${encodeURIComponent(id)}`,
    })
    return plan
  }

  // Teams & Users directory
  if (to.path === '/teams') {
    plan.gets.push({
      url: '/teams',
      params: { scope: 'all', page: 1, pageSize: PAGE_SIZES.teams },
    })
    return plan
  }
  if (to.path === '/users') {
    plan.gets.push({
      url: '/users',
      params: { page: 1, pageSize: PAGE_SIZES.users },
    })
    return plan
  }

  // User profile / personal center routes (/user/mine/* & /users/:id/*)
  const profileMatch = to.path.match(/^\/(?:user\/(mine)|users\/([^/]+))\/(.+)$/)
  if (profileMatch) {
    const rawId = profileMatch[1] || decodeURIComponent(profileMatch[2]!)
    const resolvedUserId = rawId === 'mine' ? (context.userId ?? '') : rawId
    const sub = profileMatch[3]!
    const isSelf = Boolean(context.userId && resolvedUserId === context.userId)
    if (
      context.enteringUserProfileLayout &&
      isSelf &&
      sub !== 'settings' &&
      sub !== 'profile' &&
      resolvedUserId
    ) {
      plan.gets.push({ url: `/users/${resolvedUserId}/profile` })
    }
    if (sub === 'profile' && resolvedUserId) {
      plan.gets.push({ url: `/users/${resolvedUserId}/profile` })
    } else if (sub === 'settings' && context.userId) {
      plan.gets.push({ url: `/users/${context.userId}/profile` })
    } else if (sub === 'drive') {
      plan.gets.push(
        { url: '/personal/drive' },
        {
          url: '/personal/drive/entries',
          params: { path: '', page: 1, pageSize: 50 },
        },
      )
    } else if (sub === 'favorites') {
      plan.gets.push({
        url: '/personal/favorites',
        params: { sort: 'time', order: 'desc', page: 1, pageSize: 20 },
      })
    } else if (sub === 'problems' && resolvedUserId) {
      plan.gets.push({
        url: '/problems',
        params: {
          ownerId: resolvedUserId,
          scope: 'all',
          page: 1,
          pageSize: PAGE_SIZES.problems,
        },
      })
    } else if (sub === 'blogs' && resolvedUserId) {
      plan.gets.push({
        url: '/blogs',
        params: {
          authorId: resolvedUserId,
          page: 1,
          pageSize: PAGE_SIZES.blogs,
        },
      })
    } else if (sub === 'discussions' && resolvedUserId) {
      plan.gets.push({
        url: '/discussions',
        params: {
          authorId: resolvedUserId,
          page: 1,
          pageSize: PAGE_SIZES.discussions,
        },
      })
    } else if (sub === 'contests' && resolvedUserId) {
      plan.gets.push(
        {
          url: '/contests',
          params: {
            ownerId: resolvedUserId,
            page: 1,
            pageSize: PAGE_SIZES.contests,
          },
        },
        {
          url: '/contests',
          params: {
            participantId: resolvedUserId,
            page: 1,
            pageSize: PAGE_SIZES.contests,
          },
        },
      )
    } else if (sub === 'problem-sets') {
      plan.gets.push({
        url: '/problem-sets',
        params: { scope: 'mine', page: 1, pageSize: 20 },
      })
    } else {
      const psDetailMatch = sub.match(/^problem-sets\/([^/]+)$/)
      if (psDetailMatch) {
        const psId =
          param('problemSetId') || decodeURIComponent(psDetailMatch[1]!)
        const enc = encodeURIComponent(psId)
        plan.gets.push(
          { url: `/problem-sets/${enc}` },
          {
            url: `/problem-sets/${enc}/problems`,
            params: { page: 1, pageSize: 20 },
          },
        )
      }
    }
    return plan
  }

  // Team-only workspace pages (/team/:teamUuid/home|members|submissions|permissions|contest-invitations)
  if (isTeam && teamUuid) {
    if (stripped === '/home') {
      plan.gets.push({ url: `/teams/${teamUuid}/users` })
      return plan
    }
    if (stripped === '/members' || stripped === '/permissions') {
      plan.gets.push({
        url: `/teams/${teamUuid}/users`,
        params: { page: 1, pageSize: 50 },
      })
      return plan
    }
    if (stripped === '/submissions') {
      plan.gets.push({
        url: '/submissions',
        params: {
          scope: 'team',
          teamId: teamUuid,
          subject: 'all',
          page: parsePageQuery(to.query.page),
          pageSize: PAGE_SIZES.submissions,
        },
        paramsSerializer: { indexes: null },
      })
      return plan
    }
    const teamContestInvite = stripped.match(/^\/contest-invitations\/([^/]+)$/)
    if (teamContestInvite) {
      const id =
        param('invitationId') || decodeURIComponent(teamContestInvite[1]!)
      plan.gets.push({
        url: `/contests/invitations/${encodeURIComponent(id)}`,
      })
      return plan
    }
  }

  // Shared workspace routes (site / personal / team)
  if (stripped === '/problem-sets') {
    plan.gets.push({
      url: '/problem-sets',
      params: {
        ...(isTeam && teamUuid ? { teamId: teamUuid } : { scope: 'public' }),
        page: 1,
        pageSize: 20,
      },
    })
    return plan
  }
  const psMatch = stripped.match(/^\/problem-sets\/([^/]+)$/)
  if (psMatch) {
    const psId = param('id') || decodeURIComponent(psMatch[1]!)
    const enc = encodeURIComponent(psId)
    plan.gets.push(
      { url: `/problem-sets/${enc}` },
      {
        url: `/problem-sets/${enc}/problems`,
        params: { page: 1, pageSize: 20 },
      },
    )
    return plan
  }

  if (stripped === '/problems/new') {
    plan.gets.push(
      { url: '/problems/catalog/banks' },
      { url: '/problems/catalog/types' },
      { url: '/problems/catalog/languages' },
    )
    return plan
  }
  const problemEditMatch = stripped.match(/^\/problems\/([^/]+)\/edit$/)
  if (problemEditMatch) {
    const slug = param('slug') || decodeURIComponent(problemEditMatch[1]!)
    const enc = encodeURIComponent(slug)
    plan.gets.push({ url: `/problems/${enc}/editor` })
    const tab = queryString(to.query.tab)
    if (tab === 'testdata') {
      plan.gets.push(
        { url: `/problems/${enc}/editor/testdata` },
        { url: `/problems/${enc}/files` },
      )
    } else if (tab === 'grants') {
      plan.gets.push({ url: `/problems/${slug}/acl` })
    } else if (tab === 'config') {
      plan.gets.push(
        { url: '/problems/catalog/banks' },
        { url: '/problems/catalog/types' },
        { url: '/problems/catalog/languages' },
      )
    }
    return plan
  }
  const problemSubmitMatch = stripped.match(/^\/problems\/([^/]+)\/submit$/)
  if (problemSubmitMatch) {
    const slug = param('slug') || decodeURIComponent(problemSubmitMatch[1]!)
    plan.gets.push({ url: `/problems/${encodeURIComponent(slug)}` })
    if (context.advancedEditorEnabled) plan.loadMonaco = true
    return plan
  }
  const problemIdeMatch = stripped.match(/^\/problems\/([^/]+)\/ide$/)
  if (problemIdeMatch) {
    const slug = param('slug') || decodeURIComponent(problemIdeMatch[1]!)
    plan.gets.push({ url: `/problems/${encodeURIComponent(slug)}` })
    if (context.advancedEditorEnabled) plan.loadMonaco = true
    return plan
  }
  const problemSubsMatch = stripped.match(/^\/problems\/([^/]+)\/submissions$/)
  if (problemSubsMatch) {
    const slug = param('slug') || decodeURIComponent(problemSubsMatch[1]!)
    const requestedScope = queryString(to.query.scope)
    const allowedScope = requestedScope === 'team' && isTeam && teamUuid
      ? 'team'
      : requestedScope === 'all' && context.userRole === 'admin' && context.userIsActive !== false
        ? 'all'
        : requestedScope === 'mine'
          ? 'mine'
          : 'public'
    plan.gets.push({
      url: '/submissions',
      params: {
        problemSlug: slug,
        scope: allowedScope,
        ...(allowedScope === 'team' && teamUuid ? { teamId: teamUuid } : {}),
        page: parsePageQuery(to.query.page),
        pageSize: PAGE_SIZES.submissions,
      },
      paramsSerializer: { indexes: null },
    })
    return plan
  }
  const problemDetailMatch = stripped.match(/^\/problems\/([^/]+)$/)
  if (problemDetailMatch) {
    const slug = param('slug') || decodeURIComponent(problemDetailMatch[1]!)
    plan.gets.push({ url: `/problems/${encodeURIComponent(slug)}` })
    return plan
  }
  if (stripped === '/problems') {
    const rawScope = queryString(to.query.scope)
    const scope: ProblemScope | undefined = ['public', 'owned', 'shared', 'all'].includes(
      rawScope,
    )
      ? (rawScope as ProblemScope)
      : isPersonal
        ? 'owned'
        : isTeam
          ? 'all'
          : undefined
    const q = queryString(to.query.search).trim() || undefined
    const difficulty = nonNegativeInt(to.query.difficulty) ?? undefined
    const tagsList = stringList(to.query.tags)
    const tags = tagsList.length ? tagsList.join(',') : undefined
    const page = Math.max(1, nonNegativeInt(to.query.page) ?? 1)
    const pageSize = PAGE_SIZES.problems
    const banksQuery = queryString(to.query.banks)
    if (banksQuery) {
      const bankIdsList = banksQuery === 'all' ? [] : stringList(to.query.banks)
      plan.gets.push({
        url: '/problems',
        params: {
          ...(isTeam && teamUuid ? { teamId: teamUuid } : {}),
          q,
          difficulty,
          tags,
          scope,
          bankIds: bankIdsList.length ? bankIdsList.join(',') : undefined,
          page,
          pageSize,
        },
      })
    } else {
      plan.problemsDefaultBanks = {
        scope,
        ...(isTeam && teamUuid ? { teamId: teamUuid } : {}),
        q,
        difficulty,
        tags,
        page,
        pageSize,
      }
    }
    return plan
  }

  // Contests
  const contestProblemSubmit = stripped.match(
    /^\/contests\/([^/]+)\/problems\/([^/]+)\/submit$/,
  )
  if (contestProblemSubmit) {
    const cid = param('contestId') || decodeURIComponent(contestProblemSubmit[1]!)
    const label =
      param('problemLabel') || decodeURIComponent(contestProblemSubmit[2]!)
    plan.gets.push(
      { url: `/contests/${cid}/problems/${encodeURIComponent(label)}` },
      { url: `/contests/${cid}` },
    )
    if (context.advancedEditorEnabled) plan.loadMonaco = true
    return plan
  }
  const contestProblemDetail = stripped.match(
    /^\/contests\/([^/]+)\/problems\/([^/]+)$/,
  )
  if (contestProblemDetail) {
    const cid = param('contestId') || decodeURIComponent(contestProblemDetail[1]!)
    const label =
      param('problemLabel') || decodeURIComponent(contestProblemDetail[2]!)
    plan.gets.push(
      { url: `/contests/${cid}/problems/${encodeURIComponent(label)}` },
      { url: `/contests/${cid}` },
    )
    return plan
  }
  const contestEdit = stripped.match(/^\/contests\/([^/]+)\/edit$/)
  if (contestEdit) {
    const cid = param('contestId') || decodeURIComponent(contestEdit[1]!)
    plan.gets.push({ url: `/contests/${cid}` })
    return plan
  }
  const contestScoreboard = stripped.match(/^\/contests\/([^/]+)\/scoreboard$/)
  if (contestScoreboard) {
    const cid = param('contestId') || decodeURIComponent(contestScoreboard[1]!)
    plan.gets.push(
      { url: `/contests/${cid}` },
      { url: `/contests/${cid}/scoreboard` },
    )
    return plan
  }
  const contestInvite = stripped.match(
    /^\/contests\/invitations\/([^/]+)(?:\/accept)?$/,
  )
  if (contestInvite) {
    const id =
      param('invitationId') || decodeURIComponent(contestInvite[1]!)
    plan.gets.push({
      url: `/contests/invitations/${encodeURIComponent(id)}`,
    })
    return plan
  }
  const contestDetail = stripped.match(/^\/contests\/([^/]+)$/)
  if (contestDetail && contestDetail[1] !== 'new') {
    const cid = param('contestId') || decodeURIComponent(contestDetail[1]!)
    plan.gets.push({ url: `/contests/${cid}` })
    const tab = queryString(to.query.tab)
    if (tab === 'submissions') {
      plan.gets.push({
        url: `/contests/${encodeURIComponent(cid)}/submissions`,
        params: {
          page: parsePageQuery(to.query.page),
          pageSize: PAGE_SIZES.submissions,
        },
      })
    } else if (tab === 'scoreboard') {
      plan.gets.push({ url: `/contests/${cid}/scoreboard` })
    }
    return plan
  }
  if (stripped === '/contests') {
    plan.gets.push({
      url: '/contests',
      params: {
        sort: 'startsAt',
        order: 'asc',
        ...(isTeam && teamUuid ? { teamId: teamUuid } : {}),
        ...(isPersonal && context.userId ? { ownerId: context.userId } : {}),
        page: 1,
        pageSize: PAGE_SIZES.contests,
      },
    })
    return plan
  }

  // Blogs
  const blogDetail = stripped.match(/^\/blogs\/([^/]+)$/)
  if (blogDetail && blogDetail[1] !== 'new') {
    const slug = param('slug') || decodeURIComponent(blogDetail[1]!)
    const enc = encodeURIComponent(slug)
    plan.gets.push(
      { url: `/blogs/${enc}` },
      {
        url: `/blogs/${enc}/comments`,
        params: {
          sort: 'floor',
          order: 'asc',
          view: 'linear',
          page: 1,
          pageSize: 20,
        },
      },
    )
    return plan
  }
  if (stripped === '/blogs') {
    plan.gets.push({
      url: '/blogs',
      params: {
        sort: 'createdAt',
        order: 'desc',
        ...(isTeam && teamUuid ? { teamId: teamUuid } : {}),
        ...(isPersonal && context.userId ? { authorId: context.userId } : {}),
        page: 1,
        pageSize: PAGE_SIZES.blogs,
      },
    })
    return plan
  }

  // Discussions
  if (stripped === '/discussions/new') {
    const problemSlug = parseProblemSlugQuery(to.query.problem)
    if (problemSlug) {
      plan.gets.push({ url: `/problems/${encodeURIComponent(problemSlug)}` })
    }
    return plan
  }
  const discussionDetail = stripped.match(/^\/discussions\/([^/]+)$/)
  if (discussionDetail) {
    const id = param('id') || decodeURIComponent(discussionDetail[1]!)
    plan.gets.push(
      { url: `/discussions/${id}` },
      {
        url: `/discussions/${id}/replies`,
        params: {
          sort: 'floor',
          order: 'asc',
          view: 'linear',
          page: 1,
          pageSize: 20,
        },
      },
    )
    return plan
  }
  if (stripped === '/discussions') {
    const problemSlug = parseProblemSlugQuery(to.query.problem)
    plan.gets.push({
      url: '/discussions',
      params: {
        q: problemSlug ? `【${problemSlug}】` : undefined,
        sort: 'createdAt',
        order: 'desc',
        ...(isTeam && teamUuid ? { teamId: teamUuid } : {}),
        page: 1,
        pageSize: PAGE_SIZES.discussions,
      },
    })
    return plan
  }

  return plan
}
