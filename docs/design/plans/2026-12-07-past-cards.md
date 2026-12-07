# Past cards Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A word with `pos: "past"` is a verb's past card (Präteritum with its person table + Perfekt), learned on
its own path after the present card; the 9 verbs of the owner's second list get one each.

**Architecture:** Two tracks `past` / `pastRegular` in the engine beside `forms` / `formsRegular`, reusing the
sittings (1a/4a) and step 7 (`fs`) of verbs with forms; a Präteritum pattern in `forms.ts`; four new exercise ids
(`pc`, `pp`, `pt`, `pf`); new set fields checked by the app's set check; the card, list, sheet and word page show
the past head line and the infinitive. Data last, in parallel with the app.

**Tech Stack:** Svelte 5 runes, strict TypeScript, Vite; Node's test runner through the `.ts` hook; Python 3 tools.

**Spec:** `docs/design/DESIGN.md` section 16 (and 11 for verbs with forms, 5, 6, 14).

## Global Constraints

- Levels the learner sees stay 0–5 with 1a/4a, in six buckets; `levelOf("past", s)` equals `levelOf("forms", s)`.
- The stored progress shape and the backup format 2 do not change; a past card's state is a forms word's state.
- Only `pos === "past"` makes a past card; `of` must name a verb with `conj` in the same set (set check refuses
  otherwise). No code names a set, group or word id.
- The Perfekt of a slot = present of `aux` (`haben`: habe hast hat haben habt; `sein`: bin bist ist sind seid) +
  `pp`. A marked sentence's marks joined by a space must equal a slot's Präteritum or Perfekt.
- Präteritum pattern (DESIGN 16.3): weak (`er` ends in `-te`): `er`, `er+st`, `er`, `er+n`, `er+t`; strong: `er`,
  `er+st` (`est` after s/ß/z, both accepted), `er`, `er+en`, `er+t` (`et` after t/d). Irregular = differs.
- Interface text only in `src/i18n/` (ru and en, same keys); no explaining texts; no HTML from strings; no regex
  lookbehind (ESLint guard).
- Phone first: 390×844, light and dark; the longest head line (`buchstabierte · hat buchstabiert`) wraps cleanly.
- Commits: `git commit --no-gpg-sign`, no trailers, nothing under `.claude/` or `.superpowers/`; no push.
- Owner's speed rule: one full browser test run per task; three in a row only in Task 2.

## Review Focus

1. `sein`: `war`, `warst`, `war`, `waren`, `wart` — regular by 16.3? (yes: strong, no irregular slot) and Perfekt
   `ist gewesen`.
2. `heißen`: `du hießest` / `hießt` both accepted; the table shows `hießest`.
3. A Perfekt sentence in a question or with the helper first (`[[Bist]] du gestern [[gekommen]]?`): the capital
   helper is judged case-insensitively and the slot is found.
4. A typed Perfekt with the wrong helper (`hat gekommen`) at level 4 or step 7: wrong, and the sheet shows both.
5. A past card whose present card is switched off or missing after a resync: the set check refuses a missing `of`;
   a switched-off present card does not break the past card's screens (the infinitive is still shown from `of`).

---

### Task 1: The past path, the Präteritum pattern and the set fields (domain + tools)

**Files:** `src/domain/engine.ts`, `src/domain/forms.ts`, `src/domain/exercises.ts`, `src/domain/sets.ts`,
`src/domain/types.ts`; `tools/validate_lessons.py`, `tools/build_lessons.py`, `docs/SET_FORMAT.md`,
`docs/design/LESSONS.md`; tests in `tools/domain/*.test.ts`, `tools/test_validate_lessons.py`.

**Produces (for Task 2 and 3):**
- `Track` gains `"past" | "pastRegular"`; `TRACKS.past = { steps [0..7], ex: {0:"0",1:"pc",2:"pp",3:"pt",4:"pf",5:"fc",6:"ft"}, review 7, sittings [5,6], drop as forms }`, `pastRegular` steps `[0,1,2,3,4,7]`.
- `ExerciseId` gains `"pc" | "pp" | "pt" | "pf"`.
- `isPast(word)`; `perfektOf(aux, pp, slot): string`; `pastForms(word): { pret: Conj; perf: Conj }`;
  `regularPret(er: string): Conj`; `pretIrregularSlots(word): Slot[]`; `pastSlotOf(marks: string, word): { tense: "pret" | "perf"; slot: Slot } | null`.
- Set check (`sets.ts`): `pos: "past"` requires `of` (a verb with `conj` in the set), `pret` (5 slots as `conj`
  rules), `aux` in {haben, sein}, `pp`, `wrong.pret` and `wrong.perf` non-empty and different from every right
  form. New keys in `WORD_KEYS`.
- `validate_lessons.py`: a past card's sentences follow LESSONS.md's sentence rules with the marks rule of 16.1;
  ≥ 10 Präteritum and ≥ 10 Perfekt sentences; the vocabulary may also use the card's own forms.

- [ ] Failing tests: the tracks (path with and without sittings, drop counts, review at 7), `regularPret` on
  machte/kam/hieß/war/fand/arbeitete, irregular slots, `perfektOf` for both helpers, `pastSlotOf` on Präteritum,
  Perfekt, separable and a capital helper, the set check accepting the DESIGN 16.1 example and refusing each broken
  field; the validator on a good and a bad card.
- [ ] Implement; `make check`; `make simulate` (no change expected); commit.

### Task 2: Past cards in the app

**Files:** `src/app/catalog.ts` (track by `isPast` and the Präteritum irregular slots; derived forms for lookup),
`src/app/exercise.ts`, `src/app/run.ts`, `src/app/feedback.ts`, `src/app/words.ts`; `src/ui/exercises/` (the
choice and typing screens for `pc/pp/pt/pf`, reusing Choice/Recall where they fit; the forms sittings and `fs`
reused), the card, the forms table with the Perfekt row, the word list, the word page (infinitive link; the present
card's "Прошедшее" line), the sheet; `src/i18n/`; drills' `forms` topic; `tools/e2e.mjs` and app tests; AGENTS.md
rows; DESIGN 16.5 "As built".

- [ ] App tests: a past card 0 → 7 with and without irregular slots; a Perfekt and a Präteritum sentence at step 7;
  a wrong helper; the sheet; the drill item of a Präteritum slot; lookup of `kam` leading to the past card.
- [ ] Screens, i18n, e2e of every level in light and dark with `buchstabieren`'s past card; the accessibility audit.
- [ ] `make check`; `make e2e` three times in a row; commit.

### Task 3: The 9 past cards (data)

**Files:** `data/lessons/artsiom-a1-lessons/words.json`, `examples/<id>-past.json`, `sets/artsiom-a1-lessons.json`.

- [ ] Group `{ "id": "vergangenheit-1", "title": { "ru": "Прошедшее время 1", "en": "Past tense 1" }, "order": 10 }`.
- [ ] One past card per verb of the second list, in its order: heißen, kommen, wohnen, schreiben, buchstabieren,
  machen, lernen, fragen, sein; id `<verb id>-past`, `of` the verb id; `pret`, `aux`, `pp` exactly as German has
  them and as the owner's list gives (`hieß, hat geheißen` …); `ru` a natural Russian past (`пришёл, приехал`);
  `wrong` plausible learner mistakes.
- [ ] 24 sentences each (12 Präteritum, 12 Perfekt, persons balanced), LESSONS.md quality bar; Präteritum
  sentences in a narrative or written register where natural (and freely for `sein`).
- [ ] `python3 tools/build_lessons.py`, `make check-sets`, `make check`; commit.
