# Implementation notes

[`DESIGN.md`](DESIGN.md) says what the app does. This file records where the code makes a choice the design leaves
open or goes its own way, and what the simulation of a virtual learner showed. When you change a learning rule,
run `make simulate`, compare it with the targets of DESIGN 9 and 14.7, and add what differs here.

## The queue

### Reviews wake gradually

The design lets every resting word re-enter the queue on its day, all at once and ahead of everything else. With
rests of 1 to 5 days and 150 exercises a day, that stalls learning after about 360 words. The reviews of every
learned word need more than the whole daily budget, the queue grows to 180 words, and no new word arrives for
more than 80 days.

So the engine has a constant, `REVIEW_ROOM`, now 8. Due words wake, earliest day first, only while fewer than
`REVIEW_ROOM` review-stage words are in the queue and the queue is below `MAX_ACTIVE`. When there are too many
reviews, they come late. They no longer block new words.

DESIGN 14.6 leaves the value to the simulation. The learner of 150 exercises a day gave this:

| `REVIEW_ROOM` | Every word learned once | What happens                                                                  |
| ------------- | ----------------------- | ----------------------------------------------------------------------------- |
| 15            | 86 to 88 days           | Misses the target of 85. Reviews, all on their day, took up to half of a day's exercises in months 2 and 3 |
| 9 and 10      | 86 to 88 days           | Misses the target                                                             |
| 8             | 75 to 83 days           | Meets the target. Reviews wait a little while new words are left               |
| 7             | 66 to 75 days           | 92 to 97 % of the reviews are on their day after that                         |

Raising `MAX_ACTIVE` to 35 or 40 does not help: 86 to 89 days.

### `MAX_ACTIVE` is 31

The design says 40. A batch of 10 new words is introduced while the queue is below `MAX_ACTIVE`, so 40 let the
queue grow to 49. With 31 it stays within the target of 15 to 40 words.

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

All runs use `tools/simulate.mjs` on the real engine and the real word list. `--forget 0.7` makes the virtual
learner forget faster than the model assumes. The full numbers are in the report of `make simulate`.

The exercise count to a first rest, 7.8 at 90 % accuracy, comes from the seven exercises the design requires. No
constant sets it.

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

With the earlier schedule of rests of 1 to 5 days, the 150-a-day learner learned every word after 69 to 71 days,
but its reviews came 8.8 days late on average and 0.2 % of them on their day.

The other targets of DESIGN 9 hold. A word needs 7.8 exercises to its first rest. The queue has a median of 28 to
29 words and a maximum of 36 to 40. A word repeats within 5 exercises 0 to 3 times a year with a queue of 6 or
more words, when every queued word is still waiting for its gap. With the day ladder of 1 to 5 days that was 0
times at 150 a day and 16 to 20 times at 450.

### Built-in verbs with forms

The default set has 161 verbs with forms: 128 regular, 22 with a vowel change and 11 others.

The run uses the default set only, 150 a day, 90 % right, seeds 1 to 3, and the day ladder of 1 to 5 days that
came before the schedule of DESIGN 14:

| Measure                                              | Result                                                |
| ---------------------------------------------------- | ----------------------------------------------------- |
| Exercises to the first rest, forms words             | median 7 (p90 10)                                     |
| Exercises to the first rest, ordinary words          | 7.7 to 7.8                                            |
| Form-in-a-sentence exercises, share of a day         | median 4 % (maximum 9 to 12 %)                        |
| Active queue                                         | median 31, p90 35, maximum 40                         |
| Every word learned once                              | after 69 to 71 days; 66 to 67 days without verb forms |

### The 53 verbs of the lessons set

The run puts the 53 verbs of `sets/artsiom-a1-lessons.json` before the words of the default set. It uses
`--set-file sets/artsiom-a1-lessons.json`, 90 % right and seeds 1 to 5.

| Verbs                                       | Exercises to the first rest              |
| ------------------------------------------- | ---------------------------------------- |
| Regular (23)                                | median 16 to 17 (p90 17 to 20)           |
| Vowel change (22)                           | median 18 to 19 (p90 20 to 22)           |
| The other 8 (sein, haben, werden, modals, wissen) | median 22 to 27 (p90 34 to 56)     |

Before the vowel rule, the vowel-change verbs needed a median of 21 to 23 (p90 24 to 26). All 53 verbs are
learned once after 9 to 11 days. New words pause for up to 350 to 400 exercises. The targets of DESIGN 9 still
hold: ordinary words need 7.8 exercises, no word repeats within 5, and the queue stays within 10 to 40 words.

### Batch 2 of the review fixes (2026-12-11)

"Уже знаю" on a word with a memory state is now an easy right review, and a word marked before its first answer
is new on the day of the mark (DESIGN 21). The simulator never marks a word, so its numbers on the default set are
the same as above, run for run: 150 a day, every word learned once after 75, 82 and 83 days, 21.6, 20.8 and 22.3
reviews a day after day 180; 450 a day, 24, 23 and 23 days, 133.3 to 135.2 reviews a day in month 1; with
`--forget 0.7` 70, 72 and 70 days and 24 days. The other targets of DESIGN 9 hold as before (7.7 to 7.8 exercises
to the first rest, a queue of median 28 to 29 and at most 36 to 40).

The simulator now takes each word's path from the app's rule (`forms.trackOfWord`). Before, it played the lessons
set's 9 past cards and 22 sentence cards as plain words. With `--set-file sets/artsiom-a1-lessons.json`, 150 a day,
seeds 1 to 3, every lessons word is learned once after 16, 15 and 16 days (16 in each run before); ordinary words
still need 7.7 to 7.8 exercises, the queue stays within 10 to 37 words, and no word repeats within 5 exercises with a
queue of 6 or more. The table of the 53 verbs above is older than the past and sentence cards and was not run again.

## The rewrite's tooling

### `.ts` tests run through a module hook

ARCHITECTURE says Node 22 runs the `.ts` tests with its built-in type stripping. Ubuntu's `nodejs` package is
built without it (`ERR_NO_TYPESCRIPT`), so `make test` runs them as `node --import <repo>/tools/ts-register.mjs
--test 'tools/**/*.test.ts'`: `tools/ts-hooks.mjs` transpiles each `.ts` file with the pinned `typescript`
(`transpileModule`, types erased only). It answers before Node's own loader, so an official Node build runs the
same code. Every other Node script of `tools/` runs through the same hook, since it imports the pure modules that
phase 2 moved to `src/domain/*.ts`: the Makefile runs them all with its `NODE` (`node --import` and the hook's
absolute path), and `tools/build_app.py` and `tools/build_lessons.py` pass the hook to `tools/check_sets.mjs`
(`tools/node_hook.test.ts` holds them to it). The set check exits 2 for a rejected file, which the build reports
as a warning; any other failure of the check (a crash, a module it cannot load) fails the build. `src/` is
checked without Node types (`tsconfig.json`, `"types": []`); the tools and tests with them (`tsconfig.tools.json`).
Since phase 3 every unit test is such a `.ts` file, so `make test` runs Node's test runner once, over the glob. The
runner gives each file a process of its own, so each test file that reads the built-in sets (`tools/test-built.ts`)
builds the app once for itself.

## The app layer

### Where it differs from `app.js`

`app.js` is `main`'s interface up to the switch (`3c79001`), which the app replaced. `src/app/` does what `app.js`
did for every input `app.js` accepted (the run diff compared them; phase 6's `make parity` compared the app with
`main`). Beyond that:

- A command does nothing where `app.js`'s button could not be tapped (another screen, the sheet or the peek
  open, a disabled button). In `app.js` the markup makes such a tap impossible; the app layer checks it.
- Start-up with an empty set index and no added sets ends "ready" with no words; `app.js` stays on "loading". No
  build produces an empty index.
- An open word card whose word is no longer loaded (its set deleted or switched off) shows the list; `app.js`
  showed an empty list.
- The translations that `da1.setTranslations` puts in place show on the word card at once, but in an open
  exercise only from the next one: the exercise keeps the sentence it was built with. `app.js` draws the open one
  again.
- Home and the statistics wake due words in the commands that show them (a route, the page shown again, a run
  closed; DESIGN 21.1), and that is saved; a toast's end or another notification wakes nothing (the views only
  read). The engine wakes again before any choice.
- `peek.open` takes a tap on a word anywhere an exercise of the run is shown; `app.js` has tappable words only
  in the sentences it draws.
- `run.hint` opens or closes any key it is given; it changes only which translations are open (`hints`).
- `shell.go` is not refused while a peek is open: the route closes the peek, as `app.js`'s `route` does.
- The app's `window.da1` also has `level(id, s)` and `tryArt(id)`, the word card's debug buttons (`debug-level`,
  `debug-try`), which `main` had as buttons only. Its `current()` is the run's exercise as the app layer holds it:
  its fields in another order, with `typed` (the text the field keeps, which `app.js` kept in its markup) and the
  sentence's `text` and `ru` (the sentence it was built with, as above). Phase 6's `make parity` compared
  `current()` with `main`'s with its keys sorted and without those three while they were null or what the example
  and its translation say.

Kept as on `main`: a `put` that fails in the middle of an import leaves the sets stored before it, though
`sets.saveFail` says nothing changed; the progress is not applied.

## The screens

### Where the app differs from `app.js`

`src/ui/` draws what `app.js` drew, with the same texts (phase 6's `make parity` compared them with `main`'s at
every screenshot). Beyond that:

- A toast still showing when the language changes is drawn again in the new language; `app.js` wrote its text
  once, so it kept the old language until it went (2.4 s, or 6 s for a toast with an undo). The browser test takes
  the English settings shot after the toast has gone.
- A tappable word of a sentence (`.tw`) is a `<span>` with `role="button"` and `tabindex="0"`, and Enter or Space
  taps it; in `app.js` it could only be tapped. It stays a `<span>`, because a button would let a line break
  between the word and its punctuation. The drill's tap layer and the peek's backdrop are hidden from assistive
  technology (`aria-hidden`): Enter, Escape and the close button do what a tap on them does.
- Names for assistive technology where `app.js` has none: an empty letter box (level 2's blanks, the slots of
  levels 3 and 4) is "Пропуск N" (`ex.forms.gapInput`). In the calendar the picked day has `aria-pressed` and today
  `aria-current="date"`. The search field of Words is named by its placeholder (`aria-label`, `words.search`).
  There are no new strings and no `a11y.*` keys: every name is an existing string.
- The typed fields (the answer, a verb's gaps, a sitting's field, the search, the set link) are not drawn from the
  view. A field gets text only where `app.js` writes one: a new exercise or person empties it, an answer shows what
  was typed, and a command's result writes what the field keeps. Otherwise the field keeps its text and its caret.
  `app.js` drew the screen again and put the text back with the caret at its end (`renderKeepInput`).
- The service worker answers a navigation with the cached copy of what it asks for, else the cached `./`, else the
  network (The switch, below). A navigation to another precached file (a data file, `set-format.txt`) shows that
  file; `main` answered it with the app. `index.html`, which is not precached (the host redirects it to the
  folder), `sw.js`, which is not precached either, and any other address get the cached `./`, as on `main`.
- The focus: where `app.js` drew the screen again after a tap or a key (its `render`, `renderWordList`,
  `renderSets`), its new markup had no focus. Svelte keeps the controls in place, so after each such command the
  control that has the focus in the bars or the view lets go of it (`dropFocus` in `src/ui/actions/focus.ts`), also
  when the app comes back to the foreground outside a run; Enter or Space then does what the keyboard map says, not
  the control's action again. Two draws of `app.js` that no tap or key started are not followed: the German voice
  found or lost (`voiceschanged`) and `?debug`'s helpers called from the console leave the focus where it is.
- Sets: a Resync or the add of a link started while a delete question is open scrolls to the top when it ends (its
  message replaces the question); `app.js` also scrolled when it started. The end state is the same. The built-in
  sets that load in the background after the first screen do not scroll Sets to the top; `app.js`'s draw after
  them did, while a message showed.
- Scroll anchoring is off for the page (`html { overflow-anchor: none }` in `src/styles/base.css`, a rule beyond
  `app.css`). `app.js` replaced the bars and the view at every draw, so no anchor survived a draw: the page kept its
  scroll and what was below a part that changed moved with it (a Sets message that went, as a Delete further down is
  tapped, moved the sets below it up by its height). The screens here change in place, where Chrome's anchoring would
  hold the content still instead; with it off the page moves as `app.js`'s did. Safari has no scroll anchoring, so
  there the rule changes nothing.
- Words sends what is still waiting before the next command: a full swipe's action (waiting 200 ms for the row to
  slide out) at the press of a tap elsewhere (its `pointerdown`), at a click, at the browser's back or when the list
  goes; a search typed (waiting 150 ms) at a click or the browser's back. `app.js` sent neither early: its timers
  acted when their time was up, whatever happened meanwhile, and its screen was drawn anew after them. Only the order
  within those 200 ms differs, which nobody sees; the toast's undo is the exception that waits, as on `app.js`. The
  browser test checks the send at the press in the app only (Decision 11 of the phase-6 plan).
- After a swipe's action or its undo deep in the word list, the list stays where it was. `app.js` drew the list
  anew, and the rows above the view took the 77 px placeholder size of `content-visibility` instead of their real
  64 px, so the list in view jumped down by 13 px for each row above it. The jump is not copied; the owner accepted
  this on 2026-12-06 (`words-swipe-deep#1` in phase 6's comparison with `main`); the browser test checks that the
  row in the middle of the view stays where it was.

## The switch

Phase 7 made the Svelte page the app: `index.html` at the repository root, the manifest and the icons in `public/`
(the same URLs), the service worker's template in `tools/sw.template.js`. The old `app/` is gone.

- A navigation inside the service worker's scope gets the cached copy of what it asks for (`ignoreSearch`,
  `ignoreVary`), else the cached `./`, else the network. The rule written for a second page is gone: the lookup as
  `x.html` and the unwrapping of a copy that came through the host's redirect. No precached file is fetched
  through a redirect now: `index.html` is not precached, `./` is.
- `next.html`, the address of the new page during the rewrite, has no code of its own. It was never deployed, only
  served from branch builds on other ports. Under the service worker it opens the app, as any unknown address does;
  without one the host answers 404, as for any unknown address. The browser test checks `next.html` and `next`,
  online and offline.
- `make upgrade` (`tools/e2e_upgrade.mjs`) installs `main`'s build in fresh profiles with the stored progress and
  an added set, switches the test server to the new build at the same address and checks three cases: the app open
  across the deploy (`open`), opened anew after it (`cold`), and opened anew after every page of it was closed while
  the new version waited (`killed`). After the update the new page runs, one cache is left, every stored `da1:` key
  is unchanged, the added set is listed, the stored days and settings show, Settings shows the new version, and the
  app starts offline.
