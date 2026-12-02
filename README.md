# Deutsch Trainer

Deutsch Trainer (repository `deu-trainer`) is an offline phone app (PWA) for learning German A1 vocabulary, for
Russian speakers. No backend and no account: all progress stays on the device. Served at
`https://artsiomkaval.com/deu-trainer/`.

- 1,973 words in two built-in sets: **A1**, 938 words (on by default), and **A1+**, 1,035 more words (off by
  default).
  More sets can be added in the app from a file or a link (for example a file on GitHub, or one in `sets/` next
  to the app), each with groups that can be switched on and off and whose order numbers decide what is learned
  first. The format is in `docs/SET_FORMAT.md`; DESIGN section 10 has the details.
- Every word has a Russian translation and example sentences with Russian translations; nouns come with article,
  plural and feminine form.
- Seven exercise levels: card, choice of two, vowels, letter tiles, letter tiles with extra letters, the word in
  a sentence gap, and recall from the gloss. Then reviews at rests that grow with every right review (FSRS, up to
  180 days), a RANDOM mode, statistics with a GitHub-style calendar.
- Verbs with forms: every built-in verb (and any word with its present tense in the set file, `conj`) shows a
  table of its forms (endings set apart, irregular spellings highlighted) and gets exercises on its irregular
  forms, ending with the form typed into an example sentence (DESIGN section 11).
- Every word of an example sentence can be tapped: a sheet shows that word's card and closes back to where you
  were.
- A light-bulb hint shows the Russian translation of an example sentence.
- Russian (default) and English interface, light and dark theme, German speech when the browser has a voice.

## Data

- `data/words.json` is the word list, maintained by hand: ids (`w0001` …, never renumbered: progress is stored
  under them), the word as typed, part of speech, the built-in set it belongs to (`set`), article, plural,
  feminine form, frequency and learning rank. `tools/validate_words.py` checks it.
- Translations (`data/glosses.json`), forms (`data/forms.json`, written by `tools/content_forms.py`), the
  present tense of the verbs (`data/conj.json`), example sentences (`data/examples/`) and their translations
  (`data/translations/`) were written for this app. Every sentence uses only words of the list (any of their
  forms), a few names and numbers; `tools/validate_examples.py` enforces it.
- Frequencies: `zipf` is the Zipf frequency of the word in general German from
  [wordfreq](https://github.com/rspeer/wordfreq) (best of its forms), `freq` = zipf / 7.5, `difficulty` a
  spelling heuristic (length, umlauts, several words, noun plural), `rank` the learning order by `freq -
0.2 * difficulty`. The numbers were computed once; the tools that computed them are not part of this
  repository. wordfreq's data is licensed under CC BY-SA 4.0 (wordfreq by Robyn Speer and contributors,
  https://github.com/rspeer/wordfreq); the frequency numbers in `data/words.json` and the frequency bars of the
  app are derived from it.

## Licence

- Code (everything that is not content, below): MIT, see `LICENSE`.
- Content: everything under `data/` and `sets/` and the data files the build makes from them (the word sets in
  `dist/deu-trainer/data/`): CC BY-SA 4.0, see `LICENSE-DATA`. The bare list of German words may be reused
  freely; the translations, example sentences and their translations need the credit line
  "Artsiom Kaval, https://github.com/lezeroq/deu-trainer".
- The frequency values derive from wordfreq, whose data is CC BY-SA 4.0 (wordfreq by Robyn Speer and
  contributors, https://github.com/rspeer/wordfreq); share-alike applies to them as to the rest of the content.
- The review schedule (`app/js/fsrs.js`) is a port of the formulas of FSRS 6 from py-fsrs,
  https://github.com/open-spaced-repetition/py-fsrs, Copyright (c) 2022 Open Spaced Repetition, MIT License; the
  licence's full copyright and permission notice is in the header of `app/js/fsrs.js`.

## Build and run

You need GNU make 4.3+, Python 3.11+ (standard library only) and Node 22+; `uv` and Google Chrome only for
linting and the end-to-end test.

```sh
make setup      # once: npm ci + uv sync (linters, formatters, e2e driver)
make            # build dist/deu-trainer/ from app/ and data/
make serve      # http://127.0.0.1:8789/deu-trainer/   (add ?debug for the test helpers)
make check      # lint (black, isort, pyright, eslint, prettier), unit tests, data validators
make e2e        # click through every screen in headless Chrome; screenshots in build/e2e/
make simulate   # play a virtual learner against the engine and print the queue numbers
make check-sets # check your own sets in sets/ with the app's set check
make deploy-dry-run  # build into build/deploy/site/ and run wrangler deploy --dry-run (no token needed)
make deploy     # build and upload to Cloudflare (needs the settings and the token)
```

The deploy settings come from the environment (`CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, `DEPLOY_HOST`) or
from an env file outside the repository (`tools/deploy/deploy.sh`); a push to `main` deploys through
`.github/workflows/deploy.yml`. The route `<host>/deu-trainer*` is made once by hand in the Cloudflare dashboard.
A push that changes only `sets/` or `data/lessons/` is checked but not deployed: the app gets the lessons set
from GitHub with Resync, and the copy under `/deu-trainer/sets/` on the site is only as new as the last deploy.

The build works with whatever content exists: `data/glosses.json`, `data/forms.json`, `data/conj.json`,
`data/examples/*.json` and `data/translations/*.json` may be missing, partial or half-written; a word then ships
without what is missing (a word without a gloss shows its German word).

## Updating from the version before publication

- Progress moves with a backup: export it in the old app (Settings → save progress) and load it in the new one.
  The import converts it once: built-in verbs that were learned or in their review stage continue on the review
  step of their new forms path, and the progress of the 60 words that moved from A1+ to A1 moves with them.
  Progress already stored on a device is converted the same way the first time the new version opens there.
- Added sets are kept in the browser under the new app's own database, so they do not appear by themselves in
  a new copy of the app (a new address or the renamed one); the backup carries them: export in the old app,
  import in the new one.

## How learning works

Every word climbs levels 0–4 (one exercise each, back after 8–14 exercises), then the review stage: the gap
sentence (5) and recall (5a). Both passed: the word is learned. Two wrong answers at a level move it one level
down. New words arrive ten at a time, most frequent first, whenever the young part of the queue runs low. The
rules are in `app/js/engine.js` and DESIGN section 6.

The rests between reviews follow FSRS 6 with its default parameters (`app/js/fsrs.js`, DESIGN section 14): a
learned word has a stability (`st`, the days after which the chance to recall it is 90 %) and a difficulty
(`df`), and it rests until that chance falls to the target, 95 % by default (93 % and 90 % in Settings). A
review is one exercise, 5 or 5a (a verb: one sentence). Right: the stability grows, more when the review came
late; wrong: it shrinks, the word stays in the queue until it is right and then rests the shorter rest. Rests at
95 % when every review is right: 1, 3, 8, 19, 43, 89, 175 days; 1, 2, 4, 8, 16, 30, 53 after a word that had
wrong answers while it was learned; 3, 9, 23, 54, 117, 180 after "Уже знаю" (or "я это знаю" on the word card,
with an undo in the toast). Rests of 3 days and more are spread by a day or more, the longest rest is 180 days,
and a word resting 21 days or more counts as mastered. Progress from before keeps its days and gets its state
when first read (DESIGN 14.5).

A verb with forms has levels 0–4 for the infinitive (card with the table, choice, vowels, letters, typed), then
1a and 4a for the forms that differ from the regular pattern (chosen and typed, one sitting over those persons
each; a regular verb skips them), and level 5: the form typed into an example sentence until it was right once
times. A sitting is passed when every person asked is right; three mistakes on one of these levels move the word
one level back. A review of such a verb is one sentence (DESIGN section 11.2).

Drills ("Тренировка", DESIGN section 12) practise one topic over learned words, outside the schedule. They show
up on the home screen once a topic has 5 items, and on the done-for-today screen. Two topics: articles (every
learned noun with an article, asked with the article exercise) and verb forms (every person of every learned
verb with forms, typed as on level 4a, an irregular person three times as often). A miss comes back after 3–6
other items until it is right; an item missed last time comes four times as often, one never asked twice. A
right answer is confirmed in place and the drill moves on by itself; a wrong one opens the feedback sheet. Drill
answers count in the day's statistics like RANDOM's but change nothing in learning; each item keeps its own record
(`drills` in the backup). The rules are in `app/js/drills.js`.

The article exercise (`art`, DESIGN section 13) asks only der / die / das of a noun; for a noun with two articles
either is right. It is no level and no part of the learning path: its answer never changes a word's progress.

## Deviations from the design

- **The review schedule (DESIGN 14)**, where the implementation fills in or differs:
  - `REVIEW_ROOM` 15 → 8 (DESIGN 14.6 left it to the simulation). With 15 the learner of 150 exercises a day
    learned every A1 word once after 86–88 days (target: 85): the reviews, all on their day, took up to half of
    a day's exercises in months 2–3. With 8 reviews wait a little while new words are left and the target is met;
    9 and 10 still miss it (86–88 days), 7 gives 66–75 days with 92–97 % of the reviews on their day after that.
    `MAX_ACTIVE` stays 31 (35 and 40 do not help: 86–89 days).
  - Simulation (`tools/simulate.mjs`, A1 only, 90 % right on the levels, target 0.95, 365 days, seeds 1–3):

    | Learner                              | Every word learned once | Reviews a day                                        | Reviews on their day                     |
    | ------------------------------------ | ----------------------- | ---------------------------------------------------- | ---------------------------------------- |
    | 150 a day (target)                   | 75, 82, 83 days (≤ 85)  | after day 180: 21.6, 20.8, 22.3 (< 30)               | after all are learned: 97.5–100 % (90 %) |
    | 450 a day (target)                   | 24, 23, 23 days (≤ 25)  | month 1: 133–135 (< 150); after day 90: 21–23 (< 40) | from day 1: 99.9–100 % (90 %)            |
    | 150 a day, `--forget 0.7` (reported) | 70, 72, 70 days         | after day 180: 38.9, 34.2, 33.6                      | after all are learned: 91.6–93.3 %       |
    | 450 a day, `--forget 0.7` (reported) | 24, 24, 24 days         | month 1: 144–147; after day 90: 33–36                | from day 1: 99.7–99.8 %                  |

    Reviews answered right at the first answer: 93–95 % (`--forget 0.7`: 90–92 %). Before (the day ladder of
    1–5 days) the 150-a-day learner learned every word after 69–71 days but its reviews came 8.8 days late on
    average and 0.2 % on their day. The other targets of DESIGN 9 hold (7.8 exercises to the first rest, queue
    median 28–29, max 36–40); a word repeats within 5 exercises 0–3 times a year with a queue of 6+ words (the
    day ladder: 0 at 150 a day, 16–20 at 450), when every queued word is still waiting for its gap.

  - `st` and `df` are stored to 4 decimals. A review with `lr` on the same day uses the long-term formulas with
    0 days (the same-day formula is not ported): a right one leaves the stability as it is.
  - RANDOM: a wrong answer keeps `iv` (the days of the last rest; DESIGN 6.4 lowered it by one), since the
    next rest comes from the stability.
  - The 14.5 conversion runs in `engine.fit` (every read of a word by the engine) and when a word wakes, before
    its due day is cleared. Its `df` follows the right reviews it assumes: 2.12 → 2.09 and 5.11 → 5.07 for an
    old "5 days" word.
- **Gradual waking of reviews (new constant `REVIEW_ROOM`, now 8).** In the design every resting word re-enters
  the queue on its day, all at once and ahead of everything else. In the simulation at 150 exercises a day this
  stalls learning after about 360 words: the reviews of every learned word every ≤ 5 days need more than the
  whole daily budget, the queue grew to 180 words and no new word arrived for 80+ days. Now due words wake,
  earliest day first, only while fewer than `REVIEW_ROOM` review-stage words are in the queue (and the queue is
  below `MAX_ACTIVE`). Reviews then come late when there are too many of them instead of blocking new words.
- **One right sentence at level 5 of a verb** (owner's decision, 2026-12-02, replacing ten). The queue
  allowance for verbs in their sentence stage (`SENTENCE_ROOM = 35`, 2026-11-30) and their turn-taking are
  removed with it: level 5 of a verb is now one exercise like the review stage of any word.
- **`MAX_ACTIVE` 40 → 31.** A batch of 10 is introduced while the queue is below `MAX_ACTIVE`, so 40 let the
  queue reach 49; 31 keeps it within the 15–40 target.
- **"Never the word just shown"** also applies when it is the only _eligible_ word: another active word is
  taken early (rule 4) instead of repeating it, unless it is the only active word.
- **Word sets (DESIGN 10)**, where the implementation goes beyond or differs from the text:
  - The set check accepts more than the format's letter so hand-written files load: unknown fields are
    ignored (the check tool warns), an example may be a plain string, `a` may be a single string, a numeric
    word id is taken as text, a group title may be `{ ru, en }` like a set title. An optional `words[].f`
    (frequency 0..1, the bar in the word list) is documented in `docs/SET_FORMAT.md`; the built-in sets carry
    it.
  - The built-in sets have one group each, id `main`, titled like the set. The word card shows the group
    only for sets with more than one group, so a built-in word does not show its set's title twice.
  - The sets that are off load after the first screen (only the enabled built-in sets load before it); the
    Sets screen shows "loading…" for them until then.
  - Importing a backup adds or replaces the added sets it contains and keeps other added sets; deleting an
    added set also forgets its switches (`settings.sets`, `settings.groupsOff`).
  - No backward compatibility: the app stores under `da1:v2:` and does not read the `da1:v1:` data of the
    previous version; format 1 backups are converted once with `tools/convert_backup.mjs` (owner's decision).

- **Verbs with forms (DESIGN 11)**, where the implementation fills in or differs from the text:
  - No new stored field: `s` goes up to 7 and, at step 7, `p` counts the right answers (the backup check takes
    the wider ranges, 0..8 and 0..10, for every word, since a word's set may not be present; 8 is the last step
    of the first version of the verb path). A stored state read on another path (a set gained or lost `conj`, a
    verb's forms changed) is fitted: a step beyond the path's last step becomes the last step, a step the path
    does not have (5 and 6 for a regular verb) the one before.
  - Verbs in progress from the first version of the path (steps 0–8, deployed for a few hours) move once per
    device to the step of the same exercise (old 2 and 3 → 2, 4 → 3, … 8 → 7; a regular verb at old 6–7 → 4);
    a marker `da1:v2:mark:formsPath2`, outside the progress and the backups, makes it happen only once. Only
    words of added sets move: the built-in sets had no verbs with forms then.
  - Built-in verbs with forms (2026-12-02): A1 has 161 of them (128 regular, 22 vowel-change, 11 others). Stored
    progress of a built-in verb from before is converted once ("Updating" above, DESIGN 10.2). Simulation (150
    a day, 90 %, A1 only, seeds 1–3, with the day ladder of 1–5 days before DESIGN 14): forms words median 7
    exercises to their first rest (p90 10), ordinary words 7.7–7.8; form-in-a-sentence exercises median 4 % of a
    day (max 9–12 %); the active queue median 31, p90 35, max 40; every A1 word learned once after 69–71 days,
    against 66–67 days for the same 938 words without verb forms (62–63 for the 878 words of the earlier core
    set).
  - Which sentence step 7 shows is computed from the stored counters, not remembered: the person moves on with
    every right answer, so the reviews of a verb walk through its persons, a person's sentences come round
    in turn, a mistake brings the next sentence of the same person, and never the sentence shown just before
    (if a person has only one sentence, the next person comes instead). A sentence whose form two persons
    share (steht: er, ihr) counts for the one with fewer sentences.
  - "Another word in the gap" (no mistake the first time, translation opened, one more try) uses the tapped-word
    lookup on the first word typed. Exercise 5 of ordinary words, which already had this kind of retry for
    synonyms, follows the same rule; there is one such retry per exercise.
  - The third mistake of a sitting step ends the sitting at once (one step back); the rest is not asked.
  - Three mistakes in a review of a forms word: one step back and learned again from there, as a word that
    drops out of its review stage (it keeps its stability and difficulty, DESIGN 14.3).
  - Stored progress of the time of ten sentences (`p` 1–9 at step 7) is fitted to one when read, not marked
    learned: its next right sentence learns it.
  - Step 4 (the infinitive typed, "as exercise 5a") keeps 5a's retry for "right word, wrong form"; in the forms
    typing and in sentences another form of the verb counts as wrong, with a note.
  - A forms word without any sentence that spells a person's form gets one typed form ("du ___ (sein)") as its
    step-7 exercise.
  - Levels (owner's rule): every word shows six levels, 0–5; a verb's forms choice is "1a" and its forms typing
    "4a", both counted under 4 on the home screen, in the statistics and in the dots. `engine.levelOf(track, s)`
    turns the internal step into the label and the bucket; counters (right sentences, mistakes, persons passed)
    are not shown.
  - Tapping words: also the words of phrases are found ("Hause" → "zu Hause"), after the words themselves; a
    marked word always leads to the sentence's own word first; the sheet lists up to six matches. Words in the
    gap sentences of ordinary words (exercise 5) are tappable too, the missing word not.
  - Vowel-change verbs (e → i, e → ie, a → ä, au → äu; DESIGN 11.3) are told apart from `conj` alone: the stem
    vowel of du and er changes by the rule, the rest is regular, and a form may differ from the rule by one more
    letter at most (nimmst, lädt). They show a tag instead of the table and drill only du (and er when it does not
    follow from du) on levels 1a and 4a.
  - Simulation with the 53 verbs of `sets/artsiom-a1-lessons.json` learned before the words of A1
    (`--set-file sets/artsiom-a1-lessons.json` for `tools/simulate.mjs`, 90 % right, seeds 1–5), exercises to the
    first rest: regular verbs (23) median 16–17 (p90 17–20); vowel-change verbs (22) median 18–19 (p90 20–22;
    before the vowel rule 21–23, p90 24–26); the other 8 (sein, haben, werden, modals, wissen) median 22–27 (p90
    34–56). All 53 verbs are learned once after 9–11 days; new words pause for up to 350–400 exercises. The
    targets of DESIGN 9 still hold: ordinary words 7.8 exercises, no repeats within 5, queue 10–40.

The full numbers are in the report of `make simulate`; the exercise count to a first rest (7.8 at 90 %
accuracy) is set by the seven exercises the design requires, not by a constant.
