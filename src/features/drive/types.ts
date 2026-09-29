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
  /** 后端文件 UUID（下载用 fileId，节点操作用 id）。 */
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

export type DriveUploadRequest =
  | (import('../file/types').FileContent & {
      name?: string
      contentType?: string
      nodeId?: string
      url?: never
    })
  | {
      /** 外链导入：服务器从受支持的文件站拉取后存为节点/新版本。 */
      url: string
      name?: string
      contentType?: string
      nodeId?: string
      content?: never
      contentBase64?: never
    }
