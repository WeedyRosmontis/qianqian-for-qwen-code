#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")"
test -f node_modules/@qwen-code/qwen-code/cli-entry.js || npm ci --ignore-scripts --no-audit --no-fund
test -f desktop/node_modules/electron/cli.js || npm ci --prefix desktop --ignore-scripts --no-audit --no-fund
npm run desktop -- "$@"
