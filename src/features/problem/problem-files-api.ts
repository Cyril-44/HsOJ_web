import { http, unwrapResponse, getApiErrorMessage } from '../../shared/api/http'
import { ensureRecaptchaV3Token } from '../../shared/domain/useRecaptcha'
import { recaptchaPolicy } from '../../shared/domain/recaptcha-policy'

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

async function uploadMultipart(
  slug: string,
  files: Array<{ file: File; dir: string }>,
  onProgress: (percent: number) => void = () => undefined,
): Promise<ProblemFileEntry[]> {
  const token = localStorage.getItem('oj.accessToken')
  const form = new FormData()
  // 目录通过 path 字段传递（Go 端会剥掉 filename 的路径段）。
  let lastDir: string | null = null
  for (const { file, dir } of files) {
    if (dir !== lastDir) {
      form.append('path', dir)
      lastDir = dir
    }
    form.append('file', file, file.name.replace(/^.*\//, ''))
  }
  // action 由集中策略表推导（problem_write）；获取失败不阻断（后端给出精确错误）。
  const action = recaptchaPolicy(`/problems/${slug}/files`, 'POST')
  let captcha = ''
  try {
    captcha = (await ensureRecaptchaV3Token(action ?? 'problem_write')) ?? ''
  } catch {
    captcha = ''
  }
  return new Promise<ProblemFileEntry[]>((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open('POST', `/api/problems/${encodeURIComponent(slug)}/files`)
    xhr.timeout = 600_000
    if (token) xhr.setRequestHeader('Authorization', `Bearer ${token}`)
    if (captcha) xhr.setRequestHeader('X-Recaptcha-Token', captcha)
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable)
        onProgress(Math.round((event.loaded / event.total) * 100))
    }
    xhr.onload = () => {
      try {
        const parsed = JSON.parse(xhr.responseText) as {
          data?: { items: ProblemFileEntry[] }
          error?: { message?: string }
        }
        if (xhr.status >= 200 && xhr.status < 300)
          resolve(parsed.data?.items ?? [])
        else reject(new Error(parsed.error?.message ?? `HTTP ${xhr.status}`))
      } catch {
        reject(new Error(`HTTP ${xhr.status}`))
      }
    }
    xhr.onerror = () => reject(new Error(getApiErrorMessage(null)))
    xhr.ontimeout = () => reject(new Error(getApiErrorMessage(null)))
    xhr.send(form)
  })
}

export const problemFilesApi = {
  list: (slug: string) =>
    unwrapResponse<{ items: ProblemFileEntry[] }>(
      http.get(`/problems/${encodeURIComponent(slug)}/files`),
    ),
  upload: uploadMultipart,
  remove: (slug: string, fileId: string) =>
    unwrapResponse<{ deleted: boolean }>(
      http.delete(`/problems/${encodeURIComponent(slug)}/files/${fileId}`),
    ),
  /** 重命名/移动（虚拟目录：path 即位置）。 */
  move: (slug: string, fileId: string, path: string) =>
    unwrapResponse<ProblemFileEntry>(
      http.patch(`/problems/${encodeURIComponent(slug)}/files/${fileId}`, {
        path,
      }),
    ),
  /** 链接导入：服务端拉取 URL 存进文件树的指定目录。 */
  importUrl: (slug: string, url: string, dir = '', name = '') =>
    unwrapResponse<{ items: ProblemFileEntry[] }>(
      http.post(`/problems/${encodeURIComponent(slug)}/files/import`, {
        url,
        dir,
        ...(name ? { name } : {}),
      }),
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
    const token = localStorage.getItem('oj.accessToken')
    const response = await fetch(
      `/api/files/${fileId}/raw`,
      {
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
        credentials: 'include',
      },
    )
    if (!response.ok) return null
    return response.text()
  },
}
