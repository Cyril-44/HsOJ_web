import { isAxiosError } from 'axios'
import {
  apiBaseUrl,
  createIdempotencyKey,
  getValidAccessToken,
  refreshAccessToken,
} from '../../shared/api/http'
import { sameAuthSession } from '../../shared/auth/token'
import { apiErrorMessageKey } from '../../shared/api/error-codes'
import { recaptchaHeaders } from '../../shared/api/recaptcha'
import { ensureRecaptchaV3Token } from '../../shared/domain/useRecaptcha'
import { recaptchaPolicy } from '../../shared/domain/recaptcha-policy'
import { i18n } from '../../shared/i18n'
import {
  createResourceUrl,
  registerFileRequest,
  releaseResourceUrl,
  resourceGeneration,
} from '../../shared/files/resources'
import type {
  FileCategory,
  FileDownload,
  FileImport,
  FileUpload,
  StoredFile,
} from './types'

export {
  MAX_UPLOAD_JSON_BYTES,
  binaryContent,
  assertFileContent,
  assertUploadSize,
} from '../../shared/files/payload'
import { assertUploadSize, assertFileContent } from '../../shared/files/payload'

export class FileRequestError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message)
  }
}
function sessionToken() {
  const token = localStorage.getItem('oj.accessToken')
  if (!token)
    throw new FileRequestError(
      401,
      'unauthorized',
      i18n.global.t('files.loginRequired'),
    )
  return token
}

async function fileAccessToken(rejectedToken?: string) {
  const previous = sessionToken()
  try {
    const token = rejectedToken
      ? await refreshAccessToken(rejectedToken)
      : await getValidAccessToken()
    if (!token || !sameAuthSession(previous, token))
      throw new FileRequestError(
        401,
        'session_changed',
        i18n.global.t('files.loginRequired'),
      )
    return token
  } catch (error) {
    if (isAxiosError(error) && error.response?.status === 401)
      throw new FileRequestError(
        401,
        'unauthorized',
        i18n.global.t('files.loginRequired'),
      )
    throw error
  }
}

/** File requests renew auth silently and never follow redirects or use anonymous fallbacks. */
export async function fileRequest(
  path: string,
  options: {
    method?: string
    payload?: unknown
    /** 缺省由集中验证码策略表按 path+method 推导；下载端点因类别不明
     * 由调用方显式传入（assets 传 null 跳过，其余 file_download）。 */
    action?: string | null
    /** 外链导入等慢请求需要放宽超时（默认 30s）。 */
    timeoutMs?: number
  } = {},
): Promise<Response> {
  const generation = resourceGeneration.value
  let token = await fileAccessToken()
  const body =
    options.payload === undefined ? undefined : JSON.stringify(options.payload)
  if (body !== undefined) assertUploadSize(options.payload)
  const headers: Record<string, string> = { Authorization: `Bearer ${token}` }
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json'
    headers['Idempotency-Key'] = createIdempotencyKey()
  }
  const controller = new AbortController()
  const unregister = registerFileRequest(controller)
  const timeout = setTimeout(
    () => controller.abort(),
    options.timeoutMs ?? 30000,
  )
  const checkSession = () => {
    if (
      generation !== resourceGeneration.value ||
      !sameAuthSession(token, localStorage.getItem('oj.accessToken'))
    )
      throw new FileRequestError(
        401,
        'session_changed',
        i18n.global.t('files.loginRequired'),
      )
  }
  // null 表示调用方明确豁免（assets）；undefined 才按策略表推导。
  const action =
    options.action !== undefined
      ? options.action
      : recaptchaPolicy(path, options.method ?? 'GET')
  try {
    let authRetried = false
    let captchaRetried = false
    for (;;) {
      if (action) {
        Object.assign(headers, await recaptchaHeaders(action, captchaRetried))
      }
      checkSession()
      const response = await fetch(`${apiBaseUrl}${path}`, {
        method: options.method ?? 'GET',
        headers,
        body,
        signal: controller.signal,
        cache: 'no-store',
        credentials: 'include',
        redirect: 'error',
      })
      checkSession()
      if (response.ok) {
        const bytes = await response.arrayBuffer()
        checkSession()
        return new Response(response.status === 204 ? null : bytes, {
          status: response.status,
          headers: response.headers,
        })
      }
      const payload = (await response.json().catch(() => ({}))) as {
        error?: { code?: string; message?: string }
      }
      const code = payload.error?.code ?? ''
      if (response.status === 401 && !authRetried) {
        authRetried = true
        token = await fileAccessToken(token)
        headers.Authorization = `Bearer ${token}`
        continue
      }
      // Only explicit CAPTCHA failures are retried, once, with the same JSON and idempotency key.
      if (
        !captchaRetried &&
        action &&
        ((response.status === 403 &&
          ['recaptcha_failed', 'recaptcha_required'].includes(code)) ||
          (response.status === 503 && code === 'recaptcha_unavailable'))
      ) {
        captchaRetried = true
        continue
      }
      const keys: Record<number, string> = {
        401: 'loginRequired',
        403: 'forbidden',
        404: 'notFound',
        503: 'unavailable',
      }
      // 无通用状态文案的错误码（如 import_*、draft_conflict）优先走错误码
      // 目录的本地化文案；import_too_large 的 details.limit 已含在文案语义里。
      const catalogKey =
        keys[response.status] === undefined ? apiErrorMessageKey(code) : null
      throw new FileRequestError(
        response.status,
        code,
        catalogKey
          ? i18n.global.t(catalogKey)
          : i18n.global.t(
              `files.${['recaptcha_failed', 'recaptcha_required'].includes(code) ? 'captchaFailed' : (keys[response.status] ?? 'requestFailed')}`,
            ),
      )
    }
  } finally {
    clearTimeout(timeout)
    unregister()
  }
}
export async function fileJson<T>(
  path: string,
  options: Parameters<typeof fileRequest>[1] = {},
): Promise<T> {
  const response = await fileRequest(path, options)
  return ((await response.json()) as { data: T }).data
}
function readErrorCode(body: string): string {
  try {
    return (JSON.parse(body) as { error?: { code?: string } }).error?.code ?? ''
  } catch {
    return ''
  }
}
function idPath(id: string) {
  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)
  )
    throw new Error(i18n.global.t('files.invalidId'))
  return `/files/${id}`
}
export type DownloadEntry = { name: string } & (
  { fileId: string; text?: never } | { text: string; fileId?: never }
)
export const fileApi = {
  async batch(entries: DownloadEntry[]): Promise<Blob> {
    const response = await fileRequest('/files/download-batch', {
      method: 'POST',
      payload: { entries },
      action: 'file_download',
      timeoutMs: 120_000,
    })
    return response.blob()
  },
  upload(payload: FileUpload) {
    assertFileContent(payload)
    if (payload.category === 'testdata' && !payload.problemSlug.trim())
      throw new Error(i18n.global.t('files.problemRequired'))
    // assets 上传后端免验证码：与后端豁免对齐，省一次 v3 execute。
    return fileJson<StoredFile>('/files', {
      method: 'POST',
      payload,
      action: payload.category === 'assets' ? null : undefined,
    })
  },
  /**
   * 流式直传（POST /files/upload multipart）：同源请求没有 CORS 问题，
   * 突破 JSON base64 的 2 MiB 上限（服务端 200 MiB）。带真实上传进度；
   * 幂等缓存不适用于大 body，不发送 Idempotency-Key。
   */
  async uploadMultipart(
    payload: {
      file: File
      name?: string
      contentType?: string
    } & (
      | { category: 'testdata'; problemSlug: string }
      | { category: 'assets'; problemSlug?: never }
    ),
    onProgress: (percent: number) => void = () => undefined,
  ): Promise<StoredFile> {
    if (payload.category === 'testdata' && !payload.problemSlug?.trim())
      return Promise.reject(
        new FileRequestError(
          400,
          'invalid_input',
          i18n.global.t('files.problemRequired'),
        ),
      )
    const generation = resourceGeneration.value
    let token = await fileAccessToken()
    const action =
      payload.category === 'assets'
        ? null
        : recaptchaPolicy('/files/upload', 'POST')
    const send = (captchaToken: string | null) =>
      new Promise<{ status: number; code: string; body: string }>(
        (resolve, reject) => {
          const form = new FormData()
          form.append('category', payload.category)
          if (payload.category === 'testdata')
            form.append('problemSlug', payload.problemSlug)
          if (payload.name) form.append('name', payload.name)
          if (payload.contentType)
            form.append('contentType', payload.contentType)
          form.append('file', payload.file, payload.file.name)
          const xhr = new XMLHttpRequest()
          xhr.open('POST', `${apiBaseUrl}/files/upload`)
          xhr.withCredentials = true
          xhr.timeout = 600_000
          xhr.setRequestHeader('Authorization', `Bearer ${token}`)
          if (captchaToken)
            xhr.setRequestHeader('X-Recaptcha-Token', captchaToken)
          xhr.upload.onprogress = (event) => {
            if (event.lengthComputable)
              onProgress(Math.round((event.loaded / event.total) * 100))
          }
          xhr.onload = () =>
            resolve({
              status: xhr.status,
              code: readErrorCode(xhr.responseText),
              body: xhr.responseText,
            })
          xhr.onerror = () =>
            reject(
              new FileRequestError(
                0,
                'network',
                i18n.global.t('errors.network'),
              ),
            )
          xhr.ontimeout = () =>
            reject(
              new FileRequestError(
                0,
                'timeout',
                i18n.global.t('errors.network'),
              ),
            )
          xhr.send(form)
        },
      )
    const run = async () => {
      let captchaToken: string | null = null
      let authRetried = false
      let captchaRetried = false
      if (action) captchaToken = await ensureRecaptchaV3Token(action)
      for (;;) {
        if (
          generation !== resourceGeneration.value ||
          !sameAuthSession(token, localStorage.getItem('oj.accessToken'))
        )
          throw new FileRequestError(
            401,
            'session_changed',
            i18n.global.t('files.loginRequired'),
          )
        const response = await send(captchaToken)
        if (
          generation !== resourceGeneration.value ||
          !sameAuthSession(token, localStorage.getItem('oj.accessToken'))
        )
          throw new FileRequestError(
            401,
            'session_changed',
            i18n.global.t('files.loginRequired'),
          )
        if (response.status >= 200 && response.status < 300) {
          const parsed = JSON.parse(response.body) as { data: StoredFile }
          return parsed.data
        }
        if (
          !captchaRetried &&
          action &&
          ((response.status === 403 &&
            ['recaptcha_failed', 'recaptcha_required'].includes(
              response.code,
            )) ||
            (response.status === 503 &&
              response.code === 'recaptcha_unavailable'))
        ) {
          captchaRetried = true
          captchaToken = await ensureRecaptchaV3Token(action)
          continue
        }
        if (response.status === 401 && !authRetried) {
          authRetried = true
          token = await fileAccessToken(token)
          captchaToken = action ? await ensureRecaptchaV3Token(action) : null
          continue
        }
        const key =
          apiErrorMessageKey(response.code) ??
          `files.${response.status === 403 ? 'forbidden' : response.status === 404 ? 'notFound' : 'requestFailed'}`
        throw new FileRequestError(
          response.status,
          response.code,
          i18n.global.t(key) as string,
        )
      }
    }
    return run()
  },
  /**
   * 外链导入：同步转存大文件可能耗时数十秒，超时放宽到 120s；
   * 一次性链接（file.io）失败后不可重试同一链接，应让用户重新生成。
   */
  async importFile(payload: FileImport) {
    if (!isValidImportUrl(payload.url))
      throw new FileRequestError(
        400,
        'import_invalid_url',
        i18n.global.t('fileImport.invalidUrl'),
      )
    return fileJson<StoredFile>('/files/import', {
      method: 'POST',
      payload,
      action: payload.category === 'assets' ? null : undefined,
      timeoutMs: 120_000,
    })
  },
  pointer: (id: string, category?: FileCategory) =>
    fileJson<FileDownload>(`${idPath(id)}/download-url`, {
      action: null,
    }),
  async blob(id: string, category?: FileCategory) {
    const token = sessionToken()
    const generation = resourceGeneration.value
    const response = await fileRequest(`${idPath(id)}/raw`, {
      action: category === 'assets' ? null : 'file_download',
    })
    const blob = await response.blob()
    if (
      generation !== resourceGeneration.value ||
      !sameAuthSession(token, localStorage.getItem('oj.accessToken'))
    )
      throw new Error(i18n.global.t('files.loginRequired'))
    return blob
  },
}
export async function downloadFile(
  id: string,
  name: string,
  category?: FileCategory,
) {
  const blob = await fileApi.blob(id, category)
  const url = createResourceUrl(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = name || id
  document.body.append(anchor)
  anchor.click()
  anchor.remove()
  setTimeout(() => releaseResourceUrl(url), 1000)
}
export function isRasterImage(blob: Blob) {
  return [
    'image/png',
    'image/jpeg',
    'image/gif',
    'image/webp',
    'image/avif',
    'image/bmp',
  ].includes(blob.type.toLowerCase().split(';')[0])
}

/**
 * 外链导入的前端预检白名单（仅 UX 优化；权威校验在后端，未收录域名以
 * 后端 import_invalid_url 为准）。pixeldrain 分享页链接合法（后端解析直链）。
 */
const IMPORT_URL_HOSTS = [
  '0x0.st',
  'pixeldrain.com',
  'file.io',
  's.ee',
  'tmpfile.link',
  'tfdl.net',
]
export function isValidImportUrl(url: string): boolean {
  try {
    const parsed = new URL(url.trim())
    if (parsed.protocol !== 'https:') return false
    const host = parsed.hostname.toLowerCase()
    return IMPORT_URL_HOSTS.some(
      (allowed) => host === allowed || host.endsWith(`.${allowed}`),
    )
  } catch {
    return false
  }
}
