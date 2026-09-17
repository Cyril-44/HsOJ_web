import axios, { type InternalAxiosRequestConfig } from 'axios'
import { assertUploadSize } from '../files/payload'
import { clearFileResources } from '../files/resources'
import { i18n } from '../i18n'
import { ensureRecaptchaV3Token } from '../domain/useRecaptcha'
import { recaptchaPolicy } from '../domain/recaptcha-policy'
import { requestRecaptchaV2Token } from '../domain/recaptcha-challenge'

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

export function getApiErrorMessage(
  error: unknown,
  fallback: string = i18n.global.t('errors.requestFailed') as string,
): string {
  if (!axios.isAxiosError(error))
    return error instanceof Error ? error.message : fallback
  const payload = error.response?.data
  if (typeof payload === 'object' && payload !== null && 'error' in payload) {
    const message = (payload as { error?: { message?: string } }).error?.message
    if (message) return message
  }
  if (typeof payload === 'object' && payload !== null && 'message' in payload) {
    const message = (payload as { message?: unknown }).message
    if (typeof message === 'string' && message) return message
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
      const response = await http.post<unknown>('/auth/refresh')
      const payload = unwrapEnvelope<{ accessToken?: string }>(response.data)
      const accessToken = payload?.accessToken
      if (!accessToken)
        throw new Error('Refresh response did not include an access token')
      localStorage.setItem('oj.accessToken', accessToken)
      config.headers.Authorization = `Bearer ${accessToken}`
      config.headers.delete('X-Recaptcha-Token')
      return http(config)
    } catch {
      clearFileResources()
      localStorage.removeItem('oj.accessToken')
      return Promise.reject(error)
    }
  },
)
