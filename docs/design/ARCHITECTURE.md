# Architecture: the app in Svelte 5 and TypeScript

Status: done. The owner gave the go and the branch `lezeroq/YOLO-svelte-typescript` was merged into `main` on
2026-12-06, which deploys it.

## Why

The learning rules are in good shape: `engine`, `fsrs`, `exercises`, `forms`, `drills`, `stats` and `sets` are
pure modules with unit tests. The interface is not. `app/js/app.js` is 2,881 lines that build HTML from strings,
escape every value by hand with `esc()`, keep one shared `ui` object that 45 places change, and route every button
through a string name (`data-act="..."`). Each new feature makes it harder to change. The swipe on the word list
added 200 lines of pointer handling to that file.

The owner wants to keep the app and keep adding to it, so the interface is rebuilt on a structure that stays
readable: three layers under a thin presentation layer, TypeScript everywhere, Svelte 5 for the screens.

## Goals

- The same app. Every screen looks and behaves as it does on `main` today: same texts, same layout, same
  exercises, same gestures. A redesign is a later, separate step.
- The same data. Stored progress, settings, statistics, drills, added sets, the backup file and the set file
  format stay exactly as they are, so the phone keeps its progress without any conversion. The learning
  algorithms and the review schedule do not change.
- Clear layers with one direction of dependency (below).
- TypeScript in strict mode, Svelte 5 with runes, no HTML built from strings.
- CI runs type checking, lint, unit tests and the browser test.
- A redesign later touches only the presentation layer and the style tokens.

## Non-goals

- No new features and no redesign during the rewrite.
- The Python tools stay: the word list, the content validators, `content_forms.py`, the data part of the build.
- Hosting and deploy stay: the Cloudflare Worker, the route, `tools/deploy/`, the production environment.

## Anti-goals (a failure even if everything else works)

- Any change of a storage key, of the shape of stored data or of the backup format.
- Any change of what the learner is asked next, of a rest, of a counter.
- `innerHTML`, `outerHTML`, `insertAdjacentHTML` or `{@html}` anywhere in the app.
- Learning or storage logic inside a Svelte component.
- A broken `main`: the rewrite lives on its branch until it is complete and passes everything.

## Approaches considered

1. **Svelte 5 + Vite over the existing typed modules (chosen).** The pure modules move to TypeScript with their
   logic unchanged; only the interface is written anew. Svelte compiles to plain JavaScript, its runtime is small
   (about 10–15 KB), and its templates are close to the HTML and CSS the app already has.
2. **Plain TypeScript with a template helper (lit-html or tagged templates).** No framework, but the screens would
   still be HTML in strings, which is what the owner wants gone.
3. **Rewrite everything, the learning rules included.** Rejected: the rules are the tested, working part, and a
   rewrite of them risks the owner's progress for nothing.

## Layers

```
ui  ──▶  app  ──▶  data  ──▶  domain (types, checks)
 │        └─────────────────▶  domain
 ├──▶ i18n                     (imports nothing; may name domain types)
 └──▶ domain                   (types and pure functions such as levelOf)

platform: browser adapters, given to app and data at start
```

Imports go only this way: ui → app, i18n, domain; app → data, domain; data → domain; i18n → nothing (it may
import domain types); domain → nothing. `data` and `app` return codes, never text: `ui` translates them with
`i18n`. `platform` imports nothing from `ui`. `src/main.ts`, the composition root, is the only file that may import
every layer, and no layer imports it. ESLint enforces all of this (`eslint.config.js`). Only `platform` and `ui`
touch browser APIs: `domain`, `data` and `app` use no DOM, storage, timers, `fetch`, clock or `Math.random` of
their own, and ESLint forbids those globals there.

**Interfaces to the browser.** A layer that needs the browser declares the interface it needs in its own folder
(`src/data/ports.ts`, `src/app/ports.ts`): a key-value store, a clock, a timer, speech, `fetch` and an abort
controller (the AI's calls, DESIGN 23.5). `platform` implements those
interfaces (it may import the types of `data` and `app`), and `src/main.ts` hands the implementations in at start.
Tests hand in simple fakes.

**Where tests live.** Unit tests of `domain`, `data` and `app` live in `tools/` (`tools/<layer>/*.test.ts`) and run
in Node through the test hook. Because those layers use no browser globals, the same files type-check both in the
`src` program (DOM types) and in the tools program (Node types). `platform` and `ui` are covered by the browser
test; the clock, which needs no DOM, also by `tools/platform/clock.test.ts`, and ui's modules without the DOM
(texts, the keyboard map, the swipe's geometry, the debounce, layout classes, the style tokens) by
`tools/ui/*.test.ts`.

| Layer        | Folder          | What it holds                                                                                                                                                                                              | Rules                                                                                     |
| ------------ | --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| **domain**   | `src/domain/`   | Today's `engine`, `fsrs`, `exercises`, `forms`, `drills`, `stats`, `sets`, with types. The types of stored data (`Progress`, `Learn`, `Days`, `Settings`, `Drills`, `SetFile`) live here                 | Pure: no DOM, storage, clock or `Math.random`; time and `rng` come in as arguments        |
| **data**     | `src/data/`     | Storage of `learn`, `days`, `settings`, `drills`, `speak`, `ai` (localStorage, keys `da1:v2:*`; the AI key and usage under `da1:ai:*`), added sets (IndexedDB `deu-trainer`), backup export, `checkBackup`, `applyBackup`, loading built-in sets, fetching a set | Talks to storage only through the interfaces `platform` gives it, so tests run in Node    |
| **app**      | `src/app/`      | What the screens decide besides drawing: the learning run (learn, RANDOM, drill, try), feedback, undo, the word list's search and filters, the Sets screen's actions, time tracking, speech requests, settings | Plain TypeScript, no Svelte import, no DOM; exposes state and commands; unit tested       |
| **platform** | `src/platform/` | The browser behind small interfaces: clock (shiftable with `?debug`), key-value storage, IndexedDB, speech, page visibility, service worker registration, `fetch`                                          | The only code besides `ui` that uses browser APIs                                         |
| **i18n**     | `src/i18n/`     | Today's strings in Russian and English, number and date formats                                                                                                                                            | Keys are a TypeScript type, so a missing or misspelt key fails the type check             |
| **ui**       | `src/ui/`       | Svelte components                                                                                                                                                                                          | Shows state and calls commands; local view state only (an open sheet, a swipe in motion) |

### How state reaches the screens

The app layer keeps its state in plain objects and exposes it as Svelte-compatible stores (an object with
`subscribe`, about 20 lines, no dependency). Components read them with `$store` or `fromStore`, and call commands
such as `run.answer(text)` or `words.markKnown(id)`. This keeps the app layer free of Svelte, so its tests run with
plain `node:test`. Components use runes (`$props`, `$state`, `$derived`, `$effect`) for everything local.

The rules that judge an answer are pure and live in `domain` with their unit tests; the app applies their result, and
puts what a screen shows of it into the view (the run's `marks`, the green and red places of an answered exercise, and
`checkable`), so a component draws them and never judges an answer itself. The run is split by job: `run.ts` holds
its view and the commands that start, go on with and end it; `flow.ts` its inner steps, which no command shares a name
with; `answers.ts` the answering commands; `inputs.ts` the editing of an answer before "check".

### Components

- `ui/App.svelte`: the shell, the tab bar, the update banner, the toast, the peek; `ui/context.ts` hands the app
  to every screen, `ui/i18n.svelte.ts` makes the interface language reactive, `ui/drawn.svelte.ts` keeps the
  view of a screen drawn at set moments (Home, Statistics).
- `ui/text.ts`: the texts made from the app's codes and values; `ui/layout.ts`: classes made from what an exercise
  shows (a long word's smaller type, the letter boxes grouped by words); `ui/icons.ts`: the icons as data.
- `ui/screens/`: `Home`, `Exercise`, `Done`, `Drills`, `Words`, `WordCard`, `Stats`, `Settings`, `Sets`.
- `ui/exercises/`: one component per exercise type: the card, the choice, the vowels, the letter tiles, the gap,
  recall, the article, the forms choice, forms typing and the verb's gaps, a sentence card's levels. `Exercise.svelte`
  picks one, and the bar under it, by the exercise's screen from maps that name every screen (a new screen fails the
  type check until it has its entries).
- `ui/parts/`: small pieces used on several screens: level badge, level dots, frequency bar, stacked bar, table of
  forms, feedback sheet, example sentence with its light bulb, the slot's prompt, the answer field, a typed gap, the
  article picker, the sitting's bar, the peek's sheet, switch row, confirm question. A button and a card are classes on
  native elements (`base.css`), not components.
- `ui/actions/`: behaviour attached to an element or the page: the keyboard map, the swipe of a word row, the
  search's debounce, focus, what a typed field does with the run's answer, the viewport above an on-screen keyboard, the page's moves, the export's file.

Every component declares its props with a TypeScript interface. A component that grows a second job is split.

### Styles and a later redesign

- `src/styles/tokens.css`: colours (light and dark), spacing, radii, font sizes, as custom properties. The values
  are today's.
- `src/styles/base.css`: the page, the typography, the few global rules, and the rules of classes that more than
  one component draws (kept global, in `app.css`'s order, so the cascade picks the same winners).
- Everything else is scoped inside its component.

A redesign then means new tokens and new or changed components in `ui/`. The `app`, `data` and `domain` layers do
not change, and the tests of those layers prove it.

## Compatibility with `main`

The rewrite must keep, unchanged:

- the localStorage keys and the JSON stored under them, the IndexedDB database and store;
- the backup file (format 2), its check and its error messages;
- the set file format, `data/sets/index.json` and `data/sets/<id>.json`, the owner's sets under `sets/`;
- the URLs: the app's page, the manifest, the icons, the service worker scope and its update banner;
- `?debug` and its `window.da1` helpers, which the browser test uses.

Proof of parity:

- The unit tests of today's modules pass against the TypeScript modules, with no change to an expected value.
- `make simulate` gives the same numbers as on `main` for the same seed.
- The browser test passes. In the first pass the new markup keeps the hooks the test uses (`data-act` values,
  class names, ids), so the test does not change. The hooks can be tidied once parity is proven.
- `make parity` runs the browser test on `main`'s build, unchanged (`make main-app`), and on the new app, and
  compares the two runs screenshot by screenshot; every difference is either fixed or accepted by the owner. Both
  runs get the same clock and random source from the test (Puppeteer `evaluateOnNewDocument`), so `main` needs no
  change: `new Date()` and `Date.now()` are frozen at one Saturday morning in Berlin's time zone, and `Math.random`
  is a seeded generator that starts again from the seed in every new document. Motion is off and the caret hidden,
  so a screenshot never catches a fade or a blink.
- The new app layer takes its random draws in `app.js`'s order, so with the same seed an exercise screen shows the
  same distractors and sentences as `main`. A screenshot is compared pixel by pixel when both runs show the same
  text. It is compared by layout when the texts differ and either it is an exercise screen whose text comes from a
  random draw, or the texts are the same once `MASKS` in `tools/parity.ts` masks the two lines that name a random
  draw: the rest days in the "I know this" toast and a drill topic's count of wrong items (`method()` there). Layout
  means the boxes of its elements, the same elements in the same order, at the same places and sizes (a different
  word may widen its own box). The one pixel mask is the version in Settings, which differs between the builds. The
  visible texts, the problems each run found and the readings of every `?debug` helper are compared too.
- A difference is accepted only by an entry of `ACCEPTED` in `tools/parity.ts` that names its bullet in
  IMPLEMENTATION.md or the owner's answer; an entry that matches nothing fails the comparison, as an open
  difference does. The report is `build/parity/report.md`, with the two images side by side for each difference.
- Two runs of the same build give byte-identical screenshots and records, so a difference is the app's, not the
  test's.
- `make parity` and its tools were retired before the merge (phase 7): after it `main` is the new app, so the
  comparison would compare the app with itself. Phase 6's and phase 7's commits hold them.

## Build

- Vite builds the one page with `base: "./"`, so every reference is relative and the same build works under any
  path; the output folder, the app's root, comes from `tools/build_app.py` (default `dist/`).
- `index.html` is at the repository root: Vite's input, which loads `src/main.ts`. The manifest and the icons are
  in `public/`, with the font (`fonts/nunito.woff2` and its licence), which Vite copies unchanged to the same URLs
  (`manifest.webmanifest`, `icons/*`, `fonts/*`).
- `tools/build_app.py` keeps its data part: built-in sets, the owner's sets, `set-format.txt`, the set check.
- After the Vite build, `tools/build_app.py` writes `sw.js` from `tools/sw.template.js` with the list of every
  built file and a version hash. No PWA plugin. The template is a build input, so it sits with the build: not in
  `public/`, where Vite would ship and precache it, nor in `src/`, which refuses `.js`.
- The `make` targets keep their names and meaning: `make`, `make check`, `make e2e`, `make serve`,
  `make deploy-build`.

## Tooling and CI

- TypeScript `strict`, plus `noUncheckedIndexedAccess`, `verbatimModuleSyntax` and `erasableSyntaxOnly`. Two
  programs: `tsconfig.json` for `src/` (DOM, no Node types) and `tsconfig.tools.json` for `tools/` and
  `vite.config.ts` (Node types).
- `svelte-check` for the components.
- ESLint with `typescript-eslint` and `eslint-plugin-svelte`. Rules forbid `{@html}`, `innerHTML`, `outerHTML`
  and `insertAdjacentHTML`, and imports that go against the layers.
- Prettier with `prettier-plugin-svelte`.
- Unit tests: `node:test`, as today, for `domain`, `data` and `app`.
  `.ts` tests run through a small module hook, not Node's own type stripping (IMPLEMENTATION.md, "`.ts` tests
  run through a module hook").
- Browser test: `tools/e2e.mjs` with Puppeteer, as today.
- CI: the `check` job runs type check, lint, unit tests, the validators and the browser test. Pushes to
  `lezeroq/**` and Dependabot's `dependabot/**` branches run the checks only; deploy stays on `main` through the
  `production` environment.

New dependencies, all at build time except Svelte:

| Package                                          | Why                                         |
| ------------------------------------------------ | ------------------------------------------- |
| `svelte`                                         | The components; its runtime ships with the app |
| `vite`, `@sveltejs/vite-plugin-svelte`           | Compiling and bundling                      |
| `typescript`, `svelte-check`                     | Type checking                               |
| `typescript-eslint`, `eslint-plugin-svelte`      | Lint for TypeScript and Svelte              |
| `prettier-plugin-svelte`                         | Formatting `.svelte` files                  |
| `@types/node`                                    | Types of Node's own modules for the tools and tests |

No test framework, no router, no state library, no CSS framework.

## Phases

`main` gets no new features during the rewrite (owner's decision, 2026-12-04): only fixes, words and lessons. The
screenshots of `main` taken at the start are the baseline for the whole rewrite.

Each phase ends with everything green on the branch: `make check` and the full browser test. The old interface
keeps working on the branch until the new one replaces it:

- From phase 1 Vite builds the old `app/js/app.js` as it is (Vite takes plain JavaScript that imports TypeScript),
  so the browser test runs in full from the first phase.
- In phases 2 and 3 `app.js` imports the TypeScript modules from `src/` instead of its own copies. There is one
  copy of every module at all times.
- In phases 4 and 5 the new interface is built next to the old one, as a second page of the same build (for
  example `next.html`). The browser test keeps running against the old page and, screen by screen, also against
  the new one. Phase 6 points it at the new page alone.

During the rewrite the branch is tried on a build served from a separate address (another port on the laptop),
never on `artsiomkaval.com` and never in `dist/`. The owner imports a backup there to try it with real progress;
the progress on the phone's real app is never touched by an unmerged build.

A fix on `main` to `app/js/` (`app.js`, or a module that now lives in `src/domain/`) during the rewrite is carried
over to the branch by hand, into the `.ts` file for a moved module.

1. **Tooling.** Vite, Svelte, TypeScript, lint and CI on the branch. Vite builds the old app, and the full
   browser test passes against that build.
2. **Domain.** The pure modules move to `src/domain/` as TypeScript, logic unchanged. Unit tests and the
   simulation give the same results. It starts with three things left from phase 1: the purity
   lint also forbids plain DOM globals (`addEventListener`, `matchMedia`, `scrollTo`, `SpeechSynthesisUtterance`,
   `queueMicrotask` and the rest: derive the list from the browser globals minus a short allow-list such as `URL`,
   `TextEncoder`, `structuredClone`, `console`); `.js` files under `src/` are refused, since `src/` is TypeScript;
   and `tools/deploy/test_workflow.py` pins `npm ci --ignore-scripts` in the build job. The three are in place.
   Done: `engine`, `fsrs`, `exercises`, `forms`, `drills`, `stats` and `sets` are TypeScript in `src/domain/` with
   the stored-data types in `types.ts`; `app/js/` keeps only `app.js`, the IndexedDB code of the added sets and the
   interface strings.
3. **Data, platform, i18n.** Storage, backup and set loading behind the platform interfaces, with tests. It
   also takes over from phase 2: the purity lint forbids a zero-argument `.format()` / `.formatToParts()` of
   `Intl.DateTimeFormat` in the pure layers (it reads the clock), with a lint-guard test, before `i18n` moves; the
   backup's settings get their own type (`BackupSettings`, fields may be absent) beside the in-app `Settings`; the
   redundant `crypto.getRandomValues` and `crypto.randomUUID` entries of the purity rule go (`crypto` is forbidden
   as a whole); and `checkSet`'s eslint-disable block for `no-base-to-string` becomes next-line disables at its
   four sites. The four are in place.
   Done: the stored progress, the backup check, the added sets and the set files are TypeScript in `src/data/`
   behind the interfaces of `ports.ts`; `src/platform/` implements them over `localStorage`, IndexedDB and
   `fetch`, and holds the `?debug` clock; the interface strings are in `src/i18n/`, their keys a type. `app/js/`
   keeps only `app.js`. Every unit test is TypeScript: the domain's in `tools/domain/`, the others in
   `tools/data/`, `tools/i18n/` and `tools/platform/`, sharing `tools/test-helpers.ts`.
4. **App layer.** Everything `app.js` decides, moved into `src/app/` with tests. It also takes over from phase 2:
   export the result and shape types the screens will need (`Outcome`, `QueueSummary`, `TrackOf` in engine;
   `CalendarWeek`, `CalendarDay`, `Counted` in stats; `FormsRow`, `FormPart`, `RegularForms`, `SentenceToken`,
   `VerbShape`, `LookupShape` in forms; `WordShape` in exercises); handle at its call sites what `app.js` passes
   loosely today (`IDX.get(id)` and `BY_ID.get(id)` may be undefined, `enabledWords()` gives
   `(Word | undefined)[]`, `dataset` ids) instead of widening the domain types; and decide where example sentences
   live (`Word` has none; `app.js` keeps them in `EXAMPLES`). It also takes over from phase 3:
   - `src/app/ports.ts` declares `Clock { now(): number }`, which `DebugClock` already satisfies. The debug shift
     (`shiftDays`, `da1.shiftDays`) stays in `main.ts`/ui or gets its own narrow port. Keep main's split: today
     and the queue use the shifted clock, while `exportData`'s time and the `added`/`updated` stamps of an added
     set use real time.
   - `debugClock`'s default `realNow` becomes `() => Date.now()`, read at every call as on main.
   - The app gets a typed backup path, e.g. `readBackup(obj, builtins): { backup: Backup } | { problems: string[] }`,
     instead of casting after `checkBackup`.
   - Stored parts are cast, not checked (only an import is checked), so app types assume no more than that; for
     example a stored `lang` can be anything, and an imported `lang: ["ru"]` passes.
   - The lint makes `platform` import only types from `data` and `app`, with a lint-guard case.
   - `SetIndexEntry` (`src/data/setFiles.ts`) and the tools' `BuiltinEntry` (`tools/builtin_sets.d.mts`) become one
     type, with `default` required.
   - `DEFAULT_SETTINGS` becomes readonly (its `sets` object is shared).
   - A decision is recorded on platform/browser error text shown to the learner through `sets.saveFail` and
     `sets.fetchFail` (`{why}`, English inside the Russian interface, as on main): keep it, or map it to codes.
   - The Intl-format lint guard's comment says deliberate evasion is not caught.
   - The i18n tests reset the language after each test.

   In place: the type exports of phase 2, `realNow`, the platform lint, the one index entry type, the readonly
   `DEFAULT_SETTINGS`, the lint comment and the i18n tests' reset.
   Done: `src/app/` holds what `app.js` decides, one module per job (start-up and the shell, time tracking, the
   catalog of sets and words, the run with its exercises, answers, feedback, sittings and drills, home, the
   statistics, Words and the peek, Settings with export and import, Sets, the `?debug` helpers), as stores over one
   change signal that return codes, never text; `src/main.ts` composes it with data and platform for `next.html`,
   where `window.da1` (with `?debug`) is the same helper object as on the old page. The run takes its random draws
   in `app.js`'s order and example sentences live in the catalog; a command does nothing where `app.js`'s button
   could not be tapped. `app.js` is unchanged and uses nothing of it. Tests in `tools/app/` run over a booted app on
   stand-ins for every port; the run diff (the old and the new layer side by side, step by step: learning, RANDOM,
   Words and the peek, the done screen, drills) finds no difference, the simulation is unchanged, and the browser
   test compared both pages' `da1` before and after the writing helpers (since phase 6 `make parity` compares
   `main`'s with `next.html`'s). Where it differs from `app.js`:
   IMPLEMENTATION.md, "The app layer".
5. **Screens.** The Svelte components, screen by screen, until the browser test passes in full. It also takes
   over from phase 3: a reactive wrapper over i18n's module-level language for the screens, and `hasKey` uses
   `Object.hasOwn` once typed callers appear. It also takes over from phase 4:
   - ui never changes `RunView.ex`: it is the live exercise, not a copy.
   - Words: a search still waiting for its debounce is sent before any other Words command; ui subscribes to
     `words.state` only while Words is shown.
   - The caret stays where it is when the link field (`sets.typeLink`) or a gap field draws again with the same
     text, and a `changed()` that only moved the focus (`submitGaps`) does not wipe the typed gap values.
   - Platform's `Updates.update()` and `apply()` swallow rejections, as `app.js`'s `swReg.update().catch(() => {})`.
   - `next.html` registers no service worker yet; `main.ts` passes `Updates` that is never registered.
   - The speak button on every word heading (the card, the sheet, the peek, the word card) and on the word card's
     example sentences (the sentence's plain text) calls `shell.speak(text)`; it shows only with `ShellView.voice`.
   - ui writes `#<tab>` (`ShellView.tab`) to the address bar after a command that routes (`shell.go`, the done
     screen's `run.openSets`); the `hashchange` that follows calls `shell.route` again, which is harmless (`route`
     is idempotent).
   - `ShellView.welcome` stays set during a run (the window comes back after it): show the window only without
     `focus`.
   - `peek.knows(word, at)` is a query, not a store: read it inside an expression that also reads a store, so it
     is computed again at every change.
   - Nested parts of a view are changed in place (`ex.vowels.filled`, `ex.tiles.used`, `ex.sit.results`): read
     them through the store's value; a `$derived` over the nested object alone does not update.

   Known for this phase: the service worker answers every navigation in its scope with the cached `index.html`, so on
   a browser that already runs the app `next.html` shows the old app until the service worker serves each page as
   itself; and the new interface needs `js/version.js` at run time as `app.js` does (`vite.config.ts` marks it external
   for `app.js` only). Both are in place.
   Done: every screen is a Svelte 5 component in `src/ui/` on `next.html` (the shell and home, the exercise screen
   with every exercise type, the feedback sheet, the done screen and the keyboard, drills, the word list with its
   swipe and search, a word's card and the card of a tapped word, statistics, settings with export and import, sets),
   over the app layer's stores and commands, with no logic of its own beyond local view state; texts come from codes
   through `src/ui/text.ts`, tested in `tools/ui/`. Every rule of `app/app.css` has moved, byte for byte but for the
   radius, text and gap tokens, to `src/styles/tokens.css`, `base.css` or the `<style>` of the component that draws
   its element (`tools/ui/css.test.ts` finds each one). Where a scoped rule now wins over a global one that won in
   `app.css`, a one-time check (not committed) found both setting the same value; phase 6's pixel comparison with
   `main` is what confirms it. `src/platform/updates.ts` registers the service worker and shows the update
   banner as `app.js` does, and the service worker answers a navigation with the page asked for, also behind the
   host's redirect of `x.html` to `x`. The browser test ran twice, on the old page and on `next.html`, both in full
   (146 screenshots each), with the same checks; a text comparison (since phase 6 part of `make parity`) found the
   same visible text at every screenshot whose text is not a random draw, and the next pass found every button and
   field named. Where the new page differs from `app.js`: IMPLEMENTATION.md, "The screens".
6. **Parity.** Screenshot comparison with `main`, service worker, `?debug`, the phone checked by the owner on a
   local build. It also takes over from phase 3: a browser-test case with `indexedDB` missing or throwing (set
   before load): added sets are `[]` and the Sets screen shows `sets.noDb`.
   Done: `make parity` compares the browser test on `main`'s build (`3c79001`, built unchanged from a detached worktree)
   with the one on `next.html`, as "Proof of parity" says. All 158 screenshots are compared pixel by pixel, and all but
   one are equal apart from the version's glyphs. The visible texts, the problems found (none on either page) and the
   readings of every `?debug` helper are the same, except for the accepted differences: the text of
   `words-swipe-deep#1`, and `da1`'s key list, where `next.html` also has `level` and `tryArt`. Three runs in a row,
   before the reset question's screenshot was added, gave byte-identical screenshots and records on each page. The
   browser test now also covers, on both pages, the service worker (install, navigation online and offline, the update
   with its banner, the offline start after it), every `?debug` helper of `main`, "today" at 23:30 and 00:30 Berlin
   time, and a browser without a working IndexedDB. The differences found on the way were fixed in the new page, each
   with its check. One stays, accepted by the owner: after a swipe deep in the word list the list stays where it was,
   where `main`'s jumped. The other deviations: IMPLEMENTATION.md, "The app layer" and "The screens". `make e2e-run`,
   and so CI, runs `next.html` alone; nothing tests the branch's own `index.html`, which phase 7 deletes. The owner
   checked `next.html` on the phone on 2026-12-06, on a local build over the local network: plain HTTP, so without
   offline, install or the update, which the browser test proves against `main`.
7. **Switch.** It also takes over from phase 3: drop the `existsSync` skip guard in `tools/domain/forms.test.ts`
   (the lessons file is tracked). `app/` is removed, `AGENTS.md`, `README.md`, `IMPLEMENTATION.md` and DESIGN
   section 9 (which said "no framework, no bundler" and "the same stack as lebenindeutschland") describe the
   new layout, and the branch is merged into `main` (which deploys) on the owner's go.
   Done on the branch: `index.html` at the repository root is the one page, the manifest and the icons are in
   `public/` at their old URLs, and the service worker's template is `tools/sw.template.js`; `app/` is gone, with
   `main`'s `app.js` and `app.css`. The service worker gives a navigation the cached copy of what it asks for, else
   the cached `./`, else the network; the rule written for `next.html` went, and an old address of it opens the app
   under the service worker (IMPLEMENTATION.md, "The switch"). The browser test opens the folder and keys its checks
   on the run, not the page; `tools/ui/css.test.ts` keeps only its token test, and `tools/domain/forms.test.ts` reads
   the tracked lessons file without a skip. `make upgrade`, the gate before the merge, installs `main`'s build with
   the stored progress and an added set, switches the server to the new build and checks three cases: the app open
   across the deploy, opened anew after it, and opened anew after every page of it was closed (`open`, `cold`,
   `killed`). In each the new page runs with one cache, the progress byte for byte, the added set, the new version
   and an offline start. AGENTS.md, README.md, IMPLEMENTATION.md and DESIGN describe the new layout.
   Task 6 of the phase-7 plan (`docs/design/plans/2026-12-06-phase-7-switch.md`) found no commit on `main` past the
   branch point, so nothing was carried over. Its last runs: `make parity` three times in a row, each 158 shots by
   pixels with 0 open, 14 accepted, 0 for the owner and 0 stale; then `make parity` was retired (after the merge
   `main` is the app, so it would compare the app with itself). After that `make e2e-run` gave 158 screenshots
   with no problems, and `make upgrade` from `origin/main`'s build (747034c019, the version the site serves) three
   cases with no problems.
   The owner gave the go and the branch was merged into `main` on 2026-12-06, which deploys it.
   Left after the switch:
   - `tools/deploy/test-needs-deploy.sh` still names `app/index.html` and `app/js/app.js`. They are arbitrary file
     names in a scratch repository, so the test stays correct; `tools/deploy/` changes only with the lead.
   - No test catches a regression of the set link field to `value={$s.link}`: a test gap with no behaviour behind
     it, since the field has not been drawn from the view since phase 5.
   - Settings' scroll after an import is decided from the toast's code. It waits for the first later change of
     Settings: it needs `importBackup` to return its outcome, an app-layer change the learner does not see; the
     import screenshots pin today's scroll.

## Relation to lebenindeutschland

The two apps stop sharing a stack. The build and lint setup is written for this app only, not as a shared kit; if
lebenindeutschland moves to the same stack later, it copies what it needs.

## Left to the builder

The exact split of components inside a screen, file names inside a layer, and the shape of each command, as long
as the rules above hold.
