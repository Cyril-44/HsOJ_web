import axios, { type InternalAxiosRequestConfig } from 'axios'
import { assertUploadSize } from '../files/payload'
import { clearFileResources } from '../files/resources'
import { i18n } from '../i18n'
import { ensureRecaptchaV3Token } from '../domain/useRecaptcha'
import { recaptchaPolicy } from '../domain/recaptcha-policy'
import { requestRecaptchaV2Token } from '../domain/recaptcha-challenge'
import { API_ERROR_REASON_KEYS, apiErrorMessageKey } from './error-codes'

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

export const http = axios.create({
  baseURL: apiBaseUrl,
  timeout: 10000,
  withCredentials: true,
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
  const token = localStorage.getItem('oj.accessToken')
  if (token) config.headers.Authorization = `Bearer ${token}`

  const method = config.method?.toLowerCase()
  if (['post', 'put', 'patch', 'delete'].includes(method ?? '')) {
    if (!config.headers['Idempotency-Key']) {
      config.headers['Idempotency-Key'] = createIdempotencyKey()
    }
    if (config.data && typeof config.data === 'object') assertUploadSize(config.data)
  }
  const base = new URL(apiBaseUrl, window.location.origin)
  const target = new URL(http.getUri(config), window.location.origin)
  const basePath = base.pathname.replace(/\/$/, '')
  if (target.origin === base.origin && (!basePath || target.pathname.startsWith(`${basePath}/`))) {
    const policy = recaptchaPolicy(target.pathname.slice(basePath.length), method || 'get')
    if (policy && !config.headers['X-Recaptcha-Token']) {
      const captcha = policy.version === 'v3'
        ? await ensureRecaptchaV3Token(policy.action)
        : await requestRecaptchaV2Token()
      if (captcha) config.headers['X-Recaptcha-Token'] = captcha
    }
  }
  return config
})

type RetryConfig = InternalAxiosRequestConfig & { _retry?: boolean }

/**
 * Single-flight refresh: the backend rotates the refresh cookie on every
 * call (single-use), so two concurrent 401 retries would race — the loser
 * re-posts an already-rotated cookie, gets a real 401 and would otherwise
 * wipe the session. All concurrent retries share one refresh promise.
 */
let refreshInFlight: Promise<string> | null = null

function refreshAccessToken(): Promise<string> {
  if (!refreshInFlight) {
    refreshInFlight = http
      .post<unknown>('/auth/refresh')
      .then((response) => {
        const payload = unwrapEnvelope<{ accessToken?: string }>(response.data)
        const accessToken = payload?.accessToken
        if (!accessToken)
          throw new Error('Refresh response did not include an access token')
        localStorage.setItem('oj.accessToken', accessToken)
        return accessToken
      })
      .finally(() => {
        refreshInFlight = null
      })
  }
  return refreshInFlight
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

/** details 定位信息 → 追加在文案后的括注（字段名/多字段/原因细分）。 */
function detailsSuffix(details: unknown): string {
  if (typeof details !== 'object' || details === null) return ''
  const shape = details as {
    field?: unknown
    fields?: unknown
    reason?: unknown
  }
  const parts: string[] = []
  if (typeof shape.field === 'string' && shape.field) parts.push(shape.field)
  if (Array.isArray(shape.fields))
    parts.push(
      shape.fields.filter((f): f is string => typeof f === 'string').join(', '),
    )
  if (typeof shape.reason === 'string' && shape.reason) {
    const key = API_ERROR_REASON_KEYS[shape.reason]
    if (key) parts.push(i18n.global.t(key) as string)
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
    const apiError = (payload as {
      error?: { code?: string; message?: string; details?: unknown }
    }).error
    // message 是给开发者的英文说明，不直接展示：已知错误码走本地化目录
    // （details.field/fields/reason 附加定位），未知码展示通用文案+错误码。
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
  return (i18n.global.t('errors.httpStatus', { status: error.response.status }) as string)
}

http.interceptors.response.use(
  (response) => response,
  async (error: unknown) => {
    if (!axios.isAxiosError(error) || error.response?.status !== 401)
      return Promise.reject(error)
    const config = error.config as RetryConfig | undefined
    if (!config || config._retry || /\/auth\/(login|register|refresh)(?:[?]|$)/.test(config.url || '')) {
      return Promise.reject(error)
    }
    config._retry = true
    try {
      const accessToken = await refreshAccessToken()
      config.headers.Authorization = `Bearer ${accessToken}`
      config.headers.delete('X-Recaptcha-Token')
      return http(config)
    } catch (refreshError) {
      // Only tear the session down when the refresh cookie itself is
      // rejected (401). Transient failures — network blips, a racing
      // retry that lost the single-use rotation — keep the stored token
      // so a later request can try refreshing again instead of logging
      // the user out.
      if (
        axios.isAxiosError(refreshError) &&
        refreshError.response?.status === 401
      ) {
        clearFileResources()
        localStorage.removeItem('oj.accessToken')
      }
      return Promise.reject(error)
    }
  },
)
