import { http } from '../../shared/api/http'
import type { Article } from './types'
export const articleApi = { list: () => http.get<Article[]>('/articles') }
