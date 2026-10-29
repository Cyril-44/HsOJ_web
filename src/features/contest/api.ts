import type { SubmissionListQuery, SubmissionPage } from '../submission/api'
import type { ProblemDetail } from '../problem/types'
import { answerForm } from '../submission/answer-files'
import { http, unwrapResponse } from '../../shared/api/http'
import type {
  ContestCreateRequest,
  ContestListQuery,
  ContestListResult,
  ContestRules,
  ContestSubmitRequest,
  ContestUpdateRequest,
  Scoreboard,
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
  ) =>
    unwrapResponse<{ id: string }>(
      http.post(`/contests/${contestId}/submit`, answerForm(metadata, files), {
        headers: { 'Content-Type': undefined },
        timeout: 0,
      }),
    ),
  problem: (contestId: string, label: string) =>
    unwrapResponse<{ problem: ProblemDetail }>(
      http.get(`/contests/${contestId}/problems/${encodeURIComponent(label)}`),
    ),
  /** 比赛列表（域感知：domainId 过滤，`0` 为根域）。 */
  list: (query: ContestListQuery = {}) =>
    unwrapResponse<ContestListResult>(http.get('/contests', { params: query })),

  detail: (contestId: string) =>
    unwrapResponse<ContestRules>(http.get(`/contests/${contestId}`)),

  create: (payload: ContestCreateRequest) =>
    unwrapResponse<ContestRules>(http.post('/contests', payload)),

  update: (contestId: string, payload: ContestUpdateRequest) =>
    unwrapResponse<ContestRules>(http.patch(`/contests/${contestId}`, payload)),

  retract: (contestId: string, reason: string) =>
    unwrapResponse<unknown>(
      http.delete(`/contests/${contestId}`, { data: { reason } }),
    ).then(() => undefined),

  /** 平台管理员：域内比赛与全站可见之间切换。 */
  expose: (contestId: string, payload: { exposed: boolean; reason: string }) =>
    unwrapResponse<ContestRules>(
      http.post(`/contests/${contestId}/expose`, payload),
    ),

  /** 报名 / 退出报名（participation != open 时提交前需要报名）。 */
  register: (
    contestId: string,
    payload: { withdrawn?: boolean; reason: string },
  ) =>
    unwrapResponse<{ registered: boolean }>(
      http.post(`/contests/${contestId}/register`, payload),
    ),

  /**
   * 赛制感知榜单（openapi：`GET /domains/{domainId}/contests/{contestId}/scoreboard`）。
   * csp/noi 进行中会返回 403 scoreboard_hidden，由调用方按赛制策略降级展示。
   */
  scoreboard: (domainId: string, contestId: string) =>
    unwrapResponse<Scoreboard>(
      http.get(`/domains/${domainId}/contests/${contestId}/scoreboard`),
    ),

  /**
   * 比赛提交（openapi：`POST /contests/{contestId}/submit`）。
   * 已报名用户对私有题获得比赛内临时查看+提交权限；
   * 写请求由 http 层自动附带 X-Recaptcha-Token（v3）与 Idempotency-Key。
   */
  submit: (contestId: string, payload: ContestSubmitRequest) =>
    unwrapResponse<{ id: string }>(
      http.post(`/contests/${contestId}/submit`, payload),
    ),
}
