# Deutsch Trainer (deu-trainer): notes for agents

An offline phone app (PWA) for learning German words, for Russian speakers. `docs/design/DESIGN.md` is the
specification; read it before changing behaviour. Sister project: lebenindeutschland, which shares the repository
conventions but not the stack (ARCHITECTURE, "Relation to lebenindeutschland").

The app is Svelte 5 and TypeScript, built by Vite (`docs/design/ARCHITECTURE.md`). Svelte's runtime is compiled
into the bundle; there is no other runtime dependency, and no external requests except the ones the learner
starts: Add and Resync of a set from a link, including the preset links of the owner's two sets, his lessons and the
pronouns (`sets.LESSONS_URL`, `sets.PRONOUNS_URL`, `raw.githubusercontent.com`), and the AI provider's calls of the
speaking practice on Drills (DESIGN 23: a card's check or question, Settings' key check; only with the learner's own key); the service
worker never caches another origin. The code is in layers, which `eslint.config.js` enforces (ARCHITECTURE, "Layers"): `src/domain/`
(pure), `src/data/`, `src/platform/`, `src/i18n/`, `src/app/` and the screens in `src/ui/`. `make` writes the app
into `dist/`, served locally at the root of `http://127.0.0.1:8789/`; the public copy is at the root of
`https://deu.artsiomkaval.com/`. No file names the path: the manifest and the service worker scope are relative, so
one build works at any path.

## Who does what (owner's rule)

The main session is the lead: it talks to the owner, writes the design (`docs/design/`), hands out the work,
reviews the results and deploys. It does not do the work itself:

- **Opus** agents write and fix code (app, tools, tests).
- **Sonnet** agents write and proofread texts: translations, glosses, checking and correcting sentences.
- **Haiku** agents generate example sentences in bulk.

The lead reviews every result before it goes live and sends it back to the same kind of agent for fixes.

A change to stored progress, the schedule, keys or the service worker also gets an independent review by a fresh agent
before it reaches `main`: `docs/design/REVIEW.md` (when, the loop, the reviewer's report).

## Layout

| Path                                                    | What it is                                                                                                       |
| ------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `src/domain/engine.ts`                                  | Learning rules (DESIGN 6, 11.2, 14–17): word state, the paths (`TRACKS`), sittings, next exercise, RANDOM. Pure  |
| `src/domain/fsrs.ts`                                    | The review schedule's memory model (DESIGN 14.1): a port of the FSRS 6 formulas of py-fsrs (MIT). Pure           |
| `src/domain/exercises.ts`                               | Building exercises (choice, vowels, tiles, gap, `art`, sentence cards); judging answers and marks; spelling      |
| `src/domain/types.ts`                                   | Types of the data (`learn`, `days`, `settings`, `drills`), in code and as stored (`Stored*`); a set file, a word |
| `src/domain/forms.ts`                                   | Verbs with forms (DESIGN 11) and past cards (16): tables, regular patterns, step-7 sentences, word lookup. Pure  |
| `src/domain/drills.ts`                                  | Drills by topic (DESIGN 12): the topic registry, items of a topic, what is asked next, the record update. Pure   |
| `src/domain/stats.ts`                                   | Per-day statistics, streaks, calendar grid. Pure                                                                 |
| `src/domain/skills.ts`                                  | Skills by drill topic over seven days (DESIGN 24): first answers, accuracy, misses, Home's practice. Pure        |
| `src/domain/ai.ts`, `speak.ts`                          | The AI's providers, request, statuses, usage (DESIGN 23.5); speaking's prompts, checks, history, day counts      |
| `src/domain/sets.ts`                                    | Word sets (DESIGN 10): set file check, learning order, what changed, links. Pure                                 |
| `src/data/store.ts`                                     | The stored progress: `localStorage` `da1:v2:` through `KeyValue` (`ports.ts`), checked on load; export, import   |
| `src/data/stored.ts`                                    | The stored records' short keys (`s`, `iv`, `ms`, `n`…) to the code's names and back: decode, encode, same JSON   |
| `src/data/backup.ts`                                    | `checkBackup`: the strict check of a backup (format 2) before import, `readBackup`; `SETTING_CHECKS` of settings |
| `src/data/addedSets.ts`                                 | The added sets through `RecordStore` (`ports.ts`): IndexedDB `deu-trainer`, store `sets`, in the order added     |
| `src/data/setFiles.ts`                                  | Set files through `Fetch` (`ports.ts`): built-in index and files (checked), a set link; a failure as a code      |
| `src/data/ai.ts`                                        | The AI client over `Fetch`: timeout, retries, usage, the request log; the key comes from the caller              |
| `src/data/keys.ts`                                      | The AI keys' vault `da1:ai:vault` (DESIGN 23.6): format, check, keys in memory for an hour, the setup            |
| `src/data/ports.ts`                                     | What data needs from the browser: `KeyValue`, `RecordStore`, `Fetch`, `Cipher`, `Passkey`; platform has them     |
| `src/platform/storage.ts`                               | `localStorage` as data's `KeyValue`                                                                              |
| `src/platform/indexeddb.ts`                             | IndexedDB as data's `RecordStore`: opens on the first call, again after a failed, blocked or closed one          |
| `src/platform/fetch.ts`                                 | The browser's `fetch` as data's `Fetch`                                                                          |
| `src/platform/cipher.ts`, `src/platform/passkey.ts`     | WebCrypto (PBKDF2, HKDF, AES-GCM) as data's `Cipher`; WebAuthn with PRF as its `Passkey`                         |
| `src/platform/clock.ts`                                 | The clock, shiftable by days with `?debug`; the shift stored under `da1:debug:shift` through `KeyValue`          |
| `src/platform/timers.ts`, `src/platform/speech.ts`      | `setTimeout` as the app's `Timers`; the German voice of speech synthesis as its `Speech`                         |
| `src/platform/updates.ts`                               | The service worker as the app's `Updates`: registration, a waiting or installing worker, the check, the reload   |
| `src/i18n/ru.ts`, `src/i18n/en.ts`                      | Every interface string, Russian and English; English has exactly Russian's keys (the type `Strings`)             |
| `src/i18n/i18n.ts`                                      | The interface languages (`LANGS`), `t`/`tn` with the keys as a type, number, day and duration formats            |
| `src/app/app.ts`, `context.ts`, `ports.ts`              | `createApp` over data and the ports (clocks, timers, speech, updates, `?debug` shift); the shared state          |
| `src/app/observable.ts`, `codes.ts`                     | Stores over one change signal (every command ends with `changed()`); the codes the app returns (i18n keys)       |
| `src/app/catalog.ts`                                    | The loaded sets and words: order, lookups, sentences and translations, past and present cards, switching a set   |
| `src/app/shell.ts`, `time.ts`                           | Tabs and routing, toast, first-start window, update banner and check; time tracking                              |
| `src/app/run.ts`, `flow.ts`                             | The run (learn, RANDOM, drill, try): its view and commands; its inner steps (start, next, record an answer, end) |
| `src/app/answers.ts`, `inputs.ts`                       | The answering commands over the domain's judging; an answer edited before "check", `checkable`, the marks        |
| `src/app/exercise.ts`, `feedback.ts`                    | Building an exercise (a switch over every exercise id); the badge and the sheet                                  |
| `src/app/marks.ts`                                      | "I know this", "Learn again" and "Put off for an hour" (DESIGN 17) with their undo                               |
| `src/app/home.ts`, `statistics.ts`                      | Home, the done screen and the Drills screen; the statistics, as views                                            |
| `src/app/words.ts`, `peek.ts`                           | The word list and card, the swipe's action; the card of a word tapped in an example                              |
| `src/app/speak.ts`, `ai.ts`                             | Speaking (a Drills entry): cards, turns, the AI's check, history (DESIGN 23); `ask` and Settings' AI block       |
| `src/app/settings.ts`, `sets.ts`, `debug.ts`            | Settings, export and import; the Sets screen; `?debug`'s `da1` helpers and the card's debug buttons              |
| `src/ui/App.svelte`, `context.ts`, `i18n.svelte.ts`     | The shell: bars, view, toast, banner, modal, peek, document listeners; the app as context; the live language     |
| `src/ui/drawn.svelte.ts`                                | A screen drawn at set moments: Home and Statistics take a new view after a tap, a key or the foreground          |
| `src/ui/text.ts`, `layout.ts`, `icons.ts`               | Text from the app's codes and values; classes from what an exercise shows; the icons as data                     |
| `src/ui/screens/`, `exercises/`, `parts/`               | One component per screen, per exercise type, per piece shared by screens (badge, sheet, example, forms…)         |
| `src/ui/screens/Speak.svelte`                           | The speak screen's pages; `parts/SpeakResult.svelte` the AI's check, `parts/TapText.svelte` its words tappable   |
| `src/ui/exercises/Sentence*.svelte`                     | A sentence card's levels 1–5 (DESIGN 15.2): Choice, Order, Blanks, Typing (`sh` with the first letters, `sw`)    |
| `src/ui/actions/`                                       | The keyboard map, the swipe, the search's debounce, focus, the typed fields, the viewport, the page, the export  |
| `data/speaking/cards.json`                              | The speaking cards (DESIGN 23.2), bundled through `src/main.ts`; every word an A1 word (a test checks)           |
| `src/styles/tokens.css`, `base.css`                     | Colours, radii, text sizes and gaps as custom properties; the page and the pieces several components share       |
| `src/main.ts`, `src/version.d.ts`, `src/styles.d.ts`    | Composes data, platform, app and ui for `index.html`; `window.da1` with `?debug`; `js/version.js` at run time    |
| `index.html`                                            | The page, Vite's input: loads `src/main.ts`; links the manifest and the icons outside Vite (`vite-ignore`)       |
| `public/manifest.webmanifest`, `public/icons/`          | The manifest, the icons and `fonts/` (Nunito, its OFL licence), copied unchanged by Vite to the same URLs        |
| `tools/sw.template.js`                                  | Service worker: a navigation gets its cached copy, else the cached `./`; `build_app.py` adds version and files   |
| `vite.config.ts`, `svelte.config.js`                    | Vite builds `index.html` and copies `public/`; `build_app.py` runs it                                            |
| `tsconfig.json`, `tsconfig.tools.json`                  | `src/` without Node types; `tools/**/*.ts` and `vite.config.ts` with them (`make typecheck`)                     |
| `eslint.config.js`                                      | ESLint for `src/`: layers, no HTML from strings, no browser globals outside `platform` and `ui` (ARCHITECTURE)   |
| `tools/build_app.py`                                    | Runs the pinned Vite (`make setup` first), then `data/` → `dist/`, `sets/`, version hash, `sw.js`                |
| `tools/test_build_app.py`                               | Tests of the build: shipped sentences, set files, the owner's sets, a whole build, `public/` without dotfiles    |
| `tools/builtin_sets.mjs`, `tools/builtin_sets.d.mts`    | The built-in sets of a build through the app's check, for the tools outside the browser; its types               |
| `tools/check_sets.mjs`                                  | The app's set check on files (`make check-sets`; `build_app.py` runs it)                                         |
| `tools/domain/*.test.ts`                                | Unit tests of the pure modules, a file each: engine, fsrs, exercises, stats, sets, forms, drills (`make test`)   |
| `tools/data/*.test.ts`                                  | Tests of the stored progress (JSON byte for byte, failing storage), the backup check, sets, AI, the keys' vault  |
| `tools/test-helpers.ts`, `tools/test-built.ts`          | What the unit tests share: word states, fixtures, stand-in storage; the built-in sets, built once per test file  |
| `tools/i18n/strings.test.ts`                            | Tests of the interface strings: keys, placeholders, plural forms, fallbacks, formats                             |
| `tools/platform/clock.test.ts`                          | Test of the `?debug` clock: real time without it, the stored shift with it, failing storage                      |
| `tools/platform/indexeddb.test.ts`                      | Test of the IndexedDB store over a stand-in: one connection, opened again when it closes                         |
| `tools/app/*.test.ts`, `tools/app/harness.ts`           | Tests of the app layer over `harness.ts`: a booted app over stand-ins, every store checked                       |
| `tools/ui/*.test.ts`                                    | Tests of ui's modules without the DOM: texts, keys, swipe, debounce, layout; the radius, text and gap tokens     |
| `tools/ts-hooks.mjs`, `tools/ts-register.mjs`           | The `.ts` hook every Node script of `tools/` runs with (the Makefile's `NODE`; IMPLEMENTATION.md)                |
| `tools/lint_guards.test.ts`                             | Tests that the ESLint rules for `src/` reject what they must                                                     |
| `tools/node_hook.test.ts`                               | Tests that every Node script of `tools/` runs through the `.ts` hook                                             |
| `tools/simulate.mjs`                                    | Virtual learner against the engine and the built sets (`make simulate`)                                          |
| `tools/e2e.mjs`                                         | Headless Chrome through every screen, light and dark, an accessibility audit at each screenshot                  |
| `tools/e2e_lib.mjs`                                     | What the browser tests share: the host's serving (`serveFile`), `testServer`, the frozen clock, the problems     |
| `tools/e2e_upgrade.mjs`                                 | The installed app phones run updated to a build: three cases, open, cold and killed (`make upgrade`)             |
| `tools/render_icons.mjs`                                | PNG icons from `public/icons/icon.svg` and `assets/icon-square.svg` (`make icons`)                               |
| `assets/icon-square.svg`                                | The full-bleed icon source: the maskable and the Apple touch icon (not built)                                    |
| `tools/verbs_pdf.mjs`                                   | A printable list (PDF) of the verbs of a set file, classified as the app does                                    |
| `tools/serve.py`                                        | Serves a build on the local network with no-cache answers (the owner's phone check, port 8795)                   |
| `tools/fsrs_vectors.py`                                 | Test vectors of the reference FSRS (py-fsrs) for `fsrs.ts`; needs the package, so not part of `make check`       |
| `tools/fixtures/`                                       | Stored progress, a learner backup (format 2), a sample set, verbs with forms, sentence and past cards, FSRS      |
| `sets/`                                                 | The owner's own set files (`docs/SET_FORMAT.md`), served at `sets/` next to the app                              |
| `data/words.json`                                       | The word list: hand-maintained source data (ids, word, pos, `set`, article, plural, frequency, rank)             |
| `data/glosses.json`, `data/conj.json`                   | Russian gloss of every word; present tense of the built-in verbs                                                 |
| `data/forms.json`, `data/adjectives.json`               | Forms of every word; written by `tools/content_forms.py` from `words.json` and `conj.json`                       |
| `data/examples/`, `data/translations/`                  | Example sentences and their Russian translations (`docs/design/CONTENT.md`)                                      |
| `tools/validate_words.py`, `tools/validate_examples.py` | The gates for the word list and the content (`make validate`, part of `make check`)                              |
| `tools/content_forms.py`, `content_conj.py`             | Writes `data/forms.json` and `data/adjectives.json`; the present tense of verbs that it uses                     |
| `tools/content_status.py`                               | How far the content work is: glosses, forms and sentences per built-in set                                       |
| `data/lessons/`, `tools/build_lessons.py`               | The owner's sets' sources, `data/lessons/<id>/`: words, sentences; `build_lessons.py --set <id>` writes the set  |
| `tools/test_build_lessons.py`                           | Tests of that build: `mix` off (the order of `words.json`) and on (the even spread, a past card after its verb)  |
| `tools/validate_lessons.py`                             | The gate for a set's sentences (`--set <id>`): LESSONS.md, the built-in rules for copied words, `check`          |
| `tools/test_validate_lessons.py`                        | Tests of that gate: the words a written sentence may use, a past card's sentences, a set's `check`, `--set`      |
| `wrangler.jsonc`                                        | The Cloudflare Worker `deu-trainer` (static assets only); a template that `tools/deploy/deploy.sh` fills in      |
| `tools/deploy/`                                         | `deploy.sh` and the pinned wrangler (`package.json`, `package-lock.json`) used by `make deploy` and the workflow |
| `.github/workflows/deploy.yml`                          | Push to `main`: check, build, deploy (unless only lessons changed). `lezeroq/**`, `dependabot/**`: check only    |
| `.github/dependabot.yml`                                | Weekly batched PRs: npm (app, wrangler) minor+patch, majors, security; actions one. Wait 7 days, npm major 30    |
| `tools/deploy/test_workflow.py`                         | Tests that the workflow runs nothing but `check` off `main` (part of `make test`)                                |
| `Makefile`                                              | Every command below (`make help` lists them); the Node scripts run through the `.ts` hook (`NODE`)               |
| `package.json`, `pyproject.toml`                        | Svelte, the one runtime dependency, and the pinned build and test tools; the Python formatters (`uv`)            |
| `docs/`                                                 | The set format, the design, the implementation notes, the content, lessons, pronouns and review guides           |

## Commands

You need GNU make 4.3 or newer, Python 3.11 or newer (standard library only) and Node 22 or newer. `uv` and Google
Chrome are only needed for linting and the end-to-end test. The build works with whatever content exists.

```sh
make setup      # once: npm ci + uv sync
make            # build the app into dist/
make serve      # http://127.0.0.1:8789/  (?debug: jump words to levels, shift the clock)
make typecheck  # tsc on both tsconfigs + svelte-check (part of make lint and make check)
make check      # lint, type check, unit tests, data validators; run before every commit
make e2e        # build, then the app in headless Chrome: screenshots in build/e2e/ (CHROME=/path/to/chrome)
make e2e-run WEB=<dir>   # the same against the build in <dir>, without building (no deploy)
make main-app   # the app phones run (MAIN_REF, default main), built from a detached worktree into build/main/
make upgrade WEB=<dir>   # main-app, then that installed app updated to the build in <dir> as a phone does
make check-sets # the app's set check on sets/*.json
make validate   # word list, glosses, forms, conj, sentences and translations (part of make check)
make deploy-dry-run  # build into build/deploy/site/ + wrangler deploy --dry-run (no token needed)
make deploy     # build + upload; needs the settings and the token from the environment or an env file outside the repo
make simulate   # ARGS="--per-day 150 --acc 0.9 --days 365 --seed 1 [--forget 0.7] [--target 0.95]"
make format     # black, isort, eslint --fix, prettier
```

## Rules

- The content files may be missing, partial or half-written at any time; the build and the app must keep
  working (`build_app.py` skips what it cannot read). Never edit them from the app side. A built-in set that the
  app's set check rejects fails the build; an own set (`sets/*.json`) is a warning.
- Word sets are data. No app code may depend on a word's `set` field, on "core"/"extra", on particular set ids or on
  there being two sets; a new built-in set is one entry in `SETS` in `tools/build_app.py` plus its words. A
  word is identified by `<set id>:<word id>`; built-in word ids (`w0001` …) and set ids never change.
- Everything shown from a set file is shown as text: Svelte escapes `{…}`, and ESLint refuses `{@html}`,
  `innerHTML`, `outerHTML` and `insertAdjacentHTML` (`tools/lint_guards.test.ts`).
- Verbs with forms (DESIGN 11): `conj` alone makes a word a forms word (never `pos`, a set id or a group). The
  engine is told the path of each word through `track(id)` in its context, which asks `forms.trackOfWord(word)`,
  the one rule for it (the catalog, `tools/simulate.mjs` and the tests; no copies): "forms" (a verb with irregular
  persons to drill, `forms.drillSlots`: a vowel-change verb (`forms.vowelChange`) only du, or du and er),
  "formsRegular" (none: steps 0–4 and 7) or "word"; a word without `conj`
  follows exactly the rules of DESIGN 6. A forms word keeps the stored shape: `step` (stored `s`) goes up to 7 and
  `reviewBits` (stored `p`) is 0 (one right answer completes step 7; `reviewBits` holds only a word's 5/5a bits). The
  e2e test reaches every step with `da1.setLevel(id, step, reviewBits)` and repeats a sitting with `da1.again(id)`.
- Past cards (DESIGN 16): `pos: "past"` alone makes a past card (never a set id, a group or a word id), and `isPast`
  is asked before anything else. `track(id)` is "past" (irregular Präteritum slots, `forms.pretIrregularSlots`:
  steps 0–7, exercises `0`, `pc`, `pp`, `pt`, `pf`, `fc`, `ft`, `fs`) or "pastRegular" (steps 0–4 and 7). The
  catalog keeps `pret`, `aux`, `pp` and `wrong` on the word, `of` as the present card's key, infinitive and gloss
  (shown also when that card is off), and derives `forms` (`forms.pastWordForms`); the Perfekt is never stored.
  Levels 1–2 draw on the choice screen (`screen` "1"), 3–4 on 5a's (`exercise.PAST_LEVELS`), judged by
  `forms.judgeForm`; the sittings and step 7 read `pret` for `conj`. The lookup takes a past card's Präteritum and
  participle, never its helper. A past card keeps a forms word's stored shape. The e2e test uses
  `tools/fixtures/past-set.json`.
- Sentence cards (DESIGN 15): `pos: "sentence"` alone makes a word a sentence card (never a set id, a group or a
  word id). `track(id)` is "sentence" (steps 0–5, exercises `0`, `sc`, `so`, `sg`, `sh`, then `sw` at step 5 and in
  every review); its level is `levelOf("sentence", step)`, as for any word. The catalog drops its `a`, `pl`, `fem`,
  `forms`, `conj` and `ex`, keeps it out of the tapped-word lookup and out of a word's level-1 options; its level 1
  takes the other enabled sentence cards (other enabled words fill up to three options); level 3's last blanks are
  kept in memory only (`lastBlanks`). Typed answers go through `exercises.checkSentence`: a pass with typos is
  right, and the sheet marks those words. The e2e test reaches every step with `da1.setLevel(id, step)`.
- Drills (DESIGN 12): a topic is one entry of `TOPICS` in `src/domain/drills.ts` (`id`, `items(words, progress)`,
  `exercise(item)`) plus its name `drill.<id>` (`drillKey(id)`) in `src/i18n/`; no other code names a topic id.
  Topics: `articles` (learned nouns with an article, exercise `art`) and `forms` (every slot of a learned verb with
  `conj`, and every Präteritum slot of a learned past card, `ft`). The drill run (mode `"drill"`, `src/app/flow.ts`) builds
  whatever exercise `exercise(item)` names with `buildExercise(id, ex, item)`, and its answers go through
  `flow.record` / `flow.recordSlot` to `drillAnswer()`: the item's record (`drills`, a stored part, optional in the
  backup) and the day's statistics, never `learn` (no tick, no `answers`/`wrongAnswers`, no queue).
- Skills (DESIGN 24): only an answer the app graded for that skill counts (a drill's, the article picked at 3, 4 and
  5a, a sitting's slot), through `skill()` in `src/app/flow.ts`, into `skills` (a stored part, optional in the
  backup, 14 days kept); the first in a run counts in the day, every one is the item's latest. Home's practice is a
  drill of the misses (`beginDrill(topic, keys)`) and never touches `learn`.
- Put off for an hour (DESIGN 17): a word with `snoozedUntilMs > now` (stored `sn`) is out of the queue. Count active,
  young or review-stage words only through `engine.isActive(e, now)` with the clock (the context's `now`), never by
  `due === null` alone. A card's last seven answers (`recentWrongBits`, stored `wr`, optional, `engine.noteAnswer`)
  move only in mode `"learn"`, never with the level-0 card, and nothing of the schedule reads them.
- The translation stays on (DESIGN 18): `settings.tr` (optional) is changed only by the bulb of a sentence a word is
  put into (`run.gapHint` on level 5, `run.formsHint` on step 7); `run.hint` (the card, the sheet) never touches it.
  A new exercise opens its sentence's translation in `build` (`src/app/flow.ts`), for every mode.
- The article (DESIGN 20): levels 3, 4 and 5a always ask it (`exercises.asksArticle`, no setting).
  `settings.forgiveArticle` (optional) makes a right word with a wrong article right (`exercises.answerWithArticle`,
  applied in `src/app/answers.ts`, which adds the picked article to the given word) with the warning note `fb.article` on the
  sheet; the article exercise `art` and the drills never forgive. On 5a `der`, `die` or `das` typed in front of the
  word is the pick (`exercises.splitArticle`, DESIGN 21). The old setting `articles` is the one exception to "no
  backward compatibility" below: `checkBackup` still accepts it (true or false) and the store drops it at the start
  and on import.
- Levels (DESIGN 5): the learner only ever sees levels 0–5 with letters for optional ones (5a, a verb's 1a and
  4a), counted in six buckets. Show a word's level only through `engine.levelOf(track, step)`; never print the
  internal `step` or a counter (right sentences, mistakes) on a learner's screen.
- The review schedule (DESIGN 14): `src/domain/fsrs.ts` holds only the formulas of the reference (py-fsrs, FSRS 6,
  default parameters) and is tested against `tools/fixtures/fsrs-vectors.json`, which `tools/fsrs_vectors.py` makes
  from the reference package (its header has the command; run it only when the port changes). The engine owns what the
  app adds: the target from the context (`settings.retention`, absent = 0.95), `MAX_IV = 180`, `MATURE_IV = 21`
  (mastered: count words by `wordStatus`, never by `intervalDays` directly) and the state of 14.2 (`stability`,
  `difficulty`, `lastReviewDay`, stored `st`, `df`, `lr`: a learned word always has them). A drill answer never
  touches them.
- The article exercise (DESIGN 13, exercise id `art`, `exercises.hasArticleExercise`) is no level: its badge is
  "Артикль" (in a drill the topic's name), and its answer never reaches `engine.ts` or `learn`. It runs through
  the normal exercise screen: `buildExercise(id, "art")` builds it, `flow.record` takes the answer. It is the
  exercise of the drills' `articles` topic. `startOne(id, ex, mode)` in `src/app/run.ts` opens one
  exercise of one word; mode `"try"` (?debug, the word page of a noun) stores and counts nothing and goes back.
- Engine, exercises, drills and stats stay pure (no DOM, storage or clock); randomness comes in as `rng`. When
  you change a learning rule, change its unit test, run `make simulate` against the targets of DESIGN 9 and 14.7
  and note any deviation in `docs/design/IMPLEMENTATION.md`.
- Judging an answer is a domain rule with its unit test (`exercises.judgeTyped`, `answerWithArticle`, `emptyGap`,
  `checkBlanks`, `tileMarks`, `orderMarks`; `forms.judgeSlot`, `judgeGaps`); `src/app/answers.ts` only applies the
  result to the exercise (a note, one more try, the answer). ui draws what the app judged: the view's `marks` (the
  green and red places of an answered exercise) and `checkable` ("check" can be pressed), never a judgment of its own.
- Parts changed in place: the app changes parts of the live exercise in place (`ex.vowels.filled`, `ex.tiles.used`,
  `ex.sit.results`). ui never writes to a view and reads such a part through the store's value in its markup; a
  `$derived` or `{@const}` over the part alone never updates.
- The run's inner steps (`flow.ts`: `begin`, `advanceRun`, `record`, `recordSlot`, `nextSlot`, `goOn`, `endRun`) have
  no guard and no name of a `Run` command; a command checks that its button or key is there, then calls them.
- Commands are total: a command does nothing, and saves nothing, where its button or key is not there for the
  learner (another screen, no run or exercise, under the peek's backdrop, a disabled button). It checks that
  itself, and its app test shows that such a call changes nothing.
- A new exercise or screen fails the type check until each list has it: `buildExercise`'s switch and the sheet's
  `rightAnswer` (`unreachable`), `Exercise.svelte`'s `SCREENS` and `BARS`, `actions/focus.ts`'s `TYPED`, and its
  `level.<id>` string. A new path is a `TRACKS` entry: its steps, exercises, `review` and `reviewEx` (the exercise of
  its last step; null only for a word's 5 and 5a); the engine branches on those, never on a path's name.
- No texts that explain the interface (legends, how-to hints, notes on what a screen does): the owner does not
  want them. Facts about a word or a set are fine.
- Interface text lives only in `src/i18n/`, for every language in `LANGS`; the type check holds every language to
  Russian's keys, and `tools/i18n/strings.test.ts` checks keys, placeholders and plural forms, and that every key is
  used (a key built from a value, such as `` `tab.${tab}` ``, needs its family's prefix in `BUILT` there).
- The progress shape (the seven stored parts of `src/data/store.ts`: `settings`, `learn`, `days`, `drills`, `speak`,
  `skills`, `ai`; the backup has all but `ai`) and the backup (format 2) are checked strictly on
  import (`checkBackup` in `src/data/backup.ts`); a change needs an update of the check and its test. Every setting
  has one entry in `SETTING_CHECKS` (`src/data/backup.ts`, typed by `Settings`): the backup check and the store's
  reading of the stored settings both use it, so a value that fails it is never in `S.settings`. A stored part or
  field that is no object is read as empty.
- Saving (DESIGN 21): a command marks the parts it changed with `c.save(...)`; they are written once, when it ends
  (`hub.changed()`, or `c.flush()` for a command that draws nothing). A write that fails shows "save.fail" once per
  visit. Views only read: waking due words (`c.wake()`) belongs to the commands that show home or the statistics.
  A `storage` event from another copy of the app goes to `shell.storageChanged`, which takes the stored parts. The
  app tests' harness fails a test that reads a screen a command changed without `hub.changed()`; a test that changes
  the state itself calls `h.sync()`.
- The undo of a mark (DESIGN 17, 21) acts only while its toast shows and never on the word on the screen
  (`marks.undoOffered`). A command that starts a run, stores or deletes a set, resets or imports the progress calls
  `marks.dropUndo(c)`. An async command checks its conditions again after each `await` (the screen, the run).
- The catalog owns its list of sets: change it only through `setList`, `putAdded` and `remove`, which rebuild.
- Phone first: check `make e2e` screenshots (390×844, light and dark) after visual changes, with long words
  such as "Sehenswürdigkeit", "Auf Wiederhören", "siebenundzwanzigst".
- Python: black and isort (line length 120), pyright, standard library only. JS/CSS/HTML/JSON/Markdown:
  Prettier (width 120), ESLint recommended rules.
- `make` writes `dist/`; the systemd user service at port 8788 serves another folder,
  so nothing here goes live by building. A branch build goes to `build/`, never to `dist/`: run
  `python3 tools/build_app.py build/<name>`, serve `build/<name>` on another port, and test it with
  `make e2e-run WEB=build/<name>`. Tests and `make serve` use port 8789 (e2e also 8790); the owner's phone check
  serves a build with `tools/serve.py` on port 8795.
- No backward compatibility (owner's rule, DESIGN 10.2): the app is the owner's own and knows one shape of
  progress, the current one. Never add code for an older shape: no migration at start, no conversion on
  import, no "ran once" marker, no wider range in the backup check, no fixture or test of an old shape. When a
  change breaks stored progress or the backup, say so to the lead before it goes live: the owner exports a
  backup, it is converted once by a script that is not committed, and the owner imports the result.
- `data/words.json` is source data, edited by hand; `tools/validate_words.py` must pass. Ids are never
  renumbered or reused. A word's `set` decides its built-in set; moving a word to another set changes its
  progress key (`<set id>:<word id>`), so a change of the split is a breaking change (the rule above). After a
  change of a noun's plural or a verb's `conj`, run `python3 tools/content_forms.py`.
- `make deploy` publishes to the Cloudflare Worker `deu-trainer`; a push to `main` deploys through
  `.github/workflows/deploy.yml`, and a push to a `lezeroq/**` or Dependabot's `dependabot/**` branch only runs its
  check job (`make check` and the browser test). The Worker's custom domain (`DEPLOY_HOST`) is made once by hand in the
  dashboard, and deploys never touch routes. The site holds the app at its root. Do not change `wrangler.jsonc`,
  `tools/deploy/` or the workflow without the lead.
- A push to `main` that changes only `sets/` or `data/lessons/` is checked but not deployed
  (`tools/deploy/needs-deploy.sh`); the app gets the lessons set from GitHub with Resync, and the copy under
  `sets/` on the site is only as new as the last deploy.
- `build/deploy/` is what gets uploaded; never put secrets in the repo; every push to `main` that changes more than
  the lessons goes live.
- Never commit `build/` or `dist/`.
- Run `make upgrade WEB=<dir>` before a merge that changes `index.html`, `public/`, `tools/sw.template.js`,
  `vite.config.ts`, `tools/build_app.py`, `package.json` or `package-lock.json` (a dependency change can change the
  build): it updates the installed app phones run (`main`) to the build.
- No comment or test name cites the old interface (`app.js`, before the switch to Svelte, `main` at `3c79001`): say
  what the code does in its own terms, or name the DESIGN section. A behaviour first copied from it (Home and the
  statistics drawn at set moments, `src/ui/drawn.svelte.ts`; the order of random draws) is described as what it is.
