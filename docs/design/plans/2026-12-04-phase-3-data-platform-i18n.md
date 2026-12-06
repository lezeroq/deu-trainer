# Phase 3: Data, Platform and i18n, Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Storage, backup, added sets and set loading move from `app/js/store.js` and `app/js/app.js` to `src/data/`
behind interfaces that `src/platform/` implements; the interface strings move from `app/js/i18n.js` to `src/i18n/`
with their keys as a type; the old app runs on them, and the unit tests live in `tools/<layer>/*.test.ts`.

**Architecture:** One copy of each module at all times. `src/data/ports.ts` declares what data needs from the
browser (a key-value store, a record store for the added sets, `fetch`); `src/platform/` implements it. Data
exposes factories (`createStore(kv)`, `createAddedSets(db)`, `createSetFiles(fetch)`) whose results carry the names
`store.js` exports today, so `app/js/app.js`, the old composition root, changes its import block and a few call
sites. The `?debug` clock moves to `src/platform/clock.ts`. `store.js` and `i18n.js` are deleted.

**Tech Stack:** TypeScript 6.0.3 (strict, `noUncheckedIndexedAccess`, `verbatimModuleSyntax`,
`erasableSyntaxOnly`), ESLint with typescript-eslint 8.73.0, `node:test` through `tools/ts-register.mjs`, Vite 8.3.8.

**Spec:** `docs/design/ARCHITECTURE.md` ("Layers", "Interfaces to the browser", "Where tests live", "Compatibility
with `main`", "Phases" item 3), `AGENTS.md` (rules), `docs/design/DESIGN.md` (behaviour). Format and parity tools
follow `docs/design/plans/2026-12-04-phase-2-domain.md`.

## Decisions

Stated once here; tasks refer to them.

1. **Factories with today's names.** `createStore(kv)` returns `{ S, save, isFirstStart, exportData, applyBackup,
   resetProgress }`; `createAddedSets(db)` returns `{ dbAvailable, loadAddedSets, putAddedSet, deleteAddedSet }`.
   `app.js` destructures them once at the top, so the rest of `app.js` keeps its names, and `da1.state` stays the
   store's `S` object (the browser test reads it 38 times). `checkBackup`, `APP_ID`, `FORMAT` and
   `DEFAULT_SETTINGS` are plain exports (no storage involved).
2. **The one signature change:** `exportData(addedSets, now: Date)`: `now` is required (data reads no clock).
   `app.js` passes `new Date()` at both call sites, the real time as today (the `?debug` shift never applied to it).
3. **checkBackup's problems stay English strings, word for word.** `store.js` produces no interface text today:
   `importBackup` in `app.js` shows only `t("set.import.bad")` and sends the problems to `console.warn`. They are
   diagnostics, not interface text, so they are not turned into codes or i18n keys, and the unit tests that pin them
   keep their expected values. New data code that the learner's screen reports on returns codes or values
   (`fetchSet`, Decision 6); the text stays in `app.js` and `src/i18n/`.
4. **The languages data checks come from the domain.** Data may not import i18n, and `checkBackup` checks `lang`.
   `src/domain/types.ts` gets `export const LANG_IDS = ["ru", "en"] as const` and `type Lang = (typeof LANG_IDS)[number]`;
   i18n types `LANGS` as `Record<Lang, …>`, so a language added on one side only fails the type check. The check
   keeps `Object.hasOwn(<object keyed by LANG_IDS>, s.lang)`, not `includes`, so a non-string `lang` is judged
   exactly as today (`["ru"]` passes today through key coercion; parity over behaviour).
5. **Ports.** `src/data/ports.ts`:
   `interface KeyValue { getItem(key: string): string | null; setItem(key: string, value: string): void; removeItem(key: string): void }`;
   `interface DbSpec { name: string; store: string; version: number; keyPath: string }`;
   `interface RecordStore<T> { available(): boolean; getAll(): Promise<T[]>; put(record: T): Promise<unknown>; delete(id: string): Promise<unknown> }`;
   `interface FetchResponse { ok: boolean; status: number; text(): Promise<string>; json(): Promise<unknown> }`;
   `type Fetch = (url: string, init?: { cache?: "no-store" }) => Promise<FetchResponse>`. Data keeps every
   try/catch of `store.js`; platform implementations touch `localStorage`/`indexedDB` only inside each call, so a
   browser that throws on access lands in data's `catch` as today.
6. **Set loading and fetching in data, app logic in `app.js`.** `createSetFiles(fetch)` loads the index and a
   built-in set file (through `checkSet`) and fetches a set link, returning
   `{ kind: "text"; text } | { kind: "network"; error: unknown } | { kind: "http"; status: number }`. What to do with
   the result (`receiveSet`, `storeSet`, the Sets screen's messages, the `entry.loading` cache) is app logic and
   stays in `app.js` until phase 4.
7. **The clock is platform's alone in this phase.** `src/platform/clock.ts` holds the `?debug` shift (key
   `da1:debug:shift`); its type is its own until phase 4 declares the app's `Clock` port in `src/app/ports.ts`.
   It uses no DOM global, so a Node test covers it (`tools/platform/clock.test.ts`), besides the browser test.
8. **i18n keeps a module-level language** (`setLang`, `getLang`, `t`, `tn` as today); the lint allows module
   state, and `app.js` needs no change. Phase 5 decides whether the screens need a reactive wrapper.
9. **Tests.** Store, backup and i18n tests move in Tasks 2 and 3; the domain tests of `tools/unit.test.mjs` move to
   `tools/domain/*.test.ts` in Task 7, which deletes `unit.test.mjs`. Shared helpers live in `tools/test-helpers.ts`
   and the one app build the tests need in `tools/test-built.ts` (neither matches `*.test.ts`). Moved tests keep
   their names and bodies; the test diff (Parity checks) proves it.

## Global Constraints

- Behaviour unchanged: moved code returns the same values, writes the same storage and throws the same way for
  every input the JavaScript accepted. Where the type checker needs narrowing, use a type (annotation, `!`,
  `as T`, a type guard over the same test), not a new runtime branch. A value interpolated into a message goes
  through `String(x)` (the same text as `${x}` for every JSON value). A runtime change that cannot be avoided is
  listed in the task report with why it cannot change a result.
- Storage compatibility is absolute (ARCHITECTURE, Anti-goals): localStorage keys `da1:v2:settings`,
  `da1:v2:learn`, `da1:v2:days`, `da1:v2:drills` and `da1:debug:shift`, with byte-identical JSON; IndexedDB
  database `deu-trainer`, version 1, store `sets`, key path `id`; backup format 2; `checkBackup` accepts and
  rejects the same backups with the same problem strings in the same order; set files are loaded, checked and
  stored as today.
- No backward compatibility (AGENTS.md): no code, fixture or test for an older shape of progress or backup.
- Layers (ESLint enforces the directions): `src/data/` imports only `src/domain/` and its own files; `src/i18n/`
  imports only types from `src/domain/`; `src/platform/` imports nothing from `ui` and, by this plan's rule, only
  types from `src/data/` (`import type`; values such as `SETS_DB` reach it through `app.js`).
  `app/js/app.js` is the old composition root and may import data, i18n, platform and domain.
- Names `app.js` uses stay as they are (Decision 1); the only signature change is `exportData`'s `now` (Decision 2).
- Interface text only in `src/i18n/`; data returns codes or values, never interface text (Decision 3).
- TypeScript as in phase 2: no `any`; `unknown` plus narrowing for untrusted input (stored JSON, backups, fetched
  files); no `enum`, `namespace` or parameter properties; imports name the `.ts` file in full; `import type` for
  types. Tests may cast at an argument (`x as unknown as T`) where they pass untrusted input on purpose; a cast never
  changes a value.
- Moved tests: same name, same body after type erasure, except the setup lines a task names; no expected value
  changes. Checked by the test diff.
- No new dependencies. No `innerHTML`, `outerHTML`, `insertAdjacentHTML` or `{@html}` added anywhere (the lines of
  `app.js` a task touches add none).
- Commits: author Artsiom Kaval `<lezeroq@gmail.com>` (the repository's git config), `git commit --no-gpg-sign`
  (the lead re-signs before a push), no `Co-Authored-By` or other trailers, subject in the style of `git log`
  (e.g. `Data: stored progress and the backup check in TypeScript`). Never push.
- Never touch `wrangler.jsonc`, `tools/deploy/deploy.sh` or the deploy job.
- No mention of folders outside the repository in any file.
- Branch builds go to `build/` (`build/p3/`, `build/parity/`), never `dist/`.

## Parity checks (used by every task)

The base is commit `3c79001` (`main` when the branch started); `build/parity/base/` holds its `app/js/` and
`tools/` from phase 2 (recreate with the phase-2 plan's `git archive` line if `build/` was cleaned). The phase starts
at `4ce332c`. Helpers below live in `build/parity/` (git-ignored).

**Browser test.** `python3 tools/build_app.py build/p3/deu-trainer && make e2e-run WEB=build/p3`. Expected: ends with
`no problems` and `146 screenshots in build/e2e`.

**Test diff.** `node build/parity/testdiff.mjs` compares every test of `tools/unit.test.mjs` at `4ce332c` with the
test of the same name in today's `tools/unit.test.mjs` and `tools/{domain,data,i18n,platform}/*.test.ts`, after
erasing types and comments:

```js
// node build/parity/testdiff.mjs: the tests of tools/unit.test.mjs at 4ce332c against today's test files
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import * as prettier from "prettier";
import ts from "typescript";

const START = "4ce332c";
const REWRITES = [
  [/new URL\("(\.\.\/)+/g, 'new URL("'], // a test one folder down reaches fixtures/, sets/, src/ with one ../ more
  [/\bstore\.(checkBackup|APP_ID)\b/g, "$1"], // imported from src/data/backup.ts, not read off the store
];
const opts = { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, verbatimModuleSyntax: true, removeComments: true };
const fmt = (code) => prettier.format(code, { parser: "babel", printWidth: 120 });

/** name -> { body, asserts }: every top-level test("name", fn), types erased, formatted. */
async function testsOf(src, fileName) {
  let code = ts.transpileModule(src, { fileName, compilerOptions: opts }).outputText;
  for (const [re, to] of REWRITES) code = code.replace(re, to);
  const sf = ts.createSourceFile("t.js", code, ts.ScriptTarget.ES2022, true, ts.ScriptKind.JS);
  const out = new Map();
  for (const st of sf.statements) {
    const call = ts.isExpressionStatement(st) ? st.expression : null;
    if (!call || !ts.isCallExpression(call) || call.expression.getText(sf) !== "test") continue;
    const [name, fn] = call.arguments;
    const asserts = [];
    const visit = (n) => {
      if (ts.isCallExpression(n) && /^assert(\.|$)/.test(n.expression.getText(sf))) asserts.push(n.getText(sf));
      ts.forEachChild(n, visit);
    };
    visit(fn);
    out.set(name.text, { body: await fmt(`(${fn.getText(sf)});`), asserts: await fmt(asserts.join(";\n") + ";") });
  }
  return out;
}

const old = await testsOf(execFileSync("git", ["show", `${START}:tools/unit.test.mjs`], { encoding: "utf8" }), "u.mjs");
const now = new Map();
const files = ["tools/unit.test.mjs", ...fs.globSync("tools/{domain,data,i18n,platform}/*.test.ts")];
for (const f of files.filter((f) => fs.existsSync(f)))
  for (const [name, t] of await testsOf(fs.readFileSync(f, "utf8"), f)) {
    if (now.has(name)) console.log(`TWICE: ${name}`);
    now.set(name, { ...t, file: f });
  }
fs.mkdirSync("build/parity/testdiff", { recursive: true });
let bad = 0, i = 0;
for (const [name, o] of old) {
  const n = now.get(name);
  if (!n) (bad++, console.log(`MISSING: ${name}`));
  else if (n.asserts !== o.asserts) (bad++, console.log(`ASSERTIONS DIFFER: ${name} [${n.file}]`));
  else if (n.body !== o.body) {
    console.log(`setup differs (#${++i}): ${name} [${n.file}]`);
    fs.writeFileSync(`build/parity/testdiff/${i}.old.js`, o.body);
    fs.writeFileSync(`build/parity/testdiff/${i}.new.js`, n.body);
  }
}
for (const name of now.keys()) if (!old.has(name)) console.log(`new: ${name}`);
console.log(`${old.size} tests at ${START}, ${now.size} now, ${bad} missing or with other assertions`);
process.exitCode = bad ? 1 : 0;
```

Expected: `118 tests at 4ce332c`, `0 missing or with other assertions`, the `new:` lines exactly the new tests the
tasks name, and `setup differs` only for the tests a task lists (review each with
`git diff --no-index build/parity/testdiff/N.old.js build/parity/testdiff/N.new.js`).

**Import diff (Task 3, again in Task 4).** Two scripts:

- `build/parity/mkbackup.mjs` writes `build/parity/real-backup.json`, a backup shaped like a real one that uses
  every part of format 2: `tools/fixtures/backup-v2.json`, plus settings `lang: "en"`, `theme: "dark"`,
  `autoplay: true`, `retention: 0.9`, set switches for the three added sets below and `groupsOff` for one group of
  `kurs-herbst`; `sets`: `sets/artsiom-a1-lessons.json` (source `{ kind: "url", url: SE.LESSONS_URL }`),
  `tools/fixtures/sample-set.json` and `tools/fixtures/forms-set.json` (source `{ kind: "file", name: <file name> }`);
  progress for every word of `forms-set.json` and the first 20 of the lessons set (ids from `checkSet(file).set`,
  states copied in turn from the fixture's words), `learn.last` one of them; `drills` with records in `articles`
  (three nouns of `a1-core` in the progress, `x: 0`) and `forms` (`verben-test:<verb>|du` and `|er`, one with
  `x: 1, w ≥ 1`). It imports the base's `checkBackup` (`build/parity/base/app/js/store.js`, with a stand-in
  `globalThis.localStorage`) and exits non-zero unless the result is `[]`.
- `build/parity/importdiff.mjs`, run with `node --import ./tools/ts-register.mjs build/parity/importdiff.mjs`, loads
  the base's `store.js` (fresh import per case, `?fresh=N`, over a `Map`-backed `globalThis.localStorage`) and the
  branch's `createStore` (over a `KeyValue` on another `Map`) and compares, with `isDeepStrictEqual`:
  1. `tools/fixtures/progress-v2.json`: `S` after loading its `localStorage`, and the maps after
     `save("settings", "learn", "days", "drills")` (entries in order, byte for byte);
  2. for `backup-v2.json`, `progress-v2.json`'s `exported` and `real-backup.json`: `checkBackup(b, ["a1-core", "a1-extra"])`
     on both (and `[]`), the maps after `applyBackup(structuredClone(b))`, and
     `JSON.stringify(exportData(b.sets, new Date(b.exported)))` after it;
  3. a fuzz of the check: for each of the three backups, every path into it (not below the top-level keys of a
     `sets[i].file`), set to each of `null, true, false, 0, -1, 1.5, 8, 181, "", "x", "ru", "2026-03-27", [], ["ru"], {}`
     and removed: `JSON.stringify` of both checks' problems is equal.

  It prints `<n> changed backups compared, <d> differences` and every difference. Expected: `0 differences`.

**Simulation.** The four runs of the phase-2 plan (Parity checks, "Simulation"), base and branch, against a fresh
`python3 tools/build_app.py build/parity/web/deu-trainer`. Expected: every `diff` empty. Run in Tasks 1 and 7.

**Stale paths.** `git grep -nE '<pattern>' -- . ':!docs/design/plans/'` prints nothing, with the pattern each task
names.

## Review Focus

1. A backup with an odd value where the check expects another type (`lang: ["ru"]`, an object as a step, a
   number as a set source): the learner expects it accepted or refused exactly as on `main`, since their phone
   exports what `main` wrote. Pinned by the import diff's fuzz (Task 3) and Decision 4.
2. Storage that throws or is blocked (private mode, storage disabled, quota full): the app starts with defaults and
   keeps working for the visit; saving never throws. Pinned by `storage that fails: …` (Task 3) and by
   `browserKeyValue` touching `localStorage` only inside each method (Task 3, reviewer checks).
3. Stored JSON byte for byte, key order included (`Object.assign` order of settings, `drills` saved as `"{}"`, the
   order of an export's keys): a different order is a different file for the owner's diffing and for the browser
   test. Pinned by `the stored parts keep their keys and their JSON` (Task 3) and the import diff.
4. IndexedDB missing, failing to open or blocked: the built-in sets work, the added ones are `[]`, and a later
   store tries to open again (the cached promise is dropped on failure). Pinned by the added-sets tests (Task 4)
   for data and the browser test for platform; the reviewer compares `src/platform/indexeddb.ts` with the
   base's `openDb`/`tx` line by line.
5. A set link that fails (offline, HTTP 404, a page that is not JSON): the learner sees the same message as on
   `main` (`sets.fetchFail` with the browser's error text or `HTTP 404`; `sets.bad` with the problems). Pinned by
   `a set link is fetched past every cache; a failure is a code` (Task 5) and the Sets part of the browser test.

---

### Task 1: What phase 3 starts with: the `Intl` format guard, the crypto entries, `checkSet`'s disables, the backup's types

**Files:**

- Modify: `eslint.config.js` (`pure()`: two `crypto` entries out, one syntax selector in, its comment)
- Modify: `tools/lint_guards.test.ts` (the crypto cases' rule id; new tests)
- Modify: `src/domain/sets.ts` (the `no-base-to-string` block becomes next-line disables)
- Modify: `src/domain/types.ts` (`LANG_IDS`, `Lang`, the backup's types)
- Modify: `docs/design/ARCHITECTURE.md` (phase 3 item: the four are in place)

**Interfaces:**

- Produces, in `src/domain/types.ts` (each with a one-line comment naming the check that defines it):
  - `export const LANG_IDS = ["ru", "en"] as const` (picker order) and `export type Lang = (typeof LANG_IDS)[number]`
  - `type SetSource = { kind: "file"; name: string } | { kind: "url"; url: string }` (`sourceOk`)
  - `interface BackupSet { id: string; file: unknown; source: SetSource }` (an entry of a backup's `sets`; `file` is
    the set file as stored, which passes `checkSet`)
  - `interface AddedSet extends BackupSet { added: number; updated: number }` (an IndexedDB record)
  - `type BackupSettings = Partial<Settings>` (a backup's `settings`: every field may be absent; `applyBackup` fills
    in `DEFAULT_SETTINGS`)
  - `interface Backup { app: "deu-trainer"; format: 2; exported: string; settings: BackupSettings; learn: Learn; days: Days; drills?: Drills; sets: BackupSet[] }`
- Produces: the lint every later `src/data/` and `src/i18n/` file passes.

- [ ] **Step 1: Write the failing lint tests** in `tools/lint_guards.test.ts`, with its helpers and `PURE`:

```ts
test("Intl.DateTimeFormat's format() and formatToParts() without a date are errors in domain, data, app and i18n", async () => {
  for (const dir of PURE) {
    const file = `src/${dir}/x.ts`;
    await assertImpure(file, 'export const s = (): string => new Intl.DateTimeFormat("ru-RU").format();\n', "no-restricted-syntax");
    await assertImpure(file, 'export const p = (): unknown => new Intl.DateTimeFormat("ru-RU").formatToParts();\n', "no-restricted-syntax");
    await assertImpure(file, 'const f = new Intl.DateTimeFormat("ru-RU");\nexport const s = (): string => f.format();\n', "no-restricted-syntax");
    await assertImpure(file, 'const f = new Intl.DateTimeFormat("ru-RU");\nexport const s = (): string => f["format"]();\n', "no-restricted-syntax");
  }
});

test("formatting a given date or number stays allowed there", async () => {
  for (const dir of PURE)
    await assertClean(
      `src/${dir}/x.ts`,
      'export const p = (): unknown => new Intl.DateTimeFormat("ru-RU").formatToParts(new Date(0));\n' +
        'export const n = (): string => new Intl.NumberFormat("ru-RU").format(1);\n',
    );
});

test("platform and ui may format the current time", async () => {
  for (const path of ["src/platform/x.ts", "src/ui/x.ts"])
    await assertClean(path, 'export const s = (): string => new Intl.DateTimeFormat("ru-RU").format();\n');
});
```

  In `the clock and randomness are errors in domain, data, app and i18n`, the two `crypto` cases expect
  `"no-restricted-globals"` instead of `"no-restricted-properties"` (`crypto` is forbidden as a global).

- [ ] **Step 2: Run them.** `node --import ./tools/ts-register.mjs --test tools/lint_guards.test.ts`. Expected: the
  first new test fails (no message); the others pass (the crypto cases already get `no-restricted-globals` too).

- [ ] **Step 3: Change `pure()` in `eslint.config.js`.** Drop `["crypto", "getRandomValues"]` and
  `["crypto", "randomUUID"]` from `properties`. Add to `syntax`:
  `"CallExpression[arguments.length=0][callee.type='MemberExpression'][callee.property.name=/^format(ToParts)?$/]"`
  and the same with `callee.property.value` (a computed `f["format"]()`). Comment: `Intl.DateTimeFormat`'s
  `format()` / `formatToParts()` without a date read the clock; the selector cannot tell a `DateTimeFormat` from
  another object, so every zero-argument `.format()` / `.formatToParts()` is refused in the pure layers.

- [ ] **Step 4: Run the lint tests and the lint.** `node --import ./tools/ts-register.mjs --test tools/lint_guards.test.ts && npx eslint .`
  Expected: all pass; `eslint .` prints nothing.

- [ ] **Step 5: `checkSet`'s disables.** Remove `/* eslint-disable @typescript-eslint/no-base-to-string */` and its
  `eslint-enable` in `src/domain/sets.ts`, run `npx eslint src/domain/sets.ts`. Expected: exactly four
  `no-base-to-string` errors. Put `// eslint-disable-next-line @typescript-eslint/no-base-to-string` above each of
  the four lines; the comment that says why (a bad value is named as `String()` writes it) stays above `checkSet`.
  Run the phase-2 strip diff for `sets` (`node build/parity/stripdiff.mjs sets`). Expected: no difference.

- [ ] **Step 6: The types** in `src/domain/types.ts` (Interfaces). `Lang`'s comment says `LANG_IDS` is the list
  of interface languages that the backup check and i18n's `LANGS` share. Run `make typecheck`. Expected: exit 0
  (`Lang` is the same union as before).

- [ ] **Step 7: Note it** in `docs/design/ARCHITECTURE.md`, phase 3 item: "The four are in place." Run the four
  simulation runs and `make check`. Expected: diffs empty; exit 0.

- [ ] **Step 8: Commit**

```bash
git add eslint.config.js tools/lint_guards.test.ts src/domain/sets.ts src/domain/types.ts docs/design/ARCHITECTURE.md
git commit --no-gpg-sign -m "Lint: no Intl format() without a date in the pure layers; checkSet's disables per line; the backup's types"
```

---

### Task 2: i18n in TypeScript, keys as a type

**Files:**

- Create (by `git mv app/js/i18n.js src/i18n/i18n.ts`, then split): `src/i18n/i18n.ts`, `src/i18n/ru.ts`, `src/i18n/en.ts`
- Create: `tools/i18n/strings.test.ts`
- Modify (import lines): `app/js/app.js`, `app/js/store.js` (`LANGS` from `../../src/i18n/i18n.ts`),
  `tools/check_sets.mjs`, `tools/unit.test.mjs` (only `LANGS`, `STR` remain imported, for the drills test)
- Modify: `tools/unit.test.mjs` (two tests leave: `every problem code of the check has a text in every language`,
  `every interface language has the keys and placeholders of Russian, and plural forms`)
- Modify (paths in text): `AGENTS.md`, `docs/design/DESIGN.md`, comments in `src/domain/types.ts`, `sets.ts`, `drills.ts`

**Interfaces:**

- Consumes: `LANG_IDS`, `Lang` (Task 1).
- Produces, in `src/i18n/ru.ts`: `interface Plural { one?: string; few?: string; many?: string; other: string }`;
  `export const RU = { … } satisfies Record<string, string | Plural>` (today's `STR.ru`, its comments kept);
  `type Key = keyof typeof RU`; `type PluralKey` (the keys whose value is not a string);
  `type Strings = { [K in Key]: (typeof RU)[K] extends string ? string : Plural }`.
- Produces, in `src/i18n/en.ts`: `export const EN: Strings = { … }` (a missing or extra key fails the type check).
- Produces, in `src/i18n/i18n.ts` (same names and behaviour as `i18n.js`):
  `LANGS: Record<Lang, { name: string; locale: string }>` (order ru, en); `STR: Record<Lang, Strings>`;
  `type Vars = Record<string, string | number>`; `setLang(l: string): void`; `getLang(): Lang`;
  `hasKey(key: string): key is Key`; `t(key: Key, vars?: Vars): string`; `tn(key: PluralKey, n: number, vars?: Vars): string`;
  `fmtNumber(n: number, digits?: number): string`; `fmtDay(day: string, opts?: Intl.DateTimeFormatOptions): string`;
  `fmtDuration(ms: number, short?: boolean): string`; re-exports the types `Key`, `PluralKey`, `Strings`, `Plural`.
  `t` keeps its run-time fallbacks (`STR[lang][key] ?? STR.ru[key] ?? key`; a plural value gives `other`).

- [ ] **Step 1: Write `tools/i18n/strings.test.ts`.** The two tests above, moved with their bodies; where types get
  in the way, retype the binding where it is declared (`const STR: Record<string, Record<string, string | Plural>> = I18N.STR;`),
  not the expression inside an `assert`. New tests:
  - `the interface languages are the domain's LANG_IDS, in picker order`:
    `assert.deepEqual(Object.keys(LANGS), [...LANG_IDS])`.
  - `an unknown language falls back to Russian, an unknown key shows as itself`: `setLang("xx")` →
    `getLang() === "ru"`; `t("nope.key" as Key) === "nope.key"`; `setLang("en"); t("tab.learn") === "Learn"`;
    then `setLang("ru")`.
  - `fmtDuration: zero, minutes, hours and minutes, hours as a decimal where space is tight`: ru: `0` → `"0 мин"`,
    `59 * 60000` → `"59 мин"`, `61 * 60000` → `"1 ч 1 мин"`, `(90 * 60000, true)` → `"1,5 ч"`; en:
    `(90 * 60000, true)` → `"1.5 h"`.
  - `fmtDay: the local day in the language's words`: en `fmtDay("2026-03-29") === "29 March 2026"`; ru
    `fmtDay("2026-03-29").startsWith("29 марта 2026")`.
  - At the end of the file, outside any test, the type check's own cases (run by `make typecheck`):

```ts
// The keys are a type: tsc fails if one of these stops being an error.
export function keysAreChecked(): void {
  // @ts-expect-error a misspelt key
  t("tab.lern");
  // @ts-expect-error a plain text has no plural forms
  tn("tab.learn", 2);
}
```

- [ ] **Step 2: Run it.** `node --import ./tools/ts-register.mjs --test tools/i18n/strings.test.ts`. Expected: fails
  (no `src/i18n/i18n.ts`).

- [ ] **Step 3: Move and split.** `git mv app/js/i18n.js src/i18n/i18n.ts`; move `STR.ru` to `ru.ts` and `STR.en`
  to `en.ts` (Interfaces), keep the functions' bodies, type them. `i18n.ts` imports `type Lang` only. Point
  `app.js`, `store.js`, `check_sets.mjs` and `unit.test.mjs` at `src/i18n/i18n.ts`; remove the two moved tests from
  `unit.test.mjs`.

- [ ] **Step 4: The type bites.** Delete `"tab.learn"` from `EN`, run `npx tsc --noEmit -p tsconfig.json`.
  Expected: an error naming `tab.learn`. Restore it.

- [ ] **Step 5: Check.** `make typecheck && npx eslint . && npx prettier --check . && make test`. Expected: exit 0.

- [ ] **Step 6: Parity.** Test diff: `0 missing or with other assertions`; `new:` the four tests of Step 1; no
  `setup differs` line. `make check-sets` (expected: the owner's sets pass, the texts as before). Browser test.
  Stale paths: `app/js/i18n\.js|\bi18n\.js\b`.

- [ ] **Step 7: `make check`**, expected exit 0, then commit

```bash
git add -A src/i18n app/js tools AGENTS.md docs/design src/domain
git commit --no-gpg-sign -m "i18n: the interface strings in TypeScript, keys as a type"
```

---

### Task 3: Stored progress and the backup check in `src/data/`

**Files:**

- Create: `src/data/ports.ts` (`KeyValue`), `src/data/store.ts`, `src/data/backup.ts`, `src/platform/storage.ts`
- Create: `tools/test-helpers.ts`, `tools/test-built.ts`, `tools/data/store.test.ts`, `tools/data/backup.test.ts`
- Modify: `app/js/store.js` (keeps only the IndexedDB part, imports nothing), `app/js/app.js` (import block,
  `exportData` call sites)
- Modify: `tools/unit.test.mjs` (nine tests leave; the helpers they share come from `test-helpers.ts`)
- Modify (text): `AGENTS.md` (layout rows; the rule naming `checkBackup` in `store.js`), `docs/design/DESIGN.md`
  (Modules list), comments in `src/domain/types.ts` and `src/domain/drills.ts`
- Create (not committed): `build/parity/mkbackup.mjs`, `build/parity/real-backup.json`, `build/parity/importdiff.mjs`

**Interfaces:**

- Consumes: `KeyValue` (Decision 5); `Settings`, `Learn`, `Days`, `Drills`, `Backup`, `BackupSet`, `LANG_IDS` (Task 1);
  `checkSet`, `ID_RE`, `isUid` (`sets.ts`); `BIT_GAP`, `BIT_RECALL`, `FORMS_REVIEW`, `MAX_IV`, `TARGETS` (`engine.ts`).
- Produces, in `src/data/store.ts`: `APP_ID = "deu-trainer"` (typed as that literal), `FORMAT = 2` (literal),
  `DEFAULT_SETTINGS: Settings` (today's value), `interface Stored { settings: Settings; learn: Learn; days: Days; drills: Drills }`,
  `interface Store { S: Stored; save(...keys: (keyof Stored)[]): void; isFirstStart(defaultIds: readonly string[]): boolean; exportData(addedSets: readonly BackupSet[], now: Date): Backup; applyBackup(obj: Backup): void; resetProgress(): void }`,
  `createStore(kv: KeyValue): Store` (reads the four parts when called, as the import of `store.js` did).
- Produces, in `src/data/backup.ts`: `checkBackup(obj: unknown, builtinSets: readonly string[]): string[]` (Decisions 3, 4).
- Produces, in `src/platform/storage.ts`: `browserKeyValue(): KeyValue` (each method calls `localStorage` itself).
- Produces, in `tools/test-helpers.ts`: `TODAY`, `word`, `memory`, `readFixture`, `sample`, `learnerBackup` (today's
  definitions, typed); `fakeKv(entries: Record<string, string>): { kv: KeyValue; mem: Map<string, string>; writes: string[] }`;
  and, under today's names so the moved tests read as before, `fakeStorage(entries)` (returns `{ mem, writes }` of a
  `fakeKv` and makes it the storage of the next `loadStore()`) and `loadStore(): Promise<Store>` (`createStore` over
  that storage; no global is set). In `tools/test-built.ts`: `BUILT` (the app built once into a temporary folder
  when the module loads, as `unit.test.mjs` does today).

- [ ] **Step 1: Parity scripts first.** Write `mkbackup.mjs` and `importdiff.mjs` (Parity checks). Run
  `node build/parity/mkbackup.mjs`. Expected: `real-backup.json` written, the base's check returns `[]`.

- [ ] **Step 2: Write the tests.** `tools/data/backup.test.ts` gets, with their bodies: `a learner's backup imports: …`,
  `a backup of another app, or without an app name, is refused`, `checkBackup accepts a backup, …`,
  `checkBackup rejects broken backups`, `checkBackup knows one shape of progress: …`,
  `checkBackup: drills are optional, …`, and the `backup()` and `BUILTIN` they use. `tools/data/store.test.ts` gets
  `stored progress loads unchanged, …`, `first start by content: …`, `drills in storage: …`. Setup changes, and only
  these: `fakeStorage` and `loadStore` come from `test-helpers.ts`; `store.checkBackup` → `checkBackup` and
  `store.APP_ID` → `APP_ID` (imported from `src/data/`); the `try { … } finally { delete globalThis.localStorage }`
  around the bodies goes (no global to clean up). A breaker that writes what the types forbid casts the object it writes to
  (`(b.settings as Record<string, unknown>).lang = "xx"`, `delete (b as Partial<Backup>).app`); path and value stay.
  New tests in `store.test.ts`:
  - `the stored parts keep their keys and their JSON (tools/fixtures)`: over `progress-v2.json`'s `localStorage`,
    `save("settings", "learn", "days", "drills")` leaves exactly the keys
    `["da1:v2:days", "da1:v2:drills", "da1:v2:learn", "da1:v2:settings"]` (literals, sorted), the first three
    byte-equal to the fixture and `da1:v2:drills` equal to `"{}"`;
    `JSON.stringify(store.exportData(fx.exported.sets, new Date(fx.exported.exported))) === JSON.stringify(fx.exported)`;
    on an empty `fakeKv`, `applyBackup(backup-v2.json)` writes exactly the same four keys, with
    `JSON.stringify(fx.settings)`, `JSON.stringify(fx.learn)`, `JSON.stringify(fx.days)` and `"{}"`;
    `APP_ID === "deu-trainer"`, `FORMAT === 2`,
    `DEFAULT_SETTINGS` deep-equals `{ lang: "ru", sets: {}, articles: true, autoplay: false, theme: "system" }`.
  - `storage that fails: the defaults, and saving does not throw`: a `KeyValue` whose three methods throw →
    `createStore` gives `S` equal to `{ settings: DEFAULT_SETTINGS, learn: { tick: 0, last: null, progress: {} }, days: {}, drills: {} }`
    and `save("learn")` returns; a stored `"da1:v2:learn"` of `"{not json"` loads as the empty learn.

- [ ] **Step 3: Run them.** `node --import ./tools/ts-register.mjs --test 'tools/data/*.test.ts'`. Expected: fail
  (no `src/data/`).

- [ ] **Step 4: Implement** `src/data/ports.ts`, `store.ts` and `backup.ts` from `store.js` (statements unchanged;
  `read`, `write`, the key prefix `da1:v2:` and `emptyLearn` private to `store.ts`; `exportData` without the
  default for `now`). `backup.ts` imports `APP_ID`, `FORMAT` and `DEFAULT_SETTINGS` from `./store.ts` (one
  direction), builds the language object from `LANG_IDS` once and keeps `Object.hasOwn` (Decision 4). Write
  `src/platform/storage.ts`.

- [ ] **Step 5: Run the data tests**, then move the shared helpers: `unit.test.mjs` imports `TODAY`, `word`, `memory`,
  `readFixture`, `sample`, `learnerBackup` from `./test-helpers.ts` and `BUILT` from `./test-built.ts`, drops its own
  copies, `fakeStorage`, `loadStore` and the nine moved tests. Run `make test`. Expected: all pass.

- [ ] **Step 6: The old app on data.** In `app.js`:

```js
import { createStore } from "../../src/data/store.ts";
import { checkBackup } from "../../src/data/backup.ts";
import { browserKeyValue } from "../../src/platform/storage.ts";
import { dbAvailable, loadAddedSets, putAddedSet, deleteAddedSet } from "./store.js"; // Task 4 replaces it
// …after the other imports:
const kv = browserKeyValue();
const { S, save, exportData, applyBackup, resetProgress, isFirstStart } = createStore(kv);
```

  and `exportData(addedRecords(), new Date())` at both call sites (Decision 2). `store.js` keeps its IndexedDB
  section and a header that says so.

- [ ] **Step 7: Check and parity.** `make typecheck && npx eslint . && npx prettier --check .`; test diff (`new:`
  the two tests of Step 2; `setup differs` for the nine moved tests only, each diff limited to the setup changes
  listed in Step 2); import diff (`0 differences`); browser test. Update the texts in Files.

- [ ] **Step 8: `make check`**, expected exit 0, then commit

```bash
git add -A src/data src/platform app/js tools AGENTS.md docs/design src/domain
git commit --no-gpg-sign -m "Data: stored progress and the backup check in TypeScript, localStorage through platform"
```

---

### Task 4: Added sets: data over a record store, IndexedDB in platform

**Files:**

- Create: `src/data/addedSets.ts`, `src/platform/indexeddb.ts`, `tools/data/addedSets.test.ts`
- Modify: `src/data/ports.ts` (`DbSpec`, `RecordStore<T>`)
- Delete: `app/js/store.js`
- Modify: `app/js/app.js` (import block)
- Modify (text): `AGENTS.md` (layout: the `store.js` row becomes rows for `src/data/` and `src/platform/`; the
  "During the rewrite" paragraph), `docs/design/DESIGN.md`, `docs/design/ARCHITECTURE.md` only where it names
  `store.js` as present

**Interfaces:**

- Consumes: `DbSpec`, `RecordStore<T>` (Decision 5), `AddedSet` (Task 1).
- Produces, in `src/data/addedSets.ts`: `SETS_DB: DbSpec = { name: "deu-trainer", store: "sets", version: 1, keyPath: "id" }`;
  `interface AddedSets { dbAvailable(): boolean; loadAddedSets(): Promise<AddedSet[]>; putAddedSet(rec: AddedSet): Promise<unknown>; deleteAddedSet(id: string): Promise<unknown> }`;
  `createAddedSets(db: RecordStore<AddedSet>): AddedSets`. `loadAddedSets` keeps today's logic: `[]` when not
  available, `[]` when `getAll` rejects, sorted by `(a.added || 0) - (b.added || 0)`.
- Produces, in `src/platform/indexeddb.ts`: `indexedDbStore<T>(spec: DbSpec): RecordStore<T>`: `available()` is
  today's `dbAvailable`, `openDb` and `tx` move unchanged (the cached promise, dropped on failure; `onblocked`;
  the same error texts), `getAll`/`put`/`delete` resolve to the request's result as `tx` does.

- [ ] **Step 1: Write `tools/data/addedSets.test.ts`** over a fake `RecordStore` (a `Map` and a switch for
  `available` and for rejecting):
  - `the added sets come in the order they were added; none without IndexedDB or when it fails`: records with
    `added` 3, 1, 2 come back 1, 2, 3; `available()` false → `[]` and `getAll` not called; `getAll` rejecting → `[]`.
  - `the added sets live in IndexedDB deu-trainer, store sets, key id, version 1`:
    `assert.deepEqual(SETS_DB, { name: "deu-trainer", store: "sets", version: 1, keyPath: "id" })`.
  - `putting and deleting a set go to the store as they are`: `putAddedSet(rec)` stores `rec` itself;
    `deleteAddedSet(id)` removes it; `dbAvailable()` follows `available()`.
- [ ] **Step 2: Run it**, expected fail; implement `addedSets.ts` and `indexeddb.ts`; run it, expected pass.
- [ ] **Step 3: The old app.** `app.js`: `import { createAddedSets, SETS_DB } from "../../src/data/addedSets.ts";`,
  `import { indexedDbStore } from "../../src/platform/indexeddb.ts";`,
  `const { dbAvailable, loadAddedSets, putAddedSet, deleteAddedSet } = createAddedSets(indexedDbStore(SETS_DB));`.
  `git rm app/js/store.js`.
- [ ] **Step 4: Check and parity.** `make typecheck && npx eslint . && npx prettier --check . && make test`; test
  diff (`new:` the three tests); import diff again; browser test (the Sets part adds, updates, deletes and imports
  sets through IndexedDB). `ls app/js` shows `app.js` only (and `version.js` if a build wrote one). Stale paths:
  `app/js/store\.js|\bstore\.js\b`.
- [ ] **Step 5: `make check`**, expected exit 0, then commit

```bash
git add -A src/data src/platform app/js tools AGENTS.md docs/design
git commit --no-gpg-sign -m "Data: the added sets over a record store; IndexedDB in platform; store.js is gone"
```

---

### Task 5: Built-in sets and set links through `fetch` in platform

**Files:**

- Create: `src/data/setFiles.ts`, `src/platform/fetch.ts`, `tools/data/setFiles.test.ts`
- Modify: `src/data/ports.ts` (`FetchResponse`, `Fetch`)
- Modify: `app/js/app.js` (`loadJSON` goes; `loadBuiltin`, `fetchSet` and `boot` call the set files)
- Modify (text): `AGENTS.md` layout row of `src/data/`

**Interfaces:**

- Consumes: `Fetch` (Decision 5), `checkSet` (`sets.ts`), `SetFile`, `Title` (`types.ts`).
- Produces, in `src/data/setFiles.ts`:
  `interface SetIndexEntry { id: string; default?: boolean; title: Title; count: number; file: string }` (what
  `build_app.py` writes to `data/sets/index.json`, read unchecked as today);
  `type FetchedSet = { kind: "text"; text: string } | { kind: "network"; error: unknown } | { kind: "http"; status: number }`;
  `interface SetFiles { loadIndex(): Promise<SetIndexEntry[]>; loadBuiltinSet(id: string, file: string): Promise<SetFile>; fetchSet(url: string): Promise<FetchedSet> }`;
  `createSetFiles(fetch: Fetch): SetFiles`.
  `loadIndex` fetches `"data/sets/index.json"`, `loadBuiltinSet` fetches `"data/sets/" + file`, both without
  `init` and both throw on `!ok` (`new Error(String(status))`, as `loadJSON` did); `loadBuiltinSet` throws
  `` new Error(`built-in set ${id} does not pass the check`) `` when `checkSet` fails or the id differs.
  `fetchSet` calls `fetch(url, { cache: "no-store" })`: a rejection → `network` with the error as thrown; `!ok` →
  `http` with the status; else `text` with `await res.text()` (a rejection of `text()` propagates, as today).
- Produces, in `src/platform/fetch.ts`: `browserFetch: Fetch` (`(url, init) => fetch(url, init)`).

- [ ] **Step 1: Write `tools/data/setFiles.test.ts`** over a fake `Fetch` that records `[url, init]` and answers
  from a table:
  - `built-in sets: the index and each file from data/sets/, through the app's check`: `loadIndex()` asks
    `["data/sets/index.json", undefined]`; `loadBuiltinSet("kurs-herbst", "k.json")` over `sample()` asks
    `["data/sets/k.json", undefined]` and returns `checkSet(sample()).set`.
  - `a built-in file that fails the check, holds another set or is missing is an error`: rejects with
    `built-in set kurs-herbst does not pass the check` (broken file; file of another id); with `"404"` for `ok: false, status: 404`.
  - `a set link is fetched past every cache; a failure is a code`: asks `[url, { cache: "no-store" }]`; a
    rejection with `new TypeError("Failed to fetch")` → `{ kind: "network", error: <that error> }`; status 404 →
    `{ kind: "http", status: 404 }`; ok → `{ kind: "text", text }`.
- [ ] **Step 2: Run it**, expected fail; implement `setFiles.ts` and `fetch.ts`; run it, expected pass.
- [ ] **Step 3: The old app.** `const setFiles = createSetFiles(browserFetch);` after the store. `boot` calls
  `setFiles.loadIndex()` where it called `loadJSON("data/sets/index.json")`; `loadBuiltin` sets
  `entry.loading = setFiles.loadBuiltinSet(entry.id, entry.file).then((set) => { entry.set = set; entry.title = set.title; })`;
  `fetchSet` maps the result: `network` → `t("sets.fetchFail", { url, why: errText(got.error) })`, `http` →
  `` why: `HTTP ${got.status}` ``, `text` → `receiveSet(got.text, { kind: "url", url }, expect)`. `loadJSON` goes.
- [ ] **Step 4: Check and parity.** `make typecheck && npx eslint . && npx prettier --check . && make test`; test
  diff (`new:` the three tests); browser test (it loads every built-in set, adds and resyncs from a link, and
  shows a failed link). `git grep -n "fetch(" app/js/app.js` prints nothing.
- [ ] **Step 5: `make check`**, expected exit 0, then commit

```bash
git add -A src/data src/platform app/js tools AGENTS.md
git commit --no-gpg-sign -m "Data: built-in sets and set links through fetch in platform; failures as codes"
```

---

### Task 6: The `?debug` clock in platform

**Files:**

- Create: `src/platform/clock.ts`, `tools/platform/clock.test.ts`
- Modify: `app/js/app.js` (the clock section, the `debug.shift` line, `debugApi.shiftDays`)
- Modify (text): `docs/design/ARCHITECTURE.md` "Where tests live": platform is covered by the browser test, and the
  clock, which needs no DOM, also by `tools/platform/clock.test.ts`

**Interfaces:**

- Consumes: `KeyValue` (Decision 5).
- Produces, in `src/platform/clock.ts`: `SHIFT_KEY = "da1:debug:shift"`;
  `interface DebugClock { now(): number; shiftDays(): number; shift(n: number): void }`;
  `debugClock(kv: KeyValue, debug: boolean, realNow: () => number = Date.now): DebugClock`. The shift is read once
  when created and only with `debug` (`+(kv.getItem(SHIFT_KEY) || 0)` in a `try`, 0 on failure);
  `now() = realNow() + shiftDays * 864e5`; `shift(n)` adds and stores `String(shiftDays)`, ignoring a failure.

- [ ] **Step 1: Write `tools/platform/clock.test.ts`**, test
  `the clock: real time without ?debug; with it shifted by the stored days, and a shift is stored`: with
  `realNow = () => 1e12`: `debug` false and a stored `"3"` → `now() === 1e12`, `shiftDays() === 0`; `debug` true
  and `"3"` → `now() === 1e12 + 3 * 864e5`; `shift(2)` → `shiftDays() === 5` and the store holds `"5"` under
  `"da1:debug:shift"`; a `KeyValue` that throws → `shiftDays() === 0` and `shift(1)` returns.
- [ ] **Step 2: Run it**, expected fail; implement; run it, expected pass.
- [ ] **Step 3: The old app.** `const clock = debugClock(kv, DEBUG); const now = () => clock.now();` replaces
  `SHIFT_KEY`, `shiftDays` and the `try` block; the debug screen shows `clock.shiftDays()`;
  `debugApi.shiftDays(n) { clock.shift(n); render(); }`. Every other `Date.now()` in `app.js` stays (phase 4).
- [ ] **Step 4: Check and parity.** `make typecheck && npx eslint . && npx prettier --check . && make test`; test
  diff (`new:` the clock test); browser test; `git grep -n "localStorage" app/js/app.js` prints nothing.
- [ ] **Step 5: `make check`**, expected exit 0, then commit

```bash
git add -A src/platform app/js tools docs/design/ARCHITECTURE.md
git commit --no-gpg-sign -m "Platform: the ?debug clock, with its stored shift"
```

---

### Task 7: The domain tests in `tools/domain/`; `unit.test.mjs` is gone

**Files:**

- Create: `tools/domain/engine.test.ts`, `fsrs.test.ts`, `exercises.test.ts`, `stats.test.ts`, `sets.test.ts`,
  `forms.test.ts`, `drills.test.ts`
- Delete: `tools/unit.test.mjs`
- Modify: `tools/test-helpers.ts` (a helper of `unit.test.mjs` such as `ids`, `ctx`, `ago`, `between`, `r4`, `codes`
  moves here when more than one new file uses it);
  `Makefile` (`test` runs the glob only; its comment); `tools/node_hook.test.ts` (the `unit.test.mjs` entry of
  `NODE_TARGETS` goes); `tools/builtin_sets.mjs` (header comment)
- Modify (text): `AGENTS.md` (layout: rows for `tools/domain/`, `tools/data/`, `tools/i18n/`, `tools/platform/`,
  `tools/test-helpers.ts`; `make test` and the rules that name `unit.test.mjs`), `docs/design/DESIGN.md`,
  `docs/design/IMPLEMENTATION.md`, `docs/design/ARCHITECTURE.md` (phase 3: "Done: …", one paragraph as phase 2 has)

**Interfaces:**

- Consumes: the helpers of `tools/test-helpers.ts` and `BUILT` (Task 3).
- Produces: 107 tests in seven files, by the section headers of `unit.test.mjs`: `engine` ← "randomness and dates",
  "6.2 answering", "6.3 choosing the next exercise", "6.4 RANDOM", "word card actions and summaries"; `fsrs` ← "14
  the review schedule"; `exercises` ← "answer comparison", "exercises"; `stats` ← "statistics"; `sets` ← both
  "word sets" sections and `preset sets: the owner's lessons set by its fixed link`; `forms` ← "verbs with forms";
  `drills` ← "drills". Each file starts with `process.env.TZ = "Europe/Berlin";` and its section comments; a helper
  used by one file lives in it.

- [ ] **Step 1: Move the tests**, a file at a time, bodies as they are; type the helpers; a test that passes what
  the domain's types forbid casts at the argument (Global Constraints). No change to `src/`.
- [ ] **Step 2: Remove `unit.test.mjs`**, its `Makefile` line and its `NODE_TARGETS` entry.
- [ ] **Step 3: Check.** `make typecheck && npx eslint . && npx prettier --check . && make test`. Expected: exit 0;
  the spec reporter's total is 118 + the 13 new tests of Tasks 2–6 for the unit tests.
- [ ] **Step 4: Parity.** Test diff: `118 tests at 4ce332c`, `0 missing or with other assertions`, `setup differs`
  only for the nine data tests of Task 3, `new:` the 13 tests of Tasks 2–6. The four simulation runs. Browser
  test. Stale paths: `unit\.test\.mjs`.
- [ ] **Step 5: `make check`**, expected exit 0, then commit

```bash
git add -A tools Makefile AGENTS.md docs/design
git commit --no-gpg-sign -m "Tests: the domain's unit tests in tools/domain/; every unit test is TypeScript"
```
