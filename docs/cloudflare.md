# Cloudflare Pages 部署与 reCAPTCHA

## 部署路径

Cloudflare Pages 通过 GitHub 集成发布前端。将目标提交推送到配置的 upstream 分支，并确认对应的 Pages 部署已完成。

`functions/api.js` 将 `/api` 请求原样交给外部配置的 `API_WORKER` service binding；`functions/api/[[path]].js` 将其余 `/api/*` 路径交给同一个处理函数。这些文件不改写请求 host。Binding 目标和 API 私有运行时配置在此仓库之外管理，不要将凭据写入 Web 文件。

旧版 `scripts/deploy.sh` 和 `scripts/sync.sh` 会构建静态文件并复制到本机 81 端口的 Nginx 站点，不会发布 Cloudflare Pages。

## reCAPTCHA hostname 配置

一次生产登录记录显示，Google 接受了 hostname 为 `hsoj.pages.dev` 的 token，但 API 因请求 host 为 `localhost` 而拒绝。浏览器 token 标识公开站点 hostname；API 收到的上游请求 host 可能不同。

在 API 的 `recaptcha.allowed_hostnames` 设置或 `RECAPTCHA_ALLOWED_HOSTNAMES` 环境变量中，列出使用本站 reCAPTCHA 密钥的公开 hostname。例如：

```yaml
recaptcha:
  allowed_hostnames:
    - hsoj.pages.dev
    - 192.168.0.115
```

值使用不带 scheme、端口或路径的 hostname 或 IP。若使用自定义公开域名，也要明确列出。API 按 hostname 精确匹配；不要使用通配符或任意 forwarded-host 值。列表为空时仍按请求 host 校验。保留 hostname 校验；Google 未返回 hostname 时必须拒绝。

Google reCAPTCHA Console 中 v2 和 v3 site key 的域名列表都应包含实际展示对应密钥的公开 hostname。后端验证密钥只放在 API 部署的私有配置中。前端构建可包含 site key，不得包含 secret key。

API 部署环境变量示例（逗号分隔）：

```dotenv
RECAPTCHA_ALLOWED_HOSTNAMES=hsoj.pages.dev,192.168.0.115
```

API hostname 设置在进程启动时加载；更改后需要重启 API。

`/api/healthz` 只能确认 Pages API 路由能访问后端；`/api/security/recaptcha-policy` 只返回公开策略。这两个接口都不会请求 Google 校验 token，因此 health check 成功不能证明 reCAPTCHA hostname 配置正确。
