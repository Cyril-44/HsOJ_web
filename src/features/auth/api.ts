import { http, unwrapResponse } from '../../shared/api/http'
import type {
  AuthResponse,
  EmailChangeRequest,
  LoginRequest,
  PasswordChangeRequest,
  PasswordChangeResponse,
  PreferencesUpdate,
  PreferencesRevision,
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
    unwrapResponse<ProfileRevision>(http.patch('/personal/profile', payload)),
  profileRevisions: () =>
    unwrapResponse<{ items: ProfileRevision[] }>(
      http.get('/personal/profile/revisions'),
    ),
  restoreProfileRevision: (revisionId: string, payload: PrivilegedReason) =>
    unwrapResponse<ProfileRevision>(
      http.post(`/personal/profile/revisions/${revisionId}/restore`, payload),
    ),
  updatePreferences: (payload: PreferencesUpdate) =>
    unwrapResponse<User>(http.patch('/personal/preferences', payload)),
  preferencesHistory: () =>
    unwrapResponse<{ items: PreferencesRevision[] }>(
      http.get('/personal/preferences/history'),
    ),
  preferencesHistoryDetail: (revisionId: string) =>
    unwrapResponse<PreferencesRevision>(
      http.get(`/personal/preferences/history/${encodeURIComponent(revisionId)}`),
    ),
  restorePreferencesHistory: (revisionId: string, reason: string) =>
    unwrapResponse<PreferencesRevision>(
      http.post(
        `/personal/preferences/history/${encodeURIComponent(revisionId)}/restore`,
        { reason },
      ),
    ),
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
