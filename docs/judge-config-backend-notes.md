# 类型化评测配置：后端联调修复项

前端已经按 `api/openapi.yaml` 发送严格的 typeConfig，并为普通提交与比赛提交按通信模式选择单份/双份源码。以下问题来自本地后端代码核对，尚未使用真实部署进行联调；本次没有修改后端。

## 1. 修复仅提供一侧 wrap 时被拒绝

`internal/problem/judgeconfig.go` 对 `Wrap.Prepend.present()` 和 `Wrap.Append.present()` 无条件调用；缺省指针会报 asset is required。因此合法的仅 prepend / 仅 append 配置被拒绝。

请保持至少提供一个片段的检查，但只对非 nil 的片段调用 present()。显式提供的空对象仍应失败。补充仅 prepend、仅 append、同时存在、两者缺省及显式空对象的测试。不要要求前端伪造另一侧源码。

## 2. 在服务端隐藏机密代码资产

`internal/api/router.go` 的 problem handler 调用 `Service.Problem`；`internal/problem/service.go` 的 Problem 对所有可读用户返回同一个 detailLocked 结果，包括当前版本和历史 revisions。当前展示页虽只渲染交互提示、头文件名称与 wrap 提示，浏览器网络响应仍可能包含 checker/interactor/harness 内联源码及其 fileId。

请对非题目管理者返回安全的题面/提交配置投影，并检查列表、历史版本及恢复响应等读取入口。不要只依赖前端隐藏。至少保留 typeCode、communication.mode、头文件名称与是否启用 wrap，使前端能决定提交形态和显示编译提示；管理接口保留完整 typeConfig。将读者响应类型与管理响应类型明确写入 OpenAPI。新增测试证明非管理者响应（含历史版本）不含机密源码和资产引用。

代码资产上传当前使用关联题目的 testdata 分类，默认不允许下载，不使用任何登录用户均可下载的 assets 分类。仍应确保机密代码文件不能通过其他文件接口绕过权限。

## 3. 提供比赛内可读取的安全提交配置

当前 ContestProblem 只包含 label/problemSlug 等，缺少 typeCode 和通信 mode；普通 `GET /problems/{slug}` 走 canReadLocked，不包含比赛临时权限，而提交端通过 contestProblemStore 获得临时权限。这导致只有比赛临时权限的用户能提交，却不能确定应显示一个还是两个编辑器。

建议在比赛详情的题目项增加安全的提交配置投影，或提供按 contestId + problemLabel 获取题面/提交配置的接口，并按照比赛报名、时间和可见性规则授权。不要开放私有题普通全局读取权限，也不要返回 interactor/harness/checker 代码。请更新 OpenAPI 后同步前端调用。

前端当前使用已定义的题目详情接口，获取失败时显示错误与重试并禁止提交，避免猜测通信模式而提交错误请求。比赛内私有题完整可用性需要上述后端支持。
