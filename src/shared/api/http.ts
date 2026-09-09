import axios, { type InternalAxiosRequestConfig } from 'axios'

const configuredBaseUrl = import.meta.env.VITE_API_BASE_URL?.trim()

function resolveBaseUrl(value: string | undefined): string {
  if (!value) return 'http://localhost:8080/api/v1'
  const origin = value.replace(/\/+$/, '')
  return origin.endsWith('/api/v1') ? origin : `${origin}/api/v1`
}

export const apiBaseUrl = resolveBaseUrl(configuredBaseUrl)

export const http = axios.create({
  baseURL: apiBaseUrl,
  timeout: 10000,
  withCredentials: true,
})

http.interceptors.request.use((config) => {
  const token = localStorage.getItem('oj.accessToken')
  if (token) config.headers.Authorization = `Bearer ${token}`

  const method = config.method?.toLowerCase()
  if (['post', 'patch', 'delete'].includes(method ?? '')) {
    if (!config.headers['Idempotency-Key']) {
      config.headers['Idempotency-Key'] = crypto.randomUUID()
    }
    const recaptchaToken = sessionStorage.getItem('oj.recaptchaToken')
    if (recaptchaToken) config.headers['X-Recaptcha-Token'] = recaptchaToken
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
  fallback = '请求失败，请稍后重试',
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
  if (!error.response) return '无法连接 API，请检查服务状态'
  return `请求失败（HTTP ${error.response.status}）`
}

http.interceptors.response.use(
  (response) => response,
  async (error: unknown) => {
    if (!axios.isAxiosError(error) || error.response?.status !== 401)
      return Promise.reject(error)
    const config = error.config as RetryConfig | undefined
    if (!config || config._retry || config.url?.includes('/auth/refresh')) {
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
      return http(config)
    } catch {
      localStorage.removeItem('oj.accessToken')
      return Promise.reject(error)
    }
  },
)
