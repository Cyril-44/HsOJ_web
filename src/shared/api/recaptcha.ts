import { ensureRecaptchaV3Token } from '../domain/useRecaptcha'
import { tokenClaims, sameAuthSession } from '../auth/token'
import { responseData, responseError } from './response'

const reusableActions = new Set(['read', 'search', 'file_read'])
const proofs = new Map<string, { proof: string; until: number }>()
const pending = new Map<string, Promise<Record<string, string>>>()

/** Google tokens are single-use. Only server-issued read proofs are reusable. */
export async function recaptchaHeaders(
  action: string,
  force = false,
): Promise<Record<string, string>> {
  if (!reusableActions.has(action)) {
    const token = await ensureRecaptchaV3Token(action)
    return token ? { 'X-Recaptcha-Token': token } : {}
  }
  const access = localStorage.getItem('oj.accessToken')
  const owner = tokenClaims(access)?.sub ?? access ?? ''
  const key = `${owner}:${action}`
  if (force) proofs.delete(key)
  const cached = proofs.get(key)
  if (cached && cached.until > Date.now())
    return { 'X-Recaptcha-Proof': cached.proof }
  if (pending.has(key)) return pending.get(key)!
  const operation = (async (): Promise<Record<string, string>> => {
    const token = await ensureRecaptchaV3Token(action)
    if (!token) return {}
    const base = (
      import.meta.env.VITE_API_BASE_URL?.trim() || 'http://localhost:8080'
    ).replace(/\/+$/, '')
    const response = await fetch(`${base}/auth/recaptcha/${encodeURIComponent(action)}`, {
      method: 'POST',
      credentials: 'include',
      redirect: 'error',
      headers: {
        Authorization: `Bearer ${access}`,
        'X-Recaptcha-Token': token,
      },
    })
    const data = responseData<{ proof: string; expiresIn: number }>(
      await response.text(),
      response.status,
    )
    if (
      typeof data?.proof !== 'string' ||
      !data.proof ||
      !Number.isFinite(data.expiresIn) ||
      data.expiresIn <= 0
    )
      throw responseError(response.status)
    if (!sameAuthSession(access, localStorage.getItem('oj.accessToken')))
      throw new Error('Session changed during verification')
    proofs.set(key, {
      proof: data.proof,
      until: Date.now() + Math.max(0, data.expiresIn - 5) * 1000,
    })
    return { 'X-Recaptcha-Proof': data.proof }
  })()
  pending.set(key, operation)
  try {
    return await operation
  } finally {
    pending.delete(key)
  }
}
