import { http, unwrapResponse } from '../../shared/api/http'
import type { SubmissionPage, SubmissionListQuery } from './api'

/** Platform-wide submission listing; the API enforces active-admin access. */
export const adminSubmissionApi = {
  listPaged: (query: SubmissionListQuery = {}) =>
    unwrapResponse<SubmissionPage>(
      http.get('/admin/submissions', {
        params: query,
        paramsSerializer: { indexes: null },
      }),
    ),
}
