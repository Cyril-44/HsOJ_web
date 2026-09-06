import { http } from '../../shared/api/http'
import type { User } from './types'

type LoginResponse = {
  accessToken: string
  user: User
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function asString(value: unknown, fallback: string): string {
  return typeof value === 'string' && value.length > 0 ? value : fallback
}

function normalizeUser(value: unknown): User {
  const record = isRecord(value) ? value : {}
  const email = typeof record.email === 'string' ? record.email : undefined
  const username = typeof record.username === 'string' ? record.username : undefined
  return {
    id: asString(record.id, email ?? username ?? 'current-user'),
    email,
    username,
    displayName: asString(record.displayName ?? record.name, email ?? username ?? 'User'),
    avatar: typeof record.avatar === 'string' ? record.avatar : undefined,
  }
}

function unwrapData(value: unknown): unknown {
  if (!isRecord(value) || !('data' in value)) return value
  return value.data
}

export function normalizeLoginResponse(value: unknown): LoginResponse {
  const payload = unwrapData(value)
  const record = isRecord(payload) ? payload : {}
  const accessToken = asString(record.accessToken ?? record.token ?? record.access_token, '')
  if (!accessToken) throw new Error('Login response did not include an access token')
  return { accessToken, user: normalizeUser(record.user ?? record) }
}

export const authApi = {
  register: (payload: { email: string; password: string }) =>
    http.post<unknown>('/api/v1/auth/register', payload),
  login: (payload: { email: string; password: string }) =>
    http.post<unknown>('/api/v1/auth/login', payload).then((response) => normalizeLoginResponse(response.data)),
  me: () =>
    http.get<unknown>('/api/v1/me').then((response) => normalizeUser(unwrapData(response.data))),
  logout: () => http.post('/auth/logout'),
}
