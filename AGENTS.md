# Deutsch A1 Wörter: notes for agents

An offline phone app (PWA) for learning the German A1 vocabulary, for Russian speakers. `docs/design/DESIGN.md` is the
specification; read it before changing behaviour. Sister project: `~/workspace/lebenindeutschland` (same stack, build
and conventions).

The app is plain HTML, CSS and ES modules: no framework, no bundler, no runtime dependencies, no external requests.
`make` writes `dist/deutsch-a1/`, served at `/deutsch-a1/` (the manifest and service worker scope assume that path).

## Layout

| Path                                                                           | What it is                                                                                       |
| ------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------ |
| `app/js/engine.js`                                                             | Learning rules (DESIGN 6): word state, answering, next exercise, RANDOM. Pure                    |
| `app/js/exercises.js`                                                          | Building exercises (choice, vowels, tiles, gap) and judging typed answers. Pure                  |
| `app/js/stats.js`                                                              | Per-day statistics, streaks, calendar grid. Pure                                                 |
| `app/js/store.js`                                                              | `localStorage` under `da1:v1:`, export, import with a strict check                               |
| `app/js/i18n.js`                                                               | Every interface string, Russian and English                                                      |
| `app/js/app.js`                                                                | UI, routing, time tracking, speech, service worker, `?debug` helpers                             |
| `app/sw.template.js`                                                           | Service worker; `tools/build_app.py` fills in the version and the precache list                  |
| `tools/build_app.py`                                                           | `data/` → `dist/deutsch-a1/` (words, sets, examples, translations, forms), version hash, `sw.js` |
| `tools/unit.test.mjs`                                                          | Unit tests of the pure modules (`make test`)                                                     |
| `tools/simulate.mjs`                                                           | Virtual learner against the engine and the real word list (`make simulate`)                      |
| `tools/e2e.mjs`                                                                | Headless Chrome run through every screen, light and dark (`make e2e`)                            |
| `tools/render_icons.mjs`                                                       | PNG icons from `app/icons/icon.svg` and `assets/icon-square.svg` (`make icons`)                  |
| `data/words.json`                                                              | The word list. **Contract, read-only**                                                           |
| `data/glosses.json`, `data/forms.json`, `data/examples/`, `data/translations/` | Content; written by the content agent (`docs/design/CONTENT.md`)                                 |

## Commands

```sh
make setup      # once: npm ci + uv sync
make            # build dist/deutsch-a1/
make serve      # http://127.0.0.1:8789/deutsch-a1/  (?debug: jump words to levels, shift the clock)
make check      # lint + unit tests; run before every commit
make e2e        # screenshots in build/e2e/ (CHROME=/path/to/chrome if not /usr/bin/google-chrome)
make simulate   # ARGS="--per-day 150 --acc 0.9 --days 200"
make format     # black, isort, eslint --fix, prettier
```

## Rules

- The content files may be missing, partial or half-written at any time; the build and the app must keep
  working (`build_app.py` skips what it cannot read). Never edit them from the app side.
- Word sets are data. No app code may depend on `important`, on "core"/"extra" or on there being two sets;
  a new set is one entry in `SETS` in `tools/build_app.py` plus its words.
- Engine, exercises and stats stay pure (no DOM, storage or clock); randomness comes in as `rng`. When you
  change a learning rule, change its unit test, run `make simulate` against the targets of DESIGN 9 and note
  any deviation in the README.
- Interface text lives only in `app/js/i18n.js`, for every language in `LANGS`; the unit tests check keys,
  placeholders and plural forms.
- The progress shape (`learn`, `days`, `settings`) is checked strictly on import (`checkBackup` in
  `store.js`). A change needs a migration for stored data and an update of the check and its test.
- Phone first: check `make e2e` screenshots (390×844, light and dark) after visual changes, with long words
  such as "Sehenswürdigkeit", "Auf Wiederhören", "siebenundzwanzigst".
- Python: black and isort (line length 120), pyright, standard library only. JS/CSS/HTML/JSON/Markdown:
  Prettier (width 120), ESLint recommended rules.
- `dist/` is served live by a systemd user service at port 8788, so `make` (and `make e2e`, which builds)
  deploys. To try a build without deploying it, use `python3 tools/build_app.py <out-dir>/deutsch-a1` and
  serve `<out-dir>` on another port. Tests and `make serve` use port 8789. The owner has real progress in `localStorage`: never change
  the `da1:v1:` keys or the stored shape without a migration; `tools/fixtures/progress-v1.json` (progress
  written by an earlier version) must keep loading unchanged (unit and e2e tests check it).
- Never commit `build/` or `dist/`.
