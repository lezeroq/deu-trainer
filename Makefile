# Deutsch A1 Wörter. `make` builds dist/deutsch-a1/; AGENTS.md explains the layout and the rules.

PYTHON ?= python3
UV ?= uv
# 8788 is the live service on this machine; tests and previews use another port
PORT ?= 8789
# the build the e2e test runs against: `make e2e-run WEB=<dir>` after `python3 tools/build_app.py <dir>/deutsch-a1`
WEB ?= dist
PYFILES := tools/build_app.py tools/test_build_app.py tools/build_lessons.py tools/validate_lessons.py

.DEFAULT_GOAL := app
.PHONY: app setup lint format test simulate check check-sets serve e2e e2e-run icons clean help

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

check-sets:  ## run the app's own set check on the owner's sets (sets/*.json)
	node tools/check_sets.mjs $(wildcard sets/*.json)

serve: app  ## serve dist/ at http://127.0.0.1:8789/deutsch-a1/ (PORT=... to change)
	$(PYTHON) -m http.server --bind 127.0.0.1 --directory dist $(PORT)

e2e: app e2e-run  ## build, then click through the app in headless Chrome (set CHROME=/path/to/chrome)

e2e-run:  ## click through the build in $(WEB) without building (it serves it itself at $(PORT) and $(PORT)+1)
	node tools/e2e.mjs $(WEB) build/e2e $(PORT)

icons:  ## render the PNG icons from app/icons/icon.svg and assets/icon-square.svg
	node tools/render_icons.mjs

clean:  ## remove dist/ and build/
	rm -rf dist build
