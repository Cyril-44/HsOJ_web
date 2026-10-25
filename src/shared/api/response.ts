import { i18n } from '../i18n'
import { apiErrorMessageKey } from './error-codes'

export class ApiResponseError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: Record<string, unknown>,
  ) {
    super(message)
  }
}

type Envelope = {
  data?: unknown
  error?: { code?: string; details?: Record<string, unknown> }
}

export function responseEnvelope(body: string): Envelope | undefined {
  try {
    const value: unknown = JSON.parse(body)
    if (value && typeof value === 'object' && !Array.isArray(value))
      return value as Envelope
  } catch {
    // Proxies may return HTML, including for 413/502/504 responses.
  }
  return undefined
}

export function responseError(status: number, envelope?: Envelope) {
  const defaults: Record<number, string> = {
    401: 'unauthorized',
    403: 'forbidden',
    404: 'not_found',
    413: 'request_too_large',
    429: 'rate_limited',
  }
  const code =
    envelope?.error?.code || defaults[status] || 'unexpected_response'
  const key =
    apiErrorMessageKey(code) ??
    (status >= 500 ? 'files.serverUnavailable' : 'files.unexpectedResponse')
  return new ApiResponseError(
    status,
    code,
    i18n.global.t(key),
    envelope?.error?.details,
  )
}

export function responseData<T>(body: string, status: number): T {
  const envelope = responseEnvelope(body)
  if (
    status < 200 ||
    status >= 300 ||
    !envelope ||
    !('data' in envelope) ||
    envelope.error
  )
    throw responseError(status, envelope)
  return envelope.data as T
}
