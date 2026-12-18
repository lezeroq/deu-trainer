# Deutsch Trainer (deu-trainer): design

Deutsch Trainer is an offline phone app (a PWA) for learning German words, for Russian speakers. It has one user and
no backend, and it keeps progress on the device. It is a sister project of `lebenindeutschland`: the two share
repository conventions (see that project's `AGENTS.md`), not the stack.

This document is the specification of the app. Code comments and `AGENTS.md` refer to its sections by number, so the numbers stay as they are.

## 1. What the app is

The learner works through German words with exercises of rising difficulty. Every word comes back after a rest that grows with each right review.

- **Two built-in sets.** The default set (id `a1-core`) has 938 words and is on by default. The second built-in set (id `a1-extra`) has 1,035 more words and is off by default; a switch in Settings turns it on. The `set` field of `data/words.json` says which word is in which set. This data is frozen, because progress is stored under the set ids.
- **Most common first.** Every word has a frequency number, and words are learned in order of frequency.
- **Example sentences.** Every word has a few tens of example sentences. They use only words from the list.
- **Seven exercise types**, called levels, of rising difficulty (section 5).
- **A learning queue** with spaced returns (section 6) and a day-based review whose rests grow with every right review (section 14).
- **RANDOM mode** (6.4) and a statistics page with the time spent and a GitHub-style calendar (section 8).

The two built-in sets are plain data. The app works with a list of sets and does not know which built-in set a word is in (section 10).

## 2. Basic choices

| Topic              | Choice                                                                                                                                                                                                       |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Interface language | Russian (the default) and English, in `src/i18n/`                                                                                                                                                             |
| Served at | The root of its host, in production and locally (the build names no path); built into `dist/` |
| Dropping a level   | One level down from the current one, never below level 0                                                                                                                                                     |
| Day boundary       | Local midnight                                                                                                                                                                                               |
| What is typed      | The word without its article (`answer` in the data). Case is ignored. `ae`, `oe`, `ue` and `ss` are accepted for `ä`, `ö`, `ü` and `ß`. Typographic variants of spaces, apostrophes and hyphens are ignored |
| Noun articles      | Shown on levels 0–2. On levels 3, 4 and 5a the learner first picks `der`, `die` or `das`, always. A wrong article is a wrong answer, unless "don't count a wrong article" is on (section 20) |
| Level 5 (gap)      | The gap wants the form used in the sentence. If the learner types the base form or another correct form, the app says "right word, wrong form" and allows one retry without penalty                          |
| Synonyms           | If the typed word is a different word of the list with the same Russian gloss, the app says "also correct, but another word is meant" and allows a retry without penalty                                     |
| Sound              | A speaker button and optional auto-play, using the browser's German speech synthesis. Both are hidden when the device has no German voice                                                                    |
| Time tracking      | Time counts while the app is visible and the learner is active. A pause of more than 60 s without interaction is not counted                                                                                 |

## 3. Repository layout

| Path                                                                                                         | What                                                                                                                                       |
| ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `data/words.json`                                                                                            | The word list: ids, word, set, article, plural, frequency, difficulty, rank. Source data kept by hand, checked by `tools/validate_words.py` |
| `data/glosses.json`, `data/conj.json`, `data/forms.json`, `data/examples/*.json`, `data/translations/*.json` | Russian glosses, present tense of verbs, inflected forms, example sentences and their translations                                         |
| `tools/validate_examples.py`, `tools/content_*.py`                                                           | Content checks and helpers                                                                                                                 |
| `index.html`                                                                                                 | The page, Vite's input; it loads `src/main.ts`                                                                                             |
| `public/`                                                                                                    | The manifest and the icons, copied unchanged to the same URLs                                                                              |
| `src/`                                                                                                       | The app in Svelte 5 and TypeScript, in layers (`ARCHITECTURE.md`): domain, data, platform, i18n, app, ui, styles                           |
| `tools/sw.template.js`                                                                                       | The service worker's template; the build fills in the version and the precache list                                                        |
| `tools/build_app.py`, `tools/**/*.test.ts`, `tools/simulate.mjs`, `tools/e2e.mjs`, `Makefile`               | Build and tests                                                                                                                            |
| `dist/` | The built app, ignored by git                                                                                                              |

## 4. Data

### 4.1 `data/words.json`

The file is an array of 1,973 objects, kept by hand. `tools/validate_words.py` checks it.

```jsonc
{
  "id": "w0007", // stable; never renumbered or reused
  "answer": "Tag", // what the learner types; no article, no "?", "!", "(…)", no leading or trailing "-"
  "pos": "noun",
  "set": "a1-core", // the built-in set (`SETS` in tools/build_app.py): a1-core or a1-extra
  "articles": ["der"], // nouns only: one article, sometimes two
  "plural": "Tage", // null if the word is not used in the plural; "A/B" if there are two plurals
  "feminine": null, // for example "die Lehrerin, -nen" on "Lehrer"
  "zipf": 5.69, // general German frequency (wordfreq, CC BY-SA 4.0)
  "freq": 0.759, // zipf / 7.5
  "difficulty": 0.136, // 0 to 1; a heuristic for how hard the word is to spell and recall
  "rank": 131 // position in the learning order over all words, by freq - 0.2 * difficulty; 1 is first
}
```

`pos` is one of: `noun`, `verb`, `adj / adv / pronoun / prep / other`, `phrase / expression`, `determiner`, `proper noun / language / sport`, `prefix`, `suffix`, `interjection`.

Two different words can share an `answer` (`sein` as a verb and as a possessive, `mal`). Their glosses tell them apart. Phrases have spaces in `answer` (`Guten Tag`, `Rad fahren`).

Changing `set` moves a word to the other built-in set. The word then gets a new progress key (10.2).

### 4.2 Content files

The files are described in `CONTENT.md`. All of them may be missing or partial at build time, and the app works with what exists.

- `data/glosses.json`: one short Russian gloss per word, as `{ "w0007": "день" }`.
- `data/conj.json`: the present tense of the built-in verbs (section 11), as `{ "w0597": { "ich": "stehe auf", … } }`. The build puts it into the set files as `conj`.
- `data/forms.json`: the inflected forms of a word, as `{ "w0012": ["sein", "bin", "bist", "ist", "sind", "seid", "war", …] }`.
- `data/examples/<nnn>.json`: example sentences, as `{ "w0007": ["Der [[Tag]] ist schön.", …] }`. The word's form in the sentence is wrapped in `[[ ]]`. A separable verb split in two has two marks: `Ich [[kaufe]] heute [[ein]].`
- `data/translations/*.json`: Russian translations of the example sentences, as `{ "w0007": { "Der [[Tag]] ist schön.": "День прекрасен." } }`. The key is the sentence exactly as in `data/examples/`, marks included. A sentence whose text changed has no translation.

### 4.3 What the build ships

The build writes `dist/data/`: one file per built-in set, `data/sets/<id>.json`, and `data/sets/index.json`. A set file has the format of 10.1. Its words are in rank order, with gloss, forms, the present tense of verbs (`conj`), examples and translations inside. More in 10.3.

A word without a gloss shows its German word. A word without sentences ships none.

## 5. Exercises

The prompt of an exercise is the Russian gloss. For nouns the German side is shown as `der Tag`, followed by `(мн. die Tage)` when the word has a plural, and by the feminine form when there is one.

| Level     | Screen                                                                                                          | Correct when                       |
| --------- | --------------------------------------------------------------------------------------------------------------- | ---------------------------------- |
| 0 Card    | The German word, the gloss and one example with the word in bold. Button "Дальше"                               | always                             |
| 1 Choice  | The gloss and two German options, one right and one wrong                                                       | the right option is tapped         |
| 2 Vowels  | The gloss and the German word with 2–4 vowels blanked. Vowel buttons fill the blanks in any order. "Проверить" | all blanks are right               |
| 3 Letters | The gloss and shuffled letter tiles of the word. Tap tiles to build the word, tap a placed letter to take it back | the built word equals the answer   |
| 4 Letters+ | As level 3, with 2–4 wrong letters among the tiles                                                             | as level 3                         |
| 5 Gap     | An example sentence with the word missing; a text input, no tiles; the gloss is shown as a hint                | the typed form equals the missing form |
| 5a Recall | The gloss only; a text input                                                                                    | the typed word equals the answer   |

### How levels are named

Every word has six levels, 0 to 5. The learner sees them as "Уровень N" / "Level N" on the exercise badge, the word page, the word list, the home screen and the statistics.

A level that is an optional extra on a word's path carries a letter:

- 5a (recall) is in the review stage of every word.
- 1a (forms choice, a choice like level 1) and 4a (forms typing, typing like level 4) belong to verbs with forms (11.2).

Anything that groups or counts words by level has exactly six buckets, 0 to 5. A lettered level counts in the bucket of the main level the word last passed on its path: a verb at 1a or 4a is in bucket 4, and a word at 5a is in bucket 5.

Counters used to move a word on (the mistakes on a level, the persons passed) are never shown as numbers.

Internally a word has a step `s` (`step` in code), its index on its path (6.1). The pure function `levelOf(track, step)` in `src/domain/engine.ts` turns it into `{ label, bucket }`, and every screen uses it.

### Rules of each exercise

**Level 1.** The wrong option is another word with the same `pos` and a different gloss, close in rank. A word of similar length or with the same first letter is preferred. For nouns both options show their article.

**Level 2.**

- The vowels are `a e i o u ä ö ü y`.
- The number of blanks depends on the length of the word: 2 for words up to 5 letters, 3 for 6–9 letters, 4 for 10 letters or more. A word never gets more blanks than it has vowels and never fewer than 1.
- The buttons are the blanked vowels plus other vowels, up to 6 in all.
- A letter button puts its letter into the selected blank, at first the first empty one, and moves the selection to the next empty blank. The buttons stay available, because a letter may be needed twice.
- Tapping a filled blank clears it and selects it, so one tap changes one's mind. Tapping an empty blank selects it.
- Nothing is judged and nothing is coloured right or wrong while the learner fills in.
- "Проверить" is on as soon as one blank is filled. It judges the whole word once (`exercises.judgeBlanks`). The answer is right only if every blank holds its letter; a blank left empty is wrong.
- After the check each blank is marked right, wrong or shown. "Ваш ответ" shows what was entered, with an empty blank as "\_".
- "Не знаю" stays.
- Keyboard: letter keys fill, Backspace clears the blank before the selection, Enter checks.

**Levels 3 and 4.**

- Spaces and hyphens of phrases are fixed in place and are not tiles.
- The exercise is checked when all slots are filled, with the button "Проверить". A wrong letter does not fail it early.
- The wrong letters of level 4 are plausible ones that are not in the word: neighbour vowels, `ä` for `a`, `s/ß`, `d/t`, `b/p`, `ie/ei`.

**Level 5.**

- It uses only sentences with exactly one `[[ ]]` mark. If the word has none, level 5 shows the level 5a screen.
- Sentences rotate, so the same one is not shown twice in a row.

**Text inputs** (levels 5 and 5a) have `autocapitalize="off" autocomplete="off" autocorrect="off" spellcheck="false"`, and Enter submits. There are no helper buttons for `ä ö ü ß`, because the phone keyboard has them, and `ae/oe/ue/ss` are accepted too.

### On every exercise screen

- **Feedback sheet.** After every answer a sheet shows right or wrong, the full word with article and plural, the gloss, one example, the speaker button and "Дальше". After a wrong answer it also shows the learner's input against the right one.
- **"?" button.** Levels 1 to 5a have a "?" button ("не знаю"). It counts as a wrong answer and shows the feedback sheet.
- **Light bulb.** Every example sentence that has a translation (level 0 card, level 5 gap, feedback sheet, word card) has a light-bulb button. It shows the Russian translation under the sentence and hides it again. It is a hint: it never counts as an answer and never changes the schedule. On the exercises that put a word into a sentence its translation stays open from one exercise to the next once the learner opens it (section 18).
- **"Уже знаю".** Every exercise screen of a word, levels 0–5a and the card included, has the "Уже знаю" button in the same place: top right, next to the level badge, until the exercise is answered. The card's bottom bar has only "Дальше". The word card in "Слова" has the same action under the same name, "Уже знаю". It marks the word learned at once (6.2), moves straight on to the next exercise and shows a toast with "Отменить", which restores the word and the day's counters.

## 6. Learning rules

All of this is pure logic in `src/domain/engine.ts`, with no DOM or storage access. It has unit tests and a simulation (section 9). The constants are at the top of the file.

The learning rules here decide which word comes next, when it comes back and when it drops a level. How long a learned word rests, when it counts as mastered and what a review asks are in section 14.

### 6.1 State of a word

Progress is stored per word, as `progress[id]`. The stored keys are short; the code reads them under longer names
(`src/data/stored.ts` renames them on reading and writing, so the stored JSON stays the same). This document uses
the stored keys.

```jsonc
{ "s": 3, "f": 0, "at": 412, "p": 0, "iv": 0, "due": null, "clean": true, "n": 12, "w": 2, "t": 1730000000000 }
```

| Field   | In code        | Meaning                                                                                                                                                                                          |
| ------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `s`     | `step`         | The step on the word's path. Steps 0–4 are levels 0–4, and step 5 is the review stage (levels 5 and 5a). A verb with forms has steps 0–7 (11.2). `levelOf()` shows a step as a level (section 5) |
| `f`     | `mistakes`     | Wrong answers at the current step since it was entered                                                                                                                                           |
| `at`    | `nextTick`     | The exercise counter at which the word may be shown again                                                                                                                                        |
| `p`     | `reviewBits`   | Review stage only: bit 1 = level 5 passed, bit 2 = level 5a passed                                                                                                                               |
| `iv`    | `intervalDays` | The days of the current or last rest, 1 to 180. 0 means the word is in learning and has no rest                                                                                                  |
| `due`   | `due`          | `"YYYY-MM-DD"`. The word is hidden until this day. Set when the review stage is completed                                                                                                        |
| `clean` | `clean`        | True while the word has had no wrong answer since its review stage was last entered or since it woke (14.3)                                                                                      |
| `n`     | `answers`      | Total answers                                                                                                                                                                                    |
| `w`     | `wrongAnswers` | Total wrong answers                                                                                                                                                                              |
| `t`     | `lastAnswerMs` | When the word was last seen                                                                                                                                                                      |

A learned word also has `st`, `df` and `lr` (14.2; in code `stability`, `difficulty`, `lastReviewDay`). A card put
off has `sn` and a card with recent wrong answers `wr` (17; in code `snoozedUntilMs`, `recentWrongBits`).

The names of a word's states:

- **New:** the word has no entry.
- **Resting:** `due` is in the future.
- **Learned:** `iv >= 1`. The word has completed its review stage at least once.
- **Mastered:** `iv >= MATURE_IV = 21` (14.4).

The global exercise counter `tick` grows by one with every answered exercise and is stored with the progress.

### 6.2 Answering

- **Right answer, steps 0–4:** `s += 1`, `f = 0`, `at = tick + random(8..14)`. Entering step 5 sets `p = 0` and `clean = true`.
- **Right answer, step 5:** the bit of the exercise just done is set in `p`. A word that is learned for the first time needs both bits, 5 and 5a. A review of a learned word is one exercise, so one bit is enough. What a completed review does to the rest is in 14.3. If the review is not complete, `at = tick + random(8..14)` and the other exercise comes next.
- **Wrong answer, any step:** `f += 1`, `clean = false`, `at = tick + random(20..30)`.
- **Drop:** when `f` reaches 2 (3 at steps 5, 6 and 7 of a verb with forms, 11.2), the word goes one level down: `s = max(0, s - 1)`, `f = 0`. If the word was at step 5, it also gets `p = 0` and `iv = 0`, so it is learned again through the steps. It keeps its memory state (14.3).
- **Which exercise at step 5:** while `iv = 0`, the order is 5, then 5a. A review of a learned word is a random one of the two.
- **Waking:** when a resting word's `due` day arrives it re-enters the queue at step 5 with `p = 0`, `at = 0` and `clean = true`. 6.3 says how many wake at once.
- **"Уже знаю" (I know this):** the word leaves the queue without an answer, as if it had completed the review stage: `s = 5`, `p = 0`, `f = 0`, `clean = true`. Its memory state and rest are set as in 14.3. It counts as a learned word of the day, but only if it was not learned already. It does not count as an exercise or as a right answer.

**A young word marked "Уже знаю".** A young word is one in the queue that is introduced, at steps 0–2 and never learned. When it is marked, it gives its place to the next new word in learning order at once. The new word comes in at step 0, due now, if new words are left and the queue has room by the rule of 6.3 (`MAX_ACTIVE`). A word at step 3 or higher, a learned or resting word, or one never introduced (marked from the word list) is not replaced.

Undo puts the word back as it was and takes the replacement out again, unless the replacement has been answered or is the exercise on the screen. The replacement counts as a new word of the day when it is first answered.

### 6.3 Choosing the next exercise

`active` is the set of words that have an entry and are not resting. `eligible` is the active words with `at <= tick`.

| Constant      | Value    | What it limits                                                                       |
| ------------- | -------- | ------------------------------------------------------------------------------------ |
| `LOW_WATER`   | 5        | New words are introduced when fewer than this many active words are at steps 0–2     |
| `MAX_ACTIVE`  | 31       | No new words are introduced while this many words are active                         |
| `BATCH`       | 10       | New words introduced at once                                                         |
| `REVIEW_ROOM` | 8        | Due words wake only while fewer than this many review-stage words are active         |
| `GAP_OK`      | 8..14    | Exercises until a word comes back after a right answer                               |
| `GAP_BAD`     | 20..30   | Exercises until a word comes back after a wrong answer                               |
| `DROP_AFTER`  | 2        | Wrong answers at one step that move a word one level down                            |

**Waking.** Before each choice, the resting words whose day has come wake up (6.2). They wake gradually. At most `REVIEW_ROOM - (review-stage words already active)` words wake, and never more than `MAX_ACTIVE - active.length`. The word with the earliest `due` day wakes first, and a tie goes to the word earlier in the learning order. A backlog of reviews cannot crowd out new words this way.

**The choice.**

1. If fewer than `LOW_WATER` active words are at steps 0–2, `active.length < MAX_ACTIVE`, and new words are left in the enabled sets, introduce the next `BATCH` new words in learning order (10.5) at step 0, with `at = tick, tick+1, …` so they are shown one after another.
2. If `eligible` is not empty, take the word with the smallest `at` (a tie goes to the word earlier in the learning order). Never take the word just shown unless it is the only one.
3. If nothing is eligible, new words are left and `active.length < MAX_ACTIVE`, introduce a batch as in 1.
4. If nothing is eligible and active words exist, take the one with the smallest `at` early. The queue is short, and waiting would stall the session.
5. If there are no active words, the session is **done for today** (6.4).

This gives the intended start. The learner sees ten new cards, then ten more. Then the first ten come back one level up, mixed with the rest, and a new ten joins whenever the young part of the queue runs low. The numbers are tuned with `tools/simulate.mjs`; the targets are in section 9.

### 6.4 Done for today, and RANDOM mode

When no active words remain, a screen says how many words rest until tomorrow and recommends coming back then. It offers, but does not force:

- **RANDOM:** endless exercises of levels 5 and 5a over all learned words (`iv >= 1`). The word is random, and so is the choice between the two exercises. A forms word gets a sentence (11.2).
  - A right answer changes nothing in the schedule.
  - A wrong answer sends the word back to the review stage, as a wrong review (14.3): `due = null`, `p = 0`, `f = 0`, `clean = false`, `at = tick + random(20..30)`. `iv` stays as it was, and the next rest comes from the memory state. The word's next right answer rests it again. The learner is told that there are words to learn again.
- **A switched-off set.** When the enabled sets have no new words left, the screen offers to switch on a set that is off, such as the second built-in set, and has a button to the Sets screen (10.6).
- **Drills** (12.5).

RANDOM is also reachable from the home screen at any time once at least 10 words are learned.

### 6.5 Sessions

There is no fixed session length. The home screen has one big "Учить" button. The exercise screen shows a thin progress line for the day (exercises done and words learned today) and can be left at any time. Every answer is saved immediately, so closing the app loses nothing.

## 7. Screens

The bottom tab bar has four tabs: **Учить**, **Слова**, **Статистика**, **Настройки**.

| Screen                  | What it shows                                                                                                                                                                                                                                                                      |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Учить** (home)        | Today's numbers (time, exercises, words learned). The queue summary: new, in learning by level, due today, resting, mastered. The "Учить" button and the RANDOM button                                                                                                             |
| **Exercise**            | Full screen: the level badge (0–5a), the exercise, the feedback sheet and a close button                                                                                                                                                                                           |
| **Слова**               | A searchable list of the words of the enabled sets in rank order: word, gloss, level dots and a frequency bar. Filters: all, new, learning, learned. A tap opens the word's card with all examples and two actions: "Уже знаю" (marks the word learned, 6.2) and "Учить заново" (the word is new again) |
| **Статистика**          | Section 8                                                                                                                                                                                                                                                                          |
| **Настройки** (Settings) | The enabled sets with a button to the Sets screen (10.6); the don't-count-a-wrong-article switch (20); the auto-play sound switch; the review target (14.1); the interface language; the theme (system, light or dark); export, import and reset of progress; About (what the app contains, licences, version) |

**Swiping a word in "Слова"** (owner's request, 2026-12-02). A row of the list can be swiped, as mail is archived or deleted on an iPhone, in two stages:

- **Swipe left** shows a green "Уже знаю" button at the right edge of the row. **Swipe right** shows a red "Учить заново" button at the left edge. Only a word with progress has "Учить заново"; a new word does not move to the right.
- **Stage one.** A short swipe, past the width of the button, leaves the row open with the button in view. A tap on the button does the action. A tap anywhere else, a scroll of the list, or a swipe of another row closes it; the tap on the open row itself does not open the word.
- **Stage two.** A long swipe, past half the row's width, makes the button fill the row; letting go there does the action at once. Letting go before that snaps back to stage one or to closed.
- **The actions** are those of the word's card: "Уже знаю" marks the word learned (6.2), "Учить заново" makes it new again. Both show a toast with "Отменить", which puts the word back as it was (for "Учить заново" too, so a swipe by mistake loses nothing).
- After the action the row shows the new dots, or leaves the list if the filter no longer matches it. The list keeps its scroll position, search and filter.
- A swipe starts only when the finger moves more sideways than up or down, so scrolling the list works as before. A tap on a closed row opens the word as before. The card stays the way to do both actions without a swipe.

Design:

- The app is phone first, 360–430 px wide, for one-hand use. Tap targets are at least 48 px.
- The German word is big. There is a light and a dark theme, and no external fonts or requests.
- Colours, cards and the tab bar follow `lebenindeutschland/app`, so the two apps feel related.
- Letter tiles and vowel buttons stay comfortable for 20-letter words: they wrap to several rows.

## 8. Statistics

Statistics are stored per day, as `days["YYYY-MM-DD"] = { ms, ex, ok, new, learned, reviewed }`:

| Field      | In code     | Meaning                                                    |
| ---------- | ----------- | ---------------------------------------------------------- |
| `ms`       | `timeMs`    | Active time                                                |
| `ex`       | `exercises` | Exercises answered                                         |
| `ok`       | `ok`        | Correct answers                                            |
| `new`      | `new`       | New words started                                          |
| `learned`  | `learned`   | Words that completed the review stage for the first time   |
| `reviewed` | `reviewed`  | Words that completed a later review                        |

The page shows:

- **Today:** time spent, exercises, accuracy, new words, words learned.
- **Totals:** words by state (new, learning, learned, mastered) per set, as a stacked bar. The current and the longest streak of days with at least one exercise. The total time.
- **Calendar:** a GitHub-style grid that scrolls horizontally. Columns are weeks, Monday first, and the last 26 weeks are shown. A square has 5 shades of green by `learned + reviewed` of that day: 0, 1–4, 5–9, 10–19, 20 or more. A day with time but no completed word gets the lightest shade. Tapping a square shows the date, the time spent, the exercises and the words learned and reviewed. Today is outlined.
- **Words by level** (0, 1, 2, 3, 4, 5/5a) as a small bar chart.

## 9. Engineering

- **Stack.** Svelte 5 and TypeScript, built by Vite (`ARCHITECTURE.md`). Svelte's runtime, compiled into the bundle,
  is the one runtime dependency. `make` builds the app into `dist/`. `make serve` serves it at
  `http://127.0.0.1:8789/`.
- **Service worker and manifest.** The service worker is versioned by a hash and shows an update banner. The manifest has icons. The icon is the app's own: not the other app's, and nothing that looks official or uses an institution's branding.
- **Modules.**
  - `engine.ts` (`src/domain/`) holds the learning rules (section 6). It is pure.
  - `exercises.ts` (`src/domain/`) builds an exercise from a word (blanks, tiles, distractors) and compares answers. It is pure, with seeded random for tests.
  - `store.ts` (`src/data/`) keeps progress in `localStorage` under the prefix `da1:v2:` (through `src/platform/storage.ts`) and exports and imports it; `backup.ts` (`src/data/`) checks a backup strictly before it is imported. `addedSets.ts` (`src/data/`) keeps added sets in IndexedDB (through `src/platform/indexeddb.ts`).
  - `sets.ts` (`src/domain/`) checks set files and handles learning order, changes of a set and links. It is pure.
  - `stats.ts` (`src/domain/`) counts the statistics. The interface strings are in `src/i18n/`.
  - `fsrs.ts` (`src/domain/`, 14.1), `forms.ts` (`src/domain/`, section 11) and `drills.ts` (`src/domain/`, section 12) are described in their sections.
  - `src/app/` is the app layer: what the app decides (the run, the screens' data, tabs and routing, sets, settings,
    `?debug`), without the DOM. `src/main.ts` composes it with data and platform for `index.html`.
  - `src/ui/` holds the screens: Svelte 5 components over the app layer, styled by `src/styles/` (the tokens and the
    shared rules) and their own scoped styles.
- **`tools/domain/*.test.ts`** (`node --test`) test the engine rules of 6.2–6.4 one by one, answer comparison (umlauts, case, forms, synonyms), vowel blanking, tile building, and date arithmetic over month and DST edges. The tests of the stored progress, the backup check and the set files are in `tools/data/`, those of the interface strings in `tools/i18n/` and those of the clock in `tools/platform/`.
- **`tools/simulate.mjs`** plays a virtual learner over many days against the real engine and data. Its parameters are the exercises per day and the accuracy per level. It prints the exercises per learned word, the new words per 100 exercises, the longest run without a new word, the queue size over time, and the days until the default set is learned at 150 exercises a day. Its targets:
  - With 90 % accuracy a word needs 8–10 exercises to its first rest.
  - No word repeats within 5 exercises unless the queue has fewer than 6 words.
  - The active queue stays within 15–40 words while new words are left.
- **`tools/e2e.mjs`** uses puppeteer-core with the installed Chrome, as in the other project. It clicks through one exercise of every level, the done screen, RANDOM, the word list and the statistics page with a fake history, in light and dark, and writes screenshots into `build/e2e/`. A `?debug` query adds a way to jump a word to a level and to shift the clock, so this is testable.
- **Content and licences.** Glosses, forms, sentences and translations are written for this app. The frequencies come from wordfreq (CC BY-SA 4.0), attributed in the README and the About text.

## 10. Word sets: separate files, groups, import

A word set is a file of words. The use case: a teacher gives about 100 new words a week on a topic. The learner adds them as a new set, or as a new group of an existing set, and either keeps learning the earlier words or focuses on the new ones only.

### 10.1 A set is one file

A set is one self-contained JSON file. The built-in sets and the sets the learner adds use the same format and the same loader. `docs/SET_FORMAT.md` is the reference for people who write such a file. Keep it in step with this section.

```json
{
  "format": 1,
  "id": "kurs-herbst",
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

**The set.**

- `id` matches `[a-z0-9][a-z0-9-]{0,39}`. It is human readable and unique among all sets in the app.
- `title` is a string, or `{ "ru": …, "en": … }`.
- `groups` is optional. Without it the set has one group with id `main`, the set's title and order 100.

**A group** has an `id` (same pattern as a set id), a `title` (optional, the id by default) and an `order` (a number, 100 by default).

**A word** needs only `w` and `ru`.

- `id` defaults to `w`. Ids are unique inside the set, at most 80 characters, with no control characters.
- `group` defaults to the first group.
- `pos` defaults to `"other"`.
- `a`, `pl`, `fem`, `forms` and `ex` are optional.
- An example is `[german, russian?]`: the German sentence with `[[…]]` marks (4.2), then an optional Russian translation.
- `words[].f` is optional, from 0 to 1. It is a frequency and is shown as a bar. The built-in sets carry it.
- A verb may have `conj` (11.1).
- The position of a word in `words` is its rank inside its group: earlier means learned earlier.

**Checking.** The loader rejects a file with a clear message (which word, which field) instead of loading it partly. The limits are 5 MB and 20,000 words. All text from a set is shown as text, never as HTML.

**Leniency.** So that hand-written files load, the loader accepts more than the letter of this format: unknown fields are ignored (the check tool warns), an example may be a plain string, `a` may be one string, and a numeric word `id` is taken as text.

A word without examples gets exercise 5a where 5 would be due. A word without a single-mark sentence already works this way (section 5).

### 10.2 Identity and progress

The identity of a word in the app is `<set id>:<word id>`, for example `a1-core:w0001`. Progress is stored under it. The same German word in two sets is therefore two cards with separate progress.

The identity never depends on the group, the title, the position or where the set came from. Moving a word to another group, or importing a set again, keeps its progress.

**No backward compatibility.** The app is the owner's own, so it knows one shape of progress, the current one, stored under the prefix `da1:v2:`. It holds no code for older shapes: no migration at start, no conversion on import, and no marker of a migration that ran. The built-in word ids (`w0001` …) stay as they are.

A change that breaks stored progress or the backup comes with a one-off conversion of the owner's progress:

1. The owner exports a backup before the change goes live.
2. A script converts the backup. It is run once and is not kept in the repository.
3. The owner imports the result.

The import refuses a backup that is not of the current shape (10.3). Progress already stored on a device is read as it is. So the conversion has to happen before the owner uses the new version.

### 10.3 Where sets live

**Built-in sets.**

- The build writes `data/sets/<id>.json` in the format of 10.1, with the words in rank order and the examples and translations inside. It also writes `data/sets/index.json`, as `[{ id, title, file, default, count }]`.
- `a1-core` (on by default) has one group with order 1000, and `a1-extra` (off by default) has one with order 2000. The learner's own sets with small order numbers therefore come first.
- The old `words.json`, `examples*.json`, `forms.json` and `sets.json` are gone.
- Built-in sets cannot be deleted, only switched off.

**Sets the learner adds** are stored in IndexedDB: database `deu-trainer`, store `sets`, key = set id. A record is `{ id, file: <the parsed file>, source: { kind: "file", name } | { kind: "url", url }, added, updated }`. IndexedDB is used because a few sets with examples do not fit in `localStorage`. If IndexedDB is not available, the import says so and the app keeps working with the built-in sets.

**The owner's own set files** are in the repository directory `sets/` (`sets/*.json`). The build copies them unchanged to `dist/sets/`, so they are served next to the app.

- They are not built-in sets: they are not in the index, not precached and not part of the version hash. The service worker never answers them from its cache.
- They are added by link like any other set, with a relative address (`sets/kurs-woche-01.json`).
- The build runs the app's own set check on them (`tools/check_sets.mjs`, also `make check-sets`) and warns about a bad file.

**A set from a link** keeps its URL. A relative address is stored resolved, as an absolute URL.

- **Resync** fetches the file again with `cache: "no-store"`.
- A link of the form `https://github.com/<user>/<repo>/blob/<ref>/<path>` is rewritten to `raw.githubusercontent.com` before fetching. Other links are used as given, and the host must allow cross-origin reads.
- A set from a file is updated by importing a file with the same set id again.

**Updating a set** by resync or re-import:

- After the new file passed the check, the stored file is replaced. A failed fetch or a bad file changes nothing.
- Words with the same id keep their progress. Words that are gone keep their progress entries, which are ignored while no word has that identity.
- New groups are on (10.4).
- The app tells what changed, for example "+100 words, 1 new group", or "no changes".

**Adding a set whose id already exists:** an added set is updated after a confirmation. A built-in id is refused.

**Deleting an added set** removes its file and asks whether to delete its progress too. The default is to keep it.

**The backup (export)** has `format: 2`. It contains the added sets (`sets: [{ id, file, source }]`) next to the progress. Import restores them: an added set with the same id is replaced and other added sets are kept. Only a backup of this app (`app: "deu-trainer"`, `format: 2`) in the current shape is accepted (10.2). The check is strict on shape. A progress key only has to look like `<set id>:<word id>`, because the set may not be present.

### 10.4 Switching sets and groups on and off

`settings.sets` is `{ <set id>: true | false }`. A set with no entry has its default; an added set is on. `settings.groupsOff` is `{ "<set id>:<group id>": true }`. Only "off" is stored, so a group that appears later in a set is on without any action.

A word is **enabled** when its set and its group are on.

Disabled words behave as disabled sets always did. They give no new words and are not in the queue, the reviews, RANDOM, the lists or the per-set numbers. Their progress is kept and returns when they are enabled again.

### 10.5 Learning order

The engine takes `order`, the enabled words in learning order. The app builds it by sorting the enabled words by `(group.order, position of the word in its set's file, position of the set in the list)`.

- Groups with the same order number mix word by word.
- A group with a higher number contributes new words only after every word of the groups before it has been introduced.

With the rule of 6.3 (a new batch only while fewer than `LOW_WATER` young words are active) the next group starts when the earlier ones have left the easy levels except for a last few. Words already in the queue or resting are never affected by the order. They keep coming back for as long as they are enabled.

### 10.6 Screens

Settings has a **Sets** screen. It is one tap from Settings and from the "done" card on Home. The screen has:

- One block per set: the title, a switch, a line such as "42 of 100 learned", and the source (built-in, a file name or a link host).
- Under it the groups in order: the order number, the title, a switch and a line such as "12 of 50".
- For added sets: Resync (sets from a link), Update from file (sets from a file) and Delete.
- For built-in sets: the address of the set's file next to the app (`data/sets/<id>.json`). A built-in set belongs to the build and is precached under its version hash. A new version of it arrives only with a new version of the app, through the update check below. There is no separate refresh.
- At the bottom: "Add from file", "Add from link" (one URL field) and a link to the format description.

**Preset sets** (`sets.PRESET_SETS`) are the owner's two sets, in this order:

- `artsiom-a1-lessons` at `https://raw.githubusercontent.com/lezeroq/deu-trainer/main/sets/artsiom-a1-lessons.json`, the constant `sets.LESSONS_URL` ([`LESSONS.md`](LESSONS.md));
- `pronomen` at `https://raw.githubusercontent.com/lezeroq/deu-trainer/main/sets/pronomen.json`: the personal pronouns in Nominativ, Akkusativ and Dativ, 27 cards in a group per case ([`PRONOUNS.md`](PRONOUNS.md)).

Each preset behaves the same way:

- While the set is not on the device, a block shows its id, its link and "Add".
- Add and Resync use the machinery of a set from a link: IndexedDB, progress under `<set id>:<word id>`, and the report of what changed.
- A set with that id may already be on the device from another source, such as a file or the relative link. It is recognised by its id and gets Resync, which fetches the preset link and makes it the set's source.

**First start.** A device is on its first start when the app has no progress at all and no choice stored for the default built-in set. That means no entry for it in `settings.sets` (`store.isFirstStart`). Then:

1. A window opens over the home screen, and no set is on until it is answered. The window has a title, the set's name with its word count, "Switch on" and a close button.
2. "Switch on" stores the set as on and loads it as at any start.
3. Closing the window stores the set as off, so the window does not come back. The sets are then under Settings → Sets.

The first start is told by content, not by which keys are stored. Progress saved while the window is open (the app going to the background) or another setting (language, theme) does not end it, and the window comes again. A fresh device that imports a backup takes its sets and progress from the backup, and the window closes. A device with progress never sees the window.

**Network.** The app fetches only what the learner starts: Add and Resync of a set from a link, the preset link included (`raw.githubusercontent.com`), and its own `js/version.js` to learn the current version (19). The service worker never caches another origin and never answers a `no-store` request. There is no Content-Security-Policy.

**New versions.** The browser looks for a new service worker when the page loads. The app also calls `registration.update()` when it comes back to the foreground (`visibilitychange`), at most once an hour, so an installed app that stays open for days still shows the update banner. The app also asks its server for the version itself (19).

Home and the statistics show progress per set, counting enabled groups only. The word card shows the set and the group.

## 11. Verbs with forms, tappable words

Some verbs change their spelling with the person (`sein`: bin, bist, ist, sind, seid). Such a word gets a longer path, with exercises on every form.

- The first content is the set `artsiom-a1-lessons` (`sets/artsiom-a1-lessons.json`): group `verben-1` with order 1, 53 verbs, 50 examples each.
- The built-in verbs work the same way. `data/conj.json` gives 264 of the 267 built-in verbs their present tense. Every slot has at least 6 example sentences with the form marked and a Russian translation (`tools/validate_examples.py` checks it).
- Verbs used with a thing as subject (kosten, dauern, schmecken, stattfinden …) have only the slots `er` and `wir` ("Die Äpfel kosten …").
- regnen, schneien (only "es") and gebrochen (a participle) have no `conj` and stay ordinary words.
- A verb's other examples (an infinitive after a modal verb, a participle) are shown on the card only.

### 11.1 Data

A word may carry `conj`, its present tense by slot:

```json
{
  "w": "aufstehen",
  "ru": "вставать",
  "pos": "verb",
  "conj": { "ich": "stehe auf", "du": "stehst auf", "er": "steht auf", "wir": "stehen auf", "ihr": "steht auf" },
  "ex": [["Ich [[stehe]] um sieben Uhr [[auf]].", "Я встаю в семь часов."]]
}
```

- The slots are `ich`, `du`, `er` (shown as "er/sie/es"), `wir` (shown as "wir / sie / Sie", because the form is the same) and `ihr`. A word may have fewer slots, but at least two.
- A separable verb's form is written as it stands in a main clause, with the prefix after a space.
- A word with `conj` is a **forms word**. Nothing else decides it: not `pos`, not the set.
- In an example of a forms word, every mark is part of one slot's form. It is one mark (`[[bin]]`), or two for a separable verb (`[[stehe]] … [[auf]]`). The marks joined by a space equal the slot's form. The app finds the slot of an example this way, and a form shared by two slots (`steht`) counts for either.
- Examples whose marks are not a slot's form (an infinitive after a modal verb) are allowed, but they are only used on the card.
- `forms` still lists everything a typed answer may be mistaken for. Making that list is not the app's job.

### 11.2 The path of a forms word

Only **irregular** forms get exercises of their own. A slot is irregular when its form differs from the regular pattern computed in 11.3. `heißt` and `arbeitet` are regular. `bin`, `fährst`, `kann` and `weiß` are not.

| Step `s` | Level | Exercise                                                                                      | Passed when       |
| -------- | ----- | --------------------------------------------------------------------------------------------- | ----------------- |
| 0        | 0     | Card: the word, its translation, the whole table of forms (11.3) and one example              | "continue"        |
| 1        | 1     | Choice of the infinitive for the Russian word (as exercise 1)                                 | right             |
| 2        | 2     | Missing vowels of the infinitive (as exercise 2)                                              | right             |
| 3        | 3     | Build the infinitive from letters (as exercise 3)                                             | right             |
| 4        | 4     | Type the infinitive for the Russian word (as exercise 5a)                                     | right             |
| 5        | 1a    | **Forms choice**, irregular slots only: "du \_\_\_ (sein)", with the verb's forms as options  | all of them right |
| 6        | 4a    | **Forms typing**, irregular slots only: "du \_\_\_ (sein)", typed                             | all of them right |
| 7        | 5     | **Form in a sentence**: an example with the form missing, typed (two fields if separable)     | 1 right answer    |

The learner sees the level (section 5), for example "Уровень 1a · Формы" or "Уровень 5 · Форма в предложении". Levels 1a and 4a count in bucket 4 wherever words are counted by level. The steps in the table are the internal ones.

**Length of the path.** A verb with no irregular slot skips levels 1a and 4a (steps 5 and 6), so level 5 comes after level 4. The number of right answers a verb needs to be learned, the card included:

| Verb                                    | Right answers                |
| --------------------------------------- | ---------------------------- |
| a regular verb                          | 6                            |
| `fahren` (a vowel change, du only)      | 8                            |
| `einladen` (du and er)                  | 10                           |
| `sein`                                  | 16 (1 + 4 + 5 + 5 + 1)       |

**Slots asked on levels 1a and 4a** (`forms.drillSlots`):

- For a **vowel-change verb** (11.3): only `du`, and `er` too when it does not follow from the du form by the regular endings. In `einladen`, `lädt` does not follow from `lädst`. In `nehmen`, `nimmt` does follow from `nimmst`.
- For any other verb: every irregular slot.

A word in the middle of 1a or 4a continues under this rule.

**Sittings.** A forms step (5 or 6) is one sitting.

- The slots are asked one after another in random order, each answered once. The right form is shown after a mistake. The row of person chips shows only the slots asked.
- If all are right, the step is passed.
- Otherwise the word comes back after the "wrong" gap, and the whole sitting is repeated.
- Mistakes add up over the sittings of the step. At **3** the word goes back one step and the counter starts again: from step 5 to step 4, from step 6 to step 5. On steps 1–4 the rule stays at 2.
- Each question of a sitting counts as an exercise in the statistics.

**Options of the forms choice** are the distinct forms of the verb (all slots, also when only two are asked), plus the infinitive when it is not among them, shuffled. There are at least 3 options.

**Step 7** asks one sentence: one slot among those the word has examples for, regular and irregular.

- Its first right answer makes the word **learned**. After that the word rests like any learned word (14.3), and every review and RANDOM brings one sentence back, so the other forms are practised over time.
- The slot is not drawn at random but rotated (11.5). It moves on with every right answer the word has ever had, so its reviews walk through the persons.
- Examples rotate, so none repeats before all were used, and the sentence shown last is never repeated.
- 3 wrong answers send the word back one step: to step 6, or to step 4 for a verb without irregular slots.

**The hint on step 7.** Step 7 does not name the verb. The learner works out from the German sentence which verb is missing and in which form, as in exercise 5. The light bulb has two stages:

1. The first tap shows the sentence's Russian translation.
2. The second tap adds the verb's infinitive: the bare German word, with no label, set apart from the translation. It stays with the translation. The bulb is then used up: it is dimmed and has no third state, unless the sentence has a translation: then a third tap closes the translation and switches the translation off (18).

A sentence without a translation shows the infinitive on the first tap. Hints are free: they are no mistake and change nothing in the judging. The infinitive starts closed with every sentence; so does the translation, unless the learner has switched it on (18). The retry after "another word" (below) starts with the translation open, because the note points to it, and the infinitive closed. After the answer, right or wrong, the feedback shows the verb and its gloss.

**Another word fits the gap.** A gap can fit several verbs ("Ich \_\_\_ in Berlin."). If what was typed is no form of this verb but a form of another word of the loaded sets, that is no mistake the first time. The app says "another word is meant here — see the hint", opens the translation and lets the learner answer once more. The second answer is judged normally. A wrong form of the right verb stays a mistake ("right verb, wrong form"). Two gaps are judged as a pair. The same holds in reviews and RANDOM.

**Reviews, RANDOM and "Уже знаю".** A review of a forms word is one level-5 sentence. RANDOM uses these sentences for forms words. "Mark as learned" works as for other words.

**Judging.** Typed forms are judged like other typed answers (`ä`/`ae`, `ß`/`ss`, case). A different form of the same verb is "right word, wrong form" and counts as wrong. Stored progress keeps its shape (11.5).

### 11.3 The table of forms and what is irregular

**The table.** The card and the word page of a forms word show a table of pronoun and form.

- In each form the ending (`-e`, `-st`, `-t`, `-en`) is set apart quietly.
- Whatever differs from the regular pattern is highlighted in the accent colour.
- There is no legend under the table, because the app has no texts that explain the interface.

**The regular pattern** is computed, not stored.

- The stem is the infinitive without `-en` or `-n`, and without the separable prefix, which is the last word of the `ich` form.
- The endings are `e, st, t, en, t`.
- After a stem ending in `t` or `d` the usual `-e-` comes in (`arbeitet`). The same holds after `m` or `n` that follows a consonant (`öffnet`, `rechnet`, `atmet`).
- After a stem ending in `s`, `ß`, `z` or `x` the ending is `-t` instead of `-st` (`heißt`).
- `wir` is the infinitive (`tun`).
- These variants count as regular.

**The highlighted part** is what remains between the common beginning and the common end of the regular form and the real form: `f[ä]hrst`, `n[im]mst`, `w[eiß]`, and a missing ending in `ich kann_`. Where several readings are possible, the one that marks least is shown (11.5).

**A verb with no irregular slot** (kommen, wohnen, arbeiten, heißen, aufstehen) shows no table at all: no heading, no rows. Instead its headline has a quiet marker in parentheses after the infinitive: "kommen (прав.)" in Russian, "kommen (reg.)" in English. The marker is in a muted colour, normal weight and half the headline size, on the same line, and it wraps with the word. It is not spoken, and it is no part of any answer or of the tiles. This applies on the card, the word page and the word sheet. Verbs with an irregular slot keep the full table.

**Vowel-change verbs.** The stem-vowel change e → i, e → ie, a → ä, au → äu is a rule, not two irregular forms.

- A vowel-change verb changes the last vowel (or "au") of its base verb's stem in `du` and `er` only. Examples: vergessen → vergisst, empfehlen → empfiehlst, and for a separable verb fährst ab. `ich`, `wir` and `ihr` are regular, and the endings are the regular ones (du liest: `-t` after `s`; the `-e-` after `t` and `d`).
- It is derived from `conj` alone (`forms.vowelChange`). Nothing is stored or keyed on words.
- Instead of the table it gets a tag in the place and style of "(прав.)": "(e → i)", "(e → ie)", "(a → ä)" or "(au → äu)", the same in every language. The tag is on the card, the word page and the word sheet.
- A verb that follows the vowel rule with one more difference in a form shows the tag and only its `du` and `er` rows, with the usual highlight. Examples: nimmst and nimmt (a consonant too), lädst and lädt (no `-e-`).
- A form further off than one letter from the rule (werden: wird for wird-e-t) makes the verb no vowel-change verb. So are sein, haben, werden, the modal verbs and wissen.
- The feedback after a wrong sentence still shows the full table (11.5).

**A verb in which every slot is irregular** (`sein`) has no rule to compare with. Its forms are shown plain, with no endings set apart and no highlights (`formsTable(word).plain`). Every verb with at least one regular slot keeps the highlighting. The forms exercises of 11.2 are unaffected: `sein` still has five irregular slots.

**Missing letters.** A form that lacks letters of the regular pattern (`hast` and `hat` for hab-, `kann` for könn-e, `wird` for werd-e-t) reads as a normal unbroken word. Endings are grey and deviations are highlighted as elsewhere.

- At the join a zero-width anchor carries the lacking letters. They are drawn above the word, centred on the join, struck through, in the accent colour (about 0.55em, weight 600). A thin accent tick (1px × 0.3em) points down to the join.
- Examples: a small crossed-out "b" above ha|st, an "e" after kann, a "t" after wird. The linking `-e-` of werd-e-t is not shown, because the ending is `-t`.
- No letter of the word moves. The rows have room above for the anchor.
- A form may have both a highlight and lacking letters: k[a]nn + e.
- The form's accessible name is the form itself. There is no tooltip.

### 11.4 Tapping a word in an example

Every word of an example sentence can be tapped: on the card, in the exercises after the answer was given, and on the word page. A sheet opens over the current screen with that word's card (word, article, plural, translation, table of forms if any, set). Closing it returns to where the learner was.

- The lookup goes over the forms of all loaded sets: the base word, `forms`, `conj`, the plural and adjective endings. It is case-insensitive at the start of a sentence.
- It prefers the word the sentence belongs to, then words of enabled sets. Several matches are listed in the sheet.
- A word with no match does not look tappable, but a tap says "not in your sets".
- Before the answer is given, the missing word itself cannot be tapped. The others can.

### 11.5 As built

- **Stored shape.** There is no new field. `s` goes up to 7. At step 7, `p` counts right answers; for other words it holds the 5/5a bits. (Since 21.1, batch 3: one right answer completes step 7 and `p` is 0 on this path.)
  - The backup check accepts `s` 0..7 and `p` 0..3 for every word. Which path a word follows is in its set, which may not be present.
  - A state read on another path (a set gained or lost `conj`, or a verb's forms changed) is fitted. A step beyond the path's last step becomes its last step. A step the path does not have (5 or 6 for a regular verb) becomes the one before it. A count the path does not have is cleared or cut to what it needs.
- **Engine.**
  - The context carries `track(id)`: `"word"`, `"forms"` (a verb with irregular slots) or `"formsRegular"` (none; steps 0–4 and 7).
  - `answerSlot` is one question of a sitting and an exercise of its own: tick, `n`, `w` and statistics. `endSitting` ends a sitting where all were right, and the step is passed.
  - The third mistake of a sitting step ends the sitting at once.
  - Three mistakes in a review send the word one step back with `iv = 0`, so it is learned again from there, as 6.2 resets the interval of a word that drops out of its review stage.
- **Step 7 rotation** is computed from the stored counters, not remembered.
  - The slot is the next one with every right answer. Right answers are `n - w`, so any run of right answers as long as the number of slots covers every slot.
  - Within a slot the sentences come round in a fixed shuffled order. A mistake (`f`) moves on to the next sentence of the same slot.
  - The sentence shown just before is never repeated. A slot with one sentence moves on to the next slot.
  - A sentence whose form two slots share counts for the slot with fewer sentences.
  - With no usable sentence, one typed form ("du \_\_\_ (sein)") is asked instead.
- **Another word in the gap.** "A form of another word" means that the first word typed is found by the lookup of 11.4 (any case) in a word other than the asked one, and no gap holds a form of the asked verb. The retry is shared with the other retries of an exercise: one per exercise. Exercise 5 of ordinary words, which already had such a retry for synonyms, follows the same rule.
- **Step 4** (the infinitive typed, as 5a) keeps the 5a retry on "right word, wrong form". Forms typing and sentences count another form as wrong, with a note.
- **Forms choice options.** The options are the distinct forms plus the infinitive. If there are fewer than 3, they are filled up from `forms`, then from the regular forms.
- **Table readings (11.3).** Several readings of a form are tried: the stem plus some ending, or no ending against the regular stem or the regular form. The one that marks least is shown: `n[im]mst` (not `[imm]`), `w[eiß]` + e, `k[a]nn` + e, `h[ä]lt` + t, `[bi]st`, and `ha` + b + `t` (the lacking letters are drawn above the join). A slot is irregular when its form has a mark.
- **Tapped words (11.4).** Words of phrases are found after the words themselves ("Hause" → "zu Hause"). A marked word always leads to the sentence's own word first. The sheet lists up to six matches. Gap sentences of exercise 5 also have tappable words, except the gap.
- **Vowel-change verbs.** "One more difference" is measured as at most one letter added, dropped or changed in `du` and `er`, against the rule applied to the changed stem (Levenshtein distance). `halten` (hält for hält-e-t) is therefore not a vowel-change verb but an ordinary irregular one. The `du` and `er` forms must begin with the stem up to the changed vowel (n-i-mmst, l-ä-dst).
- **Regular verbs** (`forms.isRegularVerb`) show the marker of 11.3 instead of the table. Their path (levels 0–4, then 5) is unchanged.
- **Queue (6.3).** With one sentence at level 5, verbs need no rule of their own in the queue. A simulation on the default set only (938 words, 161 verbs), 150 exercises a day, 90 % right, seeds 1–3, measured before the review schedule of section 14:
  - A verb needs a median of 7 exercises to its first rest: regular verbs 6, vowel change 8–9, others 12–13. Ordinary words need 7.7–7.8.
  - Level-5 sentences are a median of 4 % of a day's exercises, at most 9–12 %.
  - The queue has a median of 31, p90 35 and a maximum of 40.
  - Every word was learned once after 69–71 days, or 66–67 for the same words without verb forms.
- **A wrong sentence** (level 5 of a forms word, also in reviews and RANDOM; "Не знаю" too). The feedback sheet shows the verb's whole table of forms under the infinitive and the gloss, for every forms word. It is the one place where a regular verb's table appears, and it is the same component as elsewhere. The row of the slot the sentence needed has a thin accent bar at its left and the accent colour, with no label. A right sentence shows no table. A sheet taller than the screen scrolls inside, and "Дальше" stays sticky at its bottom.
- **Screens.** Levels follow section 5: the badge reads "Уровень 1a · Формы", and there are six dots and six buckets on home and in the statistics.
  - The sheet after a sitting says "not every form right" and marks the missed persons in the table, without counts. After a sentence nothing counts the right answers.
  - The `?debug` level buttons of the word page set internal steps and are labelled with levels.
  - Typing screens keep the field near the top and scroll it just above an on-screen keyboard (visual viewport).

## 12. Drills: practice by topic

Learning (section 6) decides what comes next. A drill is the learner's own choice of one topic. It asks only exercises of that topic, and only over words already learned. It teaches no new words and is no part of the schedule.

### 12.1 Topics

| Topic id   | Shown as                        | An item                                         | Exercise                                                     |
| ---------- | ------------------------------- | ----------------------------------------------- | ------------------------------------------------------------ |
| `articles` | "Артикли" / "Articles"          | a learned noun with an article (`a`)            | the article exercise (section 13)                            |
| `forms`    | "Формы глаголов" / "Verb forms" | one person (slot) of a learned verb with `conj` | forms typing of that person, "du \_\_\_ (sein)", as level 4a |

- **Learned** means `iv >= 1` (`engine.isLearned`), among the words of the enabled sets and groups. A resting word counts. A word on its first way through the levels does not. A word that dropped out of its review stage (`iv = 0`, memory kept) leaves the drills until it completes the stage again.
- The `forms` topic asks every slot the verb has, regular ones too, because the topic is the present tense as a whole. An irregular slot (11.3) is three times as likely to be asked as a regular one.
- A topic is one entry of a registry in `src/domain/drills.ts` (pure): its id, `items(words, progress)` (what can be asked) and `exercise(item)` (which exercise shows it). A new topic is one entry, plus its exercise if none fits. No other code names a topic id. The names shown are in `src/i18n/`.

### 12.2 What is asked next

A drill is endless and can be left at any time. Each item has a record `{ n, w, d, x }`: the answers, the wrong answers, the day of the last answer, and `x = 1` when the last answer was wrong (in code `answers`, `wrongAnswers`, `lastDay`, `lastWrong`).

1. An item answered wrong comes back after 3 to 6 other items, again and again until it is answered right.
2. Otherwise an item is drawn at random by weight. The weight is 1, times 4 if its last answer in an earlier run was wrong (`x`), times 2 if it was never asked (`n = 0`), and times 3 for an irregular slot of the `forms` topic.
3. Never the item just shown, and in `forms` never the same verb twice in a row, unless nothing else is left.

### 12.3 What an answer does

- **Nothing in the learning state.** `learn` is not touched: no `tick`, no `n` or `w` of the word, no interval, no return to the queue, and no `st`, `df` or `lr` (14.9). A missed article does not send the noun's spelling back to be learned.
- The item's record is updated and stored at once.
- The day's statistics count the answer as RANDOM's answers are counted: an exercise, a right answer if it was one, and the time spent.

### 12.4 Storage

`drills` is a fourth stored part next to `settings`, `learn` and `days` (`da1:v2:drills`). It is an optional key of the backup. The backup stays format 2, and a backup without `drills` loads as it did.

```jsonc
{
  "articles": { "a1-core:w0007": { "n": 4, "w": 1, "d": "2026-12-02", "x": 0 } },
  "forms": { "artsiom-a1-lessons:sein|du": { "n": 2, "w": 0, "d": "2026-12-02", "x": 0 } },
}
```

The key of an item is the word's progress key, plus `|` and the slot for `forms`. The backup check accepts any topic id of lower-case letters, digits and hyphens, because a backup may know more topics. It checks every record strictly. Records of words that are not loaded are kept, as progress is. "Reset progress" clears `drills`.

### 12.5 Screens

- **Home:** a "Тренировка" / "Drills" button under RANDOM. It is shown once any topic has at least `DRILL_MIN = 5` items. The done-for-today screen offers it next to RANDOM.
- **Drills:** the list of topics, one large button each. A button shows the name, the number of words the topic covers, and, when there are any, the number of items whose last answer was wrong. A topic with fewer than `DRILL_MIN` items is shown disabled with its count.
- **A drill run:** the exercise screen with the topic's name as the badge, not a level. There is no "Уже знаю" button. "?" counts as a wrong answer. Closing the run returns to the Drills screen.
  - After a **right** answer there is no feedback sheet. The answer is confirmed in place: the picked article or the typed form turns to the right-answer colour and the whole word is shown. The next exercise comes by itself after 0.7 s, or at once on a tap.
  - After a **wrong** answer the usual feedback sheet opens and waits for "Дальше". It shows the right answer against the given one, the word and the gloss. For a verb it also shows its table of forms, with the asked person marked as after a wrong sentence.
- The screens have no texts that explain them.

### 12.6 Engineering

- `src/domain/drills.ts` holds the registry, the items of a topic, the choice of 12.2 (with `rng` passed in) and the record update. It is pure. It has unit tests for each rule with a seeded generator, and for the backup check of `drills`.
- The e2e test opens Drills from the home screen with a learned state (`?debug` helpers). It plays a right answer (the run moves on by itself) and a wrong one (the sheet) in the `forms` topic, and checks the disabled topic, in light and dark at 390×844.

### 12.7 As built

- **Topics,** in this order on the Drills screen:
  - `articles`: a learned word with `exercises.hasArticleExercise`. The key is its progress key and the exercise is `art`. A noun with two articles is one item, and either article is right.
  - `forms`: every slot of a learned verb with `conj`, exercise `ft`.
- **Items** carry `key`, `id` (the word) and `weight` (the topic's own factor).
  - In `forms` the weight is 3 for a slot marked by 11.3 (`forms.irregularSlots`). So a vowel-change verb's `er` counts even when level 4a does not ask it.
  - The app builds the exercise with the item: `buildExercise(id, exercise(item), item)`. Forms typing is a sitting of the one slot.
  - In a drill the badge is the topic's name, also for the article exercise (not "Артикль").
- **12.2.** Rule 3 is applied to every topic as "not the same word twice in a row". For `articles` an item is a word, so it is the same rule. Items waiting to come back are left out of the draw until their turn. A due item of the verb just shown waits one more item. Two items due at once come earliest first.
- **12.4.** The export writes `drills` only when there are records, so a backup without drills exports unchanged. The check wants `n >= 1` (a record is written by an answer), `w <= n`, and `x = 1` only with `w >= 1`. An item key is `<progress key>` or `<progress key>|<part>`, with the part of lower-case letters, digits and hyphens.
- **12.5.** The run's day line (exercises, words learned) stays as in learning.
  - After a right answer the screen stays in its answered state. In `forms` the field and the gap are green and the buttons are disabled. In `articles` the article is in the gap and its button is green.
  - A tap anywhere, or Enter, moves on before the 0.7 s. The close button is the exception: it closes the run.
  - Typing keeps the keyboard up.
  - After a wrong answer the field keeps the given form in red under the sheet. In `articles` the pick is red.
  - The home and done-screen button carries the names of the open topics as its second line.

## 13. The article exercise

An exercise that asks nothing but the article of a noun. Its exercise id is `art`.

- **For which words:** a noun with at least one article in `a`. Nothing else decides it.
- **Screen:** the noun without its article, large, with a gap before it ("\_\_\_ Tisch"). Under it is the gloss, which tells apart nouns that are written the same (der See and die See). Then the three buttons der, die and das, in that order and large enough for a thumb. A tap on a button is the answer. There is no "Проверить". "?" counts as wrong.
- **Right** when the tapped article is one of `a` (`exercises.articleRight`). A noun with two articles accepts either, and the feedback shows both.
- **After the answer** the feedback sheet of every exercise opens: right or wrong, the tapped article against the right one after a mistake, the whole word with article and plural, the gloss, one example and the speaker button. With auto-play on, the word is spoken with its article.
- **Where it is used:** the `articles` topic of the drills (section 12). In learning nothing changes: levels 3, 4 and 5a keep their article question (section 2).
- **Engineering:** the pure part is in `src/domain/exercises.ts` (which words, building the exercise, judging). The
  screen is in `src/ui/exercises/Article.svelte` and the texts are in `src/i18n/`. Outside a drill the badge reads
  "Артикль" / "Article".
- **Tests:** under `?debug` the word page of a noun has a button that opens the exercise for that word (13.1), so the e2e test reaches it without the drills. It plays a right and a wrong answer, a noun with two articles and a long noun ("Sehenswürdigkeit"), in light and dark.

### 13.1 As built

- **`src/domain/exercises.ts`:**
  - `ART = "art"`
  - `hasArticleExercise(word)`
  - `buildArticleExercise(word)`, which returns `{ noun, options, right }`
  - `judgeArticle(word, picked)`, which returns `{ ok, given, right }`
- **`src/app/run.ts`:** the exercise goes through the normal pipeline: `buildExercise(id, "art")`, the screen `art`
  of `viewExercise`, `finish()` and the feedback sheet. `startOne(id, ex, mode)` opens one exercise of one word. A
  drill can build its exercises the same way.
- **The screen** has no instruction line and no "Уже знаю" button, because the exercise asks the article, not the word.
  - After the answer the gap shows the right article (both for a noun with two), the right buttons turn green and a wrong pick turns red.
  - The comparison on the sheet shows the noun with the tapped article against the whole word ("das Tisch" / "der Tisch").
  - Keys 1, 2 and 3 tap der, die and das.
- **Under `?debug`** the word page of a noun has a "Попробовать упражнение" section with the button "Артикль". It opens a run of mode `"try"`: one exercise whose answer changes nothing in `learn` or in the day's counts. "Дальше" and closing return to the word page.

## 14. Review schedule: rests that grow with every right review

The aim is to learn many words fast, about 50 a day. The learner sees a new word again soon, then at longer and longer rests after every right review, and never loses sight of a word. The earlier schedule rested a learned word 1 to 5 days. A simulated year of it (150 exercises a day, 90 % right) ended with about 600 words always waiting past their day, reviews 9 days late on average, and the same pace for a word always right and a word often missed.

### 14.1 The model

The schedule is FSRS (version 6) with its published default parameters, ported from the reference implementation `open-spaced-repetition/py-fsrs` (MIT; attributed in the README, the licence notes and the About text).

- Every learned word has a **stability** `S`: the days after which the chance to recall it is 90 %. It also has a **difficulty** `D`, from 1 to 10.
- The chance to recall a word `t` days after its last review is `R = (1 + F·t/S)^(−w20)`, with `F = 0.9^(−1/w20) − 1`.
- A right review multiplies `S`. It does so more for a low `D`, more for a small `S`, and more the lower `R` was when the word was asked. A wrong review cuts `S` and raises `D`.
- The next rest is the number of days after which `R` falls to the **target**: `round(S · (target^(−1/w20) − 1) / F)`. It is at least 1 day and at most `MAX_IV = 180`. At the default target of 0.95 the rest is 0.40 · `S`.
- Grades: a wrong review is "again" and a right one is "good". "Hard" and "easy" are used only for the first state (14.3). The same-day formula of FSRS and the fitting of parameters to one's own history are not ported.
- Rests of 3 days and more are spread with the reference's fuzz range, drawn with the engine's `rng`. The words learned on one day do not all return on one day.
- **Setting `settings.retention`** is the target. It is 0.95 by default (absent means 0.95), and Settings offers 95 %, 93 % and 90 %. A change applies to a word from its next completed review. Nothing is rescheduled.

The rests in days at 95 % when every review is right:

| How the word was learned | Rests                    |
| ------------------------ | ------------------------ |
| without a wrong answer   | 1, 3, 8, 19, 43, 89, 175 |
| with wrong answers       | 1, 2, 4, 8, 16, 30, 53   |
| "Уже знаю"               | 3, 9, 23, 54, 117, 180   |

A missed review brings the word back the next day, and its rests then grow more slowly. A review done late counts for more: a word due after 8 days and still known after 30 rests 39 days next, not 19.

### 14.2 State of a word

A learned word has three more fields in `progress[id]` (6.1):

```jsonc
{
  "st": 19.83, // stability in days
  "df": 2.12, // difficulty, 1..10
  "lr": "2026-12-02" // the day of the answer that last set st and df
}
```

The three fields come together. A learned word (`iv >= 1`) always has them. A word in learning has them only after it dropped out of its review stage (14.3). `st` and `df` are stored to 4 decimals.

### 14.3 Answering (the review stage)

1. **Learned for the first time.** This is the review stage completed by a word without `st`. The exercises are 5, then 5a for a word, and one sentence for a verb.
   - The state is `first("good")` if the word never had a wrong answer (`w = 0`), else `first("hard")`.
   - `lr = today`, `iv = interval(S)` and `due = today + iv`.
   - `clean` is not used here, only `w = 0`.
2. **A review of a learned word is one exercise.** It is a random one of 5 and 5a, or one sentence for a verb. A waking sets `clean = true`.
   - **Right at the first answer:** `review(state, today − lr, right)`. Then the word rests: `iv`, `due`, `lr = today`.
   - **Wrong at the first answer:** `review(state, today − lr, wrong)` once, `lr = today` and `clean = false`. The word stays in the queue (the "wrong" gap) until an answer is right. Then it rests `interval(S)` days. Further wrong answers of that waking do not change `S` and `D`.
   - **The drop rule** of 6.2 stays: after 2 wrong answers (3 for a verb) the word goes one step down with `iv = 0` and is learned again through the steps, both 5 and 5a. The word keeps `st` and `df`. The relearning is part of the same waking and changes nothing until the word completes the review stage again. It then rests `interval(S)` days and counts as a later review, not as a newly learned word. The engine reports that as `"later"`, and a newly learned word as `"first"`.
3. **"Уже знаю":** a word without `st` gets `first("easy")`; a word that has `st` is graded as a right review, `review(state, today − lr, easy)`, so the mark never shortens a learned word's rest (21). Then `lr = today` and the rest as for any word.
4. **RANDOM:** a right answer changes nothing. A wrong one is a wrong review (`review(state, today − lr, wrong)`, `lr = today`) and sends the word back to its review stage as in 6.4.
5. **Late and early reviews** need no rule of their own, because the days since `lr` enter the formula. A review on the day of `lr` (a RANDOM mistake on the day of a review, say) uses the long-term formulas with `t = 0`. A wrong one still cuts `S`, and a right one leaves it.

### 14.4 Mastered

`wordStatus` says "mastered" when `iv >= MATURE_IV = 21`, a rest of three weeks or more. Everything that counts mastered words uses it.

### 14.5 Progress from before

The app does not convert progress from before this schedule (10.2). The owner's backup is converted once, outside the app. The conversion works as if a word's old rests of 1, 2, … `iv` − 1 days had been right reviews of this model after `first("good")` (`first("hard")` for a word with wrong answers), with `lr = due − iv`. An old "5 days" word gets a stability of 43 days and rests 24 days after its next right review on its day.

In the backup (format 2), `st > 0`, `df` is 1 to 10, `lr` is a day and `iv` is 0 to 180. A learned word without the three fields is refused by the check (14.2).

### 14.6 The queue

The rules of 6.3 stay, `REVIEW_ROOM` included. A review is one exercise, so due words pass through the queue faster. The simulation of 14.7 decided the numbers: `REVIEW_ROOM` is 8 and `MAX_ACTIVE` stays 31.

For the learner of 150 exercises a day on the default set:

- With `REVIEW_ROOM` 15, every word was learned once after 86–88 days (target 85).
- With 9 or 10 it still missed (86–88 days).
- With 8 every target was met. With 7 too: 66–75 days, and 92–97 % of reviews on their day once all were learned.
- `MAX_ACTIVE` of 35 or 40 does not help (86–89 days).

### 14.7 Simulation and targets

`tools/simulate.mjs` has a memory model. The virtual learner answers a review right with the chance `R` of this schedule for the days since the last review, with a true stability of the model's times `--forget`. `--forget` is 1 by default; 0.7 is a learner who forgets faster than the parameters assume. Levels 0–4 keep their fixed accuracies. The output also gives the reviews per day by month, the share of reviews answered right, how late reviews are shown, and the words by length of rest at the end.

The targets, for the default set only, seeds 1–3, 90 % right on the levels and target 0.95:

| Learner                        | Every word learned once | Reviews a day                                          | Reviews on their day        |
| ------------------------------ | ----------------------- | ------------------------------------------------------ | --------------------------- |
| 150 exercises a day            | within 85 days          | under 30 on average after day 180                      | 90 % once all are learned   |
| 450 a day (about 50 new words) | within 25 days          | under 150 on average in month 1, under 40 after day 90 | 90 % from the first day     |

With `--forget 0.7` the numbers are reported, not judged. A target that is missed is reported with its numbers and is not tuned away.

### 14.8 Screens

- Settings has the target (14.1). About has the attribution of the schedule.
- Wherever a word's rest or next review is shown, it is the real one. "Mastered" follows 14.4.
- Nothing else changes, and no texts explain the schedule.

### 14.9 Drills

A drill answer does not touch `st`, `df` or `lr` (12.3).

### 14.10 Engineering

- `src/domain/fsrs.ts` is tested against numbers produced by the reference implementation, kept as a fixture in `tools/fixtures/` with a note saying how it was made. The tests cover first states, right and wrong reviews at several delays, intervals at the three targets and the fuzz range.
- There are unit tests for every rule of 14.3 and 14.4 and for the backup check. The e2e test checks that a review is one exercise and that a word is mastered at 21 days.

### 14.11 As built

- **`src/domain/fsrs.ts`** is a port of py-fsrs 6.3.4 (`fsrs/scheduler.py`). It is pure. It exports the 21 parameters as `W` and these functions:
  - `recall(t, S)`
  - `interval(S, target, max)`
  - `first(grade)`, which returns `{ S, D }`
  - `review({ S, D }, t, right | grade)`, which returns `{ S, D }`
  - `fuzzRange(days, max)`
  - `fuzz(days, rng, max)`
- **Rounding** follows Python: intervals and fuzz bounds are rounded halves to even. A fuzzed rest is `floor(rng · (hi − lo + 1) + lo)`, as in 6.3.4.
- **The fixture** `tools/fixtures/fsrs-vectors.json` holds the reference's numbers: first states, recall, reviews of every grade at delays of 1–400 days, intervals at 0.95, 0.93 and 0.90 with maxima 36500 and 180, review chains and fuzz. `tools/fsrs_vectors.py` makes it. The port matches it to 1e-14. The table of 14.1 comes out of it unchanged.
- **Setting.** `settings.retention` is absent until the learner picks a target.
- **RANDOM.** A mistake keeps `iv`, the days of the last rest, instead of lowering it (6.4). The next rest comes from `S`. The word is back at its review stage with `clean = false`, so its next right answer rests it.
- **Simulation (14.7).** A review is an exercise of a learned word (`iv >= 1`), its repeats after a mistake included. Only its first answer is drawn from the memory. The repeats are drawn from the level's accuracy. The runs are on the default set, 90 % right, target 0.95, 365 days, seeds 1–3, `REVIEW_ROOM` 8:
  - 150 a day: every word learned once after 75, 82 and 83 days. Reviews a day after day 180: 21.6, 20.8 and 22.3. On their day once all are learned: 97.5, 99.0 and 100 %. First answers right: 93–94 %.
  - 450 a day: every word learned once after 24, 23 and 23 days. Reviews a day in month 1: 133.3, 133.5 and 135.2, and after day 90: 21.7, 21.1 and 22.9. On their day from day 1: 99.9, 100 and 100 %.
  - `--forget 0.7`, 150 a day: 70, 72 and 70 days. After day 180: 38.9, 34.2 and 33.6 reviews a day, with 91.6–93.3 % on their day.
  - `--forget 0.7`, 450 a day: 24 days. Month 1: 143.9–146.5 reviews a day, after day 90: 33.2–35.5, with 99.7–99.8 % on their day. First answers right: 90–92 %.
- **Screens.** Settings → Exercises has "Цель повторений" with 95 % / 93 % / 90 %. About has one line naming FSRS 6 and py-fsrs (MIT, © 2022 Open Spaced Repetition). The toast of "Уже знаю" and the feedback after a completed review give the real rest. The word card's note no longer promises 5 days.

## 15. Sentence cards

The owner's course gives whole sentences to learn by heart ("Wichtige Ausdrücke": `Ich habe es eilig.`,
`Ruf mich bitte an!`). A sentence card teaches one such sentence: first to recognise it, then to put it together,
then to write it from the Russian alone. Owner's decisions of 2026-12-07: the five exercises below in this order, a
choice level so that a sentence has the same six levels as a word, reviews that always ask the whole sentence, and a
spelling check that forgives case, punctuation and one or two typos per word.

### 15.1 Data

A word of a set file with `pos: "sentence"` is a sentence card. `w` is the German sentence with its punctuation,
`ru` its Russian translation; `a`, `pl`, `fem`, `forms`, `conj` and `ex` are ignored for it.

```json
{ "id": "ich-habe-es-eilig", "group": "ausdruecke-1", "w": "Ich habe es eilig.", "ru": "Я спешу.", "pos": "sentence" }
```

The set check accepts it like any word (`w` may hold spaces and punctuation). Only `pos` decides it, never a set,
a group or an id.

### 15.2 The path

A sentence follows its own path, `sentence` in `TRACKS`: steps 0–5, the same six levels as a word (section 5), so
the home screen, the word list and the statistics count it without change.

| Level | Exercise id | Screen                                                                                          | Right when                                  |
| ----- | ----------- | ----------------------------------------------------------------------------------------------- | ------------------------------------------- |
| 0     | `0`         | Card: the German sentence, the Russian under it, the speaker button. "Дальше"                   | always                                      |
| 1     | `sc`        | The German sentence and three Russian translations (one right, two of other sentences); tap one | the right translation is tapped            |
| 2     | `so`        | The Russian; the German words as shuffled tiles, tapped into order; a placed tile taps back     | the words are in the right order           |
| 3     | `sg`        | The Russian; the German sentence with 1–2 words blanked, a text input in each blank             | every typed word passes the check of 15.3 |
| 4     | `sh`        | The Russian; each German word as its first letter and a `_` per further letter (`I__ h___ e_ e____.`); one text input | the typed sentence passes 15.3 |
| 5     | `sw`        | The Russian only; one text input. The review stage: every review asks this                       | the typed sentence passes 15.3            |

- **Level 1.** The wrong options are the `ru` of other sentence cards of the enabled sets, different from the right
  one, in random order with it. When the other sentence cards give fewer than two different translations, the
  `ru` of other enabled words fills up to three options. The options never repeat a translation.
- **Level 2.** A tile is a word without the punctuation at its ends; the sentence's final punctuation is shown fixed
  after the slots. Tiles keep their spelling (the capital of the first word too). Two equal words are interchangeable.
  The tiles never start in the right order. "Проверить" is on when every tile is placed.
- **Level 3.** 1 blank for a sentence of up to 4 words, else 2. Blanks are chosen at random among the words of 3 or
  more letters (any word when fewer qualify), and the next time the sentence comes, other words where possible.
- **Learning and reviews.** Rules of section 6 and 14 as for a word, with two differences: one right answer at
  step 5 completes the review stage (no 5a), and every review, RANDOM included, asks level 5. A wrong answer at a
  step counts towards the drop as for a word (`DROP_AFTER`), so a missed review falls back to level 4 with its
  hints.
- **Everywhere else** a sentence is a word: "Уже знаю", "Учить заново", the word list (the sentence wraps, it is
  never cut), the word card (sentence, translation, speaker, level, the usual actions, no examples), the feedback
  sheet (the sentence, its translation, the speaker), the day's counts. Drills have no sentence topic.

### 15.3 The spelling check

A typed sentence (or a typed blank) is compared word by word with the right one:

- Both sides are normalised: lower case; `ä ö ü ß` written as `ae oe ue ss`; punctuation (`. , ! ? ; : " « » ( )`
  and dashes) removed; spaces collapsed. Words are split at spaces.
- The number of words must be equal and the order the same: a missing, extra or swapped word is wrong.
- Each word may differ from the right one by an edit distance (insert, delete, change one letter; a swap of two
  neighbours counts as one) of 0 when the right word has up to 3 letters, at most 1 when it has 4 or 5, at most 2
  when it is longer. A short word must be exact, so `mir` never passes for `dir` (owner, 2026-12-07).
- An answer that passes with typos is right. The feedback sheet shows the right sentence with the words that had
  typos marked, and the learner's input under it.

### 15.4 Engineering

- `src/domain/engine.ts`: the `sentence` track (steps 0–5, its exercise per step, review at 5 needing one right
  answer); `levelOf` gives the plain levels 0–5.
- `src/domain/exercises.ts`: building `sc`, `so`, `sg`, `sh`, `sw` and judging them, the check of 15.3 as a pure
  function with unit tests (case, umlauts, punctuation, the 3/4- and 5/6-letter limits, a swap, a missing word).
- `src/app/catalog.ts`: `track(id)` is `sentence` for a word with `pos: "sentence"`.
- `src/ui/exercises/`: one component per new exercise; the card, the word list, the word card and the sheet show a
  sentence. Interface text in `src/i18n/` for every language.
- Tests: unit tests of the path and the exercises; the e2e test reaches every level of a sentence with
  `da1.setLevel`, plays a right answer, a right answer with a typo and a wrong one, in light and dark, with the
  longest sentence of the owner's set.

### 15.5 As built

- **Domain (`src/domain/`).**
  - `engine.ts`: the `sentence` track. `SENTENCE_NEED` is 1 and `SENTENCE_REVIEW` is `sw`. `fit` brings a stored
    state from another path onto it: a step above 5 becomes 5 with `p` and `f` cleared, and `p` above 1 is cut to 1.
    (Since 21.1, batch 3: no `SENTENCE_NEED`; one right answer completes step 5, and `fit` clears `p`.)
  - `exercises.ts`:
    - `isSentence`, `checkSentence` (returns `{ ok, typos }`), `sentenceWords`, `sentenceParts` (each word with the
      punctuation around it) and `sentenceEnd` (only `. ! ? …`, so `„Ja“.` ends in `.`).
    - `buildSentenceChoice`, `buildOrder`, `orderRight`, `pickBlanks` and `hintOf`.
    - The limits of 15.3 (0 up to 3 letters, 1 for 4–5, 2 for longer) count letters only (`geht's` has 5), in the
      one function `typoLimit`. Besides the listed punctuation, the check also ignores `[ ] „ “ ” ‟ ‹ › …`.
      Typographic apostrophes (and `‚`) are read as `'`, kept inside a word and dropped at its ends; the apostrophes
      and hyphens are the same set as `norm()`'s.
    - Punctuation between two words without a space parts them (`dahin,herzliche` is two words); a hyphen or dash
      inside a word is removed (`E-Mail` is `Email`), as is a soft hyphen.
- **Catalog.** `track(id)` is `sentence` for `pos: "sentence"`, even with a stray `conj`. The catalog drops a
  card's `a`, `pl`, `fem`, `forms`, `conj` and `ex`.
  - A card is not in the lookup of a tapped word (11.4): `Wohnung` in an example never opens a sentence.
  - A card is never the wrong option of a word's level 1.
- **Level 1 (`sc`).** The German sentence, then three Russian options. Keys 1–3 pick. The wrong options are the `ru`
  of the other sentence cards of the enabled sets and groups. As 15.2 says, when they give fewer than two different
  translations (one other card, one with the same `ru`, or none), the `ru` of other enabled words fills up: there
  are always three different options (two when only one other translation exists at all).
- **Level 2 (`so`).**
  - A slot per word, with the final punctuation after the last one (they wrap together), and the tiles under them.
  - A tile goes into the first empty slot. A filled slot tapped gives its tile back. "Проверить" is on when every
    tile is placed.
  - By keyboard: after a tile the focus goes on to the next tile not placed yet, and to "Проверить" once every tile
    is placed. Enter checks once every tile is placed.
  - Once answered, a slot is green where its word stands right and red where not.
- **Level 3 (`sg`).** The sentence with a field in each blank. Enter in a blank moves to an empty one first, and an
  empty blank gets a note. Each blank is checked alone by 15.3. The blanks of the last time are kept in memory only
  (`lastBlanks` in the app state), so after a reload any blanks may come.
- **Levels 4 and 5 (`sh`, `sw`).** The Russian, at level 4 the first letters in a monospace line, and a field that
  wraps (a textarea). Enter checks (it never makes a new line).
- **Badge.** "Уровень n · <name>" with `n` from `levelOf("sentence", step)`, as for a verb. RANDOM shows level 5. The
  names are Карточка, Перевод, Порядок слов, Пропуски, Первые буквы and Предложение.
- **Sheet.**
  - After a wrong answer: what was given against the sentence. At level 1 that is the Russian pick against the
    card's translation, both marked Russian (`compare.lang`); at level 2 the words in the order placed; at level 3
    the sentence with the typed words in its blanks.
  - After a right answer with typos: the sentence with those words marked, and "Ваш ответ" with what was typed under
    it. A wrong answer marks nothing.
  - The notes say "Предложение" (learned, review stage reached, one level down, back in the queue).
- **Toasts.** "Уже знаю" and "Учить заново" quote a sentence card: «Ich habe es eilig.»: выучено, вернётся через 1
  день (English “…”). Words are not quoted.
- **Word list and word page.** The row's translation wraps as the sentence does. The word page has no examples
  section; its part of speech reads "предложение", and the note under "Уже знаю" says "Предложение".
- **Tests.**
  - `tools/app/sentences.test.ts`: the path, the badge, a missed review, typos, level 1 with three, two and one
    cards, the lookup, levels 2 and 3. `tools/ui/keys.test.ts`: the keys of level 1.
  - The e2e test uses `tools/fixtures/sentence-set.json` (the longest owner sentence, `Kommst Du mit?`,
    `Ruf mich bitte an!`, and one in a second group). It plays every level, light and dark, with a right answer, one
    with a typo and wrong ones, and shows the word list and the word page. It then deletes the set with its progress.
  - `tools/test_validate_lessons.py`: a sentence card's words do not widen the words allowed in the lessons
    sentences (LESSONS.md).

## 16. Past cards: Präteritum and Perfekt of a verb

A verb of the lessons set can have a second card for its past: its Präteritum (`kam`) and its Perfekt
(`ist gekommen`) together, learned on their own path after the present card. Owner's decisions of 2026-12-07: one
past card per verb holding both forms; the Präteritum with its person table, like a present verb; the card names
the infinitive with its translation; start with the 9 verbs of the second list (`heißen kommen wohnen schreiben
buchstabieren machen lernen fragen sein`).

### 16.1 Data

A word with `pos: "past"` is a past card. Example:

```json
{
  "id": "kommen-past",
  "group": "vergangenheit-1",
  "w": "kam",
  "ru": "пришёл, приехал",
  "pos": "past",
  "of": "kommen",
  "pret": { "ich": "kam", "du": "kamst", "er": "kam", "wir": "kamen", "ihr": "kamt" },
  "aux": "sein",
  "pp": "gekommen",
  "wrong": { "pret": ["kommte", "kamm"], "perf": ["hat gekommen", "ist gekommt"] },
  "ex": [["Er [[kam]] gestern spät nach Hause.", "Он вчера поздно пришёл домой."],
         ["Wir [[sind]] mit dem Zug [[gekommen]].", "Мы приехали на поезде."]]
}
```

- `w` is the Präteritum of `er`, `ru` the past translation.
- `of` is the id of the verb's present card in the same set. The set check refuses a past card whose `of` is missing,
  is not a word of the set, or is not a verb with `conj`.
- `pret` has the five slots as `conj` does. A separable verb's Präteritum is written as in a main clause
  (`kam an`).
- `aux` is `haben` or `sein`, `pp` the Partizip II. The Perfekt of a slot is the present of `aux` in that slot
  plus `pp`: `ich bin gekommen`, `er ist gekommen`, `wir sind gekommen`; `ich habe gemacht`. The app derives these;
  they are not stored.
- `wrong` holds plausible wrong options for levels 1 and 2, written by hand: at least one for `pret` (in the `er`
  form) and one for `perf` (helper of `er` plus participle). None may equal a right form.
- `ex` marks either a Präteritum form (one mark, two for a separable verb: `Er [[kam]] um acht [[an]].`) or a Perfekt
  (two marks: the helper and the participle, `Ich [[habe]] das [[gemacht]].`). The marks joined by a space must be
  a slot's Präteritum or a slot's Perfekt; that is how the app knows which form and person a sentence asks.
- `a`, `pl`, `fem`, `conj` and `forms` are ignored for a past card; the app derives its forms from `pret`, `aux`
  and `pp` (for "right word, wrong form" and the tapped-word lookup, a past form leads to the past card).

### 16.2 The path

A past card follows its own path, `past` in `TRACKS`, with the same six levels (section 5):

| Step | Level | Exercise id | Screen                                                                                                   | Right when |
| ---- | ----- | ----------- | -------------------------------------------------------------------------------------------------------- | ---------- |
| 0    | 0     | `0`         | Card: `kam · ist gekommen`, the past translation; under it the infinitive and its translation (`kommen — приходить / приезжать`); the Präteritum table; one example of each form | always |
| 1    | 1     | `pc`        | "kommen → Präteritum": the right `er` form and one of `wrong.pret`, shuffled                              | the right one is tapped |
| 2    | 2     | `pp`        | "kommen → Perfekt": the right `er` Perfekt and one of `wrong.perf`, shuffled                              | the right one is tapped |
| 3    | 3     | `pt`        | "kommen → Präteritum", the past translation as a hint; one text input                                     | the `er` form, judged as typed answers are (5) |
| 4    | 4     | `pf`        | "kommen → Perfekt"; one text input                                                                        | the helper of `er` and the participle (`ist gekommen`) |
| 5    | 1a    | `fc`        | Forms choice of the irregular Präteritum slots (16.3), as 11.2                                             | all right |
| 6    | 4a    | `ft`        | Forms typing of the irregular Präteritum slots, as 11.2                                                    | all right |
| 7    | 5     | `fs`        | A sentence of `ex` with the form missing (one or two fields), as 11.2 step 7; the hint's second stage is the infinitive | 1 right answer |

- A card with no irregular Präteritum slot skips steps 5 and 6 (`pastRegular`, as `formsRegular`).
- Sittings, drops, the hint, "another word fits the gap", reviews, RANDOM and "Уже знаю" are as in 11.2. Reviews ask
  step 7, rotating between Präteritum and Perfekt sentences and through the persons.
- Learning order: the past cards are in their own group with an order after the verbs' groups. The app does not
  hold a past card back until its present card is learned.
- Drills: the `forms` topic includes the Präteritum slots of learned past cards, asked as "du ___ (kommen, Prät.)".

### 16.3 The Präteritum table and what is irregular

The regular Präteritum follows from the `er` form:

- `er` ends in `-te` (a weak verb, `machte`): `ich` = `er`, `du` = `er` + `st`, `wir` = `er` + `n`, `ihr` = `er` + `t`
  (`machtest`, `machten`, `machtet`).
- otherwise (a strong verb, `kam`): `ich` = `er`, `du` = `er` + `st`, `wir` = `er` + `en`, `ihr` = `er` + `t`
  (`kamst`, `kamen`, `kamt`); after `s`, `ß`, `z` the `du` form takes `est` (`hießest`) and both `hießt` and
  `hießest` are accepted; after `t`, `d` the `ihr` form takes `et`; an `er` form ending in `-e` takes `n` for `wir`
  (`wurde` → `wurden`, `schrie` → `schrien`).
- A slot is irregular when `pret` differs from this pattern. The table marks those forms as 11.3 does.

The table on the card has the five rows of 11.3 and, after them, one row "Perfekt" with `er`'s Perfekt.

### 16.4 Everywhere else

The word list and the word card show `kam · ist gekommen` with the past translation; the card also shows the
infinitive (tapping it opens the present card) and the table. The feedback sheet shows the past card's head line,
its translation and the infinitive. The present card's page lists its past card ("Прошедшее: kam · ist gekommen").
Statistics and the home screen count a past card as a word.

### 16.5 As built

- **Domain (`src/domain/`).**
  - `engine.ts`: the tracks `past` and `pastRegular`, as 16.2; a past card's state is a forms word's (`s` up to 7,
    `p` the right answers of step 7), so the stored progress and the backup keep their shape.
  - `forms.ts`: `isPast`, `regularPret` (16.3, with `-n` for `wir` after an `er` form in `-e`), `pretTable`,
    `pretIrregularSlots`, `pretVariants` (du `hießest` and `hießt`), `perfektOf` (`""` for a blank participle),
    `pastForms`, `pastHead` ("kam · ist gekommen") and `headOf` (any word's head line), `pastRight`, `pastChoice`,
    `pastFormOptions`, `pastWordForms`, `judgeForm`, `pastCardSentences`, `pastSlotOf` and `pickPastSentence`
    (`PAST_KEYS`: the tenses take turns while the person moves on).
  - `sets.ts`: the fields of 16.1. Besides 16.1, `pret` must have `er`, `w` must equal it (`w` is stored as
    `pret.er`, spaces collapsed), and `of` may not name another past card.
  - `drills.ts`: the `forms` topic also takes every Präteritum slot of a learned past card, three times as likely
    when it is irregular. Its key is the past card's progress key and the slot, so `drills` keeps its shape.
- **Catalog.** `track(id)` asks `isPast` first: `past` with an irregular Präteritum slot, else `pastRegular`. A
  past card's word drops `a`, `pl`, `fem` and `conj`, and carries `pret`, `aux`, `pp`, `wrong` and `of`: the
  present card's progress key, infinitive and gloss, looked up once its set is read, so they show also when that
  card's group or set is off. Its `forms` are derived (`pastWordForms`: every Präteritum spelling, the Perfekt, the
  participle alone): what a typed answer may be mistaken for. `pastOf(id)` gives a present card's past card.
- **One verb, two cards.** A past card and its present card count as one verb when a typed answer is judged
  (`catalog.verbForms`: a past card takes its present card's forms, a present card its past card's Präteritum and
  participle, never a Perfekt, whose helper would count as a form in a separable verb's gaps). The other tense (`kam` in `kommen`'s present sentence,
  `kommt` in its past card's) is the right word in the wrong form: a mistake with the note "Это форма того же
  глагола, но не та.", never the "another word" retry.
- **Tapped words (11.4).** The lookup takes a past card's Präteritum (the verb part of a separable form, both du
  spellings) and its participle, not its Perfekt: the helper is a form of `haben` or `sein`, so `ist` never leads to
  a past card. A past card comes first for its own forms, before a present card that lists them too (the built-in
  `forms` of a verb hold its participle, `sein`'s also `war`): `kam` and `gekommen` lead to the past card of
  `kommen`, `war` to `sein`'s.
- **Levels 1 and 2 (`pc`, `pp`)** are drawn on the choice screen of level 1: "Выберите форму глагола", then
  "kommen → Präteritum" (or Perfekt) in place of the gloss, and the right form of `er` with one of `wrong` of the
  tense drawn at random. Keys 1 and 2 pick. After a pick the sheet shows a sentence of the asked tense.
- **Levels 3 and 4 (`pt`, `pf`)** are drawn on the screen of 5a: "Напишите форму глагола", the infinitive and the
  tense, and the past translation as "Подсказка: пришёл, приехал". The answer is judged as typed answers are (case,
  ä/ae, ß/ss, spaces). Another form of the card (another person, the Präteritum for the Perfekt, the participle
  without its helper) is wrong with the note "Это форма того же глагола, но не та.", without the retry of 5a; a
  wrong helper (`hat gekommen`) is no form of the card and simply wrong. The sheet shows what was typed against the
  right form, and a sentence of the asked tense.
- **Levels 1a and 4a.** The person is asked as "du \_\_\_ (kommen, Prät.)". The options of the forms choice are the
  distinct Präteritum forms, filled up to three with `wrong.pret`, never with the regular form of an irregular slot
  (`fandst` for `fandest` is German too). In the forms typing that regular form is wrong; a regular du after s/ß/z
  is right either way.
- **Step 7.** A Perfekt sentence has two gaps, the helper and the participle. A Präteritum gap takes either du
  spelling. The right participle with a wrong helper is wrong, and the "another word" retry does not come (a gap
  holds a form of this verb). The bulb's second stage is the present card's infinitive. A card with no usable
  sentence is asked one typed Präteritum form instead. After a wrong Perfekt sentence the table marks the Perfekt
  row.
- **The head line** is two parts that each stay whole on a line ("buchstabierte ·" / "hat buchstabiert"), on the
  card, the word page, the sheet and the tapped word's sheet. It is spoken as "kam, ist gekommen" and named so in the
  toasts of "Уже знаю" and "Учить заново". Under the gloss: "kommen — приходить / приезжать".
- **The table** is headed "Präteritum": the five rows of 16.3 (a regular form as `kam·st`, an irregular one marked
  as in 11.3), then the row "Perfekt" with the Perfekt of `er`, set apart by a line in the muted text colour. It
  shows on the card, the word page, the tapped word's sheet and, as in 11.5, on the sheet after a wrong sentence or
  a sitting.
- **The card** shows the first Präteritum and the first Perfekt sentence of `ex`.
- **Word list and word page.** The row shows the head line; the search finds a past card by either form. On the
  word page the infinitive line is a button to the present card's page (`words.openLinked`), and the present card's
  page has the line "Прошедшее: kam · ist gekommen", a button to the past card's page. "Назад" goes to the list.
  The part of speech reads "прошедшее время".
- **Tests.** `tools/domain/forms.test.ts`, `drills.test.ts`, `sets.test.ts`; `tools/app/past.test.ts` over
  `tools/fixtures/past-set.json` (kommen, buchstabieren and heißen regular, finden with `fandest`): the catalog,
  0 → 7 with and without an irregular slot, both tenses at step 7, a wrong helper, `hießt`, the sheet, the drill
  item, the lookup of `kam`, the links with the present card's group off. The e2e test plays every level of
  buchstabieren's card (the longest head line) and finden's sittings, the word list, both word pages and `kam`
  tapped, in light and dark. `tools/test_validate_lessons.py`: every tense and person of `pret` needs a sentence.

## 17. Put a card off for an hour

A card the learner keeps missing can block the queue: it keeps coming back, and while the queue is full no new
words come in. Owner's decision of 2026-12-07: after three wrong answers in a row on one card, the learner may put
it off for an hour; later the same day changed to three wrong of the card's last seven answers.

- **Counter.** (Owner's change of 2026-12-07: "If in the last 7 passes I make 3 errors", instead of three in a row,
  which a lucky right answer or a drop to the plain card broke, and which an app start set back to 0.) Each card
  keeps its last 7 judged answers as one small number, `wr` in its stored state: bit 0 is the latest answer, 1 for
  wrong, 0 for right. An answer shifts it: `wr = ((wr << 1) | wrong) & 127`. A card without `wr` has 0, so a card
  with fewer than 7 answers simply has fewer ones. Every judged answer of the card counts, including each question
  of a forms sitting; "?" ("не знаю") is a wrong answer. The plain card (level 0/1, no question) is no answer: it
  leaves `wr` as it is. Only the learning run (mode `"learn"`) counts and offers the button; RANDOM, drills and
  `"try"` do not touch `wr`.
- **Button.** When `wr` of the card just answered has 3 or more ones (3 wrong of its last 7 answers), the feedback sheet shows a second button,
  "Отложить на час" / "Put off for an hour", beside "Дальше". It is not shown after a right answer.
- **What it does.** The card's stored state gets `sn`: the time (ms since the epoch) until which it is put off,
  now + 1 hour. Its step, mistakes, `at` and everything else stay. `wr` goes back to 0 (removed), so after the hour
  the card starts afresh. The run moves on to
  the next exercise, and a toast says "Отложено на час" with "Отменить", which restores the state before the tap
  (as the toast of "Уже знаю" does).
- **While put off** (`sn > now`) the card is left out of `active` (6.3): it is never chosen, it does not count
  towards `MAX_ACTIVE`, `LOW_WATER` or `REVIEW_ROOM` when new words are introduced, and RANDOM skips it. Waking
  (6.3) still counts it against `MAX_ACTIVE`, so the place it frees goes to new words, not to a waiting review: the
  point is to move on to new words. It is still listed in the word list with its level. A card whose `sn` has
  passed is active again as before; `sn` is removed the next time the card is answered or marked. An `sn` more
  than one hour ahead of now (a clock set back, a bad backup) counts as passed.
- **Undo** also takes back the new words the put-off let in, if they have not been answered yet and are not on
  the screen (as the undo of "Уже знаю" does with its replacement, 6.2).
- **Not an answer.** Putting off changes no counter of the day, no `n`/`w`, no tick, and nothing in the memory state
  of 14.2.
- **Storage.** `sn` is an optional number in `progress[id]`, and so is `wr` (an integer 0..127, absent when 0); the
  backup check (format 2) accepts both as optional, so older backups still import. Undo of a put-off restores `wr`
  too. "Уже знаю", "Учить заново" and a reset clear `wr` with the rest of the card's state.

### 17.1 As built

- **Engine.** `snoozedUntilMs` (stored `sn`) on the word state, `SNOOZE_MS` (one hour), `isPutOff(e, now)`:
  `snoozedUntilMs > now` and at most `SNOOZE_MS` ahead, so a further one counts as passed. `isActive(e, now)` is false
  for a word put off. `now` is a required argument of every function that reads `snoozedUntilMs`: `next`, `randomNext`, `wake`, `queueSummary`, `isPutOff`, `isActive`,
  and `markLearned`'s context (the young word's replacement). A put-off word counts towards none of `LOW_WATER`,
  `MAX_ACTIVE` (rule 1) and `REVIEW_ROOM`, and is in no level of the queue summary (home and the levels of
  Statistics). `wake` alone still counts it towards `MAX_ACTIVE`, so with due reviews waiting the place goes to a new
  batch. `snooze(state, id, now)` sets `snoozedUntilMs` and returns the state before. `undoWord(state, id, prev, added, onScreen)`
  puts it back and takes back every word of `added` that is unanswered and not `onScreen`. "Уже знаю" passes its one
  replacement, the put-off the words introduced right after it. `answer`, `answerSlot`, `randomAnswer`, `markLearned`
  and the debug `placeAt` remove `snoozedUntilMs`.
- **Last answers.** `recentWrongBits` (stored `wr`) on the word state, with the rule in the engine: `SNOOZE_AFTER` is
  3 and `SNOOZE_WINDOW` 7; `shiftWrong(bits, wrong)` is `((bits << 1) | wrong) & 127`, `wrongOfLast(bits)` counts its
  ones, `mayPutOff(e)` is `wrongOfLast(e.recentWrongBits) >= SNOOZE_AFTER`, and `noteAnswer(e, wrong)` shifts one
  answer in and removes `recentWrongBits` when it is 0. `snooze` and `markLearned` remove it; `resetWord` and a reset
  take it with the whole state; `undoWord` and `restoreWord` put back the state before, it included. Nothing of the
  schedule, the levels or the statistics reads it: `answer`, `answerSlot` and `randomAnswer` leave it as it is.
- **App.** `tally` in `run.ts` calls `noteAnswer` from `finish` and `sitAnswer` (each question of a sitting), in mode
  `"learn"` only and not for the level-0 card, before the answer's own `save("learn", "days")`, so `wr` is stored
  with the answer and is there after a restart. RANDOM goes through `randomAnswer`, a drill through `drillAnswer` and
  `"try"` stores nothing, so none of them reaches `tally`. The run's view has `canSnooze`: mode `"learn"`, a wrong
  answer on the sheet and `mayPutOff` of the card. `run.snooze()` and `run.undoSnooze()` call `marks.ts`, and
  `run.snooze()` keeps the words its `advance` introduced in the undo. The undo puts back the state before the tap,
  `wr` included, so the next wrong answer offers the button again. When the card was the last active one, the run
  shows the done screen, and the undo brings the card back, as the undo of "Уже знаю" does.
- **Screen.** "Отложить на час" and "Дальше" share the bottom row of the sheet: "Отложить на час" as wide as its
  words, "Дальше" the rest. "Дальше" stays the primary button on the right, and Enter goes on. The toast is
  "Отложено на час" with "Отменить".
- **Backup.** `sn` is optional; when there, a time (ms, 0 or more). A value far ahead is harmless (the cap above).
  `wr` is optional; when there, an integer 0..127.
- **Simulation.** Nothing puts off (`now` 0), and `make simulate` gives the same output as before.

## 18. The translation stays on

Owner's request of 2026-12-07: in the exercises with a sentence, the Russian translation should be shown at once
when the learner wants it, and stay so from one exercise to the next, instead of being opened with the light bulb
every time.

- **The switch is the light bulb's first stage.** Opening the translation on an exercise screen sets the setting
  `settings.tr = true`; closing it sets `false`. While it is true, every exercise where the learner puts a word into
  a sentence opens with the sentence's translation shown: the level 5 gap ("Вставьте слово"), step 7 of a verb with
  forms ("Форма в предложении"), step 7 of a past card, and the same exercises in RANDOM and the drills (owner: "it's
  just put a correct word in a sentence"). The bulb shows its on state. The level 0 card keeps the old bulb. The setting is stored with the settings (`da1:v2:` and the backup) and survives a restart. Absent means
  false.
- **The infinitive hint stays per exercise.** On step 7 the bulb's second stage (the infinitive, 11.2) still starts
  closed with every sentence and closes the translation-and-infinitive pair back to "translation only" on the next
  sentence, not to closed. With `tr` true the bulb's first tap on a new sentence shows the infinitive; tapping the
  used-up bulb closes the translation and sets `tr = false`.
- **Elsewhere** (the feedback sheet, the word card, the peek) the bulb keeps its old behaviour and does not change
  `tr`. Sentence cards (15) show their Russian anyway and are not affected.
- **Still a hint.** It never counts as an answer and never changes the schedule (5). "Another word fits the gap"
  (11.2) opens the translation as before.
- **Storage.** `tr` is an optional boolean in `settings`; the backup check (format 2) accepts it, so older backups
  still import. Settings has no separate row for it: the bulb is the switch.

### 18.1 As built

- **Setting.** `tr?: boolean` in `Settings` (`src/domain/types.ts`), not in `DEFAULT_SETTINGS`: absent until the
  learner first switches it, then stored as `true` or `false` at once (`c.save("settings")`). `checkBackup` takes `tr`
  as an optional setting that must be true or false.
- **Opening.** `build` in `src/app/run.ts` opens the translation of a new exercise's sentence (screens `5` and `fs`,
  where it has one) while `tr` is true, by adding its key to the open translations (`hints`); `advance` and
  `startOne` close them before. So learn, RANDOM, `"try"` and step 7 of verbs and past cards all follow the switch.
  The drills' `forms` topic asks `ft`, which has no sentence: no drill shows one.
- **Level 5.** `run.gapHint()` is the gap's bulb (`Example` with `switch`): it opens or closes the translation and
  sets `tr` to match. It works under the sheet, not under the peek, and does nothing for a sentence without a
  translation.
- **Step 7.** The translation of a verb's sentence is now an open translation like any other (`hints`, the same key
  as the sheet's); the exercise keeps only `infOpen`, the infinitive. `run.formsHint()`: translation closed → open,
  `tr` true; open and the infinitive closed → the infinitive; both open → the translation closes, `tr` false, the
  infinitive stays. So once the infinitive is out the bulb opens and closes the translation (and `tr`) and is never
  disabled. Without a translation its one stage is the infinitive, after which it is used up (dimmed, disabled) as
  before, and `tr` does not change.
- **"Another word".** `otherWordRetry` opens the translation and closes the infinitive as before; it does not
  change `tr`.
- **The bulb's look.** `aria-pressed` is true while the translation is open (without one: while the infinitive is
  shown). A pressed bulb sits on a soft gold disc (`--gold` mixed to 20%) with its filled glass, everywhere (the card,
  the sheet and the word card too). The step-7 bulb's name is the next thing it shows: "Перевод предложения", or
  "Какой глагол" while the translation is open alone, "Подсказки открыты" when used up.
- **Elsewhere.** `run.hint(key)` (the level-0 card, the sheet; the word card has its own) never touches `tr`. Since
  the sheet shares the sentence's key, closing the translation on the sheet closes it on the exercise above too; the
  switch stays.

## 19. Asking the server for the version

Owner's request of 2026-12-07: the installed app on the owner's iPhone stayed on an old version for hours and never
showed the update banner, while Safari had the new one; only deleting and adding the app again helped. The service
worker's update can stall on a device in a way the app cannot see. So the app also asks the server which version is
current, and can always load it. The owner also asked for a button right next to the version number, the size of
its text.

- **The server's version.** The app reads `js/version.js` next to the page with `cache: "no-store"` (so the service
  worker passes it to the network, 10.6 "Network") and takes the hash from `VERSION = "<hash>"`. Any failure (no
  network, an error status, a file without a hash) means "unknown": nothing is shown and nothing changes.
- **When.** Once after the start and each time the app comes back to the foreground, next to `registration.update()`
  (10.6 "New versions"). It is one small request to the app's own server.
- **A newer version.** When the server's hash differs from the app's own `VERSION`, the update banner shows, as if
  the service worker had found it. Settings → About then reads "Version <own> → <server's>".
- **Taking it (the banner's button, and the button in About).** A waiting service worker takes over as before
  (`skipWaiting`). When there is none, the app does a full update: it first checks that the server answers (the page
  `./` with `no-store`); if not, a toast says there is no connection and nothing changes. Then it deletes the app's
  caches (the names starting `da1-`), unregisters its service worker and reloads. The page comes from the network,
  and the new service worker installs and precaches as on a first visit. Progress, settings and added sets
  (`localStorage`, IndexedDB) are not touched.
- **The button in About.** A small round-arrow button right after "Version <hash>", the height of that text, with
  the accessible name "Проверить обновление" / "Check for an update". It asks the server at once: a newer version →
  taking it, as above; the same version → a toast "Это последняя версия" / "This is the latest version"; unknown → a
  toast "Нет связи с сервером" / "Couldn't reach the server". It cannot be pressed again while a check runs.
- **Where there is no service worker** (an old browser, the dev server) the check still runs; taking a version is a
  plain reload.

### 19.1 As built

- **Port.** `Updates` (`src/app/ports.ts`) has four more calls: `waiting()` (a new service worker waits),
  `versionFile()` (the text of `js/version.js`, asked with `no-store`; null on no answer or an error status),
  `reachable()` (the page `./` with `no-store` answers ok) and `reinstall()` (deletes the caches whose names start
  `da1-`, unregisters this page's registration only, so another app of the same origin keeps its own, and reloads,
  whatever failed). `src/platform/updates.ts` implements them; the service worker template is unchanged, since it
  already passes a `no-store` request to the network.
- **Decisions.** `src/app/shell.ts`: `versionOf(text)` takes the hash out of `VERSION = "<hash>"` (letters, digits,
  `.`, `-`), else null. `createVersionCheck` has `ask()` ("newer", "same" or "unknown") and `take()`. The app's own
  version comes in as `version` in `AppDeps` (main.ts passes `VERSION`). The state has `server` (the server's version
  when it differs, else null) and `checking`; the shell's view shows both.
- **When.** `boot` asks once its start has ended, also a failed start, since a newer version may start where this one
  cannot. `visibility(true)` asks every time, a run open or not, next to `registration.update()`; the hourly counted
  check stays as it was.
- **Same again.** When the server is back at the app's own version, `server` goes back to null and the banner goes,
  unless a service worker waits (then it stays, as before). Unknown changes nothing, also after a newer version was
  seen.
- **Taking.** The banner's button: a waiting worker takes over at once (`apply`), as before; else `take()`: the
  server answers → `reinstall()`, else the toast "update.offline". The About button: `ask()`, then newer → `take()`,
  same → "update.latest", unknown → "update.offline". Without a service worker `reinstall()` deletes no cache and
  unregisters nothing: it is the plain reload, after the same check that the server answers.
- **Busy.** `checking` is set while the About button's check runs, and while the banner's full update checks the
  server; then the About button is disabled (its arrow turns, unless the learner asked for less motion), and both
  buttons do nothing. It stays set when the page is about to reload.
- **Strings.** "about.versionNew" ("Версия {v} → {s}"), "update.check" (the button's name and title),
  "update.latest", "update.offline"; the two toasts are codes of the app.
- **Screen.** The button is `.recheck` in Settings → About, right after the version text inside its line: the icon
  `reload` (the round arrow of `again`, mirrored to turn clockwise) at 1em, in the accent colour. Its padding widens
  the tap area to about 34 px and negative margins as large keep the line's height.
- **Tests.** `tools/app/version.test.ts` (the port's stand-in in `harness.ts`: `updates.server`, `waiting`);
  `tools/e2e.mjs` serves another `js/version.js` (`served.version`): the banner and About's arrow, the About button's
  "latest" toast, and the full update (a `da1-` cache gone, another cache kept, the page reloaded, the service worker
  installed anew, the progress kept). The service worker's own update path now waits for the new worker before its
  banner is tapped, since the server's version may show the banner first. A version request that a navigation cuts
  short (`net::ERR_ABORTED`) is no problem of the browser tests (`leftBehind` in `tools/e2e_lib.mjs`).

## 20. The article is always asked; a wrong one may be forgiven

Owner's request of 2026-12-08: "I want it always ask for articles. But have an option to ignore wrong article if
word is right." The switch "Спрашивать артикль" goes away: the app behaves as if it were always on.

- **Always asked.** Levels 3, 4 and 5a ask `der`, `die` or `das` for every noun with an article (`a`), in learning,
  RANDOM and the drills alike (section 2). Nothing else about when it is asked changes.
- **The new switch.** Settings, section "Обучение", in the place of the old switch: "Не считать ошибку в артикле" /
  "Don't count a wrong article", off by default. Its note says that with it on a right word with a wrong article
  counts as right and the sheet only points at the article.
- **Off** (the default): as before, a wrong article is a wrong answer.
- **On:** the word right and the article wrong is a right answer. It counts as right everywhere a right answer counts:
  the level, the interval, the put-off counter (17, `wr`), the day's numbers. The word wrong is wrong whatever the
  article. The article right is unchanged.
- **The sheet.** Such an answer gets the sheet of a right answer, with one note in the warning colour (`.fb-note.warn`):
  "Артикль: der Tisch" / "Article: der Tisch", the whole word with its right article (both, for a noun with two).
  The picked article stays marked wrong in the picker, the right one right, as after a wrong answer. With auto-play
  on the word is spoken with its article, as after every answer.
- **Not touched.** The article exercise (13) and the drills' `articles` topic: there the article is the whole answer,
  so a wrong one is always wrong. Levels 0–2 and 5 never ask an article.
- **Storage.** The new setting is an optional boolean in `settings` (absent means off), stored at once and in the
  backup. The old `articles` setting is no longer read or written: stored settings and backup files that have it
  (true or false) still load and import without a problem, and it is dropped from what is saved next.

### 20.1 As built

- **Asked.** `exercises.asksArticle(word, ex)` has no setting any more: a noun with an article on levels 3, 4 and 5a.
  The switch `set-articles`, `settings.setArticles`, the view's `articles` and the strings `set.articles` are gone.
- **Setting.** `forgiveArticle?: boolean` in `Settings`, not in `DEFAULT_SETTINGS`: absent until the learner first
  switches it, then stored at once (`settings.setForgiveArticle`). The view has `forgiveArticle` (absent: false). The
  switch is the SwitchRow `set-forgive-article`, first in "Упражнения", with the strings `set.forgiveArticle` and
  `set.forgiveArticle.note`. `checkBackup` takes it as an optional setting that must be true or false.
- **The old key.** The store reads the settings over the defaults and deletes `articles` (`withDefaults` in
  `src/data/store.ts`), at the start and on import: loading writes nothing, and the next save or export leaves it
  out. `checkBackup` still accepts `articles` and wants it true or false, so an older backup imports and a broken
  one is refused as before. This is the one exception to "no backward compatibility": the progress shape itself is
  unchanged, and the fixtures (`tools/fixtures/`) are in the current shape, without `articles`.
- **Grading.** `finishWithArticle` in `src/app/run.ts` judges levels 3 and 4 (`checkTiles`) and 5a
  (`submitTyped`): the word right and the article wrong with `forgiveArticle` on calls `finish(true, …)` with
  `forgiven`, so the level, the interval, `wr` (17) and the day's numbers take it as right. `given` keeps the
  article picked ("das Wohnung"). The article exercise and the drills go their own way (`artAnswer`, `ft`) and
  never forgive.
- **Sheet.** `Feedback.forgiven`; `sheetOf` puts the note `fb.article` first, with `word` = `withArticle` ("der/die
  See" for two). `FeedbackSheet` draws that note as `.fb-note.warn`. There is no comparison, as after any right
  answer. `ArticlePicker` already marks the right article green and a wrong pick red after every answer, right or
  wrong, so it needed no change.
- **Tests.** `tools/app/answers.test.ts` (5a, 3 and 4 forgiven, the note, the counters; the article right, the word
  wrong, the article exercise and the switch off), `tools/app/settings.test.ts`, `tools/data/store.test.ts` and
  `tools/data/backup.test.ts` (the old key loaded, imported and dropped; the new one stored and checked);
  `tools/e2e.mjs`: the switch on Settings and one forgiven 5a answer (`settings-forgive-article`,
  `level5a-forgiven`, `dark-forgiven`).

## 21. Fixes after the code reviews of 2026-12-10

Owner's request of 2026-12-10: fix every finding of three code reviews (bugs, robustness, structure). Most fixes only
make the code do what this document already says. These change or settle behaviour:

- **"Уже знаю" keeps a learned word's memory** (14.3 item 3). A word with `st` is graded as an "easy" right review
  instead of starting again from `first("easy")`, so a mastered word stays mastered and rests longer, never
  shorter. A word marked before its first answer counts as a new word on the day of the mark, not on the day of its
  first review.
- **Two open copies of the app.** When another tab or window saves progress (a `storage` event for a `da1:v2:` key),
  this copy takes the stored parts instead of overwriting them later. An open run there ends and goes home with the
  toast "Прогресс изменился в другом окне" / "Progress changed in another window". A copy that changed nothing does
  not write when it goes to the background.
- **A save that fails** (storage full or blocked) shows the toast "Не удалось сохранить прогресс" / "Could not save
  progress", once per visit. An import whose save fails says so instead of "imported".
- **The added sets that cannot be read at start** show the toast "Не удалось прочитать добавленные наборы" / "Could
  not read the added sets", and the app does not offer the preset "Add" block in that visit. A dropped IndexedDB
  connection is opened again.
- **Level 5a and a typed article.** An article typed in front of the word (`die Straße`) is the answer's article: it
  is taken as the pick (the picker shows it), so the answer can be checked without tapping a button, and the given
  answer holds one article. Without a typed article the picker decides, as before.
- **Level 2 of a word without letters** ("100", "24/7") is asked with level 3's tiles.
- **The update banner during an install.** Tapped while the new service worker is still installing, it waits for it
  (up to 30 seconds) and then takes the normal update; only a worker that never arrives leads to the full update
  (19). `registration.update()` runs at most once an hour, as 10.6 says.
- **Sets.** "Delete with its progress" also drops the set's drill records. Delete is refused while that set's
  Resync runs. A sentence mark must hold a word: `[[]]` and stray `[[` or `]]` fail the set check. A word id may
  hold `|` (drill keys are split at the last `|`). A set link whose `Content-Length` is above 5 MB is refused before
  the download, and a download or a backup file that breaks off shows the network or "not a backup" message.
- **The first-start window** keeps its "default set off" out of the stored settings, so a setting changed under the
  window does not end the first start (10.6).
- **Stored parts that are not objects** (`null`, a number) are read as empty, like missing ones, instead of
  stopping the app.
- **The build** fails when a built-in set does not pass the app's check. Adjective endings drop the stem's final
  `e` (`müde` → `müder`, not `müdeer`).


### 21.1 As built

Batch 1 (data, storage and sets). What 21 does not settle:

- **Saving.** A command marks the parts it changed (`c.save`); they are written once, at the change signal that
  ends it (`hub.changed()`), or by `c.flush()` where a command draws nothing (time tracking, the `?debug` helpers
  during a run). So an answer and the next exercise write `learn` once. Closing a run and the done screen's Sets
  button write nothing of their own. The page going to the background writes only the time not saved yet; the days
  are written with time added, at most every 10 seconds, and an interaction that adds no time writes nothing.
- **A save that fails.** The toast `save.fail` shows once per visit for the saves of commands. An import or a reset
  whose save fails says so each time, in place of "Прогресс загружен" or "Прогресс сброшен", since it answers the
  learner's own action.
- **Waking due words** is no longer done by the change signal: the commands that show home or the statistics wake
  them and save that (a route, the page shown again, a run closed, the first-start window answered, a change from
  another copy, the `?debug` day shift). A toast's end or a set loaded later wakes nothing.
- **Another copy.** The `storage` event's key names the part read again (`store.reload`; `null`, a cleared storage,
  reads all four). The toast `sync.elsewhere` shows only when a run was open; without one the screen just shows the
  stored parts. Any such change drops the undo on offer, since it would put back an older state. A choice of sets
  stored there ends the first-start window here, and built-in sets it switched on load.
- **First start.** The default sets are off while the window is open through the catalog (`welcome`), never in
  `S.settings`. Closing the window stores them off; switching on stores them on, as before.
- **Stored settings** go through the backup's checks (`SETTING_CHECKS` in `src/data/backup.ts`, one entry per key
  of `Settings`) when they are read: a value that fails is its default, or left out when it has none, and the next
  save writes that. `lang` must be a language id itself: the backup check no longer reads `["ru"]` as "ru", so such
  a backup is refused. Every store gets its own copy of `sets`.
- **Stored parts.** Inside `learn`, a `tick` that is no count is 0 and a `last` that is no text is null; an entry of
  `progress`, `days` or a drill topic that is no object is left out.
- **Unreadable added sets.** A record that is not an added set's (id, file, source, both stamps) is left out and
  counts as a failed read; the readable ones load. Adding a set from a file or a link still works in that visit;
  only the preset block is not offered.
- **IndexedDB.** A connection is dropped on its `close` event and on `versionchange` (closed then); a call that
  cannot start a transaction drops it and opens a new one, once.
- **Delete during Resync.** Only the Delete of the set being resynced is disabled (`actions.syncing`); a delete
  question already open stays, and its answers do nothing until the Resync ends.
- **Size and broken reads.** A link's `Content-Length` above 5 MB gives the file's message, `setErr.tooBig`. A body
  that breaks off gives `sets.fetchFail` with the browser's error. A backup file that cannot be read gives
  `set.import.bad` (`settings.importFile`).
- **Marks and drill keys.** A mark is text without brackets that is not blank. A drill key that is a whole progress
  key passes the backup check, so `kurs:x|du|er` is valid (the word `x|du`, the slot `er`).
- **The catalog owns its list** (`setList`, `putAdded`, `remove`, each rebuilding). An import whose second set fails
  to store keeps the first one listed with its words.

Batch 2 (learning, the run and exercises). What 21 does not settle:

- **"Уже знаю" on a word with `st`.** The easy review uses the days since `lr` (0 when `lr` is later than today). Its
  fuzzed rest could still end a day or two before the word's old day when it is marked on the day of `lr`; so a
  resting word's day never moves earlier: it keeps its old `due`, with `iv` the days until then. A word that dropped
  out of its review stage (it has `st`, `iv` 0) is graded the same way and counts as learned again, as before.
- **New on the day of the mark.** A word never answered and without `st` is a new word started on the day it is
  marked (`days.new`), its undo takes that back, and its first answer later is not new (`engine.answer`: new means
  `n` 0 and no `st`). Marking it again is not new again.
- **A typed article (5a).** Only `der`, `die` or `das` typed in front of the word are a pick; they take the place of
  one tapped, and the note asking for the article goes. `den`, `dem` and `des` are only taken off the word (the
  picker decides), so the given answer still holds one article. An article typed alone, without a word after it, is
  no pick, and a word whose own text starts with an article keeps it (`exercises.splitArticle`).
- **The drills never forgive.** `finishWithArticle` gives no `forgiven` in mode `"drill"`, should a topic ever be
  shown by level 3, 4 or 5a.
- **The article note** on the sheet puts the word in its own `lang="de"` element (`text.textAround`).
- **Level 2 without letters** keeps its level: the badge says level 2, the answer goes to the engine as level 2, and
  the tiles ask no article.
- **The undo's lifetime.** The undo of "Уже знаю", "Учить заново" and "Отложить на час" acts only while its toast
  shows (the toast's end takes its button, `toastUndo`, away; the hidden toast draws none), and never on the word of
  the exercise on the screen (`marks.undoOffered`). It goes (`marks.dropUndo`) when a run starts (learn, RANDOM, a
  drill, a one-off exercise, the done screen's set-on), when a set is stored or deleted (added, replaced, resynced,
  brought by a backup) and with a reset, an import or another copy's save.
- **After an await.** The done screen's set-on still switches the set on when the learner has left the done screen
  before it loaded, but starts no run. An import is taken only from Settings with no run open (`importFile` and
  `importBackup`); a run the learner opened while its sets were being stored ends before the progress is taken. A
  set stored or deleted while a run is open ends that run without a toast when the word on the screen is no word of
  the sets any more (a Resync's download takes a while); otherwise the run goes on.
- **One rule for a word's path.** `forms.trackOfWord(word)` gives the path from the word alone; `catalog.trackOf`,
  `tools/simulate.mjs` and the tests all ask it. The simulator answers a sentence card's and a past card's exercises
  with the accuracy of the word's level they are like (a choice as 1, the word order as 2, the blanks as 3, the first
  letters as 4, a typed sentence or form as 5a).
- **Keys built in one place.** `catalog.hintKey(id, idx)` is the key of a sentence's open translation for the run and
  ui's sentences; `i18n.drillKey(id)` the key of a drill topic's name.
- **Tests.** The app tests' harness subscribes to every store from the start, as ui does, and `value()` fails when a
  store's last pushed value is not what it computes now: a command that forgets `hub.changed()` fails the test that
  reads its screen. A test that changes the state behind the app's back calls `sync()`. No command was found without
  the signal. The browser test now checks that a toast that has gone leaves no undo for the keyboard (it used to
  check the opposite) and puts the word back itself for the steps after it.

Batch 3 (updates, the build and dead code). What 21 does not settle:

- **Waiting for an install.** The port's `installed()` answers for the worker installing at that moment: true once it
  is installed (or already further), false when it turns redundant, false at once when none installs. `take()` (the
  banner and About's button alike) waits for it up to `INSTALL_WAIT_MS` (30 s, on the app's timers) and then lets it
  take over (`apply`); a worker that fails or is not installed in time leads to the full update as before. `checking`
  is set while it waits, so About's button is disabled and a second tap does nothing. Only a worker already installing
  is waited for: a registration that has not yet found the new `sw.js` still takes the full update. The browser test
  taps the banner once the new worker installs or waits (it used to wait for "waits").
- **Once an hour.** The return to the foreground no longer calls `registration.update()` every time; only the counted
  check does, at most once per hour of real time (10.6). The server's version is still asked every time (19.1).
- **The build.** `check_sets(…, rejected_fails=True)` for the built-in sets: their lines are printed, then the build
  ends with "built-in set: rejected by the app's set check" and leaves no output. `sets/*.json` stay a warning.
  `adjective_form` in `tools/build_app.py` drops the final `e` as `forms.lookupForms` does; the built sets' forms of
  `müde`, `leise` and the like change, nothing else.
- **Unused strings.** `home.today`, `random.none` and `card.due` are gone. `tools/i18n/strings.test.ts` now wants every
  key named in `src/` outside `src/i18n/`, or of a family whose key is built from a value (`BUILT` there: `tab.`,
  `level.`, `words.`, `pos.`, `theme.`, `setErr.`, `drill.`); a new such family adds its prefix there.
- **The last step of a forms word or a sentence card** is completed by one right answer, as a plain rule; `FORMS_NEED`,
  `SENTENCE_NEED` and `formsNeed` are gone. `p` holds only a word's 5/5a bits: `fit` clears it on every other path
  (it used to cut it to 1 and keep it into and out of step 7, where nothing read it). The stored shape and the backup
  check are unchanged (`p` 0..3 for every word).
- **One copy each.** `shuffle` and `ARTICLES` live in `src/domain/exercises.ts`, `seeded` in `src/domain/engine.ts`;
  `forms.ts` imports `seeded` from the engine, `sets.ts` imports `ARTICLES`, the app uses `exercises.shuffle`. The
  copies were the same code, so every seeded sequence is the same: `make simulate` gives the same output, and a test
  pins one seeded shuffle.
- **Test-only exports.** `engine.isPastTrack` and `forms.formSentences` are gone; the step-7 tests read what
  `pickFormSentence` shows.
- **`tools/build_lessons.py`** with `mix`: a group without `order` or a word without `group` (both optional in the set
  format) is a problem line naming them, and nothing is written. Without `mix` neither is needed.

Batch 4 (structure). Nothing the learner sees and nothing stored changes:

- **The run by job.** `src/app/run.ts` keeps the view and the commands that start, go on with and end a run (with the
  marks' buttons and the bulbs); `flow.ts` the inner steps (`begin`, `advanceRun`, `record`, `recordSlot`,
  `nextSlot`, `goOn`, `endRun`), which no command shares a name with, so a call cannot skip a command's guard by
  mistake; `answers.ts` the answering commands; `inputs.ts` the editing of an answer before "check".
- **Judging in the domain.** The rules that judge an answer are pure, with unit tests: `exercises.judgeTyped` (the
  typed article as the pick, the notes, the one more try for a form, a synonym or another word that fits),
  `answerWithArticle` (DESIGN 20's forgiving), `emptyGap` (an empty gap or blank: where the focus goes, whether it
  gets a note), `checkBlanks`, `placedLetters`, `tileMarks`, `orderMarks`; `forms.judgeSlot`, `judgeGaps`,
  `slotSpellings` and `cardSentenceIndex` (the card's sentence for the run and the sheet alike). The app applies their
  result to the exercise.
- **ui draws what the app judged.** The run's view has `marks` (once answered, each blank, letter slot or word slot
  right or wrong, as judged) and `checkable` ("check" can be pressed: a letter in, every slot filled, every word
  placed). Level 2, the letter tiles and a sentence's word order colour their places from `marks`; the action bar and
  the keyboard map's Enter on the word order read `checkable`. The marks are the ones drawn before (a tile slot by
  `same`, an empty slot wrong; an empty word slot unmarked).
- **One piece each.** `parts/GapField.svelte` is the typed gap of a verb's sentence and of a sentence card's blanks;
  `actions/fields.ts` what the typed fields do with the run's answer (`submitGaps`, `keepTyped`, `showAnswered`).
- **A new exercise or path fails the type check.** `buildExercise` and the sheet's right answer are switches over
  every exercise id and screen; an id no case handles throws (`unreachable`) instead of building a level-0 card.
  `Exercise.svelte` takes a screen's component and bar from `Record`s over the screens, and `actions/focus.ts`'s
  typed screens are one too. Each path names the exercise of its last step (`TRACKS[...].reviewEx`: `fs`, `sw`, or
  null for a word's 5 and 5a); `exerciseFor`, `randomNext`, `fit` and `answer` read it instead of a path's name.
- **The old interface's leftovers.** No comment or test name cites `app.js` any more; the behaviour first copied from
  it is described as what it is. Home and the statistics are still drawn at set moments (`ui/drawn.svelte.ts`), the
  day's meter still has no width transition, and the random draws keep their order, since this document asks nothing
  else. Code that only mimicked it goes: level 1's second distractor branch (one list without sentence cards gives
  the same draws) and the IndexedDB request guard.
- **Checks.** `make simulate` (seed 1, 120 days) gives the same output before and after, and so does a run with the
  lessons set (`--set-file sets/artsiom-a1-lessons.json`). The browser test passes; against batch 3's run, 234 of its
  243 screenshots are byte for byte the same, and the rest differ only in the build's version line, a toast caught at
  another moment of its fade, or a few anti-aliased pixels.

## 22. The redesign: A5 light, T2 Чернила dark

Owner's request of 2026-12-10: "suggest me a new design… a bit more modern". The owner did not want the generic
look of "every second app", nor the plain look of an old Windows form: flat, no noise, pastel colours and "some nice
forms". They picked the shapes and the light palette of mockup A5 and, for the dark theme, palette T2 "Чернила".
Later rules from the owner: **red-ish means an error and only an error; right answers and helpful highlights are
green-ish**; a count that needs attention (due reviews) is peach, not red.

The mockups are in `docs/design/redesign/` (home, exercise, verb card; `-light` is A5, `-dark` is T2). Their numbers
and words are made up; where a mockup shows something the app does not have, it is not built (see "Not in the
mockups").

**Text over pictures.** Where this section and a mockup disagree, this section is right; the mockups show the look,
not the rules. Everything the card mockups show besides the made-up numbers exists in the app today (the "Уже знаю"
note, the vowel change of a verb such as `a → ä`, the highlighted word in examples) and is kept.

### 22.1 What changes and what does not

- **Only the look changes**: colours, the font, shapes, spacing and the layout of the parts on each screen. Behaviour,
  texts (`src/i18n/`), data, storage, the learning rules and every `data-act` / `data-*` hook stay exactly as they
  are. The browser test's clicks keep working without a change to its steps; only its expectations about looks
  (class names, colours) may change.
- **Every screen** of the app gets the new look, in one release, light and dark: home, the exercise screen with all
  its exercise types and the feedback sheet, the word list and word card, the past and sentence cards, Statistics,
  Settings, Sets, Drills, the end-of-session screen, the welcome dialog, the peek sheet, toasts and the update banner.
  Screens without a mockup take the same language: the builder extends it, the owner reviews by using the app.
- **The theme setting** (system, light, dark) works as before; only the two palettes change.
- **Section 7's line "Colours, cards and the tab bar follow `lebenindeutschland/app`"** no longer holds: this app has
  its own look now. `lebenindeutschland` is not changed. The rest of section 7's design rules hold: phone first,
  360–430 px (and nothing breaks at 320 px), tap targets at least 48 px, the German word big, tiles wrap, no external
  fonts or requests.

### 22.2 Colours

The tokens in `src/styles/tokens.css` keep their role; the values change and a few are added. Every text colour has
at least 4.5:1 contrast on the background it sits on (3:1 for text of 18.66 px bold and more, icons and bar
segments); the browser test's accessibility audit must pass in both themes.

| Role                                   | Light (A5)                        | Dark (T2)                          |
| -------------------------------------- | --------------------------------- | ---------------------------------- |
| page background                        | `#FBF4EC` cream                   | `#12161F` navy black               |
| surface (cards, fields, bars)          | `#FFFFFF`                         | `#1D2330`                          |
| surface 2 (tracks, dashed rules, chips)| `#F3E2D6`                         | `#2E3647`                          |
| ink / muted text                       | `#3A2620` / `#7A625A`             | `#EEF1F8` / `#A3ADC2`              |
| header band (wave)                     | `#F0A387` peach, ink text         | `#34406A` indigo, ink text         |
| header chip / back pill                | `#FBE2D6` / `#FBF4EC`             | `#232C4D`                          |
| peach (round buttons, tab bubble, bars)| `#F0A387`, ink icon               | `#F0A387`, `#12161F` icon          |
| accent = primary action, sage          | `#3E765F`, white text             | `#7CC4A2`, `#0D2218` text          |
| right / helpful highlight (`ok`)       | `#3E765F` on `#E3F1EA`            | `#86CDA9` on `#203A31`             |
| error (`bad`)                          | `#B83A2E` on `#FBE4E0`            | `#F28B82` on `#3A1F24`             |
| warning / info chip (`warn`)           | `#7A4A00` on `#FDEBD3`            | `#F2D08A` on `#3F3620`             |
| due count                              | pill `#F0A387`, ink text          | pill `#F0A387`, `#12161F` text     |
| level 0, 1, 2, 3, 4, 5                 | `#F7D3C4` `#F8E0B6` `#EAE3C2` `#CFE4D5` `#CBDAE8` `#DDD4EC`, ink text | `#5E3B44` `#5A4A30` `#4B4C38` `#2E4B40` `#2E4569` `#463E6B`, ink text |

- **Contrast wins over a hex value.** If a value of the table fails the rule for text where it is used, the builder
  moves it by the smallest step that passes and notes it in 22.7. Text on the header band is ink (light) or the
  header's ink (dark), never muted. Peach bars and dots (progress, frequency, status) are supplementary: each sits next
  to text that says the same (the count, "учу, ур. 2"), so they need no 3:1; empty dots take a step darker than
  surface 2 (the builder's) so that filled and empty differ in lightness, not only in hue.
- **Levels** use their colour wherever a level is shown: the arches on home, the level tab of an exercise, the level
  badge. A level with a letter takes its number's colour (1a as 1, 4a as 4, 5a as 5). The article exercise and the
  drills, which are no level, take surface 2.
- **Status dots** (word list, word card): filled dots peach, empty dots surface 2.
- **Statistics' ramps** (the heat map `--g0…g4`, the stack bar's new / learning / learned / mastered): one hue
  family per chart, light to dark, from the palette: sage for the heat map and "mastered", butter `#F8E0B6`-like for
  "learning", surface 2 for "new". Exact steps are the builder's, checked for contrast against the surface.
- **Red is for errors only**: a wrong answer, a wrong letter, the error toast. "Учить заново" on a swipe and in the
  card stays the danger colour (it undoes progress). The due count, the vowel change of a verb (green, the `ok`
  colour) and every other highlight are not red.
- `index.html`'s `theme-color` metas and the manifest's colours take the new page backgrounds (`#FBF4EC`,
  `#12161F`); the app icon does not change.

### 22.3 Font

Nunito (SIL Open Font License), weights 500–800, one variable `woff2` with the Latin, Latin-extended and Cyrillic
subsets, shipped with the app in `public/` and cached by the service worker like every other file, so the app stays
offline and makes no outside request. Its licence goes into About's licences. The current system stack stays as the
fallback. Text weights: 800 for titles, the German word and numbers, 700 for labels and buttons, 600 for body text.

### 22.4 Shapes

All flat: no gradients, no borders except the dashed row rules and outlined buttons, one soft shadow only under
floating parts (tab bar, sheet). Radii are large: cards 26–30 px, pills and fields fully round.

- **The header scrolls with the page.** The band is part of each screen's content and scrolls away with it; the shell's
  sticky top bar goes. The screen title keeps the class `tb-title` the browser test reads.
- **Wave header.** The tab screens (Учить, Слова, Статистика, Настройки) and Sets and Drills have a header band in
  the header colour: the screen's title (32 px, 800) and, on home, today's numbers as pills (time, exercises, learned
  today). The band ends in the wave of the mockup.
- **Sub-screen header** (word card, past and sentence cards): the same band with a back pill ("Слова"), the word big,
  the gloss, and chips for what the card already says (part of speech, set). The speak button is a big round sage
  disc (the accent) on the band's right edge, as in the card mockups.
- **Folder card.** A card whose title is a tab attached to its top edge, left or right (the mockups alternate them),
  and whose corner under the tab is square. Cards with a title use it (queue, levels, forms table, facts, examples,
  sets, statistics sections, settings groups); cards without one are plain rounded surfaces.
- **The main action** on home: the sage "Учить" pill with its subline and a round peach play disc overlapping its
  right end, cut out of the page with a ring of the page colour. When the day is done the done card takes its place
  as today.
- **Secondary actions** (RANDOM, drills, "Уже знаю"): full-width pills, surface or outlined sage, with their icon.
- **The levels** on home: the queue's counts per level as arches (pill-topped bars whose height follows the count,
  the count inside), labelled "ур. 0 … 5" under them.
- **Rows** inside cards are split by a 2 px dashed rule in surface 2; label left, value right (numbers 800).
- **Tab bar.** A floating pill bar, 16 px from the sides and bottom (plus the safe area), surface colour with the
  soft shadow. The active tab's icon sits in a peach disc that rises above the bar with a ring of the bar's colour;
  its label stays under it. It hides when it hides today (during a run).
- **Exercise screen.** Top row: a round close button, a progress track (peach fill on surface 2), the count pill.
  The prompt is a folder card whose tab is the level ("Уровень 5a · …", in the level's colour); a soft blob of
  surface 2 in its corner is decoration only. Answer fields are round white pills (surface) with big 800 text;
  choice buttons, letter tiles, vowel buttons and the article picker are round surface pills, the picked one filled
  sage. Right and wrong marks use `ok` and `bad` fills, never colour alone (the existing icons and texts stay).
- **Feedback sheet.** A surface sheet rising from the bottom with the soft shadow, whose verdict ("Верно!",
  "Неверно", …) is a tab on its top-left edge with the round check or cross icon; inside, the answer big, the gloss,
  the example in a page-coloured box with the word highlighted in `ok`, the info chip, and the sage "Дальше" pill.
- **Word list rows, stats, settings** take the same parts: surface cards with dashed rows, round chips for filters,
  pill fields for search, switch rows with a sage switch. The swipe buttons keep their colours (green "Уже знаю",
  danger "Учить заново") in the new shades.

### 22.5 Not in the mockups

- **Texts.** Every existing text stays as it is (the back pill says "Назад" as today). Where a new layout part needs
  a label that does not exist (the "ур. 0 … 5" under the arches, short units for the header pills), a new key is
  added in Russian and English, as short as possible, and `strings.test.ts` passes. Card titles use the existing
  texts (the levels card: "Учу сейчас", `q.learning`, with the count).
- **No new features.** The mockups' streak chip ("6 дней") and "A1 · 120 из 938" pill are not built; the header
  pills show only what home shows today. Per-set progress stays in the set cards.
- **Nothing the app shows today is dropped** to match a mockup: every number, button and note keeps a place.
- **No new animations**; existing ones (sheet, toast, swipe) keep their timing and respect reduced motion as today.

### 22.6 How it is checked

- `make check` and the browser test (`make e2e`) pass; its screenshots (`build/e2e/`, light and dark) are the review
  set: the lead looks through them all before the release. Each batch of work is checked the same way.
- `make upgrade` passes (`index.html`, `public/` and the service worker's file list change).
- One release: the work stays on a branch until every screen is done, then goes to `main` and is deployed. The owner
  reviews on the phone; changes after that are new rounds.

### 22.7 As built

(Filled in by the work: token values moved for contrast, the builder's choices, anything that turned out otherwise.)

**Batch A: the tokens, the font, the shell and home.**

- **Tokens** (`src/styles/tokens.css`): every old name keeps its role with the values of 22.2. New: `--header`,
  `--header-ink`, `--header-chip`, `--back-pill`, `--peach`, `--peach-ink` (text and icons on peach), `--due-ink`,
  `--dash` (dashed rules, empty dots, the off switch: light `#E8CEBF`, dark `#3A4357`), `--lv0` … `--lv5`, and the
  sizes `--radius-card` (26 px), `--radius-tab` (18 px), `--gap-2xl` (16 px). `--line` (the borders other screens still
  draw) is light `#ECD9CC`, dark surface 2. `--shadow` is now the one soft shadow of floating parts.
- **Contrast**: light muted `#7A625A` → **`#795F57`**: on surface 2 (badges, chips) it had 4.48:1, now 4.64:1 (on the
  page 5.3, on white 5.8). Every other text pair of the table passes as given: ink on the band 7.0 (dark 8.9), white on
  sage 5.3, `#E3F1EA` on sage 4.55 (the learn pill's line, `--accent-soft`), `ok`/`bad`/`warn` on their soft fills
  4.55/4.7/6.4 (dark 6.6/6.3/8.1), ink on every level colour ≥ 7.5. `.btn.danger` writes `--bad-soft` on `--bad`
  (4.7, dark 6.3) instead of white, which failed in dark. The bulb (`--gold`) is `#A86F12` light (4.2 on white, an
  icon), `#F2D08A` dark.
- **Ramps**: new = surface 2; learning butter `#EBC27A` (dark `#D9B26A`); learned `#8CC3A6` (dark `#3F7A60`); mastered
  sage (`#3E765F`, dark `#86CDA9`). Heat map `--g0…g4`: surface 2, then `#CFE4D5` `#93C4A8` `#5E9A7D` `#3E765F` (dark
  `#24453A` `#2F6B53` `#4E9C7A` `#86CDA9`).
- **Font**: `public/fonts/nunito.woff2` (69 KB), made from Google Fonts' `Nunito[wght].ttf` (OFL; the font has no
  reserved name) with fontTools: the weight axis cut to 500–800, the Latin, Latin-extended and Cyrillic ranges kept.
  The licence is `public/fonts/OFL.txt`; About has a line for it (`about.font`). `index.html` preloads the file, the
  service worker precaches both like every file of `public/`. `--font` and `--round` name Nunito first; body text is
  600, labels and buttons 700, titles, words and numbers 800.
- **Shell**: the sticky top bar is gone. `src/ui/parts/ScreenHeader.svelte` is the header band each screen draws as
  its first part (props `title`, `lang`, `sub`, `back` {`act`, `tab`, `go`}, `gloss`, `speak`, snippets `chips` and
  `children`); the title is `h1.tb-title`. Words, Statistics, Settings get the wave header; Sets, Drills and a word's
  page the wave header with the back pill ("Назад", `data-act` as before) and their old title (the word's page:
  "Слова") until their own batch. The tab bar floats 16 px from the sides and bottom, 64 px high; the page's tab
  icon sits in a 64 px peach disc that rises 26 px over the bar. `--tabbar` is the room the bar takes (106 px), which
  the view's bottom padding and the toast use.
- **Primitives** (`base.css`): `.card` flat, 26 px; `.folder` (and every `.group`) a folder card whose first `h2` is the
  tab (`.folder.right` on the right); `.btn` a pill (surface, or surface 2 inside a card, a group or a sheet through
  `--btn-bg`), `.btn.primary` sage, `.btn.danger-outline` outlined; `.seg` a pill track, the picked one sage; the
  switch sage; `.search` a pill field; `.rows` rows split by a 2 px dashed rule; `.chip`; `.vh` (read out, not shown).
  The exercise rules are untouched. Nunito's ascent is taller than the system font's, so the forms table's rows
  have 2 px more room above a form (17 px) for the struck letters of the regular form.
- **Home**: the header's pills are the page's colour with ink: "12 мин", "48 упр.", "3 выучено" (new short units
  `kpi.exercises.short`, `kpi.learnedToday.short`; the full labels stay for screen readers). The levels card's tab is
  "Учу сейчас · N"; an arch is 44–96 px high by its count; the labels "ур. 0", "1" … "5" (`home.lv`). The queue card
  shows due, new, resting, learned (sage), mastered in two columns; **the due count is a peach pill only when it is
  above 0** (nothing needs attention at 0). Folder tabs alternate over the set cards, the levels and the queue. The
  order of the parts is today's.

**Batch C: everything outside the run.**

- **Word page**: the sub-screen header. `ScreenHeader` takes a `head` snippet that replaces its title and gloss, and
  `WordHead` takes `heading`, which makes the word the page's `h1.tb-title`. The band shows the word (44 px, 34 px
  from 13 characters, 28 px from 19; a sentence card 24 px; capped by the viewport width so 320 px works), the marker
  "(a → ä)" / "(прав.)" in the header's ink at 0.45 em, the plural, the gloss, chips for the part of speech and the
  set, and the sage speak disc when there is a voice. Under the band: a past card's infinitive and a present card's
  "Прошедшее: …" as surface link rows with a round `--lv4` arrow (base.css `.linked`); the forms table as a folder
  card (tab left); the facts in a folder card (tab right, new key `card.facts`: "Как идёт" / "Progress") with label and
  value split by dashed rules; status dots 14 px; the frequency bar 10 px, peach. "Уже знаю" is a full-width pill
  outlined in sage with its check, its note under it, "Учить заново" the same pill outlined in the danger colour.
  The examples are a folder card (tab left) of rows split by dashed rules; the word green (`ok`), 800; the bulb and the
  speak button keep their 48 px tap areas and draw a 32 px round of the page colour.
- **Forms table** (every place it shows): rows split by 2 px dashed rules (the Perfekt row by a solid one), persons
  14 px 700 muted, forms 21 px 800, the irregular part and the struck letters green (`ok`, was the accent). A form
  has 19 px above it (was 17) for the struck letters at the larger size.
- **Dots** peach on `--dash`, all sage (`ok`) once learned; 8 px in the list. **Frequency bar** peach on surface 2.
  The German word of `WordHead` is 800 everywhere.
- **Words**: the filter track is the surface colour on the page; the list is one surface card (26 px) whose rows are
  split by dashed rules drawn on the row, so a swiped row takes its rule along; the word 17 px 800. The swipe keeps its
  colours (sage "Уже знаю", danger "Учить заново").
- **Sets**: group rows split by dashed rules, the order number a pill; messages flat (green-ish or red-ish fill, no
  border); the link field and its button wrap under each other on a narrow screen. Set cards stay plain cards (the
  title next to its switch; a folder tab would cut a long title).
- **Statistics**: the level columns take the level colours (`--lv0` … `--lv5`) on a surface-2 track with a round top;
  calendar squares 4 px round. The ramps are batch A's tokens.
- **Settings**: switch rows and the review target split by dashed rules. **Drills**: as batch A left it.
- **Welcome**: its title on a band of the header colour, the close button in the back pill's colour. **Peek**: no
  coloured top edge, 26 px corners, the soft shadow, dashed rules between words. **Toast** and **update banner**:
  rounder, the banner with the soft shadow and no border. The toast stays ink: no toast is red, as no code is marked an
  error.

**Batch B: the run (the exercise screen, every exercise type, the feedback sheet, the done screen).**

- **Top row**: a 48 px surface disc with the cross, the day's track (10 px, peach on surface 2) and one count pill
  "12 упр. · 3 выучено" from home's short units; `run.progress`, the full line, is read out instead (`.vh`).
- **The prompt** is `.prompt` (`base.css`): a folder card, its square corner under the tab, the tab in `--lvc`,
  which `Exercise.svelte` sets from the badge (`--lv<n>` of the level's number; surface 2 for the article exercise
  and a drill). The card has no band of that colour along its top (there was a 6 px one; the owner had it removed),
  so the level tab has no fillet (`--tab-f: 0px`): a plain tab, round on top, on the card's square corner. The badge
  (`.ex-badges .badge.lv`, as the browser test reads it) is the tab; "Уже знаю" stays at the row's right end as a
  small surface pill with the sage check, so a long level name beside it wraps to two lines in the tab rather than
  being cut. The mockup's 5a tab is sage; by 22.2 it takes level 5's colour. The blob is a circle of surface 2 mixed
  55 % into the surface, lighter than surface 2 as in the mockup. Each exercise puts its title, gloss or sentence in
  the card; the persons of a sitting and "du ___ (sein)" too (the typed form's moved there from its form); a verb's
  sentence and a sentence card's blanks keep their fields inside the card.
- **Type**: titles 13 px 800 capitals; the gloss 800 `min(30px, 8vw)`; a gloss with a word of 15 letters or more
  gets `min(24px, 6.4vw)` (`layout.glossClass` " long-word": "достопримечательность" broke inside the word at 30 px);
  a long gloss 22 px as before. The card of level 0 writes its word in 800.
- **Answers** are flat (no shadow, no border): choices, articles, keys, tiles and the order's words are surface pills
  or rounded keys in 800; the picked article sage; empty letter boxes and word slots a dashed outline, filled ones
  surface; the typed field a 60 px pill, its focus a sage ring; "Не знаю" / "Проверить" and the bottom bar's buttons
  56 px pills on the page colour (the bar lost its blur and rule).
- **Marks**: right `ok` on `ok-soft`, wrong `bad` on `bad-soft`, each with a shape: a check or a cross after the text
  of a choice, an article, a person's chip, a drill's typed form and its gap (`--ic-ok`, `--ic-bad`: inline SVG masks
  in `base.css`, no request); a wrong letter is struck through; a word in the wrong place has a cross; right boxes
  and words only the fill (the sheet says the verdict). Highlights are green: a filled gap, the example's word.
- **Notes** (`.fb-note`) are the info chip everywhere: warn on warn-soft, under an answer, on the sheet, on the done
  screen.
- **Sheet**: `.sheet.fbsheet` no longer scrolls itself (its verdict tab stands out above it); its body does, with
  "Дальше" (and "Отложить на час") sticky at the bottom as before. The verdict tab is a surface tab on the top-left
  with a round `ok-soft`/`bad-soft` disc holding the check or cross; the sheet's top-right corner is round, the soft
  shadow a drop shadow over tab and sheet. The comparison and the example sit in page-coloured boxes; "Правильно"
  is `ok`, "Ваш ответ" struck through in `bad`; the word 28 px 800. The shared parts (`WordHead`, `Example`,
  `FormsTable`, `PresentOf`) are not changed; the sheet restyles them from outside, so the word card's batch keeps them.
- **Done**: a plain card (no title to make a tab of) with a 64 px `ok-soft` disc, the title 28 px; the ways on are
  full-width 56 px pills.
- **Contrast**: no token moved; the audit passes in both themes. 320 px: nothing sticks out with "Sehenswürdigkeit",
  "Auf Wiederhören" and "siebenundzwanzigst" at every step, before and after the sheet.

**Fixes after the first use** (the owner's comments of 2026-12-11, on the phone):

- **The band under the status bar.** No CSS left a gap: the band already starts at the top of the page with its content
  padded by the safe area. What showed the page colour was what is behind the page: the theme colour (the installed
  app's status bar) and the html background (what a pull past the top shows) were the page colour. Now, while a band
  is at the top of the screen, both take the header colour (`html.band-top`, `src/ui/actions/topColour.ts`, after every
  change, scroll, resize and change of the system's scheme, from the theme's computed tokens); otherwise (the run, the
  band scrolled away, the end of a page pulled up) the page colour. The body paints the page colour itself. The status
  bar style stays `default`: `black-translucent` writes the status bar white, unreadable on the light peach band.
- **The status bar on the phone** stayed the page colour, and a pull still bounced: the installed app on iOS keeps
  the theme colour it starts with and ignores the script's, and it bounces the root scroller. The static theme colour
  (index.html's metas, the manifest's `theme_color`) is now the header colour, light and dark, so the run's screens show
  it above the page too; `html` has `overscroll-behavior-y: none` as well as the body.
- **"Show more"** of Words is the list card's last row (`.wmore`, after a dashed rule), no longer a pill under it;
  `data-act="words-more"` as before.
- **The tab bar** sits lower: `--tabbar-bottom` is `max(8px, safe area − 20px)` (with the iPhone's 34 px: 14 px, just
  above the home indicator; was 16 px + the safe area). `--tabbar` (the bar's room: that, 64 px and the raised disc's
  26 px) keeps the view's bottom padding and the toast in step.
- **Folder tabs** are one shape with their card: every tab (`.folder`, `.group`, the forms table's, the prompt's
  level tab, the sheet's verdict) is drawn by one rule of `base.css` with a 12 px fillet (an inverse radius; none on
  the prompt's level tab) where its free side meets the card's top edge, 1 px down into the card. A `.group`'s
  corner under its tab was round: `.group`'s own `border-radius` came after the folder's square corner; the square
  corner now comes after it.
- **The verdict tab** of the sheet has no round icon any more (it looked like a close button and did nothing); the
  verdict word keeps its `ok` or `bad` colour.
- **The speak buttons**: every one (the word page's disc, an example's, the card's, the sheet's) is wired as before
  the redesign and reaches the voice in the browser test (a stand-in voice; each button tapped at its centre, so a
  part drawn over it would fail). On the phone nothing in the page stops a tap; the speech port now cancels only what
  is being said and resumes a paused queue, as iOS can lose an utterance after a `cancel()` with nothing to cancel or
  keep the queue paused after the background. The phone's silent switch mutes speech synthesis on iOS.

## 23. Speaking: A1 exam cards checked by an AI

A section of its own for part 2 of the Goethe A1 speaking exam ("Sprechen Teil 2"). A card shows a topic and a
word. On one card the learner asks a question with the word; the AI checks it and answers it. On the next card the AI
asks and the learner answers; the AI checks the answer. Explanations are in Russian.

It is independent of learning: no queue, no levels, no FSRS, nothing in Home's numbers or the Statistics tab.

### 23.1 Goals and limits

- Correct means **grammatically correct**. A sentence without grammar mistakes is right even when it could sound
  better. What would sound better in the exam ("Sie" to a stranger, "gerne") is an **exam tip**, shown apart, and
  never makes an answer wrong. The AI never rewrites a right sentence into its own style.
- Only grammar is a mistake, never word choice or content (a foreign word like "Coworking" is fine). The learner's
  **question** must contain the card's word (any form); an **answer** need not, any answer that fits the question is right.
- The AI's own German (its questions, answers and examples) uses only the most common A1 words (Goethe A1
  Wortliste), the simple present, and is short; it comes with the Russian meaning of its words (`gl`, 23.8).
- One provider today, Groq; more later without new code in the screens. $0: Groq's free tier. No backend: Groq
  answers a browser call from any origin (checked 2026-12-16: preflight `access-control-allow-origin: *`).
- Few tokens: a short system prompt, JSON out, no chat history beyond the card itself, low reasoning effort.
- Not built: speech input (the phone keyboard's dictation already types German), a learning schedule for cards,
  AI translation of arbitrary words.

### 23.2 The cards

`data/speaking/cards.json`, written once from the exam's topics and the A1 word list and shipped with the build
(not a set): `{ topics: [{ id, de, ru, words: [{ w, ru }] }] }`. Every `w` is an `answer` or a `plural` of
`data/words.json` (a test checks it).

### 23.3 The screens

Not a tab: an entry of the **Drills** screen, last after the drill topics, named **Разговорная практика A1 / A1
speaking practice**, with the cards checked today under it. It is not an FSRS drill: it opens its own screen. Home's
(and the done screen's) Drills button names it last ("Артикли · Формы глаголов · Разговорная практика A1") and shows
even when no drill topic is open, as speaking is always there. While the screen is shown the tab bar marks Учить, as
for Drills.

- **Speaking practice**: its header with the way back to Drills; the topics, each with its words as chips; a word
  tapped opens its card. "Случайная карточка" opens a random one: one of the cards (topic and word) done least often
  in the history, never the card just done, so every card comes before any repeats (a cleared history starts over).
  Under the topics: the day-by-day statistics and a link to the history. Without a key: a line with a link to
  Settings instead of the cards' check.
- **A card**: topic and word on top, then the turn. The turn alternates from card to card (a counter stored with the
  history); the card shows which one it is.
  - *You ask*: "Задай вопрос со словом «Freunde»", a text field, "Проверить".
  - *It asks*: the AI's question (German, with the Russian under it), a text field, "Проверить".
  - The result: ✓ or ✗; the learner's own sentence on one line: all green when right; with grammar mistakes in
    plain ink, the words the corrected sentence changes struck through in red and its words in green right after
    them ("Meine ~~Lerhrerin~~ **Lehrerin** heißt Kate"; a missing word only green, an extra one only struck); with
    only content mistakes (a question without the card's word or no question, an answer about something else), all
    orange. Under it the translation of the corrected sentence; then, when the AI has one, "Естественнее / More
    natural": how a native speaker would say the same thing, still A1 (tappable, with its Russian), also under a right
    sentence; each mistake as
    "was → fix" with the Russian why and, only when the mistake is in a form (a case or ending, an article, a verb's
    person), a small table of that word's own forms of the mistake's kind (its cases, its persons, the article's
    forms); the exam tips, only about this sentence and only when useful (none is normal); on *You ask* "Meine
    Antwort" with its translation. Then "Следующая карточка".
  - Every German word in the AI's text is tappable and opens the same sheet as a word in an example (DESIGN 11.4).
    A word of the AI's question or answer that is in no loaded set opens the sheet with the AI's Russian meaning of it
    (`gl`), marked as the AI's translation; a word with neither says so, as today.
- **History**: newest first. Each entry: topic · word · date, the AI's question when there was one, what the learner
  wrote, the corrected version, ✓/✗; tapped, it opens the full result. Delete per entry; "Очистить всё" with Confirm.

### 23.4 Statistics

Per day only three counts, `{ n, ok }` (wrong = n − ok; the percentage is computed when shown). A card is right only
without any mistake: one with only content mistakes (orange) counts as wrong. The more natural version (23.8) is
never a mistake and never changes a count. A day shows in the
statistics only with **n ≥ 5**. The Speak screen lists the last 14 shown days: date, n, ✓, ✗, %.
Deleting history does not change the day counts; "Очистить всё" asks whether to clear the statistics too.

### 23.5 The AI layer

Screens and app logic call one function and never see a provider:

```ts
ask<T>(task: { system: string; user: string; check: (v: unknown) => T | null }, signal?): Promise<T>
```

- **Providers** are data: `{ id, title, url, models: { id, title, rpd, tpd }[], model }`, the free tier a day per
  model (Groq's limits are per model). All of them speak OpenAI's chat format (`POST <url>/chat/completions`,
  `Authorization: Bearer`), so a new one (OpenRouter, Cerebras, Mistral, Gemini's OpenAI endpoint) is one entry.
  Groq: `https://api.groq.com/openai/v1`; models, copied by hand from console.groq.com/docs/rate-limits (they may go
  stale): `openai/gpt-oss-120b` (the default) and `openai/gpt-oss-20b`, 1,000 requests and 200,000 tokens a day;
  `llama-3.3-70b-versatile`, 1,000 requests and 100,000 tokens.
- Request: `response_format: { type: "json_object" }`, `temperature: 0.2`, `reasoning_effort: "low"`,
  `max_tokens` 4000 (gpt-oss counts its reasoning in it; a cap, only what is used is spent). The answer's JSON is its
  message from the first `{` to the last `}` (fences or words around it are left out); an answer with
  `finish_reason: "length"` was cut off and fails like JSON that fails `check`.
- **Timeout** 30 s per attempt (AbortController). **Retries**: twice, after 1 s and 3 s, on a network error, a
  timeout, a 5xx, or JSON that fails `check` (also Groq's 400 `json_validate_failed`: its JSON mode found no JSON in
  the answer, so `ai.format`). No retry on 401/403 (the key), another 400, or 429 (the limit: the message says
  so, with `retry-after` when the response gives it). The learner's leaving the card aborts the call.
- **Usage**: every response's `usage.total_tokens` and the request are counted per provider and model per local
  day; Settings shows what is left of the model's free tier, "осталось ≈ 92%" (the smaller of requests and tokens
  left, rounded down), and opened "Сегодня: 20 из 1000 запросов · 15k из 200k токенов" with "Оценка: считается
  только на этом устройстве": counted on the device, so another device using the key is not seen.
- Errors are codes (i18n), never the response body, and never the key. A response that is not ok has its body read
  (best effort, in the same timeout) for the log only: the reason "400 json_validate_failed: Failed to generate
  JSON…" (`<status> <error.code or type>: <error.message>`, 300 characters) and Groq's `failed_generation` as the
  message. Never its headers.
- **Request log** (Settings → Data → "Журнал запросов ИИ" / "AI request log", its own screen): each HTTP attempt
  (a card's call and the key check) is one entry in `da1:ai:log` (outside `da1:v2:`, never in a backup), the last
  100 kept: the local time, the provider and model, the task (question, ask, answer, key), the attempt of 3, the HTTP
  status or `net`/`timeout`/`aborted`, the time it took, the tokens, `finish_reason`, the result (`ok` or the code),
  why an answer was refused (the check says where: "mistakes[1].why: not a text", "JSON.parse failed",
  "finish_reason=length…"), the learner's text and the message (4000 characters of a failed attempt, 300 of one that
  worked). Never the key: not sent to the log, and cut out of a message that repeats it. The switch "Записывать все
  запросы" (`da1:ai:logAll`, off) logs every attempt; off, only the failed ones (also one retried with success). The
  screen: the switch, the filter All / Errors only, the entries as plain monospaced text, newest first, a failed one
  red; Copy copies the text shown, Clear empties the log. An entry's text:

  ```text
  2026-12-17 01:02:03  ERROR ai.format  groq openai/gpt-oss-120b  answer  2/3  200  1834ms  tok 1520  finish=length
    reason: finish_reason=length: the answer was cut off
    learner: Mein Gesundheit ist Wunderbar!
    content: {"ok":true,"fixed":"Meine Gesundh
  ```

### 23.6 The key

- Settings → **Ключи ИИ / AI keys**: closed (the default, not stored) one line, "Groq · GPT-OSS 120B · осталось ≈
  92%" ("ключ не задан" without a key); tapped, it opens: the provider (a list, Groq only today), the model (a
  drop-down of the provider's models), the key, its check, today's usage with the note that it is an estimate.
- The key field is write-only: after Save it shows "Ключ сохранён · …4f2a" with "Заменить" and "Удалить"; the key is
  never shown again. "Проверить ключ" calls `GET <url>/models` (no tokens) and says whether the key works.
- **The vault.** Every provider's key sits in one sealed bundle, localStorage `da1:ai:vault`, outside `da1:v2:`, so it
  is never in a backup or an export, and a backup import never writes it. Not in any log, toast or error.
  `{ v: 1, method: "passphrase" | "passkey", names: [provider ids], salt: b64 16 B, iter: 600000 (passphrase only),
  cred: b64url (passkey only), iv: b64 12 B (new on every save), ct: b64 AES-256-GCM of JSON { provider: key } }`.
  The additional data is `JSON.stringify([v, method, names, iter|null, cred|null])`, so a changed name or parameter
  fails the unlock; the salt and the IV are bound by the key and GCM. The item is checked field by field; one that
  does not pass is "can't be read", and only "Reset AI keys" helps (the app never crashes on it).
- **Its key.** A passphrase: PBKDF2-HMAC-SHA-256, 600 000 rounds, the 16-byte salt → a non-extractable AES-GCM-256
  key. A passkey: its PRF output for the salt (32 bytes) → HKDF-SHA-256, info "deu-trainer ai keys v1" → the AES key.
  WebCrypto (platform/cipher.ts) and WebAuthn (platform/passkey.ts) behind data ports; data/keys.ts has the format,
  the check, memory and the hour.
- **The method** is the device's: a passkey where `PublicKeyCredential` is there, a platform authenticator with user
  verification is available and `getClientCapabilities()` (where there is one) does not say `extension:prf: false`;
  else a passphrase. One method per vault; no change of passphrase or method (a reset and a new setup do it).
- **The passkey**: `rp: { name: "Deutsch Trainer" }` without an id (the page's host), user "AI keys" with a random
  id, a discoverable credential with user verification, ES256 or RS256, PRF evaluated at create. No PRF output at
  create but PRF enabled: a second step, its own button "Подтвердить Face ID", runs the sign-in (`get`, the new
  credential only) that gives it; Safari wants a fresh tap for each WebAuthn call. No vault until it succeeds; a
  cancel leaves none, and the key typed stays in memory. PRF not enabled: no vault; the setup turns to the
  passphrase and says that a passkey "AI keys" may have been saved and can be deleted in Passwords.
- **The passphrase** form has the user "AI keys" (hidden, `autocomplete="username"`) and the passphrase twice
  (`new-password`), at least 12 characters, with one line of advice (the iPhone's suggested password, or 4–5 random
  words); the unlock asks for it as `current-password`.
- **Setup**: the first key typed in Settings waits (in memory) for the vault: "Protect with Face ID", or the
  passphrase form. Then add, replace or remove a key needs the vault unlocked; removing the last one deletes the
  vault. "Reset AI keys" (after a question) deletes the vault and the keys in memory.
- **In memory only**: the keys and the AES key, and a key typed that waits for its vault (with a passkey waiting
  for its second tap), until an hour passes without use (a pointerdown or a key, or an AI request): a timer, and a
  check when the page becomes visible and before every request and setup (a suspended page runs no timer). The real clock, not the ?debug one. A reload is locked. No "Lock now".
- **Locked**: Settings shows "Keys: Groq · locked" with the unlock; the speak screen shows the unlock (Face ID, or
  the passphrase) where the key is needed and then goes on (the AI's question comes). No key at all: the old "add
  a key in Settings" line.
- **A key from before the vault** (`da1:ai:key:<provider>`, plain text) is not used and not imported: the app start
  deletes it (for the ids of `PROVIDERS`). The owner revoked that key. A shortcut, to be removed after 2027-01-31.
- What this does not protect against, and is accepted: anyone with the unlocked device while the keys are unlocked;
  script running on the same origin while they are in memory. The vault needs WebCrypto, so a secure context
  (https or localhost): over plain http on the LAN the setup fails. The key's account is free, so the worst case is a
  used-up daily quota; the key can be revoked in the Groq console.

### 23.7 Storage and backup

`da1:v2:speak`: `{ turn: number, history: Entry[], days: { "YYYY-MM-DD": { n, ok } } }` where an Entry is
`{ id, at, topic, word, mode: "ask" | "answer", q?: { de, ru }, mine, result }` and `result` is the checked JSON of
23.8. History is capped at 300 entries, the oldest dropped. `speak` is part of the backup (format 2 gains an optional
`speak` key); the AI settings other than the key (`da1:v2:ai`: `{ provider, model }`) are settings. Usage is
`da1:ai:usage`, the keys `da1:ai:vault` (23.6); neither is backed up.

### 23.8 What the AI returns

Check of a question or an answer:

```json
{ "ok": true, "fixed": "…", "ru": "…",
  "mistakes": [{ "was": "mit Freunde", "fix": "mit Freunden", "why": "…", "kind": "grammar",
                 "table": { "head": ["Падеж", "Ihr- (мн. ч.)"], "rows": [["Nominativ", "Ihre"], ["Dativ", "Ihren"]] } }],
  "tips": [{ "ru": "…", "de": "…" }],
  "reply": { "de": "In Berlin.", "ru": "В Берлине.", "gl": { "Berlin": "Берлин" } },
  "natural": { "de": "Wie hoch ist der Preis?", "ru": "Какова цена?", "gl": { "hoch": "высокий" } } }
```

`kind` is "content" (a question without the card's word or no question, an answer about something else) or
"grammar"; it is optional, and an absent or other `kind` is grammar (entries stored before it have none). `ok` is
true exactly when `mistakes` is empty; `fixed` is the learner's sentence with the mistakes fixed and nothing
else; `reply` only on *You ask*. Each mistake's `was` and `fix` carry enough neighbouring words to be unambiguous
("für der Tisch" → "für den Tisch"), but the inline marks of 23.3 come from `fixed`, not from them. `natural`
(optional, on both checks): how a native speaker would naturally say the same thing, still A1 and short, with its
Russian and `gl`; only when it differs from `fixed` in more than punctuation or case and is really more idiomatic,
else null or absent; on *You ask* it keeps the card's word ("Wie hoch ist der Preis für den Tisch?", not "Was kostet
der Tisch?"). It is never a mistake and never a tip. A question for *It asks*:
`{ "de": "Wie fühlt sich Ihr Körper?", "ru": "…", "gl": { "fühlt": "чувствует", "Körper": "тело" } }`.
`gl` maps each word of that German as written (without punctuation) to its short Russian meaning there; trivial words
(ich, Sie, und, ist) may be left out. It is optional: a `gl` that is not an object of at most 30 texts → texts of at
most 60 characters is dropped, not a failure, and an entry stored before it has none. So is a bad `natural`. The app checks every field
(`check`), draws the text itself (no HTML from the AI), and drops a table that is not rectangular.

### 23.9 As built

Built on branch `lezeroq/YOLO-speaking` as specified above; the files:

- `src/domain/ai.ts`: the providers as data (Groq only: three models with their daily limits, 23.5), the request
  body, a status as a code (`ai.key` 401/403, `ai.limit` 429, `ai.server` 5xx, `ai.bad` any other) and `errorOf` (an
  error body: a 400 `json_validate_failed` is `ai.format`, the log's reason and `failed_generation`), `retry-after` in
  seconds, reading the answer, the usage by provider, model and day, the AI settings' check. `src/domain/speak.ts`: the card types, the prompts (one short English system prompt, three tasks: the AI's
  question, the check of the learner's question with `reply`, the check of an answer), `checkedOf` (23.8's check),
  the history and the day counts, the stored part's check.
- `src/data/ai.ts`: the client over `Fetch` and two new ports in `src/data/ports.ts`, `Abort` (an
  `AbortController`) and `Delay` (a timer); `src/platform/fetch.ts` passes the request's method, headers, body and
  signal through. The key in the vault (`da1:ai:vault`, 23.6), the usage at `da1:ai:usage`, both outside `da1:v2:`.
- `src/app/ai.ts` (`ask` with the chosen provider, model and key; Settings' AI block) and `src/app/speak.ts` (the
  speak screen's pages and commands). `src/app/peek.ts` opens the sheet from a speaking card and a history entry too.
- `src/ui/screens/Speak.svelte`, `src/ui/parts/SpeakResult.svelte`, `src/ui/parts/TapText.svelte`; the AI block in
  `Settings.svelte`. The screen is the route `speak` (`#speak`), not in the tab bar: the Drills screen's last entry
  (`.drill-speak`, with `DrillsView.speak`, today's checked cards) opens it, its topics page goes back to Drills
  (first built as a fifth tab; moved there at the owner's word).
- `data/speaking/cards.json` is imported by `src/main.ts` into the bundle (`resolveJsonModule`) and handed to the app
  as `deps.cards`.
- Backup: `speak` is an optional top-level key of format 2, checked strictly (`checkBackup`: its three keys, each
  entry's fields and a result that passes `checkedOf` unchanged, each day `{ n, ok }` with `ok ≤ n`); an export
  without anything spoken has no `speak`; an import without it empties it.

Decisions the spec left open:

- `ok` is computed from `mistakes`, whatever the AI says; a right answer's `fixed` is the learner's own sentence (the
  AI may not restyle it even by a comma). A broken mistake or a missing `fixed`, `ru`, `mistakes` (or `reply` on
  *You ask*) refuses the whole answer, which is retried as `ai.format`; a bad tip or table is only dropped.
- Everything explained is Russian: the prompts say so per field ("why", tips' "ru", each translation; a German
  grammar term only in parentheses) and the JSON templates carry Russian placeholders, which the model copies; tips
  are never about punctuation or capitals. The AI's fresh check (`freshChecked`, not `checkedOf`, so stored entries and
  backups still pass unchanged) drops a tip without a Cyrillic letter and a table of fewer than 2 columns (seen: a
  one-column "Wort | Büro" for a word choice); a German "why" is kept, as a retry costs tokens.
- Tables and tips only where they help (seen with gpt-oss-120b: a one-row "Падеж | Nominativ | Akkusativ | …" table and
  tips unrelated to the sentence): the prompt allows a table only for a mistake in a form (case or ending, also of a
  possessive or adjective; article; verb person), of the kind of that mistake and showing the learner's word's own
  forms (first column the case or person, 2+ columns, ≤ 4 rows, with an example), never for word order or a missing
  word; tips only about this sentence, never generic, never one it already follows, an empty list preferred.
- The AI's words in no set (seen: "fühlt" on "Gesundheit / Körper" said "not in your sets"): the question task and
  the ask check's `reply` return `gl` (`glossOf` in `speak.ts`, optional in `deRuOf`, so in `checkedOf`, a stored
  entry's `q` and `result.reply`, and the backup). `TapText` takes the text's `gl` (only the AI's question, its
  "Meine Antwort" and the natural version; the corrected sentence, the fixes and the tips' examples have none) and
  passes it in the tap's `At`; `peek.open` uses it only when no loaded word matches (the token as tapped, then lower
  case), as a `PeekView.gloss` the sheet draws as the word, its meaning and "перевод ИИ · слова нет в ваших
  наборах"; `knows` counts a glossed word as tappable.
- The learner's sentence with the fixes inline (replacing the earlier "Ты написал(а): …" line and the corrected
  sentence under it): `markMine` in `speak.ts` (pure, unit-tested) splits it into its own text and `{ was, fix }`
  pairs from `diffMine`, a word diff of the sentence against `fixed` (the longest common subsequence of the words,
  compared in lower case and without punctuation, which are never mistakes). Each run of changed words between two
  kept ones is one pair: the learner's words as written, struck, then `fixed`'s words; a missing word is a pair with
  an empty `was` after the kept word before it (before its punctuation), an extra word one with an empty `fix`.
  Unchanged words keep the learner's spelling and punctuation. First each mistake's `was` was searched in the
  sentence, which struck the wrong word (seen: "Was ist der Preis für der Tisch" with `was` "der" struck the first
  "der"); `fixed` is always there (`checkedOf`), so no fallback line is needed. With grammar mistakes but no change
  in the diff the sentence is plain ink. The `mistakes` list only explains below. Struck words are red and struck
  through (colour is not the only sign); the fixes and the plain words stay tappable. Orange is the `--warn` token of
  the `fb.article` note. The day counts are unchanged.
- The more natural version (owner: "Wie hoch ist der Preis?" is more native and still A1): `natural` in `Checked`
  (last, after `reply`, so a stored entry keeps its key order through `checkedOf`), a `DeRu` checked by `deRuOf`
  and dropped when bad; `freshChecked` also drops one that equals `fixed` but for case and punctuation. The result
  shows it under the translation in a small block "Естественнее" with its words tappable through its `gl`; the
  history's full result shows it too. The tips rule tells the AI never to repeat it as a tip.
- The request log: `LogEntry`, `logOf`, `addLog`, `logEntryText`, `logShown`, `logText` in `domain/ai.ts` (pure,
  tested); `data/ai.ts` writes an entry per attempt from what the attempt found (`Trace`: the status, the answer read
  by `readAnswer`, which also gives the reason a check refused it: the checks take an optional `why`). `AiTask` names
  its `kind` and the learner's text for it. The screen is the tab `ailog` (Settings stays lit in the tab bar); its
  filter is in `AppState.aiLogErrors` (not stored), the switch in KeyValue next to the log. Copy uses
  `navigator.clipboard` in ui.
- Settings' AI block (named "Ключи ИИ"): `leftPercent` in `domain/ai.ts` (pure, tested: the smaller of requests and
  tokens left, rounded down, clamped to 0–100); the usage is stored under `usageKey(provider, model)` in
  `da1:ai:usage`, and an entry of the earlier per-provider shape is simply never read (usage is not backed up). A
  stored model not in the provider's list is its default (`aiSettingsOf`, `modelOf`); `setModel` takes only a listed
  one. The block's open state is the screen's own, not stored.
- The AI settings (`da1:v2:ai`) are a stored part, not in the backup: a backup moves the progress, and the provider
  and model are worth nothing without the key, which never travels. The progress reset leaves speaking alone.
- The turn counter passes on only when a card is checked: leaving a card does not skip a turn.
- On *It asks* the question is asked when the card opens (one call); without a key the card shows the Settings line
  and asks nothing.
- "Следующая карточка" opens a random card (not the topic's next word); random never repeats the card just done.
  The pick is `nextCard` in `speak.ts` (pure, `rng` passed in): it counts each card's entries in the history (no new
  stored state) and draws uniformly among the cards with the fewest, without the card just done (the card on the
  screen, else the history's newest) unless it is the only one. First a plain uniform draw (seen: "Körper" 3 times
  in 10 cards of 93).
- Leaving the speak screen aborts a running call and goes back to the topics; nothing is stored from an aborted
  call.
- The usage counts every answered request (any 2xx, also one whose JSON then fails the check: the tokens are spent),
  by the real local day; the day counts of 23.4 use the app's day (shiftable with `?debug`).
- A 429's `retry-after` is shown in minutes, rounded up ("можно снова через 2 мин."); without it, the plain limit
  message.
- The key is trimmed and refused when empty, longer than 300 characters or with spaces inside; Settings never shows
  more than its last four characters.
- The AI keys' vault (23.6), as built: `data/keys.ts` (format, check, AAD, memory, the hour; tested with Node's real
  WebCrypto in `tools/data/keys.test.ts`), `platform/cipher.ts` (WebCrypto, behind the `Cipher` port: data may not
  touch `crypto`) and `platform/passkey.ts` (WebAuthn, the `Passkey` port). The old plain-text keys are found by the
  provider ids (`PROVIDERS`), as KeyValue cannot list its keys. Removing the last key deletes the vault. The Face ID
  setup is its own tap ("Protect with Face ID"), and so is its second step, so every WebAuthn call runs on a fresh
  user gesture; the strings say Face ID on every device. The e2e test drives both methods in Chromium, the passkey
  through a CDP virtual authenticator on `localhost` (with PRF, without, and with the PRF output hidden at create by
  a page script, as CDP has no such option).

## 24. Today: the last seven days by skill, and a practice of the misses

Home says how the last seven days went for each skill the app checks on its own, and offers a short drill of the
recent misses of the weakest one. No AI, no network, and the schedule never moves for it.

### 24.1 What counts

A skill is a drill topic (12): `articles` and `forms`. An answer counts only where the app checked that skill
explicitly, and only a graded answer (right or wrong, not "?", not a self-mark):

| Skill      | Graded answer                                                            | Item key (stable)        |
| ---------- | ------------------------------------------------------------------------ | ------------------------ |
| `articles` | a drill's article exercise (`artAnswer`, `X.judgeArticle`)               | the noun's progress key  |
| `articles` | the article picked at levels 3, 4 and 5a, learn or RANDOM (`articleRight`) | the noun's progress key  |
| `forms`    | a drill's form (`ft`, `F.judgeSlot`)                                     | `<progress key>\|<slot>` |
| `forms`    | a slot of a sitting (`fc`, `ft`) in learn or RANDOM                      | `<progress key>\|<slot>` |

Not counted: "?" and "don't know", "I know this" and the other marks, the level-0 card, mode `try`, the speaking
practice (the AI's judgment), step 7's sentences (`fs`) and a whole word or sentence. The plural is never tested on
its own, so it is no skill. The article picked counts as it was picked, also when `forgiveArticle` (20) made the
answer right.

- **First answers.** A day counts the first graded answer of an item in a run (`n`, and `ok` when right). A retry in
  the same run (a drill's wrong item coming back, a sitting's slot again) counts nothing more, so the accuracy is
  that of first answers. Double taps are already stopped by the open sheet.
- **Latest answer.** Every graded answer, a retry's too, is the item's latest answer. A latest answer that was wrong
  makes the item a miss; a later right answer takes it out.
- **The window.** Today and the six local days before it (`WINDOW`). Accuracy = the window's sum of `ok` over its sum
  of `n` (never an average of days), in whole per cent.

### 24.2 Home

Under the header, one line: "К повторению: 24 слова" (the queue's due words), or "На сегодня повторений нет". No
time estimate: the app does not measure a review's time (only a day's), so it gives counts.

After "learn" (which stays the one filled button) a card "За 7 дней" with at most three rows, a skill each: its name
and "17 из 25 · 68%" (tabular numerals), a thin bar of the accuracy. A row shows only with at least 10 first answers
of at least 3 different words in the window (`ROW_MIN`, `ROW_WORDS`); below that the statistics show the counts
alone, and Home nothing. Never "0%" for no answers. Tapping a row opens the statistics at that skill.

Under the rows, the practice: "Повторить артикли / Недавние ошибки: 6 / [Потренироваться →]", for the skill with the
lowest accuracy among the rows that has at least 3 misses (`PRACTICE_MIN`); a tie takes the first in registry order.
The misses are that topic's items (enabled sets, learned words, as the drills take them) last answered wrong in the
window; the practice takes the 10 most recent (`PRACTICE_MAX`) and says how many. Then "Вся статистика →".

Home is drawn at set moments (`drawn.svelte.ts`: a tap, a key, the foreground); the window moves with the day at the
next of them, as every number on Home.

### 24.3 The practice

The button starts a drill of the topic over exactly those items (`flow.beginDrill(topic, keys)`): the same exercise,
grading, pause, sheet and retry (12.2, 12.3), the item records and the day's numbers as any drill, never `learn`. An
item is asked until it is answered right; then the run ends with a summary instead of the done screen: "С первого
раза" and "Исправлено при повторе", "Ещё раунд" (the same items again; its answers move only each item's latest
answer, as the round before counted them in the day already) and "На главную". Closing goes back to where
it started, Home. Since every item ends answered right, Home does not offer the same batch again that day; a new miss
brings a practice back.

### 24.4 Statistics

A group "За 7 дней" after today's numbers: per skill with an answer in the window, its name with "17 из 25 · 68%"
(or "4 из 6" below the thresholds), and its misses, the most recent first: the noun with its article and gloss, or
the person and form with the verb.

### 24.5 Storage

A new stored part `skills` (`da1:v2:skills`), optional in the backup, stored as it is held (no short keys):

```
skills: { <topic id>: { days: { "YYYY-MM-DD": { n, ok } }, last: { <item key>: { d, t, x } } } }
```

`n ≥ 1`, `ok ≤ n`; `d` the day, `t` the time (ms), `x` 1 when wrong. Both maps keep 14 days (`KEEP_DAYS`): older
entries go when an answer is noted, so the part is bounded (at most 14 days and the items answered in them). It is
separate from `learn` and `drills`, cannot be derived from them (a drill record is cumulative and `days` has no
split by skill), and holds no answer text. Export writes it when it is not empty, import takes it (absent: none),
reset clears it. `checkBackup` checks it strictly: topic ids as the drills', exact keys, day keys, counts, item keys
as the drills' (`itemKeyOk`, `topicIdOk` in `skills.ts`). The store's lenient reader drops what that check refuses, so
an export always imports.

### 24.6 As built

- `src/domain/skills.ts` (pure): `note` (one graded answer, prune), `weekOf` (a topic over the window: attempts,
  correct, words, pct or null, missed items), `todayOf` (Home's rows and practice), `skillsOf` (the lenient reader of
  the stored part) and the checks `skillDayOk`, `skillLastOk` for `checkBackup`. `Topic.wordOf(key)` in
  `drills.ts` gives an item's word (the distinct words); `articleItem`, `slotItem` give the item of a learn answer.
- `src/app/flow.ts`: `skill()` notes an answer, `RunState.seen` holds the run's items already counted; `record`
  takes `articleOk` from `answers.ts` (`answerWithArticle`), `recordSlot` notes each slot with a form given, and
  `drillAnswer` each graded drill answer. `beginDrill(topic, keys)` starts a practice (`drill.practice`: the keys
  answered right, and wrong at least once); `drillAdvance` asks the ones not right yet and then sets `done`.
- `src/app/run.ts`: `practice()` (home, no run) and `practiceAgain()` (the summary); `RunView.practice` the summary;
  the done screen's commands do nothing on it. `src/app/home.ts`: `HomeView.skills`; `statistics.ts`:
  `StatsView.skills`.
- ui: `Home.svelte` (the due line, the card), `Stats.svelte` (the group), `Done.svelte` (the summary); the strings
  `today.*` and `practice.*`, `today.practice.<topic id>` built from the topic (`BUILT`).
- Tests: `tools/domain/skills.test.ts` (17 of 25 = 68% with 6 misses, retries unchanged; 1/1 + 9/19 = 10/20 and 9/19
  once the first day leaves the window, across the clock change of 2026-10-25; thresholds; ties; 90 days bounded;
  the lenient reader), `tools/app/skills.test.ts` (which answers count, a double tap and a retry, a set switched off,
  the practice to its summary with `learn` unchanged), `tools/data/store.test.ts` and `backup.test.ts` (round trip,
  reset, strict check), `tools/e2e.mjs` (populated, empty and sparse Home at 375 px light and dark, 320 px; a row to
  the statistics; the practice to its summary).
