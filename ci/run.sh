#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
npm run test
npm run build
python3 ci/nginx-upload.py
bash ci/browser/run.sh
