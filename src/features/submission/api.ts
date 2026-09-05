import { http } from '../../shared/api/http'
import type { Submission } from './types'
export const submissionApi = { list: () => http.get<Submission[]>('/submissions'), detail: (id: string) => http.get<Submission>(`/submissions/${id}`), create: (problemId: string, code: string) => http.post<Submission>('/submissions', { problemId, code }) }
