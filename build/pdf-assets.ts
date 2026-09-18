import { readFileSync, readdirSync } from 'node:fs'
import { dirname, join, extname } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Plugin } from 'vite'

/** The official viewer and its matching runtime are served locally in dev and builds. */
export function pdfAssets(): Plugin {
  const root = dirname(
    fileURLToPath(import.meta.resolve('pdfjs-dist/package.json')),
  )
  const version = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
    .version as string
  const assets = new Map<string, string>()
  if (version !== '6.3.289')
    throw new Error('Update the vendored PDF.js viewer with pdfjs-dist.')
  for (const folder of ['cmaps', 'standard_fonts', 'wasm', 'iccs']) {
    for (const file of readdirSync(join(root, folder))) {
      assets.set(`pdfjs/${version}/${folder}/${file}`, join(root, folder, file))
      assets.set(
        `pdfjs/${version}/web/${folder}/${file}`,
        join(root, folder, file),
      )
    }
  }
  for (const file of ['pdf.mjs', 'pdf.worker.mjs'])
    assets.set(`pdfjs/${version}/build/${file}`, join(root, 'build', file))
  const vendor = fileURLToPath(
    new URL('../vendor/pdfjs-viewer/', import.meta.url),
  )
  function collect(directory: string, prefix: string) {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      if (entry.isDirectory())
        collect(join(directory, entry.name), `${prefix}/${entry.name}`)
      else assets.set(`${prefix}/${entry.name}`, join(directory, entry.name))
    }
  }
  collect(join(vendor, 'web'), `pdfjs/${version}/web`)
  assets.set(`pdfjs/${version}/LICENSE`, join(vendor, 'LICENSE'))
  const mime: Record<string, string> = {
    '.html': 'text/html',
    '.mjs': 'text/javascript',
    '.css': 'text/css',
    '.svg': 'image/svg+xml',
    '.json': 'application/json',
    '.ftl': 'text/plain',
    '.wasm': 'application/wasm',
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
          mime[extname(path)] ?? 'application/octet-stream',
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
