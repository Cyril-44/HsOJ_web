#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
npm run test
npm run build
python3 ci/nginx-upload.py
BROWSER_SERVER_MODE=preview bash ci/browser/run.sh

BROWSER_SERVER_MODE=preview BROWSER_RECAPTCHA_SITE_KEY=fixture bash ci/browser/run.sh ci/browser/admin-settings.mjs ci/browser/problem-list-loading.mjs
