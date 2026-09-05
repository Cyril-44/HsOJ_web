import { http } from '../../shared/api/http'
export const personalProblemApi = { list: () => http.get('/personal/problems'), create: (payload: unknown) => http.post('/personal/problems', payload), update: (id: string, payload: unknown) => http.put(`/personal/problems/${id}`, payload), publish: (id: string) => http.post(`/personal/problems/${id}/publish`) }
