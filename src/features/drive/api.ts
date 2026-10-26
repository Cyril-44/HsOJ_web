import { i18n } from '../../shared/i18n'
import {
  assertFileContent,
  fileJson,
  fileApi,
  isValidImportUrl,
  multipartJson,
} from '../file/api'
import { IMPORT_MAX_BYTES } from '../file/import-hosts'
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

  nodes: (
    query: { page?: number; pageSize?: number; showDeleted?: boolean } = {},
  ) =>
    unwrapResponse<{
      items: DriveNode[]
      total: number
      page: number
      pageSize: number
    }>(http.get('/drives/me/nodes', { params: query })),

  /** 上传新文件；带 nodeId 时上传该文件的新版本（不可变历史）。 */
  upload: (payload: DriveUploadRequest) => {
    const viaUrl = 'url' in payload && Boolean(payload.url)
    if (viaUrl && !isValidImportUrl(payload.url!))
      throw new Error(i18n.global.t('fileImport.invalidUrl'))
    if (!viaUrl) assertFileContent(payload)
    // 外链导入可省名：后端用服务商返回的文件名兜底。
    if (!viaUrl && !payload.nodeId && !payload.name?.trim())
      throw new Error(i18n.global.t('files.uploadMissingName'))
    return fileJson<DriveNode>('/drives/me/nodes', {
      method: 'POST',
      payload,
      action: 'file_write',
      timeoutMs: viaUrl ? 330000 : undefined,
    })
  },

  /** 二进制直传，不做 base64 编码；与文本/链接使用同一个版本入口。 */
  uploadMultipart: (
    payload: { file: File; name?: string; nodeId?: string },
    onProgress?: (percent: number) => void,
  ) => {
    if (payload.file.size > IMPORT_MAX_BYTES)
      throw new Error(i18n.global.t('fileImport.tooLarge'))
    const form = new FormData()
    if (payload.nodeId) form.append('nodeId', payload.nodeId)
    form.append('name', payload.name?.trim() || payload.file.name)
    form.append('file', payload.file)
    return multipartJson<DriveNode>(
      '/drives/me/nodes',
      form,
      onProgress,
      'file_write',
    )
  },

  /** 软删（列表里 deletedAt 非空，历史版本保留）。 */
  removeMany: (nodeIds: string[], reason: string) =>
    fileJson<{ deleted: boolean; nodeIds: string[]; count: number }>(
      '/drives/me/nodes/delete-batch',
      { method: 'POST', action: 'file_write', payload: { nodeIds, reason } },
    ),
  remove: (nodeId: string, reason: string) =>
    driveApi.removeMany([nodeId], reason).then(() => undefined),

  versions: (nodeId: string) =>
    unwrapResponse<{ items: DriveVersion[] }>(
      http.get(`/drives/me/nodes/${nodeId}/versions`),
    ),

  /** 恢复历史版本：产出新的版本号，历史永不被改写。 */
  restoreVersion: (nodeId: string, versionNo: number, reason: string) =>
    fileJson<DriveNode>(
      `/drives/me/nodes/${encodeURIComponent(nodeId)}/versions/${versionNo}/restore`,
      { method: 'POST', action: 'file_write', payload: { reason } },
    ),

  downloadUrl: (fileId: string) => fileApi.pointer(fileId),
}
