# Phase 4: The App Layer, Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Everything `app/js/app.js` decides besides drawing moves into `src/app/`: typed modules that keep their
state in plain objects, expose it as Svelte-compatible stores and change it through commands, unit tested in
`tools/app/`. `src/main.ts` composes data, platform and app for `next.html`. `app.js` stays as it is and keeps passing
the browser test.

**Architecture:** `createApp(deps)` takes the data objects (`Store`, `AddedSets`, `SetFiles`) and the app's ports
(`src/app/ports.ts`: clocks, timers, speech, service-worker updates, the `?debug` shift); platform implements the
ports. One shared state object mirrors `app.js`'s `ui`, one change signal mirrors its `render()`, and each screen
reads a store computed from that state. The app returns codes, never text; ui (phase 5) translates them. Parity is
proven without screens: unit tests that pin what `app.js` does, and a run diff that drives `app.js` (under a stand-in
DOM in Node) and the app layer with the same seeded randomness and compares every exercise and every stored byte.

**Tech Stack:** TypeScript 6.0.3 (strict, `noUncheckedIndexedAccess`, `verbatimModuleSyntax`, `erasableSyntaxOnly`),
ESLint with typescript-eslint 8.73.0, `node:test` through `tools/ts-register.mjs`, Vite 8.3.8, Svelte 5 (the app
layer imports none of it; one test calls `svelte/store`'s `get` on an app store).

**Spec:** `docs/design/ARCHITECTURE.md` ("Layers", "How state reaches the screens", "Components", "Compatibility with
`main`", "Phases" item 4 and what it takes over from phases 2 and 3), `AGENTS.md` (rules), `docs/design/DESIGN.md`
(sections 5–8, 10.4–10.6, 11.2–11.5, 12, 13, 14.3). Format and parity tools follow
`docs/design/plans/2026-12-04-phase-3-data-platform-i18n.md`.

## Decisions

Stated once here; tasks refer to them by number.

1. **The modules of `src/app/`.** One file per job; the `app.js` functions each one takes over in brackets.

   | File            | Job                                                                                                          |
   | --------------- | ------------------------------------------------------------------------------------------------------------ |
   | `ports.ts`      | What the app needs from the browser (Decision 4)                                                             |
   | `observable.ts` | `Readable<T>`, the change signal and views over it (Decision 2)                                              |
   | `codes.ts`      | Every code the app returns, and the message types built on them (Decision 6)                                |
   | `context.ts`    | `AppDeps`, the shared state `AppState` (app.js's `ui`, same field names) and `Ctx`, what every module gets   |
   | `catalog.ts`    | Sets and words (`SETS`, `WORDS`, `BY_ID`, `IDX`, `EXAMPLES`, `ORDER`, `rebuild`, `setOn`, `switchSet` …)     |
   | `app.ts`        | `createApp`, `App`, start-up (`boot`)                                                                        |
   | `shell.ts`      | Tabs and routing (`route`, `A.go`), toast, first-start window, start status, update banner, foreground return |
   | `time.ts`       | Time tracking (`interacted`, the hidden part of `visibilitychange`)                                          |
   | `exercise.ts`   | The exercise types and their building (`buildExercise`, `prepSlot`, `buildFormGap`)                          |
   | `run.ts`        | The run: learn, RANDOM, drill, try (`startRun`, `advance`, `finish`, sittings, drills, the input commands)   |
   | `feedback.ts`   | What the badge and the feedback sheet show (`badge`, `feedbackHTML`, `sittingFeedbackHTML`)                  |
   | `marks.ts`      | "I know this", "Learn again" and their undo (`markWordLearned`, `relearnWord`, `undo-known`, `undo-reset`)    |
   | `home.ts`       | Home, the done screen, the Drills screen (`viewHome`, `viewDone`, `viewDrills`, `drillsButton`, `runTop`)     |
   | `statistics.ts` | The statistics screen (`viewStats`, `cal`)                                                                   |
   | `words.ts`      | The word list and the word's card, the swipe's action (`renderWordList`, `viewWordCard`, `swipeAct`)          |
   | `peek.ts`       | The card of a word tapped in an example (`tap`, `tapWord`, `peekWordHTML`, `closePeek`)                      |
   | `settings.ts`   | Settings, reset, export, import (`viewSettings`, the `set-*` actions, `export`, `importBackup`)              |
   | `sets.ts`       | The Sets screen (`viewSets`, `receiveSet`, `storeSet`, `fetchSet`, `readSetFile`, `deleteSet` …)             |
   | `debug.ts`      | `?debug`: the `da1` helpers with today's names and the debug buttons (`debugApi`, `debug-*` actions)          |

2. **State as stores, one change signal.** `observable.ts`: `interface Readable<T> { subscribe(run: (value: T) => void): () => void }`
   (Svelte's store contract: `run` is called at once and after each change; the result unsubscribes);
   `interface Hub { view<T>(compute: () => T): Readable<T>; changed(): void }`; `createHub(before: () => void): Hub`.
   A view calls `compute` only while it has subscribers: once on subscribe, once per `changed()`. Every command ends
   with `changed()`, as `app.js`'s actions end with `render()`; `changed()` runs `before` (Decision 9) and then
   notifies. Each module exposes `state: Readable<…View>`; a view is a fresh object each time. No other store kind.

3. **The app over data.** `createApp(deps: AppDeps): App` with
   `interface AppDeps { store: Store; addedSets: AddedSets; setFiles: SetFiles; clock: Clock; realClock: Clock; rng: Rng; timers: Timers; speech: Speech; updates: Updates; page: { href: string; baseURI: string }; debug: DebugShift | null }`.
   `page` holds `location.href` and `document.baseURI` at start (for `builtinUrl`, `linkLabel`'s origin and
   `resolveSetUrl`); `debug` is non-null exactly with `?debug`. `App` is
   `{ boot(): Promise<void>; shell; run; home; words; peek; stats; settings; sets; time; debug: DebugApi | null }`.

4. **Ports** (`src/app/ports.ts`), each implemented in `src/platform/` (Task 3) or `src/main.ts`:
   `interface Clock { now(): number }`;
   `interface DebugShift { shiftDays(): number; shift(n: number): void }` (`DebugClock` satisfies both);
   `interface Timers { after(ms: number, fn: () => void): () => void }` (the result cancels);
   `interface Speech { hasVoice(): boolean; speak(text: string): void; onVoicesChanged(fn: () => void): void }`
   (platform finds the German voice as `findVoice` does and speaks as `speak` does; without one `speak` does nothing);
   `interface Updates { registered(): boolean; update(): void; apply(): void }` (`swReg`, `swReg.update()`, the
   `update-reload` action); `interface PickedFile { name: string; size: number; text(): Promise<string> }` (a chosen
   `File`); `export type { Rng } from "../domain/types.ts"`. Page visibility, pointer and keyboard events are not
   ports: ui calls commands for them (Decision 7). Service-worker registration stays out of this phase: `main.ts`
   passes `Updates` that is never registered until phase 5 moves registration to platform.

5. **Two clocks, as on main.** `deps.clock` is the `?debug`-shiftable clock: `today()`, the engine's `now`, time
   tracking, `restAll`'s `t`, the export's file name. `deps.realClock` is real time: the export's `exported`, the
   `added`/`updated` stamps of an added set (adding, resync, import) and the hourly update check. The day shift is
   `deps.debug` (`DebugShift`), used only by the debug screen and `da1.shiftDays`. `debugClock`'s default `realNow`
   becomes `() => Date.now()`, read at every call (Task 1).

6. **Codes, never text.** `codes.ts` lists every code once, `export const CODES = [...] as const`, each an i18n key
   (`"ex.empty"`, `"known.toast"`, `"sets.added"` …), and builds the message types from them: `NoteCode`, `Toast`,
   `SetsMessage`, `SheetHead`, `SheetNote`. Values a message needs travel with it as data: numbers, German words
   and sentences, set titles as `Title` with their id as the fallback (`{ id: string; title: Title }`, shown with
   `titleText(title, lang, id)`), set-file problems as the domain's `Problem`. ui resolves language, plurals and
   formats; the app never reads the interface language. **The browser's error text stays** in `sets.saveFail` and
   `sets.fetchFail` (`why: string`, `errText(e)` as today, `HTTP <status>` for a status): it is a diagnostic the
   learner rarely sees, the same text as on main, and codes for it would add strings nobody asked for.

7. **What stays in ui (phase 5).** Markup; focus and scroll (`focusAnswer`, `render(toTop)`, `keepFieldVisible`,
   scroll positions); the keyboard map and the swipe's pointer handling and animation; the search's 150 ms debounce;
   the file inputs, sharing and downloading the export; the address bar (ui calls `shell.route(location.hash)` on
   `hashchange`; `route` is idempotent); applying language and theme to the document; the toast's element; how a
   word is drawn from its `Word` (`wordHead`, `tableOf`, `formsTableHTML`, `sentenceHTML` with
   `F.sentenceTokens`). The app gives ui what these key on: `run.seq` grows with every exercise built; input
   commands return what the field should hold (Task 6).

8. **The exercise, and the rng in `app.js`'s order.** `Exercise` is a union on `screen`
   (`"0" | "1" | "2" | "3" | "4" | "5" | "5a" | "fc" | "ft" | "fs" | "art"`) over a common base, with `app.js`'s field
   names (Task 5). The run draws from `deps.rng` exactly where and in the order `app.js` draws from `Math.random`
   (engine context, `shuffle`, `distractor`, `blankVowels`, `buildTiles`, `pickGapSentence`, `formOptions`,
   `buildFormGap`'s slot, `nextItem`, `noteAnswer`). ARCHITECTURE allows other draws; this plan keeps them so the run
   diff can compare exercises exactly. `shuffle` becomes `shuffle(arr, rng)` in `exercise.ts`, the same loop.

9. **Showing home or the statistics wakes due words.** `viewHome` and `viewStats` call `E.wake` while drawing. The
   hub's `before` does the same: when no run is open and the tab is `learn` or `stats`,
   `E.wake(S.learn, today(), order, trackOf)`. Nothing is saved there, as on main. A toast's timer and other
   notifications may wake on those tabs earlier than `app.js`'s next render would; the engine wakes again before any
   choice, so no answer or saved byte differs.

10. **Commands are total.** A command does nothing when `app.js`'s button could not have been clicked: no run or
    exercise, another screen, the sheet open, or the button disabled / `aria-disabled` in `app.js`'s markup (the
    click handler's check: a used tile, "check" before anything is filled or with a slot empty, a topic with too
    few items, Add while busy or without IndexedDB). This is the one kind of runtime branch the app adds; each
    task's tests show such a call changes nothing.

11. **Call sites, not wider domain types.** Lookups `app.js` trusts (`BY_ID.get` / `IDX.get` of an id from the
    engine, the order or a drill item) go through `catalog.mustWord(id)` / `catalog.mustIndex(id)`, which throw
    `Error("unknown word <id>")`, the same outcome as `app.js`'s crash. Lookups `app.js` guards keep their guard
    (`startOne`'s `BY_ID.has`, the word card's, the peek's `filter(Boolean)`, `da1.byId`'s `?? null`, `da1.conj`'s
    `?.`). `enabledWords()` is a `Word[]` kept by `computeOrder` beside `ORDER`, so no `undefined` arises. An added
    set's fallback title reads its file through `fileTitle(file: unknown): Title | undefined` (a string or an object
    is returned as it is, anything else `undefined`), which shows the same text `app.js` shows for every file.
    `dataset` strings become typed command parameters; ui parses them.

12. **Example sentences live in the catalog**, not in `Word`: `examples: Record<string, string[]>` (words with
    sentences only) and `translations: Record<string, (string | null)[]>` (words with any translation only), built
    by `rebuild` as `EXAMPLES` / `EXAMPLES_RU`; `da1.setTranslations` replaces `translations` whole. Views carry a
    sentence as `Sentence = { text: string; idx: number; ru: string | null }`.

13. **Stored parts are cast, not checked.** The app uses a stored value as `app.js` does: compared with `===`,
    passed on, given to the domain. No app code narrows on a stored setting's type; views pass `lang` and `theme` as
    `unknown`. Test: stored `lang: ["ru"]`, `theme: 7`, `autoplay: "yes"` start, show Settings and run (Task 10).

14. **The backup path is typed.** `src/data/backup.ts` gets
    `readBackup(obj: unknown, builtinSets: readonly string[]): { backup: Backup } | { problems: string[] }`; the one
    cast lives there. `checkBackup` stays (its tests and the tools use it).

15. **`app.js` stays as it is and uses nothing of `src/app/`.** It is the reference the run diff compares with; a
    module shared by both would compare the app layer with itself, and no shared piece removes a duplicate without
    touching the old interface's code paths. `app.js` goes in phase 7.

16. **Debug helpers.** `app.debug` (null without `?debug`) is the `da1` object: today's names, arguments and
    results (`state` is the store's `S`), plus the debug screen's commands. `main.ts` sets `window.da1 = app.debug`
    on `next.html?debug`, so the browser test can compare the two pages through the same helpers.

17. **Tests.** `tools/app/*.test.ts`, over `tools/app/harness.ts` (Task 3): a booted app over stand-ins for every
    data object and port, the built-in sets from fixtures. Each test that pins an `app.js` decision names the
    `app.js` function it mirrors in brackets at the end of its name, and its expected values come from that function
    and DESIGN, not from the new code.

## Global Constraints

- Behaviour unchanged: for every input `app.js` accepts, the app layer reaches the same stored state with the same
  saves, builds the same exercises from the same random draws, and raises the same messages (as codes) at the same
  moments. Where the type checker needs narrowing, use a type (annotation, `!`, `as T`, a guard over the same test),
  not a new runtime branch; the only new branches are Decision 10's and Decision 11's.
- Storage compatibility is absolute: keys `da1:v2:settings`, `da1:v2:learn`, `da1:v2:days`, `da1:v2:drills`,
  `da1:debug:shift`, byte-identical JSON; IndexedDB `deu-trainer` v1, store `sets`, key path `id`; backup format 2;
  set files as today.
- No backward compatibility (AGENTS.md): no code, fixture or test for an older shape of progress or backup.
- Layers (ESLint): `src/app/` imports only `src/data/`, `src/domain/` and its own files; no `svelte`, platform, i18n
  or browser global (the purity lint). `src/platform/` imports only types from `src/data/` and `src/app/` (Task 1).
  `src/main.ts` may import every layer.
- `app/js/app.js` is not changed in this phase (Decision 15).
- Interface text only in `src/i18n/`; the app returns codes (Decision 6).
- TypeScript strict, no `any`, no `enum`, `namespace` or parameter properties; imports name the `.ts` file in full;
  `import type` for types. Tests may cast at an argument where they pass untrusted input on purpose.
- No new dependencies. No `innerHTML`, `outerHTML`, `insertAdjacentHTML` or `{@html}` anywhere.
- Commits: author Artsiom Kaval `<lezeroq@gmail.com>` (the repository's git config), `git commit --no-gpg-sign`
  (the lead re-signs before a push), no `Co-Authored-By` or other trailers, subject in the style of `git log` (e.g.
  `App: the learning run, its exercises and feedback`). Never push.
- Never touch `wrangler.jsonc`, `tools/deploy/deploy.sh` or the deploy job.
- No mention of folders outside the repository in any file.
- Branch builds go to `build/` (`build/p4/`, `build/parity/`), never `dist/`.
- Every task ends with `make check` exit 0 and the browser test (below) with `no problems`.

## Parity checks (used by every task)

Helpers live in `build/parity/` (git-ignored). The phase starts at the commit of this plan.

**Browser test.** `python3 tools/build_app.py build/p4/deu-trainer && make e2e-run WEB=build/p4`. Expected: ends with
`no problems` and `146 screenshots in build/e2e` (the next.html checks add no screenshot).

**Run diff (from Task 5).** `TZ=Europe/Berlin node --import ./tools/ts-register.mjs build/parity/rundiff.mjs --seed 1`
against `build/parity/web/` (`python3 tools/build_app.py build/parity/web/deu-trainer`).

- `build/parity/fakedom.mjs` sets the globals `app.js` touches, then `rundiff.mjs` imports `app/js/app.js`:
  `window = globalThis`; `document` (records `addEventListener` listeners by type; `querySelector` /
  `querySelectorAll` answer from a registry the driver fills, else an inert element: `innerHTML`, `hidden`, `value`,
  `dataset`, `style.setProperty`, `classList`, `focus`, `setAttribute`, `querySelector(All)`, `closest`, `append`,
  `remove`; `body`, `documentElement`, `createElement`, `activeElement = null`); `location` (`search: "?debug"`,
  `href`, `origin`, a `hash` whose setter stores `#<tab>` and calls the `hashchange` listeners); `localStorage` over
  a `Map`; no `indexedDB`; `fetch` reading `build/parity/web/deu-trainer/<path>`; `setTimeout` / `clearTimeout` on a
  queue the driver runs; `Date.now` the driver's clock (2026-03-27 12:00, +5 s per step); `Math.random =
  E.seeded(seed)`; `speechSynthesis` with one `de-DE` voice recording what is spoken, `SpeechSynthesisUtterance`;
  `performance.now`, `navigator = {}`, `matchMedia`. A resolve hook (`module.register`) maps `./version.js` to a
  module exporting `VERSION = "parity"`.
- The new side: `createApp` over `createStore` on another `Map`, `createAddedSets` over an unavailable record
  store, `createSetFiles` over the same file reader, both clocks on the driver's clock, `rng: E.seeded(seed)`,
  timers on a second queue, speech recording, `debug` shifting the driver's clock by days.
- Both start from `{ "da1:v2:settings": '{"sets":{"a1-core":true},"autoplay":true}' }`, boot, flush the 300 ms
  timers, and route to `learn`.
- The driver takes each step's action from a policy generator `E.seeded(seed + 100)` and the new side's run view,
  and applies the same action to both: the old side through the recorded `click` / `submit` listeners with a fake
  target (`closest("[data-act]")` gives `{ dataset: { act, … }, disabled: false, getAttribute: () => null }`; typed
  text through the registry's `#answer` and `#view .gap-in`), the new side through the matching command. After a
  right drill answer it runs both timer queues. Every 150 steps both shift a day (`da1.shiftDays(1)`,
  `app.debug.shiftDays(1)`).
- After each action it compares: the exercise (old `da1.current()`, new run view's `ex`; `id`, `level`, `screen`,
  `step`, `forms`, `askArticle`, `article`, `retried`, `target(s)`, `slot`, options' texts and `ok`, `picked`, the
  vowels, the tiles, the sentence's `idx`, the sitting, `art`, `typed`, `typedGaps`, `hintStage`, `verdict`, and the
  note: old text against `t(code)` in Russian); with a sheet open, its tone, head and notes read from the old
  `#view` HTML (`class="sheet (good|bad)"`, `<p class="fb (good|bad)">…<b>(.*?)</b>`, `<p class="fb-note">(.*?)</p>`,
  unescaped) against the new sheet through `t`; the toast (old `#toast` span text against the new toast through
  `t`/`tn`); `JSON.stringify` of `da1.state` against the new `S`; both storage `Map`s entry by entry; the spoken
  texts. The first difference prints the step, the action and both values, and exits 1.
- Scenarios, in order: `learn` 1500 steps; `random` 150; from Task 8 `drill articles` 80 and `drill forms` 80 (from
  the Drills screen's open topics).
- Expected: `rundiff: <n> steps, 0 differences`, then a line per scenario counting the exercises by screen and the
  actions taken; from Task 6 every screen of `0 1 2 3 4 5 5a fc ft fs` occurs in `learn`, retries (`form`, `synonym`
  or `otherWord`) occur, and from Task 8 `art` and `ft` occur in the drills.

**Simulation (Tasks 1 and 12).** The four runs of the phase-2 plan (its Parity checks, "Simulation"), against one
`build/parity/web/` build, on this phase's start
(`mkdir -p build/parity/start && git archive <start> src tools | tar -x -C build/parity/start`, run as
`node --import ./build/parity/start/tools/ts-register.mjs build/parity/start/tools/simulate.mjs --web build/parity/web $R`)
and on the branch. Expected: every `diff` empty.

## Review Focus

1. A phone back after days away (due words; on `?debug`, a shifted day): the learner expects home's queue numbers
   and the first exercise to be those of main. Pinned by `showing home or the statistics wakes due words; …` (Task 3),
   the next.html comparison of `da1.state` (Task 3) and the run diff's day shifts (Task 5).
2. A typed answer that is nearly right (a form, a synonym, another word of the sets, only spaces, one of two gaps
   empty): one free retry or a note, never two retries, never a penalty for the note. Pinned by Task 6's typed and
   gaps tests and the run diff's retries.
3. A tap that lands twice or late (a double tap on an answer, "next" during a drill's 0.7 s, a toast's timer after a
   newer toast): counted once, nothing skipped. Pinned by `an answer while the sheet is open, or a second one, …`
   (Task 5), `a tap during the pause goes on once; …` (Task 8) and `a toast lasts …; a new one replaces it` (Task 3).
4. The `?debug` clock shifted against real time: the export's time and the set stamps stay real, the day and the
   queue shift. Pinned by `export: …` (Task 10) and `adding from a link: …` (Task 11).
5. Storage that fails mid-action (IndexedDB missing at an import with sets, a `put` that rejects): nothing half
   done, the message as on main. Pinned by `import: …without IndexedDB…` (Task 10) and `storing fails: …` (Task 11).

---

### Task 1: What phase 4 starts with: type exports, one index entry type, read-only defaults, the clock, the lint

**Files:**

- Modify: `src/domain/engine.ts`, `stats.ts`, `forms.ts`, `exercises.ts` (`export` on the types below, nothing else)
- Modify: `src/data/setFiles.ts` (`SetIndexEntry.default` required); `tools/builtin_sets.d.mts` (`BuiltinEntry` goes;
  `index: SetIndexEntry[]`, imported as a type from `../src/data/setFiles.ts`)
- Modify: `src/data/store.ts` (`DEFAULT_SETTINGS`' type); `tools/data/store.test.ts` (a type case)
- Modify: `src/platform/clock.ts` (`realNow`); `tools/platform/clock.test.ts`
- Modify: `eslint.config.js` (`layer()`'s `typesOnly`; platform; the `Intl` guard's comment); `tools/lint_guards.test.ts`
- Modify: `tools/i18n/strings.test.ts` (`afterEach`)
- Modify: `docs/design/ARCHITECTURE.md` (phase 4 item: "Task 1's items are in place")

**Interfaces:**

- Produces: exported `Outcome`, `QueueSummary`, `TrackOf` (engine); `CalendarWeek`, `CalendarDay`, `Counted` (stats);
  `FormsRow`, `FormPart`, `RegularForms`, `SentenceToken`, `VerbShape`, `LookupShape` (forms); `WordShape`
  (exercises). `SetIndexEntry { id: string; default: boolean; title: Title; count: number; file: string }`, the one
  type of an index entry. `DEFAULT_SETTINGS: Readonly<Omit<Settings, "sets">> & { readonly sets: Readonly<Record<string, boolean>> }`
  (same value). `debugClock(kv, debug, realNow = () => Date.now())`. The lint every later platform file passes.

- [ ] **Step 1: Write the failing tests.**
  - `tools/lint_guards.test.ts`, test `platform may import only types from data and app`:
    `import { createStore } from "../data/store.ts";` and `import { createApp } from "../app/app.ts";` in
    `src/platform/x.ts` are errors of `no-restricted-syntax` whose message contains `imports only types from data
    and app`; `import type { KeyValue } from "../data/ports.ts";` and `import type { Clock } from "../app/ports.ts";`
    are clean. The existing `i18n may import only types from the domain` keeps passing unchanged.
  - `tools/platform/clock.test.ts`, test `the clock reads Date.now at every call, not when it is made`: make
    `debugClock(fakeKv({}).kv, false)`, then replace `Date.now` with `() => 5` (restored in `finally`):
    `now() === 5`.
  - `tools/data/store.test.ts`, at the end, outside any test, a function the type check runs:
    `// @ts-expect-error the defaults' sets are shared by every store` above `DEFAULT_SETTINGS.sets.x = true;`, and
    the same for `DEFAULT_SETTINGS.lang = "en";`.
- [ ] **Step 2: Run them.** `node --import ./tools/ts-register.mjs --test tools/lint_guards.test.ts tools/platform/clock.test.ts && make typecheck`.
  Expected: the lint test and the clock test fail; `typecheck` fails on the unused `@ts-expect-error`s.
- [ ] **Step 3: Implement.** In `eslint.config.js`, `layer()`'s option `domainTypes` becomes `typesOnly: string[]`
  (message `` `src/${name}/ imports only types from ${typesOnly.join(" and ")}` ``); i18n gets
  `typesOnly: ["domain"]`, platform `layer("platform", ["ui"], { typesOnly: ["data", "app"] })`. The `Intl` guard's
  comment adds: deliberate evasion (a stored method, `Reflect.apply`, a call through another name) is not caught;
  the guard stops mistakes. The type exports, `SetIndexEntry`, `DEFAULT_SETTINGS`' type and `realNow` as in
  Interfaces; `createStore` keeps `Object.assign({}, DEFAULT_SETTINGS, …)`. `strings.test.ts` gets
  `afterEach(() => setLang("ru"))`.
- [ ] **Step 4: Check.** `make check`, the simulation (Parity checks) and the browser test. Expected: exit 0; every
  `diff` empty; `no problems`.
- [ ] **Step 5: Commit**

```bash
git add src/domain src/data src/platform tools eslint.config.js docs/design/ARCHITECTURE.md
git commit --no-gpg-sign -m "Phase 4 starts: domain result types exported, one index entry type, read-only defaults, platform imports only types"
```

---

### Task 2: Ports, the change signal, the codes and the catalog of sets and words

**Files:**

- Create: `src/app/ports.ts`, `src/app/observable.ts`, `src/app/codes.ts`, `src/app/catalog.ts`
- Create: `tools/app/observable.test.ts`, `tools/app/codes.test.ts`, `tools/app/catalog.test.ts`
- Modify: `src/platform/clock.ts` (header: `DebugClock` satisfies the app's `Clock` and `DebugShift`);
  `tools/platform/clock.test.ts` (a type line: `const c: Clock & DebugShift = debugClock(kv, true);`)

**Interfaces:**

- Produces: the ports (Decision 4); `Readable`, `Hub`, `createHub` (Decision 2); `CODES`, `type Code`, and
  `type Toast = { code: "error.load" }` to start (later tasks add members).
- Produces, in `catalog.ts`:
  - `type SetEntry = BuiltinEntry | AddedEntry`, with
    `BuiltinEntry { id; builtin: true; default: boolean; title: Title; count: number; file: string; set: SetFile | null; loading: Promise<void> | null }`
    and `AddedEntry { id; builtin: false; default: true; title: Title; set: SetFile | null; rec: AddedSet; problems: Problem[] | null }`;
  - `interface Counts { fresh: number; learning: number; learned: number; mastered: number; total: number }`;
  - `interface Catalog { sets: SetEntry[]; words: Word[]; order: string[]; enabledWords: Word[]; enabled: ReadonlySet<string>; lookup: Map<string, string[]>; examples: Record<string, string[]>; translations: Record<string, (string | null)[]>; allLoaded: boolean; word(id: string): Word | undefined; mustWord(id: string): Word; mustIndex(id: string): number; setById(id: string): SetEntry | undefined; setOn(entry: SetEntry): boolean; groupOn(setId: string, groupId: string): boolean; wordOn(w: Word): boolean; enabledSets(): SetEntry[]; groupOf(w: Word): SetGroup | undefined; trackOf(id: string): Track; translation(id: string, idx: number): string | null; countWords(words: readonly Word[]): Counts; setCounts(entry: SetEntry): Counts; nextDisabledSet(): { set: SetEntry; n: number } | null; addedRecords(): AddedSet[]; formsOf(w: Word): string[]; synonymsOf(w: Word): { w: string; forms: string[] }[]; verbForms(w: Word): string[]; verbParts(w: Word): string[]; rebuild(): void; computeOrder(): void; loadBuiltin(entry: BuiltinEntry): Promise<void>; loadAllBuiltins(): Promise<void>; switchSet(id: string, on: boolean): Promise<void>; switchGroup(key: string, on: boolean): void }`;
  - `createCatalog(c: { S: Stored; save: Store["save"]; setFiles: SetFiles; toast(t: Toast): void }): Catalog`;
  - `fileTitle(file: unknown): Title | undefined` (Decision 11).
- Each member keeps the body of the `app.js` function of the same name (Decision 11 for the lookups; `rebuild`
  builds `vc` and `irr` as `app.js` does; `translation` is `ruOf`). `switchSet` replaces `S.settings.sets` with a new
  object as `app.js` does, never writing into it.

- [ ] **Step 1: Write `tools/app/observable.test.ts`.**
  - `a view gives its value at once and after each change, only while subscribed`: a counting `compute`; no call
    before `subscribe`; `subscribe` → `run(1)`; `changed()` → `run(2)`; after unsubscribing, `changed()` calls
    neither `compute` nor `run`.
  - `a view is a Svelte store`: `get(hub.view(() => 7))` (`svelte/store`) is `7`.
  - `changed() runs the hook before it notifies`: the order of calls is `["before", "run"]`.
- [ ] **Step 2: Write `tools/app/codes.test.ts`.** `every code the app returns is an interface string`:
  `CODES.every(hasKey)`; at the end of the file, for the type check, `export const codesAreKeys: readonly Key[] = CODES;`.
- [ ] **Step 3: Write `tools/app/catalog.test.ts`**, each over a catalog made in the test from `createStore(fakeKv(…))`
  and entries for `sample()` and `formsSet()` (both built-in, loaded through a fake `SetFiles` serving
  `checkSet(…).set`), then `rebuild()`:
  - `the words of the loaded sets in learning order, with their path, examples and translations (rebuild, trackOf)`:
    `words` ids equal `SE.orderedWords([sample, forms]).map((x) => x.uid)`; `trackOf("verben-test:sein") === "forms"`,
    `trackOf("verben-test:arbeiten") === "formsRegular"`, `trackOf("kurs-herbst:wohnung") === "word"`;
    `examples[uid]` is the German side of each word's `ex` and absent for a word without sentences;
    `translations[uid]` is the Russian side (with `null`s) for a word with any translation and absent otherwise;
    `translation(uid, i)` is that entry or `null`, also for `i = -1`.
  - `the order holds the enabled sets and groups only (computeOrder, wordOn, setOn)`: `groupsOff`
    `{ "kurs-herbst:woche-02": true }` leaves its words out of `order` but in `words`; `sets: { "verben-test": false }`
    leaves the verbs out; an added entry without a choice is on; `enabled` equals `new Set(order)`;
    `enabledWords.map((w) => w.id)` equals `order`.
  - `words by state over the enabled groups (countWords, setCounts)`: progress with one word at `iv: 0`, one at
    `iv: 3`, one at `iv: 30` gives `learning 1, learned 1, mastered 1` and `fresh` the rest.
  - `the first set that is off with new words in its enabled groups (nextDisabledSet)`: verbs off →
    `{ set: <verben-test entry>, n: 12 }`; with progress for all 12 → `null`.
  - `what a typed answer may be mistaken for (formsOf, synonymsOf, verbForms, verbParts)`: a plural `"A/B (x)"` adds
    `A` and `B`; `synonymsOf` leaves the word out; `verbParts` of `aufstehen` holds `stehe` and `auf`.
  - `switching a set: a new object, a built-in one loads first, a failed load is a toast (switchSet)`: switching the
    unloaded verbs on fetches them, puts them in `order`, writes `da1:v2:settings`, and `DEFAULT_SETTINGS.sets` is
    still `{}`; a rejecting `loadBuiltinSet` → `toast({ code: "error.load" })` and `order` recomputed.
  - `switching a group: only "off" is stored, groupsOff goes when empty (switchGroup)`.
  - `a built-in set loads once when asked twice at once, and again after a failure (loadBuiltin)`.
  - `an id app.js trusts throws, a guarded lookup gives undefined (mustWord, word)`.
  - `an added set's title: its file's, else its id (boot, fileTitle)`: `fileTitle({ title: "T" }) === "T"`,
    `fileTitle({ title: { ru: "Р" } })` deep-equals `{ ru: "Р" }`, `fileTitle(7)`, `fileTitle(null)` and
    `fileTitle({})` are `undefined`.
- [ ] **Step 4: Run them**, expected fail (no `src/app/`); implement; run again, expected pass.
- [ ] **Step 5: Check.** `make check` and the browser test. Expected: exit 0; `no problems`.
- [ ] **Step 6: Commit**

```bash
git add src/app src/platform/clock.ts tools/app tools/platform/clock.test.ts
git commit --no-gpg-sign -m "App: ports, stores over one change signal, codes, and the catalog of sets and words"
```

---

### Task 3: Start-up and the shell; `main.ts` composes the app for `next.html`

**Files:**

- Create: `src/app/context.ts`, `src/app/app.ts`, `src/app/shell.ts`, `src/app/debug.ts` (the reading helpers)
- Create: `src/platform/timers.ts`, `src/platform/speech.ts`
- Create: `tools/app/harness.ts`, `tools/app/boot.test.ts`, `tools/app/shell.test.ts`
- Modify: `src/app/codes.ts`; `src/main.ts`; `tools/e2e.mjs` (the next.html block)
- Modify (text): `AGENTS.md` (layout rows: `src/app/`, `tools/app/`, the two platform files; the "During the rewrite"
  paragraph names `src/app/`)

**Interfaces:**

- Consumes: Task 2; `Store`, `Stored`, `AddedSets`, `SetFiles`, `SetIndexEntry` (data).
- Produces, in `context.ts`: `AppDeps` (Decision 3);
  `type Tab = "learn" | "words" | "stats" | "settings" | "sets" | "drills"`;
  `interface AppState { status: "loading" | "failed" | "ready"; tab: Tab; welcome: boolean; toast: Toast | null; update: boolean; voice: boolean }`
  (later tasks add `run`, `hints`, `undo`, `lastSentence` (5), `calSel` (7), `wordId`, `words`, `peek` (9),
  `confirm` (10), `sets` (11), and `route` clears each as `app.js`'s `route` does);
  `interface Ctx { deps: AppDeps; S: Stored; save: Store["save"]; state: AppState; catalog: Catalog; hub: Hub; today(): string; engineCtx(): EngineCtx; toast(t: Toast): void; hideToast(): void }`.
  `today()` is `E.dayKey(new Date(deps.clock.now()))`; `engineCtx()` is `app.js`'s (with `rng: deps.rng`).
- Produces, in `shell.ts`: `TOAST_MS = 2400`, `TOAST_ACTION_MS = 6000`;
  `interface ShellView { status; tab: Tab; focus: boolean; welcome: { sets: { id: string; title: Title; count: number }[] } | null; toast: Toast | null; update: boolean; voice: boolean; lang: unknown; theme: unknown }`;
  `interface Shell { state: Readable<ShellView>; route(hash: string): void; go(tab: Tab): void; welcomeOn(): Promise<void>; welcomeClose(): void; hideToast(): void }`.
  `route` takes `"#words"` or `"words"`; `go(tab)` is `A.go` and routes at once (Decision 7).
- Produces, in `app.ts`: `App`, `createApp(deps: AppDeps): App`; `boot()` is `app.js`'s `boot` minus the browser
  parts (theme, language, `navigator.storage.persist`, service worker, the first `route`): status, index and added
  sets, first start, the enabled built-in sets, `rebuild`, `voice = speech.hasVoice()` and
  `speech.onVoicesChanged` (notify when presence changes), then `timers.after(300, …)` for the other sets.
- Produces, in `debug.ts`: `interface DebugApi` with today's reading helpers `state`, `words()`, `conj(id)`,
  `examples()`, `translations()`, `sets()`, `order()`, `allLoaded()`, `byId(id)`, `today()`, `lookup(word, opts?)`,
  and `shiftDays(n)` (`deps.debug.shift(n)`, then `changed()`; the run diff needs it from Task 5).
- Produces, in platform: `browserTimers: Timers` (`setTimeout` / `clearTimeout`); `browserSpeech(): Speech` (the
  voice found as `findVoice` finds it, at creation and before calling a `voiceschanged` listener; `speak` as `app.js`
  speaks; without `speechSynthesis` no voice and no listener).
- Produces, in `tools/app/harness.ts`:
  `harness(o?: { storage?: Record<string, string>; builtins?: { file: SetFileJson; default: boolean }[]; added?: AddedSet[]; db?: boolean; seed?: number; debug?: boolean; voice?: boolean; links?: Record<string, FetchedSet> }): Promise<H>`
  with `H = { app: App; S: Stored; kv: Map<string, string>; writes: string[]; db: Map<string, AddedSet> | null; fetched: string[]; spoken: string[]; clock: { shifted: number; real: number }; timers: { advance(ms: number): void }; updates: { calls: string[] }; value<T>(s: Readable<T>): T }`.
  Defaults: built-ins `sample()` (default) and `formsSet()` (not default); storage
  `{ "da1:v2:settings": '{"sets":{"kurs-herbst":true}}' }`; seed 1; both clocks at `TODAY` 12:00 local; voice on;
  IndexedDB on; `?debug` on (so tests read `app.debug`). It boots and calls `shell.route("")`; the 300 ms timer is left to the test.

- [ ] **Step 1: Write `tools/app/boot.test.ts`.**
  - `start-up: built-in sets from the index, the added ones after them in the order added; a built-in id wins; an
    added set that no longer passes keeps its problems (boot)`: `da1.sets()`'s `id`, `builtin`, `loaded`, `on`,
    `problems`, `source` as `app.js` gives them.
  - `first start: no default set on, the window open, nothing stored until it is answered (boot, isFirstStart)`:
    empty storage → every `sets()` entry `on: false`, `welcome.sets` lists `kurs-herbst` with its word count,
    `writes` is `[]`.
  - `the enabled built-in sets load at start, the others 300 ms later (boot, loadAllBuiltins)`: `fetched` holds the
    index and the sample's file; after `advance(300)` also the verbs', and `allLoaded()` is true.
  - `a failing index or enabled set fails the start; a failing other set does not (boot)`: status `failed`; with the
    verbs' file failing, `ready` and `allLoaded()` true after 300 ms.
  - `without IndexedDB the start goes on with the built-in sets (boot, loadAddedSets)`.
  - `the voice: found at start, and a change of voices notifies (findVoice, voiceschanged)`.
- [ ] **Step 2: Write `tools/app/shell.test.ts`.**
  - `route: a known tab, else learn, from "#tab" or "tab" (route)`.
  - `shiftDays moves today and the queue, not real time (da1.shiftDays)`: `today()` one day later, `realClock`
    untouched.
  - `a toast lasts 2.4 s, one with an action 6 s; a new one replaces it and its timer (toast, hideToast)`.
  - `welcome: switching on turns on every default built-in set and loads it; closing stores it off (welcome-on, welcome-close)`.
  - `showing home or the statistics wakes due words; another tab does not; nothing is saved (viewHome, viewStats)`:
    a word with `s: 5, iv: 3, due: TODAY` and memory → after `route("#words")` its `due` is still `TODAY`; after
    `route("#learn")` it is `null`; no `da1:v2:learn` write.
- [ ] **Step 3: Run them**, expected fail; implement `context.ts`, `app.ts`, `shell.ts`, `debug.ts`, the platform
  files and the harness; run them, expected pass.
- [ ] **Step 4: `main.ts`.**

```ts
const kv = browserKeyValue();
const DEBUG = new URLSearchParams(location.search).has("debug");
const clock = debugClock(kv, DEBUG);
const app = createApp({
  store: createStore(kv),
  addedSets: createAddedSets(indexedDbStore(SETS_DB)),
  setFiles: createSetFiles(browserFetch),
  clock,
  realClock: { now: () => Date.now() },
  rng: Math.random,
  timers: browserTimers,
  speech: browserSpeech(),
  updates: { registered: () => false, update() {}, apply() {} }, // the service worker comes with the screens (phase 5)
  page: { href: location.href, baseURI: document.baseURI },
  debug: DEBUG ? clock : null,
});
if (app.debug) (window as Window & { da1?: DebugApi }).da1 = app.debug;
void app.boot().then(() => app.shell.route(location.hash));
```

  then the `mount` as today (App takes no props in this phase).
- [ ] **Step 5: The browser test compares the pages.** The next.html block of `tools/e2e.mjs` becomes: two fresh
  browser contexts, each seeded (as `freshProfile` does) with the `localStorage` of `tools/fixtures/progress-v2.json`;
  one opens `?debug`, the other `next.html?debug`; after `da1.allLoaded()` on both, `JSON.stringify` of `da1.state`,
  `da1.order()`, `da1.sets()`, `da1.today()`, `da1.words().length`, `Object.keys(da1.examples()).length`,
  `da1.lookup("ist")` and `da1.byId(da1.order()[0])` are equal (one `check` each, naming the helper); next.html still
  shows `h1` `deu-trainer` and logs no console error.
- [ ] **Step 6: Check.** `make check` and the browser test. Expected: exit 0; `no problems` (the new checks pass:
  the fixture has a due word, so `state` also proves Decision 9).
- [ ] **Step 7: Commit**

```bash
git add src/app src/platform src/main.ts tools/app tools/e2e.mjs AGENTS.md
git commit --no-gpg-sign -m "App: start-up and the shell; main.ts composes data, platform and app for next.html"
```

---

### Task 4: Time tracking and the return to the foreground

**Files:**

- Create: `src/app/time.ts`, `tools/app/time.test.ts`
- Modify: `src/app/shell.ts`, `src/app/app.ts`, `src/app/debug.ts` (`updateChecks`)

**Interfaces:**

- Produces: `interface Time { interacted(): void }` (`app.time`; notifies nothing, as `interacted` renders nothing);
  on `Shell`: `visibility(visible: boolean): void`, `updateReady(): void` (`showUpdate`), `applyUpdate(): void`
  (`update-reload`: `updates.apply()`); `UPDATE_EVERY = 3_600_000`; `DebugApi.updateChecks(back?: number): number`.
- `visibility(false)`: `save("days", "learn")` and a new gap (the first listener). `visibility(true)`:
  `updates.update()` when registered (the first listener), then the counted check (`checkForUpdate` with
  `realClock.now()`; `lastUpdateCheck` starts at `realClock.now()` when the app is made), then `changed()` only
  when no run is open.

- [ ] **Step 1: Write `tools/app/time.test.ts`.**
  - `an interaction adds the active gap to today; the days are saved at most every 10 s (interacted)`: interactions
    at 0, 5, 70 and 75 s on the shifted clock → `S.days[TODAY].ms === 10_000`; `da1:v2:days` written at the first
    and not again before 10 s.
  - `hiding the page saves days and learn and starts a new gap (visibilitychange)`.
  - `back in the foreground the service worker is asked each time; the counted check at most once an hour of real
    time (visibilitychange, checkForUpdate)`: registered → `update` on every `visibility(true)`;
    `updateChecks()` 0, then 1 after the real clock moves an hour, still 1 at once after; the shifted clock moving
    days changes nothing; not registered → no call, no count. `updateChecks(3_600_000)` moves the last check back.
  - `back in the foreground the views are notified unless a run is open (visibilitychange)` (the run half joins in Task 5).
  - `an update ready shows the banner; applying it asks the service worker (showUpdate, update-reload)`.
- [ ] **Step 2: Run**, expected fail; implement; run, expected pass.
- [ ] **Step 3: Check.** `make check` and the browser test. Expected: exit 0; `no problems`.
- [ ] **Step 4: Commit**

```bash
git add src/app tools/app
git commit --no-gpg-sign -m "App: time tracking, the update check on returning to the foreground"
```

---

### Task 5: The learning run: learn, RANDOM and try, its exercises, sittings, feedback and "I know this"

**Files:**

- Create: `src/app/exercise.ts`, `src/app/run.ts`, `src/app/feedback.ts`, `src/app/marks.ts`, `tools/app/run.test.ts`
- Modify: `src/app/context.ts` (`run`, `hints`, `undo`, `lastSentence`), `codes.ts` (toasts `known.toast`,
  `card.reset.toast`; sheet heads and notes), `shell.ts` (`route` ends the run; Decision 9 skips a run), `app.ts`
- Create (not committed): `build/parity/fakedom.mjs`, `build/parity/rundiff.mjs`

**Interfaces:**

- Consumes: Tasks 2–4; `E.next`, `randomNext`, `answer`, `randomAnswer`, `answerSlot`, `endSitting`, `markLearned`,
  `undoWord`, `resetWord`, `restoreWord`, `levelOf`; `Outcome` (Task 1).
- Produces, in `exercise.ts`:
  - `interface Option { text: string; ok: boolean }`; `type Vowels = ReturnType<typeof X.blankVowels> & { filled: (string | null)[]; sel: number | null }`;
    `type Tiles = ReturnType<typeof X.buildTiles> & { used: (number | null)[] }`;
    `interface Sitting { slots: Slot[]; i: number; results: { slot: Slot; ok: boolean; given: string | null }[]; shown: boolean }`;
  - `interface ExerciseBase { id: string; level: ExerciseId; word: Word; step: number; forms: boolean; askArticle: boolean; article: Article | null; retried: boolean; note: NoteCode | null }`;
  - `type Exercise = ExerciseBase & ({ screen: "0" } | { screen: "1"; options: Option[]; picked: number | null } | { screen: "2"; vowels: Vowels } | { screen: "3" | "4"; tiles: Tiles } | { screen: "5"; sentence: { idx: number; parts: SentencePart[] }; target: string; typed: string | null } | { screen: "5a"; target: string; typed: string | null } | { screen: "fc"; sit: Sitting; slot: Slot; target: string; options: Option[]; picked: number | null } | { screen: "ft"; sit: Sitting; slot: Slot; target: string; typed: string | null; verdict: Verdict | null } | { screen: "fs"; sentence: { idx: number; parts: SentencePart[] } | null; slot: Slot; targets: string[]; target: string; typedGaps: string[] | null; hintStage: number } | { screen: "art"; art: ReturnType<typeof X.buildArticleExercise> })`;
  - `buildExercise(c: Ctx, id: string, level: ExerciseId, item?: DrillItem | null): Exercise`, `prepSlot(ex, rng)`,
    `shuffle<T>(arr: readonly T[], rng: Rng): T[]` (Decision 8).
- Produces, in `run.ts`: `type Mode = "learn" | "random" | "drill" | "try"`;
  `interface Feedback { correct: boolean; res: Partial<Outcome & { passed: boolean; relearn: boolean }>; given: string | null; unknown: boolean; wrongForm: boolean; quiet?: boolean; sitting?: boolean }`;
  `interface RunState { mode: Mode; ex: Exercise | null; fb: Feedback | null; done: boolean; relearned: number; drill?: { topic: Topic; items: DrillItem[]; run: DrillRun; item?: DrillItem | null } }`;
  `interface RunView { mode: Mode; seq: number; done: boolean; ex: Exercise | null; fb: Feedback | null; sheet: Sheet | null; badge: Badge | null; canKnow: boolean; card: Sentence | null; day: DayStats; hints: ReadonlySet<string> }`
  (`card`: the level-0 card's sentence, `cardSentence`);
  `interface Run { state: Readable<RunView | null>; start(mode: "learn" | "random"): void; startOne(id: string, level: ExerciseId, mode?: "try" | "learn" | "random"): void; close(): void; next(): void; cardNext(): void; dontKnow(): void; knowNow(): void; sitNext(): void; hint(key: string): void }`.
  `start` is `A.start` (`startRun`, then `autoPlay`); `startOne`'s mode defaults to `"try"`; `next` is `A.next`;
  `cardNext` is `card-next`; `sitNext` is `sit-next`. Internal, for Tasks 6–8: `finish`, `sitAnswer`, `advance`,
  `autoPlay`.
- Produces, in `feedback.ts`:
  `type Badge = { kind: "drill"; topic: string } | { kind: "art" } | { kind: "level"; random: boolean; n: string; name: string }`
  (`name` the `level.<lv>` key's tail: `"5a"` when level 5 shows 5a); `badgeOf(c: Ctx, run: RunState): Badge | null`;
  `interface Sheet { tone: "good" | "bad"; head: SheetHead; compare: { given: string; right: string } | null; table: { kind: "slot"; need: Slot } | { kind: "results"; results: Partial<Record<Slot, { ok: boolean; given: string | null }>> } | null; sentence: Sentence | null; notes: SheetNote[] }`;
  `sheetOf(c: Ctx, run: RunState): Sheet | null` (null without a sheet or for a quiet drill answer);
  `type SheetHead = "fb.right" | "fb.wrong" | "fb.unknown" | "sit.right" | "sit.wrong"`;
  `SheetNote = { code: "fb.completed"; days: number } | { code: "ex.forms.wrongForm" | "fb.entered" | "fb.formsEntered" | "fb.dropped" | "fb.relearn" | "sit.passed" | "sit.again" }`.
- Produces, in `marks.ts`: `markLearned(c: Ctx, id: string): void`, `relearn(c, id)`, `undoKnown(c)`, `undoReset(c)`;
  `type Undo = { kind: "known"; id: string; day: string; prev: WordState | null; counted: boolean; added: string | null } | { kind: "reset"; id: string; saved: { prev: WordState | null; last: boolean } }`;
  toasts `{ code: "known.toast"; word: string; days: number; undo: "known" }` and
  `{ code: "card.reset.toast"; word: string; undo: "reset" }` (`word` is `X.withArticle`).

- [ ] **Step 1: Write `tools/app/run.test.ts`.** Exercises of a chosen word and level come from
  `startOne(id, level, "learn")`.
  - `learn: the engine's next exercise for its word; learn is saved before it shows (startRun, advance)`: the run's
    `ex.id` and `ex.level` equal `E.next` on a `structuredClone` of `S.learn` with `E.seeded(1)` and the same context;
    `da1:v2:learn` written; `seq` 1.
  - `level 0 in learn counts the card and goes straight on (finish)`: `cardNext()` → `seq` 2, no `fb`,
    `S.days[TODAY].ex === 1`.
  - `an answer in learn: engine answer and the day's count; the sheet opens (finish)`: `dontKnow()` on level 1 →
    `fb` `{ correct: false, unknown: true }`, the word's `n` and `w` 1, the day `ex 1, ok 0`, both parts saved.
  - `an answer while the sheet is open, or a second one, changes nothing (finish)`: a second `dontKnow()` and a
    `cardNext()` leave `S` and `writes` as they were.
  - `RANDOM: a learned word, randomAnswer, and a wrong answer counts a word to learn again (randomNext, finish)`:
    `relearned` 1; the day counted with `{}` (no `new`, no `learned`); the sheet's notes include `fb.relearn`.
  - `try: one exercise that stores and counts nothing; next ends it (startOne, A.next)`: no write after `dontKnow()`;
    `next()` → run `null`. `startOne("nope:x", "1")` opens nothing.
  - `"I know this": learned at once, the next exercise, a toast with undo; undo restores both words unless the
    replacement is on screen (know-now, markWordLearned, undo-known)`: the toast `{ code: "known.toast", days: <iv> }`;
    `undoKnown()` restores the word's state and the day's `learned`; `canKnow` false with the sheet open.
  - `undo is offered until the next answer (finish)`: after `knowNow()` an answer clears `undo` and the toast;
    `undoKnown()` then changes nothing.
  - `a sitting: a wrong slot shows the form until next, the third mistake ends it, all right passes (sitAnswer, sitNext)`:
    `verben-test:sein` at step 5: `dontKnow()` → `sit.shown`; `sitNext()` → next slot; at the third mistake the
    sheet `{ head: "fb.wrong", notes: [{ code: "fb.dropped" }] }` and step 4.
  - `close and route end the run; learn and days are saved on close (close-run, route)`.
  - `done: nothing active left (advance)`: every word resting → `done` true, `ex` null.
  - `autoplay: the card is spoken when it shows, an answer speaks the word with its article, a sitting's end the
    infinitive (autoPlay, finish, sitNext)`: `spoken` in order; with autoplay off, nothing.
  - `the badge: a level and its name, RANDOM, a forms word's level by its step, the article exercise (badge)`:
    level 5 shown as 5a → `{ n: "5a", name: "5a" }`; a forms word at step 5 → `n: "1a"`; RANDOM of a forms word →
    the label of `FORMS_REVIEW`.
  - `the sheet: the comparison only after a wrong answer with something given, the right text by screen, the
    sentence, the notes in order (feedbackHTML)`: `sheetOf` over run states built in the test: screen 5 →
    `right: target`; screen 3 asking the article → `withArticle`; screen 1 → `w.w`; `res` with `completed`,
    `entered`, `dropped`, `relearn` and `wrongForm` → notes in that order with `days` the word's `iv`; a wrong `fs`
    or `ft` → `table: { kind: "slot", need: slot }`.
  - `the sheet after a sitting: passed with the forms path entered, not all right, dropped (sittingFeedbackHTML)`.
  - `hints: a sentence's translation opens and closes, and all close at the next exercise (hint, advance)`.
  - `showing home during a run wakes nothing; back in the foreground during a run notifies nothing (viewHome, visibilitychange)`.
- [ ] **Step 2: Run**, expected fail; implement; run, expected pass.
- [ ] **Step 3: The run diff.** Write `fakedom.mjs` and `rundiff.mjs` (Parity checks) with this task's policy: on
  screen `0` `cardNext`, on `1` the right option; otherwise `dontKnow` (70 %), `knowNow` (15 %, then `undoKnown` half
  the time), close and start again (5 %), the right option on `1` / `fc` where shown; on a sheet `next`; on a shown
  sitting slot `sitNext`. Run it. Expected: `0 differences`; `learn` and `random` both ran.
- [ ] **Step 4: Check.** `make check` and the browser test. Expected: exit 0; `no problems`.
- [ ] **Step 5: Commit**

```bash
git add src/app tools/app
git commit --no-gpg-sign -m "App: the learning run, its exercises, sittings and feedback, and \"I know this\" with undo"
```

---

### Task 6: The answers: choices, vowels, letters, typing, gaps, articles and the verb's hint

**Files:**

- Modify: `src/app/run.ts`, `src/app/codes.ts` (`NoteCode`; toast `ex.pickArticle`); `tools/app/answers.test.ts` (create)
- Modify (not committed): `build/parity/rundiff.mjs` (the full policy)

**Interfaces:**

- Consumes: Task 5.
- Produces, on `Run`: `choose(i: number)`, `vowel(c: string)`, `vblank(i: number)`, `clearVowel()`, `checkVowels()`,
  `tile(id: number)`, `slot(i: number)`, `checkTiles()`, `article(a: Article)`, `artAnswer(a: Article)`,
  `fchoose(i: number)`, `submitTyped(text: string): string | null`, `submitSlot(text: string): string | null`,
  `submitGaps(values: readonly string[], from: number): { keep: boolean; focus: number } | null`, `formsHint()`.
  `submitTyped` / `submitSlot` return the text the field keeps while the exercise stays open (the typed text after a
  note, `""` for a retry), `null` otherwise. `submitGaps`' `from` is the index of the focused gap (`-1`: none); it
  returns where the focus goes and whether the values stay (`keep: false` after a retry, as `render()` clears them),
  `null` when answered or nothing happened. `type NoteCode = "ex.pickArticle" | "ex.empty" | "ex.form" | "ex.synonym" | "ex.otherWord" | "ex.otherWordNoHint" | "ex.forms.wrongForm" | "ex.forms.fill"`.
  `article(a)` clears the note only when it is `"ex.pickArticle"` (the text compare of `app.js`).

- [ ] **Step 1: Write `tools/app/answers.test.ts`.** A test set built in the file adds a noun with two articles
  (`See`, `a: ["der", "die"]`) and a long noun to the fixtures where a test needs one.
  - `typed: the article first, then not empty; both keep the field (submitTyped)`: no article → note
    `ex.pickArticle`, returns the typed text; `"  "` → `ex.empty`.
  - `typed: a form or a synonym gets one retry with the field cleared, the second answer is judged (submitTyped)`.
  - `level 5: another word of the sets that fits gets one retry with its translation open (submitTyped, otherWordRetry)`:
    `retried`, the hint key `<id>:<idx>` open, note `ex.otherWord` (`ex.otherWordNoHint` without a translation).
  - `the answer given is the article and the trimmed text (submitTyped)`: `fb.given === "die Wohnung"`.
  - `vowels: a letter fills the selected blank and the selection moves on; a filled blank tapped is cleared and
    selected; Backspace clears the one before; check judges once (fillVowel, vblank, clearVowel, checkVowels)`:
    `given` from `X.enteredWord` when wrong, `null` when right.
  - `letters: a tile fills the first free slot, a placed letter tapped frees its slot, check needs the article (tile, slot, check-tiles)`:
    no article → toast `ex.pickArticle` and no answer; `given` is article + `X.spelled`.
  - `the article exercise: the tap is the answer; either article of a noun with two (art-answer)`.
  - `forms choice: a pick answers the slot (fchoose)`; `forms typing: another form of the verb is wrong with a note,
    empty is a note, Enter on a shown slot goes on (submitSlot)`.
  - `the gaps: Enter moves to an empty later gap, a gap left empty is a note, a pair is judged together, a wrong form
    is marked, another verb gets a retry (submitGaps)`: `{ keep: true, focus: 1 }` from gap 0 of two with gap 1
    empty; note `ex.forms.fill` (two gaps) / `ex.empty` (one); `given` `"stehe … auf"`; `fb.wrongForm`; the retry
    `{ keep: false, focus: 0 }` with `hintStage` 1 when translated.
  - `the verb's bulb: the translation, then the infinitive, then used up; one stage without a translation (openFormsHint)`.
  - `buttons app.js disables do nothing: a used tile, check with nothing filled or a slot empty, a choice after the answer (click handler)`:
    `S`, `writes` and the exercise unchanged.
- [ ] **Step 2: Run**, expected fail; implement; run, expected pass.
- [ ] **Step 3: The run diff, full policy.** Right (75 %) by screen: `1`/`fc` the right option; `2` each `need`
  letter then check; `3`/`4` the article if asked, then for each free slot an unused tile with `X.same(ch, c)`, then
  check; `5`/`5a` the article if asked, then the target typed; `ft` the target; `fs` the targets; `art` the first
  right article. Wrong (10 %): the other option, a wrong vowel, `"xq"` typed. A form of the word (5 %) where it has
  one; `dontKnow` (5 %); `knowNow` (3 %, `undoKnown` half the time); a hint toggled (2 %). Expected: `0 differences`
  and every screen of `0 1 2 3 4 5 5a fc ft fs` and some retries in `learn`.
- [ ] **Step 4: Check.** `make check` and the browser test. Expected: exit 0; `no problems`.
- [ ] **Step 5: Commit**

```bash
git add src/app tools/app
git commit --no-gpg-sign -m "App: the answers of every exercise, with their notes and retries"
```

---

### Task 7: Home, the done screen, the Drills screen and the statistics

**Files:**

- Create: `src/app/home.ts`, `src/app/statistics.ts`, `tools/app/views.test.ts`
- Modify: `src/app/run.ts` (`RunView.doneView`; `setOn`, `openSets`), `context.ts` (`calSel`), `app.ts`

**Interfaces:**

- Consumes: Tasks 2–5; `QueueSummary`, `CalendarWeek` (Task 1).
- Produces, in `home.ts`: `RANDOM_MIN = 10`, `DAY_GOAL = 100`;
  `interface HomeView { day: DayStats; queue: QueueSummary; done: boolean; random: boolean; drills: string[]; sets: { id: string; title: Title; counts: Counts }[] }`
  (`random`: `learnedAll >= RANDOM_MIN || (done && learnedAll > 0)`; `drills`: ids of the topics with
  `DRILL_MIN` items, in `TOPICS` order);
  `interface DoneView { queue: QueueSummary; random: boolean; relearned: boolean; drills: string[]; more: { id: string; title: Title; n: number } | null }`;
  `interface DrillsView { topics: { id: string; words: number; missed: number; open: boolean }[] }`;
  `interface Home { state: Readable<HomeView>; drills: Readable<DrillsView> }`.
- Produces, on `Run`: `setOn(setId: string): Promise<void>` (`set-on`: `switchSet` on, then the run starts without
  `autoPlay`), `openSets(): void` (`open-sets`); `RunView.doneView: DoneView | null`.
- Produces, in `statistics.ts`:
  `interface StatsView { today: DayStats; accuracy: number | null; sets: { id: string; title: Title; total: number; counts: Counts }[]; streaks: { current: number; longest: number }; totalMs: number; calendar: CalendarWeek[]; months: (string | null)[]; weekdays: (string | null)[]; selected: { day: string; stats: DayStats | null } | null; steps: number[] }`
  (`accuracy`: `Math.round(ok / ex * 100)`, `null` without exercises; `months[i]`: the day whose month labels week
  `i` (the first `-01` day, else week 0's first day), `weekdays`: `"2024-01-01"`-based days for even `i`, else `null`);
  `interface Statistics { state: Readable<StatsView>; select(day: string): void }`.

- [ ] **Step 1: Write `tools/app/views.test.ts`.**
  - `home: today's numbers, the queue after waking, learn or done, RANDOM from ten learned words or when done with
    any, the open drill topics, each enabled set's counts (viewHome, drillsButton)`.
  - `done: the queue, RANDOM when anything is learned, the relearn note, the first set that is off (viewDone)`.
  - `the done screen: switching the offered set on starts learning; Sets ends the run and opens Sets (set-on, open-sets)`.
  - `the Drills screen: each topic with its words, the items last answered wrong, and whether it opens (viewDrills)`:
    with four learned nouns `articles` is shown with `open: false`; with five `true`.
  - `statistics: today with accuracy, totals by enabled set, streaks, total time, 26 weeks, the month labels, a
    picked day (viewStats, cal)`: `accuracy` `null` on an empty day; `select("2026-03-20")` →
    `selected.stats` that day's or `null`; it stays picked across routes.
  - `the run's day line: the day's exercises and words learned (runTop)`.
- [ ] **Step 2: Run**, expected fail; implement; run, expected pass.
- [ ] **Step 3: Check.** `make check`, the run diff and the browser test. Expected: exit 0; `0 differences`;
  `no problems`.
- [ ] **Step 4: Commit**

```bash
git add src/app tools/app
git commit --no-gpg-sign -m "App: home, the done screen, the Drills screen and the statistics as views"
```

---

### Task 8: Drill runs

**Files:**

- Modify: `src/app/run.ts`, `src/app/feedback.ts` (the drill badge), `tools/app/drills.test.ts` (create)
- Modify (not committed): `build/parity/rundiff.mjs` (the drill scenarios)

**Interfaces:**

- Consumes: Tasks 5–7; `D.topicById`, `nextItem`, `noteAnswer`, `record`, `newRun`, `DRILL_MIN`.
- Produces, on `Run`: `startDrill(topicId: string): void`; `DRILL_PAUSE = 700`. In a drill `finish` and
  `sitAnswer` go to `drillAnswer` before anything else (the undo is not cleared there, as in `app.js`); a right
  answer sets `quiet` and `timers.after(DRILL_PAUSE, …)` calls `next()` only if the same run still shows that quiet
  answer; `drillAdvance` cancels the timer; with no item left the run ends (`null`), the tab stays.

- [ ] **Step 1: Write `tools/app/drills.test.ts`.**
  - `a drill starts only with enough items of the enabled words (startDrill)`.
  - `a right answer: no sheet, the item's record and the day, never learn; the next item after 700 ms (drillAnswer, drillAdvance)`:
    `sheet` null, `fb.quiet`; `S.drills.articles[<key>]` `{ n: 1, w: 0, d: TODAY, x: 0 }`; `S.learn` deep-equal to
    before; after `advance(700)` `seq` grows.
  - `a tap during the pause goes on once; the timer then does nothing (drillAnswer, A.next)`: `next()` then
    `advance(700)` → `seq` grew by one.
  - `a wrong answer: the sheet waits for next, with the form table for a verb (drillAnswer, feedbackHTML)`.
  - `"?" in a drill is wrong, in the forms topic too (dont-know, sitAnswer)`: `fb.unknown`.
  - `the badge is the topic's name, also for the article exercise; no "I know this" (badge)`.
  - `the forms topic asks one slot, typed (buildExercise with item)`: `screen "ft"`, `sit.slots` the item's slot.
  - `closing a drill returns to the Drills screen (close-run)`: `tab` stays `drills`.
- [ ] **Step 2: Run**, expected fail; implement; run, expected pass.
- [ ] **Step 3: The run diff with drills.** Add the two drill scenarios (Parity checks), right 80 %, wrong 15 %,
  `dontKnow` 5 %, a tap during the pause half the time. Expected: `0 differences`; `art` and `ft` in the drills.
- [ ] **Step 4: Check.** `make check` and the browser test. Expected: exit 0; `no problems`.
- [ ] **Step 5: Commit**

```bash
git add src/app tools/app
git commit --no-gpg-sign -m "App: drill runs, with their pause after a right answer"
```

---

### Task 9: The word list, the word's card, the swipe's action and a tapped word

**Files:**

- Create: `src/app/words.ts`, `src/app/peek.ts`, `tools/app/words.test.ts`
- Modify: `src/app/context.ts` (`wordId`, `words`, `peek`), `shell.ts` (`go`'s Words rule; `route` closes the peek),
  `codes.ts` (toast `peek.none`), `debug.ts` (`peek()`), `app.ts`

**Interfaces:**

- Consumes: Tasks 2–5 (`marks.ts`).
- Produces, in `words.ts`: `LIST_PAGE = 300`; `type Filter = "all" | "new" | "learning" | "learned"`;
  `interface Dots { filled: number; done: boolean }` (`dotsHTML`);
  `type Status = { kind: "new" } | { kind: "resting"; mastered: boolean; due: string } | { kind: "learning"; level: string; learned: boolean }` (`statusText`);
  `interface WordRow { word: Word; dots: Dots; reset: boolean }` (`reset`: the word has progress);
  `interface WordCard { word: Word; dots: Dots; status: Status; set: { id: string; title: Title }; group: { id: string; title: Title; order: number } | null; examples: Sentence[]; relearn: boolean; debug: { steps: { s: number; label: string }[]; tryArt: boolean } | null }`
  (`group` only when the set has more than one);
  `interface WordsView { filter: Filter; term: string; hits: number; total: number; rows: WordRow[]; more: boolean; card: WordCard | null }`;
  `interface Words { state: Readable<WordsView>; filter(f: Filter): void; search(term: string): void; more(): void; open(id: string): void; close(): void; markKnown(id: string): void; relearn(id: string): void; undoKnown(): void; undoReset(): void; swipe(id: string, side: "know" | "reset"): void }`.
  `search` and `filter` reset the length to `LIST_PAGE`; `open` closes the hints; `swipe` is `swipeAct`'s action
  (`know`, or `reset` only with progress).
- Produces, in `peek.ts`: `PEEK_MAX = 6`; `interface At { start: boolean; mark: boolean; own: string | null }`;
  `interface PeekView { word: string; words: { word: Word; set: { id: string; title: Title }; group: { id: string; title: Title } | null; off: boolean }[] }`;
  `interface Peek { state: Readable<PeekView | null>; knows(word: string, at: At): boolean; open(word: string, at: At): void; close(): void }`
  (`knows` is `tapWord`'s hit; `open` is `tap`: no match → toast `{ code: "peek.none"; word }`).

- [ ] **Step 1: Write `tools/app/words.test.ts`.**
  - `the list: the enabled words in order, by state, searched in German without umlauts or in the gloss, 300 at a
    time (renderWordList, wordMatches)`: `"wohnung"` and `"квартира"` find Wohnung; a fold (`"ae"` for `ä`) matches;
    `learning` is `iv 0` with progress; `more()` adds 300; `total` is the order's length.
  - `a word's card: dots, status, set and group, examples with their translations; ?debug: the level buttons and the article try for a noun (viewWordCard)`.
  - `the status: new, resting with its day (mastered or learned), learning at a level, learned and back in learning (statusText)`.
  - `the dots: none for a new word, all for a learned one, else the level's bucket (dotsHTML)`.
  - `"I know this" and "Learn again" on the card, each with an undo (know, relearn, undo-known, undo-reset)`.
  - `a swipe: left marks learned, right relearns only a word with progress (swipeAct)`.
  - `Words tapped on Words closes the open word; another tab keeps it (A.go)`.
  - `a tapped word: its own word first, enabled ones preferred, up to six; none is a toast (tap, peekWordHTML)`.
  - `a tapped word's card: set, group when the set has several, off when not enabled (peekWordHTML)`.
  - `route and close end the peek (route, closePeek)`.
- [ ] **Step 2: Run**, expected fail; implement; run, expected pass.
- [ ] **Step 3: Check.** `make check`, the run diff and the browser test. Expected: exit 0; `0 differences`; `no problems`.
- [ ] **Step 4: Commit**

```bash
git add src/app tools/app
git commit --no-gpg-sign -m "App: the word list and card, the swipe's action, the card of a tapped word"
```

---

### Task 10: Settings, reset, export and import

**Files:**

- Create: `src/app/settings.ts`, `tools/app/settings.test.ts`
- Modify: `src/data/backup.ts` (`readBackup`); `tools/data/backup.test.ts`
- Modify: `src/app/codes.ts` (toasts `set.import.*`, `sets.saveFail`, `reset.toast`), `debug.ts` (`exportData()`), `app.ts`

**Interfaces:**

- Consumes: Tasks 2–4; `readBackup` (Decision 14).
- Produces: `interface SettingsView { setsOn: { id: string; title: Title }[]; articles: unknown; autoplay: boolean; voice: boolean; retention: unknown; targets: readonly number[]; lang: unknown; theme: unknown; confirmReset: boolean; debug: { shift: number; today: string } | null }`
  (`setsOn`: every entry with `setOn`, loaded or not; `autoplay`: `s.autoplay && voice`; `retention`:
  `{ retention: E.TARGET, ...S.settings }.retention`);
  `interface SettingsScreen { state: Readable<SettingsView>; setLang(l: Lang): void; setTheme(t: Theme): void; setRetention(v: number): void; setArticles(on: boolean): void; setAutoplay(on: boolean): void; askReset(): void; cancelReset(): void; reset(): void; exportFile(): { name: string; json: string }; importBackup(text: string): Promise<void> }`.
  `exportFile`: name `` `deu-trainer-${today()}.json` `` (shifted day), `JSON.stringify(exportData(addedRecords(),
  new Date(realClock.now())))`. `importBackup` keeps `app.js`'s order of steps and its `console.warn` lines.

- [ ] **Step 1: Write the tests.** In `tools/data/backup.test.ts`: `readBackup: the backup when the check passes,
  its problems otherwise` (`learnerBackup()` → `{ backup }` deep-equal to it; a broken one → `{ problems }` equal to
  `checkBackup`'s). In `tools/app/settings.test.ts`:
  - `settings: the sets that are on, the switches, the target (0.95 when none is chosen), language and theme as stored (viewSettings)`.
  - `autoplay shows on only with a German voice (viewSettings)`.
  - `each setting is stored at once (set-lang, set-theme, set-retention, set-articles, set-autoplay)`: the
    `da1:v2:settings` JSON after each.
  - `reset asks first; it clears learn, days and drills, and says so; routing closes the question (ask-reset, reset-do, route)`.
  - `export: named by the shifted day, stamped with real time, with the added sets (export)`: shifted clock 3 days
    ahead → name `deu-trainer-2026-03-30.json`, `exported` the real ISO time, `sets` the added records' `id`,
    `file`, `source`.
  - `import: not JSON, or a failed check, is refused with one toast and changes nothing (importBackup)`.
  - `import: the backup's sets stored with real-time stamps, then its progress; without IndexedDB the progress only (importBackup)`:
    a kept `added` for a set already there; toast `set.import.sets` `{ n }` / `set.import.noDb`.
  - `import: a put that fails stops before the progress is applied (importBackup)`: toast `sets.saveFail`, `S` as
    before.
  - `import: the first-start window closes and the enabled sets load (importBackup)`.
  - `odd stored values are used as they are (stored parts are cast)`: storage with `lang: ["ru"]`, `theme: 7`,
    `autoplay: "yes"` → status `ready`; the view's `lang` deep-equals `["ru"]`, `theme` is `7`; a learn run starts.
- [ ] **Step 2: Run**, expected fail; implement; run, expected pass.
- [ ] **Step 3: Check.** `make check` and the browser test. Expected: exit 0; `no problems`.
- [ ] **Step 4: Commit**

```bash
git add src/app src/data/backup.ts tools/app tools/data/backup.test.ts
git commit --no-gpg-sign -m "App: settings, reset, export and import; the backup path is typed"
```

---

### Task 11: The Sets screen

**Files:**

- Create: `src/app/sets.ts`, `tools/app/sets.test.ts`
- Modify: `src/app/codes.ts` (`SetsMessage`, `SetsConfirm`), `app.ts`

**Interfaces:**

- Consumes: Tasks 2–3; `SE.parseSet`, `diffSets`, `presetUrl`, `PRESET_SETS`, `resolveSetUrl`, `linkLabel`,
  `MAX_BYTES`; `Problem`, `SetDiff`.
- Produces, in `codes.ts`:
  `type SetsMessage = { ok: false; code: "sets.bad"; problems: Problem[]; errors: string[] } | { ok: false; code: "sets.otherId"; id: string; want: string } | { ok: false; code: "sets.builtinId"; id: string } | { ok: false; code: "sets.noDb" | "sets.badLink" } | { ok: false; code: "sets.saveFail"; why: string } | { ok: false; code: "sets.fetchFail"; url: string; why: string } | { ok: true; code: "sets.added"; set: { id: string; title: Title }; words: number; groups: number } | { ok: true; code: "sets.updated"; set: { id: string; title: Title }; changes: SetDiff } | { ok: true; code: "sets.same"; set: { id: string; title: Title } } | { ok: true; code: "sets.deleted" }`
  (`errors`: a file that cannot be read, as `errText`; `changes` goes to ui's `changesText`);
  `type SetsConfirm = { kind: "replace"; set: SetFile; file: unknown; source: SetSource } | { kind: "delete"; id: string }`.
- Produces, in `sets.ts`:
  `type Source = { kind: "builtin" } | { kind: "link"; host: string } | { kind: "file"; name: string }` (`sourceText`);
  `interface SetBlock { id: string; title: Title; builtin: boolean; on: boolean; disabled: boolean; line: { kind: "loaded"; counts: Counts; source: Source } | { kind: "problems"; source: Source } | { kind: "waiting"; count: number }; groups: { key: string; id: string; title: Title; order: number; counts: Counts; on: boolean; disabled: boolean }[]; problems: Problem[] | null; actions: { kind: "builtin"; url: string } | { kind: "added"; resync: boolean; busy: boolean; confirmDelete: boolean } }`
  (groups by `order`, then position);
  `interface SetsView { blocks: SetBlock[]; presets: { id: string; url: string; can: boolean }[]; db: boolean; busy: boolean; link: string; msg: SetsMessage | null; replace: string | null }`;
  `interface SetsScreen { state: Readable<SetsView>; switchSet(id: string, on: boolean): Promise<void>; switchGroup(key: string, on: boolean): void; typeLink(text: string): void; addLink(typed: string): Promise<void>; readFile(file: PickedFile, expect: string | null): Promise<void>; resync(id: string): Promise<void>; addPreset(id: string): Promise<void>; askDelete(id: string): void; delete(keep: boolean): Promise<void>; replace(): Promise<void>; cancel(): void }`.
  `addLink` is the `set-link` submit (store the text, `resolveSetUrl(typed, page.baseURI)`, fetch, clear the text
  after an ok message); `readFile`'s `expect` is the set the file updates (`null`: adding); stamps use
  `realClock` (Decision 5).

- [ ] **Step 1: Write `tools/app/sets.test.ts`** (links answered by the harness's `links`).
  - `the screen: each set with its line, source and switch, its groups by order, built-in files' addresses, the
    actions of an added set; presets not on the device; without IndexedDB adding is off (viewSets, setBlock, presetBlocks)`.
  - `adding from a link: past every cache, checked, stored with real-time stamps, reported; the field clears (set-link, fetchSet, storeSet)`:
    `fetched` has the URL; the record's `added === updated === clock.real`; `{ code: "sets.added", words, groups }`;
    `link` is `""`.
  - `a link that fails: the browser's error text, or HTTP and the status (fetchSet)`: `why` `"Failed to fetch"`,
    `"HTTP 404"`.
  - `a link text that is no link is refused before any fetch (resolveSetUrl)`: `sets.badLink`, `fetched` unchanged.
  - `an id already there: an added set after a confirmation, a built-in one refused; an update of another id refused (receiveSet)`.
  - `resync: a preset fetches its preset link whatever its source, others their link; the report of what changed (set-resync, changesText)`.
  - `adding a preset expects its id (preset-add)`.
  - `from a file: too big, unreadable, bad, an update of the set (readSetFile)`: `problems` `[{ code: "tooBig", mb: 5 }]`;
    a rejecting `text()` → `errors` `[<its message>]`.
  - `without IndexedDB nothing is stored (receiveSet)`.
  - `storing fails: the message with the browser's text, nothing changes (storeSet, deleteSet)`.
  - `delete: asks, keeps the progress or not, drops the set's switches and groups (set-ask-delete, deleteSet)`:
    `learn.last` of the set cleared when progress goes.
  - `busy while a link is fetched; Add and Resync do nothing then (fetchSet)`.
  - `routing closes the confirmations, and the message outside Sets (route)`.
- [ ] **Step 2: Run**, expected fail; implement; run, expected pass.
- [ ] **Step 3: Check.** `make check` and the browser test. Expected: exit 0; `no problems`.
- [ ] **Step 4: Commit**

```bash
git add src/app tools/app
git commit --no-gpg-sign -m "App: the Sets screen; adding, updating and deleting sets with messages as codes"
```

---

### Task 12: The `?debug` helpers, the browser comparison of both pages, and the notes

**Files:**

- Modify: `src/app/debug.ts`, `src/app/settings.ts` (the debug section), `src/app/words.ts` (the debug buttons),
  `tools/app/debug.test.ts` (create), `tools/e2e.mjs` (the next.html block)
- Modify (text): `AGENTS.md` (layout rows of `src/app/` complete; the `startOne` and drill rules name `src/app/run.ts`
  beside `app.js`), `docs/design/ARCHITECTURE.md` (phase 4: "Done: …", one paragraph as phases 2 and 3 have),
  `docs/design/DESIGN.md` (section 9, Modules: one line for `src/app/`)

**Interfaces:**

- Consumes: Tasks 3–11.
- Produces, on `DebugApi`, today's writing helpers: `current()`, `setLevel(id, s, p = 0)`, `again(id)`,
  `restAll()`, `setTranslations(data)`, `fakeHistory()` (`peek()`, `exportData()`, `shiftDays(n)` and
  `updateChecks` came with Tasks 3, 4, 9 and 10), each with `app.js`'s body
  over the app's state (`render` → `changed()`, only without a run where `app.js` renders only then); and the debug
  buttons: `level(id: string, s: number): void` (`debug-level`: toast `{ code: "level.badge"; id; label }`),
  `tryArt(id: string): void` (`debug-try`).

- [ ] **Step 1: Write `tools/app/debug.test.ts`.**
  - `da1 gives what the old helpers give (debugApi)`: `sets()` entries' keys `id, builtin, loaded, on, problems,
    source`; `byId("x:y") === null`; `conj` of a verb and `null` for a noun.
  - `setLevel and again put a word where the browser test needs it (setLevel, again)`: `again` makes `at` the
    smallest minus one and `last` `null`.
  - `restAll rests every enabled word until tomorrow with a first memory; the next start is done (restAll)`.
  - `fakeHistory: 181 days before today from seed 7 (fakeHistory)`: the same `S.days` as `app.js`'s loop gives
    (computed in the test with `E.seeded(7)`).
  - `the debug buttons: a level placed with its label in a toast, the article exercise tried (debug-level, debug-try)`.
  - `without ?debug there is no da1 and no debug section (DEBUG)`.
- [ ] **Step 2: Run**, expected fail; implement; run, expected pass.
- [ ] **Step 3: The browser comparison.** The next.html block of `tools/e2e.mjs` adds, on both pages after the
  reading checks of Task 3: `da1.setLevel(<first id of the order>, 5)`, `da1.again(<it>)`, `da1.shiftDays(1)`,
  `da1.restAll()`, then `da1.state`, `da1.today()` and `da1.exportData()` without `exported` are equal; and
  `da1.updateChecks()` is `0` on both.
- [ ] **Step 4: The notes** in the files listed.
- [ ] **Step 5: Parity, in full.** The run diff (all scenarios, seeds 1, 2 and 3), the simulation and the browser
  test. Expected: `0 differences` for each seed; every `diff` empty; `no problems`, 146 screenshots.
  `git diff <start of the phase> -- app/js/app.js` prints nothing.
- [ ] **Step 6: `make check`**, expected exit 0, then commit

```bash
git add src/app tools/app tools/e2e.mjs AGENTS.md docs/design
git commit --no-gpg-sign -m "App: the ?debug helpers; the browser test compares next.html with the old page; notes"
```
