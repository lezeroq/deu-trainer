# deu-trainer. `make` builds dist/deu-trainer/; AGENTS.md explains the layout and the rules.

PYTHON ?= python3
UV ?= uv
# tests and previews use this port (8788 is kept free for a long-running local server)
PORT ?= 8789
# the build the e2e test runs against: `make e2e-run WEB=<dir>` after `python3 tools/build_app.py <dir>/deu-trainer`
WEB ?= dist
# what `make main-app` builds: the app phones run, unchanged, which `make upgrade` installs first
MAIN_REF ?= main
# every Node script of tools/ runs through the .ts hook (tools/ts-hooks.mjs), so it may import src/**/*.ts on any
# Node 22: Ubuntu's node cannot strip types (docs/design/IMPLEMENTATION.md). The path is absolute: it works from
# any folder. tools/build_app.py runs tools/check_sets.mjs the same way.
NODE := node --import $(abspath tools/ts-register.mjs)
# the owner's lessons sets: every data/lessons/<set id>/ with a words.json (tools/validate_lessons.py --set <set id>)
LESSON_SETS := $(patsubst data/lessons/%/words.json,%,$(wildcard data/lessons/*/words.json))
PYFILES := tools/build_app.py tools/test_build_app.py tools/build_lessons.py tools/test_build_lessons.py \
	tools/validate_lessons.py tools/test_validate_lessons.py tools/validate_words.py tools/fsrs_vectors.py \
	tools/deploy/test_workflow.py

.DEFAULT_GOAL := app
.PHONY: app setup lint typecheck format test validate simulate check check-sets serve e2e e2e-run main-app upgrade \
	icons clean help

help:  ## list the targets
	@grep -E '^[a-z0-9-]+:.*## ' $(MAKEFILE_LIST) | sed 's/:.*## /\t/' | expand -t 12

app:  ## build the app into dist/deu-trainer/
	$(PYTHON) tools/build_app.py

setup:  ## install the linters, formatters and the e2e test driver
	npm ci
	$(UV) sync

lint: typecheck  ## check formatting, lint and type-check (no changes)
	$(UV) run black --check --quiet $(PYFILES)
	$(UV) run isort --check-only --quiet $(PYFILES)
	npx pyright
	npx eslint .
	npx prettier --check --log-level warn .

typecheck:  ## type-check TypeScript and Svelte (src/ without Node types, tools/**/*.ts with them)
	npx tsc --noEmit -p tsconfig.json
	npx tsc --noEmit -p tsconfig.tools.json
	npx svelte-check --fail-on-warnings

format:  ## format and auto-fix everything
	$(UV) run isort --quiet $(PYFILES)
	$(UV) run black --quiet $(PYFILES)
	npx eslint --fix .
	npx prettier --write --log-level warn .

# the unit tests are every tools/**/*.test.ts (the glob is Node's, not the shell's: quoted; Node skips node_modules/)
test:  ## unit tests: learning engine, exercises, statistics, import check, interface strings, build, lint guards, CI
	$(NODE) --test --test-reporter=spec 'tools/**/*.test.ts'
	$(PYTHON) tools/test_build_app.py
	$(PYTHON) tools/test_build_lessons.py
	$(PYTHON) tools/test_validate_lessons.py
	bash tools/deploy/test-needs-deploy.sh
	$(PYTHON) tools/deploy/test_workflow.py

simulate:  ## play a virtual learner against the engine and the real word list (ARGS=--help for options)
	$(PYTHON) tools/build_app.py >/dev/null
	$(NODE) tools/simulate.mjs $(ARGS)

# every lessons set is checked, then the recipe fails if one of them did; a set's example files not written yet are
# listed, not a problem
validate:  ## check the word list and the content: words, glosses, forms, conj, example sentences and translations
	cd tools && $(PYTHON) validate_words.py
	$(PYTHON) tools/validate_examples.py
	status=0; for id in $(LESSON_SETS); do $(PYTHON) tools/validate_lessons.py --set $$id || status=1; done; exit $$status

check: lint test validate  ## lint, unit-test and validate; run before every commit

check-sets:  ## run the app's own set check on the owner's sets (sets/*.json)
	$(NODE) tools/check_sets.mjs $(wildcard sets/*.json)

serve: app  ## serve dist/ at http://127.0.0.1:8789/deu-trainer/ (PORT=... to change)
	$(PYTHON) -m http.server --bind 127.0.0.1 --directory dist $(PORT)

e2e: app e2e-run  ## build, then click through the app in headless Chrome (set CHROME=/path/to/chrome)

e2e-run:  ## click through the app of the build in $(WEB) without building (port $(PORT), $(PORT)+1)
	$(NODE) tools/e2e.mjs $(WEB) build/e2e $(PORT)

# main's app as main builds it: from a detached worktree build/main-src of $(MAIN_REF), removed again whether the
# build passed or not (the recipe keeps the build's exit status). The worktree gets a link to the repository's
# node_modules (when there is one and the worktree has none), for a $(MAIN_REF) whose build runs Vite; the link is
# removed before the worktree, so nothing follows it.
main-app:  ## build $(MAIN_REF)'s app, unchanged, into build/main/deu-trainer (what make upgrade installs first)
	if [ -L build/main-src/node_modules ]; then rm build/main-src/node_modules; fi
	git worktree remove --force build/main-src 2>/dev/null || true
	rm -rf build/main-src
	git worktree prune
	rm -rf build/main
	git worktree add --detach build/main-src $(MAIN_REF)
	if [ -d node_modules ] && [ ! -e build/main-src/node_modules ]; then \
		ln -s $(abspath node_modules) build/main-src/node_modules; fi
	status=0; (cd build/main-src && $(PYTHON) tools/build_app.py $(abspath build/main)/deu-trainer) || status=$$?; \
		if [ -L build/main-src/node_modules ]; then rm build/main-src/node_modules; fi; \
		git worktree remove --force build/main-src; git worktree prune; exit $$status
	@echo "main-app: $(MAIN_REF) is $$(git rev-parse $(MAIN_REF))"

# The upgrade gate (tools/e2e_upgrade.mjs): main's app installed in three fresh profiles with progress and an added
# set, then the server switched to the build in $(WEB): the app open across the deploy, opened anew after it, and
# opened anew after every page of it closed while the new version waited
upgrade: main-app  ## install main's app, then update it to the build in $(WEB) as a phone does (banner, reload, cache, progress, offline)
	$(NODE) tools/e2e_upgrade.mjs build/main $(WEB) build/upgrade $(PORT)

icons:  ## render the PNG icons from public/icons/icon.svg and assets/icon-square.svg
	$(NODE) tools/render_icons.mjs

clean:  ## remove dist/ and build/
	rm -rf dist build

# ---- deploy: Cloudflare Workers static assets (wrangler.jsonc, tools/deploy/, .github/workflows/) -----------
# `make deploy` builds the app into build/deploy/site/ (served at the site's root; deploy.sh adds the redirects of
# the old /deu-trainer/ address) and uploads it with the pinned wrangler of tools/deploy/. Settings and token come
# from the environment or from $(DEPLOY_ENV_FILE); tools/deploy/deploy.sh lists them. CI runs the same two halves
# in two jobs: deploy-build without secrets, deploy-upload with them.
DEPLOY_SITE := build/deploy/site
DEPLOY_ENV_FILE ?= $(HOME)/.config/artsiomkaval-deploy/deu-trainer.env
DEPLOY_SH = DEPLOY_ENV_FILE=$(DEPLOY_ENV_FILE) tools/deploy/deploy.sh
.PHONY: deploy deploy-build deploy-upload deploy-dry-run deploy-tools

deploy: deploy-build deploy-tools  ## build and upload to Cloudflare (needs the settings and the token)
	$(DEPLOY_SH)

deploy-build:  ## build what deploy uploads into build/deploy/site/
	rm -rf $(DEPLOY_SITE)
	$(PYTHON) tools/build_app.py $(DEPLOY_SITE)

deploy-upload: deploy-tools  ## upload build/deploy/site/ as it is (CI's deploy job)
	$(DEPLOY_SH)

deploy-dry-run: deploy-build deploy-tools  ## build and run wrangler deploy --dry-run (no token or settings)
	$(DEPLOY_SH) --dry-run
	@test -f $(DEPLOY_SITE)/index.html || { echo "deploy-dry-run: no index.html at the site's root" >&2; exit 1; }
	@grep -qxE '/deu-trainer https://[a-z0-9.-]+/ 301' $(DEPLOY_SITE)/_redirects && \
		grep -qxE '/deu-trainer/\* https://[a-z0-9.-]+/:splat 301' $(DEPLOY_SITE)/_redirects || \
		{ echo "deploy-dry-run: _redirects lacks the /deu-trainer rules" >&2; exit 1; }

deploy-tools: tools/deploy/node_modules/.package-lock.json  ## install the pinned wrangler (no install scripts)

tools/deploy/node_modules/.package-lock.json: tools/deploy/package-lock.json
	npm ci --prefix tools/deploy --ignore-scripts --no-audit --no-fund
# ---- end deploy ---------------------------------------------------------------------------------------------
