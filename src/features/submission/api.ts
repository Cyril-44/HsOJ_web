import { SubmissionEventDecoder } from './live'
import { answerForm } from './answer-files'
import type { TemporaryUploadedFile } from './temporary-files'
import { fileRequest, UPLOAD_TIMEOUT_MS } from '../file/api'
import type { DownloadProgressCallback } from '../file/download-stream'
import {
  createUploadId,
  withUploadProgressStream,
  type UploadClientProgressEvent,
  type UploadProgressEvent,
} from '../file/upload-stream'
import { resolveRecaptchaHeaders } from '../../shared/api/recaptcha'
import {
  apiBaseUrl,
  getValidAccessToken,
  refreshAccessToken,
  http,
  unwrapResponse,
} from '../../shared/api/http'
import type {
  SubmissionCreateRequest,
  SubmissionCasePreview,
  SubmissionRevision,
  SubmissionView,
  SubmissionSharing,
} from './types'

export type SubmissionListQuery = {
  /** mine=我的历史（默认）；public=公开广场；team=本团队完整提交流（需 teamId）。 */
  scope?: 'mine' | 'public' | 'team' | 'all'
  sort?: string
  subject?: 'all' | 'personal' | 'team'
  problemSlug?: string
  contestId?: string
  /** 团队提交筛选（个人 vs 团队）。 */
  teamId?: string
  limit?: number
  cursor?: string
  /** 服务端搜索：q=题号/提交 ID 子串；user=提交人姓名子串或 UUID。 */
  q?: string
  user?: string
  status?: string[]
  language?: string[]
  createdFrom?: string
  createdBefore?: string
  /** 偏移分页（给出 page/pageSize 时后端返回单页 + total）。 */
  page?: number
  pageSize?: number
}

/** 服务端分页结果（/submissions 偏移分页模式）。 */
export type SubmissionPage = {
  items: SubmissionView[]
  total: number
  page: number
  pageSize: number
}

export const submissionApi = {
  sharingHistory: (id: string) =>
    unwrapResponse<{ items: SubmissionSharing[] }>(
      http.get(`/submissions/${encodeURIComponent(id)}/sharing`),
    ),
  updateSharing: (
    id: string,
    payload: {
      expectedVersion: number
      isPublic: boolean
      isOpenSource: boolean
    },
  ) =>
    unwrapResponse<SubmissionSharing>(
      http.patch(`/submissions/${encodeURIComponent(id)}/sharing`, payload),
    ),
  forkTemporary: (id: string, idempotencyKey: string) =>
    unwrapResponse<{
      typeCode: 'traditional' | 'interactive'
      language: string
      timeLimitMs: number
      memoryLimitKb: number
      files: TemporaryUploadedFile[]
    }>(
      http.post(
        `/submissions/${encodeURIComponent(id)}/fork`,
        {},
        { timeout: 0, headers: { 'Idempotency-Key': idempotencyKey } },
      ),
    ),
  casePreviews: (
    id: string,
    revisionId: string,
    caseId: string,
    signal?: AbortSignal,
  ) =>
    unwrapResponse<SubmissionCasePreview>(
      http.get(
        `/submissions/${encodeURIComponent(id)}/revisions/${encodeURIComponent(revisionId)}/cases/${encodeURIComponent(caseId)}/previews`,
        { signal },
      ),
    ),
  downloadTestdata: (
    id: string,
    revisionId: string,
    caseId: string,
    kind: 'input' | 'answer',
    options: {
      signal?: AbortSignal
      onProgress?: DownloadProgressCallback
    } = {},
  ) =>
    fileRequest(
      `/submissions/${encodeURIComponent(id)}/revisions/${encodeURIComponent(revisionId)}/cases/${encodeURIComponent(caseId)}/testdata/${kind}`,
      {
        signal: options.signal,
        onDownloadProgress: options.onProgress,
      },
    ),
  rejudgeProblem: (slug: string, reason: string) =>
    unwrapResponse<{ queued: number }>(
      http.post(
        `/admin/problems/${encodeURIComponent(slug)}/rejudge`,
        { reason },
        { timeout: 0 },
      ),
    ),
  createAnswers: (
    metadata: {
      problemSlug: string
      teamId?: string | null
      openSource?: boolean | null
      isPublic?: boolean
      reason?: string
    },
    files: File[],
    options?: {
      uploadId?: string
      signal?: AbortSignal
      onProgress?: (
        event: UploadProgressEvent | UploadClientProgressEvent,
      ) => void
    },
  ) => {
    const uploadId =
      options?.uploadId ?? (options?.onProgress ? createUploadId() : undefined)
    return withUploadProgressStream(
      uploadId,
      options?.onProgress,
      options?.signal,
      () =>
        unwrapResponse<SubmissionView>(
          http.post('/submissions', answerForm(metadata, files), {
            headers: { 'Content-Type': undefined },
            params: uploadId ? { uploadId } : undefined,
            signal: options?.signal,
            timeout: UPLOAD_TIMEOUT_MS,
            onUploadProgress: (event) =>
              options?.onProgress?.({
                phase: 'uploading',
                bytes: event.loaded,
                totalBytes: event.total,
                fileIndex: 1,
                fileCount: 1,
              }),
          }),
        ),
    )
  },
  list: (query: SubmissionListQuery = {}) =>
    unwrapResponse<{ items: SubmissionView[]; nextCursor?: string | null }>(
      http.get('/submissions', { params: query }),
    ),
  /** 单页拉取（服务端分页 + 搜索）。 */
  listPaged: (query: SubmissionListQuery = {}) =>
    unwrapResponse<SubmissionPage>(
      http.get('/submissions', {
        params: query,
        paramsSerializer: { indexes: null },
      }),
    ),
  uploadTemporaryFiles: (
    files: File[],
    urls: { url: string; name?: string }[] = [],
    progressOrOptions?:
      | ((percent: number | null) => void)
      | {
          uploadId?: string
          signal?: AbortSignal
          onProgress?: (
            event: UploadProgressEvent | UploadClientProgressEvent,
          ) => void
        },
  ) => {
    const options =
      typeof progressOrOptions === 'function' ? undefined : progressOrOptions
    const percentCallback =
      typeof progressOrOptions === 'function' ? progressOrOptions : undefined
    const uploadId =
      options?.uploadId ?? (options?.onProgress ? createUploadId() : undefined)
    return withUploadProgressStream(
      uploadId,
      options?.onProgress,
      options?.signal,
      () => {
        if (files.length === 0 && urls.length > 0) {
          return unwrapResponse<{ items: TemporaryUploadedFile[] }>(
            http.post(
              '/submissions/temporary/files',
              { urls },
              {
                params: uploadId ? { uploadId } : undefined,
                signal: options?.signal,
                timeout: UPLOAD_TIMEOUT_MS,
              },
            ),
          )
        }
        const form = new FormData()
        for (const file of files) form.append('files', file, file.name)
        if (urls.length) form.append('urls', JSON.stringify(urls))
        return unwrapResponse<{ items: TemporaryUploadedFile[] }>(
          http.post('/submissions/temporary/files', form, {
            headers: { 'Content-Type': undefined },
            params: uploadId ? { uploadId } : undefined,
            signal: options?.signal,
            timeout: UPLOAD_TIMEOUT_MS,
            onUploadProgress: ({ loaded, total }) => {
              percentCallback?.(
                total ? Math.min(100, Math.round((loaded * 100) / total)) : null,
              )
              options?.onProgress?.({
                phase: 'uploading',
                bytes: loaded,
                totalBytes: total,
                fileIndex: 1,
                fileCount: Math.max(1, files.length),
              })
            },
          }),
        )
      },
    )
  },
  createTemporary: (
    metadata: {
      typeCode: 'traditional' | 'interactive'
      language: string
      source?: string
      sourceFileId?: string
      timeLimitMs: number
      memoryLimitKb: number
      files: { name: string; fileId: string }[]
    },
    idempotencyKey: string,
  ) =>
    unwrapResponse<SubmissionView>(
      http.post('/submissions/temporary', metadata, {
        timeout: 0,
        headers: { 'Idempotency-Key': idempotencyKey },
      }),
    ),
  create: (payload: SubmissionCreateRequest) =>
    unwrapResponse<SubmissionView>(http.post('/submissions', payload)),
  detail: (id: string) =>
    unwrapResponse<SubmissionView>(http.get(`/submissions/${id}`)),
  result: (id: string) =>
    unwrapResponse<SubmissionRevision>(http.get(`/submissions/${id}/result`)),
  revisions: (id: string) =>
    unwrapResponse<{ items: SubmissionRevision[] }>(
      http.get(`/submissions/${id}/revisions`),
    ),
  rejudge: (id: string, reason: string) =>
    unwrapResponse<SubmissionView>(
      http.post(`/submissions/${id}/rejudge`, { reason }),
    ),
}

/** Reconnect with a fresh session token; each connection starts with a DB snapshot. */
export async function subscribeSubmissionEvents(
  id: string,
  options: {
    signal: AbortSignal
    onSnapshot: (snapshot: SubmissionView) => void
    onConnection: (connected: boolean) => void
  },
): Promise<void> {
  const { signal, onSnapshot, onConnection } = options
  let delay = 500
  while (!signal.aborted) {
    let reader: ReadableStreamDefaultReader<Uint8Array> | undefined
    try {
      const token = await getValidAccessToken()
      if (signal.aborted) break
      const streamPath = `/submissions/${encodeURIComponent(id)}/events`
      const { headers: captcha } = await resolveRecaptchaHeaders(
        streamPath,
        'GET',
      )
      if (signal.aborted) break
      const response = await fetch(`${apiBaseUrl}${streamPath}`, {
        headers: {
          Accept: 'text/event-stream',
          Authorization: `Bearer ${token ?? ''}`,
          ...captcha,
        },
        credentials: 'include',
        signal,
      })
      if (response.status === 401 && token) {
        await response.body?.cancel()
        await refreshAccessToken(token)
        throw new Error('Session refreshed; reconnecting')
      }
      if (
        !response.ok ||
        !response.body ||
        !response.headers.get('content-type')?.includes('text/event-stream')
      ) {
        await response.body?.cancel()
        throw new Error('Live connection unavailable')
      }
      onConnection(true)
      const decoder = new SubmissionEventDecoder()
      reader = response.body.getReader()
      for (;;) {
        const { value, done } = await reader.read()
        if (done) break
        for (const payload of decoder.push(value)) {
          const value = JSON.parse(payload) as SubmissionView & {
            data?: SubmissionView
          }
          const snapshot = value.data ?? value
          if (snapshot.id === id && snapshot.currentRevision) {
            onSnapshot(snapshot)
            delay = 500
          }
        }
      }
    } catch {
      // Only an active evaluation reconnects; completed/history views abort it.
    } finally {
      await reader?.cancel().catch(() => undefined)
      reader?.releaseLock()
    }
    if (signal.aborted) break
    onConnection(false)
    await new Promise<void>((resolve) => {
      const abort = () => {
        window.clearTimeout(timer)
        resolve()
      }
      const timer = window.setTimeout(() => {
        signal.removeEventListener('abort', abort)
        resolve()
      }, delay)
      signal.addEventListener('abort', abort, { once: true })
      if (signal.aborted) abort()
    })
    delay = Math.min(delay * 2, 10_000)
  }
}
