import {
  createIdempotencyKey,
  getValidAccessToken,
  http,
  unwrapResponse,
  apiBaseUrl,
} from '../../shared/api/http'
import {
  isRecaptchaRetryError,
  resolveRecaptchaHeaders,
} from '../../shared/api/recaptcha'
import { responseData } from '../../shared/api/response'
import { pageTransition } from '../../shared/navigation/page-transition'
import { consumeCustomPrefetch } from '../../shared/navigation/prefetch-handoff'
import {
  subscribeUploadStream,
  type UploadClientProgressEvent,
} from '../file/upload-stream'
import {
  FileRequestError,
  fileJson,
  fileRequest,
  isValidImportUrl,
  multipartJson,
  UPLOAD_TIMEOUT_MS,
} from '../file/api'
import {
  readResponseBlobWithProgress,
  type DownloadProgressCallback,
} from '../file/download-stream'
import type {
  Drive,
  DriveEntry,
  DriveHistoryChange,
  DriveHistoryDetail,
  DriveHistoryOperation,
  DriveOperationRequest,
  DriveShare,
  DriveShareStatus,
  PublicDriveShare,
} from './types'

const DRIVE_ENTRIES = '/personal/drive/entries'
const DRIVE_OPERATIONS = '/personal/drive/operations'
const DRIVE_HISTORY = '/personal/drive/history'
const DRIVE_SHARES = '/personal/drive/shares'

export type DriveUploadPayload = {
  uploadId?: string
  expectedRevision: number
  directory: string
  operationId?: string
  files?: Array<{ file: File; relativePath?: string }>
  urls?: Array<{ url: string; name?: string }>
  textFiles?: Array<{ name: string; content: string; contentType?: string }>
}

export type DriveUploadResult = { items?: DriveEntry[]; revision: number }
export type DriveUploadChoice = {
  index: number
  path: string
  existingId: string
  action: 'replace' | 'rename' | 'discard'
  existingName?: string
  incomingName?: string
}

export type DriveListResult = {
  items: DriveEntry[]
  directory: string
  revision: number
  total: number
  page: number
  pageSize: number
}

export type DrivePageQuery = {
  path?: string
  q?: string
  page?: number
  pageSize?: number
}

export type DriveHistoryChangesResult = {
  items: DriveHistoryChange[]
  total: number
  page: number
  pageSize: number
}

function validateUpload(payload: DriveUploadPayload) {
  for (const item of payload.urls ?? []) {
    if (!isValidImportUrl(item.url.trim()))
      throw new FileRequestError(
        400,
        'import_invalid_url',
        'Unsupported file URL',
      )
  }
}

export const driveApi = {
  drive: () => unwrapResponse<Drive>(http.get('/personal/drive')),

  entries: (query: DrivePageQuery = {}) =>
    unwrapResponse<DriveListResult>(http.get(DRIVE_ENTRIES, { params: query })),

  /** One JSON request for links and plaintext files; the server commits it atomically. */
  upload: async (
    payload: DriveUploadPayload,
    onProgress: (event: UploadClientProgressEvent) => void = () => undefined,
    signal?: AbortSignal,
  ) => {
    validateUpload(payload)
    const operationId = payload.operationId ?? createIdempotencyKey()
    const files = [
      ...(payload.textFiles ?? []).map((file) => ({
        name: file.name,
        content: file.content,
        contentType: file.contentType ?? 'text/plain; charset=utf-8',
      })),
    ]
    const json: Record<string, unknown> = {
      expectedRevision: payload.expectedRevision,
      directory: payload.directory,
      operationId,
    }
    if (files.length) json.files = files
    if (payload.urls?.length) json.urls = payload.urls
    let closeStream: (() => void) | undefined
    if (payload.urls?.length && payload.uploadId) {
      try {
        closeStream = await subscribeUploadStream(
          payload.uploadId,
          onProgress,
          signal,
        )
      } catch {
        signal?.throwIfAborted()
      }
    }
    try {
      signal?.throwIfAborted()
      return await fileJson<DriveUploadResult>(
        `${DRIVE_ENTRIES}${payload.urls?.length && payload.uploadId ? `?uploadId=${encodeURIComponent(payload.uploadId)}` : ''}`,
        {
          method: 'POST',
          payload: json,
          timeoutMs: UPLOAD_TIMEOUT_MS,
          signal,
        },
      )
    } finally {
      closeStream?.()
    }
  },

  /** A direct multi-file/folder batch uses one CAPTCHA and one operation id. */
  uploadMultipart: async (
    payload: {
      expectedRevision: number
      directory: string
      operationId?: string
      uploadId?: string
      files: Array<{ file: File; relativePath?: string }>
    },
    onProgress?: (percent: number | UploadClientProgressEvent) => void,
    signal?: AbortSignal,
  ) => {
    const operationId = payload.operationId ?? createIdempotencyKey()
    const form = new FormData()
    form.append('expectedRevision', String(payload.expectedRevision))
    form.append('directory', payload.directory)
    form.append('operationId', operationId)
    for (const { file, relativePath } of payload.files) {
      // Keep the relative path in its own multipart field; browsers sanitize
      // path separators from the `filename` parameter.
      form.append(
        'relativePath',
        relativePath || file.webkitRelativePath || file.name,
      )
      form.append('files', file, file.name)
    }
    signal?.throwIfAborted()
    let closeStream: (() => void) | undefined
    if (payload.uploadId) {
      try {
        closeStream = await subscribeUploadStream(
          payload.uploadId,
          (event) => onProgress?.(event),
          signal,
        )
      } catch {
        signal?.throwIfAborted()
      }
    }
    try {
      signal?.throwIfAborted()
      const path = `${DRIVE_ENTRIES}${payload.uploadId ? `?uploadId=${encodeURIComponent(payload.uploadId)}` : ''}`
      return await multipartJson<DriveUploadResult>(
        path,
        form,
        undefined,
        { signal },
      )
    } finally {
      closeStream?.()
    }
  },

  resolveUpload: (
    operationId: string,
    choices: DriveUploadChoice[],
    signal?: AbortSignal,
  ) =>
    fileJson<DriveUploadResult>(
      `/personal/drive/uploads/${encodeURIComponent(operationId)}/resolve`,
      {
        method: 'POST',
        payload: { choices },
        timeoutMs: UPLOAD_TIMEOUT_MS,
        signal,
      },
    ),

  operation: (payload: DriveOperationRequest) =>
    fileJson<{ revision: number; items?: DriveEntry[] }>(DRIVE_OPERATIONS, {
      method: 'POST',
      payload: {
        ...payload,
        operationId: payload.operationId ?? createIdempotencyKey(),
      },
    }),

  /** One bounded ZIP request; the API expands selected directories securely. */
  downloadEntries: (
    entryIds: string[],
    options: {
      signal?: AbortSignal
      onProgress?: DownloadProgressCallback
    } = {},
  ) =>
    fileRequest('/personal/files/download-batch', {
      method: 'POST',
      payload: { driveEntryIds: entryIds },
      timeoutMs: 120_000,
      signal: options.signal,
      onDownloadProgress: options.onProgress,
    }).then((response) => response.blob()),

  history: (query: { page?: number; pageSize?: number } = {}) =>
    unwrapResponse<{
      items: DriveHistoryOperation[]
      total: number
      page: number
      pageSize: number
    }>(http.get(DRIVE_HISTORY, { params: query })),

  historyDetail: (
    operationId: string,
    query: {
      source?: 'before' | 'after'
      path?: string
      q?: string
      page?: number
      pageSize?: number
    } = {},
  ) =>
    unwrapResponse<DriveHistoryDetail>(
      http.get(`${DRIVE_HISTORY}/${encodeURIComponent(operationId)}`, {
        params: query,
      }),
    ),

  historyChanges: (
    operationId: string,
    query: { page?: number; pageSize?: number } = {},
  ) =>
    unwrapResponse<DriveHistoryChangesResult>(
      http.get(
        `${DRIVE_HISTORY}/${encodeURIComponent(operationId)}/changes`,
        { params: query },
      ),
    ),

  restoreHistory: (
    operationId: string,
    payload: {
      expectedRevision: number
      entryIds: string[]
      destinationPath?: string
      source?: 'before' | 'after'
      replace?: boolean
      reason?: string
    },
  ) =>
    fileJson<{ revision: number }>(
      `${DRIVE_HISTORY}/${encodeURIComponent(operationId)}/restore`,
      { method: 'POST', payload },
    ),

  shares: (
    query: {
      entryId?: string
      page?: number
      pageSize?: number
      q?: string
    } = {},
  ) =>
    unwrapResponse<{
      items: DriveShare[]
      total: number
      page: number
      pageSize: number
    }>(http.get(DRIVE_SHARES, { params: query })),

  createShare: async (payload: {
    entryIds: string[]
    password?: string
    expiresAt?: string
  }) => {
    // Share passwords are sent only once in this non-replayable body. This
    // route intentionally avoids the global JSON idempotency interceptor.
    const token = await getValidAccessToken()
    if (!token)
      throw new FileRequestError(401, 'unauthorized', 'Login is required')
    const body = JSON.stringify(payload)
    let captchaRetried = false
    for (;;) {
      const { headers: captcha } = await resolveRecaptchaHeaders(
        DRIVE_SHARES,
        'POST',
        captchaRetried,
      )
      const response = await fetch(`${apiBaseUrl}${DRIVE_SHARES}`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
          ...captcha,
        },
        body,
        credentials: 'include',
        cache: 'no-store',
        redirect: 'error',
      })
      if (response.ok)
        return responseData<DriveShare>(await response.text(), response.status)
      const text = await response.text()
      let code = ''
      try {
        code = JSON.parse(text)?.error?.code ?? ''
      } catch {
        // responseData below creates a useful HTTP error for non-JSON bodies.
      }
      if (!captchaRetried && isRecaptchaRetryError(response.status, code)) {
        captchaRetried = true
        continue
      }
      return responseData<DriveShare>(text, response.status)
    }
  },

  setShareRevoked: (shareId: string, revoked: boolean, reason?: string) =>
    fileJson<DriveShareStatus>(
      `${DRIVE_SHARES}/${encodeURIComponent(shareId)}`,
      {
        method: 'PATCH',
        payload: { revoked, ...(reason ? { reason } : {}) },
      },
    ),

  /** Public capability metadata: no bearer token, no protected contents. */
  publicShare: async (
    token: string,
    options?: { skipHandoff?: boolean; signal?: AbortSignal },
  ) => {
    const key = `public-share:${token}`
    if (!options?.skipHandoff) {
      const handoff = consumeCustomPrefetch<PublicDriveShare>(key)
      if (handoff) return handoff
    }
    const path = `/personal/shares/${encodeURIComponent(token)}`
    return pageTransition.trackRequestPromise(
      (async () => {
        const send = async (forceCaptcha = false) => {
          const { headers: captcha } = await resolveRecaptchaHeaders(
            path,
            'GET',
            forceCaptcha,
          )
          return fetch(`${apiBaseUrl}${path}`, {
            headers: captcha,
            credentials: 'omit',
            cache: 'no-store',
            redirect: 'error',
            signal: options?.signal,
          })
        }
        let response = await send()
        if (response.status === 403) {
          const payload = (await response
            .clone()
            .json()
            .catch(() => ({}))) as { error?: { code?: string } }
          if (
            isRecaptchaRetryError(response.status, payload.error?.code, false)
          )
            response = await send(true)
        }
        return responseData<PublicDriveShare>(
          await response.text(),
          response.status,
        )
      })(),
      path,
      'GET',
    )
  },

  /** Public raw attachment: guest CAPTCHA only, and password only in POST body. */
  publicShareDownload: async (
    token: string,
    password?: string,
    signal?: AbortSignal,
    onProgress?: DownloadProgressCallback,
  ) => {
    const path = `/personal/shares/${encodeURIComponent(token)}/download`
    const body = JSON.stringify(password ? { password } : {})
    const throwIfAborted = () => {
      if (signal?.aborted)
        throw new DOMException('Download aborted', 'AbortError')
    }
    const send = async (forceCaptcha = false) => {
      throwIfAborted()
      const { headers: captcha } = await resolveRecaptchaHeaders(
        path,
        'POST',
        forceCaptcha,
      )
      throwIfAborted()
      return fetch(`${apiBaseUrl}${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...captcha },
        body,
        credentials: 'omit',
        cache: 'no-store',
        redirect: 'error',
        signal,
      })
    }
    let response = await send()
    if (response.status === 403) {
      const payload = (await response
        .clone()
        .json()
        .catch(() => ({}))) as {
        error?: { code?: string }
      }
      if (isRecaptchaRetryError(response.status, payload.error?.code, false))
        response = await send(true)
    }
    if (!response.ok) {
      const text = await response.text()
      responseData<never>(text, response.status)
    }
    throwIfAborted()
    const blob = onProgress
      ? await readResponseBlobWithProgress(response, onProgress, { signal })
      : await response.blob()
    throwIfAborted()
    return {
      blob,
      contentDisposition: response.headers.get('Content-Disposition') ?? '',
    }
  },
}
