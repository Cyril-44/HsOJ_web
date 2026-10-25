import { fileApi, multipartJson } from '../file/api'
import {
  createIdempotencyKey,
  http,
  unwrapResponse,
} from '../../shared/api/http'

/** 题目文件空间 API（openapi /problems/{slug}/files）。 */
/** path 为相对路径（含目录，如 cases/1.in）——虚拟目录树。 */
export type ProblemFileEntry = {
  id: string
  path: string
  contentType: string
  size: number
  checksum: string
  createdAt: string
}

export type ProblemFileHistoryEntry = {
  id: string
  revision: number
  firstRevision: number
  action:
    'upload' | 'import' | 'extract' | 'move' | 'delete' | 'restore' | 'baseline'
  actorId: string
  actorName: string
  reason: string
  createdAt: string
  fileCount: number
  changeCount: number
  restoredFrom?: string
}
export type ProblemFileChange = {
  kind: 'add' | 'delete' | 'replace' | 'move'
  before?: { fileId: string; path: string; size: number }
  after?: { fileId: string; path: string; size: number }
}
export type ProblemFileHistoryDetail = {
  entry: ProblemFileHistoryEntry
  files: ProblemFileEntry[]
  changes: ProblemFileChange[]
}

async function uploadMultipart(
  slug: string,
  files: Array<{ file: File; dir: string }>,
  onProgress: (percent: number) => void = () => undefined,
  operationId = createIdempotencyKey(),
): Promise<ProblemFileEntry[]> {
  const form = new FormData()
  form.append('operationId', operationId)
  // 目录通过 path 字段传递（Go 端会剥掉 filename 的路径段）。
  let lastDir: string | null = null
  for (const { file, dir } of files) {
    if (dir !== lastDir) {
      form.append('path', dir)
      lastDir = dir
    }
    form.append('file', file, file.name.replace(/^.*\//, ''))
  }
  const result = await multipartJson<{ items: ProblemFileEntry[] }>(
    `/problems/${encodeURIComponent(slug)}/files`,
    form,
    onProgress,
    'problem_write',
  )
  return result.items
}

export const problemFilesApi = {
  list: (slug: string) =>
    unwrapResponse<{ items: ProblemFileEntry[] }>(
      http.get(`/problems/${encodeURIComponent(slug)}/files`),
    ),
  upload: uploadMultipart,
  history: (slug: string, before?: number) =>
    unwrapResponse<{
      items: ProblemFileHistoryEntry[]
      currentRevision: number
      nextCursor?: number
    }>(
      http.get(`/problems/${encodeURIComponent(slug)}/files/history`, {
        params: { before },
      }),
    ),
  historyDetail: (slug: string, operationId: string) =>
    unwrapResponse<ProblemFileHistoryDetail>(
      http.get(
        `/problems/${encodeURIComponent(slug)}/files/history/${operationId}`,
      ),
    ),
  restore: (
    slug: string,
    operationId: string,
    expectedRevision: number,
    reason: string,
  ) =>
    unwrapResponse<{ restored: boolean }>(
      http.post(
        `/problems/${encodeURIComponent(slug)}/files/history/${operationId}/restore`,
        { reason, expectedRevision },
      ),
    ),
  removeMany: (slug: string, fileIds: string[], reason: string) =>
    unwrapResponse<{ deleted: boolean; fileIds: string[]; count: number }>(
      http.post(`/problems/${encodeURIComponent(slug)}/files/delete-batch`, {
        fileIds,
        reason,
      }),
    ),
  remove: (slug: string, fileId: string) =>
    problemFilesApi.removeMany(slug, [fileId], '删除题目文件（保留历史）'),
  /** 一个文件或整个目录的移动，原子保存为一次操作。 */
  moveMany: (slug: string, moves: Array<{ fileId: string; path: string }>) =>
    unwrapResponse<{ moved: boolean }>(
      http.post(`/problems/${encodeURIComponent(slug)}/files/move-batch`, {
        moves,
      }),
    ),
  /** 链接导入：服务端拉取 URL 存进文件树的指定目录。 */
  importUrl: (slug: string, url: string, dir = '', name = '') =>
    unwrapResponse<{ items: ProblemFileEntry[] }>(
      http.post(
        `/problems/${encodeURIComponent(slug)}/files/import`,
        {
          url,
          dir,
          ...(name ? { name } : {}),
        },
        { timeout: 330_000 },
      ),
    ),
  /** 解压档到「档案所在目录/档名/」。 */
  extract: (slug: string, fileId: string) =>
    unwrapResponse<{ items: ProblemFileEntry[]; skipped: number }>(
      http.post(
        `/problems/${encodeURIComponent(slug)}/files/${fileId}/extract`,
      ),
    ),
  /** 元数据内容（小文件直接全文读取，供包格式识别）。 */
  text: async (slug: string, fileId: string) => {
    try {
      return await (await fileApi.blob(fileId, 'testdata')).text()
    } catch {
      return null
    }
  },
}
