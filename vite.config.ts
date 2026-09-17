import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { pdfAssets } from './build/pdf-assets'

export default defineConfig({
  plugins: [vue(), pdfAssets()],
  server: {
    port: 5173,
    // 开发代理：.env 里 VITE_API_BASE_URL=/api/v1/ 时，把 /api/v1/* 转发到
    // Go API（服务本身挂在 origin 根路径），与生产反代部署同构。
    proxy: {
      '/api/v1': {
        target: 'http://localhost:8080',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api\/v1/, ''),
        // SSE（/submissions/{id}/events）与 WebSocket 升级走同一代理。
        ws: true,
      },
    },
  },
})
