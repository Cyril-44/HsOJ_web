import { http } from '../../shared/api/http'
import type { ChatMessage } from './types'
export const chatApi = { list: () => http.get<ChatMessage[]>('/chat/messages') }
