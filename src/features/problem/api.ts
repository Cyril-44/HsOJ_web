import { http } from '../../shared/api/http'
import type { Problem } from './types'
export const problemApi = { list: () => http.get<Problem[]>('/problems'), detail: (slug: string) => http.get<Problem>(`/problems/${slug}`) }
