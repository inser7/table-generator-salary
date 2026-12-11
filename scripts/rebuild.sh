#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

mkdir -p data

echo "→ Останавливаем контейнеры…"
docker compose down --remove-orphans
docker volume rm ai-table-generator_node_modules 2>/dev/null || true

echo "→ Пересборка образов (без кеша)…"
docker compose build --no-cache api dev

echo "→ Зависимости в volume node_modules…"
docker compose run --rm --no-deps api npm ci

echo "→ Тесты в контейнере…"
docker compose run --rm api npm test

echo "→ Запуск…"
docker compose up -d api dev

echo ""
docker compose ps
echo ""
echo "Готово. UI: http://localhost:${APP_PORT:-5180}"