# Phase 1: Tooling — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Vite, Svelte 5, TypeScript, lint guards and CI are in place; Vite builds today's app unchanged and the full
browser test passes against that build.

**Architecture:** `tools/build_app.py` stays the one build entry point (`make`, `make e2e`, `make deploy-build` call
it). It runs `vite build` for the interface, then writes the data, the owner's sets, `js/version.js` and `sw.js` as
today. A second page, `next.html`, mounts an empty Svelte 5 component: the place where phases 4–5 grow the new
interface. ESLint enforces the guards and the layer rule of the design.

**Tech Stack:** Node 22, Vite, Svelte 5 (runes), TypeScript (strict), svelte-check, ESLint 10 with
typescript-eslint and eslint-plugin-svelte, Prettier with prettier-plugin-svelte, Puppeteer (existing e2e), Python 3
(existing build).

**Spec:** `docs/design/ARCHITECTURE.md` (phase 1 of "Phases"). Read it and `AGENTS.md` first.

## Global Constraints

- Branch `lezeroq/YOLO-svelte-typescript`. Never touch `main`, never push.
- No file in `app/js/` changes in this phase. The old app is built as it is.
- Stored data, backup, set files, URLs and the service worker's behaviour do not change (ARCHITECTURE "Compatibility
  with `main`").
- Dependencies: exactly the ones in ARCHITECTURE "New dependencies", as `devDependencies` except `svelte`
  (`dependencies`). Exact versions (no `^`), each published at least 14 days before you install it
  (`npm view <pkg> time`). Nothing else.
- TypeScript: `strict`, `noUncheckedIndexedAccess`, `verbatimModuleSyntax`, `erasableSyntaxOnly`,
  `allowImportingTsExtensions`, `noEmit`. Unit tests run as `.ts` files under Node 22's built-in type stripping, no
  loader, no test framework.
- `make`, `make check`, `make e2e`, `make e2e-run`, `make serve`, `make deploy-build` keep their names and meaning.
- Ports: tests and `make serve` use 8789 (e2e also 8790). Never write into `dist/` from a test; never touch port 8788.
- Commits in the worktree, unsigned: `git -c commit.gpgsign=false commit`. Author as configured in the repo. No
  `Co-Authored-By` or other trailers.

## Review Focus

1. **The update banner on the phone.** The bundle must load `js/version.js` at run time (not inline it), and that
   file's `VERSION` must equal the `VERSION` in `sw.js`, or the app shows a wrong version or never sees an update.
   Pinned by a build test in Task 2.
2. **Vite empties its output folder.** The data (`data/sets/`), `set-format.txt`, the owner's `sets/` and `sw.js` must
   be written after `vite build`, or they vanish. Pinned by a build test in Task 2.
3. **The precache list.** With hashed file names every build has a new list; it must hold every built file except
   `sw.js` and `sets/`, or the app breaks offline after an update. Pinned by a build test in Task 2; the e2e offline
   check covers the rest.
4. **Served under a path.** The app lives at `/deu-trainer/` (and in tests at `/deu-trainer/` on 8789). Built
   references must be relative (`base: "./"`), so the same build works under any path. Pinned by a build test in
   Task 2.
5. **A branch push must never deploy.** The `build` and `deploy` jobs run only for `refs/heads/main`. Pinned in Task 4
   by a check of the workflow file.

---

### Task 1: Dependencies, TypeScript and the `src/` skeleton

**Files:**

- Modify: `package.json`, `package-lock.json`
- Create: `tsconfig.json`, `svelte.config.js`, `src/main.ts`, `src/ui/App.svelte`, `src/env.d.ts` (only if
  svelte-check needs it)
- Modify: `Makefile` (target `typecheck`, part of `lint`), `.prettierrc.json` (the Svelte plugin)

**Interfaces:**

- Produces: `src/main.ts` mounts `App` from `src/ui/App.svelte` with `mount(App, { target })` into
  `document.getElementById("app")`; `App.svelte` takes no props and renders a `<main>` with an `<h1>` holding
  "deu-trainer". `make typecheck` runs `npx tsc --noEmit -p tsconfig.json` and `npx svelte-check --fail-on-warnings`.

- [ ] **Step 1:** Add the dependencies of the Global Constraints with `npm install --save-exact`.
- [ ] **Step 2:** Write `tsconfig.json` with the options of the Global Constraints, `target` and `lib` ES2022 + DOM,
      `moduleResolution: "bundler"`, `include: ["src", "tools/**/*.ts"]`. `app/` is not included (old JavaScript,
      not type-checked).
- [ ] **Step 3:** Write `src/main.ts` and `src/ui/App.svelte` as in Interfaces. Use `<script lang="ts">`.
- [ ] **Step 4:** Add the `typecheck` target to the Makefile and to `lint`. Run: `make typecheck`. Expected: exit 0,
      svelte-check reports 0 errors and 0 warnings.
- [ ] **Step 5:** Run: `make check`. Expected: exit 0.
- [ ] **Step 6:** Commit: "Tooling: TypeScript, Svelte 5 and an empty src/".

### Task 2: Vite builds the old app and the new page

**Files:**

- Create: `vite.config.ts`
- Modify: `tools/build_app.py` (`copy_app`, `app_files`, `build_sw`, `main`), `tools/test_build_app.py`
- Create: `app/next.html` (or the place Vite's root requires; it is the page of the new interface)
- Modify: `Makefile` only if a target needs it

**Interfaces:**

- Consumes: `src/main.ts` (Task 1).
- Produces: `python3 tools/build_app.py [out]` writes into `out` (default `dist/deu-trainer/`): Vite's output for the
  pages `index.html` (today's app) and `next.html` (the new one), the static files at their current paths
  (`icons/*`, `manifest.webmanifest`), `set-format.txt`, `data/sets/*.json`, `sets/*.json`, `js/version.js`,
  `sw.js`. Vite runs with `root` at `app/`, `base: "./"`, the output folder from the command line, and
  `js/version.js` external: the bundle imports it at run time.

Decisions the code must follow:

- `build_app.py` runs Vite first (`npx vite build --outDir <out>` through `subprocess`, failing the build on a
  non-zero exit), then everything it writes today, in today's order after `copy_app`.
- `js/version.js` stays outside the bundle and outside the hash, as today. Its path in the output must be the one the
  bundle's import resolves to.
- The version hash and the precache list are computed over the files Vite wrote plus the data, as `app_files()` does
  today (still excluding `sw.js`, `js/version.js` and `sets/`). `./` stays the first entry of the list; `next.html`
  is precached too.

- [ ] **Step 1: Write the failing build tests** in `tools/test_build_app.py`, on a build into a temporary folder:
  - `test_vite_output_and_data_coexist`: after a build, `index.html`, `next.html`, `set-format.txt`,
    `data/sets/index.json`, `manifest.webmanifest`, `icons/icon-192.png` and `sw.js` all exist.
  - `test_version_is_loaded_at_run_time`: some built `.js` file other than `js/version.js` contains an import of a
    path ending in `version.js`; that path, resolved from the importing file's folder, is an existing file; its
    `VERSION` equals the `VERSION` in `sw.js`.
  - `test_precache_lists_every_built_file`: the `ASSETS` of `sw.js` equal `["./", "js/version.js"]` plus every file
    under the output except `index.html`, `sw.js`, `js/version.js` and `sets/*`, sorted as today.
  - `test_built_references_are_relative`: no `src=` or `href=` in `index.html` or `next.html` starts with `/`.
  - Keep the existing tests; adjust only those that assumed a plain copy of `app/`.
- [ ] **Step 2:** Run: `python3 tools/test_build_app.py`. Expected: the new tests fail.
- [ ] **Step 3:** Write `vite.config.ts` and change `build_app.py` as decided above.
- [ ] **Step 4:** Run: `python3 tools/test_build_app.py`. Expected: all pass.
- [ ] **Step 5:** Run the full browser test against a build outside `dist/`:
      `python3 tools/build_app.py build/p1/deu-trainer && make e2e-run WEB=build/p1`. Expected: last line
      `no problems`.
- [ ] **Step 6:** Add one check to `tools/e2e.mjs`: opening `next.html` shows an `h1` with the text "deu-trainer" and
      logs no console error. Run step 5 again. Expected: `no problems`.
- [ ] **Step 7:** Run: `make check`. Expected: exit 0.
- [ ] **Step 8:** Commit: "Build: Vite builds the app; next.html for the new interface".

### Task 3: Lint guards and the layer rule

**Files:**

- Modify: `eslint.config.js`
- Create: `tools/lint_guards.test.ts`
- Modify: `Makefile` (`test` runs the new test)

**Interfaces:**

- Produces: ESLint config with these rules for `src/**/*.{ts,svelte}`, and a test that proves each one fires.

Rules:

| Rule                                                         | Applies to                                                                          |
| ------------------------------------------------------------ | ----------------------------------------------------------------------------------- |
| No `innerHTML`, `outerHTML` (read or write), no `insertAdjacentHTML`, no `document.write` | `src/**` (`no-restricted-properties`, `no-restricted-syntax`)          |
| No `{@html}`                                                 | `src/**/*.svelte` (`svelte/no-at-html-tags`)                                       |
| `src/domain/` imports nothing from `data`, `app`, `platform`, `ui`, `i18n`, nor `svelte` | `src/domain/**`                                                    |
| `src/data/` imports nothing from `app`, `platform`, `ui`, nor `svelte`                   | `src/data/**`                                                      |
| `src/app/` imports nothing from `platform`, `ui`, nor `svelte`                           | `src/app/**`                                                       |
| `src/platform/` imports nothing from `ui`                                                | `src/platform/**`                                                  |
| `src/ui/` imports nothing from `data` or `platform` (it gets them through `app`)         | `src/ui/**`                                                        |

`src/main.ts` is the composition root and may import every layer. The old `app/js/` keeps today's rules only.
typescript-eslint's recommended type-aware rules apply to `src/**/*.ts`; eslint-plugin-svelte's recommended rules
to `src/**/*.svelte`.

- [ ] **Step 1: Write the failing test** `tools/lint_guards.test.ts` with `node:test`, using the `ESLint` class and
      `lintText(code, { filePath })` on in-memory snippets:
  - `el.innerHTML = s` in `src/ui/x.ts` → an error; the same for reading `el.outerHTML` and for
    `el.insertAdjacentHTML("beforeend", s)`.
  - `{@html s}` in `src/ui/X.svelte` → an error.
  - `import { x } from "../data/store.ts"` in `src/domain/engine.ts` → an error; likewise one forbidden import for
    each row of the table.
  - Allowed: `import type { Learn } from "../domain/types.ts"` in `src/data/store.ts`, and every layer imported in
    `src/main.ts` → no error.
  - A clean Svelte component with `$props()` and an `interface Props` → no error.
- [ ] **Step 2:** Run: `node --test tools/lint_guards.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Write the rules into `eslint.config.js`.
- [ ] **Step 4:** Run: `node --test tools/lint_guards.test.ts`. Expected: PASS.
- [ ] **Step 5:** Add the test to `make test`. Run: `make check`. Expected: exit 0.
- [ ] **Step 6:** Commit: "Lint: no HTML from strings, and imports follow the layers".

### Task 4: CI runs every check on the branch and never deploys from it

**Files:**

- Modify: `.github/workflows/deploy.yml`
- Create: `tools/deploy/test-workflow.sh` (or a case in `tools/deploy/test-needs-deploy.sh`), run by `make test`

**Interfaces:**

- Produces: on a push to `main` everything works as today; on a push to a branch matching `lezeroq/**` only the
  `check` job runs.

Decisions:

- `on.push.branches: [main, "lezeroq/**"]`.
- The `check` job: `make setup`, `make check`, then the browser test against a build outside `dist/`
  (`python3 tools/build_app.py build/ci/deu-trainer && make e2e-run WEB=build/ci`, `CHROME=$(which google-chrome)`),
  and on failure uploads `build/e2e/` as an artifact (retention 3 days).
- The `changes` and `build` jobs get `if: github.ref == 'refs/heads/main'` in addition to what they have. `deploy`
  already has it; keep it. The `build` job runs `npm ci` before `make deploy-build`, because the build now needs Vite.
- Keep every existing comment true; update the header comment for the branch pushes.

- [ ] **Step 1: Write the failing check**: a shell test that reads the workflow and asserts that the `build` and
      `deploy` jobs each have an `if:` containing `github.ref == 'refs/heads/main'`, that `push.branches` holds exactly
      `main` and `lezeroq/**`, and that no `pull_request` trigger exists. Use Python's standard library or `grep`,
      no new dependency.
- [ ] **Step 2:** Run it. Expected: FAIL (the `build` job has no ref check yet).
- [ ] **Step 3:** Change the workflow.
- [ ] **Step 4:** Run it. Expected: PASS. Run `make check`. Expected: exit 0.
- [ ] **Step 5:** Commit: "CI: checks and the browser test on branch pushes; deploy from main only".

### Task 5: The notes for the next phases

**Files:**

- Modify: `AGENTS.md`
- Modify: `docs/design/IMPLEMENTATION.md` (only for a deviation from this plan or the design)

- [ ] **Step 1:** In `AGENTS.md`, add `src/`, `vite.config.ts`, `tsconfig.json`, `next.html` to the layout table and
      `make typecheck` to the commands; say that the old `app/` is built by Vite during the rewrite and is replaced
      in phase 7 (ARCHITECTURE.md). Correct the line that says `dist/` is served live on port 8788: the service on
      that port serves another folder, and branch builds go to `build/`, never `dist/`. Do not rewrite other rules
      yet.
- [ ] **Step 2:** Run: `make check`. Expected: exit 0.
- [ ] **Step 3:** Commit: "Notes: the rewrite's layout and commands in AGENTS.md".

## Done

- `make check` exits 0; the full browser test against a build in `build/` ends with `no problems`.
- `git diff main -- app/js` is empty.
- Report: the commit hashes, the exact versions installed, the last lines of `make check` and of the browser test,
  and any deviation (also noted in `docs/design/IMPLEMENTATION.md`).
