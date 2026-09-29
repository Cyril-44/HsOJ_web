import { i18n } from '../../shared/i18n'
import { assertFileContent, fileJson, fileApi } from '../file/api'
import { http, unwrapResponse } from '../../shared/api/http'
import type {
  Drive,
  DriveNode,
  DriveUploadRequest,
  DriveVersion,
} from './types'

/** 个人云盘 API（openapi /drives/me，字节存 MinIO、库内仅 fileId）。 */
export const driveApi = {
  drive: () => unwrapResponse<Drive>(http.get('/drives/me')),

  nodes: () =>
    unwrapResponse<{ items: DriveNode[] }>(http.get('/drives/me/nodes')),

  /** 上传新文件；带 nodeId 时上传该文件的新版本（不可变历史）。 */
  upload: (payload: DriveUploadRequest) => {
    const viaUrl = 'url' in payload && Boolean(payload.url)
    if (!viaUrl) assertFileContent(payload)
    // 外链导入可省名：后端用服务商返回的文件名兜底。
    if (!viaUrl && !payload.nodeId && !payload.name?.trim())
      throw new Error(i18n.global.t('files.uploadMissingName'))
    return fileJson<DriveNode>('/drives/me/nodes', { method: 'POST', payload, action: 'file_write' })
  },

  /** 软删（列表里 deletedAt 非空，历史版本保留）。 */
  remove: (nodeId: string, reason: string) => fileJson<unknown>(`/drives/me/nodes/${encodeURIComponent(nodeId)}`, { method: 'DELETE', action: 'file_write', payload: { reason } }).then(() => undefined),

  versions: (nodeId: string) =>
    unwrapResponse<{ items: DriveVersion[] }>(
      http.get(`/drives/me/nodes/${nodeId}/versions`),
    ),

  /** 恢复历史版本：产出新的版本号，历史永不被改写。 */
  restoreVersion: (nodeId: string, versionNo: number, reason: string) => fileJson<DriveNode>(`/drives/me/nodes/${encodeURIComponent(nodeId)}/versions/${versionNo}/restore`, { method: 'POST', action: 'file_write', payload: { reason } }),

  downloadUrl: (fileId: string) => fileApi.pointer(fileId, 'userdata'),
}
