import { apiBaseUrl, createIdempotencyKey } from '../../shared/api/http'
import { ensureRecaptchaV3Token } from '../../shared/domain/useRecaptcha'
import { i18n } from '../../shared/i18n'
import {
  clearFileResources,
  createResourceUrl,
  registerFileRequest,
  releaseResourceUrl,
  resourceGeneration,
} from '../../shared/files/resources'
import type {
  DownloadPolicy,
  FileCategory,
  FileDownload,
  FileUpload,
  PolicyRevision,
  StoredFile,
} from './types'

export {
  MAX_UPLOAD_JSON_BYTES,
  binaryContent,
  assertFileContent,
  assertUploadSize,
} from '../../shared/files/payload'
import { assertUploadSize, assertFileContent } from '../../shared/files/payload'

export class FileRequestError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message)
  }
}
function sessionToken() {
  const token = localStorage.getItem('oj.accessToken')
  if (!token)
    throw new FileRequestError(
      401,
      'unauthorized',
      i18n.global.t('files.loginRequired'),
    )
  return token
}

/** File requests never follow redirects, refresh auth interactively, or use anonymous fallbacks. */
export async function fileRequest(
  path: string,
  options: {
    method?: string
    payload?: unknown
    action?: string
  } = {},
): Promise<Response> {
  const token = sessionToken()
  const generation = resourceGeneration.value
  const body =
    options.payload === undefined ? undefined : JSON.stringify(options.payload)
  if (body !== undefined) assertUploadSize(options.payload)
  const headers: Record<string, string> = { Authorization: `Bearer ${token}` }
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json'
    headers['Idempotency-Key'] = createIdempotencyKey()
  }
  const controller = new AbortController()
  const unregister = registerFileRequest(controller)
  const timeout = setTimeout(() => controller.abort(), 30000)
  const checkSession = () => {
    if (
      generation !== resourceGeneration.value ||
      token !== localStorage.getItem('oj.accessToken')
    )
      throw new FileRequestError(
        401,
        'session_changed',
        i18n.global.t('files.loginRequired'),
      )
  }
  try {
    for (let attempt = 0; ; attempt++) {
      if (options.action) {
        const captcha = await ensureRecaptchaV3Token(options.action)
        if (captcha) headers['X-Recaptcha-Token'] = captcha
      }
      checkSession()
      const response = await fetch(`${apiBaseUrl}${path}`, {
        method: options.method ?? 'GET',
        headers,
        body,
        signal: controller.signal,
        cache: 'no-store',
        credentials: 'include',
        redirect: 'error',
      })
      checkSession()
      if (response.ok) {
        const bytes = await response.arrayBuffer()
        checkSession()
        return new Response(response.status === 204 ? null : bytes, {
          status: response.status,
          headers: response.headers,
        })
      }
      const payload = (await response.json().catch(() => ({}))) as {
        error?: { code?: string; message?: string }
      }
      const code = payload.error?.code ?? ''
      if (response.status === 401) {
        localStorage.removeItem('oj.accessToken')
        clearFileResources()
        window.dispatchEvent(new Event('oj:session-expired'))
      }
      // Only explicit CAPTCHA failures are retried, once, with the same JSON and idempotency key.
      if (
        attempt === 0 &&
        response.status === 403 &&
        ['recaptcha_failed', 'recaptcha_required'].includes(code) &&
        options.action
      )
        continue
      const keys: Record<number, string> = {
        401: 'loginRequired',
        403: 'forbidden',
        404: 'notFound',
        503: 'unavailable',
      }
      throw new FileRequestError(
        response.status,
        code,
        i18n.global.t(
          `files.${['recaptcha_failed', 'recaptcha_required'].includes(code) ? 'captchaFailed' : (keys[response.status] ?? 'requestFailed')}`,
        ),
      )
    }
  } finally {
    clearTimeout(timeout)
    unregister()
  }
}
export async function fileJson<T>(
  path: string,
  options: Parameters<typeof fileRequest>[1] = {},
): Promise<T> {
  const response = await fileRequest(path, options)
  return ((await response.json()) as { data: T }).data
}
function idPath(id: string) {
  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)
  )
    throw new Error(i18n.global.t('files.invalidId'))
  return `/files/${id}`
}
export const fileApi = {
  upload(payload: FileUpload) {
    assertFileContent(payload)
    if (payload.category === 'testdata' && !payload.problemSlug.trim())
      throw new Error(i18n.global.t('files.problemRequired'))
    return fileJson<StoredFile>('/files', {
      method: 'POST',
      payload,
      action: payload.category === 'assets' ? undefined : 'file_write',
    })
  },
  pointer: (id: string, category?: FileCategory) =>
    fileJson<FileDownload>(`${idPath(id)}/download-url`, {
      action: category === 'assets' ? undefined : 'file_download',
    }),
  policy: (id: string) =>
    fileJson<DownloadPolicy>(`${idPath(id)}/download-policy`, {
      action: 'file_read',
    }),
  setPolicy(id: string, allowed: boolean, reason: string) {
    if (!reason.trim() || reason.trim().length > 2048)
      throw new Error(i18n.global.t('files.reasonRequired'))
    return fileJson<PolicyRevision>(`${idPath(id)}/download-policy`, {
      method: 'PATCH',
      action: 'file_write',
      payload: { allowed, reason: reason.trim() },
    })
  },
  async blob(id: string, category?: FileCategory) {
    const token = sessionToken()
    const generation = resourceGeneration.value
    const response = await fileRequest(`${idPath(id)}/raw`, {
      action: category === 'assets' ? undefined : 'file_download',
    })
    const blob = await response.blob()
    if (
      generation !== resourceGeneration.value ||
      token !== localStorage.getItem('oj.accessToken')
    )
      throw new Error(i18n.global.t('files.loginRequired'))
    return blob
  },
}
export async function downloadFile(
  id: string,
  name: string,
  category?: FileCategory,
) {
  const blob = await fileApi.blob(id, category)
  const url = createResourceUrl(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = name || id
  document.body.append(anchor)
  anchor.click()
  anchor.remove()
  setTimeout(() => releaseResourceUrl(url), 1000)
}
export function isRasterImage(blob: Blob) {
  return [
    'image/png',
    'image/jpeg',
    'image/gif',
    'image/webp',
    'image/avif',
    'image/bmp',
  ].includes(blob.type.toLowerCase().split(';')[0])
}
