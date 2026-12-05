import { isAxiosError } from 'axios'
import {
  apiBaseUrl,
  createIdempotencyKey,
  getValidAccessToken,
  refreshAccessToken,
} from '../../shared/api/http'
import { sameAuthSession } from '../../shared/auth/token'
import {
  isRecaptchaRetryError,
  resolveRecaptchaHeaders,
} from '../../shared/api/recaptcha'
import {
  ApiResponseError as FileRequestError,
  responseData,
  responseEnvelope,
  responseError,
} from '../../shared/api/response'
export { ApiResponseError as FileRequestError } from '../../shared/api/response'
import { i18n } from '../../shared/i18n'
import {
  createResourceUrl,
  registerFileRequest,
  releaseResourceUrl,
  resourceGeneration,
} from '../../shared/files/resources'
import type {
  FileCategory,
  FileDownload,
  FileImport,
  FileUpload,
  StoredFile,
} from './types'

/** Maximum client wait for an application file upload or remote import. */
export const UPLOAD_TIMEOUT_MS = 24 * 60 * 60 * 1000

export {
  MAX_UPLOAD_JSON_BYTES,
  binaryContent,
  assertFileContent,
  assertUploadSize,
} from '../../shared/files/payload'
import { assertUploadSize, assertFileContent } from '../../shared/files/payload'
import { attachmentPath, attachmentCollectionPath, type AttachmentScope } from '../../shared/files/attachment-scope'
import {
  readResponseBytesWithProgress,
  type DownloadProgressCallback,
} from './download-stream'
import { downloadQueue, isDownloadCancelled } from './download-jobs'
import {
  createUploadId,
  withUploadProgressStream,
  type UploadClientProgressEvent,
  type UploadProgressEvent,
} from './upload-stream'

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

async function fileAccessToken(rejectedToken?: string) {
  const previous = sessionToken()
  try {
    const token = rejectedToken
      ? await refreshAccessToken(rejectedToken)
      : await getValidAccessToken()
    if (!token || !sameAuthSession(previous, token))
      throw new FileRequestError(
        401,
        'session_changed',
        i18n.global.t('files.loginRequired'),
      )
    return token
  } catch (error) {
    if (isAxiosError(error) && error.response?.status === 401)
      throw new FileRequestError(
        401,
        'unauthorized',
        i18n.global.t('files.loginRequired'),
      )
    throw error
  }
}

/** File requests renew auth silently and never follow redirects or use anonymous fallbacks. */
export async function fileRequest(
  path: string,
  options: {
    method?: string
    payload?: unknown
    /** 外链导入等慢请求需要放宽超时（默认 30s）。 */
    timeoutMs?: number
    signal?: AbortSignal
    onDownloadProgress?: DownloadProgressCallback
  } = {},
): Promise<Response> {
  const generation = resourceGeneration.value
  let token = await fileAccessToken()
  const body =
    options.payload === undefined ? undefined : JSON.stringify(options.payload)
  if (body !== undefined) assertUploadSize(options.payload)
  const headers: Record<string, string> = { Authorization: `Bearer ${token}` }
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json'
    headers['Idempotency-Key'] = createIdempotencyKey()
  }
  const controller = new AbortController()
  const abort = () => controller.abort(options.signal?.reason)
  options.signal?.addEventListener('abort', abort, { once: true })
  if (options.signal?.aborted) abort()
  const unregister = registerFileRequest(controller)
  const timeoutDuration =
    options.timeoutMs ?? (options.onDownloadProgress ? 60_000 : 30_000)
  let timeout = setTimeout(() => controller.abort(), timeoutDuration)
  const resetTimeout = () => {
    clearTimeout(timeout)
    timeout = setTimeout(() => controller.abort(), timeoutDuration)
  }
  const checkSession = () => {
    if (
      generation !== resourceGeneration.value ||
      !sameAuthSession(token, localStorage.getItem('oj.accessToken'))
    )
      throw new FileRequestError(
        401,
        'session_changed',
        i18n.global.t('files.loginRequired'),
      )
  }
  try {
    let authRetried = false
    let captchaRetried = false
    for (;;) {
      const { action: selected, headers: captcha } =
        await resolveRecaptchaHeaders(
          path,
          options.method ?? 'GET',
          captchaRetried,
        )
      delete headers['X-Recaptcha-Token']
      delete headers['X-Recaptcha-Proof']
      Object.assign(headers, captcha)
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
        const bytes = options.onDownloadProgress
          ? await readResponseBytesWithProgress(
              response,
              options.onDownloadProgress,
              {
                signal: controller.signal,
                checkSession,
                onActivity: resetTimeout,
              },
            )
          : await response.arrayBuffer()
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
      if (response.status === 401 && !authRetried) {
        authRetried = true
        token = await fileAccessToken(token)
        headers.Authorization = `Bearer ${token}`
        continue
      }
      // Only explicit CAPTCHA failures are retried, once, with the same JSON and idempotency key.
      if (
        !captchaRetried &&
        selected &&
        isRecaptchaRetryError(response.status, code)
      ) {
        captchaRetried = true
        continue
      }
      throw responseError(response.status, payload)
    }
  } finally {
    clearTimeout(timeout)
    options.signal?.removeEventListener('abort', abort)
    unregister()
  }
}
export async function fileJson<T>(
  path: string,
  options: Parameters<typeof fileRequest>[1] = {},
): Promise<T> {
  const response = await fileRequest(path, options)
  return responseData<T>(await response.text(), response.status)
}
/** Shared multipart transport: one verification per request, including a batch. */
export async function multipartJson<T>(
  path: string,
  form: FormData,
  onProgress: (percent: number) => void = () => undefined,
  options: {
    headers?: Record<string, string>
    onRevision?: (revision: number, baseRevision?: number) => void
    onProgressDetails?: (loaded: number, total?: number) => void
    signal?: AbortSignal
  } = {},
): Promise<T> {
  const generation = resourceGeneration.value
  let token = await fileAccessToken()
  const checkSession = () => {
    if (
      generation !== resourceGeneration.value ||
      !sameAuthSession(token, localStorage.getItem('oj.accessToken'))
    )
      throw new FileRequestError(
        401,
        'session_changed',
        i18n.global.t('files.loginRequired'),
      )
  }
  let authRetried = false
  let captchaRetried = false
  for (;;) {
    options.signal?.throwIfAborted()
    const { action: selected, headers: captcha } =
      await resolveRecaptchaHeaders(path, 'POST', captchaRetried)
    checkSession()
    options.signal?.throwIfAborted()
    const result = await new Promise<{ status: number; body: string }>(
      (resolve, reject) => {
        options.signal?.throwIfAborted()
        const xhr = new XMLHttpRequest()
        const controller = new AbortController()
        const abort = () => controller.abort()
        options.signal?.addEventListener('abort', abort, { once: true })
        if (options.signal?.aborted) abort()
        const unregister = registerFileRequest(controller)
        const finish = (error?: FileRequestError) => {
          unregister()
          options.signal?.removeEventListener('abort', abort)
          if (error) reject(error)
          else {
            if (xhr.status >= 200 && xhr.status < 300) {
              const version = Number(xhr.getResponseHeader('X-HsOJ-Revision'))
              const base = Number(xhr.getResponseHeader('X-HsOJ-Base-Revision'))
              if (version) options.onRevision?.(version, base || undefined)
            }
            resolve({ status: xhr.status, body: xhr.responseText })
          }
        }
        controller.signal.addEventListener('abort', () => xhr.abort(), {
          once: true,
        })
        if (controller.signal.aborted) xhr.abort()
        xhr.open('POST', `${apiBaseUrl}${path}`)
        xhr.withCredentials = true
        xhr.timeout = UPLOAD_TIMEOUT_MS
        xhr.setRequestHeader('Authorization', `Bearer ${token}`)
        for (const [key, value] of Object.entries(options.headers ?? {}))
          xhr.setRequestHeader(key, value)
        for (const [name, value] of Object.entries(captcha))
          xhr.setRequestHeader(name, value)
        xhr.upload.onprogress = (event) => {
          options.onProgressDetails?.(
            event.loaded,
            event.lengthComputable ? event.total : undefined,
          )
          if (event.lengthComputable)
            onProgress(Math.round((event.loaded / event.total) * 100))
        }
        xhr.onload = () => finish()
        xhr.onerror = () =>
          finish(
            new FileRequestError(0, 'network', i18n.global.t('errors.network')),
          )
        xhr.ontimeout = () =>
          finish(
            new FileRequestError(0, 'timeout', i18n.global.t('errors.network')),
          )
        xhr.onabort = () =>
          finish(
            new FileRequestError(
              0,
              'aborted',
              i18n.global.t('files.loginRequired'),
            ),
          )
        xhr.send(form)
      },
    )
    checkSession()
    const envelope = responseEnvelope(result.body)
    const code = envelope?.error?.code
    if (result.status === 401 && !authRetried) {
      authRetried = true
      token = await fileAccessToken(token)
      continue
    }
    // Never replay an ambiguous network/storage failure; some files may be stored.
    if (
      selected &&
      !captchaRetried &&
      isRecaptchaRetryError(result.status, code)
    ) {
      captchaRetried = true
      continue
    }
    return responseData<T>(result.body, result.status)
  }
}

function idPath(id: string) {
  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)
  )
    throw new Error(i18n.global.t('files.invalidId'))
  return `/personal/files/${id}`
}
export type DownloadEntry = { name: string } & (
  | { fileId: string; text?: never; directory?: never }
  | { text: string; fileId?: never; directory?: never }
  | { directory: true; fileId?: never; text?: never }
)
export const fileApi = {
  async uploadAttachment(scope: AttachmentScope, file: File, onProgress: (percent: number) => void = () => undefined) {
    const form = new FormData()
    form.append('file', file, file.name)
    const result = await multipartJson<{ file: Pick<StoredFile, 'id' | 'contentType'> & { name?: string }; fileId: string; reference: string }>(
      attachmentCollectionPath(scope), form, onProgress,
    )
    return result
  },
  async importAttachment(scope: AttachmentScope, payload: { url: string; name?: string; contentType?: string }, signal?: AbortSignal) {
    if (!isValidImportUrl(payload.url))
      throw new FileRequestError(400, 'import_invalid_url', i18n.global.t('fileImport.invalidUrl'))
    return fileJson<{ file: Pick<StoredFile, 'id' | 'contentType'> & { name?: string }; fileId: string; reference: string }>(attachmentCollectionPath(scope), {
      method: 'POST', payload, timeoutMs: UPLOAD_TIMEOUT_MS, signal,
    })
  },
  attachmentBlob(
    id: string,
    scope: AttachmentScope,
    options: {
      signal?: AbortSignal
      onProgress?: DownloadProgressCallback
    } = {},
  ) {
    const token = sessionToken()
    const generation = resourceGeneration.value
    return fileRequest(attachmentPath(id, scope), {
      signal: options.signal,
      onDownloadProgress: options.onProgress,
    }).then(async (response) => {
      const blob = await response.blob()
      if (
        generation !== resourceGeneration.value ||
        !sameAuthSession(token, localStorage.getItem('oj.accessToken'))
      )
        throw new Error(i18n.global.t('files.loginRequired'))
      return blob
    })
  },
  async importDomains(): Promise<string[]> {
    const response = await fileJson<{ domains?: unknown }>(
      '/personal/files/import/domains',
    )
    return Array.isArray(response.domains)
      ? response.domains.filter((domain): domain is string => typeof domain === 'string')
      : []
  },
  async batch(
    entries: DownloadEntry[],
    options: {
      signal?: AbortSignal
      onProgress?: DownloadProgressCallback
    } = {},
  ): Promise<Blob> {
    const response = await fileRequest('/personal/files/download-batch', {
      method: 'POST',
      payload: { entries },
      timeoutMs: 120_000,
      signal: options.signal,
      onDownloadProgress: options.onProgress,
    })
    return response.blob()
  },
  upload(payload: FileUpload) {
    assertFileContent(payload)
    if (payload.category === 'testdata' && !payload.problemSlug.trim())
      throw new Error(i18n.global.t('files.problemRequired'))
    // assets 上传后端免验证码：与后端豁免对齐，省一次 v3 execute。
    return fileJson<StoredFile>('/personal/files', {
      method: 'POST',
      payload,
      timeoutMs: UPLOAD_TIMEOUT_MS,
    })
  },
  /**
   * 流式直传（POST /personal/files/upload multipart）：同源请求没有 CORS 问题，
   * 突破 JSON base64 的 2 MiB 上限（服务端 200 MiB）。带真实上传进度；
   * 幂等缓存不适用于大 body，不发送 Idempotency-Key。
   */
  async uploadMultipart(
    payload: {
      file: File
      name?: string
      contentType?: string
    } & (
      | { category: 'testdata'; problemSlug: string }
      | { category: 'assets' | 'userdata'; problemSlug?: never }
    ),
    onProgress: (percent: number) => void = () => undefined,
  ): Promise<StoredFile> {
    if (payload.category === 'testdata' && !payload.problemSlug?.trim())
      return Promise.reject(
        new FileRequestError(
          400,
          'invalid_input',
          i18n.global.t('files.problemRequired'),
        ),
      )
    const form = new FormData()
    form.append('category', payload.category)
    if (payload.category === 'testdata')
      form.append('problemSlug', payload.problemSlug)
    if (payload.name) form.append('name', payload.name)
    if (payload.contentType) form.append('contentType', payload.contentType)
    form.append('file', payload.file, payload.file.name)
    return multipartJson<StoredFile>(
      '/personal/files/upload',
      form,
      onProgress,
    )
  },
  /**
   * 外链导入：覆盖服务端最长五分钟的下载窗口；
   * 一次性链接（file.io）失败后不可重试同一链接，应让用户重新生成。
   */
  async importFile(payload: FileImport, signal?: AbortSignal) {
    if (!isValidImportUrl(payload.url))
      throw new FileRequestError(
        400,
        'import_invalid_url',
        i18n.global.t('fileImport.invalidUrl'),
      )
    return fileJson<StoredFile>('/personal/files/import', {
      method: 'POST',
      payload,
      timeoutMs: UPLOAD_TIMEOUT_MS,
      signal,
    })
  },
  /** Import one external URL into private userdata with live SSE progress tracking. */
  async importUserFileQueued(
    payload: { url: string; name?: string; contentType?: string },
    onProgress: (
      event: UploadProgressEvent | UploadClientProgressEvent,
    ) => void = () => undefined,
    signal?: AbortSignal,
  ): Promise<StoredFile> {
    if (!isValidImportUrl(payload.url))
      throw new FileRequestError(
        400,
        'import_invalid_url',
        i18n.global.t('fileImport.invalidUrl'),
      )
    const uploadId = createUploadId()
    return withUploadProgressStream(uploadId, onProgress, signal, () =>
      fileJson<StoredFile>(
        `/personal/files/import?uploadId=${encodeURIComponent(uploadId)}`,
        {
          method: 'POST',
          payload: { category: 'userdata', ...payload },
          timeoutMs: UPLOAD_TIMEOUT_MS,
          signal,
        },
      ),
    )
  },
  async readUserFileText(id: string, signal?: AbortSignal): Promise<string> {
    const blob = await fileApi.blob(id, 'userdata', { signal })
    return new TextDecoder('utf-8', { fatal: true }).decode(
      await blob.arrayBuffer(),
    )
  },
  pointer: (id: string) =>
    fileJson<FileDownload>(`${idPath(id)}/download-url`),
  async blob(
    id: string,
    category?: FileCategory,
    options: {
      signal?: AbortSignal
      onProgress?: DownloadProgressCallback
    } = {},
  ) {
    void category
    const token = sessionToken()
    const generation = resourceGeneration.value
    const response = await fileRequest(`${idPath(id)}/raw`, {
      signal: options.signal,
      onDownloadProgress: options.onProgress,
    })
    const blob = await response.blob()
    if (
      generation !== resourceGeneration.value ||
      !sameAuthSession(token, localStorage.getItem('oj.accessToken'))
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
  const filename = name || id
  try {
    const blob = await downloadQueue.run({ filename }, ({ signal, reportProgress }) =>
      fileApi.blob(id, category, { signal, onProgress: reportProgress }),
    )
    await downloadBlob(blob, filename)
  } catch (error) {
    if (isDownloadCancelled(error)) return
    throw error
  }
}

export async function downloadAttachmentFile(
  id: string,
  scope: AttachmentScope,
  name: string,
) {
  const filename = name || id
  try {
    const blob = await downloadQueue.run({ filename }, ({ signal, reportProgress }) =>
      fileApi.attachmentBlob(id, scope, { signal, onProgress: reportProgress }),
    )
    await downloadBlob(blob, filename)
  } catch (error) {
    if (isDownloadCancelled(error)) return
    throw error
  }
}

export async function downloadBatchFiles(
  entries: DownloadEntry[],
  filename: string,
) {
  const targetName = filename || 'files.zip'
  try {
    const blob = await downloadQueue.run(
      { filename: targetName },
      ({ signal, reportProgress }) =>
        fileApi.batch(entries, { signal, onProgress: reportProgress }),
    )
    await downloadBlob(blob, targetName)
  } catch (error) {
    if (isDownloadCancelled(error)) return
    throw error
  }
}

/** Save an already authenticated response body with the normal managed URL lifecycle. */
export async function downloadBlob(blob: Blob, name: string) {
  const url = createResourceUrl(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = name || 'download'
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

/** Format-only preflight; the server owns configured-domain and destination checks. */
export function isValidImportUrl(url: string): boolean {
  try {
    const parsed = new URL(url.trim())
    if (
      parsed.protocol !== 'https:' ||
      parsed.username ||
      parsed.password ||
      (parsed.port && parsed.port !== '443')
    )
      return false
    return Boolean(parsed.hostname)
  } catch {
    return false
  }
}
