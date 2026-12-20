// Drill runs (src/app/run.ts, feedback.ts): a topic started from the Drills screen, its answers in the item's record
// and the day's statistics but never in learn, the pause after a right answer, the sheet after a wrong one, the badge.
// The brackets after a test's name tag what it covers; the expected values come from
// DESIGN 12.
// Usage: node --import ./tools/ts-register.mjs --test tools/app/drills.test.ts   (or `make test`)
import assert from "node:assert/strict";
import test from "node:test";
import type { Exercise } from "../../src/app/exercise.ts";
import { DRILL_PAUSE } from "../../src/app/flow.ts";
import type { RunView } from "../../src/app/run.ts";
import * as D from "../../src/domain/drills.ts";
import * as E from "../../src/domain/engine.ts";
import * as X from "../../src/domain/exercises.ts";
import type { DayStats, WordState } from "../../src/domain/types.ts";
import { ago, memory, TODAY, word } from "../test-helpers.ts";
import { harness } from "./harness.ts";
import type { H, HarnessOptions } from "./harness.ts";

// both built-in sets of the harness switched on, the word spoken after an answer
const BOTH = { "da1:v2:settings": '{"sets":{"kurs-herbst":true,"verben-test":true},"autoplay":true}' };
const NOUNS = ["wohnung", "Vermieter", "Nebenkosten", "arbeit", "Feierabend"].map((w) => `kurs-herbst:${w}`);
const SEIN = "verben-test:sein"; // a verb with every person irregular: five items of the forms topic
const day = (d: Partial<DayStats>): DayStats => ({
  timeMs: 0,
  exercises: 0,
  ok: 0,
  new: 0,
  learned: 0,
  reviewed: 0,
  ...d,
});
const learned = (): WordState => word(5, { intervalDays: 3, due: E.addDays(TODAY, 2), ...memory(ago(3)) });

const view = (h: H): RunView | null => h.value(h.app.run.state);
const ex = (h: H): Exercise => view(h)!.ex!;
const art = (h: H): Extract<Exercise, { screen: "art" }> => ex(h) as Extract<Exercise, { screen: "art" }>;
const ft = (h: H): Extract<Exercise, { screen: "ft" }> => ex(h) as Extract<Exercise, { screen: "ft" }>;
const tab = (h: H): string => h.value(h.app.shell.state).tab;
// What a command must leave as it is when its button is not there (commands are total).
const same = (h: H, fn: () => unknown): void => {
  const before = JSON.stringify([h.S, h.writes, view(h), h.value(h.app.shell.state)]);
  void fn();
  assert.equal(JSON.stringify([h.S, h.writes, view(h), h.value(h.app.shell.state)]), before);
};

// The app with `ids` learned (stored as they are), on the Drills screen.
async function drills(ids: string[], o: HarnessOptions = { storage: BOTH }): Promise<H> {
  const h = await harness(o);
  for (const id of ids) h.S.learn.progress[id] = learned();
  h.app.shell.route("#drills");
  h.writes.length = 0;
  return h;
}
// The article exercise answered right or wrong.
const rightArticle = (h: H): void => h.app.run.artAnswer(art(h).art!.right[0]!);
const wrongArticle = (h: H): void =>
  h.app.run.artAnswer(art(h).art!.options.find((o) => !art(h).art!.right.includes(o))!);

test("a drill starts only with enough items of the enabled words (startDrill)", async () => {
  // four learned nouns: too few items for the articles topic
  let h = await drills(NOUNS.slice(0, 4));
  same(h, () => h.app.run.startDrill("articles"));
  same(h, () => h.app.run.startDrill("nope")); // no such topic
  // a learned verb of a set that is off has no items
  h = await drills([SEIN], {});
  same(h, () => h.app.run.startDrill("forms"));

  h = await drills(NOUNS);
  // the topics' buttons are on the Drills screen only, and not during a run
  h.app.shell.route("#learn");
  same(h, () => h.app.run.startDrill("articles"));
  h.app.shell.route("#drills");
  const items = D.topicById("articles")!.items(
    h.app.debug!.order().map((id) => h.app.debug!.byId(id)!),
    h.S.learn.progress,
  );
  assert.equal(items.length, 5);
  const first = D.nextItem(items, {}, D.newRun(), E.seeded(1))!; // the harness's rng, seeded 1, drawn first here
  h.app.run.startDrill("articles");
  const v = view(h)!;
  assert.equal(v.mode, "drill");
  assert.equal(v.seq, 1);
  assert.equal(v.ex!.id, first.id);
  assert.equal(v.ex!.screen, "art");
  assert.equal(v.fb, null);
  assert.deepEqual(h.writes, []); // nothing is saved before an answer
  assert.equal(h.value(h.app.shell.state).focus, true);
  same(h, () => h.app.run.startDrill("articles")); // a run is open
});

test("a right answer: no sheet, the item's record and the day, never learn; the next item after 700 ms (drillAnswer, drillAdvance)", async () => {
  const h = await drills(NOUNS);
  // "I know this" in learn leaves its undo; starting a drill ends it (DESIGN 21)
  h.app.shell.route("#learn");
  h.startOne(NOUNS[0]!, "1", "learn");
  h.app.run.knowNow();
  h.app.shell.route("#drills");
  assert.equal(h.value(h.app.shell.state).toast?.undo, "known");
  h.app.run.startDrill("articles");
  assert.equal(h.value(h.app.shell.state).toast, null);
  const learn = structuredClone(h.S.learn);
  const id = ex(h).id;
  const seq = view(h)!.seq;
  const spoken = h.spoken.length;
  h.writes.length = 0;
  rightArticle(h);
  const v = view(h)!;
  assert.equal(v.sheet, null);
  assert.equal(v.fb!.correct, true);
  assert.equal(v.fb!.quiet, true);
  assert.equal(v.canKnow, false);
  assert.deepEqual(h.S.drills.articles![id], { answers: 1, wrongAnswers: 0, lastDay: TODAY, lastWrong: 0 });
  assert.deepEqual(h.S.days[TODAY], day({ exercises: 1, ok: 1 }));
  assert.deepEqual(h.S.learn, learn);
  assert.deepEqual(h.writes, ["da1:v2:drills", "da1:v2:days", "da1:v2:skills"]);
  assert.deepEqual(h.S.skills.articles!.days[TODAY], { n: 1, ok: 1 }, "the skill of DESIGN 24");
  assert.deepEqual(h.spoken.slice(spoken), [h.app.debug!.byId(id)!.a[0] + " " + h.app.debug!.byId(id)!.w]);
  // the next item after the pause, without saving learn
  h.timers.advance(DRILL_PAUSE - 1);
  assert.equal(view(h)!.seq, seq);
  h.timers.advance(1);
  assert.equal(view(h)!.seq, seq + 1);
  assert.equal(view(h)!.fb, null);
  assert.equal(view(h)!.mode, "drill");
  assert.notEqual(ex(h).id, id); // never the item just shown
  assert.deepEqual(h.writes, ["da1:v2:drills", "da1:v2:days", "da1:v2:skills"]);
});

test("a tap during the pause goes on once; the timer then does nothing (drillAnswer, A.next)", async () => {
  const h = await drills(NOUNS);
  h.app.run.startDrill("articles");
  rightArticle(h);
  h.app.run.next(); // the tap
  assert.equal(view(h)!.seq, 2);
  h.timers.advance(DRILL_PAUSE);
  assert.equal(view(h)!.seq, 2);
  assert.equal(view(h)!.fb, null);
  // answered right again: the timer goes on when the same answer still shows
  rightArticle(h);
  h.timers.advance(DRILL_PAUSE);
  assert.equal(view(h)!.seq, 3);
  // closed during the pause: the timer finds another run (none) and does nothing
  rightArticle(h);
  h.app.run.close();
  h.writes.length = 0;
  h.timers.advance(DRILL_PAUSE);
  assert.equal(view(h), null);
  assert.deepEqual(h.writes, []);
  // a new drill started during the old one's pause is not moved on by it
  h.app.run.startDrill("articles");
  rightArticle(h);
  h.app.run.close();
  h.app.run.startDrill("articles");
  const seq = view(h)!.seq;
  h.timers.advance(DRILL_PAUSE);
  assert.equal(view(h)!.seq, seq);
});

test("a wrong answer: the sheet waits for next, with the form table for a verb (drillAnswer, feedbackHTML)", async () => {
  const h = await drills([SEIN]);
  h.app.run.startDrill("forms");
  const learn = structuredClone(h.S.learn);
  let x = ft(h);
  const slot = x.slot;
  // the word's card sentence: a typed form has no sentence of its own
  const examples = h.app.debug!.examples()[SEIN]!;
  const card = X.cardSentence(examples)!;
  assert.equal(h.app.run.submitSlot("xq"), null);
  let v = view(h)!;
  assert.equal(v.fb!.correct, false);
  assert.equal(!!v.fb!.quiet, false);
  assert.deepEqual(v.sheet, {
    tone: "bad",
    head: "fb.wrong",
    compare: { given: "xq", right: x.target, lang: "de" },
    typos: null,
    table: { kind: "slot", need: slot, perf: false },
    sentence: {
      text: card,
      idx: examples.indexOf(card),
      ru: h.app.debug!.translations()[SEIN]![examples.indexOf(card)],
    },
    notes: [],
  });
  assert.deepEqual(h.S.drills.forms![`${SEIN}|${slot}`], { answers: 1, wrongAnswers: 1, lastDay: TODAY, lastWrong: 1 });
  assert.deepEqual(h.S.days[TODAY], day({ exercises: 1 }));
  assert.deepEqual(h.S.learn, learn);
  // a drill is no sitting: nothing is collected, the right form is not shown in place
  assert.deepEqual(x.sit.results, []);
  assert.equal(x.sit.shown, false);
  h.timers.advance(10 * DRILL_PAUSE);
  assert.equal(view(h)!.seq, 1); // the sheet waits
  h.app.run.next();
  assert.equal(view(h)!.seq, 2);
  // another form of the verb: wrong, with its note on the exercise and the sheet
  x = ft(h);
  const other = Object.values(h.app.debug!.conj(SEIN)!).find((f) => f !== x.target)!;
  h.app.run.submitSlot(other);
  v = view(h)!;
  assert.equal(v.ex!.note, "ex.forms.wrongForm");
  assert.equal(v.fb!.wrongForm, true);
  assert.deepEqual(v.sheet!.notes, [{ code: "ex.forms.wrongForm" }]);
  assert.deepEqual(v.sheet!.table, { kind: "slot", need: x.slot, perf: false });
  // the article exercise: the word with its article against the tap, no table
  const k = await drills(NOUNS);
  k.app.run.startDrill("articles");
  const a = art(k);
  wrongArticle(k);
  const s = view(k)!.sheet!;
  assert.equal(s.head, "fb.wrong");
  assert.equal(s.compare!.right, `${a.word.a[0]} ${a.word.w}`);
  assert.equal(s.table, null);
  assert.deepEqual(k.S.drills.articles![a.id], { answers: 1, wrongAnswers: 1, lastDay: TODAY, lastWrong: 1 });
});

test('"?" in a drill is wrong, in the forms topic too (dont-know, sitAnswer)', async () => {
  const h = await drills(NOUNS);
  h.app.run.startDrill("articles");
  const id = ex(h).id;
  h.app.run.dontKnow();
  let v = view(h)!;
  assert.equal(v.fb!.correct, false);
  assert.equal(v.fb!.unknown, true);
  assert.equal(v.sheet!.head, "fb.unknown");
  assert.equal(v.sheet!.compare, null);
  assert.deepEqual(h.S.drills.articles![id], { answers: 1, wrongAnswers: 1, lastDay: TODAY, lastWrong: 1 });
  same(h, () => h.app.run.dontKnow()); // the sheet is open

  const k = await drills([SEIN]);
  k.app.run.startDrill("forms");
  const slot = ft(k).slot;
  k.app.run.dontKnow();
  v = view(k)!;
  assert.equal(v.fb!.unknown, true);
  assert.equal(v.fb!.wrongForm, false);
  assert.equal(v.sheet!.head, "fb.unknown");
  assert.deepEqual(v.sheet!.table, { kind: "slot", need: slot, perf: false });
  assert.deepEqual(k.S.drills.forms![`${SEIN}|${slot}`], { answers: 1, wrongAnswers: 1, lastDay: TODAY, lastWrong: 1 });
  assert.deepEqual(k.S.days[TODAY], day({ exercises: 1 }));
});

test('the badge is the topic\'s name, also for the article exercise; no "I know this" (badge)', async () => {
  const h = await drills([...NOUNS, SEIN]);
  h.app.run.startDrill("articles");
  assert.deepEqual(view(h)!.badge, { kind: "drill", topic: "articles" });
  assert.equal(view(h)!.canKnow, false);
  same(h, () => h.app.run.knowNow());
  h.app.run.close();
  h.app.run.startDrill("forms");
  assert.deepEqual(view(h)!.badge, { kind: "drill", topic: "forms" });
  assert.equal(view(h)!.canKnow, false);
});

test("the forms topic asks one slot, typed (buildExercise with item)", async () => {
  const h = await drills([SEIN]);
  const items = D.topicById("forms")!.items(
    h.app.debug!.order().map((id) => h.app.debug!.byId(id)!),
    h.S.learn.progress,
  );
  assert.equal(items.length, 5);
  const first = D.nextItem(items, {}, D.newRun(), E.seeded(1))!;
  h.app.run.startDrill("forms");
  const x = ft(h);
  assert.equal(x.screen, "ft");
  assert.equal(x.level, "ft");
  assert.equal(x.id, SEIN);
  assert.deepEqual(x.sit.slots, [first.slot]);
  assert.equal(x.slot, first.slot);
  assert.equal(x.target, h.app.debug!.conj(SEIN)![first.slot!]);
  // right: the form is spoken, the record under the item's key
  const spoken = h.spoken.length;
  h.app.run.submitSlot(x.target);
  assert.equal(view(h)!.fb!.quiet, true);
  assert.deepEqual(h.spoken.slice(spoken), [x.target]);
  assert.deepEqual(h.S.drills.forms![first.key], { answers: 1, wrongAnswers: 0, lastDay: TODAY, lastWrong: 0 });
  same(h, () => h.app.run.submitSlot(x.target)); // the field is locked until the next item
});

test("closing a drill returns to the Drills screen (close-run)", async () => {
  const h = await drills(NOUNS);
  h.app.run.startDrill("articles");
  rightArticle(h);
  h.writes.length = 0;
  h.app.run.close();
  assert.equal(view(h), null);
  assert.equal(tab(h), "drills");
  assert.equal(h.value(h.app.shell.state).focus, false);
  assert.deepEqual(h.writes, [], "every answer was saved with it: nothing is left to write");
});
