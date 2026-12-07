import type { SubmissionListQuery, SubmissionPage } from '../submission/api'
import type { ProblemDetail } from '../problem/types'
import { answerForm } from '../submission/answer-files'
import { http, unwrapResponse } from '../../shared/api/http'
import {
  createUploadId,
  withUploadProgressStream,
  type UploadClientProgressEvent,
  type UploadProgressEvent,
} from '../file/upload-stream'

export type UploadTrackingOptions = {
  uploadId?: string
  signal?: AbortSignal
  onProgress?: (event: UploadProgressEvent | UploadClientProgressEvent) => void
}
import type {
  ContestACLChange,
  ContestACLRevision,
  ContestConfigHistoryPage,
  ContestConfigRevision,
  ContestBatch,
  ContestBatchPage,
  ContestInvitation,
  ContestInvitationRevision,
  ContestInvitationChange,
  ContestInvitationPreview,
  ContestCreateRequest,
  ContestListQuery,
  ContestListResult,
  ContestRules,
  ContestSubmitRequest,
  ContestUpdateRequest,
  ContestStatistics,
  Scoreboard,
  VirtualParticipation,
} from './types'

export const contestApi = {
  submissions: (
    id: string,
    query: Pick<
      SubmissionListQuery,
      'page' | 'pageSize' | 'q' | 'user' | 'problemSlug'
    > = {},
  ) =>
    unwrapResponse<SubmissionPage>(
      http.get(`/contests/${encodeURIComponent(id)}/submissions`, {
        params: query,
      }),
    ),
  submitAnswers: (
    contestId: string,
    metadata: { problemLabel: string },
    files: File[],
    options?: UploadTrackingOptions,
  ) => {
    const uploadId =
      options?.uploadId ?? (options?.onProgress ? createUploadId() : undefined)
    return withUploadProgressStream(
      uploadId,
      options?.onProgress,
      options?.signal,
      () =>
        unwrapResponse<{ id: string }>(
          http.post(
            `/contests/${contestId}/submit`,
            answerForm(metadata, files),
            {
              headers: { 'Content-Type': undefined },
              params: uploadId ? { uploadId } : undefined,
              signal: options?.signal,
              timeout: 0,
              onUploadProgress: (event) =>
                options?.onProgress?.({
                  phase: 'uploading',
                  bytes: event.loaded,
                  totalBytes: event.total,
                  fileIndex: 1,
                  fileCount: 1,
                }),
            },
          ),
        ),
    )
  },
  problem: (contestId: string, label: string) =>
    unwrapResponse<{ problem: ProblemDetail }>(
      http.get(`/contests/${contestId}/problems/${encodeURIComponent(label)}`),
    ),
  /** 可选团队过滤；不传时列出站点比赛。 */
  list: (query: ContestListQuery = {}) =>
    unwrapResponse<ContestListResult>(http.get('/contests', { params: query })),

  detail: (contestId: string) =>
    unwrapResponse<ContestRules>(http.get(`/contests/${contestId}`)),

  batchTests: (
    contestId: string,
    query: { page?: number; pageSize?: number } = {},
    signal?: AbortSignal,
  ) =>
    unwrapResponse<ContestBatchPage>(
      http.get(`/contests/${contestId}/batches`, { params: query, signal }),
    ),

  batchTest: (
    contestId: string,
    batchId: string,
    after = 0,
    signal?: AbortSignal,
  ) =>
    unwrapResponse<ContestBatch>(
      http.get(
        `/contests/${contestId}/batches/${encodeURIComponent(batchId)}`,
        {
          params: { after },
          signal,
        },
      ),
    ),

  createBatchTest: (
    contestId: string,
    file: File,
    onUploadProgress?: (loaded: number, total?: number) => void,
  ) => {
    const form = new FormData()
    form.append('file', file)
    return unwrapResponse<ContestBatch>(
      http.post(`/contests/${contestId}/batches`, form, {
        headers: { 'Content-Type': undefined },
        timeout: 0,
        onUploadProgress: (event) =>
          onUploadProgress?.(event.loaded, event.total),
      }),
    )
  },

  createBatchTestQueued: (
    contestId: string,
    input:
      | { kind: 'file'; file: File }
      | { kind: 'link'; url: string; name?: string }
      | { kind: 'fileId'; fileId: string }
      | {
          kind: 'stitched'
          manifest: {
            groups: Array<
              | { kind: 'zip' }
              | { kind: 'loose'; paths: string[] }
              | { kind: 'link'; url: string; name?: string }
            >
          }
          archives: File[]
          looseFiles: File[]
        },
    options?: UploadTrackingOptions,
  ) => {
    const uploadId = options?.uploadId ?? createUploadId()
    return withUploadProgressStream(
      uploadId,
      options?.onProgress,
      options?.signal,
      () => {
        if (input.kind === 'file') {
          const form = new FormData()
          form.append('file', input.file)
          return unwrapResponse<ContestBatch>(
            http.post(`/contests/${contestId}/batches`, form, {
              headers: { 'Content-Type': undefined },
              params: { uploadId },
              signal: options?.signal,
              timeout: 0,
              onUploadProgress: (event) =>
                options?.onProgress?.({
                  phase: 'uploading',
                  bytes: event.loaded,
                  totalBytes: event.total,
                  fileIndex: 1,
                  fileCount: 1,
                }),
            }),
          )
        }
        if (input.kind === 'stitched') {
          const form = new FormData()
          form.append('manifest', JSON.stringify(input.manifest))
          for (const archive of input.archives) form.append('archive', archive)
          for (const loose of input.looseFiles) form.append('loose', loose)
          const fileCount = Math.max(
            1,
            input.archives.length + input.looseFiles.length,
          )
          return unwrapResponse<ContestBatch>(
            http.post(`/contests/${contestId}/batches`, form, {
              headers: { 'Content-Type': undefined },
              params: { uploadId },
              signal: options?.signal,
              timeout: 0,
              onUploadProgress: (event) =>
                options?.onProgress?.({
                  phase: 'uploading',
                  bytes: event.loaded,
                  totalBytes: event.total,
                  fileIndex: fileCount,
                  fileCount,
                }),
            }),
          )
        }
        return unwrapResponse<ContestBatch>(
          http.post(
            `/contests/${contestId}/batches`,
            input.kind === 'fileId'
              ? { fileId: input.fileId }
              : { url: input.url, ...(input.name ? { name: input.name } : {}) },
            {
              params: { uploadId },
              signal: options?.signal,
              timeout: 0,
            },
          ),
        )
      },
    )
  },

  create: (payload: ContestCreateRequest) =>
    unwrapResponse<ContestRules>(http.post('/contests', payload)),

  update: (contestId: string, payload: ContestUpdateRequest) =>
    unwrapResponse<ContestRules>(http.patch(`/contests/${contestId}`, payload)),

  retract: (contestId: string, reason: string) =>
    unwrapResponse<unknown>(
      http.delete(`/contests/${contestId}`, { data: { reason } }),
    ).then(() => undefined),

  acl: (id: string) =>
    unwrapResponse<ContestACLRevision>(http.get(`/contests/${id}/acl`)),
  batchACL: (id: string, payload: ContestACLChange) =>
    unwrapResponse<ContestACLRevision>(
      http.post(`/contests/${id}/acl`, payload),
    ),
  aclHistory: (id: string, page = 1) =>
    unwrapResponse<{ items: ContestACLRevision[]; total: number }>(
      http.get(`/contests/${id}/history/acl`, { params: { page } }),
    ),
  aclHistoryDetail: (id: string, revision: string) =>
    unwrapResponse<ContestACLRevision>(
      http.get(`/contests/${id}/history/acl/${revision}`),
    ),
  configHistory: (id: string, page = 1) =>
    unwrapResponse<ContestConfigHistoryPage>(
      http.get(`/contests/${id}/history/config`, { params: { page } }),
    ),
  configHistoryDetail: (id: string, revision: string) =>
    unwrapResponse<ContestConfigRevision>(
      http.get(`/contests/${id}/history/config/${revision}`),
    ),
  restoreConfig: (
    id: string,
    revision: string,
    payload: { expectedRevision: number; reason: string },
  ) =>
    unwrapResponse<ContestConfigRevision>(
      http.post(`/contests/${id}/history/config/${revision}/restore`, payload),
    ),
  invitations: (id: string, page = 1) =>
    unwrapResponse<{ items: ContestInvitation[]; total: number }>(
      http.get(`/contests/${id}/invitations`, { params: { page } }),
    ),
  invitationHistory: (id: string, invitation: string, page = 1) =>
    unwrapResponse<{ items: ContestInvitationRevision[]; total: number }>(
      http.get(`/contests/${id}/invitations/${invitation}/history`, {
        params: { page },
      }),
    ),
  restoreInvitation: (
    id: string,
    invitation: string,
    payload: { revisionId: string; expectedRevision: number; reason: string },
  ) =>
    unwrapResponse<ContestInvitation>(
      http.post(`/contests/${id}/invitations/${invitation}/restore`, payload),
    ),
  createInvitation: (id: string, payload: ContestInvitationChange) =>
    unwrapResponse<ContestInvitation>(
      http.post(`/contests/${id}/invitations`, payload),
    ),
  updateInvitation: (
    id: string,
    invitation: string,
    payload: ContestInvitationChange,
  ) =>
    unwrapResponse<ContestInvitation>(
      http.patch(`/contests/${id}/invitations/${invitation}`, payload),
    ),
  invitation: (id: string) =>
    unwrapResponse<ContestInvitationPreview>(
      http.get(`/contests/invitations/${encodeURIComponent(id)}`),
    ),
  acceptInvitation: (id: string, password: string) =>
    unwrapResponse<{ contestId: string }>(
      http.post(`/contests/invitations/${encodeURIComponent(id)}/accept`, {
        password,
      }),
    ),

  /** 报名只记录参赛状态；提交时按当前 ACL 授权并自动报名。 */
  register: (
    contestId: string,
    payload: { withdrawn?: boolean; reason: string },
  ) =>
    unwrapResponse<{ registered: boolean }>(
      http.post(`/contests/${contestId}/register`, payload),
    ),

  /**
   * 赛制感知榜单（`GET /contests/{contestId}/scoreboard`）。
   * csp/noi 对普通参赛者赛中返回 403；具有比赛管理权限的调用者始终可见。
   */
  scoreboard: (contestId: string) =>
    unwrapResponse<Scoreboard>(http.get(`/contests/${contestId}/scoreboard`)),

  statistics: (contestId: string, params: { batchId?: string } = {}) =>
    unwrapResponse<ContestStatistics>(
      http.get(`/contests/${encodeURIComponent(contestId)}/statistics`, {
        params,
      }),
    ),

  /**
   * 比赛提交（openapi：`POST /contests/{contestId}/submit`）。
   * 已授权用户对关联私有题获得比赛内临时查看+提交权限；
   * 写请求由 http 层自动附带 X-Recaptcha-Token（v3）与 Idempotency-Key。
   */
  submit: (contestId: string, payload: ContestSubmitRequest) =>
    unwrapResponse<{ id: string }>(
      http.post(`/contests/${contestId}/submit`, payload),
    ),

  listVirtuals: (
    params: { status?: 'active' | 'all'; contestId?: string } = {},
  ) =>
    unwrapResponse<{ items: VirtualParticipation[] }>(
      http.get('/virtual-participations', { params }),
    ),

  createVirtual: (contestId: string, payload: { startsAt?: string } = {}) =>
    unwrapResponse<VirtualParticipation>(
      http.post(`/contests/${contestId}/virtual`, payload),
    ),

  virtualDetail: (contestId: string, virtualId: string) =>
    unwrapResponse<{ virtual: VirtualParticipation; contest: ContestRules }>(
      http.get(
        `/contests/${encodeURIComponent(contestId)}/virtual/${encodeURIComponent(virtualId)}`,
      ),
    ),

  updateVirtual: (
    contestId: string,
    virtualId: string,
    payload: { startsAt?: string; cancel?: boolean },
  ) =>
    unwrapResponse<VirtualParticipation>(
      http.patch(
        `/contests/${encodeURIComponent(contestId)}/virtual/${encodeURIComponent(virtualId)}`,
        payload,
      ),
    ),

  virtualProblem: (contestId: string, virtualId: string, label: string) =>
    unwrapResponse<{ problem: ProblemDetail }>(
      http.get(
        `/contests/${encodeURIComponent(contestId)}/virtual/${encodeURIComponent(virtualId)}/problems/${encodeURIComponent(label)}`,
      ),
    ),

  submitVirtual: (
    contestId: string,
    virtualId: string,
    payload: ContestSubmitRequest,
  ) =>
    unwrapResponse<{ id: string }>(
      http.post(
        `/contests/${encodeURIComponent(contestId)}/virtual/${encodeURIComponent(virtualId)}/submit`,
        payload,
      ),
    ),

  submitVirtualAnswers: (
    contestId: string,
    virtualId: string,
    metadata: { problemLabel: string },
    files: File[],
    options?: UploadTrackingOptions,
  ) => {
    const uploadId =
      options?.uploadId ?? (options?.onProgress ? createUploadId() : undefined)
    return withUploadProgressStream(
      uploadId,
      options?.onProgress,
      options?.signal,
      () =>
        unwrapResponse<{ id: string }>(
          http.post(
            `/contests/${encodeURIComponent(contestId)}/virtual/${encodeURIComponent(virtualId)}/submit`,
            answerForm(metadata, files),
            {
              headers: { 'Content-Type': undefined },
              params: uploadId ? { uploadId } : undefined,
              signal: options?.signal,
              timeout: 0,
              onUploadProgress: (event) =>
                options?.onProgress?.({
                  phase: 'uploading',
                  bytes: event.loaded,
                  totalBytes: event.total,
                  fileIndex: 1,
                  fileCount: 1,
                }),
            },
          ),
        ),
    )
  },

  virtualSubmissions: (
    contestId: string,
    virtualId: string,
    query: Pick<
      SubmissionListQuery,
      'page' | 'pageSize' | 'q' | 'user' | 'problemSlug'
    > = {},
  ) =>
    unwrapResponse<SubmissionPage>(
      http.get(
        `/contests/${encodeURIComponent(contestId)}/virtual/${encodeURIComponent(virtualId)}/submissions`,
        { params: query },
      ),
    ),

  virtualScoreboard: (contestId: string, virtualId: string) =>
    unwrapResponse<Scoreboard>(
      http.get(
        `/contests/${encodeURIComponent(contestId)}/virtual/${encodeURIComponent(virtualId)}/scoreboard`,
      ),
    ),
}
