# Phase 7: Switch, Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The Svelte 5 / TypeScript page becomes the app: `next.html` becomes `index.html` at the same public URL,
the old page and `app/` go, a browser test proves that a phone running `main`'s installed app updates to the new
build (banner, reload, one cache, progress kept, offline start), the docs describe the new layout, and the branch is
ready to merge into `main` on the owner's go.

**Architecture:** The build keeps its shape: Vite builds one page, `build_app.py` adds the data, `js/version.js` and
`sw.js`. The page's sources leave `app/`: `index.html` at the repository root (Vite's default root), the manifest and
the icons in `public/` (Vite copies them unchanged), the service worker template in `tools/`. The browser test keys
its checks on "not the reference run" instead of "a page name was given", so `make parity` keeps comparing `main`
with the new index, without any check going quiet, until the last task retires it. A new script,
`tools/e2e_upgrade.mjs` (`make upgrade`), serves `main`'s build, installs it in a fresh profile, switches the server
to the new build at the same URL and walks the update as a phone does.

**Tech Stack:** Vite, Svelte 5, TypeScript, Puppeteer (`puppeteer-core`), `node:test` through
`tools/ts-register.mjs`, Python 3 standard library (`tools/build_app.py`), git worktree (`make main-app`).

**Spec:** `docs/design/ARCHITECTURE.md` ("Compatibility with `main`", "Build", "Phases" item 7);
`.superpowers/sdd/2026-12-05-phase-6-parity/final-review.md` (its phase-7 readiness list, I1, M1–M7, the ledger
triage); `docs/design/plans/2026-12-05-phase-6-parity.md` (house style, what `make parity` does, Task 3's "Left for
after the switch"); `AGENTS.md` (layout, commands, rules). Executors read the spec files as well as this plan.

## Decisions

Decisions 1–7 are the lead's; the plan fills in what they leave open. Tasks refer to them by number.

1. **One page: `next.html` becomes `index.html`.** The public URL stays `/deu-trainer/`. The manifest
   (`manifest.webmanifest`, `id`/`start_url`/`scope` `/deu-trainer/`), the icons (`icons/*`), `sw.js` (name and
   scope `./`), `js/version.js` and every hook the browser test uses (ids, classes, `data-act`, `window.da1` with
   `?debug`) stay as they are. Where the sources go:
   - `app/next.html` → `index.html` at the repository root (`git mv`), its module script `src/main.ts` relative to
     it; the three `vite-ignore` links (manifest, two icons) stay as they are.
   - `app/manifest.webmanifest` → `public/manifest.webmanifest`, `app/icons/` → `public/icons/` (`git mv`). Vite's
     `publicDir` copies them to the same URLs, so `build_app.py`'s `STATIC` copy goes.
   - `app/sw.template.js` → `tools/sw.template.js` (`git mv`). It cannot go to `public/` (Vite would ship and
     precache the template) nor `src/` (`src/` refuses `.js`, phase 2). It is a build input that `build_app.py`
     fills in, so it sits with the build.
   - Deleted: `app/index.html`, `app/js/app.js`, `app/app.css`. After the task `git ls-files app` prints nothing.
   - `vite.config.ts`: no `root` (the repository root, where `build_app.py` runs Vite), `publicDir: "public"`,
     `svelte()` without `configFile` (it finds `svelte.config.js` at the root), `input: { index: "index.html" }`
     (keeps the chunk name `js/index-<hash>.js`, which the tests look for), `VERSION_IMPORTERS = ["/src/main.ts"]`,
     `outDir` default `build/vite`. The header comment describes one page.
   - `tools/build_app.py`: `APP` and `STATIC` go; `copy_app()` keeps only `set-format.txt`; `SW_TEMPLATE` is
     `ROOT / "tools" / "sw.template.js"`; the docstring describes one page and `public/`. The built files keep
     their URLs: `index.html` (served at the folder), `manifest.webmanifest`, `icons/*`, `js/index-<hash>.js`,
     `assets/*.css`, `set-format.txt`, `data/sets/*`, `js/version.js`, `sw.js`.
2. **The service worker keeps its behaviour; the rule written for a second page goes.** In
   `tools/sw.template.js` a navigation inside the scope gets the cached copy of what it asks for
   (`ignoreSearch`, `ignoreVary`), else the cached `./`, else the network. The lookup as `x.html` and the unwrapping
   of a redirected copy go: they served `next` from `next.html` through the host's redirect, and no precached file
   is fetched through a redirect now (`index.html` is not precached; `./` is). The header comment says
   "edit tools/sw.template.js". A navigation to another precached file still shows that file (IMPLEMENTATION.md,
   "The screens"). **An old bookmark of `next.html`** gets no code of its own: under the service worker it falls
   back to the app, as any unknown address does today; without one the host answers 404, as for any unknown
   address. `next.html` was never deployed (only branch builds on other ports had it), so no bookmark of it exists
   on the public site. The browser test pins the fallback (Task 2).
3. **The upgrade gate (final review I1) is required before the merge** (Task 3). `tools/e2e_upgrade.mjs <from-web>
   <to-web> <out> <port>` and `make upgrade WEB=<dir>` (after `main-app`: from `build/main` to `$(WEB)`). One test
   server whose root is switched from the old build to the new one at the same URL; two fresh profiles (cases):
   - **`open`**, the app open across the deploy: install `main`'s build with `?debug`, wait for the controller and
     the one cache `da1-<from>`, seed the progress (as `freshProfile` seeds `tools/fixtures/progress-v2.json`) and
     add the owner's lessons set through Sets' link field (`sets/artsiom-a1-lessons.json`, in both builds), so
     IndexedDB holds an added set. Snapshot every `localStorage` key starting with `da1:` (at least 4, `tick` > 0)
     and the added sets' ids. Switch the root. Trigger the foreground check as `tools/e2e.mjs` does
     (`da1.updateChecks(61 * 60 * 1000)` and a `visibilitychange`, retried until counted). The banner shows; click
     `[data-act="update-reload"]`, await the navigation.
   - **`cold`**, the app opened anew after the deploy (a tap on the home-screen icon): install and seed as above,
     close the page, switch the root, open a new page in the same browser context at `BASE + "?debug"` (`main`'s
     service worker serves `main`'s cached page). The banner shows from the browser's own check after the
     navigation; if headless Chrome does not make that check within 15 s, the case fires one `visibilitychange`
     (what a phone sends when the app comes to the front; `main`'s listener then calls `swReg.update()`) and the
     check's name says so. Then close the page without tapping, open it again: the banner shows at once (the
     waiting version, `main`'s `reg.waiting` path). Tap it.
   - After the reload, in both cases, each a check that fails the run: the new page's script runs (a module script
     `/js/index-…`, none `js/app.js`, `typeof da1.level === "function"`, `.kpis` under a controller); exactly one
     cache, `da1-<to>` (waited for up to 5 s, as e2e.mjs waits); every `da1:` key byte for byte as in the snapshot
     and the added set listed; Settings' About line shows `<to>`; offline (`setOfflineMode(true)`, reload) `.kpis`
     shows and "start learning" gives `da1.current()`; back online. Any console error, page error or HTTP ≥ 400 is a
     problem, as in e2e.mjs (offline `requestfailed` excluded). Same versions (`<from>` = `<to>`) exit 1 at once:
     "nothing to upgrade". Every page goes through the frozen clock and seeded random (shared with e2e.mjs), so the
     `days` record does not move between the snapshot and the check.
   - **A phone several versions behind** takes the same path: the template's cache prefix `da1-`, its `skipWaiting`
     message and `main`'s banner code (`registerSW`, the unthrottled `visibilitychange` → `swReg.update()`) are
     unchanged since `main`'s first commit (`9e7079e`); the update always fetches the current `sw.js`, so no
     version in between is installed. What could differ is the stored progress of an older shape, which neither
     `main` nor this build reads (no backward compatibility, AGENTS). So the lead confirms before the merge that the
     phone runs `main`'s current version (Settings → About against the live `js/version.js`), and if not, the owner
     takes `main`'s own update first.
   - `make upgrade` stays after the merge as an opt-in gate, not CI: `main` is then what phones run, and a branch
     that changes the page shell, the service worker, `public/`, `vite.config.ts` or `tools/build_app.py` runs it
     before its merge (an AGENTS rule, Task 5). For that, `main-app` links the repository's `node_modules` into the
     worktree (after the merge `main`'s build needs Vite; before it the link is unused).
4. **`make parity` keeps working until the last task; checks key on the run, not the page** (final review M2).
   - `const NEW = !REF` in `tools/e2e.mjs`. `PAGE` decides the URL only until Task 2 removes it (one page: the
     test opens `BASE`). The accessibility audit, the press check, the `?debug` helper list (`NEXT_HELPERS`) and
     `ownScript` key on `NEW`.
   - A guard by the build's content replaces the page guard: `REF` must equal "the build's `index.html` loads
     `js/app.js`" (`main`'s page does; the branch's never did, before or after the switch), else the test throws,
     naming which run that build needs.
   - Nothing goes quiet: each `NEW`-only check prints an `ok` line that a task greps for (Checks, "Live gates"); the
     audit, which prints nothing when it passes, gets a check of its own at the end of a `NEW` run,
     `every screenshot was audited for accessibility (<a> of <n>)` (`a === n`, `n > 0`). In the reference run's part
     of the parity log the counterparts show (`… the same page (/js/app.js)`, the helper list "than main's").
   - **Retired in Task 6, before the merge (recommended).** After the merge `main` is the new app: the comparison
     would compare the app with itself and pass (readiness 9); `main-app` would need Vite; the reference run's
     branches encode `main`'s `app.js` (no audit, `js/app.js`, no `level`/`tryArt`), which then exists nowhere.
     The next planned step, a redesign, differs everywhere by design, so the tool would not serve it; if a later
     refactor wants a main-vs-branch comparison, phase 6's commits hold it. Retiring it in the last task, after its
     three final runs, keeps dead code off `main`.
5. **`tools/ui/css.test.ts`: the moved-rule test retires; the token test stays.** It proved phase 5's move of every
   `app.css` rule; phase 6's pixel comparison with `main` proved the result. After the switch a frozen copy of
   `app.css` would pin the styles against the redesign that ARCHITECTURE prepares, and fail at its first change.
   `MOVED`, the read of `app/app.css` and the first test go; `TOKENS`, `parse`, `srcBlocks` and "the radius, text and
   gap tokens stand where their value was written" stay; the header says why.
6. **Docs** (Task 5, ARCHITECTURE item 7): AGENTS.md, README.md, IMPLEMENTATION.md, DESIGN (header line, §3, §9),
   ARCHITECTURE (status, phase-6 M1 if still stale, phase-7 "Done", the left-over list). IMPLEMENTATION keeps its
   `## The app layer` and `## The screens` headings (the `ACCEPTED` citations name them); their "Where … differs
   from `app.js`" parts stay as the record of the choices the rewrite made, reworded from "`next.html`" to "the
   app", with one opening line: `app.js` is `main`'s interface up to the switch (`3c79001`). A new
   `## The switch` section holds Decision 2's navigation rule and the upgrade test. While parity runs, each
   `IMPLEMENTATION: <section>, "<words>"` citation of `ACCEPTED` must be found: Task 1 adds the test (final review
   M4), so Task 5's rewording updates the citation in the same commit or fails `make check`.
7. **The merge.** Task 6 brings the branch up to date with `main` (a merge of `origin/main` into the branch, not a
   rebase: 107+ commits would be rewritten), runs everything, retires parity, writes a short PR description and
   stops. The lead asks the owner for the go and merges, which deploys through the workflow. No implementer checks
   out, commits to or pushes `main`, and none pushes the branch.
8. **Implementers are Opus agents.** Commits with `git commit --no-gpg-sign`, no trailers. Time (owner's rule): at
   most one full browser test (`make e2e-run`) and one `make parity` per task; Task 6 runs three `make parity`.
   `make upgrade` is short (two profiles) and is not counted as a full browser test.
9. **Where every open item goes.** Each item of the final review's readiness list, its minors, the ledger's open
   items and phase 6 Task 3's "Left for after the switch" has a task or a reason here:

   | Item | Where |
   | --- | --- |
   | Readiness 1 (page guard), 2 (`PAGE` gates, M2) | Task 1 (keys), Task 2 (page `""`) |
   | Readiness 3 (navigation checks), 4 (Makefile `e2e-run`/`parity`), 5 (build, `test_build_app.py`, `vite.config.ts`, docstring, template comment), 6 (`css.test.ts`, eslint `app/js/**`) | Task 2 |
   | Readiness 7 (upgrade, I1) | Task 3 |
   | Readiness 8 (`ACCEPTED` citation, `why` texts, report title) | Task 1 (M4 test), Task 2 (texts), Task 5 (citation) |
   | Readiness 9 (parity after the merge) | Task 6 (retired) |
   | Readiness 10 (docs and comments naming `next.html`) | Task 2 (code comments), Task 5 (docs) |
   | Readiness 11 (`tools/deploy/test-needs-deploy.sh` example paths) | Deferred: `tools/deploy/` changes only with the lead; the paths are arbitrary file names in a scratch repository and the test stays correct. The lead may approve a two-word change later |
   | M1 (phase-6 "Done" says the phone check is to come) | Done in phase 6's final fix wave; Task 5 only checks |
   | M3 (the accepted deep-swipe difference pins nothing on the new side) | Task 4 (a check that outlives parity) |
   | M4 (citations unchecked) | Task 1 |
   | M5 (fixed sleeps in new checks) | Done in phase 6's final fix wave; Task 4 Step 2 only for sleeps it left |
   | M6 (reset confirm never shot) | Done in phase 6's final fix wave (the reset question's shot) |
   | M7 (`drawn.svelte.ts` among the actions) | Task 4 (moves to `src/ui/drawn.svelte.ts`) |
   | Ledger: Task 2 M7 (`layoutDiff` sideways move), Task 8 M1 (CI compares no `da1`) | Closed: moot once parity retires (Task 6) |
   | Ledger: Task 3 M7 (FormsGap's quiet branch) | Closed, kept: it matches `AnswerField`, which phase 6 Task 3 made them agree on |
   | Ledger: Task 3 M8 (a `value={$s.link}` regression uncatchable) | Deferred: a test gap with no behaviour behind it; the field has not been drawn from the view since phase 5 |
   | Left: Settings' scroll from toast codes | Deferred to the first later change of Settings: it needs `importBackup` to return its outcome, an app-layer API change with nothing the learner sees; the import shots pin today's scroll |
   | Left: the narrower `AbortError` check (`src/ui/actions/files.ts`) | Closed, kept: a `DOMException` is an `Error` in every engine the app runs on, so it catches what `main`'s `e.name` test caught |
   | Left: `"./"` fallback without `ignoreVary` | Closed, kept: `main`'s behaviour, and Decision 2 keeps the service worker's |
   | Left: the `MouseEvent` `currentTarget` casts | Closed if `git grep -n "currentTarget as" src` prints nothing (Task 4 checks; today it does) |
   | Left: `openWord` saving `listY` on a refused open | Closed: unreachable, a guard would be dead code |
   | Left: `X.same`/`X.articleRight` in markup | Closed: ui may call domain's pure functions (ARCHITECTURE, "Layers"); a colour from a pure judge holds no state |
   | `existsSync` skip in `tools/domain/forms.test.ts` (ARCHITECTURE item 7) | Task 4 |
   | Recommendation 2 (a parity run with `E2E_SEED=2`) | Open question 2 |

   Task 5 copies the deferred rows into ARCHITECTURE's phase-7 paragraph ("Left after the switch") so they outlive
   this plan.

## Global Constraints

- The learner sees the same app. No change of a storage key, a stored shape, the backup (format 2), the set file
  format, the URLs (`/deu-trainer/`, `manifest.webmanifest`, `icons/*`, `sw.js` and its scope, `js/version.js`),
  the update banner or `?debug`'s `window.da1`.
- No `innerHTML`, `outerHTML`, `insertAdjacentHTML` or `{@html}`; Svelte 5 runes, TypeScript strict; layers as
  `eslint.config.js` enforces them.
- No new dependencies.
- Builds go under `build/`: the branch's into `build/p7/`, `main`'s into `build/main/`, parity's runs into
  `build/parity/`, the upgrade's into `build/upgrade/`, Task 3's broken copies into `build/upgrade-mut/`. Never
  `dist/`. Tests use ports 8789 and 8790; 8788 is never used.
- No step touches `dist/`, artsiomkaval.com, `wrangler.jsonc`, `tools/deploy/` or `.github/workflows/`.
- No mention of folders outside the repository in any file.
- `main` is never checked out, committed to or pushed; the branch is not pushed.
- Commits: author from the repository's git config, `git commit --no-gpg-sign`, no `Co-Authored-By` or other
  trailers, subject in the style of `git log` (`Test: …`, `Build: …`, `App: …`, `Docs: …`).
- Every task ends with `make check` exit 0 and the checks it names; at most one `make e2e-run` and one
  `make parity` per task (Task 6: three `make parity`).

## Checks (used by every task)

**Build.** `python3 tools/build_app.py build/p7/deu-trainer`.

**Browser test.** `make e2e-run WEB=build/p7 2>&1 | tee build/p7-e2e.log`. Expected: `no problems`,
`<n> screenshots in build/e2e`.

**Parity.** `make parity WEB=build/p7 2>&1 | tee build/p7-parity.log`. Expected last line:
`parity: <n> shots (<n> by pixels, 0 by layout), 0 open, <a> accepted, 0 for the owner, 0 stale`, exit 0; `n` and
`a` as in the previous task's run unless the task says otherwise (at phase 6's end: 157 shots, 14 accepted).

**Live gates.** Each prints `1`:

```sh
grep -c '^ok  every screenshot was audited for accessibility (' build/p7-e2e.log
grep -cF 'ok  swipe: the press of a tap elsewhere sends the waiting swipe at once (the new page)' build/p7-e2e.log
grep -cx "ok  ?debug: window.da1 has no other helper than main's, level and tryArt" build/p7-e2e.log
grep -cF "ok  … the same page (/js/index-)" build/p7-e2e.log     # Task 1: (/js/next-)
grep -cF "ok  … the same page (/js/app.js)" build/p7-parity.log  # the reference run, until Task 6
grep -cx "ok  ?debug: window.da1 has no other helper than main's" build/p7-parity.log  # the same
```

**Untouched.** `git diff <phase-7 start> -- wrangler.jsonc tools/deploy .github` prints nothing (the phase-7 start
is the commit the lead names when handing out Task 1).

## Review Focus

1. The owner's phone opens the installed app from the home screen after the deploy (a cold start, `main`'s service
   worker serving `main`'s page while the server has the new build): the banner shows, possibly only at the next
   start, the reload lands in the new page with the progress and the added sets, one cache is left, it starts
   offline. Pinned by Task 3's `cold` case and its must-fail runs.
2. The app open across the deploy: the same, from the foreground check. Pinned by Task 3's `open` case.
3. A check of the new page going quiet when the page becomes the folder (the audit, the press check, the helper
   list, the script name), so parity passes without checking: each one's `ok` line is grepped in every task
   (Live gates), and the build guard refuses a run of the wrong kind. Pinned by Task 1.
4. An address the new build does not have (`next.html`, `next`, a stale bookmark), online and offline: the app opens
   under the service worker, as on `main`; no 404 reaches the learner who has the app. Pinned by Task 2's
   navigation checks, on both runs.
5. A fix that reaches `main` while the branch waits for the go and is lost in the merge (a fix of `app/js/`, which
   the branch deleted): the merge carries it into `src/` with a unit test. Pinned by Task 6, Step 1.

---

### Task 1: The browser test keys on the run, not the page

Still on `next.html`: the checks of the new page key on "not the reference run", so Task 2 can make the page the
folder without anything going quiet. Parity stays green.

**Files:**

- Modify: `tools/e2e.mjs` (`NEW`; the build guard; the gates of the audit, the press check, the helper list,
  `ownScript`; the audit count)
- Modify: `tools/parity.ts` (`citationFound`), `tools/parity.test.ts`

**Interfaces:**

- Produces, in `tools/e2e.mjs`: `const NEW = !REF`; `const MAIN_BUILD: boolean` (the build's
  `deu-trainer/index.html` has a module script `js/app.js`); the throw when `MAIN_BUILD !== REF`; the checks
  `every screenshot was audited for accessibility (<a> of <n>)` and
  `swipe: the press of a tap elsewhere sends the waiting swipe at once (the new page)` (renamed from
  `… (next.html)`).
- Produces, in `tools/parity.ts`: `citationFound(markdown: string, by: string): boolean`: for a `by` of the shape
  `IMPLEMENTATION: <section>, "<words>"`, whether `markdown` has a line `## <section>` and `<words>` occurs after
  it, before the next line starting `## `; `true` for any other `by` (owner entries).

- [ ] **Step 1: Write the test** in `tools/parity.test.ts`:
  `each IMPLEMENTATION citation of ACCEPTED is in IMPLEMENTATION.md under its section`: for every entry of
  `ACCEPTED`, `citationFound(<docs/design/IMPLEMENTATION.md>, by)` is `true`; and on a made-up markdown,
  `citationFound` is `false` for words under another `##` section and for a missing section, `true` for the words
  under their own.
- [ ] **Step 2: Run it.** `node --import ./tools/ts-register.mjs --test tools/parity.test.ts`. Expected: fail
  (`citationFound` is not exported).
- [ ] **Step 3: Implement `citationFound`.** Run the test: pass.
- [ ] **Step 4: The test's keys.** In `tools/e2e.mjs`: `NEW`; the audit in `shot()`, the press check, the
  `helperNames` call and its message, and `ownScript` (`NEW ? "/js/next-" : "/js/app.js"`) test `NEW`, not `PAGE`;
  the `!REF` blocks of the navigation checks stay as they are; `MAIN_BUILD` and its throw, at start next to the
  page guard (which stays until Task 2); the audit count, checked in `finish()` before the files are written, on a
  `NEW` run only. The header says the reference run is told by `E2E_REF` and the build.
- [ ] **Step 5: The guard refuses both wrong runs.** Build (Checks), `make main-app`, then
  `node --import ./tools/ts-register.mjs tools/e2e.mjs build/main build/x 8789 next.html` and
  `E2E_REF=1 node --import ./tools/ts-register.mjs tools/e2e.mjs build/p7 build/x 8789`. Expected: each exits
  non-zero at once with the guard's message, no screenshot written.
- [ ] **Step 6: Check.** `make check`, the browser test, parity. Expected: exit 0; Live gates each `1` (with
  `(/js/next-)`); the parity line as at phase 6's end.
- [ ] **Step 7: Commit**

```bash
git add tools/e2e.mjs tools/parity.ts tools/parity.test.ts
git commit --no-gpg-sign -m "Test: the new page's checks key on the run, not the page; the citations of ACCEPTED checked"
```

---

### Task 2: The switch: one page

**Files:**

- Move: `app/next.html` → `index.html`; `app/manifest.webmanifest` → `public/manifest.webmanifest`; `app/icons/` →
  `public/icons/`; `app/sw.template.js` → `tools/sw.template.js`
- Delete: `app/index.html`, `app/js/app.js`, `app/app.css`
- Modify: `vite.config.ts`, `tools/build_app.py`, `tools/sw.template.js` (Decisions 1, 2)
- Modify: `tools/test_build_app.py`, `eslint.config.js`, `tools/render_icons.mjs`, `Makefile`, `tools/ui/css.test.ts`
- Modify: `tools/e2e.mjs`, `tools/parity.ts` (`why` texts, header), `tools/e2e_parity.mjs` (report title)
- Modify (comments): `src/main.ts`, `src/app/debug.ts`

**Interfaces:**

- Consumes: Task 1's `NEW`, `MAIN_BUILD`.
- Produces: `tools/e2e.mjs <web> <out> <port>` (no page argument; the test opens `BASE`); `make e2e-run`:
  `$(NODE) tools/e2e.mjs $(WEB) build/e2e $(PORT)`; `make parity` runs both builds without a page; the build of
  Decision 1 (one `.html` file, `index.html`, whose module script is `js/index-<hash>.js`).

- [ ] **Step 1: Write the build tests** in `tools/test_build_app.py`:
  - `test_vite_output_and_data_coexist` without `next.html`, with `icons/icon.svg` and `icons/apple-touch-icon.png`.
  - `test_one_page`: the only `.html` file of the build is `index.html`; it has one module script, under `js/index-`;
    no `js/app.js` and no `app.css` is built.
  - `test_public_files_keep_their_paths`: `manifest.webmanifest` and every file of `public/icons/` are in the build
    at the same relative path, byte for byte.
  - `test_precache_lists_every_built_file` without the `next.html` assertion; no `.html` in `ASSETS`.
  - `test_built_references_are_relative` over `("index.html",)`.
  - `FailedVite` uses `root` = the repository root.
- [ ] **Step 2: Run them.** `python3 tools/test_build_app.py`. Expected: the new tests fail (`next.html`,
  `js/app.js` still built).
- [ ] **Step 3: Move and delete** as Files says (`git mv`, `git rm`); `vite.config.ts`, `tools/build_app.py` and
  `tools/sw.template.js` as Decisions 1 and 2. Run the build tests: pass. `git ls-files app` prints nothing.
- [ ] **Step 4: Lint and the rest.** `eslint.config.js`: the `app/js/**/*.js` entry goes, the service-worker entry
  names `tools/sw.template.js`. `tools/render_icons.mjs` and the Makefile's `icons` help name `public/icons/`.
  `tools/ui/css.test.ts` as Decision 5. `src/main.ts:1` and `src/app/debug.ts`'s header name the page `index.html`.
- [ ] **Step 5: The test on the folder.** In `tools/e2e.mjs`:
  - `PAGE`, its argument and the page guard go; `APP = BASE`; the usage line and header describe one page, run as
    the new app or, with `E2E_REF=1`, as the reference run on `main`'s build.
  - `ownScript` is `NEW ? "/js/index-" : "/js/app.js"`.
  - The navigation checks: on a `NEW` run the folder and `index.html` are `… <name> is the new interface, <how>`
    (`/js/index-` and `.kpis` under the controller); the `next.html`/`next` loop becomes, on both runs,
    `<at> opens the app under the service worker, <how>` for `next.html` and `next` (Decision 2: no copy, the
    fallback `./`; any 404 is a problem).
  - Every comment that calls the new page `next.html` says "the new page" or "the app"; the section comment of the
    service worker says what each run checks.
  - Makefile: `e2e-run` and `parity` pass no page; the help texts and comments say "the app of the build in
    `$(WEB)`". `tools/parity.ts`: the header and the `why` of the deep-swipe entry say "the new app";
    `tools/e2e_parity.mjs`: the title `# Parity: main and the branch`, "the branch's run".
- [ ] **Step 6: Nothing names the old page.** `git grep -n "next\.html\|/js/next-\|app/app\.css\|app/js" -- src tools
  Makefile vite.config.ts index.html eslint.config.js` prints nothing.
- [ ] **Step 7: Check.** `make check`, build, the browser test, parity. Expected: exit 0; Live gates each `1`
  (`(/js/index-)`); in `build/p7-e2e.log` and in both runs of the parity log
  `ok  next.html opens the app under the service worker, offline` and the same for `next`; the parity line as in
  Task 1 (same shots, same accepted); the build's `index.html` loads `js/index-…`.
- [ ] **Step 8: Commit**

```bash
git add -A index.html public tools/sw.template.js app vite.config.ts tools/build_app.py tools/test_build_app.py \
  eslint.config.js tools/render_icons.mjs Makefile tools/ui/css.test.ts tools/e2e.mjs tools/parity.ts \
  tools/e2e_parity.mjs src/main.ts src/app/debug.ts
git commit --no-gpg-sign -m "Build: the new interface is index.html; app/ and the old page are gone"
```

---

### Task 3: The upgrade from main's installed app

**Files:**

- Create: `tools/e2e_lib.mjs` (moved out of `tools/e2e.mjs`), `tools/e2e_upgrade.mjs`
- Modify: `tools/e2e.mjs` (imports the moved parts), `Makefile` (`upgrade`; `main-app` links `node_modules`),
  `eslint.config.js` (the two new scripts get the node and browser globals, as `tools/e2e.mjs`)

**Interfaces:**

- Produces, in `tools/e2e_lib.mjs` (moved, behaviour unchanged): `TYPES`;
  `serveFile(root: string, req, res): void` (the host's HTML handling of today's `serveStatic`: the blank `/` page,
  `x.html` → `x`, a folder → its slash, `x` from `x.html`, 403 outside `root`, 404);
  `determinism(opts)` (the injected document script); `preparePage(p, { now, seed, tz, still, tick }): Promise<void>`;
  `watch(p, problems: string[], label?: string, opts?: { net?: boolean }): void`. `tools/e2e.mjs`'s `serveStatic`
  keeps the set file and `served.bump`, then calls `serveFile(WEB, …)`; its `prepare` and `watch` call these.
- Produces: `tools/e2e_upgrade.mjs <from-web> <to-web> <out> <port>` (Decision 3), its last line
  `upgrade: <from> → <to>: 2 cases, no problems`, exit 1 on any problem, failed check or crash; screenshots
  `<case>-banner.png` and `<case>-after.png` in `<out>`.
- Produces, in the Makefile: `upgrade: main-app` (phony),
  `$(NODE) tools/e2e_upgrade.mjs build/main $(WEB) build/upgrade $(PORT)`, help
  `install main's app, then update it to the build in $(WEB) as a phone does (banner, reload, cache, progress, offline)`;
  `main-app` runs `ln -s $(abspath node_modules) build/main-src/node_modules` before the build.

- [ ] **Step 1: The shared parts.** Move them into `tools/e2e_lib.mjs`; `tools/e2e.mjs` imports them. Nothing else
  in e2e.mjs changes.
- [ ] **Step 2: The script.** `tools/e2e_upgrade.mjs` as Decision 3, its checks named
  `<case>: main's app is installed (one cache, da1-<from>) with progress and an added set`,
  `<case>: a new version shows the update banner` (`cold`: `… after the app is opened anew`, and
  `cold: … and again at the next start, while the new version waits`), `<case>: the reload runs the new page`,
  `<case>: one cache, da1-<to>`, `<case>: the progress is as it was (<k> keys, tick <t>) and the added set is there`,
  `<case>: Settings shows the new version`, `<case>: the new version starts offline`. The `Makefile` target.
- [ ] **Step 3: Run it.** Build (Checks), `make upgrade WEB=build/p7`. Expected: every check `ok` in both cases,
  the last line `upgrade: <from> → <to>: 2 cases, no problems`, exit 0. Run it a second time: the same.
- [ ] **Step 4: It fails when it must.** Each prints its failing check and exits 1 (run with
  `node --import ./tools/ts-register.mjs tools/e2e_upgrade.mjs <from> <to> build/upgrade-mut/out 8789`):
  1. from `build/main` to `build/main`: "nothing to upgrade", at once;
  2. to a copy of `build/p7` in `build/upgrade-mut/two-caches/` whose `deu-trainer/sw.js` has `k !== CACHE` replaced
     by `false`: `one cache` fails in both cases;
  3. to a copy of `build/main` in `build/upgrade-mut/old-page/` with its `VERSION` replaced by `VERSION-x` in
     `sw.js` and `js/version.js`: `the reload runs the new page` fails;
  4. to a copy of `build/p7` in `build/upgrade-mut/no-shell/` without the `"./",` line of `ASSETS` in `sw.js`:
     `starts offline` fails.
  Put the four results in the task's report; `rm -rf build/upgrade-mut`.
- [ ] **Step 5: Check.** `make check`, the browser test, parity. Expected: exit 0; the browser test and parity as in
  Task 2 (the move changed no behaviour: same screenshot count, same parity line).
- [ ] **Step 6: Commit**

```bash
git add tools/e2e_lib.mjs tools/e2e_upgrade.mjs tools/e2e.mjs Makefile eslint.config.js
git commit --no-gpg-sign -m "Test: main's installed app updates to the new build: banner, reload, one cache, progress, offline"
```

---

### Task 4: Leftovers

Decision 9's items that change code or tests. Parity proves the tests' changes before it retires.

**Files:**

- Modify: `tools/e2e.mjs` (M3, M5, M6), `tools/domain/forms.test.ts`
- Move: `src/ui/actions/drawn.svelte.ts` → `src/ui/drawn.svelte.ts`; modify its importers
  (`src/ui/screens/Home.svelte`, `src/ui/screens/Stats.svelte`)

- [ ] **Step 1: The deep swipe pinned on the new side (M3).** In the word-list section, around `words-swipe-deep`,
  on a `NEW` run: the row at the middle of the viewport before the swipe's action is the row at the middle after it,
  check `swipe: deep in the list, the row in the middle of the view stays the same row (the new page)`.
- [ ] **Step 2: Waits on conditions (M5).** Phase 6's final fix wave turned the sleeps its review named into
  conditions; this step covers the ones it left that still gate a check (`tools/e2e.mjs` at phase-6 end: the
  `sleep(400)` before "leaving the screen as the row slides out still acts" (~1733), and ~1600, ~1689, ~1695, ~1717),
  and checks the result of the first backspaces' `type(…, listBack)` (~1632) so a timeout names its cause. The swipe section's `type()` helper (a sleep against the 150 ms
  debounce) waits for the list to show the search's rows; the `leave(); sleep(…)` loops after it wait for the state
  they then check (`progressOf(…)`, the row's presence) with `waitForFunction`. No screenshot moves.
- [ ] **Step 3: The reset confirm shot (M6).** Done in phase 6's final fix wave; nothing to do unless it is missing.
- [ ] **Step 4: `drawn.svelte.ts`** (M7) moves beside `context.ts` and `i18n.svelte.ts`; its header says it is a
  rune helper called while a component is set up.
- [ ] **Step 5: The lessons file is tracked.** In `tools/domain/forms.test.ts` the `existsSync` skip of the owner's
  verbs test goes (and its `t` parameter if unused). `git grep -n "currentTarget as" src` prints nothing (Decision
  9's closed row); if it prints something, name it in the report.
- [ ] **Step 6: Check.** `make check`, build, the browser test, parity. Expected: exit 0; Live gates each `1`, and
  `ok  swipe: deep in the list, the row in the middle of the view stays the same row (the new page)` in
  `build/p7-e2e.log`; parity: the same shot count as Task 3, the same accepted,
  `0 open … 0 stale`.
- [ ] **Step 7: Commit**, one per step that changed something (`Test: …`, `UI: …`), the files it touched only.

---

### Task 5: The docs describe the new layout

Text and comments only: the build stays byte-identical, so no browser test and no parity here.

**Files:**

- Modify: `AGENTS.md`, `README.md`, `docs/design/IMPLEMENTATION.md`, `docs/design/DESIGN.md`,
  `docs/design/ARCHITECTURE.md`, `docs/design/CONTENT.md` (line on what content work does not touch),
  `tools/parity.ts` (the citation, only if its bullet's words change)
- Modify (comments): `src/styles/base.css`, `src/styles/tokens.css` (they name `app/app.css` as a path: "main's
  `app.css`, before the switch")

- [ ] **Step 1: Keep the build to compare.** `cp -r build/p7 build/p7-before` (Task 4's build).
- [ ] **Step 2: AGENTS.md.**
  - The opening: the app is Svelte 5 and TypeScript built by Vite (ARCHITECTURE), Svelte's runtime compiled in and
    no other runtime dependency, the external-request sentence as it is; the "During the rewrite" paragraph goes;
    the sister project no longer shares the stack.
  - Layout: the `app/` rows go; rows for `index.html` (the page, Vite's input, loads `src/main.ts`),
    `public/manifest.webmanifest`, `public/icons/` (copied unchanged, same URLs), `tools/sw.template.js` (Decision
    2's rule; `build_app.py` fills in the version and the precache list), `tools/e2e_upgrade.mjs`,
    `tools/e2e_lib.mjs`, `src/ui/drawn.svelte.ts`; `vite.config.ts`, `src/main.ts`, `tools/e2e.mjs`,
    `tools/render_icons.mjs`, `tools/ui/*.test.ts` (no "every app.css rule"), `tools/build_app.py` rows updated.
  - Commands: `make e2e` / `e2e-run` (the app, no page), `make main-app` (what phones run), `make upgrade WEB=<dir>`;
    `make parity` stays, marked "until the merge".
  - Rules: "Everything shown from a set file is escaped text (`esc()` in `app.js`)" becomes: it is shown as text:
    Svelte escapes `{…}`, and ESLint refuses `{@html}`, `innerHTML`, `outerHTML` and `insertAdjacentHTML`
    (`tools/lint_guards.test.ts`). The drill and `startOne` rules name `src/app/run.ts` only. New: `make upgrade`
    before a merge that changes `index.html`, `public/`, `tools/sw.template.js`, `vite.config.ts` or
    `tools/build_app.py`. New: `app.js` in a comment means `main`'s interface before the switch (`3c79001`).
- [ ] **Step 3: README.md.** `make` builds from `index.html`, `src/` and `data/`; the `make upgrade` line; the
  `make parity` line stays until Task 6.
- [ ] **Step 4: IMPLEMENTATION.md** as Decision 6: the two "Where … differs" parts keep their bullets, reworded from
  `next.html` to the app, `make parity` in the past tense ("phase 6's `make parity` compared"); the service-worker
  bullet of "The screens" says what Decision 2 leaves; `## The switch`: the navigation rule, the old `next.html`
  address, the upgrade test and what it covers. If the `window.da1` bullet's first words change, `tools/parity.ts`'s
  citation changes with them.
- [ ] **Step 5: DESIGN.md.** The header's "same stack" sentence: the two apps share repository conventions, not the
  stack. §3: the `app/` row becomes rows for `index.html`, `public/`, `src/` (layers, ARCHITECTURE) and
  `tools/sw.template.js`. §9 "Stack": Svelte 5 and TypeScript, built by Vite, Svelte's runtime the one runtime
  dependency, compiled in; "Modules": the app layer and the screens as the app, not "the rewrite", no `app.js`.
- [ ] **Step 6: ARCHITECTURE.md.** The status line (complete on the branch, merged on the owner's go); phase 6's
  "phone check is still to come" sentence, if still there, as final review M1 words it; "Build": what was chosen
  (`index.html` at the root, `public/`, `tools/sw.template.js`); phase 7 "Done": the one page, the service worker's
  rule, the upgrade test and its two cases, parity retired before the merge (Task 6), and "Left after the switch":
  the deferred rows of Decision 9.
- [ ] **Step 7: Check.** `make check` (the citation test passes). Build into `build/p7`, then
  `diff -r build/p7-before build/p7` prints nothing (if it prints something, a comment survived minification or a
  non-comment changed: find which before going on); `rm -rf build/p7-before`.
  `git grep -nE "(^|[^/])app/(js|index|next|app\.css|sw\.|icons|manifest)" -- ':!docs/design/plans' ':!docs/design/ARCHITECTURE.md'`
  prints nothing; `git grep -n "next\.html" -- ':!docs/design/plans'` prints only ARCHITECTURE's phase history and
  IMPLEMENTATION's "The switch".
- [ ] **Step 8: Commit**

```bash
git add AGENTS.md README.md docs/design src/styles/base.css src/styles/tokens.css tools/parity.ts
git commit --no-gpg-sign -m "Docs: the app is the Svelte page; layout, commands, rules and design say so"
```

---

### Task 6: Up to date with main, the last runs, parity retired, the PR description

**Files:**

- Merge: `origin/main` into the branch (only if it moved)
- Delete: `tools/parity.ts`, `tools/parity.test.ts`, `tools/e2e_parity.mjs`
- Modify: `tools/e2e.mjs` (no reference run), `Makefile` (`parity` goes; `main-app`'s comment), `AGENTS.md`,
  `README.md`, `docs/design/ARCHITECTURE.md` (one sentence)
- Create (not committed): `build/pr-description.md`

- [ ] **Step 1: Up to date with main.** `git fetch origin`, then
  `git log --oneline $(git merge-base HEAD origin/main)..origin/main`. Empty: nothing to do. Otherwise
  `git merge --no-ff --no-gpg-sign origin/main`:
  - `data/`, `sets/`, `data/lessons/`, docs: as they come.
  - A change of `main` under `app/` (deleted here): the deletion stays, and the fix is carried by hand into the
    `src/` module that does that job now, with a unit test under `tools/<layer>/` that fails without it
    (ARCHITECTURE, "Phases"). A fix of `app/app.css` goes into the component or `src/styles/` file that holds the
    rule.
  - The merge commit's message lists what came and where each `app/` fix went. Name every carried fix in the report.
- [ ] **Step 2: The last runs with parity.** Build, `make check`, then `make parity WEB=build/p7` three times in a
  row and `make upgrade WEB=build/p7`. Expected: the same `parity:` line three times, `0 open … 0 stale`; Live gates
  each `1`, with the first four greps run on `build/p7-parity.log` (only the new app's run prints them);
  `upgrade: … no problems`. These are the proof the PR description quotes.
- [ ] **Step 3: Parity retires** (Decision 4).
  - The three files go; the Makefile's `parity` target, its `.PHONY` entry, help and comment go; `main-app` stays
    for `make upgrade`, its comment says so.
  - `tools/e2e.mjs`: `E2E_REF`, `REF`, `NEW` (its checks always run), `MAIN_BUILD` and its throw, `layoutOf` and
    `layout.json`, `dump` and `da1.json` (the `?debug` section keeps its checks), `problems.json` and the
    version masks go; `VERSION` stays (the update section reads it); `finish()` exits 1 on any problem;
    `E2E_NOW`, `E2E_SEED`, `E2E_TZ`, `E2E_STILL` and `texts.json` stay; the header says so.
  - AGENTS (rows and commands of parity), README (its line), ARCHITECTURE's phase-7 paragraph (parity retired
    before the merge; its last result, from Step 2).
  - `git grep -n "E2E_REF\|make parity\|parity\.ts\|e2e_parity" -- tools Makefile AGENTS.md README.md` prints
    nothing.
- [ ] **Step 4: Check.** `make check`, `make e2e-run WEB=build/p7` (the same build), `make upgrade WEB=build/p7`.
  Expected: exit 0; `no problems` with the screenshot count of Step 2's runs; Live gates' first four lines each `1`;
  `upgrade: … no problems`; Untouched prints nothing.
- [ ] **Step 5: Commit**

```bash
git add -A tools/parity.ts tools/parity.test.ts tools/e2e_parity.mjs tools/e2e.mjs Makefile AGENTS.md README.md \
  docs/design/ARCHITECTURE.md
git commit --no-gpg-sign -m "Test: parity with main retired before the merge; the browser test runs the app alone"
```

- [ ] **Step 6: The PR description** in `build/pr-description.md`, for a person: a title, then a few plain sentences
  or bullets on what changes (the interface is rebuilt in Svelte 5 and TypeScript, the learner sees the same app,
  stored progress and the backup are untouched) and why (ARCHITECTURE, "Why"); what the owner's phone will do (the
  banner, one tap). Everything else (the parity line, the upgrade result, carried fixes, the phases) in one
  `<details><summary>Details</summary> … </details>` block. No restating of the diff.
- [ ] **Step 7: Report and stop.** The commits since the phase-7 start, Step 2's lines, Step 4's lines, the PR
  description's path. Push nothing; the lead takes it from here.

## After Task 6 (the lead)

**Before asking for the go:**

1. On the phone's installed app: Settings → export a backup and keep the file (the safety net).
2. The phone's Settings → About version equals `curl -s https://artsiomkaval.com/deu-trainer/js/version.js`; if
   not, the owner opens the app, takes `main`'s own banner, and checks again (Decision 3).
3. `git log --oneline $(git merge-base HEAD origin/main)..origin/main` is still empty, or Task 6 Step 1 runs again
   (without parity, which is gone: `make check`, one `make e2e-run`, `make upgrade`).

**After the merge, once the workflow's `deploy` job is green:**

1. The live URL is the new app: `curl -s https://artsiomkaval.com/deu-trainer/` has a module script `js/index-…`
   and no `js/app.js`; `js/version.js` and `sw.js` carry the same new version; `manifest.webmanifest` and
   `icons/icon-192.png` answer 200; `next.html` answers 404.
2. A desktop browser in a fresh profile: the first-start window, then offline reload shows the app.
3. The phone: open the installed app (from the home screen); the update banner shows (at once, or after it comes
   back to the front); one tap; home shows the same counts as before; Settings → About shows the new version;
   in flight mode the app starts and a sitting works.
4. A backup round trip: export on the phone; import that file in the desktop profile at the live URL; home shows
   the phone's counts.
5. If any step fails: the lead reverts the merge on `main` (`git revert -m 1 <merge>`, pushed by the lead), which
   deploys `main`'s old app as a newer version; the phone takes it through the same banner, with its progress,
   which both apps read unchanged.

## Open questions (for the lead)

1. **Retire parity before the merge (Decision 4), or keep it opt-in?** Recommended: retire in Task 6 after its three
   final runs. Keeping it would need `main-app` to run Vite in the worktree and the reference run's `app.js`
   branches rewritten for a new-app-vs-new-app comparison, which serves no planned work.
2. **A parity run with `E2E_SEED=2` (final review, recommendation 2)?** It exercises other draws once, at the cost of
   one more parity run. Recommended: skip it under the owner's time rule; phase 4's run diff and `tools/app/` pin
   the draw order, and phase 6 proved seed 1 pixel by pixel. If wanted, run it once in Task 4 besides its normal
   run, counting only open differences.
3. **`tools/deploy/test-needs-deploy.sh`'s example paths** (`app/index.html`, `app/js/app.js`): left as they are
   (Decision 9). Recommended: leave them; if the lead wants them current, it is a two-path change in a file only
   the lead may approve.
