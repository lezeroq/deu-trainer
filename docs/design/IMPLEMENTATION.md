# Implementation notes

[`DESIGN.md`](DESIGN.md) says what the app does. This file records where the code makes a choice the design leaves
open, and what the simulation of a virtual learner showed. When you change a learning rule, run `make simulate`,
compare it with the targets of DESIGN 9 and 14.7, and add what differs here.

## The queue

### Reviews wake gradually

If every resting word re-entered the queue on its day, all at once and ahead of everything else, learning would stall
after a few hundred words: the reviews of every learned word need more than the whole daily budget, the queue grows
to 180 words, and no new word arrives for months.

So the engine has a constant, `REVIEW_ROOM`, 8. Due words wake, earliest day first, only while fewer than
`REVIEW_ROOM` review-stage words are in the queue and the queue is below `MAX_ACTIVE`. When there are too many
reviews, they come late. They do not block new words.

DESIGN 14.6 leaves the value to the simulation. The learner of 150 exercises a day gave this (the default set, 90 %
right, 365 days):

| `REVIEW_ROOM` | Every word learned once | What happens                                                                  |
| ------------- | ----------------------- | ----------------------------------------------------------------------------- |
| 15            | 86 to 88 days           | Misses the target of 85. Reviews, all on their day, took up to half of a day's exercises in months 2 and 3 |
| 9 and 10      | 86 to 88 days           | Misses the target                                                             |
| 8             | 75 to 83 days           | Meets the target. Reviews wait a little while new words are left               |
| 7             | 66 to 75 days           | 92 to 97 % of the reviews are on their day after that                         |

Raising `MAX_ACTIVE` to 35 or 40 does not help: 86 to 89 days.

### `MAX_ACTIVE` is 31

A batch of 10 new words is introduced while the queue is below `MAX_ACTIVE`, so a limit of 40 would let the queue
grow to 49. With 31 it stays within the target of 15 to 40 words (DESIGN 6.3).

### Never the word just shown

The design never shows the word just shown, unless it is the only eligible word. The code goes one step further:
when the word just shown is the only eligible one, it takes another active word early (rule 4 of DESIGN 6.3). It
repeats the word only when it is the only active word.

## Word sets

- The set check accepts a group title written as `{ ru, en }`, like a set title. The other things it accepts
  beyond the format are in DESIGN 10.1.
- Each built-in set has one group with the id `main`, titled like the set. The word card shows a group only for
  sets with more than one group, so a built-in word does not show its set's title twice.
- Built-in sets that are off load after the first screen. Only the enabled ones load before it. Until then the
  Sets screen shows "loading…" for them.
- Deleting an added set also forgets its switches (`settings.sets` and `settings.groupsOff`).

## Swiping a word in the word list

DESIGN 7 leaves these open:

- The open button is 96 px wide. A swipe starts after 10 px sideways, and only while the move is more sideways
  than up or down. Letting go acts past half the row's width, leaves the row open past 96 px and closes it below
  that. The finger's speed does not count.
- Only the tap on the open row is swallowed (it closes the row). A tap anywhere else closes the row and also does
  what it does there, for example opens another word.
- The undo of "Учить заново" puts back the word's entry as it was. If the reset also cleared the word shown
  last, the undo makes it the word shown last again, unless another word has been shown since.
- The toast of "Учить заново" names the word, like the toast of "Уже знаю", because a swipe can hit the wrong row.

## Simulation results

All runs use `tools/simulate.mjs` on the real engine and the real word list, recorded in December 2026 and not run
again since; `make simulate` gives the current numbers. `--forget 0.7` makes the virtual learner forget faster than
the model assumes. The exercise count to a first rest, 7.8 at 90 % accuracy, comes from the seven exercises the design
requires. No constant sets it.

### Default set, review schedule

The runs use the default set only, 90 % right on the levels, target 0.95, 365 days, seeds 1 to 3, and
`REVIEW_ROOM` 8.

| Learner                              | Every word learned once  | Reviews a day                                        | Reviews on their day                     |
| ------------------------------------ | ------------------------ | ---------------------------------------------------- | ---------------------------------------- |
| 150 a day (target)                   | 75, 82, 83 days (≤ 85)   | after day 180: 21.6, 20.8, 22.3 (< 30)               | after all are learned: 97.5–100 % (90 %) |
| 450 a day (target)                   | 24, 23, 23 days (≤ 25)   | month 1: 133–135 (< 150); after day 90: 21–23 (< 40) | from day 1: 99.9–100 % (90 %)            |
| 150 a day, `--forget 0.7` (reported) | 70, 72, 70 days          | after day 180: 38.9, 34.2, 33.6                      | after all are learned: 91.6–93.3 %       |
| 450 a day, `--forget 0.7` (reported) | 24, 24, 24 days          | month 1: 144–147; after day 90: 33–36                | from day 1: 99.7–99.8 %                  |

Reviews answered right at the first answer: 93 to 95 %, and 90 to 92 % with `--forget 0.7`.

The other targets of DESIGN 9 hold. A word needs 7.8 exercises to its first rest. The queue has a median of 28 to
29 words and a maximum of 36 to 40. A word repeats within 5 exercises 0 to 3 times a year with a queue of 6 or
more words, when every queued word is still waiting for its gap.

### The lessons set

`--set-file sets/artsiom-a1-lessons.json`, 150 a day, 90 % right, seeds 1 to 3: every lessons word is learned once
after 16, 15 and 16 days; ordinary words still need 7.7 to 7.8 exercises, the queue stays within 10 to 37 words, and
no word repeats within 5 exercises with a queue of 6 or more. The simulator takes each word's path from the app's rule
(`forms.trackOfWord`), so the set's past and sentence cards are played as such. "Уже знаю" is never played, so the
numbers of the default set do not depend on it.

## Tooling

### `.ts` tests run through a module hook

Node 22 can run `.ts` files with its built-in type stripping, but Ubuntu's `nodejs` package is built without it
(`ERR_NO_TYPESCRIPT`), so `make test` runs them as `node --import <repo>/tools/ts-register.mjs
--test 'tools/**/*.test.ts'`: `tools/ts-hooks.mjs` transpiles each `.ts` file with the pinned `typescript`
(`transpileModule`, types erased only). It answers before Node's own loader, so an official Node build runs the
same code. Every other Node script of `tools/` runs through the same hook, since it imports the pure modules of
`src/domain/*.ts`: the Makefile runs them all with its `NODE` (`node --import` and the hook's
absolute path), and `tools/build_app.py` and `tools/build_lessons.py` pass the hook to `tools/check_sets.mjs`
(`tools/node_hook.test.ts` holds them to it). The set check exits 2 for a rejected file, which the build reports
as a warning; any other failure of the check (a crash, a module it cannot load) fails the build. `src/` is
checked without Node types (`tsconfig.json`, `"types": []`); the tools and tests with them (`tsconfig.tools.json`).
Every unit test is such a `.ts` file, so `make test` runs Node's test runner once, over the glob. The
runner gives each file a process of its own, so each test file that reads the built-in sets (`tools/test-built.ts`)
builds the app once for itself.

## The app layer

Where `src/app/` goes beyond what DESIGN says:

- A command does nothing where its button or key cannot be used: another screen, the sheet or the peek open, no
  run or exercise, a disabled button (a used tile, "check" before anything is filled or with a slot empty, a topic with
  too few items, Add while busy or without IndexedDB). The markup could not send such a tap; the app layer checks it
  too, and the tests show that such a call changes nothing.
- Start-up with an empty set index and no added sets ends "ready" with no words. No build produces an empty index.
- An open word card whose word is no longer loaded (its set deleted or switched off) shows the list.
- The translations that `da1.setTranslations` puts in place show on the word card at once, but in an open exercise
  only from the next one: the exercise keeps the sentence it was built with.
- Home and the statistics wake due words in the commands that show them (a route, the page shown again, a run closed;
  DESIGN 21.1), and that is saved; a toast's end or another notification wakes nothing (the views only read). The
  engine wakes again before any choice.
- `peek.open` takes a tap on a word anywhere an exercise of the run is shown.
- `run.hint` opens or closes any key it is given; it changes only which translations are open (`hints`).
- `shell.go` is not refused while a peek is open: the route closes the peek.
- The `?debug` helper `window.da1` has `level(id, s)` and `tryArt(id)`, the word card's debug buttons (`debug-level`,
  `debug-try`). Its `current()` is the run's exercise as the app layer holds it, with `typed` (the text the field
  keeps) and the sentence's `text` and `ru` (the sentence it was built with, as above).
- A `put` that fails in the middle of an import leaves the sets stored before it, though `sets.saveFail` says nothing
  changed; the progress is not applied.

## The screens

Where `src/ui/` goes beyond what DESIGN says:

- A toast still showing when the language changes is drawn again in the new language. The browser test takes the
  English settings shot after the toast has gone.
- A tappable word of a sentence (`.tw`) is a `<span>` with `role="button"` and `tabindex="0"`, and Enter or Space
  taps it. It stays a `<span>`, because a button would let a line break between the word and its punctuation. The
  drill's tap layer and the peek's backdrop are hidden from assistive technology (`aria-hidden`): Enter, Escape and
  the close button do what a tap on them does.
- Names for assistive technology: an empty letter box (level 2's blanks, the slots of levels 3 and 4) is "Пропуск N"
  (`ex.forms.gapInput`). In the calendar the picked day has `aria-pressed` and today `aria-current="date"`. The
  search field of Words is named by its placeholder (`aria-label`, `words.search`). Every name is an existing
  string; there are no `a11y.*` keys.
- The typed fields (the answer, a verb's gaps, a sitting's field, the search, the set link) are not drawn from the
  view. A field gets text only where a command says so: a new exercise or person empties it, an answer shows what was
  typed, and a command's result writes what the field keeps. Otherwise the field keeps its text and its caret.
- The focus: after a tap or a key that changes the screen, the control that has the focus in the bars or the view lets
  go of it (`dropFocus` in `src/ui/actions/focus.ts`), also when the app comes back to the foreground outside a run;
  Enter or Space then does what the keyboard map says, not the control's action again. The German voice found or lost
  (`voiceschanged`) and `?debug`'s helpers called from the console leave the focus where it is.
- Sets: a Resync or the add of a link started while a delete question is open scrolls to the top when it ends (its
  message replaces the question). The built-in sets that load in the background after the first screen do not scroll
  Sets to the top.
- Scroll anchoring is off for the page (`html { overflow-anchor: none }` in `src/styles/base.css`). The screens change
  in place, where Chrome's anchoring would hold the content still instead of letting what is below a part that
  changed move with it (a Sets message that goes moves the sets below it up by its height). Safari has no scroll
  anchoring, so there the rule changes nothing.
- Words sends what is still waiting before the next command: a full swipe's action (waiting 200 ms for the row to
  slide out) at the press of a tap elsewhere (its `pointerdown`), at a click, at the browser's back or when the list
  goes; a search typed (waiting 150 ms) at a click or the browser's back. The toast's undo is the exception that
  waits. The browser test checks the send at the press.
- After a swipe's action or its undo deep in the word list, the list stays where it was (the rows above the view keep
  their real 64 px, not the 77 px placeholder size of `content-visibility`, so nothing jumps); the browser test checks
  that the row in the middle of the view stays where it was.
