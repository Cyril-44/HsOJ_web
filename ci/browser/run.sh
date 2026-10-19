#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
if [[ $# -eq 0 ]]; then
  set -- ci/browser/login-persistence.mjs ci/browser/problem-statement.mjs
fi
preview_port="$(node --input-type=module -e 'import net from "node:net";const s=net.createServer();s.listen(0,"127.0.0.1",()=>{console.log(s.address().port);s.close()})')"
VITE_API_BASE_URL=/api VITE_RECAPTCHA_V3_SITE_KEY= VITE_RECAPTCHA_V2_SITE_KEY= node node_modules/vite/bin/vite.js --host 127.0.0.1 --port "$preview_port" --strictPort > /tmp/hsoj-web-ci-vite.log 2>&1 &
preview_pid=$!
cleanup() {
  kill "$preview_pid" 2>/dev/null || true
  wait "$preview_pid" 2>/dev/null || true
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
for attempt in {1..50}; do
  if curl --fail --silent "http://127.0.0.1:$preview_port/" > /dev/null; then break; fi
  kill -0 "$preview_pid"
  sleep 0.2
done
for suite in "$@"; do
  SMOKE_URL="http://127.0.0.1:$preview_port" node "$suite"
done
