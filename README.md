# HsOJ Web

HsOJ Web 是面向算法学习、在线评测、竞赛与团队协作的 Vue 3 前端工程。当前版本提供可运行的前端骨架、路由与状态模型、Mock 数据、i18n、权限边界和可替换的 Go API 接口层；评测服务与 MinIO 仍由后端负责。

## 技术栈

- Vue 3、TypeScript（`strict: true`）、Vite
- Vue Router、Pinia、Naive UI
- vue-i18n（Composition API，`zh-CN` / `en-US`）
- Axios、Monaco Editor
- markdown-it、markdown-it-texmath、KaTeX、DOMPurify
- ESLint、Prettier、Vitest

## 快速开始

环境要求：Node.js 20+、npm 10+。

```bash
npm install
cp .env.example .env
npm run dev
```

默认访问 <http://localhost:5173>。

## 可用命令

| 命令 | 作用 |
| --- | --- |
| `npm run dev` | 启动 Vite 开发服务器 |
| `npm run typecheck` | 执行 `vue-tsc --noEmit` |
| `npm run lint` | 执行 ESLint |
| `npm run test` | 执行 Vitest 基础测试 |
| `npm run build` | 类型检查并构建生产包 |
| `npm run format` | 使用 Prettier 格式化代码 |

## 环境变量

```dotenv
VITE_API_BASE_URL=/api/v1
VITE_USE_MOCK=true
```

- `VITE_API_BASE_URL`：Go API 的 origin，默认 `http://localhost:8080`；接口路径会自动追加 `/api/v1/...`。
- `VITE_USE_MOCK`：Mock 开关。`src/mocks` 已准备演示数据；接入真实 API 时由 feature API 切换到后端请求。
- 不要把 MinIO 密钥放入前端。文件上传、下载必须使用后端返回的预签名 URL。

## 目录结构

```text
src/
├── app/                         # 入口、Provider、路由和路由守卫
├── layouts/                     # 应用、认证、Workspace、团队、后台布局
├── pages/                       # 页面编排层
├── features/                    # auth/problem/submission/... 业务域
│   └── <feature>/
│       ├── api.ts               # 只在这里调用 Axios
│       ├── types.ts             # 与 Go API 对应的领域类型
│       ├── components/
│       └── stores/
├── shared/
│   ├── api/                     # Axios 实例与 generated OpenAPI 预留目录
│   ├── components/              # Markdown、Monaco、权限和语言切换器
│   ├── i18n/                    # 语言资源、useLocale、持久化
│   ├── permissions/
│   └── realtime/                 # WebSocket 自动重连抽象
└── mocks/                       # 演示用户、团队、题目、文章、讨论、提交和云盘数据
```

## 已实现的边界

- 路由覆盖公共空间、个人 Workspace、团队空间与后台入口。
- `authRequired`、`workspaceRequired`、`teamPermission` 路由 meta 与导航守卫。
- `Workspace = personal | team` 类型；团队角色为 `owner / admin / editor / member / viewer`。
- `PermissionGuard` 与 `usePermission()` 负责权限展示，不在页面模板中写死团队角色判断。
- Axios 自动附加 Access Token，并为 401 预留 Refresh Token 重试流程。
- Markdown 渲染严格遵循 Markdown → KaTeX → DOMPurify → `v-html`。
- `WsClient` 封装连接、事件回调与有限次数自动重连。
- i18n 默认跟随浏览器语言，持久化键为 `oj.locale`，缺失翻译在开发环境告警。
- 主题默认跟随系统 `prefers-color-scheme`，也可通过顶部按钮循环切换「跟随系统 / 浅色 / 深色」，保存键为 `oj.theme`。
- 导航默认位于顶部，可切换到类似 Edge 标签页的侧边导航；侧边导航支持收缩，偏好分别保存于 `oj.navigation.mode` 和 `oj.navigation.collapsed`。
- 侧边导航默认是浮动 Drawer，可由遮罩关闭；侧栏头部左侧返回顶部模式，右侧固定/取消固定，固定状态会挤压主内容。固定偏好保存于 `oj.navigation.pinned`。

## 当前演示数据

`src/mocks/data.ts` 包含 3 个用户、2 个团队、10 个题目、5 篇文章、8 个讨论贴、5 条提交记录和个人云盘目录。页面骨架优先保证布局与边界可运行；后续阶段将接入真实列表、上传队列、表单校验、比赛榜单、通知和 Chat 交互。

## 接入 Go API

1. 在 `src/shared/api/generated/` 放置 OpenAPI 生成类型。
2. 在对应 `src/features/*/api.ts` 中实现请求与响应映射。
3. 保持页面只负责编排，避免组件直接导入 Axios。
4. 文件服务只消费 `/files/upload-url` 与 `/files/:id/download-url` 返回的预签名 URL。
5. WebSocket 使用 `/api/v1/ws`，通过 `src/shared/realtime/ws-client.ts` 订阅 `submission.*`、`notification.created`、`chat.message_created` 和 `team.member_joined` 事件。

## 阶段状态

- [x] Vite 工程、主题、i18n、应用布局、全量路由骨架
- [x] Auth、Token 请求拦截、权限守卫和用户菜单入口
- [x] 真实 API 登录、当前用户加载、题目列表和题目详情查看
- [x] 顶部栏登录/用户信息、退出登录和注册页面
- [x] 题目、提交、Markdown/KaTeX/DOMPurify、Monaco Editor 边界
- [x] 个人云盘、个人题目、收藏夹和团队 feature API/Store 边界
- [x] 比赛、通知、WebSocket、Chat API/Store 边界
- [ ] 完整接入 Go API、上传进度/取消、真实表单和端到端交互
