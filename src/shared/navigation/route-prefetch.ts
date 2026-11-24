import axios, { type AxiosRequestConfig } from 'axios'
import type { RouteLocationNormalized } from 'vue-router'
import { http, unwrapEnvelope } from '../api/http'
import { i18n } from '../i18n'
import { useAuthStore } from '../../features/auth/stores/auth'
import { useTeamStore } from '../domain/stores/team'
import {
  fetchSitePage,
  sitePagePrefetchKey,
} from '../../features/site-pages/api'
import { driveApi } from '../../features/drive/api'
import type { ProblemBank } from '../../features/problem/types'
import { ensureMarkdownEditorReady } from '../markdown/editor-assets'
import {
  clearRoutePrefetch,
  deleteCustomPrefetch,
  deleteHttpPrefetch,
  normalizePrefetchKey,
  registerCustomPrefetch,
  registerHttpPrefetch,
  type HttpPrefetchOutcome,
} from './prefetch-handoff'
import {
  buildRoutePrefetchPlan,
  isUserProfilePath,
  type PlannedGetRequest,
} from './route-prefetch-plan'

export { buildRoutePrefetchPlan } from './route-prefetch-plan'

type PrefetchRequestConfig = AxiosRequestConfig & {
  _isRoutePrefetch?: boolean
}

function prefetchGet(
  request: PlannedGetRequest,
  signal: AbortSignal,
): Promise<HttpPrefetchOutcome> {
  const config: PrefetchRequestConfig = {
    url: request.url,
    params: request.params,
    paramsSerializer: request.paramsSerializer,
    signal,
    _isRoutePrefetch: true,
  }
  const key = normalizePrefetchKey(http.getUri(config))
  const outcomePromise: Promise<HttpPrefetchOutcome> = http
    .get(request.url, config)
    .then(
      (response): HttpPrefetchOutcome => ({ ok: true, response }),
      (error: unknown): HttpPrefetchOutcome => ({ ok: false, error }),
    )
    .then((outcome) => {
      if (signal.aborted || (!outcome.ok && axios.isCancel(outcome.error))) {
        deleteHttpPrefetch(key, outcomePromise)
      }
      return outcome
    })
  registerHttpPrefetch(key, outcomePromise)
  return outcomePromise
}

function isAdvancedEditorEnabled(): boolean {
  try {
    return (
      typeof localStorage === 'undefined' ||
      localStorage.getItem('oj.submission.disableAdvancedEditor') !== 'true'
    )
  } catch {
    return true
  }
}

let inFlightPrefetch: {
  fullPath: string
  controller: AbortController
  promise: Promise<void>
} | null = null

export function cancelActiveRoutePrefetch() {
  if (inFlightPrefetch) {
    inFlightPrefetch.controller.abort()
    inFlightPrefetch = null
  }
  clearRoutePrefetch()
}

/**
 * Prefetch all primary API data (and lazy Monaco/Chat chunks when applicable)
 * for `to` before Vue Router commits and renders the target page.
 * Concurrent requests to the same `fullPath` coalesce onto the in-flight load.
 */
export function prefetchRoute(
  to: RouteLocationNormalized,
  from: RouteLocationNormalized,
  externalSignal?: AbortSignal,
): Promise<void> {
  if (
    inFlightPrefetch &&
    inFlightPrefetch.fullPath === to.fullPath &&
    !inFlightPrefetch.controller.signal.aborted
  ) {
    return inFlightPrefetch.promise
  }
  if (inFlightPrefetch) {
    inFlightPrefetch.controller.abort()
    inFlightPrefetch = null
  }
  clearRoutePrefetch()

  const controller = new AbortController()
  const onExternalAbort = () => controller.abort()
  if (externalSignal) {
    if (externalSignal.aborted) controller.abort()
    else externalSignal.addEventListener('abort', onExternalAbort, { once: true })
  }

  const auth = useAuthStore()
  const currentLocale =
    i18n.global.locale.value === 'zh-CN' ? 'zh-CN' : 'en-US'
  const plan = buildRoutePrefetchPlan(to, {
    userId: auth.user?.id,
    userRole: auth.user?.role,
    userIsActive: auth.user?.isActive,
    adminPermissions: auth.user?.adminPermissions,
    locale: currentLocale,
    advancedEditorEnabled: isAdvancedEditorEnabled(),
    enteringUserProfileLayout:
      from.matched.length === 0 || !isUserProfilePath(from.path),
  })

  const tasks: Promise<unknown>[] = [
    ensureMarkdownEditorReady().catch(() => undefined),
  ]

  if (plan.teamUuid) {
    const teamStore = useTeamStore()
    tasks.push(teamStore.ensureProfile(plan.teamUuid).catch(() => undefined))
    if (auth.user?.id) {
      tasks.push(
        teamStore
          .ensureMembership(plan.teamUuid, auth.user.id)
          .catch(() => undefined),
      )
    }
  }

  for (const req of plan.gets) {
    tasks.push(prefetchGet(req, controller.signal))
  }

  if (plan.problemsDefaultBanks) {
    const baseQuery = plan.problemsDefaultBanks
    tasks.push(
      (async () => {
        const banksOutcome = await prefetchGet(
          { url: '/problems/catalog/banks' },
          controller.signal,
        )
        if (controller.signal.aborted) return
        let bankIds: string | undefined
        if (banksOutcome.ok) {
          const payload = unwrapEnvelope<{ items?: ProblemBank[] }>(
            banksOutcome.response.data,
          )
          const enabled = (payload?.items ?? []).filter(
            (bank) => bank.isEnabled,
          )
          const primary = enabled
            .filter((bank) => bank.isPrimary)
            .map((bank) => bank.id)
          const selected =
            primary.length > 0 ? primary : enabled.map((bank) => bank.id)
          if (selected.length > 0) bankIds = selected.join(',')
        }
        await prefetchGet(
          {
            url: '/problems',
            params: {
              ...(baseQuery.teamId ? { teamId: baseQuery.teamId } : {}),
              q: baseQuery.q,
              difficulty: baseQuery.difficulty,
              tags: baseQuery.tags,
              scope: baseQuery.scope,
              bankIds,
              page: baseQuery.page,
              pageSize: baseQuery.pageSize,
            },
          },
          controller.signal,
        )
      })(),
    )
  }

  if (plan.sitePage) {
    const key = sitePagePrefetchKey(plan.sitePage, currentLocale)
    const promise = fetchSitePage(plan.sitePage, currentLocale, controller.signal, {
      skipHandoff: true,
    })
    registerCustomPrefetch(key, promise)
    tasks.push(
      promise.catch(() => {
        if (controller.signal.aborted) deleteCustomPrefetch(key, promise)
      }),
    )
  }

  if (plan.publicShareToken) {
    const key = `public-share:${plan.publicShareToken}`
    const promise = driveApi.publicShare(plan.publicShareToken, {
      skipHandoff: true,
      signal: controller.signal,
    })
    registerCustomPrefetch(key, promise)
    tasks.push(
      promise.catch(() => {
        if (controller.signal.aborted) deleteCustomPrefetch(key, promise)
      }),
    )
  }

  if (plan.loadMonaco) {
    tasks.push(
      import('../monaco/loadMonaco')
        .then((mod) => mod.loadMonaco())
        .catch(() => undefined),
    )
  }

  if (plan.loadChat) {
    tasks.push(import('vue-advanced-chat').catch(() => undefined))
  }

  const runPromise = Promise.allSettled(tasks)
    .then(() => undefined)
    .finally(() => {
      if (externalSignal) {
        externalSignal.removeEventListener('abort', onExternalAbort)
      }
      if (inFlightPrefetch?.controller === controller) {
        inFlightPrefetch = null
      }
    })

  inFlightPrefetch = {
    fullPath: to.fullPath,
    controller,
    promise: runPromise,
  }
  return runPromise
}
