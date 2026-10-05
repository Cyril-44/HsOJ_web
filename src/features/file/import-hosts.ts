/**
 * 免费文件站目录：统一上传控件的「输入链接」方式展示跳转链接用。
 * 浏览器直传文件站的适配器已删除——所有站点统一为「网页上传 → 粘贴
 * 链接 → 后端 /files/import 转存」（多数站点的上传接口未放行 CORS，
 * 浏览器读不到响应，直传路径维护成本高且收益为零）。
 */
export type ImportHostId = 'pixeldrain' | 'fileio' | 'tmpfile' | 'see' | '0x0'
export type ImportHost = {
  id: ImportHostId
  labelKey: string
  /** 官网上传页（跳转链接）。 */
  siteUrl: string
  /** 跳转链接的显示名（品牌名，不进 i18n）。 */
  siteName: string
  noteKey?: string
}
/** 导入大小上限（与后端一致）：200 MiB。 */
export const IMPORT_MAX_BYTES = 200 * 1024 * 1024

export const importHosts: ImportHost[] = [
  {
    id: 'pixeldrain',
    labelKey: 'fileImport.providerPixeldrain',
    siteUrl: 'https://pixeldrain.com/',
    siteName: 'Pixeldrain',
  },
  {
    id: 'fileio',
    labelKey: 'fileImport.providerFileio',
    siteUrl: 'https://file.io/',
    siteName: 'file.io',
    noteKey: 'fileImport.noteFileio',
  },
  {
    id: 'tmpfile',
    labelKey: 'fileImport.providerTmpfile',
    siteUrl: 'https://tmpfile.link/',
    siteName: 'tmpfile.link',
    noteKey: 'fileImport.noteTmpfile',
  },
  {
    id: 'see',
    labelKey: 'fileImport.providerSee',
    siteUrl: 'https://s.ee/',
    siteName: 's.ee',
    noteKey: 'fileImport.noteSee',
  },
  {
    id: '0x0',
    labelKey: 'fileImport.provider0x0',
    siteUrl: 'https://0x0.st/',
    siteName: '0x0.st',
    noteKey: 'fileImport.note0x0',
  },
]

export function importHostById(id: ImportHostId): ImportHost {
  return importHosts.find((host) => host.id === id) ?? importHosts[0]
}
