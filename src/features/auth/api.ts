import { http, unwrapResponse } from '../../shared/api/http'
import type {
  AuthResponse,
  EmailChangeRequest,
  LoginRequest,
  PasswordChangeRequest,
  PasswordChangeResponse,
  PreferencesUpdate,
  ProfileRevision,
  ProfileUpdate,
  PrivilegedReason,
  PublicProfile,
  PublicUserSummary,
  RegisterRequest,
  User,
} from './types'

export const authApi = {
  capabilities: () =>
    unwrapResponse<{ registrationEnabled: boolean }>(
      http.get('/auth/capabilities'),
    ),
  register: (payload: RegisterRequest, captchaToken?: string) =>
    unwrapResponse<AuthResponse>(
      http.post('/auth/register', payload, {
        headers: { 'X-Recaptcha-Token': captchaToken },
      }),
    ),
  login: (payload: LoginRequest, captchaToken?: string) =>
    unwrapResponse<AuthResponse>(
      http.post('/auth/login', payload, {
        headers: { 'X-Recaptcha-Token': captchaToken },
      }),
    ),
  refresh: () => unwrapResponse<AuthResponse>(http.post('/auth/refresh')),
  me: () => unwrapResponse<User>(http.get('/auth/me')),
  logout: () => http.post('/auth/logout').then(() => undefined),
  updateProfile: (payload: ProfileUpdate) =>
    unwrapResponse<ProfileRevision>(http.patch('/auth/profile', payload)),
  profileRevisions: () =>
    unwrapResponse<{ items: ProfileRevision[] }>(
      http.get('/auth/profile/revisions'),
    ),
  restoreProfileRevision: (revisionId: string, payload: PrivilegedReason) =>
    unwrapResponse<ProfileRevision>(
      http.post(`/auth/profile/revisions/${revisionId}/restore`, payload),
    ),
  updatePreferences: (payload: PreferencesUpdate) =>
    unwrapResponse<User>(http.patch('/auth/preferences', payload)),
  changeEmail: (payload: EmailChangeRequest) =>
    unwrapResponse<AuthResponse>(http.patch('/auth/email', payload)),
  changePassword: (payload: PasswordChangeRequest) =>
    unwrapResponse<PasswordChangeResponse>(
      http.patch('/auth/password', payload),
    ),
  publicProfile: (userId: string) =>
    unwrapResponse<PublicProfile>(http.get(`/users/${userId}/profile`)),
  /** 服务端用户目录搜索与单页查询。 */
  listUsers: (
    query: {
      q?: string
      cursor?: string
      page?: number
      pageSize?: number
    } = {},
  ) =>
    unwrapResponse<{
      items: PublicUserSummary[]
      total: number
      nextCursor?: string
    }>(http.get('/users', { params: query })),
}

/** 域用户目录（后台权限页数据源）：q 搜索 + offset 分页。 */
export const domainUsersApi = {
  list: (
    domainId: string,
    query: { q?: string; page?: number; pageSize?: number } = {},
  ) =>
    unwrapResponse<{
      items: Array<{
        userId: string
        role: string
        displayName: string
        email?: string
      }>
      total: number
      page: number
      pageSize: number
    }>(
      http.get(`/domains/${encodeURIComponent(domainId)}/users`, {
        params: query,
      }),
    ),
}
