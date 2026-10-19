#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
npm run test
npm run build
bash ci/browser/run.sh
