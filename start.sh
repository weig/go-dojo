#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
if [[ "${1:-start}" == start ]]; then
  if ! command -v node >/dev/null || ! command -v npm >/dev/null || ! node -e 'process.exit(Number(process.versions.node.split(".")[0]) >= 24 ? 0 : 1)'; then
    echo '请先安装 Node.js 24 或更新版本（含 npm）' >&2
    exit 1
  fi
  if [[ ! -x node_modules/.bin/vite || package-lock.json -nt node_modules/.package-lock.json ]]; then
    npm ci --include=dev --no-audit --no-fund
  fi
  npm run build
fi
exec ./godojo "${1:-start}"
