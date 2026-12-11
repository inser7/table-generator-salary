#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

mkdir -p data

docker compose build api dev
docker compose run --rm --no-deps api npm ci
docker compose up -d api dev

echo ""
docker compose ps
echo ""
echo "UI:  http://localhost:${APP_PORT:-5180}"
echo "API: http://localhost:${APP_PORT:-5180}/api/health  (через Vite proxy)"
echo "DB:  ${ROOT}/data/app.sqlite"