import { fileApi } from '../file/api'
import {
  http,
  unwrapResponse,
  getApiErrorMessage,
  getValidAccessToken,
  refreshAccessToken,
  apiBaseUrl,
} from '../../shared/api/http'
import { ensureRecaptchaV3Token } from '../../shared/domain/useRecaptcha'
import { sameAuthSession } from '../../shared/auth/token'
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
  deleted?: boolean
}

async function uploadMultipart(
  slug: string,
  files: Array<{ file: File; dir: string }>,
  onProgress: (percent: number) => void = () => undefined,
): Promise<ProblemFileEntry[]> {
  let token = await getValidAccessToken()
  const initialSession = token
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
  const action = recaptchaPolicy(`/problems/${slug}/files`, 'POST')
  let authRetried = false
  let captchaRetried = false
  const send = async (): Promise<ProblemFileEntry[]> => {
    const captcha = action ? await ensureRecaptchaV3Token(action) : null
    if (
      !sameAuthSession(initialSession, localStorage.getItem('oj.accessToken'))
    )
      throw new Error('Login session changed')
    return new Promise<ProblemFileEntry[]>((resolve, reject) => {
      const xhr = new XMLHttpRequest()
      xhr.open(
        'POST',
        `${apiBaseUrl}/problems/${encodeURIComponent(slug)}/files`,
      )
      xhr.withCredentials = true
      xhr.timeout = 600_000
      if (token) xhr.setRequestHeader('Authorization', `Bearer ${token}`)
      if (captcha) xhr.setRequestHeader('X-Recaptcha-Token', captcha)
      xhr.upload.onprogress = (event) => {
        if (event.lengthComputable)
          onProgress(Math.round((event.loaded / event.total) * 100))
      }
      xhr.onload = async () => {
        if (
          !sameAuthSession(
            initialSession,
            localStorage.getItem('oj.accessToken'),
          )
        ) {
          reject(new Error('Login session changed'))
          return
        }
        try {
          const parsed = JSON.parse(xhr.responseText) as {
            data?: { items: ProblemFileEntry[] }
            error?: { message?: string; code?: string }
          }
          if (xhr.status >= 200 && xhr.status < 300)
            resolve(parsed.data?.items ?? [])
          else if (xhr.status === 401 && !authRetried) {
            authRetried = true
            token = await refreshAccessToken(token ?? undefined)
            resolve(await send())
          } else if (
            xhr.status === 403 &&
            !captchaRetried &&
            ['recaptcha_required', 'recaptcha_failed'].includes(
              parsed.error?.code ?? '',
            )
          ) {
            captchaRetried = true
            resolve(await send())
          } else
            reject(new Error(parsed.error?.message ?? `HTTP ${xhr.status}`))
        } catch (error) {
          reject(
            error instanceof Error ? error : new Error(`HTTP ${xhr.status}`),
          )
        }
      }
      xhr.onerror = () => reject(new Error(getApiErrorMessage(null)))
      xhr.ontimeout = () => reject(new Error(getApiErrorMessage(null)))
      xhr.send(form)
    })
  }
  return send()
}

export const problemFilesApi = {
  list: (slug: string) =>
    unwrapResponse<{ items: ProblemFileEntry[] }>(
      http.get(`/problems/${encodeURIComponent(slug)}/files`),
    ),
  upload: uploadMultipart,
  history: (slug: string) =>
    unwrapResponse<{ items: ProblemFileEntry[] }>(
      http.get(`/problems/${encodeURIComponent(slug)}/files/history`),
    ),
  metadataHistory: (slug: string, id: string) =>
    unwrapResponse<{
      items: Array<{
        revision: number
        path: string
        hidden: boolean
        occurredAt: string
      }>
    }>(http.get(`/problems/${encodeURIComponent(slug)}/files/${id}/history`)),
  restore: (slug: string, id: string, reason: string, revision?: number) =>
    unwrapResponse<ProblemFileEntry>(
      http.post(`/problems/${encodeURIComponent(slug)}/files/${id}/restore`, {
        reason,
        revision,
      }),
    ),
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
    try {
      return await (await fileApi.blob(fileId, 'testdata')).text()
    } catch {
      return null
    }
  },
}
