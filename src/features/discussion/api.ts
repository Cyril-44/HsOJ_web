import { http } from '../../shared/api/http'
import type { Discussion } from './types'
export const discussionApi = { list: () => http.get<Discussion[]>('/discussions') }
