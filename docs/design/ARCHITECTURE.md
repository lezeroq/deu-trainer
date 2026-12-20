# Architecture: the app in Svelte 5 and TypeScript

The code is three layers under a thin presentation layer, in TypeScript throughout, with Svelte 5 for the screens. The
learning rules are pure modules with unit tests; the interface draws what the app layer decides. `eslint.config.js`
enforces the layers.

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
(`src/data/ports.ts`, `src/app/ports.ts`): a key-value store, a clock, a timer, speech, `fetch`, WebCrypto, WebAuthn
and an abort controller (the AI's calls, DESIGN 23.5). `platform` implements those interfaces (it may import the
types of `data` and `app`), and `src/main.ts` hands the implementations in at start. Tests hand in simple fakes.

Never: HTML built from strings (`innerHTML`, `outerHTML`, `insertAdjacentHTML`, `{@html}`), and learning or storage
logic inside a Svelte component.

**Where tests live.** Unit tests of `domain`, `data` and `app` live in `tools/` (`tools/<layer>/*.test.ts`) and run
in Node through the test hook. Because those layers use no browser globals, the same files type-check both in the
`src` program (DOM types) and in the tools program (Node types). `platform` and `ui` are covered by the browser
test; the clock, which needs no DOM, also by `tools/platform/clock.test.ts`, and ui's modules without the DOM
(texts, the keyboard map, the swipe's geometry, the debounce, layout classes, the style tokens) by
`tools/ui/*.test.ts`.

| Layer        | Folder          | What it holds                                                                                                                                                                                              | Rules                                                                                     |
| ------------ | --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| **domain**   | `src/domain/`   | `engine`, `fsrs`, `exercises`, `forms`, `drills`, `stats`, `sets`, `skills`, `ai`, `speak`, with types. The types of stored data (`Progress`, `Learn`, `Days`, `Settings`, `Drills`, `SetFile`; those of `speak`, `skills` and `ai` in their modules) live here | Pure: no DOM, storage, clock or `Math.random`; time and `rng` come in as arguments        |
| **data**     | `src/data/`     | Storage of the seven stored parts `settings`, `learn`, `days`, `drills`, `speak`, `skills`, `ai` (localStorage, keys `da1:v2:*`; the AI keys' vault and usage under `da1:ai:*`), added sets (IndexedDB `deu-trainer`), backup export, `checkBackup`, loading built-in sets, fetching a set, the AI client | Talks to storage only through the interfaces `platform` gives it, so tests run in Node    |
| **app**      | `src/app/`      | What the screens decide besides drawing: the learning run (learn, RANDOM, drill, try), feedback, undo, the word list's search and filters, the Sets screen's actions, time tracking, speech requests, settings, speaking practice and the AI's settings | Plain TypeScript, no Svelte import, no DOM; exposes state and commands; unit tested       |
| **platform** | `src/platform/` | The browser behind small interfaces: clock (shiftable with `?debug`), key-value storage, IndexedDB, speech, timers, service worker registration, `fetch`, WebCrypto, WebAuthn                                          | The only code besides `ui` that uses browser APIs                                         |
| **i18n**     | `src/i18n/`     | The strings in Russian and English, number and date formats                                                                                                                                            | Keys are a TypeScript type, so a missing or misspelt key fails the type check             |
| **ui**       | `src/ui/`       | Svelte components                                                                                                                                                                                          | Shows state and calls commands; local view state only (an open sheet, a swipe in motion) |

### How state reaches the screens

The app layer keeps its state in plain objects and exposes it as Svelte-compatible stores (an object with
`subscribe`, about 20 lines, no dependency). Components read them with `$store`, and call commands
such as `run.answer(text)` or `words.markKnown(id)`. This keeps the app layer free of Svelte, so its tests run with
plain `node:test`. Components use runes (`$props`, `$state`, `$derived`, `$effect`) for everything local.

The rules that judge an answer are pure and live in `domain` with their unit tests; the app applies their result, and
puts what a screen shows of it into the view (the run's `marks`, the green and red places of an answered exercise, and
`checkable`), so a component draws them and never judges an answer itself. The run is split by job: `run.ts` holds
its view and the commands that start, go on with and end it; `flow.ts` its inner steps, which no command shares a name
with; `answers.ts` the answering commands; `inputs.ts` the editing of an answer before "check".

Rules for the screens:

- ui never changes a view: `RunView.ex` is the live exercise, which the app changes in place. A component takes
  `{ view: RunView }` and reads the exercise as `view.ex…` in its markup. ESLint refuses `bind:` to a property.
- Nested parts of a view are changed in place (`ex.vowels.filled`, `ex.tiles.used`, `ex.sit.results`): read them
  through the store's value. A `$derived` over such a part alone never updates, so there is none.
- `peek.knows(word, at)` is a query, not a store: read it inside an expression that also reads a store, so it is
  computed again at every change.
- A screen subscribes to its store while mounted. Words sends a search still waiting for its debounce before any other
  Words command.
- The typed fields (the answer, a verb's gaps, a sitting's field, the search, the set link) are not drawn from the
  view; a command's result says what a field keeps. So the caret stays, and a `changed()` that only moved the focus
  does not wipe what was typed.
- ui writes `#<tab>` to the address bar after a command that routes (`shell.go`, the done screen's `run.openSets`);
  the `hashchange` that follows calls `shell.route` again, which is idempotent.
- `ShellView.welcome` stays set during a run (the window comes back after it): show the window only without `focus`.

### Components

- `ui/App.svelte`: the shell, the tab bar, the update banner, the toast, the peek; `ui/context.ts` hands the app
  to every screen, `ui/i18n.svelte.ts` makes the interface language reactive, `ui/drawn.svelte.ts` keeps the
  view of a screen drawn at set moments (Home, Statistics).
- `ui/text.ts`: the texts made from the app's codes and values; `ui/layout.ts`: classes made from what an exercise
  shows (a long word's smaller type, the letter boxes grouped by words); `ui/icons.ts`: the icons as data.
- `ui/screens/`: `Home`, `Exercise`, `Done`, `Drills`, `Words`, `WordCard`, `Stats`, `Settings`, `Sets`, `Speak`,
  `AiLog`.
- `ui/exercises/`: one component per exercise type: the card, the choice, the vowels, the letter tiles, the gap,
  recall, the article, the forms choice, forms typing and the verb's gaps, a sentence card's levels. `Exercise.svelte`
  picks one, and the bar under it, by the exercise's screen from maps that name every screen (a new screen fails the
  type check until it has its entries).
- `ui/parts/`: small pieces used on several screens: level badge, level dots, frequency bar, stacked bar, table of
  forms, feedback sheet, example sentence with its light bulb, the slot's prompt, the answer field, a typed gap, the
  article picker, the sitting's bar, the peek's sheet, switch row, confirm question. A button and a card are classes on
  native elements (`base.css`), not components.
- `ui/actions/`: behaviour attached to an element or the page: the keyboard map, the swipe of a word row, the
  search's debounce, focus, what a typed field does with the run's answer, the viewport above an on-screen keyboard,
  the page's moves, the export's file.

Every component declares its props with a TypeScript interface. A component that grows a second job is split.

### Styles

- `src/styles/tokens.css`: colours (light and dark), spacing, radii, font sizes, as custom properties (DESIGN 22).
- `src/styles/base.css`: the page, the typography, the few global rules, and the rules of classes that more than one
  component draws (kept global).
- Everything else is scoped inside its component. A look change is new tokens and new or changed components in
  `ui/`; the `app`, `data` and `domain` layers do not change.

## Build

- Vite builds the one page with `base: "./"`, so every reference is relative and the same build works under any path;
  the output folder, the app's root, comes from `tools/build_app.py` (default `dist/`).
- `index.html` is at the repository root: Vite's input, which loads `src/main.ts`. The manifest and the icons are in
  `public/`, with the font (`fonts/nunito.woff2` and its licence), which Vite copies unchanged to the same URLs
  (`manifest.webmanifest`, `icons/*`, `fonts/*`).
- `tools/build_app.py` keeps the data part of the build: built-in sets, the owner's sets, `set-format.txt`, the set
  check.
- After the Vite build, `tools/build_app.py` writes `sw.js` from `tools/sw.template.js` with the list of every built
  file and a version hash. No PWA plugin. The template is a build input, so it sits with the build: not in `public/`,
  where Vite would ship and precache it, nor in `src/`, which refuses `.js`.
- **The service worker's navigation rule.** A navigation inside its scope gets the cached copy of what it asks for
  (`ignoreSearch`, `ignoreVary`), else the cached `./`, else the network. A navigation to another precached file (a
  data file, `set-format.txt`) shows that file; `index.html` and `sw.js`, which are not precached, and any other
  address get the cached `./`. No precached file is fetched through a redirect: `index.html` is not precached, `./`
  is.
- **`make upgrade`** (`tools/e2e_upgrade.mjs`) installs `main`'s build in fresh profiles with stored progress and an
  added set, switches the test server to the new build at the same address and checks three cases: the app open across
  the deploy (`open`), opened anew after it (`cold`), and opened anew after every page of it was closed while the new
  version waited (`killed`). After the update the new page runs, one cache is left, every stored `da1:` key is
  unchanged, the added set is listed, the stored days and settings show, Settings shows the new version, and the app
  starts offline.

## Tooling and CI

- TypeScript `strict`, plus `noUncheckedIndexedAccess`, `verbatimModuleSyntax` and `erasableSyntaxOnly`. Two
  programs: `tsconfig.json` for `src/` (DOM, no Node types) and `tsconfig.tools.json` for `tools/` and `vite.config.ts`
  (Node types).
- `svelte-check` for the components.
- ESLint with `typescript-eslint` and `eslint-plugin-svelte`. Rules forbid `{@html}`, `innerHTML`, `outerHTML` and
  `insertAdjacentHTML`, imports that go against the layers, and browser globals outside `platform` and `ui`.
- Prettier with `prettier-plugin-svelte`.
- Unit tests: `node:test`, for `domain`, `data` and `app`. `.ts` tests run through a small module hook, not Node's own
  type stripping (IMPLEMENTATION.md, "`.ts` tests run through a module hook").
- Browser test: `tools/e2e.mjs` with Puppeteer.
- CI: the `check` job runs type check, lint, unit tests, the validators and the browser test. Pushes to `lezeroq/**`
  and Dependabot's `dependabot/**` branches run the checks only; deploy stays on `main` through the `production`
  environment.

Build-time dependencies, except Svelte (its runtime ships with the app): Vite and `@sveltejs/vite-plugin-svelte`,
`typescript`, `svelte-check`, `typescript-eslint`, `eslint-plugin-svelte`, `prettier-plugin-svelte`, `@types/node`. No
test framework, no router, no state library, no CSS framework.

## Relation to lebenindeutschland

The two apps do not share a stack. The build and lint setup is written for this app only, not as a shared kit; if
lebenindeutschland moves to the same stack, it copies what it needs.
