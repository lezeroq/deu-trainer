# Deutsch A1 Wörter. `make` builds dist/deutsch-a1/; AGENTS.md explains the layout and the rules.

PYTHON ?= python3
UV ?= uv
# 8788 is the live service on this machine; tests and previews use another port
PORT ?= 8789
PYFILES := tools/build_app.py tools/test_build_app.py

.DEFAULT_GOAL := app
.PHONY: app setup lint format test simulate check serve e2e icons clean help

help:  ## list the targets
	@grep -E '^[a-z0-9-]+:.*## ' $(MAKEFILE_LIST) | sed 's/:.*## /\t/' | expand -t 12

app:  ## build the app into dist/deutsch-a1/
	$(PYTHON) tools/build_app.py

setup:  ## install the linters, formatters and the e2e test driver
	npm ci
	$(UV) sync

lint:  ## check formatting, lint and type-check (no changes)
	$(UV) run black --check --quiet $(PYFILES)
	$(UV) run isort --check-only --quiet $(PYFILES)
	npx pyright
	npx eslint .
	npx prettier --check --log-level warn .

format:  ## format and auto-fix everything
	$(UV) run isort --quiet $(PYFILES)
	$(UV) run black --quiet $(PYFILES)
	npx eslint --fix .
	npx prettier --write --log-level warn .

test:  ## unit tests: learning engine, exercises, statistics, import check, interface strings, build
	node --test --test-reporter=spec tools/unit.test.mjs
	$(PYTHON) tools/test_build_app.py

simulate:  ## play a virtual learner against the engine and the real word list (ARGS=--help for options)
	$(PYTHON) tools/build_app.py >/dev/null
	node tools/simulate.mjs $(ARGS)

check: lint test  ## lint and unit-test; run before every commit

serve: app  ## serve dist/ at http://127.0.0.1:8789/deutsch-a1/ (PORT=... to change)
	$(PYTHON) -m http.server --bind 127.0.0.1 --directory dist $(PORT)

e2e: app  ## click through the built app in headless Chrome (set CHROME=/path/to/chrome)
	@$(PYTHON) -m http.server --bind 127.0.0.1 --directory dist $(PORT) >/dev/null 2>&1 & pid=$$!; \
	sleep 1; node tools/e2e.mjs http://127.0.0.1:$(PORT)/deutsch-a1/ build/e2e; status=$$?; \
	kill $$pid; exit $$status

icons:  ## render the PNG icons from app/icons/icon.svg and assets/icon-square.svg
	node tools/render_icons.mjs

clean:  ## remove dist/ and build/
	rm -rf dist build
