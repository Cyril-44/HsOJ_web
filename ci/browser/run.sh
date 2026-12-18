#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
if [[ $# -eq 0 ]]; then
  set -- ci/browser/homepage.mjs ci/browser/login-persistence.mjs ci/browser/registration.mjs ci/browser/problem-statement.mjs ci/browser/statement-autosave.mjs ci/browser/problem-info.mjs ci/browser/editor-permissions.mjs ci/browser/problem-grants.mjs ci/browser/communication.mjs ci/browser/admin-users.mjs ci/browser/admin-logs.mjs ci/browser/admin-batch-browsing.mjs ci/browser/admin-import-domains.mjs ci/browser/admin-judge.mjs ci/browser/problem-submission.mjs ci/browser/ide-workspace.mjs ci/browser/problem-read-performance.mjs ci/browser/contest-workflow.mjs ci/browser/contest-batch-tests.mjs ci/browser/csp-submission-history.mjs ci/browser/output-answers.mjs ci/browser/file-upload.mjs ci/browser/file-delete.mjs ci/browser/personal-drive.mjs ci/browser/problem-file-history.mjs ci/browser/submission-progress.mjs ci/browser/submission-artifacts.mjs ci/browser/submission-case-grid.mjs ci/browser/submission-child-batch-detail.mjs ci/browser/temporary-submissions.mjs ci/browser/forks.mjs ci/browser/testdata-workspace.mjs
  set -- "$@" ci/browser/submission-sharing.mjs
  set -- "$@" ci/browser/social.mjs ci/browser/team-members.mjs ci/browser/team-detail-route-transition.mjs
  set -- "$@" ci/browser/paste-history.mjs ci/browser/admin-trash.mjs ci/browser/content-workspace.mjs ci/browser/submission-url-pagination.mjs ci/browser/search-panels.mjs ci/browser/management-search-panels.mjs
  set -- "$@" ci/browser/account-navigation.mjs ci/browser/markdown-attachments.mjs ci/browser/audit-log-groups.mjs
  set -- "$@" ci/browser/favorites.mjs ci/browser/problem-sets.mjs ci/browser/site-pages.mjs ci/browser/problem-history.mjs ci/browser/download-progress.mjs ci/browser/page-transition-ripple.mjs ci/browser/statistics.mjs ci/browser/virtual-contest.mjs ci/browser/tank-trouble.mjs
fi

server_mode="${BROWSER_SERVER_MODE:-dev}"
if [[ "$server_mode" != "dev" && "$server_mode" != "preview" ]]; then
  echo "Unsupported BROWSER_SERVER_MODE: $server_mode (expected 'dev' or 'preview')" >&2
  exit 1
fi

vite_env=(
  "VITE_API_BASE_URL=/api"
  "VITE_USE_MOCK=false"
  "VITE_ASSET_MODE=local"
  "VITE_HITOKOTO_ENABLED=true"
  "VITE_HITOKOTO_API_URL=${VITE_HITOKOTO_API_URL:-https://quotes.fixture.invalid/v1}"
  "VITE_RECAPTCHA_V3_SITE_KEY=${BROWSER_RECAPTCHA_SITE_KEY:-}"
  "VITE_RECAPTCHA_V2_SITE_KEY=${BROWSER_RECAPTCHA_SITE_KEY:-}"
  "VITE_BROWSER_CI_HOOKS=true"
)

preview_port="$(node --input-type=module -e 'import net from "node:net";const s=net.createServer();s.listen(0,"127.0.0.1",()=>{console.log(s.address().port);s.close()})')"
preview_pid=""
preview_dist=""
cleanup() {
  if [[ -n "$preview_pid" ]]; then
    kill "$preview_pid" 2>/dev/null || true
    wait "$preview_pid" 2>/dev/null || true
  fi
  if [[ -n "$preview_dist" ]]; then
    rm -rf "$preview_dist" 2>/dev/null || true
  fi
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

if [[ "$server_mode" == "preview" ]]; then
  preview_dist="$(mktemp -d "${TMPDIR:-/tmp}/hsoj-web-ci-dist.XXXXXX")"
  if ! env "${vite_env[@]}" node --max-old-space-size=4096 node_modules/vite/bin/vite.js build --outDir "$preview_dist" --emptyOutDir > /tmp/hsoj-web-ci-vite-build.log 2>&1; then
    cat /tmp/hsoj-web-ci-vite-build.log >&2
    exit 1
  fi
  env "${vite_env[@]}" node node_modules/vite/bin/vite.js preview --outDir "$preview_dist" --host 127.0.0.1 --port "$preview_port" --strictPort > /tmp/hsoj-web-ci-vite.log 2>&1 &
  preview_pid=$!
else
  env "${vite_env[@]}" node node_modules/vite/bin/vite.js --host 127.0.0.1 --port "$preview_port" --strictPort > /tmp/hsoj-web-ci-vite.log 2>&1 &
  preview_pid=$!
fi

ready=0
for attempt in {1..50}; do
  if curl --fail --silent "http://127.0.0.1:$preview_port/" > /dev/null; then
    ready=1
    break
  fi
  kill -0 "$preview_pid"
  sleep 0.2
done
if [[ "$ready" -ne 1 ]]; then
  cat /tmp/hsoj-web-ci-vite.log >&2
  exit 1
fi

SMOKE_URL="http://127.0.0.1:$preview_port" node ci/browser/warmup.mjs

for suite in "$@"; do
  SMOKE_URL="http://127.0.0.1:$preview_port" node "$suite"
done
