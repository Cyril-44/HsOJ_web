import { fileApi, multipartJson, UPLOAD_TIMEOUT_MS } from '../file/api'
import {
  createIdempotencyKey,
  http,
  unwrapResponse,
} from '../../shared/api/http'
import type { ProblemEditorSession } from './editor-session'
import { problemApi } from './api'
import {
  subscribeUploadStream,
  type UploadProgressEvent,
} from '../file/upload-stream'

export type ProblemFileEntry = {
  id: string
  path: string
  contentType: string
  size: number
  checksum: string
  createdAt: string
}
export type ProblemFileChange = {
  kind: 'add' | 'delete' | 'replace' | 'move'
  before?: { fileId: string; path: string; size: number }
  after?: { fileId: string; path: string; size: number }
}
export type ProblemFileTreeAction =
  'mkdir' | 'rename' | 'move' | 'copy' | 'delete'
export type ProblemFileTreeOperation = {
  action: ProblemFileTreeAction
  entryIds?: string[]
  destinationPath?: string
  name?: string
  replace?: boolean
  reason?: string
  operationId?: string
}
export type ProblemFileRestoreRequest = {
  paths: string[]
  source?: 'before' | 'after'
  replace?: boolean
  reason?: string
}
export function createProblemFilesApi(session: ProblemEditorSession) {
  async function write<T>(
    method: 'post' | 'patch' | 'delete',
    path: string,
    data?: unknown,
    timeout?: number,
  ): Promise<T> {
    return session.fileWrite(async (headers, acknowledge) => {
      const response = await http.request({
        method,
        url: path,
        data,
        headers,
        timeout,
      })
      const version = Number(response.headers['x-hsoj-revision'])
      if (version) acknowledge(version)
      return unwrapResponse<T>(Promise.resolve(response))
    })
  }
  const base = (slug: string) => `/problems/${encodeURIComponent(slug)}`
  return {
    list: (slug: string) =>
      unwrapResponse<{ items: ProblemFileEntry[] }>(
        http.get(`${base(slug)}/files`),
      ),
    upload: (
      slug: string,
      files: Array<{ file: File; dir: string }>,
      onProgress: (percent: number) => void = () => undefined,
      operationId = createIdempotencyKey(),
      signal?: AbortSignal,
      onProgressDetails: (loaded: number, total?: number) => void = () =>
        undefined,
      tracking?: {
        uploadId: string
        onProgress: (event: UploadProgressEvent) => void
      },
    ) =>
      session.parallelFileWriteFor(slug, async (headers, acknowledge) => {
        signal?.throwIfAborted()
        const form = new FormData()
        form.append('operationId', operationId)
        let lastDir: string | null = null
        for (const { file, dir } of files) {
          if (dir !== lastDir) {
            form.append('path', dir)
            lastDir = dir
          }
          form.append('file', file, file.name.replace(/^.*\//, ''))
        }
        let closeStream: (() => void) | undefined
        if (tracking?.uploadId) {
          try {
            closeStream = await subscribeUploadStream(
              tracking.uploadId,
              tracking.onProgress,
              signal,
            )
          } catch {
            signal?.throwIfAborted()
          }
        }
        try {
          const path = `${base(slug)}/files${tracking ? `?uploadId=${encodeURIComponent(tracking.uploadId)}` : ''}`
          const result = await multipartJson<{ items: ProblemFileEntry[] }>(
            path,
            form,
            onProgress,
            'problem_write',
            { headers, onRevision: acknowledge, onProgressDetails, signal },
          )
          return result.items
        } finally {
          closeStream?.()
        }
      }),
    history: (slug: string, page = 1) =>
      problemApi.history(slug, { kind: 'files', page, pageSize: 20 }),
    historyFiles: (
      slug: string,
      revisionId: string,
      source: 'before' | 'after' = 'after',
    ) =>
      unwrapResponse<{
        items: ProblemFileEntry[]
        changes: ProblemFileChange[]
        source: 'before' | 'after'
      }>(
        http.get(
          `${base(slug)}/history/${encodeURIComponent(revisionId)}/files`,
          { params: { source } },
        ),
      ),
    operate: (slug: string, operation: ProblemFileTreeOperation) =>
      write<{ items: ProblemFileEntry[] }>(
        'post',
        `${base(slug)}/files/operations`,
        {
          ...operation,
          operationId: operation.operationId ?? createIdempotencyKey(),
        },
      ),
    restoreFiles: (
      slug: string,
      revisionId: string,
      request: ProblemFileRestoreRequest,
    ) =>
      write<{ items: ProblemFileEntry[] }>(
        'post',
        `${base(slug)}/history/${encodeURIComponent(revisionId)}/files/restore`,
        request,
      ),
    removeMany: (slug: string, fileIds: string[], reason: string) =>
      write<{ deleted: boolean; fileIds: string[]; count: number }>(
        'post',
        `${base(slug)}/files/delete-batch`,
        { fileIds, reason },
      ),
    moveMany: (slug: string, moves: Array<{ fileId: string; path: string }>) =>
      write<{ moved: boolean }>('post', `${base(slug)}/files/move-batch`, {
        moves,
      }),
    importUrl: (
      slug: string,
      url: string,
      dir = '',
      name = '',
      signal?: AbortSignal,
    ) =>
      session.parallelFileWriteFor(slug, async (headers, acknowledge) => {
        signal?.throwIfAborted()
        const response = await http.request({
          method: 'post',
          url: `${base(slug)}/files/import`,
          data: { url, dir, ...(name ? { name } : {}) },
          headers,
          timeout: UPLOAD_TIMEOUT_MS,
          signal,
        })
        const version = Number(response.headers['x-hsoj-revision'])
        const baseRevision = Number(response.headers['x-hsoj-base-revision'])
        if (version) acknowledge(version, baseRevision || undefined)
        return unwrapResponse<{ items: ProblemFileEntry[] }>(
          Promise.resolve(response),
        )
      }),
    importUrlQueued: (
      slug: string,
      url: string,
      dir: string,
      name: string,
      operationId: string,
      uploadId: string,
      onProgress: (event: UploadProgressEvent) => void,
      signal: AbortSignal,
    ) =>
      session.parallelFileWriteFor(slug, async (headers, acknowledge) => {
        let closeStream: (() => void) | undefined
        try {
          closeStream = await subscribeUploadStream(
            uploadId,
            onProgress,
            signal,
          )
        } catch {
          signal.throwIfAborted()
        }
        try {
          signal.throwIfAborted()
          const path = `${base(slug)}/files/import?uploadId=${encodeURIComponent(uploadId)}`
          const response = await http.request({
            method: 'post',
            url: path,
            data: { url, dir, ...(name ? { name } : {}), operationId },
            headers,
            timeout: UPLOAD_TIMEOUT_MS,
            signal,
          })
          signal.throwIfAborted()
          const version = Number(response.headers['x-hsoj-revision'])
          const baseRevision = Number(response.headers['x-hsoj-base-revision'])
          if (version) acknowledge(version, baseRevision || undefined)
          return unwrapResponse<{ items: ProblemFileEntry[] }>(
            Promise.resolve(response),
          )
        } finally {
          closeStream?.()
        }
      }),
    extract: (slug: string, fileId: string) =>
      write<{ items: ProblemFileEntry[]; skipped: number }>(
        'post',
        `${base(slug)}/files/${encodeURIComponent(fileId)}/extract`,
      ),
    text: async (_slug: string, fileId: string) => {
      try {
        return (await fileApi.blob(fileId, 'testdata')).text()
      } catch {
        return null
      }
    },
  }
}
