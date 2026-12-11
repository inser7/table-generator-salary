.PHONY: run rebuild up down logs test build-prod prod ps install-deps

run:
	./scripts/run.sh

rebuild:
	./scripts/rebuild.sh

up: run

down:
	docker compose down

logs:
	docker compose logs -f --tail=100 api dev

ps:
	docker compose ps

test:
	docker compose run --rm api npm test

install-deps:
	./scripts/install-deps.sh

build-prod:
	docker compose --profile prod build app

prod:
	docker compose --profile prod up -d --build app