import { defineConfig, loadEnv, type PreviewServer, type ViteDevServer } from 'vite'
import vue from '@vitejs/plugin-vue'
import { pdfAssets } from './build/pdf-assets'

// Serve the standalone game before Vite's SPA fallback. Its server list is relative.
function serveTankTrouble(server: ViteDevServer | PreviewServer) {
  server.middlewares.use((req, res, next) => {
    const url = req.url ?? ''
    const path = url.split('?', 1)[0]
    if (path === '/tank-trouble') {
      res.writeHead(308, { Location: '/tank-trouble/' + url.slice(path.length) })
      res.end()
      return
    }
    if (path === '/tank-trouble/') {
      req.url = path + 'index.html' + url.slice(path.length)
    }
    next()
  })
}

export default defineConfig(({ command, mode }) => {
  const fileEnv = loadEnv(mode, process.cwd(), 'VITE_')
  const env = (key: string) => process.env[key] ?? fileEnv[key]
  const cdn = command === 'build' && env('VITE_ASSET_MODE') === 'cdn'
  return {
    plugins: [
      {
        name: 'tank-trouble',
        configureServer: serveTankTrouble,
        configurePreviewServer: serveTankTrouble,
      },
      vue({
        template: {
          compilerOptions: {
            isCustomElement: (tag) =>
              tag === 'vue-advanced-chat' || tag === 'emoji-picker',
          },
        },
      }),
      pdfAssets({ cdn }),
    ],
    build: {
      // 拆分后的 vendor 家族块（编辑器/markdown/naive-ui）在 700K 量级且
      // 独立缓存、按页面按需加载；500K 默认阈值不再适用。
      chunkSizeWarningLimit: 800,
      rollupOptions: {
        output: {
          // 按依赖家族拆 vendor：主入口不再背 2.9 MiB 单块；
          // 各家族独立缓存（改业务代码不失效 vendor 块）。
          manualChunks(id) {
            // Keep Vite's preload helper outside Monaco's lazy dependency graph.
            if (id === '\0vite/preload-helper.js') return 'preload-helper'
            if (!id.includes('node_modules')) return undefined
            if (id.includes('/monaco-editor/esm/vs/base/')) return 'monaco-base'
            if (id.includes('/monaco-editor/esm/vs/platform/'))
              return 'monaco-platform'
            if (id.includes('/monaco-editor/esm/vs/editor/common/'))
              return 'monaco-editor-common'
            if (id.includes('/monaco-editor/esm/vs/editor/browser/'))
              return 'monaco-editor-browser'
            if (id.includes('/monaco-editor/esm/vs/editor/standalone/'))
              return 'monaco-editor-standalone'
            if (id.includes('/monaco-editor/esm/vs/editor/contrib/'))
              return 'monaco-editor-contrib'
            if (id.includes('md-editor-v3')) return 'editor'
            if (
              id.includes('emoji-picker-element')
            )
              return 'emoji-picker'
            if (
              id.includes('vue-advanced-chat') ||
              id.includes('micromark')
            )
              return 'chat-ui'
            if (id.includes('/mermaid/node_modules/katex/'))
              return 'mermaid-math'
            if (
              id.includes('katex') ||
              id.includes('markdown-it') ||
              id.includes('texmath') ||
              id.includes('highlight.js') ||
              id.includes('dompurify')
            )
              return 'markdown'
            if (id.includes('naive-ui')) return 'naive-ui'
            if (
              id.includes('/vue/') ||
              id.includes('vue-router') ||
              id.includes('pinia') ||
              id.includes('vue-i18n') ||
              id.includes('@intlify')
            )
              return 'vue-core'
            if (id.includes('axios')) return 'vue-core'
            return undefined
          },
        },
      },
    },
    server: {
      port: 5173,
      warmup: {
        clientFiles: [
          './index.html',
          './src/app/main.ts',
          './src/pages/HomePage.vue',
        ],
      },
      // 开发代理：.env 的 VITE_API_BASE_URL 指向相对前缀（/api）
      // 时，转发到 Go API（服务挂在 origin 根路径），与生产反代部署同构。
      proxy: {
        '/api': {
          target: 'http://localhost:8080',
          changeOrigin: true,
          // SSE（/submissions/{id}/events）与 WebSocket 升级走同一代理。
          ws: true,
          rewrite: (path) => path.replace(/^\/api/, ''),
        },
      },
      allowedHosts: [
        'localhost',
        '192.168.0.115',
        '127.0.0.1',
        '4r778587p8.zicp.fun',
      ],
    },
  }
})
