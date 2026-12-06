# Phase 2: Domain to TypeScript, Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The seven pure modules (`fsrs`, `exercises`, `forms`, `engine`, `sets`, `stats`, `drills`) move from
`app/js/*.js` to `src/domain/*.ts` with their logic unchanged, and the old app and every tool use the TypeScript copy.

**Architecture:** One copy of each module at all times: a task creates `src/domain/<m>.ts`, deletes
`app/js/<m>.js` and points every importer (`app/js/*.js`, `tools/*`) at the `.ts` file. Vite bundles `.ts`
imported from `app.js`; Node scripts load it through the `.ts` hook (`tools/ts-hooks.mjs`). The types of stored
data live in `src/domain/types.ts`. Before the move, the purity lint is completed (phase-1 leftovers).

**Tech Stack:** TypeScript 6.0.3 (strict, `noUncheckedIndexedAccess`, `verbatimModuleSyntax`,
`erasableSyntaxOnly`), ESLint with typescript-eslint 8.73.0, `node:test`, Vite 8.3.8.

**Spec:** `docs/design/ARCHITECTURE.md` (phases 2 and "Compatibility with `main`"), `AGENTS.md` (rules),
`docs/design/DESIGN.md` (behaviour).

## Global Constraints

- Logic unchanged: every function returns the same value and changes its arguments the same way for every input
  the JavaScript accepted. No statement changes meaning. Where the type checker needs narrowing, use a type
  (an annotation, `!`, `as T`, `satisfies`), not a new runtime branch. A runtime change that cannot be avoided
  is listed in the task report with why it cannot change a result.
- Types describe what callers pass today: read the call sites in `app/js/app.js`, `app/js/store.js`, the other
  modules and `tools/*.mjs`, and type parameters so those calls are valid (`null`, `undefined`, optional
  arguments included). No `any` (typescript-eslint forbids it); `unknown` plus narrowing where input is untrusted
  (set files).
- `erasableSyntaxOnly`: no `enum`, no `namespace`, no constructor parameter properties.
- Imports inside `src/` name the `.ts` file in full (`import * as FS from "./fsrs.ts"`); type-only imports use
  `import type`. JavaScript importers use the path to the `.ts` file (`../../src/domain/engine.ts` from
  `app/js/`, `../src/domain/engine.ts` from `tools/`).
- `src/domain/` imports nothing outside `src/domain/` (ESLint enforces it) and uses no browser API, timer, clock
  or randomness of its own; time and `rng` come in as arguments, as today.
- Exported names, constants and their values stay as they are, so `app.js`, `store.js` and the tools change only
  their import lines.
- `tools/unit.test.mjs` changes only in import paths and the one path it reads source from; no expected value,
  no test name, no assertion changes. It stays one `.mjs` file in this phase (it also tests `store` and `i18n`,
  which move in phase 3).
- The MIT notice at the top of `fsrs.js` (the py-fsrs port) is kept word for word in `fsrs.ts`.
- Stored data, the backup (format 2) and the set file format do not change (ARCHITECTURE, Anti-goals).
- Commits: author Artsiom Kaval `<lezeroq@gmail.com>` (the repository's git config), commit with
  `git commit --no-gpg-sign` (the lead re-signs before a push), no `Co-Authored-By` or other trailers, subject in
  the style of `git log` (e.g. `Domain: fsrs and exercises in TypeScript`).
- No branch builds in `dist/`: the browser test runs on `build/p2/`, the parity runs on `build/parity/`.
- Never push. Never touch `wrangler.jsonc`, `tools/deploy/deploy.sh` or the deploy job.

## Parity checks (used by Tasks 2 to 4)

The base is commit `3c79001` (`main` when the branch started). Task 2 creates two helpers under `build/parity/`
(git-ignored, recreated from this section if `build/` is cleaned).

**Strip diff.** `build/parity/stripdiff.mjs <module>` erases the types of `src/domain/<module>.ts` and of
`app/js/<module>.js` at the base, drops comments, normalises import paths and formats both the same way. What is
left in `git diff --no-index` is every runtime change:

```js
// node build/parity/stripdiff.mjs <module>: writes build/parity/strip/<module>.{old,new}.js
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import * as prettier from "prettier";
import ts from "typescript";

const m = process.argv[2];
const old = execFileSync("git", ["show", `3c79001:app/js/${m}.js`], { encoding: "utf8" });
const now = fs.readFileSync(`src/domain/${m}.ts`, "utf8");
const strip = (src, fileName) =>
  ts
    .transpileModule(src, {
      fileName,
      compilerOptions: {
        module: ts.ModuleKind.ESNext,
        target: ts.ScriptTarget.ES2022,
        verbatimModuleSyntax: true,
        removeComments: true,
      },
    })
    .outputText.replace(/from "[^"]*\/(\w+)\.(js|ts)"/g, 'from "./$1"');
const fmt = (s) => prettier.format(s, { parser: "babel", printWidth: 120 });
fs.mkdirSync("build/parity/strip", { recursive: true });
fs.writeFileSync(`build/parity/strip/${m}.old.js`, await fmt(strip(old, `${m}.js`)));
fs.writeFileSync(`build/parity/strip/${m}.new.js`, await fmt(strip(now, `${m}.ts`)));
```

Run: `node build/parity/stripdiff.mjs <m> && git diff --no-index --stat build/parity/strip/<m>.old.js build/parity/strip/<m>.new.js`.
Expected: no difference, or every hunk listed in the task report with why it cannot change a result.

**Simulation.** The same four runs on the base's engine and on the branch's, against one build of the data:

```sh
# once (Task 2), the base's modules and simulator, and the data:
mkdir -p build/parity/base && git archive 3c79001 app/js tools/simulate.mjs tools/builtin_sets.mjs | tar -x -C build/parity/base
python3 tools/build_app.py build/parity/web/deu-trainer
# each run R, on the base (plain node) and on the branch (through the hook):
node build/parity/base/tools/simulate.mjs --web build/parity/web $R > build/parity/base-$N.txt
node --import ./tools/ts-register.mjs tools/simulate.mjs --web build/parity/web $R > build/parity/branch-$N.txt
diff build/parity/base-$N.txt build/parity/branch-$N.txt
```

| N | `$R` |
| - | ---- |
| 1 | `--seed 1 --days 365 --per-day 150 --acc 0.9` |
| 2 | `--seed 2 --days 200 --per-day 150 --acc 0.9 --forget 0.7 --target 0.9` |
| 3 | `--seed 3 --days 120 --per-day 450 --acc-levels 1,.97,.95,.9,.9,.85,.8` |
| 4 | `--seed 4 --days 120 --per-day 150 --acc 0.9 --acc-forms .9,.85,.8 --set-file sets/artsiom-a1-lessons.json` |

Expected: every `diff` is empty. If `build/parity/base/tools/simulate.mjs` needs a file the archive lacks, add
that path to the `git archive` line (the base's own files only).

**Browser test.** `python3 tools/build_app.py build/p2/deu-trainer && make e2e-run WEB=build/p2`. Expected: ends
with `no problems` and `146 screenshots in build/e2e`.

**No stale path.** `git grep -nE 'app/js/(<moved modules>)\.js' -- . ':!docs/design/plans/'` prints nothing,
and no `app/js/*.js` imports `./<moved>.js`.

## Review Focus

1. A falsy check rewritten for the types (`!e`, `x || []`, `?? 0`, `== null`) behaves differently for a stored
   0, `""`, `null` or a missing optional field (`st`, `df`, `lr`, `due: null`). Expected: identical results.
   Pinned by the strip diff in every module task (each runtime hunk must be reported) and the four simulation runs.
2. A signature narrower than what `app.js`, `store.js` or a tool passes (an omitted optional argument, `null`
   for a word, a string day). JavaScript callers are not type-checked, so the types can lie until phase 4.
   Expected: types match today's calls. Pinned by the Global Constraint "Types describe what callers pass today";
   the reviewer checks call sites of every exported function the task moved.
3. The old app in the browser loads `.ts` through Vite: a module whose import path is wrong fails only in the
   bundle. Expected: the app works as before. Pinned by the browser test in every module task.
4. A Node tool that imports a moved module and no test runs (`tools/verbs_pdf.mjs`). Expected: it still runs.
   Pinned by running it once in the task that moves `forms` and `sets` (Tasks 3 and 4).
5. A domain import that sneaks in a browser global through the wider lint (Task 1) or a type from outside the
   domain. Expected: `npx eslint .` clean with the completed rules. Pinned by `make check` in every task.

---

### Task 1: The purity lint forbids DOM globals; no `.js` under `src/`; the build job installs without scripts

**Files:**
- Modify: `eslint.config.js` (`BROWSER_GLOBALS`, `pure()`, `SVELTE_MODULES`, one new block)
- Modify: `tools/lint_guards.test.ts`
- Modify: `tools/deploy/test_workflow.py` (module docstring list, one new test)
- Modify: `docs/design/ARCHITECTURE.md` (phase 2 paragraph: the three leftovers are done; one line)

**Interfaces:**
- Produces: the lint every later task's `src/domain/*.ts` must pass.

- [ ] **Step 1: Write the failing lint tests** in `tools/lint_guards.test.ts`, with the file's helpers
  (`assertImpure(path, code, ruleId)`, `assertError`, `assertClean`):

```ts
test("DOM globals are errors in domain, data, app and i18n", async () => {
  await assertImpure("src/domain/x.ts", 'export const f = (g: () => void): void => addEventListener("x", g);\n', "no-restricted-globals");
  await assertImpure("src/domain/x.ts", 'export const f = (): boolean => matchMedia("(x)").matches;\n', "no-restricted-globals");
  await assertImpure("src/domain/x.ts", "export const f = (): void => scrollTo(0, 0);\n", "no-restricted-globals");
  await assertImpure("src/app/x.ts", 'export const f = (): unknown => new SpeechSynthesisUtterance("x");\n', "no-restricted-globals");
  await assertImpure("src/app/x.ts", "export const f = (g: () => void): void => queueMicrotask(g);\n", "no-restricted-globals");
  await assertImpure("src/data/x.ts", "export const f = (): unknown => new Image();\n", "no-restricted-globals");
  await assertImpure("src/i18n/x.ts", "export const f = (e: Element): unknown => getComputedStyle(e);\n", "no-restricted-globals");
  await assertImpure("src/app/x.ts", 'export const f = (): unknown => globalThis.matchMedia("x");\n', "no-restricted-properties");
});

test("the allowed globals stay allowed in the domain", () =>
  assertClean(
    "src/domain/x.ts",
    [
      "export const f = (s: string, x: object): unknown => [",
      "  new URL(s), new URLSearchParams(s), new TextEncoder().encode(s), new TextDecoder().decode(new Uint8Array()),",
      "  structuredClone(x), Date.UTC(2026, 0, 1), new Date(0), new Intl.Collator(\"de\").compare(s, s),",
      "  JSON.stringify([...new Map<string, number>()]), Math.floor(1.5),",
      "];",
      "export const g = (s: string): void => console.warn(s);",
      "",
    ].join("\n"),
  ));

test("platform and ui may use DOM globals", async () => {
  for (const path of ["src/platform/x.ts", "src/ui/x.ts"])
    await assertClean(path, 'export const f = (g: () => void): boolean => (addEventListener("x", g), matchMedia("(x)").matches);\n');
});

test("a .js file under src/ is an error", async () => {
  for (const path of ["src/domain/x.js", "src/ui/x.svelte.js", "src/x.mjs", "src/app/x.cjs"])
    await assertError(path, "export const a = 1;\n", "no-restricted-syntax", "src/ is TypeScript");
});
```

  (Formatting is Prettier's; the snippets may be wrapped differently.)

- [ ] **Step 2: Run them to see them fail**

Run: `node --import ./tools/ts-register.mjs --test tools/lint_guards.test.ts`
Expected: the four new tests FAIL (no message for `addEventListener` etc.; no error for `.js`); the old ones pass.

- [ ] **Step 3: Complete the rules in `eslint.config.js`**
  - The forbidden globals of `pure()` become `BROWSER_GLOBALS` (kept, as the floor) united with
    `Object.keys(globals.browser)`, minus an allow-list:
    `const ALLOWED_GLOBALS = new Set(["console", "URL", "URLSearchParams", "TextEncoder", "TextDecoder", "structuredClone"]);`
    The `globalThis.<name>` entries of `properties` use the same derived list.
  - `SVELTE_MODULES` drops `"src/**/*.svelte.js"`.
  - New block after the layer blocks:
    `{ files: ["src/**/*.js", "src/**/*.mjs", "src/**/*.cjs"], rules: { "no-restricted-syntax": ["error", { selector: "Program", message: "src/ is TypeScript: name the file .ts (docs/design/ARCHITECTURE.md)" }] } }`.
  - Update the comments above `BROWSER_GLOBALS` and `pure()` to say the list is derived and what is allowed.

- [ ] **Step 4: Run the lint tests and the whole lint**

Run: `node --import ./tools/ts-register.mjs --test tools/lint_guards.test.ts && npx eslint .`
Expected: all lint-guard tests pass; `eslint .` prints nothing (the real `src/` files stay clean).

- [ ] **Step 5: Write the failing workflow test** in `tools/deploy/test_workflow.py`,
  `test_build_installs_without_scripts`: in the parsed workflow, the `build` job's steps whose `run` contains
  `npm ci` are at least one, and each such `run` line is exactly `npm ci --ignore-scripts`. A second case,
  `test_a_build_install_with_scripts_is_rejected`, applies the same check to the workflow text with that line
  replaced by `npm ci` and expects it to fail (the file's existing pattern for "rejected" cases). Add the rule to
  the "What must hold" list of the module docstring.

- [ ] **Step 6: Run it**

Run: `python3 tools/deploy/test_workflow.py`
Expected: all tests pass (the workflow already has `npm ci --ignore-scripts`; the rejected case proves the test bites).
Then break it once by hand (`--ignore-scripts` removed in a scratch copy, as the rejected case does) only if the
rejected case is not written that way.

- [ ] **Step 7: Note it in `docs/design/ARCHITECTURE.md`** (phase 2 item: the three leftovers are in place) and run
  `make check`. Expected: exit 0.

- [ ] **Step 8: Commit**

```bash
git add eslint.config.js tools/lint_guards.test.ts tools/deploy/test_workflow.py docs/design/ARCHITECTURE.md
git commit --no-gpg-sign -m "Lint: no DOM globals in domain, data, app, i18n; no .js under src/; the build job installs without scripts"
```

---

### Task 2: Stored-data types, `fsrs` and `exercises` in TypeScript

**Files:**
- Create: `src/domain/types.ts`, `src/domain/fsrs.ts`, `src/domain/exercises.ts`
- Delete: `app/js/fsrs.js`, `app/js/exercises.js`
- Modify (import lines only): `app/js/engine.js`, `app/js/forms.js`, `app/js/drills.js`, `app/js/app.js`,
  `tools/unit.test.mjs`, `tools/simulate.mjs`
- Modify (paths in text): `AGENTS.md`, `README.md`, `docs/design/*.md` except `plans/`, `tools/fsrs_vectors.py`
- Create (not committed): `build/parity/stripdiff.mjs`, `build/parity/base/`, `build/parity/web/`, baselines

**Interfaces:**
- Produces, in `src/domain/types.ts` (names fixed; fields read from `store.js` (`WORD_KEYS`, `MEMORY_KEYS`,
  `DAY_KEYS`, `DRILL_KEYS`, `DEFAULT_SETTINGS`, `SETTING_KEYS`, `checkBackup`) and `sets.js` (`checkSet`), each
  field optional exactly when the check lets it be absent):
  - `type Rng = () => number`
  - `type Lang = "ru" | "en"` (the keys of `LANGS` in `app/js/i18n.js`)
  - `interface WordState` (one entry of `learn.progress`: `s f at p iv due clean n w t`, optional `st df lr`)
  - `type Progress = Record<string, WordState>`; `interface Learn { tick: number; last: string | null; progress: Progress }`
  - `interface DayStats` (`ms ex ok new learned reviewed`); `type Days = Record<string, DayStats>`
  - `interface DrillRecord` (`n w d x`); `type Drills = Record<string, Record<string, DrillRecord>>`
  - `interface Settings` (`lang sets articles autoplay theme`, optional `groupsOff retention`)
  - `interface SetFile`, `SetGroup`, `SetWord`: a set file after `checkSet` accepted it
  - `interface Word`: a word as the app holds it (what `orderedWords` returns and the exercises read: `id`, `w`,
    `pos`, `a`, the plural, `conj`, sentences, gloss, frequency…; read `sets.js` and `app.js` for the full list)
  Later tasks may add fields to `Word` and the set types; they do not rename or remove one.
- Produces: `src/domain/fsrs.ts` and `src/domain/exercises.ts` with the same exports as the `.js` files.
  `exercises.ts` exports `type ExerciseId` (`"0" | "1" | "2" | "3" | "4" | "5" | "5a" | "fc" | "ft" | "art"`, the
  ids the engine and drills name; extend if a call site shows another).

- [ ] **Step 1: Record the baselines** (Parity checks: the base archive, the data build, the four base runs).
  Create `build/parity/stripdiff.mjs` from the Parity checks section.
  Expected: four non-empty `build/parity/base-N.txt`.

- [ ] **Step 2: Write `src/domain/types.ts`** as above, with a one-line comment per type naming the check that
  defines it. Run `npx tsc --noEmit -p tsconfig.json`. Expected: exit 0.

- [ ] **Step 3: Move `fsrs`.** `git mv app/js/fsrs.js src/domain/fsrs.ts`, add types, keep the MIT notice and the
  comments. Point `app/js/engine.js`, `tools/unit.test.mjs` and `tools/simulate.mjs` at
  `src/domain/fsrs.ts`.

- [ ] **Step 4: Move `exercises`** the same way (`git mv`, so history follows). Point `app/js/forms.js`,
  `app/js/drills.js`, `app/js/app.js` and `tools/unit.test.mjs` at `src/domain/exercises.ts`.

- [ ] **Step 5: Type check and lint**

Run: `make typecheck && npx eslint . && npx prettier --check .`
Expected: exit 0, nothing printed by eslint.

- [ ] **Step 6: Unit tests unchanged**

Run: `make test` and `git diff 3c79001 -- tools/unit.test.mjs`
Expected: all pass (118 tests in `unit.test.mjs`); the diff touches only import lines.

- [ ] **Step 7: Parity**

Run: the strip diff for `fsrs` and `exercises`, the four simulation runs, the browser test, the stale-path check
for `fsrs|exercises` (Parity checks).
Expected: as stated there. Update the paths in `AGENTS.md` (layout rows, rules), `README.md` (the FSRS notice
lines), `docs/design/` and `tools/fsrs_vectors.py` until the stale-path check prints nothing.

- [ ] **Step 8: `make check`**, expected exit 0, then commit

```bash
git add -A src/domain app/js tools AGENTS.md README.md docs/design
git commit --no-gpg-sign -m "Domain: the stored-data types; fsrs and exercises in TypeScript"
```

---

### Task 3: `forms` and `engine` in TypeScript

**Files:**
- Create (by `git mv`): `src/domain/forms.ts`, `src/domain/engine.ts`
- Modify (import lines only): `app/js/sets.js`, `app/js/stats.js`, `app/js/drills.js`, `app/js/store.js`,
  `app/js/app.js`, `tools/unit.test.mjs`, `tools/simulate.mjs`, `tools/verbs_pdf.mjs`
- Modify (paths in text): `AGENTS.md`, `docs/design/*.md` except `plans/`, comments in `tools/`

**Interfaces:**
- Consumes: `types.ts` (`WordState`, `Learn`, `Progress`, `Rng`, `Word`, `Settings`), `ExerciseId`, `fsrs.ts`.
- Produces: same exports as the `.js` files, plus
  - in `engine.ts`: `type Track = "word" | "forms" | "formsRegular"`; the context object of `answer`, `next`,
    `endSitting`, `markLearned` and the rest as one exported interface `EngineCtx` (fields read from the calls in
    `app.js` and `simulate.mjs`); `TRACKS` typed `Record<Track, TrackDef>` with `interface TrackDef`.
  - in `forms.ts`: `type Slot = "ich" | "du" | "er" | "wir" | "ihr"`; `type Conj = Partial<Record<Slot, string>>`
    (extend if `conj` holds more, as `checkSet` says).

- [ ] **Step 1: Move `forms`** (it imports `exercises.ts`), type it, point importers at it.
- [ ] **Step 2: Move `engine`** (it imports `fsrs.ts`), type it, point importers at it, `store.js` included
  (`BIT_GAP`, `BIT_RECALL`, `FORMS_REVIEW`, `MAX_IV`, `TARGETS`).
- [ ] **Step 3: Type check, lint, format.** Run: `make typecheck && npx eslint . && npx prettier --check .`
  Expected: exit 0.
- [ ] **Step 4: Unit tests unchanged.** Run: `make test`; `git diff 3c79001 -- tools/unit.test.mjs`.
  Expected: all pass; only import lines differ.
- [ ] **Step 5: Parity.** Strip diff for `forms` and `engine`, the four simulation runs, the browser test, the
  stale-path check for `fsrs|exercises|forms|engine`. Also run
  `node --import ./tools/ts-register.mjs tools/verbs_pdf.mjs sets/artsiom-a1-lessons.json build/parity/verbs.pdf`.
  Expected: as in Parity checks; the PDF is written (skip only if no Chrome is installed, and say so in the report).
- [ ] **Step 6: `make check`**, expected exit 0, then commit

```bash
git add -A src/domain app/js tools AGENTS.md docs/design
git commit --no-gpg-sign -m "Domain: forms and engine in TypeScript"
```

---

### Task 4: `sets`, `stats` and `drills` in TypeScript

**Files:**
- Create (by `git mv`): `src/domain/sets.ts`, `src/domain/stats.ts`, `src/domain/drills.ts`
- Modify (import lines only): `app/js/store.js`, `app/js/app.js`, `tools/unit.test.mjs` (also the path at
  `new URL("../app/js/sets.js", …)`, which reads the source for the problem codes), `tools/simulate.mjs`,
  `tools/check_sets.mjs`, `tools/builtin_sets.mjs`, `tools/e2e.mjs`, `tools/verbs_pdf.mjs`
- Modify: `tools/simulate.mjs` header (it names `app/js/engine.js`), `eslint.config.js` only if a pattern names
  a removed file
- Modify (paths in text): `AGENTS.md` (layout rows, rules, the "During the rewrite" paragraph: the pure modules
  are in `src/domain/`), `docs/design/*.md` except `plans/`, `docs/design/ARCHITECTURE.md` (phase 2 done)

**Interfaces:**
- Consumes: everything above.
- Produces: same exports as the `.js` files. In `sets.ts`, `checkSet(obj: unknown)` and `parseSet(text: string)`
  narrow from `unknown` (a set file is untrusted input) and return the accepted `SetFile` or the problems, in the
  same shapes as today; `type ProblemCode` is the union of the `code` values. In `drills.ts`, `interface Topic`
  (`id`, `items(words, progress)`, `exercise(item)`) and `interface DrillItem`. In `stats.ts`, functions over
  `Days`/`DayStats`.

- [ ] **Step 1: Move `sets`** (imports `forms.ts`), point importers at it. The unit test that reads the source for
  `code: "…"` literals reads `src/domain/sets.ts`; its regex must still find every code (the test asserts the list
  is complete, so a miss fails it).
- [ ] **Step 2: Move `stats`** (imports `engine.ts`) and **`drills`** (imports `engine.ts`, `exercises.ts`,
  `forms.ts`), point importers at them.
- [ ] **Step 3: Type check, lint, format.** Run: `make typecheck && npx eslint . && npx prettier --check .`
  Expected: exit 0.
- [ ] **Step 4: Unit tests unchanged.** Run: `make test`; `git diff 3c79001 -- tools/unit.test.mjs`.
  Expected: all pass; only import lines and the one source path differ.
- [ ] **Step 5: Parity.** Strip diff for `sets`, `stats` and `drills`; the four simulation runs; the browser test;
  `make check-sets` (expected: the owner's sets pass as before); `verbs_pdf.mjs` as in Task 3; the stale-path check
  for all seven modules. `ls app/js` shows only `app.js i18n.js store.js` (and `version.js` if a build wrote one).
- [ ] **Step 6: `make check`**, expected exit 0, then commit

```bash
git add -A src/domain app/js tools AGENTS.md docs/design eslint.config.js
git commit --no-gpg-sign -m "Domain: sets, stats and drills in TypeScript; the pure modules live in src/domain/"
```
