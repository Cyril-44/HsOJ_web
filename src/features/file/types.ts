export type FileCategory = 'testdata' | 'assets' | 'userdata'
export type FileContent =
  | { content: string; contentBase64?: never }
  | { contentBase64: string; content?: never }
export type FileUpload = FileContent & { contentType?: string } & (
    | { category: 'testdata'; problemSlug: string }
    | { category: 'assets'; problemSlug?: never }
  )
/** 外链导入（POST /files/import）：链接交由服务端拉取转存。 */
export type FileImport = {
  url: string
  name?: string
  contentType?: string
} & (
    | { category: 'testdata'; problemSlug: string }
    | { category: 'assets'; problemSlug?: never }
  )
export type StoredFile = {
  id: string
  category: FileCategory
  ownerId: string
  problemSlug?: string
  objectKey: string
  contentType: string
  checksum: string
  size: number
  createdAt: string
}
export type FileDownload = {
  fileId: string
  category: FileCategory
  url: string
  expiresIn: 0
}
export type PolicyRevision = {
  revisionNo: number
  allowed: boolean
  changedBy: string
  reason: string
  createdAt: string
}
export type DownloadPolicy = {
  fileId: string
  allowed: boolean
  revisions: PolicyRevision[]
}
