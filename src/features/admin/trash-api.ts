import { http, unwrapResponse } from '../../shared/api/http'

export type TrashType =
  'problems' | 'contests' | 'discussions' | 'blogs' | 'pastes'

export type TrashEntry = {
  type: TrashType
  id: string
  title: string
  deletedAt: string
  deletedBy?: string
  reason?: string
  version?: number
}

export type TrashPage = {
  items: TrashEntry[]
  total: number
  page: number
  pageSize: number
}

export const adminTrashApi = {
  list: (params: {
    type: TrashType
    q?: string
    page?: number
    pageSize?: number
  }) => unwrapResponse<TrashPage>(http.get('/admin/trash', { params })),
  restore: (
    type: TrashType,
    id: string,
    payload: { reason: string; expectedVersion?: number },
  ) =>
    unwrapResponse<{ restored: true }>(
      http.post(
        `/admin/trash/${type}/${encodeURIComponent(id)}/restore`,
        payload,
      ),
    ),
}
