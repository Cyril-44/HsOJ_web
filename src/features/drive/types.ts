/** 个人云盘（openapi /drives/me 契约）。 */
export type Drive = {
  id: string
  ownerId: string
  name: string
  createdAt?: string
}

export type DriveNode = {
  id: string
  driveId: string
  name: string
  /** MinIO 对象 UUID（数据库只存这个 id）。 */
  fileId: string
  version: number
  size: number
  /** 软删标记：非空表示已删除（历史保留）。 */
  deletedAt?: string | null
  updatedAt?: string
}

export type DriveVersion = {
  versionNo: number
  fileId: string
  size: number
  checksum?: string
  createdAt: string
}

export type DriveUploadRequest = {
  name: string
  contentType?: string
  /** UTF-8 文本内容（存 MinIO）。 */
  content: string
  /** 给定时上传该节点的新版本而非新建。 */
  nodeId?: string
}
