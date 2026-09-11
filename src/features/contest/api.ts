import { http, unwrapResponse } from '../../shared/api/http'
import type { Contest, ContestSubmitRequest, Scoreboard } from './types'

export const contestApi = {
  list: () => unwrapResponse<{ items: Contest[] }>(http.get('/contests')),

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
    unwrapResponse<unknown>(http.post(`/contests/${contestId}/submit`, payload)),
}
