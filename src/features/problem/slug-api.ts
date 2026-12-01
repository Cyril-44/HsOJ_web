import { http, unwrapResponse } from '../../shared/api/http'

export type ChangeProblemSlugRequest = {
  slug: string
  expectedProblemId: string
  confirmLinkLoss: true
  reason: string
}

export type ChangeProblemSlugResponse = {
  id: string
  previousSlug: string
  slug: string
}

export function changeProblemSlug(
  currentSlug: string,
  payload: ChangeProblemSlugRequest,
) {
  return unwrapResponse<ChangeProblemSlugResponse>(
    http.patch(`/problems/${encodeURIComponent(currentSlug)}/slug`, payload),
  )
}
