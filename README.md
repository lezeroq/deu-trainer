# Deutsch A1 Wörter

An offline phone app (PWA) for learning the German A1 vocabulary, for Russian speakers. One user, no backend: all
progress stays on the device.

- 1,971 words in two sets: the 876 core words (on by default) and 1,095 additional words (off by default). Sets are data
  (`data/sets.json` in the build), so an A2 set later needs no app change.
- Seven exercise levels: card, choice of two, vowels, letter tiles, letter tiles with extra letters, the word in
  a sentence gap, and recall from the gloss. Then day-based reviews of up to 5 days, a RANDOM mode, statistics
  with a GitHub-style calendar.
- A light-bulb hint shows the Russian translation of an example sentence, where one exists.
- Russian (default) and English interface, light and dark theme, German speech when the browser has a voice.

## Build and run

You need GNU make 4.3+, Python 3.11+ (standard library only) and Node 22+; `uv` and Google Chrome only for
linting and the end-to-end test.

```sh
make setup      # once: npm ci + uv sync (linters, formatters, e2e driver)
make            # build dist/deutsch-a1/ from app/ and data/
make serve      # http://127.0.0.1:8789/deutsch-a1/   (add ?debug for the test helpers)
                # (port 8788 is the live service that serves dist/ on the owner's machine)
make check      # lint (black, isort, pyright, eslint, prettier) + unit tests
make e2e        # click through every screen in headless Chrome; screenshots in build/e2e/
make simulate   # play a virtual learner against the engine and print the queue numbers
```

The build works with whatever content exists: `data/glosses.json`, `data/forms.json`, `data/examples/*.json` and
`data/translations/*.json` may be missing, partial or half-written; the app then falls back to the raw glosses and
example sentences of the word list, and shows no translation hints.

## How learning works

Every word climbs levels 0–4 (one exercise each, back after 8–14 exercises), then the review stage: the gap
sentence (5) and recall (5a). Both passed: the word rests 1 day, and each clean review adds a day, up to 5.
Two wrong answers at a level move it one level down. "Уже знаю" on any exercise (or "я это знаю" on the word card) marks a word learned at once with a
5-day rest, with an undo in the toast. New words arrive ten at a time, most frequent first,
whenever the young part of the queue runs low. The rules are in `app/js/engine.js` and DESIGN section 6.

## Deviations from the design

- **Gradual waking of reviews (new constant `REVIEW_ROOM = 15`).** In the design every resting word re-enters
  the queue on its day, all at once and ahead of everything else. In the simulation at 150 exercises a day this
  stalls learning after about 360 words: the reviews of every learned word every ≤ 5 days need more than the
  whole daily budget, the queue grew to 180 words and no new word arrived for 80+ days. Now due words wake,
  earliest day first, only while fewer than `REVIEW_ROOM` review-stage words are in the queue (and the queue is
  below `MAX_ACTIVE`). Reviews then come late when there are too many of them instead of blocking new words.
- **`MAX_ACTIVE` 40 → 31.** A batch of 10 is introduced while the queue is below `MAX_ACTIVE`, so 40 let the
  queue reach 49; 31 keeps it within the 15–40 target.
- **"Never the word just shown"** also applies when it is the only _eligible_ word: another active word is
  taken early (rule 4) instead of repeating it, unless it is the only active word.
- **Words** carry `set` instead of `imp`; `sets.json` replaces the Core/Extra switch (owner's clarification).

The full numbers are in the report of `make simulate`; the exercise count to a first rest (7.8 at 90 %
accuracy) is set by the seven exercises the design requires, not by a constant.
