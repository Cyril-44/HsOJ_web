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
  RegisterRequest,
  User,
} from './types'

export const authApi = {
  register: (payload: RegisterRequest, captchaToken?: string) =>
    unwrapResponse<AuthResponse>(http.post('/auth/register', payload, { headers: { 'X-Recaptcha-Token': captchaToken } })),
  login: (payload: LoginRequest, captchaToken?: string) =>
    unwrapResponse<AuthResponse>(http.post('/auth/login', payload, { headers: { 'X-Recaptcha-Token': captchaToken } })),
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
}
