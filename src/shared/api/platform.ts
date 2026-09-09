import { http, unwrapEnvelope } from './http'

export const platformApi = {
  health: () =>
    http
      .get('/healthz')
      .then((response) => unwrapEnvelope<unknown>(response.data)),
  locales: () =>
    http
      .get('/i18n/locales')
      .then((response) => unwrapEnvelope<unknown>(response.data)),
  translations: (locale: string) =>
    http
      .get('/i18n/translations', { params: { locale } })
      .then((response) => unwrapEnvelope<unknown>(response.data)),
  workspaces: () =>
    http
      .get('/workspaces')
      .then((response) => unwrapEnvelope<unknown>(response.data)),
  downloadUrl: (fileId: string) =>
    http
      .get(`/files/${fileId}/download-url`)
      .then((response) => unwrapEnvelope<{ url?: string }>(response.data)),
}
