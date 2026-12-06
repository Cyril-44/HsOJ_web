import { isRecaptchaRetryError, recaptchaHeaders } from './recaptcha'
import axios, { type InternalAxiosRequestConfig } from 'axios'
import { assertUploadSize } from '../files/payload'
import { clearFileResources } from '../files/resources'
import { sameAuthSession, tokenUsable } from '../auth/token'
import { i18n } from '../i18n'
import {
  isFixedRecaptchaExempt,
  resolveRecaptchaPolicy,
} from '../domain/recaptcha-settings'
import { API_ERROR_REASON_KEYS, apiErrorMessageKey } from './error-codes'
import {
  pageTransition,
  setPageTransitionApiBaseUrl,
} from '../navigation/page-transition'
import {
  clearRoutePrefetch,
  consumeHttpPrefetch,
  normalizePrefetchKey,
} from '../navigation/prefetch-handoff'

const configuredBaseUrl = import.meta.env.VITE_API_BASE_URL?.trim()

function resolveBaseUrl(value: string | undefined): string {
  // The executable OpenAPI contract is mounted at the server root (`/healthz`,
  // `/auth/login`, ...). An explicit `/api/v1` value is still preserved for
  // deployments that put a reverse proxy in front of the service.
  if (!value) return 'http://localhost:8080'
  const origin = value.replace(/\/+$/, '')
  return origin
}

export const apiBaseUrl = resolveBaseUrl(configuredBaseUrl)
setPageTransitionApiBaseUrl(apiBaseUrl)

export const http = axios.create({
  baseURL: apiBaseUrl,
  timeout: 10000,
  withCredentials: true,
  // HsOJ authenticates via Bearer + HttpOnly refresh cookie rather than XSRF-TOKEN;
  // disabling prevents Axios 1.21+'s per-request async cookieStore.get() delay before xhr.send().
  withXSRFToken: false,
})

let fallbackUuidCounter = 0

/**
 * `crypto.randomUUID()` is only available in secure browser contexts. The Vite
 * dev server may also be opened through a plain-HTTP hostname or IP address,
 * where login and registration still need a valid idempotency key.
 */
export function createIdempotencyKey(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    try {
      return globalThis.crypto.randomUUID()
    } catch {
      // Fall through to the byte-based UUID implementation below.
    }
  }

  const bytes = new Uint8Array(16)
  if (typeof globalThis.crypto?.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(bytes)
  } else {
    fallbackUuidCounter = (fallbackUuidCounter + 1) % 0x100
    const timestamp = Date.now()
    for (let index = 0; index < bytes.length; index += 1) {
      bytes[index] =
        (timestamp >> ((index % 4) * 8)) ^
        (Math.random() * 0xff) ^
        (fallbackUuidCounter + index)
    }
  }

  // Set the RFC 4122 version 4 and variant bits.
  bytes[6] = (bytes[6] & 0x0f) | 0x40
  bytes[8] = (bytes[8] & 0x3f) | 0x80

  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0'))
  return `${hex.slice(0, 4).join('')}-${hex.slice(4, 6).join('')}-${hex
    .slice(6, 8)
    .join('')}-${hex.slice(8, 10).join('')}-${hex.slice(10).join('')}`
}

http.interceptors.request.use(async (config) => {
  const trackedConfig = config as TrackedRequestConfig
  const verb = (config.method ?? 'get').toLowerCase()

  // Any mutation invalidates unconsumed route prefetch entries immediately.
  if (['post', 'put', 'patch', 'delete'].includes(verb)) {
    clearRoutePrefetch()
  }

  // One-shot handoff: consume matching GET response/error prefetched during
  // router.beforeResolve in the same microtask without issuing a duplicate request.
  if (verb === 'get' && !trackedConfig._isRoutePrefetch) {
    const key = normalizePrefetchKey(http.getUri(config))
    const handoff = consumeHttpPrefetch(key)
    if (handoff) {
      trackedConfig._prefetchedHandoff = true
      config.adapter = async () => {
        const outcome = await handoff
        if (outcome.ok) return { ...outcome.response, config }
        throw outcome.error
      }
      return config
    }
  }

  // Synchronously register eligible GET requests before async auth/captcha awaits
  // so initial page loads are captured within the route settle window.
  if (!trackedConfig._pageTransitionDone) {
    trackedConfig._pageTransitionDone = pageTransition.trackPageRequest(
      config.method,
      config.url,
    )
  }

  try {
    // 懒刷新：access 过期（或临期）时先换新再发请求，省掉一次必败的 401
    // 往返；登录/注册/刷新本身不参与。失败不阻断——交由 401 兜底路径处理。
    const requestPath = config.url ?? ''
    if (
      !/\/auth\/(login|register|refresh|logout|capabilities)(?:[?]|$)/.test(
        requestPath,
      )
    ) {
      const token = await getValidAccessToken()
      if (token) config.headers.Authorization = `Bearer ${token}`
    }

    const method = config.method?.toLowerCase()
    if (['post', 'put', 'patch', 'delete'].includes(method ?? '')) {
      if (!config.headers['Idempotency-Key']) {
        config.headers['Idempotency-Key'] = createIdempotencyKey()
      }
      if (config.data && typeof config.data === 'object')
        assertUploadSize(config.data)
    }
    const base = new URL(apiBaseUrl, window.location.origin)
    const target = new URL(http.getUri(config), window.location.origin)
    const basePath = base.pathname.replace(/\/$/, '')
    if (
      target.origin === base.origin &&
      (!basePath || target.pathname.startsWith(`${basePath}/`))
    ) {
      const path = target.pathname.slice(basePath.length)
      const requestMethod = method || 'get'
      if (!isFixedRecaptchaExempt(path, requestMethod)) {
        const action = await resolveRecaptchaPolicy(path, requestMethod)
        ;(config as CaptchaRetryConfig)._captchaPath = path
        ;(config as CaptchaRetryConfig)._captchaAction = action ?? undefined
        if (
          action &&
          !config.headers['X-Recaptcha-Token'] &&
          !config.headers['X-Recaptcha-Proof']
        ) {
          const headers = await recaptchaHeaders(action)
          for (const [key, value] of Object.entries(headers))
            config.headers.set(key, value)
        }
      }
    }
    return config
  } catch (error) {
    trackedConfig._pageTransitionDone?.()
    trackedConfig._pageTransitionDone = undefined
    throw error
  }
})

type TrackedRequestConfig = InternalAxiosRequestConfig & {
  _pageTransitionDone?: () => void
  _isRoutePrefetch?: boolean
  _prefetchedHandoff?: boolean
}
type RetryConfig = TrackedRequestConfig & { _retry?: boolean }
type CaptchaRetryConfig = TrackedRequestConfig & {
  _captchaPath?: string
  _captchaAction?: string
  _captchaRetry?: boolean
}

/**
 * Single-flight refresh with cross-tab coordination. The backend rotates
 * the refresh cookie on every call (single-use): two concurrent refreshes —
 * same tab or, more importantly, two waking background tabs — race for one
 * cookie and the loser used to wipe the whole session. Tabs coordinate via
 * a short-TLS localStorage lock; losers adopt the winner's fresh token.
 */
let refreshInFlight: Promise<string> | null = null

const REFRESH_LOCK_KEY = 'oj.refresh.lock'
const REFRESH_LOCK_TTL_MS = 10_000

let tabOwnerId = ''

function readStoredToken(): string | null {
  return localStorage.getItem('oj.accessToken')
}

export async function getValidAccessToken(): Promise<string | null> {
  const token = readStoredToken()
  return token && !tokenUsable(token) ? refreshAccessToken(token) : token
}

export function expireSession() {
  clearRoutePrefetch()
  clearFileResources()
  localStorage.removeItem('oj.accessToken')
  window.dispatchEvent?.(new Event('oj:session-expired'))
}

function acquireRefreshLock(owner: string): boolean {
  const raw = localStorage.getItem(REFRESH_LOCK_KEY)
  if (raw) {
    try {
      const lock = JSON.parse(raw) as { owner?: string; at?: number }
      if (
        lock.owner !== owner &&
        Date.now() - (lock.at ?? 0) < REFRESH_LOCK_TTL_MS
      )
        return false
    } catch {
      // Corrupted lock entry: overwrite it below.
    }
  }
  localStorage.setItem(
    REFRESH_LOCK_KEY,
    JSON.stringify({ owner, at: Date.now() }),
  )
  return true
}

function releaseRefreshLock(owner: string): void {
  const raw = localStorage.getItem(REFRESH_LOCK_KEY)
  if (!raw) return
  try {
    const lock = JSON.parse(raw) as { owner?: string }
    if (lock.owner === owner) localStorage.removeItem(REFRESH_LOCK_KEY)
  } catch {
    localStorage.removeItem(REFRESH_LOCK_KEY)
  }
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function performRefresh(usedToken: string | null): Promise<string> {
  return http.post<unknown>('/auth/refresh').then((response) => {
    const payload = unwrapEnvelope<{ accessToken?: string }>(response.data)
    const accessToken = payload?.accessToken
    if (!accessToken)
      throw new Error('Refresh response did not include an access token')
    if (
      readStoredToken() !== usedToken &&
      !sameAuthSession(usedToken, readStoredToken())
    )
      throw new Error('Session changed during refresh')
    localStorage.setItem('oj.accessToken', accessToken)
    return accessToken
  })
}

export async function refreshAccessToken(
  rejectedToken?: string,
): Promise<string> {
  const current = readStoredToken()
  if (
    rejectedToken &&
    current &&
    current !== rejectedToken &&
    tokenUsable(current)
  )
    return current
  if (refreshInFlight) return refreshInFlight
  const usedToken = readStoredToken()
  if (!tabOwnerId) tabOwnerId = createIdempotencyKey()
  // 拿锁；拿不到说明别的标签正在刷 —— 轮询等它把新 token 写进 localStorage。
  // 等锁超时绝不能无锁硬刷（和持锁标签抢同一次性 cookie，输家会把整
  // 个会话判死）：宁可按瞬态错误上抛。
  refreshInFlight = (async () => {
    const deadline = Date.now() + REFRESH_LOCK_TTL_MS + 2_000
    while (!acquireRefreshLock(tabOwnerId)) {
      await wait(120)
      const current = readStoredToken()
      if (current && current !== usedToken && tokenUsable(current))
        return current
      if (Date.now() > deadline)
        throw new Error(i18n.global.t('errors.network') as string)
    }
    try {
      return await performRefresh(usedToken)
    } finally {
      releaseRefreshLock(tabOwnerId)
    }
  })()
  try {
    return await refreshInFlight
  } catch (error) {
    // 本标签刷新失败（cookie 竞态败北等）：若别的标签刚刷成功则采用新 token，
    // 否则原样抛出，由调用方决定是否清会话。
    const current = readStoredToken()
    if (current && current !== usedToken && tokenUsable(current)) return current
    if (
      axios.isAxiosError(error) &&
      error.response?.status === 401 &&
      current === usedToken
    )
      expireSession()
    throw error
  } finally {
    refreshInFlight = null
  }
}
export type Envelope<T> = {
  data: T
  meta?: { requestId?: string }
  error?: unknown
}

export function unwrapEnvelope<T>(value: unknown): T {
  if (typeof value === 'object' && value !== null && 'data' in value) {
    return (value as Envelope<T>).data
  }
  return value as T
}

export async function unwrapResponse<T>(
  request: Promise<{ data: unknown }>,
): Promise<T> {
  const response = await request
  return unwrapEnvelope<T>(response.data)
}

/** details 定位信息 → 追加在文案后的括注（字段名/多字段/原因细分/文件路径/可选题目标识）。 */
function detailsSuffix(details: unknown): string {
  if (typeof details !== 'object' || details === null) return ''
  const shape = details as {
    field?: unknown
    fields?: unknown
    reason?: unknown
    path?: unknown
    expected?: unknown
  }
  const parts: string[] = []
  if (typeof shape.field === 'string' && shape.field) parts.push(shape.field)
  if (Array.isArray(shape.fields)) {
    const fields = shape.fields
      .filter((f): f is string => typeof f === 'string' && f.length > 0)
      .join(', ')
    if (fields) parts.push(fields)
  }
  if (typeof shape.reason === 'string' && shape.reason) {
    const key = API_ERROR_REASON_KEYS[shape.reason]
    if (key) parts.push(i18n.global.t(key) as string)
  }
  if (typeof shape.path === 'string' && shape.path) parts.push(shape.path)
  if (Array.isArray(shape.expected)) {
    const expected = shape.expected.filter(
      (item): item is string => typeof item === 'string' && item.length > 0,
    )
    if (expected.length > 0) {
      parts.push(
        i18n.global.t('apiError.expectedProblems', {
          labels: expected.join(', '),
        }) as string,
      )
    }
  }
  return parts.length ? `（${parts.join(' · ')}）` : ''
}

export function getApiErrorMessage(
  error: unknown,
  fallback: string = i18n.global.t('errors.requestFailed') as string,
): string {
  if (!axios.isAxiosError(error))
    return error instanceof Error ? error.message : fallback
  const payload = error.response?.data
  if (typeof payload === 'object' && payload !== null && 'error' in payload) {
    const apiError = (
      payload as {
        error?: { code?: string; message?: string; details?: unknown }
      }
    ).error
    // 语境覆盖：后端把「凭据错误」与「会话过期」都归为 401 unauthorized。
    // 鉴权类端点上 unauthorized 的含义是凭据错误，与会话过期文案必须区分。
    if (apiError?.code === 'unauthorized') {
      const url = (error.config?.url as string | undefined) ?? ''
      if (/\/auth\/login$/.test(url))
        return i18n.global.t('auth.invalidCredentials') as string
      if (/\/auth\/(email|password)$/.test(url))
        return i18n.global.t('auth.currentPasswordIncorrect') as string
    }
    // message 是给开发者的英文说明，不直接展示：已知错误码走本地化目录
    // （details.field/fields/reason 附加定位），未知码展示通用文案+错误码。
    // 前端未配置站点密钥时后端必然拒绝：给出可定位的配置错误而不是
    // 笼统的“需要人机验证”（构建/重启后 .env 密钥未进 bundle 的典型症状）。
    if (
      (apiError?.code === 'recaptcha_required' ||
        apiError?.code === 'recaptcha_failed') &&
          !import.meta.env.VITE_RECAPTCHA_V3_SITE_KEY?.trim()
    ) {
      return i18n.global.t('apiError.recaptcha_frontend_unconfigured') as string
    }
    const key = apiErrorMessageKey(apiError?.code)
    if (key) {
      const message = i18n.global.t(key) as string
      return message + detailsSuffix(apiError?.details)
    }
    if (apiError?.code)
      return i18n.global.t('apiError.unknown', {
        code: apiError.code,
      }) as string
  }
  if (!error.response) return i18n.global.t('errors.network') as string
  return i18n.global.t('errors.httpStatus', {
    status: error.response.status,
  }) as string
}

function releaseTrackedRequest(config: TrackedRequestConfig | undefined) {
  if (!config?._pageTransitionDone) return
  const done = config._pageTransitionDone
  config._pageTransitionDone = undefined
  done()
}

http.interceptors.response.use(
  (response) => {
    releaseTrackedRequest(response.config as TrackedRequestConfig | undefined)
    return response
  },
  async (error: unknown) => {
    const trackedConfig = axios.isAxiosError(error)
      ? (error.config as TrackedRequestConfig | undefined)
      : undefined
    // Prefetched errors already completed the full 401/403 retry pipeline during
    // router.beforeResolve; surface the settled error directly to the page.
    if (trackedConfig?._prefetchedHandoff) {
      return Promise.reject(error)
    }
    if (axios.isAxiosError(error) && error.response?.status === 403) {
      const config = error.config as CaptchaRetryConfig | undefined
      const code = (error.response.data as { error?: { code?: string } })?.error
        ?.code
      if (
        config &&
        !config._captchaRetry &&
        config._captchaPath &&
        isRecaptchaRetryError(error.response.status, code, false)
      ) {
        // token 缺失/失效（例如慢网下获取失败后裸发）：现场重取一次再重试。
        config._captchaRetry = true
        try {
          const action = await resolveRecaptchaPolicy(
            config._captchaPath ?? '',
            config.method ?? 'get',
            { force: true },
          )
          const fresh = action ? await recaptchaHeaders(action, true) : {}
          if (Object.keys(fresh).length) {
            config.headers.delete('X-Recaptcha-Token')
            config.headers.delete('X-Recaptcha-Proof')
            for (const [key, value] of Object.entries(fresh))
              config.headers.set(key, value)
            return http(config)
          }
        } catch {
          // 重取也失败：按原错误返回（后端信息已足够定位）。
        }
      }
    }
    if (!axios.isAxiosError(error) || error.response?.status !== 401) {
      releaseTrackedRequest(trackedConfig)
      return Promise.reject(error)
    }
    const config = error.config as RetryConfig | undefined
    if (
      !config ||
      config._retry ||
      /\/auth\/(login|register|refresh)(?:[?]|$)/.test(config.url || '')
    ) {
      releaseTrackedRequest(trackedConfig)
      return Promise.reject(error)
    }
    config._retry = true
    try {
      const rejectedToken = String(config.headers.Authorization ?? '').replace(
        /^Bearer /,
        '',
      )
      const accessToken = await refreshAccessToken(rejectedToken)
      config.headers.Authorization = `Bearer ${accessToken}`
      config.headers.delete('X-Recaptcha-Token')
      return http(config)
    } catch (refreshError) {
      releaseTrackedRequest(trackedConfig)
      // Only tear the session down when the refresh cookie itself is
      // rejected (401). Transient failures — network blips, a racing
      // retry that lost the single-use rotation — keep the stored token
      // so a later request can try refreshing again instead of logging
      // the user out.
      if (
        axios.isAxiosError(refreshError) &&
        refreshError.response?.status === 401
      ) {
        return Promise.reject(error)
      }
      // 瞬态失败（后端重启/网络抖动）：把原始 401 换成可重试的网络错误
      // 展示，避免误导性的“登录状态已失效”——会话本身仍然有效。
      return Promise.reject(
        new Error(i18n.global.t('errors.network') as string),
      )
    }
  },
)
