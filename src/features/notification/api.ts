import { http } from '../../shared/api/http'
export const notificationApi = { list: () => http.get('/notifications') }
