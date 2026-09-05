import { http } from '../../shared/api/http'
import type { User } from './types'

export const authApi = {
  login: (payload: { username: string; password: string }) =>
    http.post<{ accessToken: string; user: User }>('/auth/login', payload),
  me: () => http.get<User>('/me'),
  logout: () => http.post('/auth/logout'),
  refresh: () => http.post<{ accessToken: string }>('/auth/refresh'),
}
