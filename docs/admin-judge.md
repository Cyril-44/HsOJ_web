# 管理员判题运行状态（/admin/judge）

## 权限边界

- 仅对处于 active 状态的全站平台管理员（`role === 'admin' && isActive !== false`）可见并开放接口访问。
- 拥有 `admin.submissions.view` 等局部管理能力的 Moderator 与非活跃管理员仅看到无权限提示，不会触发任何 `/admin/judge/*` 请求。
- 队列条目仅展示运行态标识与调度信息，不包含源码、测试数据或凭证。

## 轮询与遥测异常语义

- 启用状态且页面可见时，每 5 秒非重叠轮询 `GET /admin/judge/workers` 与 `GET /admin/judge/queue`。
- 浏览器标签页切换至后台（`document.hidden === true`）时自动暂停定时轮询；恢复可见时立即刷新并恢复定时器。
- 当 `/admin/judge/workers` 返回 `503 judge_telemetry_unavailable` 时，页面明确提示 Redis 遥测不可用，不将在线 Worker 数量解释或展示为 0 离线。

## 作业终止与幂等重试

- 终止按钮要求填写审计理由后调用 `POST /admin/judge/queue/{jobId}/terminate`，携带 `Idempotency-Key`。
- 成功响应表示 PostgreSQL 事务已将作业标记为 `failed/system_error`（消息 `terminated by admin`），Worker 中断最多可能有数秒延迟。
- 若返回 `409 judge_job_not_active` 或 `404 not_found`，页面清除重试状态并刷新队列。
- 若遇到超时或 `503` 等瞬态失败，页面保留同一 `Idempotency-Key` 并提供一键重试按钮以安全确认终止结果。
