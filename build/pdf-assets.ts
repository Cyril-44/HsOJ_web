import { readFileSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Plugin } from 'vite'

/** Serve PDF fonts/decoders locally, including offline/CJK documents; no CDN requests. */
export function pdfAssets(): Plugin {
  const root = dirname(
    fileURLToPath(import.meta.resolve('pdfjs-dist/package.json')),
  )
  const version = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
    .version as string
  const assets = new Map<string, string>()
  for (const folder of ['cmaps', 'standard_fonts', 'wasm']) {
    for (const file of readdirSync(join(root, folder))) {
      assets.set(`pdfjs/${version}/${folder}/${file}`, join(root, folder, file))
    }
  }
  return {
    name: 'local-pdf-assets',
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const path = (request.url ?? '').split('?')[0].replace(/^\//, '')
        const file = assets.get(path)
        if (!file) return next()
        response.setHeader(
          'Content-Type',
          path.endsWith('.wasm')
            ? 'application/wasm'
            : 'application/octet-stream',
        )
        response.end(readFileSync(file))
      })
    },
    generateBundle() {
      for (const [fileName, file] of assets) {
        this.emitFile({ type: 'asset', fileName, source: readFileSync(file) })
      }
    },
  }
}
