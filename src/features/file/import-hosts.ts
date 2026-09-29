/**
 * 免费文件站的浏览器直传适配器：用户选文件 → 网页直接上传到文件站 →
 * 拿到链接交给后端 /files/import 转存。各家 API 形态不同，响应解析用
 * “递归找第一个 https URL”做防御（pixeldrain 例外，按 {id} 拼分享页）。
 * 跨域（CORS）是否放行只有运行时才知道：直传失败时上层给出明确文案，
 * 引导用户换服务商或改用手动粘贴链接。
 */
export type ImportHostId =
  | 'paste'
  | 'pixeldrain'
  | 'fileio'
  | 'tmpfile'
  | 'see'
  | '0x0'
/**
 * 上传方式：直接上传走同源 POST /files/upload（无 CORS、流式、≤200MiB）；
 * Pixeldrain 浏览器直传文件站（省站内带宽）；其余服务商的网页上传 +
 * 手动粘贴（file.io/tmpfile.link 的上传响应没有 Access-Control-Allow-Origin，
 * 浏览器读不到返回的链接，实测无法直传——以粘贴为唯一路径）。
 */
export type HostUploadProgress = (percent: number) => void
export type ImportHost = {
  id: ImportHostId
  labelKey: string
  /** 浏览器能否直传（受 CORS / 鉴权限制），false 时仅支持手动粘贴链接。 */
  browserUpload: boolean
  /** 官网上传页：粘贴型方式展示“跳转上传”链接用。 */
  siteUrl?: string
  /** 跳转链接的显示名（品牌名，不进 i18n）。 */
  siteName?: string
  noteKey?: string
  upload?: (file: File, onProgress: HostUploadProgress) => Promise<string>
}
/** 导入大小上限（与后端一致）：200 MiB。 */
export const IMPORT_MAX_BYTES = 200 * 1024 * 1024

function xhrSend(options: {
  method: string
  url: string
  body: File | FormData
  contentType?: string
  onProgress?: HostUploadProgress
}): Promise<string> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open(options.method, options.url)
    if (options.contentType)
      xhr.setRequestHeader('Content-Type', options.contentType)
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable)
        options.onProgress?.(Math.round((event.loaded / event.total) * 100))
    }
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) resolve(xhr.responseText)
      else reject(new Error(`host_status_${xhr.status}`))
    }
    xhr.onerror = () => reject(new Error('host_blocked'))
    xhr.onabort = () => reject(new Error('host_aborted'))
    xhr.send(options.body)
  })
}

/** 递归找出响应里第一个 https 链接（各家响应字段名不一，防御式解析）。 */
export function firstHttpsUrl(value: unknown): string | null {
  if (typeof value === 'string')
    return /^https:\/\/\S+$/.test(value) ? value : null
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = firstHttpsUrl(item)
      if (found) return found
    }
    return null
  }
  if (value && typeof value === 'object') {
    for (const item of Object.values(value)) {
      const found = firstHttpsUrl(item)
      if (found) return found
    }
  }
  return null
}

function parseHostJson(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return text
  }
}

export const importHosts: ImportHost[] = [
  {
    id: 'paste',
    labelKey: 'fileImport.providerPaste',
    browserUpload: false,
  },
  {
    id: 'pixeldrain',
    labelKey: 'fileImport.providerPixeldrain',
    browserUpload: true,
    siteUrl: 'https://pixeldrain.com/',
    siteName: 'Pixeldrain',
    async upload(file, onProgress) {
      const text = await xhrSend({
        method: 'PUT',
        url: `https://api.pixeldrain.com/file?name=${encodeURIComponent(file.name)}`,
        body: file,
        contentType: file.type || 'application/octet-stream',
        onProgress,
      })
      const parsed = parseHostJson(text) as { id?: string }
      if (!parsed?.id) throw new Error('host_response_unrecognized')
      return `https://pixeldrain.com/u/${parsed.id}`
    },
  },
  {
    // 实测上传响应无 Access-Control-Allow-Origin：浏览器读不到返回的
    // 一次性链接，直传必然失败，只保留“网页上传 → 粘贴链接”路径。
    id: 'fileio',
    labelKey: 'fileImport.providerFileio',
    browserUpload: false,
    siteUrl: 'https://file.io/',
    siteName: 'file.io',
    noteKey: 'fileImport.noteFileio',
  },
  {
    id: 'tmpfile',
    labelKey: 'fileImport.providerTmpfile',
    browserUpload: false,
    siteUrl: 'https://tmpfile.link/',
    siteName: 'tmpfile.link',
    noteKey: 'fileImport.noteTmpfile',
  },
  {
    id: 'see',
    labelKey: 'fileImport.providerSee',
    browserUpload: false,
    siteUrl: 'https://s.ee/',
    siteName: 's.ee',
    noteKey: 'fileImport.noteSee',
  },
  {
    id: '0x0',
    labelKey: 'fileImport.provider0x0',
    browserUpload: false,
    siteUrl: 'https://0x0.st/',
    siteName: '0x0.st',
    noteKey: 'fileImport.note0x0',
  },
]

export function importHostById(id: ImportHostId): ImportHost {
  return importHosts.find((host) => host.id === id) ?? importHosts[0]
}
