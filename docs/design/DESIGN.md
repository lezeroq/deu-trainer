# Deutsch Trainer (deu-trainer): design

An offline phone app (PWA) for learning German A1 vocabulary (Russian speakers). One user, no backend, progress on the device. Sister project of
`~/workspace/lebenindeutschland`: same stack, same build and repo conventions (read its `AGENTS.md`).

## 1. Decisions the owner made

- Two built-in sets (owner's decision, 2026-12-02): **A1** (id `a1-core`, 938 words: the earlier core list plus
  the 60 other words of rank 300 or better), on by default, and **A1+** (id `a1-extra`, the other 1,035
  words), off by default, a switch in Settings. Which word is in which set is the `set` field of
  `data/words.json`, frozen data; the ids stay because progress is stored under them.
- Every word has a frequency number; words are learned most-common first.
- Every word has a few tens of example sentences that use only words from the list.
- Seven exercise types ("levels") of rising difficulty, a learning queue with spaced returns, day-based review
  with a maximum interval of 5 days (superseded by section 14: rests that grow with every right review), a
  RANDOM mode, and a statistics page with time spent and a GitHub-style calendar.

### Word sets

Superseded by section 10 (word sets as separate files with groups, sets added from a file or a link). In
short: the goal is the A1 set, everything else is an optional set; the app knows nothing about which
built-in set a word is in and works with a list of sets. Wherever this document says "course", read "set".

## 2. Decisions made here (owner said: no questions before a prototype)

| Topic | Decision |
| --- | --- |
| Interface language | Russian (default) and English, in `app/js/i18n.js` |
| Served at | `/deu-trainer/`, built into `dist/deu-trainer/` |
| "Dropped back to -1 level" | One level down from the current one, not below level 0 |
| Day boundary | Local midnight |
| What is typed | The word without article (`answer` in the data), compared case-insensitively; `ae/oe/ue/ss` accepted for `ä/ö/ü/ß`; typographic variants of spaces, apostrophes and hyphens ignored |
| Noun articles | Shown on levels 0–2. On levels 3, 4 and 5a the user first picks `der / die / das` (setting "ask for articles", on by default); a wrong article is a wrong answer |
| Level 5 (gap in a sentence) | The gap wants the form used in the sentence. If the user types the base form instead (or another correct form), the app says "right word, wrong form" and allows one retry without penalty |
| Synonyms | If the typed word is a different word of the list with the same Russian gloss, the app says "also correct, but another word is meant" and lets the user retry without penalty |
| Sound | Speaker button and optional auto-play using the browser's German speech synthesis; hidden when no German voice exists |
| Time tracking | Time counts while the app is visible and the user is active; a pause longer than 60 s without interaction is not counted |

## 3. Repository layout

| Path | What | Owner |
| --- | --- | --- |
| `data/words.json` | Word list: ids, word, set, article, plural, frequency, difficulty, rank. Hand-maintained source data, checked by `tools/validate_words.py` | lead |
| `data/glosses.json`, `data/conj.json`, `data/forms.json`, `data/examples/*.json`, `data/translations/*.json` | Russian glosses, present tense of verbs, inflected forms, example sentences and their translations | content agent |
| `tools/validate_examples.py`, `tools/content_*.py` | Content checks and helpers | content agent |
| `app/` | App source (HTML, CSS, ES modules, icons, service worker template) | app agent |
| `tools/build_app.py`, `tools/unit.test.mjs`, `tools/simulate.mjs`, `tools/e2e.mjs`, `Makefile` | Build and tests | app agent |
| `dist/deu-trainer/` | Built app, ignored by git | build |

## 4. Data

### 4.1 `data/words.json`

Array of 1,973 objects, maintained by hand (`tools/validate_words.py` checks it):

```jsonc
{
  "id": "w0007",            // stable, never renumber or reuse
  "answer": "Tag",          // what the user types; no article, no "?", "!", "(…)", no leading/trailing "-"
  "pos": "noun",            // noun | verb | adj / adv / pronoun / prep / other | phrase / expression | determiner | proper noun / language / sport | prefix | suffix | interjection
  "set": "a1-core",         // the built-in set (tools/build_app.py SETS): a1-core or a1-extra
  "articles": ["der"],      // nouns: one, sometimes two
  "plural": "Tage",         // null if not used in the plural; "A/B" if two
  "feminine": null,         // e.g. "die Lehrerin, -nen" on "Lehrer"
  "zipf": 5.69, "freq": 0.759,   // general German frequency (wordfreq, CC BY-SA 4.0); freq = zipf / 7.5
  "difficulty": 0.136,           // 0..1 spelling/recall difficulty heuristic
  "rank": 131                    // learning order over all words: freq - 0.2*difficulty, 1 = first
}
```

Notes: two different words can share an `answer` (`sein` verb / `sein` possessive, `mal`); they are told
apart by their gloss. Phrases have spaces in `answer` (`Guten Tag`, `Rad fahren`). The split into the two sets
can be changed by changing `set`; a word that moves to another set gets a new progress key (10.2).

### 4.2 Content files (content agent writes them; see `CONTENT.md`)

- `data/glosses.json`: `{ "w0007": "день" }`: one short Russian gloss per word.
- `data/conj.json`: `{ "w0597": { "ich": "stehe auf", … } }`: the present tense of the built-in verbs
  (section 11); the build puts it into the set files as `conj`.
- `data/forms.json`: `{ "w0012": ["sein","bin","bist","ist","sind","seid","war", …] }`.
- `data/examples/<nnn>.json`: `{ "w0007": ["Der [[Tag]] ist schön.", …] }`. The word's form in the sentence is
  wrapped in `[[ ]]`. A separable verb split in two has two marks: `Ich [[kaufe]] heute [[ein]].`
- `data/translations/*.json`: `{ "w0007": { "Der [[Tag]] ist schön.": "День прекрасен." } }`: Russian
  translations of the example sentences, keyed by the sentence exactly as in `data/examples/` (with marks). A
  sentence whose text changed has none.
- Any of these may be missing or partial at build time. The app must work with what exists.

### 4.3 What the build ships (`dist/deu-trainer/data/`)

Superseded by section 10.3: one file per built-in set, `data/sets/<id>.json`, in the set format of 10.1 (words
in rank order with gloss, forms, the present tense of verbs (`conj`), examples and their translations inside), and
`data/sets/index.json`. A word without a gloss shows its German word; a word without sentences ships none.

## 5. Exercises

"Prompt" is the Russian gloss. For nouns the German side is shown as `der Tag` plus `(мн. die Tage)` when a
plural exists, and the feminine form when there is one.

| Level | Screen | Correct when |
| --- | --- | --- |
| 0 Card | German word, gloss, one example with the word in bold. Button "Дальше" | always |
| 1 Choice | Gloss; two German options, one right, one wrong | right option tapped |
| 2 Vowels | Gloss; the German word with 2–4 vowels blanked; vowel buttons fill the blanks in any order; "Проверить" | all blanks right |
| 3 Letters | Gloss; shuffled letter tiles of the word; tap to build it, tap a placed letter to take it back | built word equals answer |
| 4 Letters+ | As 3, plus 2–4 wrong letters among the tiles | as 3 |
| 5 Gap | An example sentence with the word missing; text input, no tiles; gloss shown as a hint | typed form equals the missing form |
| 5a Recall | Gloss only; text input | typed word equals answer |

**Levels, the one naming scheme (owner's rule, 2026-11-25).** Every word always has six levels, 0–5; that is
what the learner sees everywhere ("Уровень N" / "Level N": exercise badge, word page, word list, home,
statistics). A level that is an optional extra of a path carries a letter: 5a (recall, in the review stage of
every word), and for verbs with forms 1a (forms choice, a choice like level 1) and 4a (forms typing, typing like
level 4), section 11.2. Anything that groups or counts words by level has exactly six buckets, 0–5; a lettered
level counts in the bucket of the main level the word has last passed on its path (a verb at 1a or 4a is in 4, a
word at 5a in 5). Counters needed to move on (the mistakes on a level, the
persons passed) are never shown as numbers. Internally a word has a step `s`, its index on its path (6.1); one
pure function, `levelOf(track, s)` in `engine.js`, turns it into `{ label, bucket }`, and every screen uses it.

Details:

- Level 1 distractor: another word with the same `pos` and a different gloss, close in rank; prefer one of
  similar length or first letter. For nouns both options show their article.
- Level 2: vowels are `a e i o u ä ö ü y`. Blank 2 for words up to 5 letters, 3 for 6–9, 4 for 10+, never
  more than the word has, never fewer than 1. The buttons offered are the blanked vowels plus others up to 6.
  Filling (owner's correction, 2026-11-25): a letter button puts its letter into the selected blank (at first
  the first empty one) and moves the selection to the next empty blank; the buttons stay available (a letter may
  be needed twice). Tapping a filled blank clears and selects it (one tap to change one's mind); tapping an empty
  blank selects it. Nothing is judged and nothing is coloured right or wrong while filling. "Проверить" is on as
  soon as one blank is filled and judges the whole word once (`exercises.judgeBlanks`): right only if every blank
  holds its letter; a blank left empty is wrong. After it each blank is marked right, wrong or shown, and "Ваш
  ответ" shows what was entered, an empty blank as "_". "Не знаю" stays. Keyboard: letter keys fill, Backspace
  clears the blank before the selection, Enter checks.
- Levels 3–4: spaces and hyphens of phrases are fixed in place, not tiles. The exercise is checked when all
  slots are filled (button "Проверить"); a wrong letter does not fail early. Distractor letters for level 4
  are plausible ones (neighbour vowels, `ä` for `a`, `s/ß`, `d/t`, `b/p`, `ie/ei`) not present in the word.
- Level 5 uses only sentences with exactly one `[[ ]]` mark. If the word has none, level 5 falls back to the
  level 5a screen. Sentences rotate so the same one is not shown twice in a row.
- Text inputs: `autocapitalize="off" autocomplete="off" autocorrect="off" spellcheck="false"`, Enter submits.
  No helper buttons for `ä ö ü ß` (the phone keyboard has them; `ae/oe/ue/ss` are accepted too).
- After every answer a feedback sheet: right/wrong, the full word with article and plural, the gloss, one
  example, the speaker button, "Дальше". On a wrong answer the user's input is shown against the right one.
- A "?" button on levels 1–5a ("не знаю") counts as a wrong answer and shows the feedback sheet.
- Every example sentence with a translation (level 0 card, level 5 gap, feedback sheet, word card) has a
  light-bulb button that shows the Russian translation under it and hides it again. It is a hint: it never
  counts as an answer or changes the schedule, it is closed at the start of every exercise.
- Every exercise screen (levels 0–5a, next to "Дальше" on the card) has an "Уже знаю" button; the word card in
  "Слова" has the same action ("я это знаю"). It marks the word learned at once (6.2), moves straight on to the
  next exercise and shows a toast with "Отменить", which restores the word and the day's counters.

## 6. Learning rules

All of this is pure logic in `app/js/engine.js`, without DOM or storage access, with unit tests and a
simulation (section 9). Constants live at the top of the file.

**The rests between reviews are superseded by section 14** (owner's decision, 2026-12-02): what `iv` can be,
when a word is mastered, what a review asks, what a right or wrong review does to the next rest (6.1, the step-5
rules of 6.2, "Уже знаю", the wrong answer of RANDOM in 6.4). The steps 0–4, the gaps inside a session, the
drop rule and the choice of the next exercise (6.3) stay as written here.

### 6.1 State of a word

```jsonc
// progress[id]
{
  "s": 3,        // step on the word's path: 0..4 = levels 0..4, 5 = review stage (levels 5 and 5a); shown as a
                 // level by levelOf() (section 5; a verb with forms has steps 0..7, section 11.2)
  "f": 0,        // wrong answers at the current step since it was entered
  "at": 412,     // exercise counter at which the word may be shown again
  "p": 0,        // review stage only: bit 1 = level 5 passed, bit 2 = level 5a passed
  "iv": 0,       // interval in days of the last completed review: 0 never completed, 1..5
  "due": null,   // "YYYY-MM-DD": hidden until this day (set when the review stage is completed)
  "clean": true, // no wrong answer since the review stage was last entered
  "n": 12, "w": 2, "t": 1730000000000  // totals: answers, wrong answers, last seen
}
```

A word without an entry is **new**. A word with `due` in the future is **resting**. A word with `iv >= 1` has
been **learned** at least once; `iv == 5` is **mastered** (it still comes back every 5 days).
The global exercise counter `tick` grows by one with every answered exercise and is stored with the progress.

### 6.2 Answering

- **Correct, steps 0–4:** `s += 1`, `f = 0`, `at = tick + random(8..14)`. Entering step 5 sets `p = 0`,
  `clean = true`.
- **Correct, step 5:** set the bit of the exercise just done. If both bits are set the review is complete:
  `iv = clean ? min(5, iv + 1) : max(1, iv)`, `due = today + iv days`, `p = 0`, `clean = true`. Otherwise
  `at = tick + random(8..14)` and the other exercise comes next.
- **Wrong, any step:** `f += 1`, `clean = false`, `at = tick + random(20..30)`. If `f == 2`: one level down:
  `s = max(0, s - 1)`, `f = 0`; and if the word was at step 5, `p = 0` and `iv = 0` (it will start again at one
  day).
- At step 5 the exercise shown is a random one of those not yet passed (5 or 5a). On the first pass through
  the levels the order is always 5, then 5a.
- When a resting word's `due` day arrives it re-enters the queue at step 5 with `p = 0`, `at = 0`,
  `clean = true`.
- **"Уже знаю" (I know this):** without an answer, the word leaves the queue as if it had completed the review
  stage with the longest interval: `s = 5`, `p = 0`, `f = 0`, `clean = true`, `iv = 5`, `due = today + 5 days`.
  It counts as a learned word of the day (only if it was not learned already), not as an exercise or a correct
  answer.
  A young word of the queue (introduced, steps 0–2, never learned) marked so gives its place to the next new
  word in learning order at once (owner's request, 2026-11-30): it comes in at step 0, due now, when new words
  are left and the queue has room by the rule of 6.3 (`MAX_ACTIVE`). A word at
  step 3 or higher, a learned or resting word, or one never introduced (marked from the word list) is not
  replaced. Undo puts the word back as it was and takes the replacement out again, unless it has been answered
  or is the exercise on the screen. The replacement counts as a new word of the day when it is first answered.

### 6.3 Choosing the next exercise

`active` = words with an entry that are not resting. `eligible` = active words with `at <= tick`.

1. If fewer than `LOW_WATER = 5` active words are at steps 0–2, `active.length < MAX_ACTIVE = 40`, and new
   words are left in the enabled courses: introduce the next `BATCH = 10` new words in `rank` order at step 0
   with `at = tick, tick+1, …` so they are shown one after another.
2. If `eligible` is not empty: take the one with the smallest `at` (ties: lower `rank`), never the word just
   shown unless it is the only one.
3. If nothing is eligible but new words are left and `active.length < MAX_ACTIVE`: introduce a batch (as in 1).
4. If nothing is eligible and active words exist: take the one with the smallest `at` early (the queue is
   short; waiting would stall the session).
5. If there are no active words: the session is **done for today** (6.4).

**Verbs in their sentence stage** (2026-11-30, removed 2026-12-02). While a verb needed ten right sentences
at level 5, such verbs took no place in `MAX_ACTIVE` and `REVIEW_ROOM` (up to `SENTENCE_ROOM = 35` of them) and
took turns with other exercises. With one right sentence (11.2) level 5 of a verb is one exercise like the review
stage of any word, so the allowance and the turn-taking are gone: a verb counts in the queue as every word does.

This gives the intended start: ten new cards, ten more new cards, then the first ten come back one level up
mixed with the rest, and a new ten joins whenever the young part of the queue runs low. The numbers
(`8..14`, `LOW_WATER`, `MAX_ACTIVE`) are tuned with `tools/simulate.mjs`; targets in section 9.

### 6.4 Done for today, and RANDOM mode

When no active words remain: a screen says how many words rest until tomorrow and recommends coming back then.
It offers (not forces):

- **RANDOM**: endless exercises of levels 5 and 5a over all learned words (`iv >= 1`), random word, random of
  the two types. A correct answer changes nothing in the schedule. A wrong answer sends the word back to the
  learning queue at step 5: `due = null`, `p = 0`, `f = 0`, `clean = false`, `iv = max(1, iv - 1)`,
  `at = tick + random(20..30)`; the user is then told that there are words to learn again.
- **Extra course** switch, if it is off and Core has no new words left.

RANDOM is also reachable from the home screen at any time once at least 10 words are learned.

### 6.5 Sessions

There is no fixed session length. The home screen has one big "Учить" button; the exercise screen shows a thin
progress line for the day (exercises done, words learned today) and can be left at any time. Every answer is
saved immediately; closing the app loses nothing.

## 7. Screens

Bottom tab bar: **Учить**, **Слова**, **Статистика**, **Настройки**.

- **Учить (home):** today's numbers (time, exercises, words learned), the queue summary (new / in learning by
  level / due today / resting / mastered), the "Учить" button, the RANDOM button.
- **Exercise:** full-screen, level badge (0–5a), the exercise, feedback sheet, close button.
- **Слова:** searchable list of the enabled courses in rank order: word, gloss, level dots, frequency bar.
  Filters: all / new / learning / learned. Tapping a word opens its card with all examples and two actions:
  "я это знаю" (marks it learned, see 6.2) and "учить заново" (reset).
- **Статистика:** see section 8.
- **Настройки:** Extra course switch, ask-for-articles switch, auto-play sound switch, interface language,
  theme (system / light / dark), export / import / reset of progress, About (source of the vocabulary,
  version).

Design: phone first (360–430 px wide), one-hand use, large tap targets (at least 48 px), big German word,
light and dark theme, no external fonts or requests. Take the visual language of `lebenindeutschland/app`
(colours, cards, tab bar) so the two apps feel related. Letter tiles and vowel buttons must stay comfortable
for 20-letter words (wrap to several rows).

## 8. Statistics

Stored per day in `days["YYYY-MM-DD"] = { ms, ex, ok, new, learned, reviewed }`: active time, exercises
answered, correct answers, new words started, words that completed the review stage for the first time,
words that completed a later review.

The page shows:

- Today: time spent, exercises, accuracy, new words, words learned.
- Totals: words by state (new / learning / learned / mastered) per course as a stacked bar, current and
  longest streak of days with at least one exercise, total time.
- **Calendar:** a GitHub-style grid, columns = weeks (Monday first), the last 26 weeks, scrolls horizontally.
  A square's green has 5 shades by `learned + reviewed` of that day (0, 1–4, 5–9, 10–19, 20+); a day with
  time but no completed word gets the lightest shade. Tapping a square shows the date, the time spent, the
  exercises and the words learned and reviewed. Today is outlined.
- Words by level (0, 1, 2, 3, 4, 5/5a) as a small bar chart.

## 9. Engineering

- Stack as in `lebenindeutschland`: plain HTML, CSS, ES modules, no framework, no bundler, no runtime
  dependencies. `make` builds `dist/deu-trainer/`; `make serve` serves it at
  `http://127.0.0.1:8788/deu-trainer/`. Hash-versioned service worker with an update banner, manifest with
  icons (own icon: not the other app's, nothing that looks official or uses an institution's branding).
- Modules: `engine.js` (section 6, pure), `exercises.js` (building an exercise from a word: blanks, tiles,
  distractors, answer comparison; pure, seeded random for tests), `store.js` (localStorage under the prefix
  `da1:v2:` since section 10, export/import with a strict check; IndexedDB for added sets), `sets.js` (set
  file check, learning order, changes of a set, links; pure), `stats.js`, `i18n.js`, `app.js` (UI and routing).
- `tools/unit.test.mjs` (`node --test`): the engine rules of 6.2–6.4 one by one, answer comparison
  (umlauts, case, forms, synonyms), vowel blanking, tile building, date arithmetic over month and DST edges.
- `tools/simulate.mjs`: plays a virtual learner over many days (parameters: exercises per day, accuracy per
  level) against the real engine and data and prints: exercises per learned word, new words per 100
  exercises, the longest run without a new word, queue size over time, days until the Core course is learned
  at 150 exercises a day. Targets: with 90 % accuracy a word needs 8–10 exercises to its first rest; no word
  repeats within 5 exercises unless the queue has fewer than 6 words; the active queue stays within 15–40
  words while new words are left.
- `tools/e2e.mjs` (puppeteer-core with the installed Chrome, as in the other project): clicks through one
  exercise of every level, the done screen, RANDOM, the word list, the statistics page with a fake history,
  in light and dark; screenshots into `build/e2e/`. A `?debug` query adds a way to jump a word to a level and
  to shift the clock so this is testable.
- All content (glosses, forms, sentences, translations) is written for this app. Frequencies come from wordfreq
  (CC BY-SA 4.0), attributed in the README and the About text.

## 10. Word sets, version 2: separate files, groups, import (owner's request, 2026-11-24)

This section replaces "Word sets" in section 1 and section 4.3 where they differ. The owner's use case: a
teacher gives about 100 new words a week on a topic. The owner adds them (as a new set, or as a new group of
an existing set), keeps learning the earlier words, or focuses on the new ones only.

### 10.1 A set is one file

A set is one self-contained JSON file. The built-in sets and the sets the owner adds use the same format and
the same loader. `docs/SET_FORMAT.md` is the reference for people who write such a file; keep it in step.

```json
{
  "format": 1,
  "id": "kurs-b1-herbst",
  "title": "Kurs: Herbst",
  "groups": [
    { "id": "woche-01", "title": "Woche 1: Wohnen", "order": 1 },
    { "id": "woche-02", "title": "Woche 2: Arbeit", "order": 2 }
  ],
  "words": [
    {
      "id": "wohnung",
      "group": "woche-01",
      "w": "Wohnung",
      "ru": "квартира",
      "pos": "noun",
      "a": ["die"],
      "pl": "Wohnungen",
      "forms": ["Wohnung", "Wohnungen"],
      "ex": [["Die [[Wohnung]] ist groß.", "Квартира большая."], ["Ich suche eine [[Wohnung]]."]]
    }
  ]
}
```

- `id` of a set: `[a-z0-9][a-z0-9-]{0,39}`, human readable, unique among all sets in the app. `title`: a
  string, or `{ "ru": …, "en": … }`.
- `groups`: optional. Without it the set has one group with id `main`, the set's title and order 100.
  A group has `id` (same pattern), `title` (optional, default the id) and `order` (a number, default 100).
- A word needs only `w` and `ru`. `id` defaults to `w`; ids are unique inside the set, at most 80 characters,
  no control characters. `group` defaults to the first group. `pos` defaults to `"other"`; `a`, `pl`, `fem`,
  `forms` and `ex` are optional. An example is `[german, russian?]`, the German with `[[…]]` marks as before.
- The position of a word in `words` is its rank inside its group: earlier means learned earlier.
- The loader rejects a file with a clear message (which word, which field) instead of loading it partly.
  Limits: 5 MB, 20,000 words. All text from a set is shown as text, never as HTML.

Accepted beyond the letter of this format, so hand-written files load: unknown fields are ignored (the check
tool warns), an example may be a plain string, `a` may be one string, a numeric word `id` is taken as text.
`words[].f` (optional, 0..1) is a frequency, shown as a bar; the built-in sets carry it.

A word without examples gets exercise 5a where 5 would be due (this already happens for words without a
single-mark sentence).

### 10.2 Identity and progress

The identity of a word in the app is `<set id>:<word id>`, for example `a1-core:w0001`. Progress is stored
under it, so the same German word in two sets is two cards with separate progress. The identity never
depends on the group, the title, the position or where the set came from, so moving a word to another group
or re-importing a set keeps its progress.

Stored progress written before this change has bare ids (`w0001`). **No backward compatibility** (owner's
decision, 2026-11-24, until they say otherwise): the app stores everything under a new prefix `da1:v2:` and
never reads the old `da1:v1:` keys (they are left alone, not deleted). There is no migration in the app. The
owner's progress moved over once as a backup, converted by a one-off script (each bare id became `<built-in
set>:<id>`; the script was removed after use). The built-in word ids (`w0001` …) stay as they are. A later
breaking change needs such a one-off converter for the owner's backup, nothing more. The backup's `app` field is
written as `deu-trainer` but only its shape is checked, so backups made under the app's earlier name import.

**As published (2026-12-02): a one-off conversion** (`app/js/legacy.js`) of progress from before the built-in
verbs had forms and before 60 words moved from `a1-extra` to `a1-core`: (A) a built-in verb stored at step 5
(learned, or in its review stage on the path of an ordinary word) moves to the review step of the forms path,
`FORMS_REVIEW`, with `p = 0` and `f = 0` (`iv` and `due` stay; one right sentence learns it, or passes its
next review); (B) progress under `a1-extra:<id>` of a moved word moves to `a1-core:<id>`
(when both exist the one further along stays: interval, then step, then answers), and so does `learn.last`. It
runs once per device on stored progress (a marker `da1:v2:mark:builtinForms1`; a device without progress only
gets the marker) and on the import of a backup whose `app` is not `deu-trainer`; a backup written by this
version is imported as it is.

### 10.3 Where sets live

- Built-in: the build writes `data/sets/<id>.json` in the format above (words in rank order, examples and
  translations inside) and `data/sets/index.json` (`[{ id, title, file, default, count }]`). `a1-core`
  (default on) has one group with order 1000, `a1-extra` (default off) one with order 2000, so the owner's own
  sets with small order numbers come first. The old `words.json`, `examples*.json`, `forms.json` and
  `sets.json` go away. Built-in sets cannot be deleted, only switched off.
- Added by the owner: stored in IndexedDB (database `deu-trainer`, store `sets`, key = set id) as
  `{ id, file: <the parsed file>, source: { kind: "file", name } | { kind: "url", url }, added, updated }`.
  IndexedDB because a few sets with examples do not fit in `localStorage`. If IndexedDB is not available the
  import says so and the app keeps working with the built-in sets.
- The owner's own set files: the repo directory `sets/` (`sets/*.json`) is copied unchanged to
  `dist/deu-trainer/sets/`, so they are served next to the app. They are not built-in sets: not in the index,
  not precached, not part of the version hash, and the service worker never answers them from its cache. They
  are added by link like any other set, with a relative address (`sets/kurs-woche-01.json`). The build runs
  the app's own set check on them (`tools/check_sets.mjs`, also `make check-sets`) and warns about a bad file.
- A set from a link keeps its URL (a relative address is stored resolved, as an absolute URL). **Resync** fetches it again (`cache: "no-store"`). A
  `https://github.com/<user>/<repo>/blob/<ref>/<path>` link is rewritten to `raw.githubusercontent.com`
  before fetching; other links are used as given (the host must allow cross-origin reads). A set from a
  file is updated by importing a file with the same set id again.
- Updating a set (resync or re-import), after the new file passed the check: the stored file is replaced.
  Words with the same id keep their progress. Words that are gone keep their progress entries, which are
  ignored while no word has that identity. New groups are on (10.4). The app tells what changed: "+100
  words, 1 new group" / "no changes". A failed fetch or a bad file changes nothing.
- Adding a set whose id already exists: an added set is updated after a confirmation; a built-in id is
  refused.
- Deleting an added set removes its file and asks whether to delete its progress too (default: keep).
- The backup (export) has `format: 2` and contains the added sets (`sets: [{ id, file, source }]`) next to
  the progress; import restores them (an added set with the same id is replaced, other added sets are kept).
  Only format 2 is accepted (10.2). The strict check stays strict on shape; a progress key only has to look
  like `<set id>:<word id>`, because the set may not be present.

### 10.4 Switching sets and groups on and off

`settings.sets` stays `{ <set id>: true | false }` (absent: the set's default; an added set is on).
New: `settings.groupsOff = { "<set id>:<group id>": true }`. Only "off" is stored, so a group that appears
later in a set is on without any action. A word is **enabled** when its set and its group are on.

Disabled words behave as disabled sets did: no new words from them, not in the queue, the reviews, RANDOM,
the lists and the per-set numbers; their progress is kept and returns when they are enabled again.

### 10.5 Learning order

The engine still takes `order`: the enabled words in learning order. The app builds it by sorting the
enabled words by `(group.order, position of the word in its set's file, position of the set in the list)`.
So groups with the same order number mix word by word, and a group with a higher number contributes new
words only after every word of the groups before it has been introduced. With the existing rule of 6.3
(a new batch only while fewer than `LOW_WATER` young words are active) this gives the owner's behaviour: the
next group starts when the earlier ones have left the easy levels except for a last few. Words already in
the queue or resting are never affected by the order; they keep coming back for as long as they are enabled.

### 10.6 Screens

Settings gets a **Sets** screen (one tap from Settings and from Home's "done" card):

- one block per set: title, switch, "42 of 100 learned", source (built-in / file name / link host);
- under it the groups in order: order number, title, switch, "12 of 50";
- for added sets: Resync (link sets), Update from file (file sets), Delete;
- for built-in sets: the address of the set's file next to the app (`data/sets/<id>.json`). A built-in set
  belongs to the build (precached under its version hash): a new version of it arrives only with a new version
  of the app, through the update check below; there is no separate refresh;
- preset sets (`sets.PRESET_SETS`, one entry: the owner's `artsiom-a1-lessons` at
  `https://raw.githubusercontent.com/lezeroq/deu-trainer/main/sets/artsiom-a1-lessons.json`, the constant
  `sets.LESSONS_URL`): while the set is not on the device, a block with its id, its link and "Add". Add and
  Resync use the machinery of a set from a link (IndexedDB, progress under `artsiom-a1-lessons:<word id>`, what
  changed). A set of that id already on the device from another source (a file, the relative link) is
  recognised by its id: it gets Resync, which fetches the preset link and makes it the set's source;
- at the bottom: "Add from file", "Add from link" (one URL field), and a link to the format description.

**First start** (owner's request, 2026-12-02). A device on which the app has no progress at all and no choice
stored for the default built-in set (no entry for it in `settings.sets`; `store.isFirstStart`) gets a window over
the home screen, and no set is on until it is answered: a title, the set's name with its word count, "Switch on",
and a close button. Switching on stores the set as on and loads it as at any start. Closing stores it as off, so
the window does not come back; the sets are then under Settings → Sets. The start is told by content, not by
which keys are stored: progress saved while the window is open (the app going to the background) or another
setting (language, theme) does not end it, and the window comes again. A fresh device that imports a backup takes
its sets and progress from the backup (the window closes). A device with progress never sees the window.

**Network.** The app fetches only what the learner starts: Add and Resync of a set from a link, the preset link
included (`raw.githubusercontent.com`). The service worker never caches another origin and never answers a
`no-store` request. There is no Content-Security-Policy. **New versions:** the browser looks for a new service
worker when the page loads; the app also calls `registration.update()` when it comes back to the foreground
(`visibilitychange`), at most once an hour, so an installed app that stays open for days still sees the update
banner.

Home and the statistics show per-set progress as before, counting enabled groups only. The word card shows
set and group.

## 11. Verbs with forms, tappable words (owner's request, 2026-11-24)

The owner learns verbs whose spelling changes with the person (`sein`: bin, bist, ist, sind, seid). Such a
word gets a longer path with exercises on every form. First content: the set `artsiom-a1-lessons`
(`sets/artsiom-a1-lessons.json`, group `verben-1` with order 1, 53 verbs, 50 examples each).

The built-in verbs work the same way (owner's request, 2026-12-02): `data/conj.json` gives 264 of the 267
built-in verbs their present tense, and every slot has at least 6 example sentences with the form marked and a
Russian translation (`tools/validate_examples.py` checks it). Verbs used with a thing as subject at A1
(kosten, dauern, schmecken, stattfinden …) have only the slots `er` and `wir` ("Die Äpfel kosten …");
regnen, schneien (only "es") and gebrochen (a participle) have no `conj` and stay ordinary words. A verb's
other examples (an infinitive after a modal verb, a participle) are shown on the card only.

### 11.1 Data

A word may carry `conj`, its present tense by slot:

```json
{ "w": "aufstehen", "ru": "вставать", "pos": "verb",
  "conj": { "ich": "stehe auf", "du": "stehst auf", "er": "steht auf", "wir": "stehen auf", "ihr": "steht auf" },
  "ex": [["Ich [[stehe]] um sieben Uhr [[auf]].", "Я встаю в семь часов."]] }
```

- Slots are `ich`, `du`, `er` (shown as "er/sie/es"), `wir` (shown as "wir / sie / Sie": the form is the
  same), `ihr`. A word may have fewer slots, at least two. A separable verb's form is written as it stands in
  a main clause, the prefix after a space.
- A word with `conj` is a **forms word**; nothing else decides it (not `pos`, not the set).
- In an example of a forms word every mark is part of one slot's form: one mark (`[[bin]]`), or two for a
  separable verb (`[[stehe]] … [[auf]]`); the marks joined by a space equal the slot's form. The app finds
  the slot of an example this way (a form shared by two slots, `steht`, counts for either). Examples whose
  marks are not a slot's form (an infinitive after a modal verb) are allowed but are only used on the card.
- `forms` still lists everything a typed answer may be mistaken for; the build of a set is not the app's job.

### 11.2 The path of a forms word

Only **irregular** forms get exercises of their own (owner's correction, 2026-11-25). A slot is irregular when
its form differs from the computed regular pattern of 11.3 (`heißt`, `arbeitet` are regular; `bin`, `fährst`,
`kann`, `weiß` are not).

| Step `s` | Level | Exercise                                                                                   | Passed when       |
| -------- | ----- | ------------------------------------------------------------------------------------------ | ----------------- |
| 0        | 0     | Card: word, translation, the whole table of forms (11.3), one example                      | "continue"        |
| 1        | 1     | Choice of the infinitive for the Russian word (as exercise 1)                              | right             |
| 2        | 2     | Missing vowels of the infinitive (as exercise 2)                                           | right             |
| 3        | 3     | Build the infinitive from letters (as exercise 3)                                          | right             |
| 4        | 4     | Type the infinitive for the Russian word (as exercise 5a)                                  | right             |
| 5        | 1a    | **Forms choice**, irregular slots only: "du ___ (sein)" with the verb's forms as options    | all of them right |
| 6        | 4a    | **Forms typing**, irregular slots only: "du ___ (sein)", typed                              | all of them right |
| 7        | 5     | **Form in a sentence**: an example with the form missing, typed (two fields if separable)  | 1 right answer    |

The learner sees the level (section 5): "Уровень 1a · Формы", "Уровень 5 · Форма в предложении"; levels 1a
and 4a count in bucket 4 wherever words are counted by level. The steps below are the internal ones.

- A verb with no irregular slot skips levels 1a and 4a (steps 5 and 6): after level 4 comes level 5. A regular verb is learned in
  6 right answers (card included), `fahren` (a vowel change, du only) in 8, `einladen` (du and er) in 10, `sein`
  in 16 (1 + 4 + 5 + 5 + 1).
- The slots asked on levels 1a and 4a (`forms.drillSlots`): for a **vowel-change verb** (11.3) only `du`, and
  `er` too when it does not follow from the du form by the regular endings (einladen: lädt from lädst does not;
  nehmen: nimmt from nimmst does); for any other verb every irregular slot (owner's design, 2026-11-30). A word
  in the middle of 1a or 4a simply continues under this rule.
- A forms step (5, 6) is one sitting: the slots asked one after another in random order, each answered
  once, the right form shown after a mistake; the row of person chips shows only the slots asked. All right:
  the step is passed. Otherwise the word comes back (after the "wrong" gap) and the whole sitting is repeated.
  Mistakes add up over the sittings of the step; at **3** the word goes back one step (the counter starts
  again): from step 5 to step 4, from step 6 to step 5. On steps 1–4 the rule stays 2.
- Options of the forms choice: the distinct forms of the verb (all slots, also when only two are asked), plus
  the infinitive when it is not among them, shuffled; at least 3 options.
- Step 7 asks one sentence (owner's decision, 2026-12-02, replacing ten right sentences): one slot among those
  the word has examples for, regular and irregular. Its first right answer makes the word **learned**; it rests
  as other words do (next day, then 2, 3 … 5 days), and every review and RANDOM bring one sentence back, so the
  other forms are practised over time. The slot is not drawn at random but rotated (11.5): it moves on with
  every right answer the word has ever had, so its reviews walk through the persons; examples rotate so that
  none repeats before all were used, and never the sentence shown last. 3 wrong answers send the word back one
  step (to step 6, or to step 4 for a verb without irregular slots).
- Step 7 does not name the verb: the learner works out from the German sentence which verb is missing and its
  form, as in exercise 5. The light bulb has two stages (owner's correction, 2026-11-26): the first tap shows the
  sentence's Russian translation, the second adds the verb's infinitive (the bare German word, no label, set
  apart from the translation), which stays with the translation; then the bulb is used up (dimmed, no third
  state). A sentence without a translation: the first tap shows the infinitive. Hints are free (no mistake, no
  change of the judging) and start closed with every sentence; the retry after "another word" starts again with
  the translation open (it is what the note points to) and the infinitive closed. After the answer (right or
  wrong) the feedback shows the verb and its gloss.
- A gap can fit several verbs ("Ich ___ in Berlin."). If what was typed is no form of this verb but a form of
  another word of the loaded sets, that is no mistake the first time: the app says "another word is meant here
  — see the hint", opens the translation and lets the learner answer once more; the second answer is judged
  normally. A wrong form of the right verb stays a mistake ("right verb, wrong form"). Two gaps are judged as a
  pair. The same holds in reviews and RANDOM.
- A review of a forms word is one level-5 sentence; RANDOM mode uses these sentences for forms words.
- "Mark as learned" works as for other words.
- Stored progress keeps its shape (`s` goes up to 7, the right answers of step 7 are counted in `p`).
- Each question of a sitting counts as an exercise in the statistics.

Typed forms are judged like other typed answers (ä/ae, ß/ss, case); a different form of the same verb is
"right word, wrong form" and counts as wrong.

### 11.3 The table of forms and what is irregular

The card and the word page of a forms word show the table: pronoun, form. In each form the ending (`-e`,
`-st`, `-t`, `-en`) is set apart quietly, and whatever differs from the regular pattern is highlighted in
the accent colour, with a one-line legend. The regular pattern is computed, not stored: stem = infinitive
without `-en`/`-n` (and without the separable prefix, which is the last word of the `ich` form), endings
`e, st, t, en, t`, with the usual `-e-` after `t`/`d` stems (`arbeitet`) and `-t` instead of `-st` after
`s`/`ß`/`z`/`x` (`heißt`); these two count as regular. The highlighted part is what remains between the
common beginning and common end of the regular and the real form (`f[ä]hrst`, `n[imm]st`, `[weiß]`, a
missing ending in `ich kann_`).

A verb with no difference (no irregular slot: kommen, wohnen, arbeiten, heißen, aufstehen) shows no table at all
(owner's correction, 2026-11-25): no heading, no rows. Instead its headline has a quiet marker in parentheses
after the infinitive, "kommen (прав.)" / "kommen (reg.)": muted colour, normal weight, half the headline size,
on the same line (it wraps with the word). It is not spoken and is no part of any answer or tiles. This applies
on the card, the word page and the word sheet; verbs with an irregular slot keep the full table.

**Vowel-change verbs** (owner's design, 2026-11-30). The stem-vowel change e → i, e → ie, a → ä, au → äu is a
rule, not two irregular forms. A vowel-change verb changes the last vowel (or "au") of its base verb's stem in
`du` and `er` only (vergessen → vergisst, empfehlen → empfiehlst, separable: fährst ab); `ich`, `wir`, `ihr`
are regular and the endings are the regular ones (du liest: -t after s; the "-e-" after t/d). It is derived from
`conj` alone (`forms.vowelChange`), nothing is stored or keyed on words. Instead of the table it gets a tag in
the place and style of "(прав.)": "(e → i)", "(e → ie)", "(a → ä)", "(au → äu)", the same in every language,
on the card, the word page and the word sheet. A verb that follows the vowel rule with one more difference in a
form (nimmst, nimmt: a consonant too; lädst, lädt: no "-e-") shows the tag and only its du and er rows, with the
usual highlight. A form further off than one letter from the rule (werden: wird for wird-e-t) makes it no
vowel-change verb; so are sein, haben, werden, the modal verbs and wissen. The feedback after a wrong sentence
still shows the full table.

Owner's correction (2026-11-25): there is no legend under the table (no texts that explain the interface). A
verb in which every slot is irregular (`sein`) has no rule to compare with: its forms are shown plain, without
endings set apart or highlights (`formsTable(word).plain`). Every verb with at least one regular slot keeps the
highlighting. The forms exercises of 11.2 are unaffected (`sein` still has five irregular slots).

Owner's correction (2026-11-25, "missing letters"): a form that lacks letters of the regular pattern (`hast`,
`hat` for hab-, `kann` for könn-e, `wird` for werd-e-t) reads as a normal unbroken word, endings grey and
deviations highlighted as elsewhere. At the join a zero-width anchor carries the lacking letters, drawn above
the word, centred on the join, struck through, in the accent colour (about 0.55em, weight 600), with a thin
accent tick (1px × 0.3em) pointing down to the join: a small crossed-out "b" above ha|st, "e" after kann, "t"
after wird (the linking "-e-" of werd-e-t is not shown, the ending is "-t"). No letter of the word moves; the
rows have room above for it. A form may have both a highlight and lacking letters (k[a]nn + e). The form's
accessible name is the form itself; no tooltip.

### 11.4 Tapping a word in an example

Every word of an example sentence (card, exercises after the answer was given, word page) can be tapped; a
sheet opens over the current screen with that word's card (word, article, plural, translation, table of
forms if any, set) and closes back to where the learner was. The lookup goes over the forms of all loaded
sets (base word, `forms`, `conj`, plural, adjective endings; case-insensitive at the start of a sentence),
prefers the word the sentence belongs to, then enabled sets; several matches are listed in the sheet. A word
with no match is not tappable-looking but a tap says "not in your sets". Before the answer is given the
missing word itself cannot be tapped, the others can.

### 11.5 As built (where the implementation fills in or differs)

- **Stored shape:** no new field. `s` goes up to 7; at step 7 `p` counts right answers (it holds the 5/5a bits
  for other words). The backup check accepts `s` 0..8 (8: the last step of the first version of this path, so
  such a backup still loads) and `p` 0..10 for every word. A state read on another path (a set gained or lost
  `conj`, a verb's forms changed) is fitted: a step beyond the path's last step becomes its last step, a step
  the path does not have (5, 6 for a regular verb) the one before it.
- **Progress of the first version** (steps 0–8 with an early forms choice at step 2, deployed for a few hours
  on 2026-11-24/25): once per device (a marker `da1:v2:mark:formsPath2`, outside the progress and the backups)
  every forms word moves to the step of the same exercise: 0→0, 1→1, 2→2, 3→2, 4→3, 5→4, 6→5, 7→6, 8→7 (a
  regular verb: 5, 6, 7 → 4); right answers of the sentences and rests are kept, mistakes start again. Only
  words of added sets are moved (the built-in sets had no verbs with forms in that version).
- **Engine:** the context carries `track(id)`: "word", "forms" (a verb with irregular slots) or "formsRegular"
  (none; steps 0–4 and 7). `answerSlot` (one question of a sitting, an exercise of its own: tick, n, w,
  statistics) and `endSitting` (all right: step passed). The third mistake of a sitting step ends the sitting at
  once. Three mistakes in a review: one step back and `iv = 0`, so the word is learned again from there (as 6.2
  resets the interval of a word that drops out of its review stage). Stored progress of the time of ten
  sentences (`p` 1–9 at step 7) is fitted to `FORMS_NEED` = 1 when read but not marked learned: its next right
  sentence learns it, so its rest starts from a real answer. The backup check still accepts `p` up to 10.
- **Step 7 rotation** is computed from the stored counters, not remembered: slot = the next one with every
  right answer (right answers = `n - w`, so any run of right answers as long as the number of slots covers every
  slot); within a slot the sentences come round in a fixed shuffled order, a mistake (`f`) moves on to the next
  sentence of the same slot; never the sentence shown just before (a slot with one sentence: the next slot). A
  sentence whose form two slots share counts for the slot with fewer sentences. No usable sentence: one typed
  form ("du ___ (sein)") instead.
- **Another word in the gap:** "a form of another word" means: the first word typed is found by the lookup of
  11.4 (any case) in a word other than the asked one, and no gap holds a form of the asked verb. The retry is
  shared with the other retries of an exercise (one per exercise). Exercise 5 of ordinary words, which already
  had such a retry for synonyms, gets the same rule.
- **Step 4** (infinitive typed, as 5a) keeps the 5a retry on "right word, wrong form"; forms typing and
  sentences count another form as wrong, with a note.
- **Forms choice options:** distinct forms + infinitive; fewer than 3 are filled up from `forms`, then from the
  regular forms.
- **11.3 pattern:** also "-e-" after m/n following a consonant (öffnet, rechnet, atmet); `wir` = the infinitive
  (tun). Several readings of a form are tried (stem + some ending, no ending against the regular stem or the
  regular form) and the one that marks least is shown: `n[im]mst` (not `[imm]`), `w[eiß]` + e, `k[a]nn` + e,
  `h[ä]lt` + t, `[bi]st`, `ha` + b + `t` (the lacking letters are drawn above the join, see 11.3). A slot is
  irregular when its form has a mark.
- **11.4:** words of phrases are found after the words themselves ("Hause" → "zu Hause"); a marked word always
  leads to the sentence's own word first; up to six matches in the sheet. Gap sentences of exercise 5 also have
  tappable words (not the gap).
- **Vowel-change verbs:** "one more difference" is measured as at most one letter added, dropped or changed in
  du and er against the rule applied to the changed stem (Levenshtein distance); `halten` (hält for hält-e-t) is
  therefore not a vowel-change verb but an ordinary irregular one. The du/er forms must begin with the stem up to
  the changed vowel (n-i-mmst, l-ä-dst).
- **Regular verbs** (`forms.isRegularVerb`): the marker of 11.3 instead of the table; their path (levels 0–4,
  then 5) is unchanged.
- **Queue (6.3):** with one sentence at level 5 verbs need no rule of their own in the queue (the
  sentence-stage allowance of 2026-11-30 is removed). Simulation, A1 only (938 words, 161 verbs), 150 a day,
  90 % right, seeds 1–3: a verb needs a median of 7 exercises to its first rest (regular 6, vowel change 8–9,
  others 12–13), ordinary words 7.7–7.8; level-5 sentences are a median of 4 % of a day's exercises (max
  9–12 %); the queue median 31, p90 35, max 40; every A1 word learned once after 69–71 days (66–67 for the same
  words without verb forms).
- **A wrong sentence** (level 5 of a forms word, also in reviews and RANDOM; "Не знаю" too): the feedback sheet
  shows the verb's whole table of forms under the infinitive and gloss, for every forms word (the one place a
  regular verb's table appears), the same component as elsewhere; the row of the slot the sentence needed has a
  thin accent bar at its left and the accent colour, no label. A right sentence: no table. A sheet taller than
  the screen scrolls inside; "Дальше" stays sticky at its bottom.
- **Screens:** levels as in section 5 (badge "Уровень 1a · Формы", six dots, six buckets on home and in the
  statistics). The sheet after a sitting says "not every form right" and marks the missed persons in the table,
  without counts; after a sentence nothing counts the right answers. The `?debug` level buttons of the word page
  set internal steps and are labelled with levels. Typing screens keep the field near the top and scroll it just
  above an on-screen keyboard (visual viewport).

## 12. Drills: practice by topic (owner's request, 2026-12-02)

Learning (section 6) decides what comes next. A drill is the learner's own choice of one topic: only exercises of
that topic, only over words already learned. It teaches no new words and is no part of the schedule.

### 12.1 Topics

| Topic id   | Shown as                      | An item                                         | Exercise                                                    |
| ---------- | ----------------------------- | ----------------------------------------------- | ----------------------------------------------------------- |
| `articles` | "Артикли" / "Articles"        | a learned noun with an article (`a`)            | the article exercise (section 13)                           |
| `forms`    | "Формы глаголов" / "Verb forms" | one person (slot) of a learned verb with `conj` | forms typing of that person, "du \_\_\_ (sein)", as level 4a |

- **Learned** is `iv >= 1` (`engine.isLearned`), among the words of the enabled sets and groups. A resting word
  counts; a word on its first way through the levels does not.
- The `forms` topic asks every slot the verb has, regular ones too: the topic is the present tense as a whole.
  An irregular slot (11.3) is three times as likely to be asked as a regular one.
- A topic is one entry of a registry in `app/js/drills.js` (pure): its id, `items(words, progress)` (what can be
  asked) and `exercise(item)` (which exercise shows it). A new topic is one entry, plus its exercise if none
  fits. No other code names a topic id; the names shown are in `i18n.js`.

### 12.2 What is asked next

A drill is endless and can be left at any time. Each item has a record `{ n, w, d, x }`: answers, wrong answers,
the day of the last answer, `x = 1` when the last answer was wrong.

1. An item answered wrong comes back after 3 to 6 other items, again and again until it is answered right.
2. Otherwise an item is drawn at random by weight: 1, times 4 if its last answer in an earlier run was wrong
   (`x`), times 2 if it was never asked (`n = 0`), times 3 for an irregular slot of the `forms` topic.
3. Never the item just shown, and in `forms` not the same verb twice in a row, unless nothing else is left.

### 12.3 What an answer does

- Nothing in the learning state: `learn` is not touched (no `tick`, no `n`/`w` of the word, no interval, no
  return to the queue). A missed article does not send the noun's spelling back to be learned. Whether a miss
  should bring the item back on a schedule of its own is left to the change of the review schedule.
- The item's record is updated and stored at once.
- The day's statistics count it as RANDOM's answers are counted: an exercise, a right answer if it was one, and
  the time spent.

### 12.4 Storage

`drills` is a fourth stored part next to `settings`, `learn` and `days` (`da1:v2:drills`), and an optional key
of the backup (format 2 stays; a backup without it loads as before):

```jsonc
{
  "articles": { "a1-core:w0007": { "n": 4, "w": 1, "d": "2026-12-02", "x": 0 } },
  "forms": { "artsiom-a1-lessons:sein|du": { "n": 2, "w": 0, "d": "2026-12-02", "x": 0 } },
}
```

The key of an item is the word's progress key, plus `|` and the slot for `forms`. The backup check accepts any
topic id of lower-case letters, digits and hyphens (a backup may know more topics) and checks every record
strictly. Records of words that are not loaded are kept, as progress is. "Reset progress" clears `drills`; a
backup under another app name (legacy conversion) has none.

### 12.5 Screens

- **Home:** a "Тренировка" / "Drills" button under RANDOM, shown once any topic has at least `DRILL_MIN = 5`
  items. The done-for-today screen offers it next to RANDOM.
- **Drills:** the list of topics, one large button each: the name, the number of words it covers, and the number
  of items whose last answer was wrong when there are any. A topic with fewer than `DRILL_MIN` items is shown
  disabled with its count.
- **A drill run:** the exercise screen with the topic's name as the badge (no level). No "Уже знаю" button; "?"
  counts as a wrong answer. After a **right** answer there is no feedback sheet: the answer is confirmed in
  place (the picked article or the typed form turns to the right-answer colour and the whole word is shown) and
  the next exercise comes by itself after 0.7 s; a tap moves on at once. After a **wrong** answer the usual
  feedback sheet opens (the right answer against the given one, the word, the gloss, for a verb its table of
  forms with the asked person marked as after a wrong sentence) and waits for "Дальше". Closing the run returns
  to the Drills screen.
- No texts that explain the screen (owner's rule).

### 12.6 Engineering

- `app/js/drills.js`: the registry, the items of a topic, the choice of 12.2 (with `rng` passed in), the record
  update. Pure; unit tests for each rule with a seeded generator, and for the backup check of `drills`.
- e2e: Drills from the home screen with a learned state (`?debug` helpers), a right answer (moves on by itself)
  and a wrong one (sheet) in the `forms` topic, the disabled topic, light and dark at 390×844.
- The `articles` topic is entered into the registry once the exercise of section 13 exists.

### 12.7 As built (where the implementation fills in)

- **Topics,** in this order on the Drills screen: `articles` (a learned word with `exercises.hasArticleExercise`,
  key = its progress key, exercise `art`; a noun with two articles is one item, either article right) and `forms`
  (every slot of a learned verb with `conj`, exercise `ft`).
- **Items** carry `key`, `id` (the word) and `weight` (the topic's own factor; forms: 3 for a slot marked by 11.3,
  `forms.irregularSlots`, so a vowel-change verb's `er` counts even when 4a does not ask it). The app builds the
  exercise with the item (`buildExercise(id, exercise(item), item)`); forms typing is a sitting of the one slot.
  In a drill the badge is the topic's name, also for the article exercise (not "Артикль").
- **12.2:** rule 3 is applied to every topic as "not the same word twice in a row" (for `articles` an item is a
  word, so it is the same rule). Items waiting to come back are left out of the draw until their turn; a due item
  of the verb just shown waits one more item; two due at once come earliest first.
- **12.4:** the export writes `drills` only when there are records, so a backup without drills exports unchanged.
  The check wants `n >= 1` (a record is written by an answer), `w <= n`, `x = 1` only with `w >= 1`, and an item
  key `<progress key>` or `<progress key>|<part>`, the part of lower-case letters, digits and hyphens.
- **12.5:** the run's day line (exercises, words learned) stays as in learning. After a right answer the screen
  stays in its answered state (forms: the field and the gap green, the buttons disabled; articles: the article in
  the gap, its button green), and a tap anywhere (or Enter) moves on before the 0.7 s, except on the close button,
  which closes the run. Typing keeps the keyboard up. After a wrong answer the field keeps the given form in red
  (articles: the pick red) under the sheet. The home and done-screen button carries the names of the open topics
  as its second line.

## 13. The article exercise (owner's request, 2026-12-02)

An exercise that asks nothing but the article of a noun. Exercise id `art`.

- **For which words:** a noun with at least one article in `a`. Nothing else decides it.
- **Screen:** the noun without its article, large, with a gap before it ("\_\_\_ Tisch"); under it the gloss (it
  tells apart nouns written the same, der See and die See); the three buttons der, die, das in that order,
  large enough for a thumb. A tap on a button is the answer; there is no "Проверить". "?" counts as wrong.
- **Right** when the tapped article is one of `a` (`exercises.articleRight`). A noun with two articles: either
  is right, and the feedback shows both.
- **After the answer** the feedback sheet of every exercise: right or wrong, the tapped article against the
  right one after a mistake, the whole word with article and plural, the gloss, one example, the speaker button.
  With auto-play on, the word is spoken with its article.
- **Where it is used:** the `articles` topic of the drills (section 12). In learning nothing changes: levels 3,
  4 and 5a keep their article question (section 2).
- **Engineering:** the pure part in `exercises.js` (which words, building the exercise, judging), the screen in
  `app.js`, texts in `i18n.js`. Outside a drill the badge reads "Артикль" / "Article". Under `?debug` the word
  page of a noun has a button that opens the exercise for that word, so the e2e test reaches it without the
  drills: a right and a wrong answer, a noun with two articles, a long noun ("Sehenswürdigkeit"), light and dark.

### 13.1 As built

- `exercises.js`: `ART = "art"`, `hasArticleExercise(word)`, `buildArticleExercise(word)` (`{ noun, options,
  right }`), `judgeArticle(word, picked)` (`{ ok, given, right }`). In `app.js` the exercise goes through the
  normal pipeline: `buildExercise(id, "art")`, the screen `art` of `viewExercise`, `finish()`, the feedback sheet.
  `startOne(id, ex, mode)` opens one exercise of one word; a drill can build its exercises the same way.
- The screen has no instruction line and no "Уже знаю" button (the exercise asks the article, not the word). After
  the answer the gap shows the right article (both for a noun with two), the right buttons turn green and a wrong
  pick red. The comparison on the sheet shows the noun with the tapped article against the whole word ("das Tisch"
  / "der Tisch"). Keys 1, 2 and 3 tap der, die and das.
- Under `?debug` the word page of a noun has a "Попробовать упражнение" section with the button "Артикль". It opens
  a run of mode `"try"`: one exercise whose answer changes nothing in `learn` or the day's counts; "Дальше" and
  closing return to the word page.

## 14. Review schedule: rests that grow with every right review (owner's decision, 2026-12-02)

Until now a learned word rested 1 to 5 days and a review asked two exercises. A simulated year (A1, 150
exercises a day, 90 % right) showed what that costs: every word learned once after 71 days, then nothing but
reviews, about 600 words always waiting past their day and reviews 9 days late on average; with A1+ about 1,640
waiting. The backlog set the real pace, the same for a word always right and a word often missed.

The owner's aim: learn many words fast (about 50 a day), see a new word again soon, then at longer and longer
rests after every right review, and never lose sight of a word.

### 14.1 The model

FSRS (version 6) with its published default parameters, ported from the reference implementation
`open-spaced-repetition/py-fsrs` (MIT; attributed in the README, the licence notes and the About text).

- Every learned word has a **stability** `S` (the days after which the chance to recall it is 90 %) and a
  **difficulty** `D` (1 to 10). The chance to recall it `t` days after the last review is
  `R = (1 + F·t/S)^(−w20)`, with `F = 0.9^(−1/w20) − 1`.
- A right review multiplies `S` (more for a low `D`, more for a small `S`, more the lower `R` was when it was
  asked); a wrong one cuts `S` and raises `D`.
- The next rest is the number of days after which `R` falls to the **target**: `round(S · (target^(−1/w20) − 1) / F)`,
  at least 1 day, at most `MAX_IV = 180`. Target 0.95 (owner's choice): the rest is 0.40 · `S`.
- `app/js/fsrs.js`, pure: the 21 parameters, `recall(t, S)`, `interval(S, target)`, `first(grade)` → `{ S, D }`,
  `review({ S, D }, t, right)` → `{ S, D }`, `fuzz(days, rng)`. Grades: a wrong review is "again", a right one
  "good"; "hard" and "easy" are used only for the first state (14.3). The same-day formula and the fitting of
  parameters to one's own history are not ported.
- Rests of 3 days and more are spread with the reference's fuzz range (drawn with the engine's `rng`), so the
  words learned on one day do not all return on one day.
- **Setting** `settings.retention`: 0.95 by default; Settings offers 95 %, 93 % and 90 %. A change applies to a
  word from its next completed review; nothing is rescheduled.

Rests in days at 95 % when every review is right:

| How the word was learned         | Rests                    |
| -------------------------------- | ------------------------ |
| without a wrong answer           | 1, 3, 8, 19, 43, 89, 175 |
| with wrong answers               | 1, 2, 4, 8, 16, 30, 53   |
| "Уже знаю"                       | 3, 9, 23, 54, 117, 180   |

A missed review brings the word back the next day, and its rests then grow more slowly. A review done late
counts for more: a word due after 8 days and still known after 30 rests 39 days next, not 19.

### 14.2 State of a word

Three more fields in `progress[id]` (6.1):

```jsonc
{
  "st": 19.83,          // stability in days
  "df": 2.12,           // difficulty, 1..10
  "lr": "2026-12-02"    // the day of the answer that last set st and df
}
```

`iv` stays: the days of the current or last rest, now 1 to 180; `iv >= 1` still means learned and `iv == 0` in
learning. `due` is unchanged. `clean` now means: this waking has not been graded yet.

### 14.3 Answering (replaces the step-5 rules of 6.2)

1. **Learned for the first time** (the review stage completed by a word without `st`): the exercises are as
   before (a word: 5, then 5a; a verb: one sentence). The state is `first("good")` if the word never had a wrong
   answer (`w = 0`), else `first("hard")`; `lr = today`, `iv = interval(S)`, `due = today + iv`.
2. **A review of a learned word is one exercise**: a random one of 5 and 5a, for a verb one sentence.
   - Right at the first answer: `review(state, today − lr, right)`, then the word rests: `iv`, `due`, `lr = today`.
   - Wrong at the first answer: `review(state, today − lr, wrong)` once, `lr = today`, `clean = false`. The word
     stays in the queue (the "wrong" gap) until an answer is right, then rests `interval(S)` days. Further wrong
     answers of that waking do not change `S` and `D`.
   - The drop rule stays (2 wrong answers, a verb 3: one step down, `iv = 0`, learned again through the steps,
     both 5 and 5a). The word keeps `st` and `df`: when it completes the review stage again it rests
     `interval(S)` days and counts as a later review, not as a newly learned word.
3. **"Уже знаю":** `first("easy")`, `lr = today`, rest as for any word.
4. **RANDOM:** a right answer changes nothing, as before. A wrong one is a wrong review
   (`review(state, today − lr, wrong)`, `lr = today`) and sends the word back to its review stage as in 6.4.
5. Late and early reviews need no rule of their own: the days since `lr` enter the formula.

### 14.4 Mastered

`wordStatus` says "mastered" when `iv >= MATURE_IV = 21` (a rest of three weeks or more). Everything that
counts mastered words uses it.

### 14.5 Progress from before (nothing is lost, nothing to do by hand)

A learned word without `st`, stored before this version or read from an older backup, gets its state when it
is first read (`engine.fit`), as if its old rests had been reviews of this model:

| Old `iv` | `st` if `w = 0` (`df` from 2.12) | `st` otherwise (`df` from 5.11) |
| -------- | -------------------------------- | ------------------------------- |
| 1        | 2.31                        | 1.29                       |
| 2        | 7.32                        | 4.55                       |
| 3        | 16.13                       | 10.47                      |
| 4        | 28.16                       | 18.70                      |
| 5        | 43.09                       | 28.99                      |

(The table is computed by `fsrs.js` from `first` and right reviews after rests of 1, 2, 3 and 4 days, not typed
in.) `lr = due − iv` days for a word that rests or waits, else the day of its last answer (`t`). Its `due` and
`iv` stay, so it comes back when it would have, and its next rest is the model's: an old "5 days" word that is
right on its day rests 24 days next (its stability of 43 alone would give 17; the right review adds to it).

The backup stays format 2: `st`, `df` and `lr` are optional in the check (`st > 0`, `df` 1 to 10, `lr` a day),
`iv` may be 0 to 180. A backup made before imports as it is. The conversion of 10.2 runs first and is unchanged.

### 14.6 The queue

The rules of 6.3 stay, `REVIEW_ROOM` included. A review is now one exercise, so due words pass through the
queue faster. Whether `REVIEW_ROOM` or `MAX_ACTIVE` should change is decided by the simulation (14.7), not
guessed.

### 14.7 Simulation and targets

`tools/simulate.mjs` gets a memory: the virtual learner answers a review right with the chance `R` of this
model for the days since the last review, with a true stability of the model's times `--forget` (1 by default;
0.7: a learner who forgets faster than the parameters assume). Levels 0–4 keep their fixed accuracies. New
output: reviews per day by month, the share of reviews answered right, how late reviews are shown, the words by
length of rest at the end.

Targets, A1 only, seeds 1–3, 90 % right on the levels, target 0.95:

| Learner                         | Every word learned once | Reviews a day                                    | Reviews on their day        |
| ------------------------------- | ----------------------- | ------------------------------------------------ | --------------------------- |
| 150 exercises a day             | within 85 days          | under 30 on average after day 180                | 90 % once all are learned   |
| 450 a day (about 50 new words)  | within 25 days          | under 150 on average in month 1, under 40 after day 90 | 90 % from the first day |

With `--forget 0.7` the numbers are reported, not judged. A target that is missed is reported to the lead with
the numbers; it is not tuned away.

### 14.8 Screens

- Settings: the target (14.1). About: the attribution of the schedule.
- Wherever a word's rest or next review is shown, it is the real one. "Mastered" follows 14.4.
- Nothing else changes; no texts that explain the schedule.

### 14.9 Drills

A drill answer does not touch `st`, `df` or `lr` in this version (12.3).

### 14.10 Engineering

- `fsrs.js` is tested against numbers produced by the reference implementation (a fixture in
  `tools/fixtures/`, with a note saying how it was made): first states, right and wrong reviews at several
  delays, intervals at the three targets, the fuzz range.
- Unit tests for every rule of 14.3–14.5 and for the backup check; the e2e test follows (a review is one
  exercise; mastered at 21 days).

### 14.11 As built (where the implementation fills in or differs)

- **`fsrs.js`** is a port of py-fsrs 6.3.4 (`fsrs/scheduler.py`): `W`, `recall`, `interval(S, target, max)`,
  `first(grade)`, `review({ S, D }, t, right | grade)`, `fuzzRange(days, max)`, `fuzz(days, rng, max)`; intervals
  and fuzz bounds are rounded as Python does (halves to even), a fuzzed rest is `floor(rng · (hi − lo + 1) + lo)`
  as in 6.3.4. `tools/fixtures/fsrs-vectors.json` holds the reference's numbers (first states, recall, reviews of
  every grade at delays of 1–400 days, intervals at 0.95/0.93/0.90 with maxima 36500 and 180, review chains, fuzz);
  `tools/fsrs_vectors.py` makes it. The port matches it to 1e-14. The tables of 14.1 and 14.5 (stability) come out
  of it unchanged.
- **Stored state:** `st` and `df` to 4 decimals. `settings.retention` is absent until the learner picks a target
  (absent = 0.95), so settings and backups from before stay byte for byte as they were.
- **Same-day reviews:** a review with `lr` today (a RANDOM mistake on the day of a review, say) uses the long-term
  formulas with `t = 0`: a wrong one still cuts `S`, a right one leaves it.
- **Waking** sets `clean = true`; a word learned for the first time does not use `clean` (only `w = 0`). A wrong
  answer is a review of the model only at the review stage of a word with `iv >= 1` that is still `clean`; after a
  drop (`iv = 0`) the relearning is part of the same waking and changes nothing until the word completes the stage
  again, rests `interval(S)` days and counts as `"later"`.
- **RANDOM:** a mistake keeps `iv` (the days of the last rest, 14.2) instead of `max(1, iv − 1)` (6.4); the next
  rest comes from `S`. The word is back at its review stage with `clean = false`, so its next right answer rests it.
- **14.5:** the conversion runs in `engine.fit` (every read of a word by the engine; `today` when the word has no
  `due` and no last answer) and in `wake` before `due` is cleared. Its `df` follows the right reviews assumed:
  2.12, 2.11, 2.10, 2.10, 2.09 for old `iv` 1–5 (5.11 … 5.07 with wrong answers). An old "5 days" word gets `st`
  43.09 and rests 24 days after its next right review on its day (`t = 5`).
- **Queue (14.6):** `REVIEW_ROOM` 15 → 8, `MAX_ACTIVE` stays 31. With 15 the 150-a-day learner learned every A1 word
  once after 86–88 days (target 85); 9–10 still miss (86–88), 8 meets every target, 7 too (66–75 days, 92–97 % of
  reviews on their day once all are learned). `MAX_ACTIVE` 35 or 40 does not help (86–89 days).
- **Drills (14.9):** a drill takes "learned" as `iv >= 1` (`engine.isLearned`): a word that dropped out of its
  review stage (`iv = 0`, memory kept) leaves the drills until it completes the stage again.
- **Simulation (14.7):** a review is an exercise of a learned word (`iv >= 1`), its repeats after a mistake
  included; only its first answer is drawn from the memory, the repeats from the level's accuracy. A1, 90 %, target
  0.95, 365 days, seeds 1–3, `REVIEW_ROOM` 8:
  - 150 a day: every word learned once after 75, 82, 83 days; reviews a day after day 180: 21.6, 20.8, 22.3; on
    their day once all are learned: 97.5, 99.0, 100 %; first answers right 93–94 %.
  - 450 a day: 24, 23, 23 days; reviews a day in month 1: 133.3, 133.5, 135.2, after day 90: 21.7, 21.1, 22.9; on
    their day from day 1: 99.9, 100, 100 %.
  - `--forget 0.7`: 150 a day 70, 72, 70 days, after day 180 38.9, 34.2, 33.6 a day, 91.6–93.3 % on their day;
    450 a day 24 days, month 1 143.9–146.5, after day 90 33.2–35.5, 99.7–99.8 % on their day; first answers right
    90–92 %.
- **Screens:** Settings → Exercises: "Цель повторений" with 95 % / 93 % / 90 %; About: one line naming FSRS 6 and
  py-fsrs (MIT, © 2022 Open Spaced Repetition). The toast of "Уже знаю" and the feedback after a completed review
  give the real rest; the word card's note no longer promises 5 days.
