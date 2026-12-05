# Phase 6: Parity, Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Prove that `next.html` is the app of `main`: its screenshots match `main`'s (pixel by pixel where nothing
is drawn at random, by layout where an exercise draws), its service worker installs, starts offline, updates and
routes as `main`'s does, its `?debug` helpers do what `main`'s do, it copes with a browser without IndexedDB as
`main` does, and the owner has tried it on the phone. Then the browser test runs against `next.html` alone.

**Architecture:** `main` is built, unchanged, from a detached git worktree into `build/main/deu-trainer`. The
branch's own browser test (`tools/e2e.mjs`) runs twice: once against `main`'s build (the reference run) and once
against `next.html` of the branch's build. Both runs get the same frozen `Date`, the same seeded `Math.random` and
the same time zone, injected by the test before any page script (Puppeteer `evaluateOnNewDocument`). Each run writes
its screenshots and, per screenshot, the visible text and the boxes of the elements, plus its failed checks and the
`da1` dumps. `tools/e2e_parity.mjs` compares the two runs and writes a report; every difference is fixed, or
accepted with a reason in `ACCEPTED` (`tools/parity.ts`), or listed for the owner. New sections of the test cover
the service worker's update, the `?debug` helpers and a browser without IndexedDB, on both runs.

**Tech Stack:** Puppeteer (`puppeteer-core`, `tools/e2e.mjs`), headless Chrome for decoding and comparing PNGs (no
new dependency), `node:test` through `tools/ts-register.mjs`, git worktree, the Svelte 5 / TypeScript app of phase 5.

**Spec:** `docs/design/ARCHITECTURE.md` ("Compatibility with `main`", "Phases" items 5–7), `AGENTS.md` (layout,
commands, rules: branch builds under `build/`, never `dist/`; ports), `docs/design/IMPLEMENTATION.md` ("The app
layer", "The screens": the accepted deviations from `app.js`). Format and house style follow
`docs/design/plans/2026-12-05-phase-5-screens.md`.

## Decisions

Stated once here; tasks refer to them by number. Decisions 1–9 are the lead's; 10–15 fill in what they leave open.

1. **`main` is built from a worktree, unchanged.** `make main-app` removes any leftover `build/main-src` (`git
   worktree remove --force`, `rm -rf`, `git worktree prune`), runs `git worktree add --detach build/main-src
   $(MAIN_REF)` (`MAIN_REF ?= main`), builds it with `main`'s own build (`cd build/main-src && $(PYTHON)
   tools/build_app.py $(abspath build/main)/deu-trainer`, after `rm -rf build/main`), and removes the worktree
   again whether the build passed or not (the recipe keeps the build's exit status). `build/` is git-ignored and
   the worktree is gone before any lint runs, so nothing scans it. `main` needs no Vite and no `npm`: its build is
   Python plus `node tools/check_sets.mjs`. Today `main` is `3c79001` (the merge base): `main` got no features
   during the rewrite, and the report names the commit it compared with (`git rev-parse $(MAIN_REF)`).

2. **One frozen clock, one seeded `Math.random`, one time zone, on every page the test opens.**
   - `Date` is frozen: `new Date()` and `Date.now()` give `E2E_NOW` (default `2026-11-28T10:00:00+01:00`, a
     Saturday morning in Berlin); `new Date(x)`, `Date.parse` and `Date.UTC` are untouched. The injected script
     replaces `window.Date` by a subclass, so `instanceof Date` still holds.
   - `performance.now()` is **not** touched: both apps use it only for intervals that are never shown (the
     swipe's quiet time), and freezing it would swallow every click after a swipe.
   - `?debug`'s day shift is not the pin: it is app state (`da1:debug:shift`), starts at 0 in every fresh profile
     and is moved by `da1.shiftDays` at the same points of the script on both runs.
   - `Math.random` is mulberry32 seeded with `E2E_SEED` (default `1`); every new document starts the sequence again
     from the seed, so both runs draw the same numbers at the same reload points. The app layer takes its draws in
     `app.js`'s order (phase 4), so most exercise screens are expected to be identical, not only alike.
   - `page.emulateTimezone(E2E_TZ)` (default `Europe/Berlin`) on every page, so "today" is the same local day.
   - No code in `app.js` or `src/` formats the current time with a zero-argument `Intl` call (checked: none), so
     the frozen `Date` is the only clock either page reads.
   - The stored-progress fixtures become deterministic with it: `tools/fixtures/progress-v2.json` has days up to
     2026-11-26 and `t` stamps of 2026-11-23/24, `backup-v2.json` days up to 2026-11-27. With "today" fixed at
     2026-11-28 their due words are due, their days are the same number of days ago and the calendar starts on
     the same weekday in every run; before, real time made them drift. Time spent (`days[d].ms`) counts 0 in a
     frozen clock on both pages; `fakeHistory` gives the statistics their times.
   - The frozen clock is on in every run, CI's too: one mode of the test, and a run that is the same every day.
3. **Pixels where nothing is drawn, layout where an exercise draws.** For each screenshot (paired by its key
   `name#k`, as `texts.json` keys it, so that a shot more or less in one run moves no other pair; the files
   `NN-name.png` give the images):
   - **Pixels** when the two runs' visible texts are equal, or the shot has no recorded text (the two screenshots
     of `freshProfile` pages): every pixel equal, after both images have the mask rectangles of both runs filled
     (Decision 12). This covers home, the word list, the word card, statistics, settings, sets, the welcome window,
     the drills list and the done screen always (their texts never come from a draw), and every exercise shot
     whose draws came out the same.
   - **Layout** only when the texts differ and the shot is one of `RANDOM_SHOTS` (as in `tools/e2e_texts.mjs`) or
     its texts are equal after the text masks (`MASKS`: "I know this"' rest days, a drill topic's wrong count).
     Layout is **the boxes of the elements**: at each shot the page records every visible element of `body`
     (outside `svg`, `script`, `style`, `noscript`) in document order as `{ key, text, x, y, w, h }`: `key` is
     `tag#id.class.class[data-act="…"]`, `text` its trimmed `textContent` (80 characters), the box in page
     coordinates rounded to whole pixels. Two layouts are the same when they have the same keys in the same order
     (Svelte's `svelte-…` scoping classes dropped) and each pair has `y` and `h` within 1 px, and `x` and `w`
     within 1 px unless the two texts differ. Why boxes and not a mask of the text regions: phase 5 kept every
     element, class, id and `data-act` of `app.js` in the same order (its Decision 8), so the element list is a
     stable key on both pages; boxes measure exactly what layout means (where things sit, how big they are) and
     not the glyphs; a text mask has no stable shape when another word is drawn, and it would blank the options
     and tiles where an exercise screen's differences would be. A different word may make a box wider or move
     what follows on its line, never move anything up or down unless it wraps: that is a difference.
   - A text difference in a shot outside `RANDOM_SHOTS` is reported as a difference of its own, and the shot is
     still compared by pixels.
4. **Where differences go.** `tools/e2e_parity.mjs` writes `build/parity/report.md` (not committed): every
   difference with its shot, kind, detail and a side-by-side image under `build/parity/diff/`, in three lists:
   open, for the owner, accepted. A difference is accepted only by an entry of `ACCEPTED` in `tools/parity.ts`,
   `{ kind, key: RegExp, why, by }`, where `by` is `IMPLEMENTATION: <section>, "<first words of the bullet>"`
   (a deviation already recorded, which needs nobody), or `owner: pending`, or `owner: <date>`. Entries with
   `owner: pending` make up the report's list for the owner: the lead shows it (with the images) to the owner.
   An answer "accept" becomes `owner: <date>` plus a bullet in IMPLEMENTATION.md, "The screens"; "no" becomes a
   fix. The tool exits 1 while a difference is open or an entry of `ACCEPTED` matches nothing (stale).
5. **The browser test points at `next.html` alone (Task 8).** `make e2e-run` (and so CI, without a workflow
   change) runs one pass, `next.html`, into `build/e2e/`. The old-page pass, `NEXT_SCREENS`, the needs of
   `section()`, the `has("words")` guard, `pickTheme`'s guard and the last section ("the page of the new
   interface", whose checks moved to Tasks 5 and 6) go. `tools/e2e_texts.mjs` goes too: its text comparison is part
   of `make parity`, now between `main` and `next.html`. Nothing tests the branch's own `index.html` after that: it
   is `app.js` over the moved modules, phase 7 deletes it, and the reference run tests `main`'s `app.js` itself.
   `make parity` stays an opt-in local target, not CI (it needs `main` checked out and two full runs); every task
   from Task 2 runs it. After phase 7 makes `next.html` the index it still compares `main` with the new index until
   the merge, when `main` becomes the new app and the target goes.
6. **The service worker (Task 5)**, on both runs, in a last section (the update changes the version for whatever
   follows): the install (exactly one cache, `da1-<VERSION>`, holding every URL of `sw.js`'s `ASSETS`), the offline
   start (kept from "persistence and offline"), navigation under the service worker online and offline, and the
   update: the test server answers `sw.js` and `js/version.js` with the version `VERSION-2` once `served.bump` is
   set, the app's foreground check finds it, the banner shows, its button reloads into the new version (new cache,
   `about.version` shows `VERSION-2`, the progress unchanged). On the next run `/deu-trainer/` and `index.html` are
   the branch's old page (until phase 7) and `next.html` and `next` the new one; the reference run has no
   `next.html` and checks the first two.
7. **`?debug` (Task 6).** `main`'s `window.da1` has 21 members: `state`, `words`, `conj`, `peek`, `lookup`,
   `examples`, `current`, `today`, `setLevel`, `again`, `updateChecks`, `exportData`, `sets`, `order`, `allLoaded`,
   `byId`, `shiftDays`, `restAll`, `translations`, `setTranslations`, `fakeHistory`. Today the test compares
   `state`, `order`, `sets`, `today`, `lookup("ist")`, `byId`, the length of `words()`, the count of `examples()`,
   and the effects of `setLevel`, `again`, `shiftDays`, `restAll`, `exportData`, `updateChecks`. Task 6 dumps every
   reading helper in full after each writing helper, on both runs, into `da1.json`, which `make parity` compares
   key by key; with the frozen clock `exportData().exported` is equal, not "within an hour". `next.html` has two
   more, `level` and `tryArt` (the word card's debug buttons, which `main` has as buttons only): accepted with a
   bullet in IMPLEMENTATION.md, "The app layer".
8. **IndexedDB (Task 7)**, set before load, on both runs, three ways: missing (`window.indexedDB` is `undefined`),
   blocked (reading it throws a `SecurityError`, as a private window may), and `indexedDB.open` throwing. As
   ARCHITECTURE says and as `main`'s `dbAvailable`/`loadAddedSets` do: added sets are `[]` in all three; the Sets
   screen shows `sets.noDb` and adding a set answers `sets.noDb` when missing or blocked; when only `open` throws
   the note is absent (the browser has IndexedDB) and adding a set answers `sets.saveFail`. Learning works in all
   three.
9. **The phone (Task 10)** is the owner's check on a build of the branch, `build/phone/deu-trainer`, served by
   `tools/serve.py` (no-cache headers) on the laptop's LAN address, port **8795** (never 8788, 8789 or 8790), as a
   transient user unit `deu-trainer-phone` so the lead stops it with `systemctl --user stop deu-trainer-phone`. The
   owner opens `http://<lan address>:8795/deu-trainer/next.html`. Its storage is that address's, so the progress of
   the real app on the phone is never touched. Plain HTTP on a LAN address is no secure context: no service worker
   there (`tools/serve.py` says so), so install, offline and the update cannot be tried on the phone that way (the
   browser test proves them); see Open questions. No step touches `dist/`, artsiomkaval.com, `wrangler.jsonc`,
   `tools/deploy/` or `.github/workflows/`.
10. **Phase-5 leftovers** are the lead's Task 3, filled in after the phase-5 final review. It comes before Task 4 so
    the comparison sees the finished screens.
11. **The reference run.** `E2E_REF=1` marks the run against `main`'s build: its page is the folder (`""`), the
    accessibility audit is off (as on the old page today), checks of the new page only (`next.html`'s navigation
    under the service worker, the last section until Task 8, Words' send of a waiting swipe at the press of a tap
    elsewhere, which `app.js` does not do: IMPLEMENTATION.md, "The screens") are skipped, and a failed check does not fail the
    exit status: every problem goes to `problems.json` as on any run, and `make parity` reports each problem that
    one run has and the other has not as a difference of kind `check`. A crash still fails it.
12. **Masks.** The test reads `VERSION` from `<web>/deu-trainer/js/version.js` at start. At each shot it records
    the rectangles of the elements whose own text contains `VERSION` (the About line of Settings, also after the
    update's `VERSION-2`); both builds' versions are 10 hex characters, so only the glyphs differ. No other pixel
    mask: anything else that differs is a difference. The version is also masked in the texts, only the run's own
    `VERSION` string (which `layout.json` records with each shot) and only on shots where that run recorded a version
    mask.
13. **Still screenshots in `make parity`.** `E2E_STILL=1` emulates `prefers-reduced-motion: reduce` (the app's own
    block then turns transitions and animations off) and hides the caret (`caret-color: transparent` on every
    element, added by the injected script). A shot 250 ms after a tap can catch a fade or a slide mid-way, and the
    caret blinks: both make pixel differences that are timing, not parity. The transitions themselves are rules
    moved byte for byte (`tools/ui/css.test.ts`). Under `E2E_STILL` Chrome also runs with `--disable-partial-raster`,
    which changes how frames are rastered, not what is compared, and applies equally to both runs. CI's
    `make e2e-run` runs without it.
14. **Determinism is proven before any comparison counts:** two reference runs on `main`'s build, and two runs of
    `next.html`, give byte-identical screenshots and identical `texts.json`, `layout.json` and `problems.json`
    (Task 1), and `e2e_parity.mjs` finds 0 differences between two runs of the same build (Task 2). A shot that
    differs between two runs of one build is a test problem (a wait on a sleep instead of a condition): the test
    is fixed, never masked.
15. **Fixes.** A difference of the new page is fixed in `src/ui/`, `src/styles/`, `src/main.ts` or `app/next.html`.
    A fix in `src/app/`, `src/data/` or `src/domain/` is allowed only for a parity difference, comes with a unit test
    that pins `main`'s behaviour, and is named to the lead in the task's report. `app/js/app.js`, `app/index.html`,
    `app/app.css` and `main` never change; a difference only they could remove goes to the owner's list.

## Global Constraints

- The app does not change except to remove a parity difference (Decision 15). No change of storage keys, stored
  shapes, the backup (format 2), the set file format, URLs, the service worker's scope or `?debug`.
- `app/js/app.js`, `app/index.html` and `app/app.css` stay unchanged; `main` is never checked out, committed to or
  pushed (the worktree is detached and removed after the build).
- No `innerHTML`, `outerHTML`, `insertAdjacentHTML` or `{@html}` in the app; Svelte 5 runes, TypeScript strict, as
  in phase 5.
- No new dependencies (PNG decoding and comparison run in headless Chrome through `puppeteer-core`).
- Builds go under `build/`: the branch's into `build/p6/`, `main`'s into `build/main/`, the runs into
  `build/parity/`, the phone's into `build/phone/`. Never `dist/`. Tests use ports 8789 and 8790; 8788 is never
  used; the phone server uses 8795.
- No step touches `dist/`, artsiomkaval.com, `wrangler.jsonc`, `tools/deploy/` or `.github/workflows/`.
- No mention of folders outside the repository in any file.
- Commits: author from the repository's git config, `git commit --no-gpg-sign`, no `Co-Authored-By` or other
  trailers, subject in the style of `git log` (`Test: …`, `Parity: …`, `UI: …`). Never push. Implementers are Opus
  agents.
- Every task ends with `make check` exit 0 and the checks below that it names.

## Parity checks (used by every task)

**Build.** `python3 tools/build_app.py build/p6/deu-trainer`.

**Browser test.** `make e2e-run WEB=build/p6`. Expected until Task 8: both passes `no problems`, `texts: <n> shots
compared, 0 differences`; from Task 8: one pass, `no problems`, `<n> screenshots in build/e2e`.

**Parity (from Task 2).** `make parity WEB=build/p6` (builds `main` first). Expected from Task 4 on: the last line
`parity: <n> shots (<p> by pixels, <l> by layout), 0 open, <a> accepted, <w> for the owner, 0 stale`, exit 0.

**Untouched.** `git diff <phase-6 start> -- app/js/app.js app/index.html app/app.css` prints nothing (the phase-6
start is the commit the lead names when handing out Task 1).

## Review Focus

1. A pixel difference that is timing, not parity (a shot mid-fade, the caret, a list still loading), so that two
   runs disagree and a real difference hides among false ones: the comparison is only trusted when the same build
   compared with itself gives 0 differences. Pinned by Task 1's byte comparison of two runs per build and Task 2's
   self-comparison.
2. An `ACCEPTED` entry or a mask wider than the difference it explains (a key pattern that matches every settings
   shot), hiding a later real difference: each accepted difference is listed by shot in the report, never
   silently, an entry that matches nothing is stale and fails the run, and the only pixel mask is the version.
   Pinned by `tools/parity.test.ts` (`judge`) in Task 2.
3. A phone that runs the installed app while a new version arrives: the banner shows, the reload lands in the new
   version with the progress as it was, and it still starts offline. Pinned by Task 5's update check (`tick`
   unchanged, `VERSION-2` shown, offline start after the update), on both runs.
4. A private window or a browser that refuses IndexedDB: the app starts, teaches and says why it cannot keep added
   sets, as `main` does. Pinned by Task 7's three profiles on both runs.
5. The learner near midnight: "today" is the local day on both pages, so a day's count and the queue's wake-up do
   not jump. Pinned by Task 6's two profiles at 23:30 and 00:30 Berlin time (`today()` is the local date on both
   runs).

---

### Task 1: Deterministic runs, and the reference run on main's build

**Files:**

- Modify: `tools/e2e.mjs` (the injected clock, `Math.random`, time zone and still mode; `prepare`, `newPage`;
  `E2E_REF`; `VERSION`; `layout.json`, `problems.json`)
- Modify: `Makefile` (`MAIN_REF`, `main-app`)

**Interfaces:**

- Produces, in `tools/e2e.mjs`: the environment `E2E_NOW` (ISO date-time, default `2026-11-28T10:00:00+01:00`),
  `E2E_SEED` (default `1`), `E2E_TZ` (default `Europe/Berlin`), `E2E_STILL` (`1`: Decision 13), `E2E_REF` (`1`:
  Decision 11); `const VERSION: string` (Decision 12); `prepare(p: Page, opts?: { now?: number }): Promise<void>`
  (viewport 390×844 mobile with touch, time zone, `evaluateOnNewDocument` of the clock and the seeded random, still
  mode; `opts.now` overrides `E2E_NOW` for one page); `newPage(opts?: { now?: number }): Promise<Page>` (a page in
  a fresh browser context, prepared, with the `pageerror` and console handlers every other page gets). The main
  `page`, `freshProfile`'s pages and the last section's pages are made by `prepare`/`newPage`.
- Produces, per run in `<out>/`: `layout.json`, `Record<string, { boxes: Box[]; masks: Rect[] }>` keyed as
  `texts.json` (`name#k`), with `Box = { key: string; text: string; x: number; y: number; w: number; h: number }`
  and `Rect = { x: number; y: number; w: number; h: number }` (Decisions 3, 12); `problems.json`, the problems as
  `string[]`.
- Produces, in the `Makefile`: `MAIN_REF ?= main`; `main-app` (phony, Decision 1).

- [ ] **Step 1: The injected document script and `prepare`.** One function passed to `evaluateOnNewDocument` with
  `{ now, seed, still }`: the frozen `Date` subclass, mulberry32 as `Math.random`, and with `still` a `<style>`
  `* { caret-color: transparent !important; }` added at `DOMContentLoaded`. `prepare` also calls
  `emulateTimezone` and, with `E2E_STILL`, `emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }])`.
  Every page of the script goes through it.
- [ ] **Step 2: The records.** `shot()` also stores, under the same key as the text, the boxes and masks of
  Decisions 3 and 12 (a page function: visible = a non-empty client rect and not `visibility: hidden`; page
  coordinates are the rect plus `scrollX`/`scrollY`). `finish()` writes `layout.json` and `problems.json`; with
  `E2E_REF` it exits 0 unless the script crashed. With `E2E_REF` the last section (`if (!PAGE)`) is skipped.
- [ ] **Step 3: `make main-app`** as Decision 1. Run it. Expected: `build/main/deu-trainer/sw.js` and
  `js/version.js` exist; `git worktree list` lists only the repository itself; `git status --short` is empty
  apart from the task's own files.
- [ ] **Step 4: The reference run, twice.**
  `E2E_REF=1 E2E_STILL=1 node --import ./tools/ts-register.mjs tools/e2e.mjs build/main build/parity/main-a 8789`,
  then the same into `build/parity/main-b`. Expected: both end with `<n> screenshots in …`, the same `n`; and
  `for f in build/parity/main-a/*.png; do cmp -s "$f" "build/parity/main-b/${f##*/}" || echo "$f"; done` prints
  nothing, `cmp` finds `texts.json`, `layout.json` and `problems.json` identical. A shot that differs is a wait to
  fix in the test (Decision 14). Every problem of the reference run is one of: a check of the new page only (then
  skipped with `E2E_REF`, named in the commit message), or a real difference of `main`, left for Task 4.
- [ ] **Step 5: The next run, twice.** Build (Parity checks), then
  `E2E_STILL=1 node --import ./tools/ts-register.mjs tools/e2e.mjs build/p6 build/parity/next-a 8789 next.html shell,home,exercise,forms,drills,words,stats,settings,sets`
  and the same into `next-b`. Expected: `no problems` both times, and the same `cmp` loop prints nothing.
- [ ] **Step 6: Check.** `make check` and the browser test (both passes with the frozen clock, without
  `E2E_STILL`). Expected: exit 0, both passes `no problems`, `texts:` 0 differences. A check that fails only under
  the frozen clock is fixed in the test (it assumed real time passing) and named in the commit message.
- [ ] **Step 7: Commit**

```bash
git add tools/e2e.mjs Makefile
git commit --no-gpg-sign -m "Test: a frozen clock and a seeded Math.random on every page; the reference run on main's build"
```

---

### Task 2: The comparison: pixels, layout, texts, checks; `make parity`

**Files:**

- Create: `tools/parity.ts` (pure), `tools/parity.test.ts`, `tools/e2e_parity.mjs` (the runner)
- Modify: `tools/e2e_texts.mjs` (imports `RANDOM_SHOTS` and `maskText` from `tools/parity.ts`), `Makefile`
  (`parity`)

**Interfaces:**

- Consumes: Task 1's `texts.json`, `layout.json`, `problems.json` and screenshots.
- Produces, in `tools/parity.ts`:
  `RANDOM_SHOTS: RegExp` and `MASKS` (moved from `tools/e2e_texts.mjs`, unchanged);
  `maskText(key: string, text: string): string`;
  `shotKeys(files: readonly string[]): Map<string, string>` (`"03-home.png"` → `"home#2"` when it is the second
  `home`);
  `type Box`, `type Rect` (Task 1);
  `layoutDiff(a: readonly Box[], b: readonly Box[]): string[]` (empty = the same layout, Decision 3; each line names
  the element and what moved);
  `method(key: string, textA: string | undefined, textB: string | undefined): "pixels" | "layout"` (Decision 3);
  `type Kind = "missing" | "pixels" | "layout" | "text" | "check" | "da1"`;
  `interface Difference { kind: Kind; key: string; detail: string; image?: string }`;
  `interface Accepted { kind: Kind; key: RegExp; why: string; by: string }`;
  `ACCEPTED: readonly Accepted[]` (empty here);
  `judge(diffs: readonly Difference[], accepted: readonly Accepted[]): { open: Difference[]; owner: [Difference, Accepted][]; accepted: [Difference, Accepted][]; stale: Accepted[] }`.
- Produces: `tools/e2e_parity.mjs <main out> <next out> <report dir>` (Decision 4), its last line
  `parity: <n> shots (<p> by pixels, <l> by layout), <o> open, <a> accepted, <w> for the owner, <s> stale`, exit 1
  when `o` or `s` is not 0; `make parity` (over `$(WEB)`, as `e2e-run`): `main-app`, then
  `E2E_REF=1 E2E_STILL=1 $(NODE) tools/e2e.mjs build/main build/parity/main $(PORT)`, then
  `E2E_STILL=1 $(NODE) tools/e2e.mjs $(WEB) build/parity/next $(PORT) next.html $(NEXT_SCREENS)`, then
  `$(NODE) tools/e2e_parity.mjs build/parity/main build/parity/next build/parity`.

- [ ] **Step 1: Write `tools/parity.test.ts`:**
  - `shotKeys numbers each name's shots in file order`: `["01-home.png", "02-level1.png", "03-home.png"]` gives
    `home#1`, `level1#1`, `home#2`; a name with dashes (`10-level0-know-toast.png`) keeps them.
  - `the same boxes are the same layout (layoutDiff)`: equal lists → `[]`; a `svelte-1abc2de` class on one side
    only → `[]`.
  - `a box 2 px lower or taller is a difference, 1 px is not (layoutDiff)`.
  - `a different text may move a box sideways, never up or down (layoutDiff)`: same text, `x` +5 → a line; other
    text, `x` +5 and `w` +20 → `[]`; other text, `h` +18 (a wrap) → a line.
  - `a missing or an extra element is a difference (layoutDiff)`: the line names the first key that differs.
  - `pixels unless a draw changed the text (method)`: equal texts → `pixels` (also for `level2#1`); no text →
    `pixels`; `level2#1` with other texts → `layout`; `home#1` with other texts → `pixels`; `level0-know-toast#1`
    whose texts differ only in the rest days → `layout`.
  - `judge sorts the differences`: an entry of the right kind and key accepts; the wrong kind does not; `by:
    "owner: pending"` goes to `owner`; an entry that matches nothing is `stale`.
  - `maskText masks what MASKS name`, with the two masks of today.
- [ ] **Step 2: Run them.** `node --import ./tools/ts-register.mjs --test tools/parity.test.ts`. Expected: fail
  (no `tools/parity.ts`).
- [ ] **Step 3: Implement `tools/parity.ts`**; `tools/e2e_texts.mjs` imports `RANDOM_SHOTS` and `maskText` from it
  (its output unchanged). Run the tests: pass.
- [ ] **Step 4: Implement `tools/e2e_parity.mjs`.** Pairs the PNGs by file name (one side only: `missing`);
  byte-identical files are equal without decoding; otherwise by `method`: `pixels` decodes both in headless Chrome
  (`CHROME` as `tools/e2e.mjs` takes it; `createImageBitmap` on an `OffscreenCanvas`), fills the union of both
  runs' mask rectangles with one colour in both, counts the differing pixels (a size difference is a difference)
  and writes `diff/<file>`: main, next, and next with differing pixels in red, side by side; `layout` runs
  `layoutDiff`. Texts: as `tools/e2e_texts.mjs` (`RANDOM_SHOTS` skipped, `maskText`), kind `text`. Checks: each
  entry of one run's `problems.json` missing from the other's, kind `check`. `da1.json` (Task 6) when either run
  has it: each key, kind `da1`, the detail at the first differing character. Writes `report.md` with the commit of
  `main` (`git rev-parse $(MAIN_REF)`, passed by the Makefile as `PARITY_MAIN`) and the three lists of Decision 4.
- [ ] **Step 5: Prove the tool on known input.**
  `node --import ./tools/ts-register.mjs tools/e2e_parity.mjs build/parity/main-a build/parity/main-b build/parity/self`
  (Task 1's runs). Expected: `0 open, 0 accepted, 0 for the owner, 0 stale`, exit 0. Then copy `main-b` to `main-c`
  and overwrite its `home-new` screenshot with the `home` screenshot that follows it: expected exactly one `pixels`
  difference on that shot, with its image, exit 1.
- [ ] **Step 6: The first comparison.** `make parity WEB=build/p6`. Expected: the run ends with the `parity:` line
  and a report; open differences are expected here (Task 4 handles them). Put the line in the commit message.
- [ ] **Step 7: Check.** `make check`, the browser test (unchanged). Expected: exit 0.
- [ ] **Step 8: Commit**

```bash
git add tools/parity.ts tools/parity.test.ts tools/e2e_parity.mjs tools/e2e_texts.mjs Makefile
git commit --no-gpg-sign -m "Test: the comparison with main, by pixels and by layout, and make parity"
```

---

### Task 3: Phase-5 leftovers

What the phase-5 reviews left open that changes what the learner sees or what the tests can catch (Decision 10).
The reference for each is `main`'s `app.js`: probe what it does, match it, and pin it with a check that fails
before the fix. A fix in `src/app/` follows Decision 15 (a unit test under `tools/app/` that pins `app.js`'s
behaviour).

**Files:**

- Modify: `src/app/run.ts`, `src/app/marks.ts`, `src/app/shell.ts` (only as the items need), `src/ui/**`,
  `tools/app/*.test.ts`, `tools/ui/*.test.ts`, `tools/e2e.mjs`, `eslint.config.js`, `tools/lint_guards.test.ts`

- [ ] **Step 1: The undo of a toast that has gone.** On `app.js` `hideToast` keeps the markup, so the hidden
  toast's undo button can still be focused and pressed from the keyboard, and it undoes; on `next.html`
  `run.undoKnown` (and the other undos) refuse once `state.toast?.undo` is gone. Match `app.js`: the undo stays
  possible until another toast replaces it or the screen goes, as on `app.js`. Unit test plus an e2e check (Tab to
  the hidden button after the toast hides, Enter: the word is back).
- [ ] **Step 2: Statistics' time.** On `next.html` the time on Statistics is drawn again at any change of the app
  (a toast going); `app.js` drew it only when it drew the screen. Match `app.js` (read the time when the screen is
  drawn, not from every change). An e2e check: the time text unchanged across a toast's end while the clock moves
  (`?debug` shift or the injected clock).
- [ ] **Step 3: A toast's undo within 200 ms of a full swipe.** On `next.html` the undo acts on the new swipe
  (the order of the swipe's flush and the undo is flipped against `app.js`). Match `app.js`'s order; an e2e check.
- [ ] **Step 4: Words: an open row and a keyboard-typed search.** An open row survives a search typed from the
  keyboard, or keeps its id after it: match what `app.js` does; an e2e check.
- [ ] **Step 5: Test gaps.** e2e checks for `flushAct`'s pointerdown and popstate paths (a waiting search or a
  full swipe's action is sent before a tap elsewhere and before the browser's back); a check that the set link
  field keeps what the learner typed and its caret across a change of the app (catches a `value={$s.link}`
  regression); e2e checks of the focus drop beyond its three cases (a tile, the exercise bar, a tab, a Stats day,
  a Settings segment, a Sets command: Enter afterwards does the keyboard action, not the button) and of the cases
  that keep it (a letter key with no blank left, a tile with every slot full); the calendar check that assumes the
  toast still shows 2 s later waits on a condition instead, and the foreground check's `sleep(100)` becomes a
  `waitForFunction`. `FormsGap.svelte:49` drops the focus on a quiet `fb` too, unlike `AnswerField`: make them agree.
- [ ] **Step 6: One helper for the bulb's stage.** The stage arithmetic is written twice (`src/ui/text.ts:85-86`,
  `src/ui/parts/Example.svelte:40-44`): one function in `text.ts`, tested in `tools/ui/text.test.ts`, used by both.
- [ ] **Step 7: Lint.** The ui globals rule also refuses `window.localStorage`, `window.fetch`, `self.caches`
  and the like (member access on `window`/`self`/`globalThis` of a forbidden name), with a `lint_guards` case each;
  the binding selector's message says exactly what it refuses.
- [ ] **Step 8: Check.** Build, `make check`, the browser test, `make parity WEB=build/p6`. Expected: exit 0; the
  new checks `ok` on both runs of `make parity` (they hold on `main`).
- [ ] **Step 9: Commit**, one commit per step that changed behaviour (`UI: …` / `App: …`), the tests with it.

Left for after the switch (phase 7 or a cleanup): Settings deciding its scroll from toast codes (needs
`importBackup` to return its outcome), the narrower `AbortError` check, the `"./"` fallback without
`ignoreVary` (as on `main`), the `MouseEvent` `currentTarget` casts, `openWord` saving `listY` on a refused open
(unreachable), `X.same`/`X.articleRight` in markup.

---

### Task 4: Every difference with main fixed or listed

**Files:**

- Modify (fixes, as the report needs them): `src/ui/**`, `src/styles/*.css`, `src/main.ts`, `app/next.html`;
  `src/app/**`, `src/data/**`, `src/domain/**` only as Decision 15 allows, with a test under `tools/<layer>/`
- Modify: `tools/parity.ts` (`ACCEPTED`), `tools/e2e.mjs` (only a test artifact: a wait), `tools/ui/css.test.ts`
  (only if a fix moves a rule)

**Interfaces:**

- Consumes: Tasks 1–3; `make parity`'s report; IMPLEMENTATION.md, "The app layer" and "The screens".

- [ ] **Step 1: Read the report.** `make parity WEB=build/p6`, then `build/parity/report.md` and its images. Sort
  every open difference into one of four:
  1. a test artifact (the two runs of one build would also differ, or a shot is taken before its screen settled):
     fix the wait in `tools/e2e.mjs`;
  2. explained by a bullet of IMPLEMENTATION.md ("The app layer", "The screens"): an `ACCEPTED` entry citing it
     (`by: 'IMPLEMENTATION: The screens, "A tappable word …"'`), its `key` matching only the shots it explains;
  3. a difference of the new page: fix it (Decision 15);
  4. one that only `app.js`, `index.html`, `app.css` or `main` could remove, or a check `main` itself fails: an
     `ACCEPTED` entry with `by: "owner: pending"` and a one-sentence `why`.
- [ ] **Step 2: Fix the differences of kind 3**, one cause at a time: after each, `make check` and the browser test
  (Parity checks) stay green, and the shots it explains compare equal in `make parity`. Commit each cause on its own
  (`Parity: <what now matches main>`), the files it touched only.
- [ ] **Step 3: The entries of kinds 2 and 4** in `ACCEPTED`, each with the smallest `key` that covers its shots.
- [ ] **Step 4: Check.** Build, `make check`, the browser test, `make parity WEB=build/p6`. Expected: exit 0
  everywhere; `0 open … 0 stale`. Copy the report's list for the owner into the task's report to the lead.
- [ ] **Step 5: Commit** what Step 2 did not.

```bash
git add tools/parity.ts tools/e2e.mjs
git commit --no-gpg-sign -m "Parity: every difference with main fixed or accepted; the owner's list"
```

---

### Task 5: The service worker: install, offline, navigation, the update

**Files:**

- Modify: `tools/e2e.mjs` (`served.bump`; a last section "the service worker"; the navigation checks of the last
  old-page section move into it)

**Interfaces:**

- Consumes: `VERSION`, `prepare`, `E2E_REF` (Task 1); the app's `#update`, `[data-act="update-reload"]`,
  `da1.updateChecks(back)`.
- Produces: `served.bump: boolean` in the test server: when set, `/deu-trainer/sw.js` and
  `/deu-trainer/js/version.js` are answered with every `VERSION` replaced by `VERSION + "-2"`.

- [ ] **Step 1: The section** `the service worker: install, offline, navigation, update`, after "stored progress, and
  an imported backup" and before the old-page section, on `page` (which the service worker controls), with these
  checks, each on both runs unless named:
  - `the service worker installed one cache, da1-<VERSION>, with every file of its list`: `caches.keys()` is
    `["da1-" + VERSION]`; every URL of `ASSETS` (read from `<web>/deu-trainer/sw.js`, resolved against `BASE`) has a
    match in it.
  - navigation, online, then again offline: `/deu-trainer/` and `index.html` open the app under the service worker
    (`navigator.serviceWorker.controller`, `.kpis`); next run only: they are the old page (a module script with
    `/js/index-`), and `next.html` and `next` the new one (`/js/next-`), as the last section checks today. Then back
    online, `page.goto(APP + "?debug")`.
  - the update: `served.bump = true`; `da1.updateChecks(61 * 60 * 1000)` and a `visibilitychange`; within 10 s
    `#update` is not hidden and has `[data-act="update-reload"]`: `a new version shows the update banner`;
    `shot("update-banner")`; the learn `tick` read; the button clicked and the navigation awaited:
    `the reload is the new version` (`caches.keys()` is `["da1-" + VERSION + "-2"]`), `… the same page` (next run:
    `/js/next-`), `… with the progress as it was` (`tick` unchanged); Settings' about line contains `VERSION + "-2"`,
    `shot("update-settings")`; offline reload, `.kpis`, start learning: `the new version starts offline`; back
    online. `served.bump` stays set to the end.
- [ ] **Step 2: The old-page section** keeps its `da1` comparison only (until Task 8); its service-worker part is
  now this section's.
- [ ] **Step 3: Check.** Build, `make check`, the browser test, `make parity WEB=build/p6`. Expected: exit 0; the
  new checks `ok` on both runs (the reference run's `problems.json` has none of them); `update-banner` and
  `update-settings` equal by pixels (the about line masked); `0 open … 0 stale`.
- [ ] **Step 4: Commit**

```bash
git add tools/e2e.mjs
git commit --no-gpg-sign -m "Test: the service worker's install, navigation, update and offline start, on next.html as on main"
```

---

### Task 6: `?debug`: every helper of main, dumped and compared

**Files:**

- Modify: `tools/e2e.mjs` (a section "the ?debug helpers"; `da1.json`), `tools/parity.ts` (`ACCEPTED`: the two
  extra helpers), `docs/design/IMPLEMENTATION.md` ("The app layer": one bullet)

**Interfaces:**

- Consumes: `newPage`, `freshProfile`'s seeding (Task 1); `make parity`'s `da1` kind (Task 2).
- Produces: `HELPERS: readonly string[]`, the 21 names of Decision 7; `dump(p: Page, label: string): Promise<void>`,
  which stores in the run's `da1` record, under `<label>#<k>/<what>` (`load#1/keys`, `load#1/state`, …),
  `JSON.stringify` of each of: `Object.keys(da1).sort()` (`keys`), `state`, `words()`, `examples()`, `translations()`, `order()`, `sets()`, `allLoaded()`, `today()`, `current()`,
  `peek()`, `conj()` of the first verb with `conj` and of the first noun of `order()`, `lookup(w)` for `ist`,
  `ging`, `Häuser`, `xyz`, `byId(order()[0])`, `byId("nope")`, `updateChecks()`, `exportData()`; `finish()` writes
  `da1.json`.

- [ ] **Step 1: The section** `the ?debug helpers`, before the service-worker section, in a fresh profile seeded
  with `tools/fixtures/progress-v2.json` (as `freshProfile` seeds), on both runs:
  - `?debug: window.da1 has every helper of main`: each of `HELPERS` is there (`state` an object, the rest
    functions).
  - `dump("load")` once `allLoaded()`; start learning, `dump("exercise")`, close; put a word with an example
    sentence at step 5 (`setLevel`), start, tap a word of the sentence (`.tw`), `dump("peek")`, close the peek and
    the run.
  - each writing helper in turn, then a dump under its name and a screenshot: `setLevel(order()[0], 5)` (home,
    `debug-setlevel`), `again(order()[0])`, `shiftDays(1)` (Settings' debug section, `debug-shift`), `restAll()`
    (home, `debug-rest`), `setTranslations(…)` (two made-up translations, as the test's `injected`; the word card
    of one of them, `debug-translations`), `fakeHistory()` (statistics, `debug-history`),
    `updateChecks(61 * 60 * 1000)` and a `visibilitychange`.
  - two pages from `newPage({ now })` at `2026-11-28T23:30:00+01:00` and `2026-11-29T00:30:00+01:00`:
    `?debug: today is the local day before midnight` (`today()` is `"2026-11-28"`) and `… after midnight`
    (`"2026-11-29"`), each also dumped (`midnight-before`, `midnight-after`).
- [ ] **Step 2: The two extra helpers.** A bullet in IMPLEMENTATION.md, "The app layer": `next.html`'s `window.da1`
  also has `level(id, s)` and `tryArt(id)`, the word card's debug buttons, which `main` has as buttons only. An
  `ACCEPTED` entry, kind `da1`, key `/\/keys$/` (the key lists only), citing that bullet.
- [ ] **Step 3: Check.** Build, `make check`, the browser test, `make parity WEB=build/p6`. Expected: exit 0; every
  `da1` key equal except the accepted `keys`; the new shots equal by pixels; `0 open … 0 stale`.
- [ ] **Step 4: Commit**

```bash
git add tools/e2e.mjs tools/parity.ts docs/design/IMPLEMENTATION.md
git commit --no-gpg-sign -m "Test: every ?debug helper of main, dumped after each writing helper and compared"
```

---

### Task 7: A browser without IndexedDB

**Files:**

- Modify: `tools/e2e.mjs` (`freshProfile` takes an `init` script; a section "without IndexedDB")

**Interfaces:**

- Consumes: `newPage` (Task 1), `STR` (the test already imports it).
- Produces: `freshProfile(name: string, storage?: Record<string, string>, opts?: { welcome?: "on" | "keep"; init?: () => void }): Promise<Page>`
  (`init` goes to `evaluateOnNewDocument` before the app loads).

- [ ] **Step 1: The section** `without IndexedDB (set before load)`, before the `?debug` section, on both runs: three
  fresh profiles (Decision 8) with `init`:
  - `missing`: `window.indexedDB` defined as `undefined`; `blocked`: reading `window.indexedDB` throws
    `new DOMException("denied", "SecurityError")`; `open throws`: `indexedDB.open` throws
    `new DOMException("no", "UnknownError")`. The page checks the stub is in place before the app's scripts run
    (`typeof indexedDB` / a `try` read, in the same `init`), as a `check`.
  - For each: `<case>: no added sets` (`da1.sets().filter((s) => !s.builtin)` is `[]`); on `#sets`:
    `<case>: the Sets screen says it cannot keep added sets` (a `.warn-note` with `STR.ru["sets.noDb"]`) for missing
    and blocked, `<case>: no such note` for open throws; `#set-link` given `sets/e2e-kurs.json` and submitted:
    `#sets-msg` is `STR.ru["sets.noDb"]` (missing, blocked) or starts with the text of `sets.saveFail` before
    `{why}` (open throws), and still no added set; a screenshot each (`nodb-missing`, `nodb-blocked`,
    `nodb-open-throws`); `nextIsSensible(p, <case>)`: learning works.
- [ ] **Step 2: Check.** Build, `make check`, the browser test, `make parity WEB=build/p6`. Expected: exit 0; every
  new check `ok` on both runs; the three shots equal by pixels; `0 open … 0 stale`.
- [ ] **Step 3: Commit**

```bash
git add tools/e2e.mjs
git commit --no-gpg-sign -m "Test: a browser without IndexedDB, missing, blocked or failing to open, on next.html as on main"
```

---

### Task 8: The browser test on next.html alone

**Files:**

- Modify: `tools/e2e.mjs` (Decision 5: no `SCREENS`, `has`, needs, guards or old-page section; the header comment)
- Modify: `Makefile` (`e2e-run` one pass; `NEXT_SCREENS` gone, also from `parity`)
- Delete: `tools/e2e_texts.mjs`

**Interfaces:**

- Consumes: Tasks 5 and 6 (they took over the old-page section's checks); `tools/e2e_parity.mjs` (the text
  comparison).
- Produces: `tools/e2e.mjs <web> <out> <port> [page]`, `page` `""` (the folder: `main`'s build in the reference run)
  or `next.html`; `make e2e-run`: `$(NODE) tools/e2e.mjs $(WEB) build/e2e $(PORT) next.html`.

- [ ] **Step 1: The test.** `section(title)` keeps only its banner line (or goes, with the banners as comments);
  `if (has("words"))` and `pickTheme`'s guard go (`pickTheme` stays a helper); the `if (!PAGE)` section goes; the
  header comment says: one page, `E2E_*` variables, the reference run.
- [ ] **Step 2: The `Makefile`.** `e2e-run` runs the one pass; its help text says `next.html`; `NEXT_SCREENS` and its
  comment go; `parity` passes no screens. `grep -rn "e2e_texts\|NEXT_SCREENS" Makefile tools .github` prints
  nothing.
- [ ] **Step 3: Check.** Build, `make check`, `make e2e-run WEB=build/p6`, `make parity WEB=build/p6`. Expected:
  exit 0; one pass, `no problems`, `<n> screenshots in build/e2e` with `n` the next run's count of Task 7;
  `0 open … 0 stale`.
- [ ] **Step 4: Commit**

```bash
git add tools/e2e.mjs Makefile tools/e2e_texts.mjs
git commit --no-gpg-sign -m "Test: the browser test on next.html alone; the text comparison is part of make parity"
```

---

### Task 9: Three clean runs, the notes

**Files:**

- Modify (text): `AGENTS.md` (rows `tools/e2e.mjs`, `tools/parity.ts`, `tools/e2e_parity.mjs`; the `tools/e2e_texts.mjs`
  row goes; commands `make e2e`, `make e2e-run`, `make parity`, `make main-app`; the ports rule names 8795 for the
  phone), `README.md` (the `make` list: `make parity`), `docs/design/ARCHITECTURE.md` (phase 6: "Done: …", one
  paragraph as phases 2–5 have; "Proof of parity" names how: frozen clock, seeded `Math.random`, pixels or layout),
  `docs/design/IMPLEMENTATION.md` ("The screens": a bullet for each `ACCEPTED` entry with `by: "owner: …"`, marked
  "(the owner's answer pending)" while it is `owner: pending`)

- [ ] **Step 1: Three runs.** Build, then `make parity WEB=build/p6` three times in a row. Expected: each `0 open …
  0 stale`, the same `parity:` line each time; `make e2e-run WEB=build/p6` `no problems`; Parity checks,
  "Untouched", prints nothing.
- [ ] **Step 2: The notes** in the files listed.
- [ ] **Step 3: `make check`**, expected exit 0, then commit

```bash
git add AGENTS.md README.md docs/design
git commit --no-gpg-sign -m "Parity: three clean comparisons with main; notes"
```

---

### Task 10: The owner's phone check

No repository change and no commit: a build, a server and a checklist for the lead.

**Files:**

- Create (not committed): `build/phone/deu-trainer/` (the build), `build/phone/checklist.txt`

- [ ] **Step 1: Build.** `rm -rf build/phone && python3 tools/build_app.py build/phone/deu-trainer`. Expected: exit 0,
  `build/phone/deu-trainer/next.html` exists.
- [ ] **Step 2: Serve on the LAN.** The laptop's LAN address: `ip -4 route get 1.1.1.1` (its `src`). Then
  `systemd-run --user --unit=deu-trainer-phone --working-directory="$PWD" python3 tools/serve.py build/phone <lan address> 8795`.
  Expected: `curl -sI http://<lan address>:8795/deu-trainer/next.html` answers `200` with `Cache-Control: no-cache`;
  `systemctl --user is-active deu-trainer-phone` is `active`. If the firewall blocks the port, say so to the lead;
  change no firewall rule.
- [ ] **Step 3: The checklist** in `build/phone/checklist.txt` and in the report, short:
  1. On the phone's real app: Settings → export a backup (the real app is not changed by anything below).
  2. Open `http://<lan address>:8795/deu-trainer/next.html`; on the first-start window, close it; Settings → import
     the backup: the counts on home are the real ones.
  3. A sitting: start learning, answer about ten exercises (a typed one, the letters, a verb's sentence if one
     comes), close; home and statistics count them.
  4. Words: swipe a row left ("I know this") and right ("Learn again"), undo each from the toast.
  5. Sets: switch a built-in set off and on; add the lessons set from its preset link, Resync it.
  6. Offline: only over HTTPS (Open questions); over this address, skip it (the browser test covers it).
  7. Anything that looks or behaves unlike the real app: a screenshot and one line.
  The lead stops the server afterwards: `systemctl --user stop deu-trainer-phone`.
- [ ] **Step 4: Report** the address, the unit's name and the checklist to the lead. Stop there: the lead asks the
  owner.

## Open questions (for the lead)

1. **Offline on the phone.** Plain HTTP on a LAN address has no service worker, so install, offline and the update
   cannot be tried on the phone with `tools/serve.py` (ARCHITECTURE asks the owner to check the phone, and the
   lead's list names "offline"). Ways: an HTTPS address only the owner's devices reach (for example Tailscale's
   `serve`, if the owner uses it), or a local certificate authority installed on the phone, or a public tunnel
   (rejected here: the build would be public). Recommendation: ask the owner; by default the phone check skips
   offline, which the browser test proves on both runs.
2. **CI runs `next.html` alone, not the comparison.** `make parity` needs `main` and two full runs; adding it to CI
   would change the workflow. Recommendation: keep it local, run by every task from Task 2 and three times in
   Task 9.
