# Phase 5: The Screens, Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The Svelte components of every screen, on `next.html`, until the browser test passes in full against
`next.html` while it keeps passing in full against the old page (`index.html`). The new page looks and behaves as
the old one: same markup hooks, same texts, same styles.

**Architecture:** `src/ui/` draws the views of `src/app/` and calls its commands; nothing else. Each screen
subscribes to its own store with `$store` while it is mounted; local state (an open row, a typed field, a pending
search) uses runes. Logic that is not markup (the keyboard map, the swipe's geometry, the search's debounce, the
texts made from codes) lives in small TypeScript modules with unit tests. The CSS of `app/app.css` moves, rule by
rule, to `src/styles/tokens.css`, `src/styles/base.css` and the components' scoped styles. The browser test gets a
second pass against `next.html` that runs the same script until the first section whose screens are not built yet;
each task moves that point forward.

**Tech Stack:** Svelte 5.59.0 (runes), TypeScript 6.0.3 (strict), Vite 8.3.8, eslint-plugin-svelte 3.24.1,
svelte-check 4.7.8, `node:test` through `tools/ts-register.mjs`, Puppeteer (`tools/e2e.mjs`).

**Spec:** `docs/design/ARCHITECTURE.md` ("Layers", "How state reaches the screens", "Components", "Styles and a
later redesign", "Compatibility with `main`", "Phases" item 5 with what it takes over from phases 3 and 4),
`AGENTS.md` (rules), `docs/design/DESIGN.md` (sections 5, 7, 8, 10.6, 11, 12.5, 13), `docs/design/IMPLEMENTATION.md`
("Swiping a word in the word list", "The app layer"). The reference for markup, class names, `data-act` hooks and
behaviour is `app/js/app.js`; for styles `app/app.css`. Format follows
`docs/design/plans/2026-12-05-phase-4-app-layer.md`.

## Decisions

Stated once here; tasks refer to them by number.

1. **The files of `src/ui/`.** Every component declares `interface Props` and reads it with `$props()`. Screens
   take no props: they get the app with `useUi()` and subscribe to their own store.

   | File                                                                                                                  | Job                                                                                                              |
   | --------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
   | `App.svelte`                                                                                                          | The shell: top bar, `#view`, tab bar, toast, update banner, `#modal`, `#peek`; document listeners (Decision 9)  |
   | `context.ts`                                                                                                          | `interface Ui { app: App; version: string }`, `provideUi(ui: Ui): void`, `useUi(): Ui` (Svelte context)         |
   | `i18n.svelte.ts`                                                                                                      | The reactive language (Decision 5)                                                                              |
   | `text.ts`                                                                                                             | Text made from the app's codes and values (Decision 6)                                                          |
   | `icons.ts`                                                                                                            | `app.js`'s `ICONS` as data: `type IconName`, `ICONS: Record<IconName, readonly IconShape[]>`                    |
   | `screens/` `Home`, `Exercise`, `Done`, `Drills`, `Words`, `WordCard`, `Stats`, `Settings`, `Sets`                     | One per screen; `Exercise` picks the component of `view.ex.screen`, or `Done` when `view.done`                  |
   | `exercises/` `Card` (0), `Choice` (1), `Vowels` (2), `Tiles` (3, 4), `Gap` (5), `Recall` (5a), `FormsChoice` (fc), `FormsTyping` (ft), `FormsGap` (fs), `Article` (art) | One per exercise type; props `{ view: RunView }` (Decision 4)                                                   |
   | `parts/`                                                                                                              | `Icon`, `TabBar`, `Toast`, `UpdateBanner`, `Welcome`, `LevelBadge`, `WordHead`, `SpeakButton`, `Example`, `FormsTable`, `FeedbackSheet`, `ArticlePicker`, `AnswerField`, `SitBar`, `PeekSheet`, `Dots`, `FreqBar`, `StackBar`, `SwitchRow`, `Confirm`, `SlotPrompt` |
   | `layout.ts`                                                                                                           | Classes made from what an exercise shows: a long word's or gloss's smaller type, the letter boxes by words     |
   | `actions/keys.ts`                                                                                                     | The keyboard map (Decision 10)                                                                                  |
   | `actions/swipe.ts`, `actions/swipeRows.ts`                                                                            | The swipe's geometry (pure) and its pointer handling (a Svelte action) (Decision 11)                            |
   | `actions/debounce.ts`                                                                                                 | The search's 150 ms debounce (Decision 12)                                                                      |
   | `actions/focus.ts`, `actions/viewport.ts`, `actions/files.ts`                                                         | `focusAnswer`, `keepFieldVisible`, sharing or downloading the export                                            |
   | `actions/nav.ts`                                                                                                      | The page's moves after a command: to the top, the tab in the address bar, the word list's place                               |

   `ARCHITECTURE`'s example parts "button" and "card" are not components: they are classes on native elements
   (`<button class="btn …">`, `<section class="card">`) styled by `base.css` (Decision 7); a component would only
   forward attributes. Tests of `src/ui/` modules live in `tools/ui/*.test.ts`; a module they import uses no DOM
   type, so it type-checks in both programs.

2. **The page.** `app/next.html` carries `index.html`'s `<head>` (metas, manifest, icons) without `app.css`, loads
   `../src/main.ts`, and its `<body>` holds only `index.html`'s `<noscript>`. `main.ts` mounts `App` into
   `document.body` before that `<noscript>` (`anchor`) with `props: { app, version: VERSION }`, so the DOM is
   `index.html`'s: `body > .app` (`header.topbar#topbar`, `main#view.view`, `nav.tabbar#tabbar`), `div.toast#toast`
   (`role="status"`, `aria-live="polite"`), `div.update#update`, `div.modal#modal`, then `div#peek` (which `app.js`
   appends at the first peek). `#modal` and `#update` carry `hidden` when empty, as on the old page. `App` toggles `body.focus`
   with `ShellView.focus`. While `status` is `loading` `#view` holds `<p class="loading">` (`loading`), when
   `failed` `<p class="empty">` (`error.load`); top bar and tab bar stay empty until `ready` (`app.js`'s `render`
   draws nothing before the sets are loaded).

3. **Reading the app.** A screen reads `const s = useUi().app.words.state` and uses `$s` in its markup; it
   subscribes while mounted and unsubscribes when it goes, so `words.state` is subscribed only while Words is shown
   (the phase-4 note). `App` subscribes to `shell.state`, `run.state` and `peek.state`. Commands are called
   directly (`app.words.filter("new")`). ui parses `dataset` strings nowhere: handlers close over typed values.
   `src/app/`, `src/data/` and `src/domain/` do not change in this phase; if a screen needs something the app
   layer does not give, the task stops and reports it to the lead.

4. **Live exercises and parts changed in place.** `RunView.ex` is the live exercise, and the app changes its parts
   in place (`ex.vowels.filled`, `ex.tiles.used`, `ex.sit.results`, `ex.hintStage`). ui never writes to a view.
   Each view value is a fresh object, and `$store` notifies on every value, so anything read through the view in
   markup is read again. Rules:
   - An exercise component takes `{ view: RunView }` and reads the exercise as `view.ex…` in its markup, narrowed
     by `{#if view.ex?.screen === "2"}` (TypeScript narrows the member path).
   - No `$derived`, `$derived.by` or `{@const}` whose value is a part of a view that the app changes in place (it
     keeps the same reference, so it never updates); an `{#each}` over such a part iterates indexes or primitive
     entries and reads each entry as `view.ex.vowels.filled[i]`.
   - `peek.knows(word, at)` is a query: `Example` takes `knows: (word: string, at: At) => boolean`, and the screen
     passes `(w, at) => ($s, app.peek.knows(w, at))`, which reads the screen's store, so the class `none` is
     computed again at every change.
   - The lint refuses `bind:` to a member expression (Task 1), so a binding cannot reach into a view.

5. **The language is reactive.** `src/ui/i18n.svelte.ts` keeps `let lang = $state.raw<unknown>(getLang())` and
   exports `setLanguage(l: unknown): void` (`setLang(l as string)` as `app.js`'s `applyLang` calls it with the
   stored value, then `lang = getLang()`) and the wrappers `t`, `tn`, `fmtNumber`, `fmtDay`, `fmtDuration` with
   the signatures of `src/i18n/i18n.ts`, each reading `lang` before it calls the original. Markup uses the wrappers.
   `App` calls `setLanguage`, sets `document.documentElement.lang` (the stored value, as `app.js`),
   `document.title = t("app.title")` and the theme (`data-theme` `light`/`dark`, else removed, as `applyTheme`) in
   a plain `app.shell.state.subscribe(…)` made in its `<script>` before any child mounts: the hub calls it first
   and synchronously at every change, so every view that follows computes its texts in the new language.
   `hasKey` becomes `Object.hasOwn(STR.ru, key)` (Task 2).

6. **Text from codes.** `src/ui/text.ts` turns codes and values into the strings `app.js` writes at the same
   call site, through `src/i18n/i18n.ts` (no Svelte, so Node tests import it): `titleOf(title, fallback)`
   (`SE.titleText` in the current language), `toastText(t: Toast): string`, `noteText`, `badgeText(b: Badge)`,
   `sheetHeadText`, `sheetNoteText(n: SheetNote)`, `statusText(s: Status)`, `posText(pos)`, `learnedOf(c: Counts)`,
   `sourceText(s: Source)`, `problemText(p: Problem)`, `changesText(d: SetDiff): string | null`,
   `setsMessageText(m: SetsMessage): { text: string; list: string[] }`. Each lands with the task that first
   draws it; its tests (`tools/ui/text.test.ts`) expect the exact Russian string `app.js` builds, and one English
   string each. Markup calls them with view values, so they run again at every change (Decision 5).

7. **Styles.** `app/app.css` does not change (the old page uses it and the CSS test counts its lines). Each rule
   moves once:
   - The `:root` blocks (lines 4–99) go to `src/styles/tokens.css` as they are, plus these tokens, each used in
     a `border-radius`, `font-size` or `gap` declaration whose literal equals its value (other literals stay):
     `--radius-s: 12px; --radius-m: 14px; --radius-l: 16px; --radius-pill: 999px;`
     `--text-xs: 12.5px; --text-s: 14px; --text-m: 15px; --text-body: 17px; --text-l: 18px;`
     `--gap-xs: 4px; --gap-s: 6px; --gap-m: 8px; --gap-l: 10px; --gap-xl: 12px;`. Tokens are not redefined for
     dark (only colours are).
   - `src/styles/base.css`: lines 100–157 (reset, page, typography), the generic pieces (256–592 without the toast
     and the update banner, 499–564), the reduced-motion block (1682–1689), and every other rule whose subject
     class appears in more than one component (for example `.kpis` on Home and Statistics), in `app.css` order.
     `main.ts` imports `tokens.css`, then `base.css`, before `App`.
   - Every other rule goes to the `<style>` of the component that renders its subject element, declarations byte
     for byte. A part of the selector that matches an element of another component, or of the page
     (`body.focus`, `#view`, `html[data-theme]`), is wrapped in `:global(…)`; so are the classes and custom
     properties the swipe action sets (`snap`, `swiped`, `full`, `--fade`). Svelte bumps a scoped selector by
     0-1-0; the generic rules are global and came first in `app.css`, so no tie changes winner.
   - `svelte-check --fail-on-warnings` (part of `make check`) refuses an unused scoped selector, which catches a
     rule moved to the wrong component.
   - `tools/ui/css.test.ts` proves nothing is lost: `every moved rule of app/app.css is in src/` splits `app.css`
     and the CSS of `src/styles/*.css` and every `<style>` of `src/ui/**/*.svelte` into rule blocks (with their
     enclosing `@media`), replaces each token of this decision by its value, and finds every block of the moved
     line ranges (`MOVED: [first, last][]` at the top of the test, grown by each task) by its declarations and
     `@media`, ignoring the selector. `MOVED` lists the lines of the rules moved so far: each task adds the
     sections it names, except rules whose element a later task's component draws (they join with that task).
     Task 10 sets `MOVED` to `[[1, 2188]]`.

8. **Markup parity.** Every element, class, id, `data-act` and other `data-*` hook, `role`, `aria-*` and `lang`
   that `app.js` writes stays, in the same order; text joins as `app.js` joins it (Svelte collapses whitespace
   between tags to one space: tags that `app.js` writes next to each other are written next to each other).
   Each task ports the named `app.js` functions. Proof: the browser test's checks, and the text comparison
   (Parity checks): the visible text of the body at each screenshot of both passes is the same.

9. **Focus, scroll and the address bar.**
   - `App` scrolls to the top after the DOM update (`tick()`, then `scrollTo(0, 0)`) when `(tab, focus, run seq,
     run done)` changes, and after `shell.go`, a `hashchange`, the welcome window's two buttons and an import:
     where `app.js` renders with `toTop`. Words keeps the list's `scrollY` when a word opens and restores it after
     `close` (`open-word`, `close-word`); a change of a word keeps the list's scroll (`refreshView`). Sets scrolls to
     the top when a message or a question appears, and keeps its scroll otherwise (`renderSets`). Statistics
     scrolls `#cal-scroll` to its right end after each view without a selected day.
   - Typed fields (`#answer`, `.gap-in`, the slot field, `#word-search`, `#set-link`) are not driven by the view:
     the exercise's markup is keyed on `seq` (and in a sitting on `sit.i`), so a new exercise or slot gets empty
     fields; once answered (`fb` set) the field shows `ex.typed` / `ex.typedGaps` as `app.js` draws it; a command's
     result writes the field (`submitTyped`/`submitSlot` give the text it keeps; `submitGaps` `keep: false` empties
     the gaps, `keep: true` leaves them and moves the focus to `focus`); `#set-link` takes `view.link` when Sets
     mounts and after `addLink` resolves. No other redraw writes a field, so the caret stays and a focus-only
     `submitGaps` keeps what was typed. A gap grows with its text (`growGap`) from its own local state.
   - `actions/focus.ts`: `focusAnswer(view: RunView | null, root: ParentNode): void` is `app.js`'s `focusAnswer`;
     `Exercise` calls it where `app.js` renders the exercise (a key of the view: `seq`, a sitting's person and its
     shown form, the answer, the note, the retry, the picked article; not a light bulb, which `app.js` opens
     without a render), and `PeekSheet` after the peek closes. `actions/viewport.ts`: `watchViewport(): () => void`
     installs `keepFieldVisible` as `app.js` does (`visualViewport` resize after
     50 ms, `focusin` after 300 ms). The peek sheet takes the focus when it opens, as `renderPeek` does. No other
     focus moves (a programmatic focus after a key shows a `:focus-visible` ring the old page does not).
   - The address bar: `App` calls `shell.route(location.hash)` on `hashchange`; after `shell.go(tab)` and the done
     screen's `run.openSets()` ui sets `location.hash = tab` when it differs (`route` is idempotent).
   - `App` listens on `document` for `pointerdown`, `keydown` and `input` (passive) → `app.time.interacted()`, and
     for `visibilitychange` → `app.shell.visibility(document.visibilityState === "visible")`.

10. **The keyboard map** (`actions/keys.ts`), `app.js`'s `keydown` listener as data:
    `type KeyTarget = "button" | "input" | "other"`;
    `interface KeyPress { key: string; meta: boolean; ctrl: boolean; alt: boolean; target: KeyTarget }` (`target`:
    `button` if the event target matches `button`, `input` if it matches `input`);
    `type KeyCommand = { kind: "peekClose" } | { kind: "sitNext" } | { kind: "vowel"; ch: string } | { kind: "clearVowel" } | { kind: "checkVowels" } | { kind: "fchoose"; i: number } | { kind: "next" } | { kind: "cardNext" } | { kind: "choose"; i: number } | { kind: "artAnswer"; a: Article }`;
    `keyCommand(k: KeyPress, run: RunView | null, peekOpen: boolean): { cmd: KeyCommand; prevent: boolean } | null`
    with `app.js`'s branches in its order and its `preventDefault`s; a digit beyond the options gives `null` (the
    old `$(…)?.click()` found nothing). `applyKey(cmd: KeyCommand, run: Run, peek: Peek): void` calls the command.
    It lands with the exercise screen (Task 3), because the test presses keys from level 2 on.

11. **The swipe** (DESIGN 7, IMPLEMENTATION "Swiping a word in the word list"), `app.js` lines 1347–1511.
    `actions/swipe.ts` (pure): `SWIPE_BTN = 96`, `SWIPE_START = 10`, `SWIPE_ANIM = 200`, `SWIPE_QUIET = 700`;
    `swipeStart(dx: number, dy: number): "wait" | "scroll" | "swipe"`;
    `swipeOffset(base: number, dx: number, width: number, reset: boolean): number`;
    `type SwipeEnd = { kind: "act"; side: "know" | "reset" } | { kind: "open"; offset: number } | { kind: "close" }`,
    `swipeEnd(offset: number, width: number, cancel: boolean): SwipeEnd`;
    `buttonState(shown: number, width: number): { width: number; fade: number; full: boolean; focusable: boolean }`.
    `actions/swipeRows.ts`: the action `swipeRows(node: HTMLElement, p: SwipeParams)` on `ul.wrows` with
    `interface SwipeParams { canReset(id: string): boolean; buttons(id: string, reset: boolean | null): void; act(id: string, side: "know" | "reset"): void }`:
    the document and window listeners of `app.js` (pointer, the capturing click that swallows the click after a
    swipe or on the open row, scroll), setting transforms, widths, `--fade`, classes and `tabIndex` from
    `buttonState`. The row's buttons (`.wact.know` / `.wact.reset`, `data-act="swipe-know"`/`"swipe-reset"`) are
    markup of `Words`, drawn for the ids in a `SvelteMap` that `buttons()` fills (`null` removes them after the
    snap); the action calls `flushSync()` after `buttons()` so they exist before it styles them. `act` calls
    `words.swipe(id, side)`.

12. **The search's debounce** (`actions/debounce.ts`): `SEARCH_MS = 150`;
    `debounce<T>(ms: number, fn: (v: T) => void): { call(v: T): void; flush(): void; cancel(): void }`. Words calls
    `flush()` before any other Words command (filter, more, open, close, know, relearn, the undos, a swipe) and when
    it unmounts, so a search still waiting is sent first.

13. **Accessibility and semantic HTML, without a change of look.** Everything `app.js` writes stays (13 `role`s,
    `aria-*`, `lang`). On top:
    - Every element with an action is a `<button>` (`type="button"`, or `submit` in a form), except: a tappable
      word of a sentence (`.tw`) stays a `<span>` (a button is an atomic inline: lines would break between the
      word and its punctuation) with `role="button"`, `tabindex="0"` and Enter/Space doing its tap; the drill's
      tap-anywhere layer (`.drill-tap`) and the peek's backdrop (`.peek-back`) get `aria-hidden="true"` (Enter and
      the close button / Escape do the same).
    - Every button and field has an accessible name: its text, `app.js`'s `aria-label`, or its `<label>`. Where
      `app.js` has none, an `aria-label` from an existing string, else a new key `a11y.<name>` in both languages
      (a name, never an explanation).
    - Landmarks as `index.html` (`header`, `main`, `nav`); icons `aria-hidden="true"`; no positive `tabindex`; DOM
      order is reading order.
    - Proof: the next pass of the browser test runs `a11yProblems()` at every screenshot (Task 2).

14. **The service worker and the version.**
    - `app/sw.template.js` answers a navigation with the cached copy of the page asked for (`caches.match(req,
      { ignoreSearch: true })`), else the cached `./`, else the network; so a browser that already runs the app
      opens `next.html` as itself, also offline. Every other answer, the update banner and the precache list stay
      (`build_app.py` already precaches `next.html`).
    - `src/platform/updates.ts`: `interface SwUpdates extends Updates { register(onReady: () => void): void }`,
      `serviceWorkerUpdates(): SwUpdates`: `app.js`'s `registerSW` (no reload on the first controller, one reload
      on a later `controllerchange`, `onReady` for a waiting worker or one installed while a controller exists),
      `registered()` (a registration exists), `update()` (`reg.update()` with its rejection swallowed), `apply()`
      (`skipWaiting` to the waiting worker, else `location.reload()`). `src/platform/storage.ts` gets
      `persistStorage(): void` (`navigator.storage.persist()`, rejection swallowed). `main.ts` calls both after
      `boot` when `get(app.shell.state).status === "ready"`, as `app.js`'s `boot` does, with
      `onReady = () => app.shell.updateReady()`.
    - `js/version.js` at run time: `main.ts` imports `{ VERSION } from "./version.js"`, declared by
      `src/version.d.ts` (`export declare const VERSION: string;`). `vite.config.ts` replaces `external` with a
      plugin `version-js` whose `resolveId` returns `{ id: "./version.js", external: "relative" }` for that id from
      `app/js/app.js` or `src/main.ts` (an `external` function makes `main.ts`'s import `../../src/version.js` in the
      bundle). Both bundles then import `./version.js` next to them in `js/`.

15. **The browser test, page by page.** `tools/e2e.mjs` takes two more arguments: the page (`""` for the old
    page, `next.html`) and, for `next.html`, the screens built so far (comma-separated keys:
    `shell home exercise forms drills words stats settings sets`). `APP = BASE + PAGE`; every navigation to the app
    (`BASE + "?debug"`) uses `APP`. Each section banner is followed by `await section(title, …needs)`; the first
    section whose needs are not all built ends the run there (`finish()`, the old ending as a function), printing
    `stopped before "<title>": next.html has no <keys> yet`. The old page has every screen. Needs:

    | Section                                                                                | Needs                                  |
    | -------------------------------------------------------------------------------------- | -------------------------------------- |
    | first start; translations of example sentences                                         | shell, home                            |
    | level 0; "I know this"; levels 1, 2, 3, 4, 5, 5a; a review; "don't know"              | exercise                               |
    | done for today, RANDOM (RANDOM may draw a verb's sentence)                             | exercise, forms                        |
    | drills                                                                                 | drills, forms                          |
    | words; swiping                                                                         | words                                  |
    | the article exercise                                                                   | words, drills                          |
    | statistics                                                                             | stats                                  |
    | word sets                                                                              | settings, sets                         |
    | verbs with forms, tappable words                                                       | settings, sets, words, forms           |
    | settings: export, reset, import; dark theme; persistence and offline; stored progress | settings, sets, words, stats, drills   |
    | the page of the new interface                                                          | the old page only (skipped on the next) |

    Two guards keep the order of the script (whose screenshots `main` numbers) while screens arrive out of it: the
    word-page block of "I know this" runs only `if (has("words"))`, and the eight pairs of clicks "Settings, then a
    theme" in the drills, swiping and article sections become `await pickTheme(v)`, which clicks them only
    `if (has("settings"))`. The `Makefile`'s `e2e-run` runs the old page into `build/e2e/` (146 screenshots), then
    `next.html` with `NEXT_SCREENS` into `build/e2e/next/`, then the text comparison; CI's `make e2e-run` runs all
    three without a workflow change. Phase 6 points the test at `next.html` alone and drops the pass, the needs and
    the guards.

16. **Task order follows the script.** The next pass is a prefix of the script, so screens come in the order the
    script first needs them: shell and home; the exercise screen with the word levels (and the keyboard map, used
    from level 2); the verbs' exercises; drills with the article exercise; words with the card, swipe, peek and the
    card's debug buttons; statistics; settings (with its debug section); sets. Settings is proven early only by the
    theme clicks its guard lets through; its own sections run once Sets lands.

## Global Constraints

- The new page looks and behaves as the old one (ARCHITECTURE, "Goals"): same texts, layout, gestures; phase 6
  compares the screenshots pixel by pixel for home, word list, word card, statistics, settings and sets, and by
  layout for exercises.
- No change of storage, backup or set formats; `src/app/`, `src/data/` and `src/domain/` do not change in this
  phase (Decision 3).
- `app/js/app.js`, `app/index.html` and `app/app.css` do not change: the old page keeps passing the full browser
  test until phase 7.
- No `innerHTML`, `outerHTML`, `insertAdjacentHTML` or `{@html}` anywhere.
- Svelte 5 runes only (`$props`, `$state`, `$derived`, `$effect`; no `export let`, no `$:`), `<script lang="ts">`,
  every component's props typed with `interface Props`; TypeScript strict, no `any`, no `enum`, `namespace` or
  parameter properties; imports name the `.ts` file in full; `import type` for types.
- No learning or storage logic in components: ui shows views and calls commands; local view state only.
- ui imports only `src/app/`, `src/i18n/` and `src/domain/` (ESLint); browser APIs only in `src/ui/`,
  `src/platform/` and `src/main.ts`.
- Interface text only in `src/i18n/`, for every language of `LANGS`; no texts that explain the interface; a
  learner sees levels only as the app gives them (`levelOf`); new keys only for accessible names (Decision 13).
- Phone first: 390×844, light and dark, long words ("Sehenswürdigkeit", "Auf Wiederhören", "siebenundzwanzigst").
- No new dependencies.
- Commits: author Artsiom Kaval `<lezeroq@gmail.com>` (the repository's git config), `git commit --no-gpg-sign`
  (the lead re-signs before a push), no `Co-Authored-By` or other trailers, subject in the style of `git log` (e.g.
  `UI: the shell and home on next.html`). Never push.
- Never touch `wrangler.jsonc`, `tools/deploy/deploy.sh` or the deploy job (`.github/workflows/deploy.yml`).
- No mention of folders outside the repository in any file.
- Branch builds go to `build/` (`build/p5/`), never `dist/`.
- Every task ends with `make check` exit 0 and the browser test (below) with `no problems` on both passes.

## Parity checks (used by every task)

**Browser test.** `python3 tools/build_app.py build/p5/deu-trainer && make e2e-run WEB=build/p5`. Expected:

- the old page: `no problems`, `146 screenshots in build/e2e`;
- `next.html`: the stop line the task names (none after Task 9), `no problems`;
- from Task 2: `texts: <n> shots compared, 0 differences`.

**Text comparison (from Task 2).** `shot()` records `document.body.innerText` under `<name>#<k>` (the `k`-th shot
of that name, so a guard that skips shots does not shift the keys) and `finish()` writes them to
`<out>/texts.json`. `tools/e2e_texts.mjs <old out> <next out>` compares the keys both have and prints each
difference (key, first differing line of each). Shots of exercises whose text comes from a random draw are skipped:
`RANDOM_SHOTS = /^(dark-)?(level[1-5]|random|drill-|forms-(choice|typing|gap|hint)|keyboard-|dont-know|review|wrong)/`.
A shot joins `RANDOM_SHOTS` only when its difference is a random draw (distractor, blanks, tiles, sentence),
named in the task's commit message.

**Build output.** `grep -o 'from"./version.js"' build/p5/deu-trainer/js/*.js` lists the `index-` and the `next-`
bundle (from Task 1).

## Review Focus

1. A text that differs from the old page by a space, a separator, a plural or a number format (Svelte's
   whitespace, a text helper written anew): the learner expects every word as today. Pinned by the text comparison
   (Task 2 on) and `tools/ui/text.test.ts` (every task that adds a helper).
2. A typed field that loses its text or caret when the screen draws again (typing in the middle of the set link;
   Enter in the first of two gaps; the article note while a word is typed; picking the article): the field keeps
   both. Pinned by checks added in Tasks 3, 4 and 9 (both passes run them).
3. A part of the exercise changed in place that is not drawn again (a vowel filled, a tile placed, a sitting's
   answer): the screen shows it at once. Pinned by the existing checks of level 2 (`.boxes`), level 3
   (`.cell.slot.filled`) and the sitting (`.ftable tr.missed`, `forms-choice-again`) on the next pass (Tasks 3, 4),
   and by Decision 4.
4. A tap right after typing a search (a filter or a word within 150 ms): the list shows the search the learner
   typed. Pinned by `tools/ui/debounce.test.ts` and a check in the words section (Task 6).
5. A phone that already runs the old app opens `next.html`, online and offline, and a new version shows the
   banner: it gets the new page, not the cached old one. Pinned by the checks of Task 1 and the first-start and
   persistence sections on the next pass (Tasks 2, 9).

---

### Task 1: The page and the test: service worker, version, updates, the second pass, the lint

**Files:**

- Modify: `app/sw.template.js` (navigation, Decision 14); `vite.config.ts` (plugin `version-js`); `app/next.html`
  (Decision 2)
- Create: `src/version.d.ts`, `src/platform/updates.ts`
- Modify: `src/platform/storage.ts` (`persistStorage`); `src/main.ts`; `src/ui/App.svelte` (still the placeholder,
  now mounted into `body`)
- Modify: `tools/e2e.mjs`, `Makefile` (`NEXT_SCREENS ?=` empty; `e2e-run` runs both passes)
- Modify: `eslint.config.js` (ui rules below), `tools/lint_guards.test.ts`

**Interfaces:**

- Produces: `serviceWorkerUpdates(): SwUpdates`, `persistStorage(): void` (Decision 14); in `tools/e2e.mjs`
  `PAGE`, `APP`, `has(...keys: string[]): boolean`, `section(title: string, ...needs: string[]): Promise<void>`,
  `finish(): Promise<never>`, `pickTheme(v: "dark" | "system"): Promise<void>` (Decision 15); `make e2e-run`'s two
  passes. `main.ts` mounts `App` with `{ app: App; version: string }`.

- [ ] **Step 1: Write the failing lint tests** in `tools/lint_guards.test.ts`:
  - `ui keeps no storage and fetches nothing`: `localStorage.getItem("x")`, `fetch("x")`, `indexedDB.open("x")` and
    `caches.keys()` in `src/ui/x.ts` are errors of `no-restricted-globals` whose message contains
    `ui reads and writes through the app`; the same file with `document.title = "x"` is clean.
  - `a binding reaches only local state`: `<input bind:value={view.ex.typed} />` in `src/ui/X.svelte` is an error of
    `no-restricted-syntax` whose message contains `binds only its own state`; `<input bind:value={text} />` with
    `let text = $state("")` is clean.
- [ ] **Step 2: Run them.** `node --import ./tools/ts-register.mjs --test tools/lint_guards.test.ts`. Expected: the
  two new tests fail.
- [ ] **Step 3: Implement the lint.** `layer()` takes `globals` and `syntax` options for the ui layer (one
  `no-restricted-syntax` list per file, so the ui block lists HTML_SYNTAX, the layer rules and
  `SvelteDirective[kind='Binding'][expression.type='MemberExpression']`); the globals `localStorage`,
  `sessionStorage`, `indexedDB`, `caches`, `fetch`, `XMLHttpRequest` with the message
  `src/ui/ reads and writes through the app's commands (docs/design/ARCHITECTURE.md, Layers)`.
- [ ] **Step 4: The page.** Decision 14 in `sw.template.js`, `vite.config.ts`, `version.d.ts`, `updates.ts`,
  `storage.ts`; `next.html` as Decision 2; `main.ts` mounts into `document.body` and registers after a ready
  boot. Build and check the bundles (Parity checks, "Build output").
- [ ] **Step 5: The test.** In `tools/e2e.mjs`: the two arguments, `APP`, `has`, `section` after every banner with
  the needs of Decision 15, `finish`, the `has("words")` guard and `pickTheme` (eight pairs). In the last section
  (old page only), replace the check `next.html shows the new interface (h1 …)` by
  `next.html is the new interface's page`: the page has a module script whose `src` contains `/js/next-`; and add,
  on the main page (the old app's service worker controls it): `next.html under the service worker is the new
  interface` (`page.goto(BASE + "next.html?debug")`, the same script test) and `… also offline`
  (`setOfflineMode(true)`, reload, the same test, back online). The header comment names the new arguments. In
  the `Makefile`: `NEXT_SCREENS ?=` and `e2e-run` running
  `$(NODE) tools/e2e.mjs $(WEB) build/e2e $(PORT)` then `$(NODE) tools/e2e.mjs $(WEB) build/e2e/next $(PORT) next.html $(NEXT_SCREENS)`.
- [ ] **Step 6: Check.** `make check` and the browser test. Expected: exit 0; old page `no problems`, 146
  screenshots, the three new checks pass; next pass `stopped before "first start": next.html has no shell, home
  yet`, `no problems`.
- [ ] **Step 7: Commit**

```bash
git add app/sw.template.js app/next.html vite.config.ts src tools/e2e.mjs Makefile eslint.config.js tools/lint_guards.test.ts
git commit --no-gpg-sign -m "UI: next.html served as itself by the service worker, its version and updates; the browser test's second pass"
```

---

### Task 2: The shell and home

**Files:**

- Create: `src/styles/tokens.css`, `src/styles/base.css` (Decision 7)
- Create: `src/ui/context.ts`, `src/ui/i18n.svelte.ts`, `src/ui/text.ts`, `src/ui/icons.ts`
- Create: `src/ui/parts/Icon.svelte`, `TabBar.svelte`, `Toast.svelte`, `UpdateBanner.svelte`, `Welcome.svelte`
- Create: `src/ui/screens/Home.svelte`; Modify: `src/ui/App.svelte`, `src/main.ts` (the two CSS imports)
- Modify: `src/i18n/i18n.ts` (`hasKey`), `tools/i18n/strings.test.ts`
- Create: `tools/ui/text.test.ts`, `tools/ui/css.test.ts`, `tools/e2e_texts.mjs`
- Modify: `tools/e2e.mjs` (texts, `a11yProblems`), `Makefile` (`NEXT_SCREENS ?= shell,home`; the comparison)

**Interfaces:**

- Consumes: Task 1; `Shell`, `ShellView`, `Home`, `HomeView`, `Run.start`, `Toast`, `Tab` (app).
- Produces: `Ui`, `provideUi`, `useUi` (Decision 1); `setLanguage`, `t`, `tn`, `fmtNumber`, `fmtDay`,
  `fmtDuration` (Decision 5); `titleOf(title: Title, fallback: string): string`, `toastText(t: Toast): string`
  (Decision 6); `type IconName = "learn" | "words" | "stats" | "settings" | "close" | "left" | "right" | "check" | "again" | "cross" | "speaker" | "shuffle" | "bulb" | "moon" | "drill"`,
  `type IconShape = { path: string } | { circle: readonly [cx: number, cy: number, r: number] }`.
- Props: `Icon { name: IconName }` (`app.js`'s `ICON` wrapper: 24×24, stroke, `aria-hidden="true"`);
  `TabBar { tab: Tab; show: boolean }` (renders `nav.tabbar#tabbar`, its four buttons only with `show`;
  `aria-current="page"` as `tabbarHTML`; a tap calls `shell.go`, Decision 9);
  `Toast { toast: Toast | null }` (keeps the last toast's content after it hides, as `hideToast` keeps it; the
  undo button calls `run.undoKnown` / `words.undoReset` by `toast.undo`, `data-act` `undo-known`/`undo-reset`);
  `UpdateBanner { show: boolean }`; `Welcome { sets: { id: string; title: Title; count: number }[] }` (shown in
  `#modal` only when `welcome && !focus`).

- [ ] **Step 1: Write the failing tests.**
  - `tools/i18n/strings.test.ts`, `hasKey knows only the strings' own keys`: `hasKey("tab.learn")` true;
    `hasKey("toString")`, `hasKey("constructor")`, `hasKey("__proto__")` false.
  - `tools/ui/text.test.ts` (`afterEach(() => setLang("ru"))`), `toast texts as app.js writes them (toast)`:
    `{ code: "known.toast", word: "der Tag", days: 3, undo: "known" }` → `"der Tag: выучено, вернётся через 3 дня"`;
    `{ code: "card.reset.toast", word: "der Tag", undo: "reset" }` → `"der Tag: снова новое"`;
    `{ code: "peek.none", word: "ging" }`, `{ code: "set.import.sets", n: 2 }`,
    `{ code: "sets.saveFail", why: "QuotaExceededError" }` → `t(code, vars)`;
    `{ code: "level.badge", id: "a1-core:w0001", label: "5a" }` → `"a1-core:w0001 → Уровень 5a"`; one in English
    after `setLang("en")`. `titleOf({ ru: "Р", en: "E" }, "x")` gives `"Р"`, after `setLang("en")` `"E"`.
  - `tools/ui/css.test.ts`, `every moved rule of app/app.css is in src/` with `MOVED` covering 4–592 (tokens,
    base, shell, the generic pieces with toast and banner), 1677–1689 (the title's media block, reduced motion),
    2124–2159 (welcome) and the rules of 593–779 that `Home` or `base.css` take (Decision 7: `.kpis`, `.segbar`,
    `.legend`, `.done-card` and the other classes of more than one screen go to `base.css`; the done screen's own
    rules join in Task 3).
- [ ] **Step 2: Run them.** `node --import ./tools/ts-register.mjs --test tools/i18n/strings.test.ts tools/ui/*.test.ts`.
  Expected: fail (`hasKey("toString")` is true; no `src/ui/text.ts`; no `src/styles/`).
- [ ] **Step 3: Implement** the files above. `App` is Decision 2, 5 and 9: `provideUi`, the shell subscription,
  `body.focus`, the title from `tab` (`sets.title`, `drills.title`, else `tab.<tab>`), the view by state (Home for
  `learn`; nothing yet for the other tabs and for a run), the welcome window, the toast, the banner
  (`shell.applyUpdate`), `#peek` empty, the document listeners. `Home` ports `viewHome` (`app.js` 730–776):
  `.kpis`, the queue rows, the six levels, the start buttons (`run.start("learn" | "random")`), the drills button
  (`shell.go("drills")`), the sets' counts. `Welcome` ports `welcomeHTML` (1804–1814), its buttons
  `shell.welcomeOn()` / `shell.welcomeClose()`.
- [ ] **Step 4: The test's text comparison and audit.** In `tools/e2e.mjs`: the texts of Parity checks; on the next
  pass `shot()` also runs `a11yProblems()` in the page and adds each as `a11y (<shot>): …`: a `button`,
  `[role="button"]`, `a[href]`, `input` (not `hidden`), `select` or `textarea` without an accessible name
  (`aria-label`, `aria-labelledby`'s text, its own text, its labels' text, `title`); a `[data-act]` that is not a
  `button`, `a` or `[role="button"]` and not `aria-hidden="true"`; a `tabindex` above 0; an `svg` without
  `aria-hidden="true"`; no `main#view`. Write `tools/e2e_texts.mjs`. The `Makefile`'s `e2e-run` runs
  `$(NODE) tools/e2e_texts.mjs build/e2e build/e2e/next` last; `NEXT_SCREENS ?= shell,home`.
- [ ] **Step 5: Run the unit tests**, expected pass; then `make check` and the browser test. Expected: exit 0; old
  page as before; next pass `stopped before "level 0: card": next.html has no exercise yet`, `no problems` (the
  first-start checks, the service worker's first take-over without a reload, `welcome` and `home-new`); `texts:`
  with 0 differences.
- [ ] **Step 6: Commit**

```bash
git add src tools Makefile
git commit --no-gpg-sign -m "UI: the shell and home on next.html; styles as tokens, base and scoped; texts compared with the old page"
```

---

### Task 3: The exercise screen and the word levels 0–5a

**Files:**

- Create: `src/ui/screens/Exercise.svelte`, `src/ui/screens/Done.svelte`
- Create: `src/ui/exercises/Card.svelte`, `Choice.svelte`, `Vowels.svelte`, `Tiles.svelte`, `Gap.svelte`, `Recall.svelte`
- Create: `src/ui/parts/LevelBadge.svelte`, `WordHead.svelte`, `SpeakButton.svelte`, `Example.svelte`,
  `FormsTable.svelte`, `FeedbackSheet.svelte`, `ArticlePicker.svelte`, `AnswerField.svelte`
- Create: `src/ui/actions/keys.ts`, `src/ui/actions/focus.ts`, `src/ui/actions/viewport.ts`, `tools/ui/keys.test.ts`
- Modify: `src/ui/App.svelte` (the run, the keyboard, `watchViewport`), `src/ui/text.ts` (+ tests), `tools/ui/css.test.ts`
  (`MOVED` + 780–1100, 1190–1337, 1821–1945, the tappable words of 2055–2123 and the done screen's rules of
  593–779; the art and drill rules wait for Task 5, the sittings' for Task 4, the peek's for Task 6),
  `tools/e2e.mjs` (two checks), `Makefile` (`NEXT_SCREENS ?= shell,home,exercise`)

**Interfaces:**

- Consumes: Task 2; `Run`, `RunView`, `Exercise`, `Feedback`, `Sheet`, `Badge`, `DoneView`, `Sentence`, `At`
  (app); `F.sentenceTokens`, `X.parseSentence`, `X.withArticle`, `X.pluralText`, `X.judgeBlanks`, `F.formsTable`,
  `F.isFormsWord` (domain).
- Produces: Decision 10's `KeyPress`, `KeyCommand`, `keyCommand`, `applyKey`; `focusAnswer`, `watchViewport`
  (Decision 9); `noteText(n: NoteCode): string`, `badgeText(b: Badge): string`, `sheetHeadText(h: SheetHead): string`,
  `sheetNoteText(n: SheetNote): string`.
- Props: exercises `{ view: RunView }`; `Done { view: RunView }` (`view.doneView`);
  `LevelBadge { badge: Badge }`; `WordHead { word: Word; big?: boolean; reg?: boolean; voice: boolean }`
  (`wordHead`); `SpeakButton { text: string; cls?: string }` (`shell.speak`, drawn by the parent only with
  `ShellView.voice`); `Example { wordId: string; sentence: Sentence; cls: string; hints: ReadonlySet<string>; knows: (word: string, at: At) => boolean; gap?: Snippet<[mark: string, i: number]> }`
  (`sentenceHTML`, `tapWord`, `hintParts`, `sentenceBlock`; the bulb calls `run.hint(key)`, a word
  `peek.open(word, at)`; Decision 13 for `.tw`); `FormsTable { word: Word; results?: Partial<Record<Slot, { ok: boolean; given: string | null }>> | null; need?: Slot | null; only?: readonly Slot[] | null }`
  (`tableOf`, `formsTableHTML`, `partsHTML`); `FeedbackSheet { view: RunView }` (`feedbackHTML`, `#fb-next`
  → `run.next()`); `ArticlePicker { view: RunView }` (`run.article`); `AnswerField { view: RunView; submit: (text: string) => string | null }`
  (the `data-form="typed"` form with `#answer`, Decision 9).

- [ ] **Step 1: Write `tools/ui/keys.test.ts`**, over run views from `tools/app/harness.ts`
  (`app.debug.setLevel` + `run.start("learn")`, or a drill), each named after `app.js`'s branch:
  - `Escape closes the peek, and nothing else works while it is open (keydown)`.
  - `Enter on a sitting's shown slot goes on, not from a button or field (keydown)`: `{ kind: "sitNext" }`, prevent.
  - `level 2: a vowel of the options fills, Backspace clears, Enter checks, not from a field (keydown)`: `"A"`
    lower-cased; a letter not among the options → `null`.
  - `forms choice: 1–9 pick, a digit beyond the options does nothing (keydown)`.
  - `Enter goes on from the sheet, not from a button (keydown)`: `{ kind: "next" }`, prevent.
  - `Enter on the card goes on (keydown)`; `level 1: 1 and 2 pick (keydown)`; `the article exercise: 1, 2, 3 are der,
    die, das (keydown)`.
  - `a modifier key, or no run, does nothing (keydown)`.
  - `applyKey calls the run's command`: `vowel` fills `ex.vowels.filled` as `run.vowel` does.
- [ ] **Step 2: Add to `tools/ui/text.test.ts`**: `the badge, the notes and the sheet as app.js writes them (badge,
  feedbackHTML)`: `{ kind: "level", random: false, n: "5a", name: "5a" }` → `badge`'s text for 5a; RANDOM; the
  article exercise; each `SheetNote` (`{ code: "fb.completed", days: 1 }` → `"Слово выучено: вернётся через 1
  день."`); each note code → `t(code)`.
- [ ] **Step 3: Run them**, expected fail; implement `keys.ts` and the text helpers; run, expected pass.
- [ ] **Step 4: The screens.** Port `viewExercise` (`app.js` 869–1045) for screens `0 1 2 3 4 5 5a` with `badge`,
  `prompt`, `articlePicker`, `charBoxes` (808–868), `feedbackHTML` (1046–1084), `viewDone` and `runTop` (777–807),
  the close button (`run.close()`), "I know this" (`run.knowNow()`, `canKnow`), "?" (`run.dontKnow()`), the done
  screen's buttons (`run.start`, `run.setOn`, `run.openSets()` then `#sets`, `shell.go("drills")`). Decision 4 for
  every read of `view.ex`; Decision 9 for fields, focus and scroll. `App` draws `Exercise` while `focus`, handles
  `keydown` through `keyCommand`/`applyKey` (with `e.preventDefault()` when `prevent`), and installs
  `watchViewport`.
- [ ] **Step 5: Two checks** in the level 5a section of `tools/e2e.mjs`, after `asks for the article before
  checking`: `… and keeps what was typed` (`#answer`'s value is `"Straße"`); after the article is picked, before
  the value is replaced: `picking the article keeps what was typed`.
- [ ] **Step 6: Check.** CSS moved (Decision 7), `NEXT_SCREENS` as above, `make check`, the browser test.
  Expected: exit 0; next pass `stopped before "done for today, RANDOM": next.html has no forms yet`, `no problems`
  (levels 0–5a, the toast's undo, the review, "don't know"); `texts:` 0 differences.
- [ ] **Step 7: Commit**

```bash
git add src tools Makefile
git commit --no-gpg-sign -m "UI: the exercise screen with the word levels, the feedback sheet, the done screen and the keyboard"
```

---

### Task 4: The verbs' exercises: forms choice, forms typing, the sentence with gaps, the sitting

**Files:**

- Create: `src/ui/exercises/FormsChoice.svelte`, `FormsTyping.svelte`, `FormsGap.svelte`; `src/ui/parts/SitBar.svelte`
- Modify: `src/ui/screens/Exercise.svelte`, `src/ui/parts/FeedbackSheet.svelte` (the sitting's sheet),
  `src/ui/text.ts` (+ tests), `tools/ui/css.test.ts` (`MOVED` + 1946–2054), `tools/e2e.mjs` (one check),
  `Makefile` (`+forms`)

**Interfaces:**

- Consumes: Task 3; `run.fchoose`, `submitSlot`, `submitGaps`, `sitNext`, `formsHint`; `Sitting`, `Verdict`.
- Props: `FormsChoice`, `FormsTyping`, `FormsGap { view: RunView }`; `SitBar { view: RunView }` (`sitBar`).
  `FormsTyping` uses `AnswerField` with `run.submitSlot`; `FormsGap` keeps its gap values in local state, sends
  `submitGaps(values, focused index)` on Enter and applies its result (Decision 9); its bulb is
  `formsHintBlock` (`app.js` 653–686) over `view.ex.hintStage`, calling `run.formsHint()`.

- [ ] **Step 1: Add to `tools/ui/text.test.ts`**: `the sitting's sheet and the slot prompt as app.js writes them
  (sittingFeedbackHTML, slotPrompt)`, with the exact Russian strings of each head and note.
- [ ] **Step 2: Run**, expected fail; implement the helpers; run, expected pass.
- [ ] **Step 3: The screens.** Port the `fc`, `ft`, `fs` cases of `viewExercise`, `sitBar`, `slotPrompt`
  (824–842), `sittingFeedbackHTML` (1085–1110), `growGap` (2562–2566). Decision 4: the sitting's chips and the
  results table read `view.ex.sit.results` and `view.sheet` in markup.
- [ ] **Step 4: One check** in the verbs section of `tools/e2e.mjs`, after `Enter in the first gap moves on`:
  `… and the first gap keeps what was typed` (`.gap-in[data-i='0']`'s value is `ex.targets[0]`).
- [ ] **Step 5: Check.** `make check`, the browser test. Expected: exit 0; next pass `stopped before "drills":
  next.html has no drills yet` (RANDOM ran, a verb's sentence or level 5/5a); `texts:` 0 differences.
- [ ] **Step 6: Commit**

```bash
git add src tools Makefile
git commit --no-gpg-sign -m "UI: the verbs' exercises and the sitting"
```

---

### Task 5: Drills and the article exercise

**Files:**

- Create: `src/ui/screens/Drills.svelte`, `src/ui/exercises/Article.svelte`
- Modify: `src/ui/App.svelte` (the `drills` tab), `src/ui/screens/Exercise.svelte` (the drill's tap layer, the
  quiet right answer), `tools/ui/css.test.ts` (`MOVED` + 1101–1189, 2169–2188 and the drill rules left in
  780–1100), `Makefile` (`+drills`)

**Interfaces:**

- Consumes: Tasks 3–4; `Home.drills` (`DrillsView`), `run.startDrill`, `run.artAnswer`.
- Props: `Article { view: RunView }`. The tap layer `.drill-tap` (`data-act="next"`, `aria-hidden="true"`) shows
  while `view.fb?.quiet` and calls `run.next()`.

- [ ] **Step 1: The screens.** Port `viewDrills` (1569–1582: `.drill-topic[data-topic]`, disabled below the
  minimum, `run.startDrill(id)`), the `art` case of `viewExercise`, the drill's badge, and the right answer in
  place (`#answer.ok`, the chosen article marked).
- [ ] **Step 2: Check.** `make check`, the browser test. Expected: exit 0; next pass
  `stopped before "words": next.html has no words yet`, `no problems` (the drills section ran; its dark shots are
  skipped until settings); `texts:` 0 differences.
- [ ] **Step 3: Commit**

```bash
git add src tools Makefile
git commit --no-gpg-sign -m "UI: drills and the article exercise"
```

---

### Task 6: Words: the list, the word's card, the swipe and a tapped word

**Files:**

- Create: `src/ui/screens/Words.svelte`, `src/ui/screens/WordCard.svelte`
- Create: `src/ui/parts/Dots.svelte`, `FreqBar.svelte`, `PeekSheet.svelte`
- Create: `src/ui/actions/swipe.ts`, `src/ui/actions/swipeRows.ts`, `src/ui/actions/debounce.ts`
- Create: `tools/ui/swipe.test.ts`, `tools/ui/debounce.test.ts`
- Modify: `src/ui/App.svelte` (the `words` tab, `#peek`), `src/ui/text.ts` (+ tests), `tools/ui/css.test.ts`
  (`MOVED` + 1338–1543 and the peek's rules of 2055–2123), `tools/e2e.mjs` (one check), `Makefile` (`+words`)

**Interfaces:**

- Consumes: Tasks 2–5; `Words`, `WordsView`, `WordRow`, `WordCard`, `Status`, `Dots`, `Peek`, `PeekView`;
  `app.debug.level`, `app.debug.tryArt`.
- Produces: Decisions 11 and 12; `statusText(s: Status): string`, `posText(pos: string): string`.
- Props: `WordCard { card: WordCard }` (the app's type imported as `WordCard as CardView`); `Dots { dots: Dots }`;
  `FreqBar { f: number | null | undefined; wide?: boolean }`; `PeekSheet { peek: PeekView }` (`renderPeek`,
  `peekWordHTML`; `peek.close()`; focus as Decision 9).

- [ ] **Step 1: Write `tools/ui/swipe.test.ts`** (values from `app.js` 1347–1511 and IMPLEMENTATION):
  - `a swipe starts past 10 px sideways, more sideways than up or down (pointermove)`: `swipeStart(10, 0)` `"wait"`,
    `(5, 8)` `"wait"`, `(11, 0)` `"swipe"`, `(12, 10)` `"swipe"`, `(11, 11)` `"scroll"`, `(3, 11)` `"scroll"`.
  - `the row follows the finger within its width; a new word does not move right (pointermove)`:
    `swipeOffset(0, -500, 390, true)` `-390`; `swipeOffset(0, 40, 390, false)` `0`; `swipeOffset(-96, 20, 390, true)` `-76`.
  - `letting go: past half acts, past 96 stays open at 96, else closes; a cancel never acts (swipeEnd)`:
    `swipeEnd(-196, 390, false)` act know; `(196, …)` act reset; `(-120, …)` open `-96`; `(-95, …)` close;
    `(-300, 390, true)` open `-96`.
  - `a button grows with the offset, fades in over 96 px, fills past half, takes the focus once open (swipeTo)`:
    `buttonState(48, 390)` `{ width: 48, fade: 0.5, full: false, focusable: false }`; `(96, 390)` focusable;
    `(200, 390)` full.
- [ ] **Step 2: Write `tools/ui/debounce.test.ts`** (`mock.timers`): `a call waits 150 ms; a new call starts the wait
  again`; `flush sends a waiting value at once, and then nothing`; `flush with nothing waiting does nothing`;
  `cancel drops the waiting value`.
- [ ] **Step 3: Add to `tools/ui/text.test.ts`**: `a word's status as app.js writes it (statusText)`: new; resting
  mastered and learned with the day (`fmtDay(due, { day: "numeric", month: "long" })`); learning at a level;
  learned and back in learning. `posText("noun")` the string, `posText("xyz")` `"xyz"`.
- [ ] **Step 4: Run**, expected fail; implement `swipe.ts`, `debounce.ts`, the helpers; run, expected pass.
- [ ] **Step 5: The screens.** Port `viewWords`, `renderWordList`, the search input (1311–1345, 2567–2577),
  `viewWordCard` (1518–1568) with `dotsHTML`, `freqBar`, the examples (each with its speak button, `Example`),
  "I know this" / "Learn again" (`words.markKnown`, `words.relearn`), `close-word`, the debug buttons
  (`app.debug.level(id, s)`, `app.debug.tryArt(id)`), the swipe (Decision 11), `renderPeek` (Decision 12 for
  every Words command). `App` draws `PeekSheet` in `#peek` while `peek.state` is not null.
- [ ] **Step 6: One check** at the start of the words section of `tools/e2e.mjs`: put `"sehens"` into
  `#word-search` with an `input` event and click the filter `all` at once (no wait): `a filter tapped right after
  typing keeps the search` (the list's rows are those of `"sehens"`); then empty the search as the section expects.
- [ ] **Step 7: Check.** `make check`, the browser test. Expected: exit 0; next pass
  `stopped before "statistics": next.html has no stats yet`, `no problems` (the word page of "I know this", words,
  swiping, the article exercise); `texts:` 0 differences.
- [ ] **Step 8: Commit**

```bash
git add src tools Makefile
git commit --no-gpg-sign -m "UI: the word list and card, the swipe, the search's debounce and the card of a tapped word"
```

---

### Task 7: Statistics

**Files:**

- Create: `src/ui/screens/Stats.svelte`, `src/ui/parts/StackBar.svelte`
- Modify: `src/ui/App.svelte` (the `stats` tab), `tools/ui/css.test.ts` (`MOVED` + 1544–1676 without `.debug`,
  which is Settings'), `Makefile` (`+stats`)

**Interfaces:**

- Consumes: `Statistics`, `StatsView`, `Counts` (app); `fmtDuration`, `fmtDay`, `fmtNumber` (Decision 5).
- Props: `StackBar { counts: Counts; legend?: boolean }` (`stackBar`, 1583–1594).

- [ ] **Step 1: The screen.** Port `viewStats` (1595–1687): today with accuracy, the totals by set, streaks, total
  time, the calendar (`#cal-scroll`, `.cal [data-act="cal"]` → `stats.select(day)`, `#cal-sel`), words by level;
  the calendar's scroll as Decision 9.
- [ ] **Step 2: Check.** `make check`, the browser test. Expected: exit 0; next pass
  `stopped before "word sets": next.html has no settings, sets yet`; `texts:` 0 differences.
- [ ] **Step 3: Commit**

```bash
git add src tools Makefile
git commit --no-gpg-sign -m "UI: the statistics"
```

---

### Task 8: Settings

**Files:**

- Create: `src/ui/screens/Settings.svelte`, `src/ui/parts/SwitchRow.svelte`, `src/ui/parts/Confirm.svelte`,
  `src/ui/actions/files.ts`
- Modify: `src/ui/App.svelte` (the `settings` tab), `tools/ui/css.test.ts` (`MOVED` + Settings' rules, `.debug`
  among them), `tools/e2e.mjs` (one check), `Makefile` (`+settings`)

**Interfaces:**

- Consumes: `SettingsScreen`, `SettingsView` (app); `app.debug` (`shiftDays`, `restAll`, `fakeHistory`); the
  version from `useUi()`.
- Produces: `saveExport(file: { name: string; json: string }): Promise<void>` (`app.js`'s `export`: share the file
  when the browser can, an `AbortError` ends it, else download through an object URL removed after 1500 ms).
- Props: `SwitchRow { id: string; label: string; note?: string; on: boolean; disabled?: boolean; onchange: (on: boolean) => void }`
  plus rest attributes (`data-set`, `data-group`) (`switchRow`); `Confirm { text: string; yesAct: string; yesLabel: string; onyes: () => void; oncancel: () => void }`
  (`confirmBox`, `data-act="confirm-cancel"`).

- [ ] **Step 1: The screen.** Port `viewSettings` (1688–1754): the sets that are on and the button to Sets
  (`shell.go("sets")`), the switches (`setArticles`, `setAutoplay`), the target (`setRetention`,
  `aria-pressed`), language (`setLang`), theme (`setTheme`), export (`exportFile()` → `saveExport`), import (the
  hidden `#import-file`, `file.text()` → `importBackup`, then Decision 9's scroll), reset (`askReset`, `Confirm`,
  `reset`), About with `about.version` and the version, and with `?debug` the debug section (`debug-day`,
  `debug-rest`, `debug-history`).
- [ ] **Step 2: One check** in the section "settings: export, reset, import" of `tools/e2e.mjs`, right after the
  click on `set-lang` `en`: `the language changes at once` (`.tabbar`'s text includes `STR.en["tab.learn"]`, no
  reload).
- [ ] **Step 3: Check.** `make check`, the browser test. Expected: exit 0; next pass
  `stopped before "word sets": next.html has no sets yet`, `no problems`, and the dark shots of the drills,
  swiping and article sections are now taken; `texts:` 0 differences.
- [ ] **Step 4: Commit**

```bash
git add src tools Makefile
git commit --no-gpg-sign -m "UI: settings, export and import, the reactive language"
```

---

### Task 9: Sets, and the full run on next.html

**Files:**

- Create: `src/ui/screens/Sets.svelte`
- Modify: `src/ui/App.svelte` (the `sets` tab), `src/ui/text.ts` (+ tests), `tools/ui/css.test.ts` (`MOVED` +
  1691–1820, 2160–2168), `tools/e2e.mjs` (one check), `Makefile` (`+sets`)

**Interfaces:**

- Consumes: `SetsScreen`, `SetsView`, `SetBlock`, `Source`, `SetsMessage` (app); `PickedFile` (a `File` is one).
- Produces: `learnedOf(c: Counts): string`, `sourceText(s: Source): string`, `problemText(p: Problem): string`,
  `changesText(d: SetDiff): string | null`, `setsMessageText(m: SetsMessage): { text: string; list: string[] }`.

- [ ] **Step 1: Add to `tools/ui/text.test.ts`** (expected strings from `app.js` 1755–1762, 1979–2036 and the
  `setsMessage` call sites):
  - `what changed in a set (changesText)`: `{ same: true }` → `null`; added 2, removed 1 → `"+2 слова, −1 слово"`;
    nothing counted → `t("sets.change.other")`.
  - `where a set comes from (sourceText)`: built-in; a link → `t("sets.fromLink", { host })`; a file with its name.
  - `the Sets messages (setsMessage)`: `sets.bad` with problems → the text and one `problemText` per problem;
    with `errors` → the error texts as the list; `sets.added` with words and groups; `sets.updated` with its
    changes; `sets.fetchFail` with `url` and `why`; `sets.deleted`.
  - `a set's learned words (learnedOf)`: learned + mastered of total.
- [ ] **Step 2: Run**, expected fail; implement; run, expected pass.
- [ ] **Step 3: The screen.** Port `viewSets`, `setBlock`, `presetBlocks`, `setsMsgHTML` (1764–1865): switches
  (`sets.switchSet`, `sets.switchGroup`), the link form (`data-form="set-link"`, `#set-link` with `typeLink` on
  input and `addLink` on submit, Decision 9), the file input `#set-file` (`readFile(file, expect)`), Resync,
  presets, delete with its question, replace, cancel, `#sets-msg`; the scroll of Decision 9.
- [ ] **Step 4: One check** in the word sets section of `tools/e2e.mjs`, after `#set-link` is typed: put the caret
  after the fourth character, type `x`, press Backspace: `typing in the middle of the link keeps the caret`
  (`selectionStart` is 4, the value unchanged).
- [ ] **Step 5: Check.** `make check`, the browser test. Expected: exit 0; next pass with no stop line,
  `no problems`, `146 screenshots in build/e2e/next`; `texts:` 0 differences.
- [ ] **Step 6: Commit**

```bash
git add src tools Makefile
git commit --no-gpg-sign -m "UI: the Sets screen; the browser test passes in full on next.html"
```

---

### Task 10: Every rule moved, three clean runs, the notes

**Files:**

- Modify: `tools/ui/css.test.ts` (`MOVED = [[1, 2188]]`), `Makefile` (`NEXT_SCREENS` lists every key)
- Modify (text): `AGENTS.md` (layout rows: `src/ui/`, `src/styles/`, `src/platform/updates.ts`, `tools/ui/`,
  `tools/e2e_texts.mjs`; the browser test's two passes; the "During the rewrite" paragraph names the screens),
  `docs/design/ARCHITECTURE.md` (phase 5: "Done: …", one paragraph as phases 2–4 have),
  `docs/design/IMPLEMENTATION.md` ("The screens": where the new page differs from `app.js`: `.tw` as
  `role="button"`, the typed fields not driven by the view, the service worker's navigation, new `a11y.*` keys if
  any), `docs/design/DESIGN.md` (section 9, Modules: one line for `src/ui/`)

- [ ] **Step 1: The CSS test over the whole file.** Run it; expected pass (any block it reports is moved, or
  named in the commit message when `app.js` never draws its element).
- [ ] **Step 2: Three runs.** The browser test three times in a row. Expected: each with both passes `no problems`,
  `146 screenshots` each, `texts:` 0 differences; `git diff <start of the phase> -- app/js/app.js app/index.html app/app.css src/app src/data src/domain`
  prints nothing.
- [ ] **Step 3: The notes** in the files listed.
- [ ] **Step 4: `make check`**, expected exit 0, then commit

```bash
git add tools/ui/css.test.ts Makefile AGENTS.md docs/design
git commit --no-gpg-sign -m "UI: every rule of app.css in place; the browser test passes on both pages; notes"
```
