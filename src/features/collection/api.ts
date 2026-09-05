import { http } from '../../shared/api/http'
export const collectionApi = { list: () => http.get('/collections'), createFolder: (name: string) => http.post('/collections/folders', { name }), add: (item: unknown) => http.post('/collections/items', item), search: (q: string) => http.get('/collections/search', { params: { q } }) }
