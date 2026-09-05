import { http } from '../../shared/api/http'
import type { DriveFile } from './types'
export const driveApi = {
  list: (folderId?: string) => http.get<DriveFile[]>('/workspaces/personal/drive', { params: { folderId } }),
  createFolder: (name: string) => http.post('/workspaces/personal/drive/folders', { name }),
  uploadUrl: (name: string, size: number) => http.post<{ url: string }>('/files/upload-url', { name, size }),
  downloadUrl: (id: string) => http.get<{ url: string }>(`/files/${id}/download-url`),
  delete: (id: string) => http.delete(`/files/${id}`),
}
