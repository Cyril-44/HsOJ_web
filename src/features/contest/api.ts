import { http } from '../../shared/api/http'
import type { Contest } from './types'
export const contestApi = { list: () => http.get<Contest[]>('/contests') }
