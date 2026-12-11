#!/usr/bin/env bash
# Обновляет package-lock.json только внутри Docker (без npm на хосте).
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

docker run --rm \
  -v "${ROOT}:/app" \
  -w /app \
  node:22-bookworm-slim \
  bash -c "apt-get update -qq && apt-get install -y -qq python3 make g++ >/dev/null && npm install"

echo "package-lock.json обновлён."