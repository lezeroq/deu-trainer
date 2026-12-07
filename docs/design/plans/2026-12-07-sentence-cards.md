# Sentence cards Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A word with `pos: "sentence"` is learned as a whole sentence on its own path of six levels (card, choice
of the translation, word order, blanks, first-letter hints, the whole sentence), and the owner's 20 "Wichtige
Ausdrücke" go into his lessons set as such cards.

**Architecture:** A fourth track `sentence` in the engine's `TRACKS`, five new exercise ids built and judged in
`exercises.ts` with one pure spelling check, a track by `pos` in the catalog, one Svelte component per new exercise,
and the sentence shown wherever a word is shown. Data last, once the app and the lessons tools accept it.

**Tech Stack:** Svelte 5 runes, strict TypeScript, Vite; Node's test runner through the `.ts` hook; Python 3 tools.

**Spec:** `docs/design/DESIGN.md` section 15 (and sections 5, 6, 14 for what a sentence shares with a word).

## Global Constraints

- The levels a learner sees stay 0–5 in six buckets; a sentence's step `s` is its level (`levelOf("sentence", s)`
  = `{ label: String(s), bucket: s }`). No change to the home screen, the statistics or the word list's level
  display.
- The stored progress shape (`learn`, `days`, `settings`, `drills`) and the backup format 2 do not change. A
  sentence's state is a word's state; at step 5 `p` is 0 or 1 (right answers, one needed).
- Only `pos === "sentence"` makes a sentence card: never a set id, group or word id (AGENTS.md "Word sets are data").
- Spelling check (DESIGN 15.3): lower case; `ä→ae ö→oe ü→ue ß→ss`; punctuation `. , ! ? ; : " « » ( )` and dashes
  removed; spaces collapsed; same number of words in the same order; per word an edit distance (Damerau, adjacent
  swap = 1) 0 when the right word has ≤ 3 letters, ≤ 1 for 4–5 letters (after normalising), ≤ 2 when longer (owner,
  2026-12-07: short words exact).
- Level 3 blanks: 1 for ≤ 4 words, else 2; among words of ≥ 3 letters (any word when fewer qualify).
- Level 1 options: the right `ru` plus up to two `ru` of other sentence cards of the enabled sets, all different.
- Every review, RANDOM included, asks level 5 (`sw`). One right answer at step 5 completes the review stage.
- Interface text only in `src/i18n/`, Russian and English with the same keys; no explaining texts (AGENTS.md).
- No HTML from strings; Svelte escapes everything from a set file.
- Phone first: 390×844, light and dark; the longest owner sentence ("Ich möchte in meiner Wohnung übernachten.")
  must wrap, never overflow.
- Commits: `git commit --no-gpg-sign`, no trailers, nothing under `.claude/`; no push.
- Owner's speed rule: one full browser test run per task; three runs in a row only in the last code task (Task 2).

## Review Focus

1. A sentence with a comma or a question mark inside or at the end (`Kommst Du mit?`, `Ruf mich bitte an!`):
   tiles and blanks without the punctuation, the check ignoring it.
2. A capital in the middle typed lower case (`Deine`, `Dich`) and an umlaut typed as `ae`: right.
3. A sentence with a repeated word: level 2 accepts either tile in either place.
4. Only one or two sentence cards enabled: level 1 still has at least two options and never two equal ones.
5. A sentence whose stored step is beyond 5 or from another path (a word turned into a sentence by a resync):
   `fit()` brings it onto the path.

---

### Task 1: The sentence path and its exercises (domain) + the lessons tools

**Files:**
- Modify: `src/domain/engine.ts` (`Track`, `TRACKS`, `LEVELS`, `exerciseFor`, review completion, RANDOM, `fit`)
- Modify: `src/domain/exercises.ts` (`ExerciseId`, the builders and judges below)
- Modify: `src/domain/types.ts` if the `Track` type lives there
- Modify: `tools/validate_lessons.py` (+ `tools/build_lessons.py` if needed), `docs/design/LESSONS.md`
- Modify: `docs/SET_FORMAT.md` (`pos: "sentence"`)
- Test: `tools/domain/engine.test.ts`, `tools/domain/exercises.test.ts`

**Interfaces (Produces, used by Task 2):**
- `Track` gains `"sentence"`; `TRACKS.sentence = { steps: [0,1,2,3,4,5], ex: s => ["0","sc","so","sg","sh"][s], review: 5, sittings: [], drop: () => DROP_AFTER }`.
- `exerciseFor(e, rng, "sentence")` → the step's exercise, `"sw"` at step 5.
- `ExerciseId` gains `"sc" | "so" | "sg" | "sh" | "sw"`.
- `isSentence(word: { pos?: string | null }): boolean`.
- `checkSentence(typed: string, right: string): { ok: boolean; typos: number[] }` — `typos`: indexes of right words
  accepted with a typo; `ok` false on any word over its limit or a different word count.
- `sentenceWords(w: string): string[]` (the words without end punctuation, as tiles) and `sentenceEnd(w): string`.
- `buildSentenceChoice(word, others: readonly {ru: string}[], rng): { options: string[]; right: number }`.
- `buildOrder(w, rng): { tiles: string[] }` (never already in order when the sentence has ≥ 2 distinct words) and
  `orderRight(placed: readonly string[], w): boolean` (equal words interchangeable; compares with `same`).
- `pickBlanks(w, rng, avoid?: readonly number[]): number[]` (word indexes, DESIGN 15.2 level 3).
- `hintOf(w): string` → `I__ h___ e_ e____.` (first letter kept, each further letter `_`, punctuation kept).

- [ ] **Step 1:** Write failing tests: the path (steps up and down, drop after 2 wrong, one right at 5 learns and
  rests, a review asks `sw`, RANDOM asks `sw`, `levelOf`, `fit` of a step 7 state); `checkSentence` (exact, case,
  `ae` for `ä`, punctuation missing, 1 typo in a 5-letter word ok, 2 not; 2 typos in a 6-letter word ok, 3 not; a
  swap of neighbours = 1; a missing word, an extra word, swapped words → not ok, `typos` indexes); `buildOrder` never
  in order, `orderRight` with a repeated word; `pickBlanks` counts and lengths; `hintOf` on `Kommst Du mit?`;
  `buildSentenceChoice` with 0, 1 and 5 others, no duplicates.
- [ ] **Step 2:** Run `make test`: the new tests fail.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** `tools/validate_lessons.py`: a word with `pos: "sentence"` needs no examples file, `w` ends with
  `.`, `!` or `?`, `ru` is Cyrillic; it is not a verb. Note it in LESSONS.md. SET_FORMAT.md: one row and a short
  section with the example of DESIGN 15.1.
- [ ] **Step 5:** `make check` and `make simulate` (no change expected: no built-in sentences) pass.
- [ ] **Step 6:** Commit.

### Task 2: Sentence cards in the app (catalog, run, screens, e2e)

**Files:**
- Modify: `src/app/catalog.ts` (`track(id)` → `"sentence"` by `isSentence`), `src/app/exercise.ts`
  (`buildExercise` for the five ids; level 1's others = enabled sentence cards), `src/app/run.ts` (judging through
  Task 1's functions; a pass with typos is right and carries `typos` to the sheet), `src/app/feedback.ts`,
  `src/app/words.ts` / `peek.ts` where a sentence needs no examples or forms
- Create: `src/ui/exercises/SentenceChoice.svelte`, `SentenceOrder.svelte`, `SentenceBlanks.svelte`,
  `SentenceTyping.svelte` (`sh` with the hint line, `sw` without)
- Modify: `src/ui/exercises/Card.svelte`, `src/ui/parts/FeedbackSheet.svelte` (typo words marked), the word list
  and word card screens (a sentence wraps; no examples, forms or article)
- Modify: `src/i18n/ru.ts`, `src/i18n/en.ts` (instruction lines of the new exercises, as the existing ones are)
- Modify: `tools/e2e.mjs` (+ a fixture set with three sentences, or the test's existing added-set path), the
  `?debug` helpers if `setLevel` needs the new track
- Test: `tools/app/*.test.ts` for the run of a sentence; `tools/ui/*.test.ts` for any new pure ui helper

**Interfaces:** Consumes everything Task 1 produces. Produces nothing for Task 3 except the app accepting the data.

- [ ] **Step 1:** App-layer tests: a sentence card goes 0 → 5 with right answers; a wrong review drops to 4; the sheet
  gets `typos`; level 1 options from the enabled sentence cards only.
- [ ] **Step 2:** Implement catalog, exercise, run, feedback.
- [ ] **Step 3:** The four components, the card, the sheet, the list and the word card. Keyboard as the existing
  exercises (Enter checks; tiles by click/tap; number keys for level 1 as for level 1 of a word).
- [ ] **Step 4:** e2e: each level of a sentence via `da1.setLevel`, a right answer, a right answer with a typo (sheet
  marks it), a wrong answer; the word list and card with the longest sentence; light and dark; the accessibility
  audit passes. Look at the screenshots at 390×844.
- [ ] **Step 5:** `make check`; `make e2e` three times in a row, all clean.
- [ ] **Step 6:** Update AGENTS.md (layout rows for the new components; the track rule next to "Verbs with forms")
  and DESIGN 15 "As built" (15.5) with what was built.
- [ ] **Step 7:** Commit.

### Task 3: The owner's 20 sentences in the lessons set (data)

**Files:**
- Modify: `data/lessons/artsiom-a1-lessons/words.json`, `sets/artsiom-a1-lessons.json` (built)

- [ ] **Step 1:** Add the group `{ "id": "ausdruecke-1", "title": { "ru": "Важные предложения", "en": "Important
  sentences" }, "order": 6 }`.
- [ ] **Step 2:** Add the 20 sentences of section 5 of
  `data/lessons/artsiom-a1-lessons/incoming/2026-12-07-wichtiger-wortschatz.txt` in list order: `w` = the German
  exactly as the owner wrote it (capital `Du`/`Dich`/`Deine` kept), `ru` = his translation exactly, `pos:
  "sentence"`, `group: "ausdruecke-1"`, `id` = the German in lower case, words joined by `-`, punctuation dropped,
  umlauts kept (`wie-geht-es-dir`).
- [ ] **Step 3:** `python3 tools/build_lessons.py`, `make check-sets`, `make check` pass.
- [ ] **Step 4:** Commit.
