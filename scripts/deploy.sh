#!/usr/bin/env bash
# HsOJ 前端 Nginx 手动部署：npm run deploy；Cloudflare Pages 通过 Git 集成部署。
#   1) 构建 dist（含类型检查，使用生产站同源 /api 代理）
#   2) sudo 同步 dist → /srv/HsOJ（81 端口生产站的 web 根）
#   3) 安装/刷新 nginx 站点并 reload（首次运行会提示输入 sudo 密码）
set -euo pipefail
cd "$(dirname "$0")/.."

WEB_ROOT=/srv/HsOJ
NGINX_SITE=/etc/nginx/sites-available/hsoj-production

echo "==> npm run build"
VITE_API_BASE_URL=/api VITE_ASSET_MODE="${VITE_ASSET_MODE:-local}" npm run build

echo "==> 同步 dist -> ${WEB_ROOT}"
sudo mkdir -p "${WEB_ROOT}"
sudo rsync -a --delete dist/ "${WEB_ROOT}/"

echo "==> 安装 nginx 站点（81 端口）"
sudo cp deploy/hsoj-production.nginx "${NGINX_SITE}"
sudo ln -sfn "${NGINX_SITE}" /etc/nginx/sites-enabled/hsoj-production

echo "==> 校验并重载 nginx"
sudo nginx -t
sudo systemctl reload nginx

echo "==> 部署完成：http://<本机IP>:81/  （80 端口仍为开发站）"
