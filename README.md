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

环境要求：Node.js 22.13+、npm 10+（PDF.js 需要 Node.js 22.13 或更新版本）。

```bash
npm install
cp .env.example .env
npm run dev
```

默认访问 <http://localhost:5173>。

## 可用命令

| 命令                | 作用                     |
| ------------------- | ------------------------ |
| `npm run dev`       | 启动 Vite 开发服务器     |
| `npm run typecheck` | 执行 `vue-tsc --noEmit`  |
| `npm run lint`      | 执行 ESLint              |
| `npm run test`      | 执行 Vitest 基础测试     |
| `npm run build`     | 类型检查并构建生产包     |
| `npm run deploy`    | 构建并同步到本机 Nginx 81 端口 |
| `npm run format`    | 使用 Prettier 格式化代码 |

## 环境变量

```dotenv
VITE_API_BASE_URL=http://localhost:8080
VITE_USE_MOCK=true
```

- `VITE_API_BASE_URL`：Go API 的 origin，默认 `http://localhost:8080`。当前 OpenAPI 服务挂在 origin 根路径；如部署在 `/api/v1` 反向代理后，可显式配置完整前缀。
- `VITE_USE_MOCK`：Mock 开关预留。当前页面按 `openapi.yaml` 直接请求 Go API；演示数据保留在 `src/mocks` 供后续本地适配器使用。
- `VITE_ASSET_MODE`：`local` 将静态资源随站点部署，适合离线或内网生产；`cdn` 允许访客从公共 CDN 加载资源。开发环境始终使用本地资源。生产 Cloudflare Pages 配置选择 `cdn`；Nginx 部署默认 `local`，也可通过调用环境变量覆盖。
- `VITE_ENABLE_ZSTATIC_CDN`：仅在运营方已完成 ICP 备案时显式设为 `true`，才会开放 Zstatic 中国大陆 CDN 路由。
- `VITE_HITOKOTO_ENABLED`：设为 `false` 时首页不渲染一言卡片，也不会发起一言请求；默认启用。
- `VITE_HITOKOTO_API_URL`：首页一言地址，默认 `https://v1.hitokoto.cn/`，可放入 `.env.local` 或 `.env.production`，修改后重新构建。接口需支持 CORS，返回 `{ hitokoto, from, from_who }` JSON；已有查询参数会保留，输出格式固定为 JSON。浏览器直接请求，省略凭据与来源页面，不走站点 API 或 CAPTCHA。参见[一言官方示例](https://developer.hitokoto.cn/sentence/demo.html)。
- 不要把 MinIO 密钥放入前端。文件通过后端鉴权接口上传、下载，不直连 MinIO。

## 部署

Cloudflare Pages 通过配置的 GitHub 集成发布，参见 [Pages 部署与 reCAPTCHA hostname 配置](docs/cloudflare.md)。`npm run deploy`（或 `bash scripts/deploy.sh`）只更新本机 81 端口的 Nginx 站点，不会发布 Pages。该脚本默认使用本地静态资源；明确允许联网的部署可设置 `VITE_ASSET_MODE=cdn` 覆盖。

离线/内网生产环境可使用本地构建依赖和以下命令部署，避免页面在日常功能流程中访问公共 CDN、一言或 Google reCAPTCHA：

```bash
VITE_ASSET_MODE=local VITE_HITOKOTO_ENABLED=false \
  VITE_RECAPTCHA_V2_SITE_KEY= VITE_RECAPTCHA_V3_SITE_KEY= npm run deploy
```

执行前需已安装项目依赖，并在本机部署 API、PostgreSQL、Redis 和 MinIO。后端将 `RECAPTCHA_ENABLED=false` 与前端空站点密钥保持一致。此配置不会消除用户主动访问外链、导入远程图片或使用在线翻译等功能所需的网络连接。

首页仅保留 HsOJ 简介及右侧一言、倒计时。平台管理员通过「编辑主页」修改 Markdown 简介和最多 20 个事件；事件按访客本地日历显示剩余、当天或已过天数。配置持久化在根域档案，清空或移除也保留后台操作历史，可通过日志回滚。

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

- 路由覆盖首页、题目、提交、团队、Workspace、账户设置、公开资料与后台入口。
- `authRequired` 路由 meta 与导航守卫；接口层面的题目授权、团队授权和后台管理继续由 Go API 最终裁决。
- Axios 统一使用配置的 API origin、自动附加 Access Token、为写操作生成 `Idempotency-Key`，并按 envelope 解包 `{ data, meta, error }`。
- 401 响应会尝试 `/auth/refresh` 轮换 Access Token 后重放原请求；登录、注册与敏感写操作支持按服务端策略附加 `X-Recaptcha-Token`。
- Markdown 渲染严格遵循 Markdown → KaTeX → DOMPurify → `v-html`。
- 提交详情使用 `/submissions/{id}/events` SSE 实时更新，并用结果接口轮询兜底；通用 `WsClient` 保留给后续 `/ws` 订阅。
- i18n 默认跟随浏览器语言，持久化键为 `oj.locale`，缺失翻译在开发环境告警。
- 主题默认跟随系统 `prefers-color-scheme`，也可通过顶部按钮循环切换「跟随系统 / 浅色 / 深色」，保存键为 `oj.theme`。
- 导航默认位于顶部，可切换到类似 Edge 标签页的侧边导航；侧边导航支持收缩，偏好分别保存于 `oj.navigation.mode` 和 `oj.navigation.collapsed`。
- 侧边导航默认是浮动 Drawer，可由遮罩关闭；侧栏头部左侧返回顶部模式，右侧固定/取消固定，固定状态会挤压主内容。固定偏好保存于 `oj.navigation.pinned`。

## 当前 OpenAPI 操作面

`openapi.yaml` 中已实现的 bootstrap API 均有可操作界面：

- 认证：注册、登录、刷新、退出、当前用户。
- 账户：资料修订与恢复、资料历史、语言/默认开源偏好、邮箱与密码修改、可见性感知公开资料。
- 团队：团队列表、创建团队、成员读取与添加。
- 题目：题库/题型注册表、题目列表与详情、创建与修订、语言内容、发布/撤回/恢复、修订历史恢复。
- 测试数据：修订列表/读取/创建/修改/发布、分组与用例列表、添加分组/用例、更新/删除用例。
- 授权：题目 grant 列表、新增、更新与删除。
- 提交：Python3/Go/C++17 提交、提交列表、详情、测试点结果、修订历史、重测和 SSE 实时状态。
- 平台：健康检查、服务端 i18n、Workspace 列表与文件鉴权下载。
- `/ws` 当前只定义升级协议，尚无业务事件负载；通用客户端保留在 `src/shared/realtime/ws-client.ts`。

## 接入 Go API

1. `src/features/*/types.ts` 目前手工维护与 `openapi.yaml` 对应的领域类型；后续可替换为生成类型。
2. 请求与响应映射保持在 `src/features/*/api.ts` 与 `src/shared/api/platform.ts`。
3. 页面只负责编排，不直接导入 Axios。
4. 文件通过带 Bearer 的 fetch 获取 Blob，再生成临时 Blob URL；不保存对象存储密钥。
5. 通用 WebSocket 订阅继续通过 `src/shared/realtime/ws-client.ts` 扩展；当前提交实时状态使用 OpenAPI 已定义的 SSE 端点。

## 域抽象与权限（Domain-Aware）

三种域作用域在底层共用一套 Domain 抽象，全局根域以零 UUID（字面量 `0`）寻址。**对象-域理念**：每个对象（题目/比赛/讨论/博客）都有一个由创建上下文决定、不可变的归属域；公开性由归属域推导、创建者不可选择（全域=public、团队=域内、个人=仅作者，见 `shared/domain/object-visibility.ts`）；更大的域只能通过管理员「映像」（expose）看到更小域的对象，映像不改变归属——个人题目公开后仍显示在作者的创作中心，只是全站可见。域的 `description` 是主页 Markdown 简介块（根域/团队主页展示，对应管理员可编辑）：

- **根域（global）**：主题库中默认创建的对象（题目/比赛/讨论/博客）归属根域；
- **团队域（team）**：`/team/:teamUuid/*` 下创建的对象归属对应团队；
- **个人域（personal）**：`/personal/*` 是当前用户的个人创作区（题目/比赛/博客；按产品规则不允许讨论）。个人域 domainId 暂按「与用户 UUID 一一对应」的约定推导，集中在一处实现，待后端端点定稿后替换。

- 路由工厂 `src/app/domain-routes.ts` 让三种作用域共享同一套页面组件；页面从 `useDomain()` 解构 `domainId`、角色与权限，不感知自己运行在哪个域。
- 细粒度权限目录与 openapi `PermissionCode` 一致；`shared/domain/permission.ts` 同时校验角色基线与个人 allow/deny 覆盖（deny 优先）。UI 侧可用 `v-permission` 指令、`<PermissionGuard>` 组件；域种类对象创建规则见 `role-catalog.ts` 的 `canCreateInDomainKind`。
- 域内题目可被平台管理员「提升为全站公开」（`/problems/{slug}/expose`，ProblemDetailPage 提供开关与 🌐 徽标）。
- 后台批量权限面板（`src/features/admin/components/UserPermissionManagement.vue`）按题目/比赛/讨论/博客分组呈现允许/禁止双 CheckboxGroup 矩阵，支持一键关停讨论、重置默认权限 Preset，并带 Admin 无法管理 SuperAdmin 的等级禁用逻辑。
- 比赛榜单 `ContestScoreboard.vue` 按 `fully_open | csp | noi | acm` 赛制与封榜状态切换视图；赛制策略为纯函数（`scoreboard-policy.ts`，含单测）。
- reCAPTCHA：`shared/domain/recaptcha-policy.ts` 按前端验证策略匹配请求。HTTP 层在每次请求前获取独立 v3 token，使用对应 action（普通提交 `submission`、评论 `comment_publish` 等），不缓存、不复用 token；登录/注册内嵌 `<RecaptchaV2>`，只有 `/auth/` 写操作使用 v2（账户设置等通过全局验证弹窗处理）；后台用户目录、后台管理和域管理均使用静默 v3，普通读取不额外要求验证。Checkbox 过期、错误或请求结束后清空，401 重放重新验证。两种版本共用脚本加载器，客户端统一从 `https://www.recaptcha.net/recaptcha/api.js` 加载，加载失败可重试。站点密钥经 `VITE_RECAPTCHA_V3_SITE_KEY` / `VITE_RECAPTCHA_V2_SITE_KEY` 配置；未配置对应版本时不发送 token，由后端决定是否放行。v2 与 v3 密钥不可相互替代，部署应同时配置并保持前后端策略一致。

## 阶段状态

- [x] Vite 工程、主题、i18n、应用布局与可操作路由
- [x] Auth、Token 请求/刷新拦截、路由守卫和用户菜单入口
- [x] 注册、登录、当前用户、资料/偏好/邮箱/密码和公开资料
- [x] 题目列表/详情、题目创作、修订、语言内容、测试数据与授权
- [x] Python3/Go/C++17 提交、评测结果、测试点、修订历史、重测与 SSE
- [x] 团队、Workspace、文件下载 URL、题库/题型与平台信息
- [x] 域抽象层：`useDomain`、角色等级、个人权限覆盖、`v-permission` 与域感知路由工厂
- [x] 后台用户权限批量管理面板（allow/deny/clear 三态 + Preset + 静默 v3 人机验证）
- [x] 赛制感知比赛榜单组件（fully_open/csp/noi/acm + ACM 封榜）
- [x] 讨论区与博客（域感知列表/详情、贴吧楼层评论、锁定/置顶/审核、修订恢复）
- [x] 比赛模块（域感知列表/创建、规则详情、报名、赛内提交、赛制感知榜单、expose）
- [x] 团队模块重构（全宽团队卡片列表、三选一范围筛选、团队主页/题库/比赛/讨论/博客/用户管理六选项卡、成员权限矩阵、黑名单）
- [x] 侧栏模式顶栏面包屑（HsOJ > 博客 > 文章，逐层可点击）
- [x] 提交结果界面重构：判定徽标（图标+颜色）、总分/总耗时/总内存摘要、按子任务分组的测试点列表（每点得分、下拉展开持久化工件——输入/选手输出/标准错误/答案文件/Checker/交互输入，1KiB 截断预览 + 完整文件下载）、编译输出、修订历史
- [x] 个人主页重构：结构对齐团队页（主页/我出的题目/我发布的讨论/我的比赛（放出的+参加的）/我写的博客），「我的创作」导航项已并入
- [x] 题目列表域过滤：服务端 domainId 参数（designed）+ 客户端按归属域/映像兜底；题目可见性以人话标签展示（公开/域内可见/全站可见·映像）
- [x] 管理后台站点用户管理（/admin/users：筛选/角色调整/封禁踢下线，静默 v3 验证，禁改自己）
- [x] 个人云盘（/drive：文本/二进制上传、版本历史下载 + 恢复、软删、鉴权 Blob 下载；Workspace 页有入口）
- [x] 首用户开站引导提示（登录页；首个注册账号自动成为站点管理员）
- [x] 提交记录页重构：公开广场（全域题 + 公开榜&成绩比赛的提交，scope=public designed）/ 我的 / 团队三视图；题目提交记录页 `/problems/:slug/submissions`（域感知，团队域含本团队过滤）
- [x] 修复两类页面卡死：`/api/v1` 开发代理缺失导致全站 404；md-editor-v3 编辑器 id 含点号在挂载钩子崩溃并中断同批次 mounted 队列（楼层永远 Loading）
- [x] 测试数据工作台：Subtask 组头单行排布（名称/分值/策略/多依赖 chips/删除），依赖支持多选（dependencyGroupNames，designed 契约）
- [ ] 通知、Chat、上传队列等 OpenAPI 后续提升模块

## reCAPTCHA 回归检查

`npm run test` 包含接口策略、脚本共享/失败重试/超时及 token 生命周期测试。
浏览器回归使用模拟 Google 和 API 响应，不创建真实账户或提交：

```bash
VITE_RECAPTCHA_V2_SITE_KEY=test-v2 VITE_RECAPTCHA_V3_SITE_KEY=test-v3 VITE_API_BASE_URL=/api/v1 npm run dev -- --port 5175
# 另一个终端
node scripts/recaptcha-smoke.mjs
```

脚本覆盖登录 checkbox、失败后重新验证、SPA 页面切换、v2/v3 共存、并发提交 action 与 token 隔离、过期回调和非 auth 操作静默验证。真实站点仍需使用允许当前域名的 site-key 与后端 secret 完成 Google 联调。

后端配套要求：`/admin` 与 `/domains` 必须使用 v3 secret，分别验证 `admin` / `domain_admin` action；旧 OpenAPI 中的 `v2_checkbox` 策略需同步调整。

## 全局操作消息

成功、失败和表单操作提示统一显示在右上角 `NotificationCenter`，支持滑入/淡出、最多 5 张卡片、手动关闭、悬停/键盘聚焦暂停及减少动画偏好。成功提示停留 4.5 秒，错误提示停留 8 秒；导航不会清除未到期的消息。持续性的权限状态与字段校验说明仍保留在对应控件附近。

新操作调用 `shared/notifications/notifications.ts` 的 `notify(message, kind)`；需要保留页面错误状态时使用 `useNotificationMessage(kind)`。浏览器回归：启动 5175 端口开发服务后运行 `node scripts/notifications-smoke.mjs`。

## 文件接口（当前后端契约）

- `features/file/api.ts` 统一鉴权 fetch、envelope 解包、文件 UUID 校验与 Blob 下载。所有分类都需登录，assets 免 CAPTCHA；userdata/testdata 的 raw 与 download-url 请求各自生成 `file_download` token。权限 403 不自动重试，仅明确的 `recaptcha_failed` / `recaptcha_required` 最多重试一次。401 清理会话资源并提示登录，503 提示服务不可用。
- 上传由服务端生成 UUID，JSON 的文本/base64 二选一；按 UTF-8 序列化后验证 2 MiB 上限。重试保留原始 JSON 和 Idempotency-Key。测试数据关联 problemSlug，使用 `file_write`；网盘上传、删除和恢复也使用 `file_write`。
- Markdown 的 `/files/<uuid>/raw` 图片/附件统一使用鉴权获取。光栅图片以内存 Blob URL 展示，SVG/HTML 作为附件；编辑器使用同一安全预览。Blob URL 在替换、卸载、退出登录和切换账号时释放，未完成请求在会话失效时取消。
- 测试数据编辑页可上传文件、查看/修改下载策略及历史。读取策略用 `file_read`，修改用 `file_write`；恢复旧 allowed 值仍需填写原因并提交新 PATCH。小文本直接以 `{text}` 随草稿保存，由后端原子生成文件；这只需要 edit 权限，不再提前调用要求 manage 权限的 `/files`。显式文件上传仍要求 manage。全空的新测试点关闭窗口后丢弃，有内容才加入草稿；已存在的空测试点不受影响。
- 展开测试点时，一次加载该点所有文件的独立 1 KiB 预览；输入/答案需题目编辑权限，历史记录读取原修订中的文件 UUID。服务器仅范围读取所需前缀，空文件、无权限和读取失败分别展示，失败可重试。常规提交 JSON 和实时推送不内嵌测试输入/答案。下载权限保持独立检查。
- 编译错误只显示一个「编译信息」板块，支持 ANSI 颜色、粗体和下划线等提示。终端控制码不作为 HTML 或链接执行，长行保留缩进并在板块内横向滚动，完整原始日志仍可下载。

文件回归：`npm run test` 覆盖上传体积/编码、单次 token、错误分流与会话失效；启动带测试 v2/v3 site-key 的 5175 开发服务后运行 `node scripts/files-smoke.mjs`。浏览器回归使用模拟 API/Google，覆盖三类文件未登录拒绝、assets 无 CAPTCHA、userdata 跨用户拒绝/历史版本、testdata 默认拒绝/开启/撤回、策略控件和图片上传预览，以及退出登录清理。真实 Google 与后端权限策略需在部署环境联调。

## 多语言题面

- `features/problem/statement.ts` 统一题面草稿、有效语言筛选和按模式序列化。空标题语言不随整组保存提交；单语言清空标题使用 locale upsert 移除。至少保留一种语言，读者语言选择与实际正文一致。
- 每种语言独立支持标准模板、整篇 Markdown、完整 PDF、自定义板块。模式草稿在切换时保留，仅发送当前模式字段；转换为自定义板块需主动点击，已有自定义草稿不被覆盖。
- 题面样例独立于评测测试点：输入/输出按纯文本保存和展示，不裁剪空白；解释使用安全 Markdown。样例与自定义板块支持拖动和上下按钮排序，板块可在上方/下方插入。
- PDF 通过 assets 上传并保存 UUID；鉴权读取 Blob 后交给本站部署的 PDF.js 6.3.289 完整 Viewer，内含文字选择、搜索、缩放、页码导航、打印与下载工具栏，不再叠加自定义翻页器。Viewer 源文件和许可证位于 `vendor/pdfjs-viewer`，通过 Vite 插件同时支持开发与生产。PDF 脚本、XFA 和持久偏好已关闭，不向 Viewer 传递 Bearer 或后端 raw 地址。静态资源由 `VITE_ASSET_MODE=local|cdn` 统一选择。替换、卸载和退出登录会关闭文档并释放 Blob URL。
- 创建一次提交 locales；单语言题面修改使用 `/locales`，元数据或多语言联合修改使用整组 PATCH。历史预览共用题面渲染器，恢复调用原有 revision restore 并附带原因。

题面回归：`npm run test` 覆盖模式字段隔离、空标题语言、旧数据兼容、空白样例、转换顺序与草稿保留。启动上述 5175 测试开发服务后运行 `node scripts/statements-smoke.mjs`，使用模拟 API/Google 和实际编辑页面、实际 PDF.js 验证上传、翻页、排序、语言移除、保存/重载、历史恢复和资源清理。真实后端及 Google 联调仍需部署环境。

## 新建页面与测试数据工作区

讨论、博客、比赛的新建表单使用各域下的 `/discussions/new`、`/blogs/new`、`/contests/new`，团队新建为 `/teams/new`。个人空间入口进入 `/personal/*/new` 并保持个人归属；个人讨论仍进入全域讨论。列表页仅保留新建入口。

测试数据管理已切换到新的草稿工作区 API，**需先完成 [后端配套改造](docs/testdata-workspace-backend-prompt.md)，旧接口不能直接支持新版编辑页**。页面提供统一题型、显式 Subtask 模式、测试点弹窗；仅小于 1024 字节的 UTF-8 文本可预览编辑。管理预览独立于学生下载策略，普通 raw 下载规则不变。

全局动作只有保存草稿、恢复历史草稿和原子保存并发布。编辑后延迟自动保存，站内离开等待保存；失败保留修改并阻止离开。刷新/关闭浏览器无法可靠等待异步验证，因此保留当前账号和题目隔离的本地草稿恢复副本，退出登录时清除。仅保存用户编辑草稿和文件引用，不缓存管理预览正文；版本冲突不会自动覆盖新内容。每次自动保存、恢复和发布都有明确原因。

回归：`npm run test`；启动带测试 CAPTCHA key 的 5175 开发服务后运行 `node scripts/testdata-workspace-smoke.mjs`。该脚本使用模拟的新后端 API，验证独立新建路由、域归属、复制代码、小文件边界、自动保存、发布、历史恢复、离开失败保护和退出清理。

## 类型化评测配置与通信提交

题目编辑使用按题型展开的评测配置表单，支持 checker、interactor、单源通信 harness、头文件及编译前后片段。保存只发送当前题型/模式的字段，代码资产严格采用 text/fileId 二选一；文件上传使用关联题目的受限 testdata 和 v3 `file_write`。新题尚无关联题目时，选择文件先作为内联源码读取。

普通提交和比赛提交根据题目通信模式显示主程序/伙伴程序，只有 `communication + dual_source` 发送 partnerSource。默认 C++17 与模板同步，题面只显示提交和编译提示。后端联调中发现的 wrap 校验、机密字段过滤、比赛私有题配置读取问题见 [修复说明](docs/judge-config-backend-notes.md)。

浏览器回归脚本：以测试 reCAPTCHA key 和 `VITE_API_BASE_URL=/api/v1` 在 5175 启动开发服务后，运行 `node scripts/judge-config-smoke.mjs`。该脚本使用真实 Vue 页面和模拟 API/CAPTCHA，检查双源提交、普通题字段省略、上传语言识别、配置模式切换以及机密代码文件上传请求。
