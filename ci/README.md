# 持续验证

`team-members.mjs` 覆盖后台样式的团队成员表格、服务端搜索/分页、角色变更、
本人/等级限制、搜索添加成员弹窗及窄屏布局。`admin-users.mjs` 验证修改密码时
两次输入一致、原因必填和独立凭据请求。`social.mjs` 覆盖中文导航、空会话结束加载、
联系人排除自己；`temporary-submissions.mjs` 延迟链接导入，确认站点指引和等待进度条。

`chat-connection.test.ts` 验证连接失败与恢复、正常 SSE 轮换、凭据续期、持续认证失败退避和离页取消。
`social.mjs` 同时验证正常时不显示在线状态、离线报错只提示一次、恢复后清除提示并保留草稿。

`bash ci/browser/run.sh ci/browser/social.mjs` 使用本地 API 和 SSE fixture 验证：
Pastebin 的 Markdown 编辑、两种可见性、所有者编辑与历史恢复确认；聊天离线历史、
实时更新保留草稿、发送失败后复用消息 UUID、服务端搜索和窄屏布局；团队申请、
拒绝后再申请、批准、永久拉黑确认、邀请创建/停用/接受。不会修改线上业务数据。

`bash ci/browser/run.sh ci/browser/submission-sharing.mjs` 验证紧凑的提交列表、题目与用户链接、
右侧元数据与连体选项卡、私有记录一键公开并开源、独立关闭开源、撤回公开、紧凑只读历史、
失败保留和版本冲突刷新，以及明暗主题和窄屏布局。所有请求使用本地 fixture。
`forks.mjs` 另外延迟复制响应，检查全页加载遮罩和编辑区禁用，失败重试继续复用幂等键。

`ci/browser/submission-artifacts.mjs` 验证测试点一次批量加载、每文件 1 KiB、
空文件/无权限/失败重试、折叠重开不重复请求、原评测修订绑定，以及唯一的
「编译信息」板块、ANSI 颜色/重置、纯文本标记、明暗主题和窄屏显示。
比对器输出仅在文件预览板块展示，重复的错误说明会隐藏；独立错误说明仍保留，
并覆盖正常/错误答案、预览失败重试、历史及折叠重开时的唯一显示和 1 KiB 限制。

`ci/browser/submission-case-grid.mjs` 覆盖默认方格视图、判定颜色、跳过测试点隐藏但保留服务端分数、
测试点序号、无请求的安全悬停、惰性详情弹窗、历史文件下载限制、修订切换时的过期预览隔离、
无文件权限，以及明暗主题和手机布局截图。单独运行：
`bash ci/browser/run.sh ci/browser/submission-case-grid.mjs`。

`bash ci/browser/run.sh ci/browser/homepage.mjs` 使用本地接口 fixture 验证匿名、普通用户和管理员视图、主页编辑弹窗、保存失败保留输入、取消不生效、清空事件、刷新后重载、一言异常与手动重试、第三方请求不携带登录凭据，以及明暗主题和手机布局。

`bash ci/run.sh` 运行前端回归、类型检查和构建，再以构建预览模式（`BROWSER_SERVER_MODE=preview` 启动临时 `vite preview` 服务）
用 Chromium 验证持久 Cookie、令牌续期、后台配置历史恢复和文件下载；单独运行 `bash ci/browser/run.sh` 默认使用 Vite 开发服务，并在执行测试前先预热 `/home` 以避免冷启动超时。
浏览器测试拦截业务 API，不修改实际账号或数据库。
临时服务直接启动 Vite 进程，退出时停止并等待该进程（并清理临时预览构建目录），避免遗留开发服务或残留文件。

题面编辑的浏览器验证覆盖标题布局、三个预设的覆盖确认与取消、分支隔离，
空标题标红、阻止保存并定位到无标题分支、删除按钮下方的确认与取消，
以及上下移动时页面跟随板块、拖动抓取点、实际重排、滚轮只滚动页面、放手恢复交互。移动时仅当前
板块高亮，其内容保持清晰、经过的背景虚化；同时检查标题字号、紧凑上传
和连续操作栏的明暗主题、窄屏布局，以及减少动态效果时的滚动跟随。单独运行可使用
`bash ci/browser/run.sh ci/browser/problem-statement.mjs`。

`ci/browser/editor-permissions.mjs` 覆盖语言选择折叠、个人与团队的一次批量授权、
编辑者不可分配权限、授权历史分页与详情、恢复冲突保留选择、带手动原因的恢复、弹窗遮罩与测试点分栏。
标签输入覆盖新建项优先、回车创建、完全匹配复用、方向键和鼠标选择、重复与空值防护、
中文输入法确认，以及快速改字和同一查询的过期响应隔离。
测试点全选仅作用于当前 Subtask，保留其他分组的选择，并覆盖部分选中、空分组和键盘切换；
大量依赖和超长名称会自然换行，窄屏下不挤压组头按钮。另验证交互记录开关
自动保存、通信题六类文件、记录前缀下载提示，以及 CE/UKE 和历史编译日志的独立展示。
单独运行可使用 `bash ci/browser/run.sh ci/browser/editor-permissions.mjs`。

`ci/browser/problem-grants.mjs` 验证不可变主体展示、个人和团队独立表格选择、
按需加载的服务端分页搜索、过期响应隔离、跨类型保留选择及批量提交。
同时验证全站开关一次撤销查看和编辑授权且保留其他拒绝规则、操作原因、
冲突重试保留输入、普通作者使用公共用户目录，以及确认撤销和窄屏布局。
使用独立 API fixture，不修改实际授权。运行
`bash ci/browser/run.sh ci/browser/problem-grants.mjs`。

`ci/browser/admin-users.mjs` 验证整合后的单一用户表格、邮箱与账号状态、
用户组修改的取消与确认、封禁确认、自身及同级权限保护，以及批量重置的
预设、原因与一次提交。另覆盖分页清理选择、搜索期间的新查询优先和窄屏布局。
运行 `bash ci/browser/run.sh ci/browser/admin-users.mjs`，仅使用虚构用户。

`ci/browser/statement-autosave.mjs` 延迟统一编辑响应，验证继续输入、切换分支、
配置与语言改动、光标选择和页面滚动不会被自动保存打断。成功、失败和校验异常
均不弹通知；失败保留本地手稿并重试，显式发布等待自动保存后写入最新输入。
对应的页面保存竞态单元测试位于 `src/features/problem/editor-session.test.ts`，
无需本地服务或浏览器即可运行。

`ci/browser/problem-info.mjs` 验证题目标题左侧提示图标、交互与通信题说明、
悬停、键盘焦点与 Escape、手机点击和窄屏布局。 文件 IO 使用独立金色标识，
覆盖输入/输出文件名、普通读者投影、与编译提示共存以及明暗主题。
同时验证 Markdown 围栏和缩进代码块的复制按钮，完整长文本、Unicode、空格与换行保留、
分支切换不重复按钮、键盘复制及 HTTP 剪贴板回退，以及代码滚动时右上方按钮保持可用。

`ci/browser/admin-logs.mjs` 验证两个日志选项卡共用紧凑表格，切换后保留筛选及页码，
以及账号安全分组、空状态、请求失败与重试、恢复新增历史、冲突保留原记录、
非管理员边界、键盘操作、明暗主题和手机布局。IP 与位置仅保留在内容列第二行。
所有接口均由本地 fixture 拦截。

`ci/browser/account-navigation.mjs` 与 `ci/browser/markdown-attachments.mjs`
分别补充导航/设置与 Markdown 附件的本地浏览器回归范围；`ci/browser/audit-log-groups.mjs`
专项验证关闭式平铺日志类型筛选、账号安全/云盘操作与原始 source/action 的并集、
操作人/日期组合、服务端分页、摘要内 IP 位置展示、操作历史原始筛选、
键盘、明暗主题和手机布局。三个脚本均已加入默认浏览器回归。

上述浏览器脚本需要允许启动 Chromium 和监听本地端口；受限沙箱中启动失败
不等于检查通过。可在具备这些权限的环境运行：
`bash ci/browser/run.sh ci/browser/admin-users.mjs ci/browser/problem-info.mjs ci/browser/statement-autosave.mjs ci/browser/admin-logs.mjs`。

`ci/browser/problem-submission.mjs` 验证新建题目仅启用 C++ 14/17/20、空或缺失语言时禁止提交与在线运行，
普通提交与比赛共用语言列表，错误提示保留源码，以及题面未修改或测试数据选项卡隐藏时仍能发布测试数据。
同时验证题面、评测配置与语言自动保存只写草稿，发布前先保存最后的配置修改，
新建成功清除原始草稿、重新新建为空，以及空代码的简明提示。
同时覆盖子任务分数失焦保存、重复确认不会重置、逐历史版本的分数预览、
管理员批量重测的确认/取消与一次请求，以及普通编辑者不可见。
题目管理操作在四个选项卡中均位于历史记录左侧，删除确认、恢复和重测操作仍可用；全站查看改为根域 ACL。
同时检查明暗主题与窄屏下的操作栏、选中下划线，以及选项卡和内容区无间隙的衔接。
运行 `bash ci/browser/run.sh ci/browser/problem-submission.mjs`。

`ci/browser/ide-workspace.mjs` 验证 IDE 的直接提交、样例栏运行、嵌套语言选择与
模板覆盖确认，拖动及键盘调整分隔条、收起和恢复题面。IDE 默认铺满网页，
没有全屏开关；覆盖打开、刷新、返回、提交成功、浏览器前进后退时的进入/退出动画，
减少动态效果偏好、个人/团队路径与登录保护，以及窗口尺寸变化时 Monaco 实例和源码保持不变。普通、交互、三种通信及提交答案题共用两行
工具栏并与编辑区直接相接；覆盖提交域、文件上传、失败保留输入、空语言与
空答案文件配置、1 KiB 只读预览，以及连体源码工具栏的准确复制与手机布局。
使用独立 API fixture，不创建真实提交。运行
`bash ci/browser/run.sh ci/browser/ide-workspace.mjs`。

验证码回归同时覆盖并发列表的单次验证、操作执行队列、提交与下载的一次性
token，以及整个选中集合的一次请求打包。后端 `ci` 中验证真实权限与存储。

`ci/browser/file-upload.mjs` 验证待上传文件列表、单次批量请求、失败整批保留和重试、
HTML 413 响应后的恢复和每批仅刷新一次。也覆盖树/列表中的单选、Ctrl/Command 多选、
Shift 双向区间与锚点重置、拖动时保留选择，以及云盘文件/链接/纯文本三种并列模式、
待上传文件移除、超过 2 MiB 的二进制直传和新版本上传。
运行 `bash ci/browser/run.sh ci/browser/file-upload.mjs`。

`ci/browser/personal-drive.mjs` 验证云盘分页顺序、单击/Ctrl/Shift 选择、右键上下文菜单、
同空间剪切/复制/粘贴、上传菜单的文件/链接/纯文本模式、文件夹操作、分组历史中的选中恢复，
以及所有者共享管理和匿名密码/无密码下载。覆盖明暗主题与手机布局；截图保存到
`/tmp/hsoj-personal-drive-desktop-light.png`、`/tmp/hsoj-personal-drive-desktop-dark.png`
和 `/tmp/hsoj-personal-drive-mobile.png`。接口由本地 fixture 提供。运行
`bash ci/browser/run.sh ci/browser/personal-drive.mjs`。

`ci/browser/file-delete.mjs` 验证目录及多选删除只提交一次请求，覆盖嵌套文件和 `.keep`、
取消确认、等待时禁止重复提交、引用冲突后保留选择和整批重试。
也检查云盘的 Shift/Ctrl 多选、本页全选以及删除后仍能查看历史。
运行 `bash ci/browser/run.sh ci/browser/file-delete.mjs`。
指定 `BROWSER_RECAPTCHA_SITE_KEY=fixture` 时会模拟 V3，并确认含 80 项清单的目录操作只申请一枚验证码。

`ci/browser/problem-file-history.mjs` 验证原生模态文件历史、按批次合并的操作记录、
分页、整题文件快照及变更展示、恢复确认与取消、过期版本不覆盖新文件，
以及恢复后新增历史、刷新文件树和窄屏布局。不会发送旧的逐文件历史请求。
运行 `bash ci/browser/run.sh ci/browser/problem-file-history.mjs`。

`ci/nginx-upload.py` 使用随机端口和临时目录启动独立 Nginx，验证超过 1 MiB 的上传转发、
超限 413 与上游不可用响应均为 JSON。需要 Python 3；未安装 Nginx 时跳过此项。
不需要 sudo，不改线上代理或业务数据。

`ci/browser/submission-progress.mjs` 使用本地流 fixture 验证编译状态、多个运行中的测试点、完成判定、较旧轮询不能覆盖进度、断线重连和刷新后恢复，以及最长单点耗时/总耗时/最大内存的实时摘要和提交列表展示；不连接真实验证码或创建业务提交。

`ci/browser/output-answers.mjs` 使用本地 API fixture 验证提交答案选项卡、多文件及 ZIP 导入、失败保留草稿、完整文件提交与 1 KiB 预览、比赛提交。文件导入单元测试位于 `src/features/submission/answer-files.test.ts`。

`ci/browser/communication.mjs` 验证三个模式使用不同文件、切换和刷新后保留引用、
旧文件下载及上传响应不能覆盖当前模式、上传时切换不遗留保存锁、文件右键设置
interactor/header/checker、单次模式无需 harness，以及 A/B CPU 用时和总和的窄屏展示。
独立 fixture 不创建真实题目、提交或文件。

后台验证策略回归：`BROWSER_RECAPTCHA_SITE_KEY=fixture bash ci/browser/run.sh ci/browser/admin-settings.mjs`。
Google API 与业务接口均由本地 fixture 模拟，验证九类与子项勾选、保存时使用旧策略、
禁用后的 V2 登录和 V3 列表、不可变修订恢复、并发冲突、Codex 默认模型及非空校验。
日志回归另覆盖日期、操作人和分类内操作代码的组合筛选，结束日期包含当天。

`BROWSER_RECAPTCHA_SITE_KEY=fixture bash ci/browser/run.sh ci/browser/problem-list-loading.mjs`
验证关闭验证后的题库、标签、题目列表不加载 Google 脚本、不申请 token，
其他标签页关闭后的旧策略会先刷新；重新启用后仍会验证，关闭后不复用旧凭证。

`ci/browser/contest-workflow.mjs` 使用本地 fixture 验证赛制默认零值、管理员编辑、真假罚时设置、
赛制排行榜、比赛选项卡、赛内私有题跳转与侧栏、专用提交入口、CSP 普通选手仅编译信息、
Fully Open 不请求测试点文件以及窄屏布局。不连接真实验证码或写入业务数据。

`ci/browser/problem-read-performance.mjs` 验证指定题库的第一页不等待目录、无重复列表请求，
编辑快照先显示且不读取历史/测试数据，延迟或失败的题型/语言目录不覆盖输入，
目录、历史和快照的独立重试，以及历史只在打开抽屉时加载。全部使用本地 API fixture。

`BROWSER_RECAPTCHA_SITE_KEY=fixture bash ci/browser/run.sh ci/browser/temporary-submissions.mjs`
使用本地 Google/API fixture 验证单题多字段排序与页码、测试点配对、完整字节、失败重试保留输入、
每次整批提交只申请一次 token，以及用户/博客目录单页搜索；不写入真实业务数据。
用户目录另验证连体搜索栏、按钮搜索取消待执行的防抖请求、封禁标签、正常账号不误标，以及明暗主题和窄屏布局。

`ci/browser/refresh-cookie-protocol.mjs` 由相邻 API 的真实 fixture 驱动。
安装依赖和 Chromium 后，在 `api/` 运行
`HSOJ_BROWSER_SESSIONS=1 go test -race ./internal/api -run '^TestProductionRefreshCookieInBrowser$' -count=1 -v`。
使用非 localhost 测试域名验证 production HTTP、直接 HTTPS、HTTPS 代理的实际 Cookie
存储、短令牌过期刷新、轮换、浏览器恢复和退出；鉴权请求不拦截、Cookie 不伪造。
现有 `login-persistence.mjs` 另行验证前端自动刷新和临时网络失败保留状态。

整题版本回归使用 `/editor` PATCH、按需 `/editor/testdata`、分页 `/history`
及独立 `/acl`，不再模拟旧的独立题面/元数据/测试数据发布接口。整题历史是唯一恢复入口，
文件历史与授权历史只读；内容恢复追加草稿，当前权限保持独立。

Monaco 使用同源 ES 模块和按需 Worker，不向页面安装全局 AMD `define`。
题面 Markdown 与代码编辑器同时挂载的浏览器回归必须无脚本异常。

`ci/browser/registration.mjs` 覆盖匿名注册开关读取、失败重试、关闭时隐藏入口及表单，
以及已打开的注册页在提交时遇到关闭的提示；不创建真实账号。

临时提交页采用紧凑的两行提交栏和只读文件预览：支持传统/交互格式、
本地文件和链接批量上传、待传列表、失败重试与原幂等键复用；提供
`checker.cpp` 自动使用特殊比较，交互题识别 `interactor.cpp`。
`temporary-submissions.mjs` 同时验证 1 KiB 预览、完整上传字节、窄屏布局，
以及每批一次验证。可用
`BROWSER_RECAPTCHA_SITE_KEY=fixture bash ci/browser/run.sh ci/browser/temporary-submissions.mjs`
验证启用验证码的流程。

`ci/browser/forks.mjs` 使用本地接口 fixture 验证自定义题号、格式与重名提示、取消不发请求、整题版本复制、失败重试保持幂等、
仅临时提交可复制、数据与配置填充、完整文本编辑、取消/失败保留本地内容及独立文件引用。
不会创建真实题目、提交或文件。

`ci/browser/testdata-workspace.mjs` 验证空默认组的 Subtask/Sum 双向转换、
自定义组保留、可见滑条的鼠标与键盘调整、静默自动保存，以及手动完成时的
单测试点加载遮罩、其他区域可操作、异步回存不覆盖另一个测试点的编辑，
以及文件回存失败后的数据保留。

比赛浏览器回归覆盖五种赛制卡片选择、独立 Info 展开与示例排行榜、宽屏布局、同行数值字段、紧凑题目表格、日历时间范围选择与预填、服务端搜索与选取、创建和编辑、私有个人提交、比赛记录和排行榜分数链接。排行榜由赛制分配；管理者可看 CSP/NOI 实时榜单，普通参赛者遵循赛制，普通选手的 CSP 提交详情仍仅公开编译状态。验证手机布局与搜索弹层不被表格裁剪；使用本地 fixture，不改实际比赛。

临时提交支持直接输入源码、本地代码导入、ZIP/链接中的代码导入后再编辑；浏览器回归验证超过 1 KiB 的源码保持完整、提交失败和重试不丢输入、无需上传代码文件以及复制临时数据后重新编写源码。测试数据仍使用文件上传，预览保持每文件 1 KiB。已随结果返回完整预览的文件不会再次请求预览或验证码；输入/答案沿用后台文件读取验证策略。

整题历史保留唯一恢复按钮，二次确认覆盖取消、Esc、关闭图标和确认后一次请求；预览选项卡不改变恢复范围。桌面与窄屏回归验证题面、题目配置、测试数据选项卡及操作栏固定，右侧内容独立滚动，左侧历史不随之滚动；文件与授权历史只读且保留服务端分页。关闭与翻页采用有可访问名称的 SVG 图标，通用分页、确认弹窗与通知复用同一控件。

题目信息浏览器回归覆盖侧栏异步分数响应：封闭比赛缺失分数、仅顶层或修订层标记隐藏、
普通响应缺失分数、真实零分、编译错误及小数格式。题面先显示后仍应保持可读，隐藏分数
不得参与最高分或被显示为零；同时捕获 Vue 处理后输出到控制台的渲染异常。使用本地接口 fixture。

比赛权限与邀请浏览器回归验证全站授权撤回的确认与取消、单次批量请求、团队授权保留、密码不进入链接、创建后清空密码、邀请历史与禁用、密码错误重试、普通参赛者无管理入口，以及参加比赛不加入团队。题目和比赛共用版本化 ACL 面板，题目原有协作回归继续执行。

`csp-submission-history.mjs` 验证从比赛返回原页面、直达详情的比赛列表回退、整行可点击的历史评测、历史编译日志和源代码，以及编译状态位于编译信息板块。虚拟时钟验证列表/目录/已完成记录不定时重取，编译中的 CSP 仅建立事件连接并在编译完成后立即关闭；普通实时评测继续覆盖逐点推送、断线重连与终态。

`paste-history.mjs` 验证首次保存后的第 1 版历史、详情与历史切换的局部加载遮罩、
过期响应隔离、失败重试、未保存草稿保留及公开历史的访问边界。查看历史不会触发保存。
`search-panels.mjs` 和 `management-search-panels.mjs` 验证共用搜索栏的上下筛选布局、
连体输入框与按钮、窄屏排版，以及搜索参数、服务端分页和主动搜索取消待执行防抖。
这些检查均使用本地接口 fixture，不改动线上账号、文件或其他业务数据。
