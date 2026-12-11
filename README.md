# ai-table-generator

Текст отчёта → таблица → PNG. **Настройки и история в SQLite** (`data/app.sqlite` на хосте через Docker volume).

## Docker

```bash
cd ~/projects/ai-table-generator
cp .env.example .env   # опционально OPENROUTER_API_KEY
chmod +x scripts/*.sh
make run               # сборка и запуск (только Docker)
# make rebuild         # полная пересборка + тесты
```

- UI: http://localhost:5180 (порт `APP_PORT` в `.env`)  
- API: http://localhost:5180/api/health (прокси Vite → контейнер `api`)  
- База: `./data/app.sqlite` (картинки — BLOB в таблице `history`)

```bash
make test
make logs
make prod      # один контейнер: API + статика, порт 8089
make down
```

На хосте **не запускать** `npm` — только `make` / `docker compose`.

## API (кратко)

| Метод | Путь | Назначение |
|--------|------|------------|
| GET/PUT | `/api/settings` | ставка, ключ OpenRouter, модель проверки |
| GET/POST/DELETE | `/api/history` | список / сохранение / очистка |
| GET | `/api/history/:id/image` | PNG из БД |
| POST | `/api/verify` | проверка парсинга через OpenRouter |