import { readFileSync, readdirSync } from 'node:fs'
import { dirname, extname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Plugin } from 'vite'

/**
 * Monaco 本地部署：@monaco-editor/loader 默认从 jsDelivr CDN 拉取，
 * 国内网络经常失败（编辑器退化成无高亮纯文本框）。dev 中间件与构建
 * 资产都从 node_modules/monaco-editor/min/vs 同源供应，
 * CodeEditor 配置 loader.config({ paths: { vs: '/monaco/vs' } })。
 */
export function monacoAssets(): Plugin {
  const root = dirname(
    fileURLToPath(import.meta.resolve('monaco-editor/package.json')),
  )
  const source = join(root, 'min/vs')

  /** 收集 min/vs 下全部文件（vs/loader.js、vs/editor/…，约 4MB）。 */
  const files = new Map<string, string>()
  function collect(directory: string, prefix: string) {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const full = join(directory, entry.name)
      // prefix 为空时不要拼出双斜杠（/monaco/vs/loader.js）。
      const base = prefix ? `${prefix}/${entry.name}` : entry.name
      if (entry.isDirectory()) collect(full, base)
      else files.set(`monaco/vs/${base}`, full)
    }
  }
  collect(source, '')

  const mime: Record<string, string> = {
    '.js': 'text/javascript',
    '.mjs': 'text/javascript',
    '.css': 'text/css',
    '.json': 'application/json',
    '.ttf': 'font/ttf',
    '.woff': 'font/woff',
    '.woff2': 'font/woff2',
    '.svg': 'image/svg+xml',
    '.html': 'text/html',
    '.md': 'text/plain',
    '.txt': 'text/plain',
  }
  return {
    name: 'local-monaco-assets',
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const path = (request.url ?? '').split('?')[0].replace(/^\//, '')
        const file = files.get(path)
        if (!file) return next()
        response.setHeader(
          'Content-Type',
          mime[extname(path)] ?? 'application/octet-stream',
        )
        // loader 以脚本标签按需加载；允许浏览器缓存一天。
        response.setHeader('Cache-Control', 'public, max-age=86400')
        response.end(readFileSync(file))
      })
    },
    generateBundle() {
      for (const [fileName, file] of files) {
        this.emitFile({ type: 'asset', fileName, source: readFileSync(file) })
      }
    },
  }
}
