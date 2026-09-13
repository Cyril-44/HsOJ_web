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
  upload: (payload: DriveUploadRequest) =>
    unwrapResponse<DriveNode>(http.post('/drives/me/nodes', payload)),

  /** 软删（列表里 deletedAt 非空，历史版本保留）。 */
  remove: (nodeId: string, reason: string) =>
    unwrapResponse<unknown>(
      http.delete(`/drives/me/nodes/${nodeId}`, { data: { reason } }),
    ).then(() => undefined),

  versions: (nodeId: string) =>
    unwrapResponse<{ items: DriveVersion[] }>(
      http.get(`/drives/me/nodes/${nodeId}/versions`),
    ),

  /** 恢复历史版本：产出新的版本号，历史永不被改写。 */
  restoreVersion: (nodeId: string, versionNo: number, reason: string) =>
    unwrapResponse<DriveNode>(
      http.post(
        `/drives/me/nodes/${nodeId}/versions/${versionNo}/restore`,
        { reason },
      ),
    ),

  /** 预签名下载指针（5 分钟有效）。 */
  downloadUrl: (fileId: string) =>
    unwrapResponse<{ url: string; expiresIn?: number }>(
      http.get(`/drives/me/files/${fileId}/download-url`),
    ),
}
