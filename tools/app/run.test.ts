// The learning run (src/app/run.ts, exercise.ts, feedback.ts, marks.ts): learn, RANDOM and a one-off exercise,
// the answers that count, the sittings of a forms word, "I know this" with its undo, the badge and the feedback
// sheet. The brackets after a test's name tag what it covers; the expected values come from DESIGN.
// Usage: node --import ./tools/ts-register.mjs --test tools/app/run.test.ts   (or `make test`)
import assert from "node:assert/strict";
import test from "node:test";
import { createCatalog } from "../../src/app/catalog.ts";
import type { BuiltinEntry, Catalog } from "../../src/app/catalog.ts";
import type { Exercise, SittingExercise } from "../../src/app/exercise.ts";
import { badgeOf, sheetOf } from "../../src/app/feedback.ts";
import type { Feedback, Mode, RunView } from "../../src/app/run.ts";
import { createSetFiles } from "../../src/data/setFiles.ts";
import type { Stored } from "../../src/data/store.ts";
import { encodeDays, encodeLearn } from "../../src/data/stored.ts";
import * as E from "../../src/domain/engine.ts";
import type { Track } from "../../src/domain/engine.ts";
import * as X from "../../src/domain/exercises.ts";
import * as F from "../../src/domain/forms.ts";
import * as SE from "../../src/domain/sets.ts";
import type { DayStats } from "../../src/domain/types.ts";
import { ago, formsSet, memory, sample, TODAY, word } from "../test-helpers.ts";
import { harness } from "./harness.ts";
import type { H } from "./harness.ts";

const WOHNUNG = "kurs-herbst:wohnung"; // a noun with two sentences, the first translated
const SEIN = "verben-test:sein"; // a verb with every person irregular
// both built-in sets of the harness switched on
const BOTH = { "da1:v2:settings": '{"sets":{"kurs-herbst":true,"verben-test":true}}' };
const day = (d: Partial<DayStats>): DayStats => ({
  timeMs: 0,
  exercises: 0,
  ok: 0,
  new: 0,
  learned: 0,
  reviewed: 0,
  ...d,
});

const view = (h: H): RunView | null => h.value(h.app.run.state);
const ex = (h: H): Exercise => view(h)!.ex!;
const sitting = (h: H): SittingExercise => ex(h) as SittingExercise;
const idOf = (h: H, w: string): string => h.app.debug!.words().find((x) => x.w === w)!.id;
// the domain's path of each of the harness's words, as the app asks it
const trackOf =
  (h: H) =>
  (id: string): Track =>
    F.trackOfWord(h.app.debug!.byId(id));
// The forms choice answered right, slot by slot, to the end of the sitting.
function allRight(h: H): void {
  for (let x = ex(h); x.screen === "fc" && !view(h)!.fb; x = ex(h)) h.app.run.fchoose(x.options.findIndex((o) => o.ok));
}

test("learn: the engine's next exercise for its word; learn is saved before it shows (startRun, advance)", async () => {
  const h = await harness();
  const da1 = h.app.debug!;
  const pick = E.next(structuredClone(h.S.learn), {
    order: da1.order(),
    today: TODAY,
    rng: E.seeded(1),
    track: trackOf(h),
    now: h.clock.shifted,
  });
  assert.ok(!pick.done);
  h.writes.length = 0;
  h.app.run.start("learn");
  const v = view(h)!;
  assert.equal(v.ex!.id, pick.id);
  assert.equal(v.ex!.level, pick.ex);
  assert.deepEqual(h.writes, ["da1:v2:learn"]);
  assert.equal(h.kv.get("da1:v2:learn"), JSON.stringify(encodeLearn(h.S.learn))); // with the words the engine introduced
  assert.equal(v.seq, 1);
  assert.equal(v.mode, "learn");
  assert.equal(v.done, false);
  assert.equal(v.fb, null);
  assert.equal(v.sheet, null);
  assert.equal(h.value(h.app.shell.state).focus, true); // a run fills the screen
});

test("level 0 in learn counts the card and goes straight on (finish)", async () => {
  const h = await harness();
  h.startOne(WOHNUNG, "0", "learn");
  const examples = h.app.debug!.examples()[WOHNUNG]!;
  const text = X.cardSentence(examples)!;
  const idx = examples.indexOf(text);
  assert.deepEqual(view(h)!.card, { text, idx, ru: h.app.debug!.translations()[WOHNUNG]![idx] });
  assert.equal(view(h)!.seq, 1);
  h.app.run.cardNext();
  const v = view(h)!;
  assert.equal(v.seq, 2);
  assert.equal(v.fb, null);
  assert.ok(v.ex);
  assert.equal(h.S.days[TODAY]!.exercises, 1);
  assert.equal(h.S.learn.progress[WOHNUNG]!.step, 1);
});

test("an answer in learn: engine answer and the day's count; the sheet opens (finish)", async () => {
  const h = await harness();
  h.startOne(WOHNUNG, "1", "learn");
  h.writes.length = 0;
  h.app.run.dontKnow();
  const v = view(h)!;
  assert.equal(v.fb!.correct, false);
  assert.equal(v.fb!.unknown, true);
  assert.equal(v.fb!.given, null);
  assert.equal(h.S.learn.progress[WOHNUNG]!.answers, 1);
  assert.equal(h.S.learn.progress[WOHNUNG]!.wrongAnswers, 1);
  assert.deepEqual(h.S.days[TODAY], day({ exercises: 1, ok: 0, new: 1 }));
  assert.deepEqual(h.writes, ["da1:v2:learn", "da1:v2:days"]);
  assert.equal(h.kv.get("da1:v2:learn"), JSON.stringify(encodeLearn(h.S.learn)));
  assert.equal(h.kv.get("da1:v2:days"), JSON.stringify(encodeDays(h.S.days)));
  assert.equal(v.sheet!.head, "fb.unknown");
  assert.equal(v.sheet!.tone, "bad");
  assert.equal(v.canKnow, false); // the badge has no "I know this" with the sheet open
});

test("an answer while the sheet is open, or a second one, changes nothing (finish)", async () => {
  const h = await harness();
  h.startOne(WOHNUNG, "1", "learn");
  h.app.run.dontKnow();
  const before = JSON.stringify(h.S);
  const writes = h.writes.length;
  const seq = view(h)!.seq;
  h.app.run.dontKnow();
  h.app.run.cardNext();
  h.app.run.choose(0);
  h.app.run.knowNow();
  h.app.run.sitNext();
  assert.equal(JSON.stringify(h.S), before);
  assert.equal(h.writes.length, writes);
  assert.equal(view(h)!.seq, seq);

  // the card has no "don't know"; an exercise has no "next" before its answer (commands are total)
  const c = await harness();
  c.startOne(WOHNUNG, "0", "learn");
  const was = JSON.stringify(c.S);
  c.app.run.dontKnow();
  c.app.run.next();
  assert.equal(JSON.stringify(c.S), was);
  assert.equal(view(c)!.seq, 1);
  assert.equal(view(c)!.fb, null);
});

test("a choice that is not there, the forms choice while the form is shown, and start during a run change nothing (click handler, A.start)", async () => {
  const h = await harness({ storage: BOTH });
  const same = (fn: () => void): void => {
    const before = JSON.stringify([h.S, h.writes, view(h)]);
    fn();
    assert.equal(JSON.stringify([h.S, h.writes, view(h)]), before);
  };
  h.startOne(WOHNUNG, "1", "learn");
  const n = ex(h).screen === "1" ? (ex(h) as Extract<Exercise, { screen: "1" }>).options.length : 0;
  assert.equal(n, 2);
  same(() => h.app.run.choose(n));
  same(() => h.app.run.choose(-1));
  same(() => h.app.run.choose(0.5));
  same(() => h.app.run.start("learn")); // home's button is not on a run's screen
  same(() => h.app.run.start("random"));
  h.S.learn.progress[SEIN] = word(5);
  h.startOne(SEIN, "fc", "learn");
  const x = sitting(h) as Extract<Exercise, { screen: "fc" }>;
  same(() => h.app.run.fchoose(x.options.length));
  same(() => h.app.run.fchoose(-1));
  h.app.run.fchoose(x.options.findIndex((o) => !o.ok));
  assert.equal(x.sit.shown, true);
  same(() => h.app.run.fchoose(x.options.findIndex((o) => o.ok))); // the options lock while the form is shown
  same(() => h.app.run.start("learn"));
});

test("RANDOM: a learned word, randomAnswer, and a wrong answer counts a word to learn again (randomNext, finish)", async () => {
  const h = await harness();
  // home offers RANDOM with one learned word once nothing else is left (viewHome)
  for (const id of h.app.debug!.order()) h.S.learn.progress[id] = word(5, { due: E.addDays(TODAY, 1) });
  h.S.learn.progress[WOHNUNG] = word(5, { intervalDays: 3, due: E.addDays(TODAY, 2), ...memory(ago(1)) });
  h.app.run.start("random");
  let v = view(h)!;
  assert.equal(v.mode, "random");
  assert.equal(v.ex!.id, WOHNUNG); // the one learned word
  assert.ok(["5", "5a"].includes(v.ex!.level));
  h.app.run.dontKnow();
  v = view(h)!;
  assert.equal(v.relearned, 1);
  assert.deepEqual(h.S.days[TODAY], day({ exercises: 1 })); // counted with { }: no new word, none learned
  assert.ok(v.sheet!.notes.some((n) => n.code === "fb.relearn"));
  const e = h.S.learn.progress[WOHNUNG];
  assert.equal(e.step, 5);
  assert.equal(e.due, null);
  assert.equal(e.intervalDays, 3); // the days of the last rest stay
});

test("try: one exercise that stores and counts nothing; next ends it (startOne, A.next)", async () => {
  const h = await harness();
  h.app.shell.route("#words");
  const before = JSON.stringify(h.S);
  h.writes.length = 0;
  h.startOne(WOHNUNG, "1");
  assert.equal(view(h)!.mode, "try");
  h.app.run.dontKnow();
  assert.equal(view(h)!.sheet!.head, "fb.unknown");
  assert.deepEqual(h.writes, []);
  assert.equal(JSON.stringify(h.S), before);
  h.app.run.next();
  assert.equal(view(h), null);
  assert.deepEqual(h.writes, [], "closing the run writes nothing: nothing changed");
  assert.equal(h.value(h.app.shell.state).tab, "words"); // back where it was opened
  h.startOne("nope:x", "1");
  assert.equal(view(h), null);
});

test('"I know this": learned at once, the next exercise, a toast with undo; undo restores both words unless the replacement is on screen (know-now, markWordLearned, undo-known)', async () => {
  // the replacement is not on the screen: the undo takes it back
  const h = await harness({ storage: BOTH });
  const o = h.app.debug!.order();
  h.S.learn.progress[o[0]!] = word(1);
  h.S.learn.progress[o[1]!] = word(1);
  h.startOne(o[1]!, "1", "learn");
  assert.equal(view(h)!.canKnow, true);
  h.app.run.knowNow();
  const e = h.S.learn.progress[o[1]!]!;
  assert.ok(e.intervalDays >= 1 && e.due !== null);
  assert.deepEqual(h.value(h.app.shell.state).toast, {
    code: "known.toast",
    word: X.withArticle(h.app.debug!.byId(o[1]!)!),
    days: e.intervalDays,
    undo: "known",
  });
  assert.equal(h.S.days[TODAY]!.learned, 1);
  assert.equal(h.S.learn.progress[o[2]!]!.answers, 0); // the next new word took its place (DESIGN 6.2)
  assert.equal(view(h)!.seq, 2);
  assert.equal(view(h)!.ex!.id, o[0]); // the earliest due word, earlier in the order than the new one
  h.app.run.undoKnown();
  assert.deepEqual(h.S.learn.progress[o[1]!], word(1));
  assert.equal(h.S.learn.progress[o[2]!], undefined);
  assert.equal(h.S.days[TODAY]!.learned, 0);
  assert.equal(h.value(h.app.shell.state).toast, null);
  assert.equal(h.kv.get("da1:v2:learn"), JSON.stringify(encodeLearn(h.S.learn)));
  assert.equal(h.kv.get("da1:v2:days"), JSON.stringify(encodeDays(h.S.days)));

  // the replacement is the exercise on the screen: it stays
  const k = await harness({ storage: BOTH });
  const p = k.app.debug!.order();
  k.S.learn.progress[p[0]!] = word(1);
  k.startOne(p[0]!, "1", "learn");
  k.app.run.knowNow();
  assert.equal(view(k)!.ex!.id, p[1]);
  k.app.run.undoKnown();
  assert.deepEqual(k.S.learn.progress[p[0]!], word(1));
  assert.ok(k.S.learn.progress[p[1]!]);

  // with the sheet open, and on the article exercise, "I know this" is not offered
  k.startOne(WOHNUNG, "1", "learn");
  k.app.run.dontKnow();
  assert.equal(view(k)!.canKnow, false);
  const before = JSON.stringify(k.S);
  k.app.run.knowNow();
  assert.equal(JSON.stringify(k.S), before);
  k.startOne(WOHNUNG, "art");
  assert.equal(view(k)!.canKnow, false);
  k.app.run.knowNow();
  assert.equal(JSON.stringify(k.S), before);
});

test("undo on the done screen while its toast shows: the word is back and the run goes on with it (undo-known: if (ui.run?.done) advance())", async () => {
  const h = await harness();
  const o = h.app.debug!.order();
  for (const id of o)
    h.S.learn.progress[id] = word(5, { intervalDays: 3, due: E.addDays(TODAY, 2), ...memory(ago(3)) });
  h.S.learn.progress[o[0]!] = word(1);
  h.app.run.start("learn");
  assert.equal(ex(h).id, o[0]);
  h.app.run.knowNow(); // the last active word: nothing is left
  assert.equal(view(h)!.done, true);
  assert.equal(view(h)!.ex, null);
  assert.equal(h.value(h.app.shell.state).toast?.undo, "known");
  const seq = view(h)!.seq;
  h.writes.length = 0;
  h.app.run.undoKnown();
  assert.deepEqual(h.S.learn.progress[o[0]!], word(1));
  assert.equal(view(h)!.done, false);
  assert.equal(ex(h).id, o[0]); // advance: the engine picks the word again
  assert.equal(view(h)!.seq, seq + 1);
  assert.deepEqual(h.writes, ["da1:v2:learn", "da1:v2:days"]); // the undo and advance's save, written once
  assert.equal(h.value(h.app.shell.state).toast, null);
});

test("undo is offered until the next answer (finish)", async () => {
  const h = await harness();
  h.startOne(WOHNUNG, "1", "learn");
  h.app.run.knowNow();
  assert.equal(h.value(h.app.shell.state).toast?.undo, "known");
  assert.equal(ex(h).screen, "0"); // the engine introduced the other words
  h.app.run.cardNext(); // an answer
  assert.equal(h.value(h.app.shell.state).toast, null);
  const before = JSON.stringify(h.S);
  const writes = h.writes.length;
  h.app.run.undoKnown();
  assert.equal(JSON.stringify(h.S), before);
  assert.equal(h.writes.length, writes);
  assert.ok(h.S.learn.progress[WOHNUNG]!.intervalDays >= 1);
});

test("a sitting: a wrong slot shows the form until next, the third mistake ends it, all right passes (sitAnswer, sitNext)", async () => {
  const h = await harness({ storage: BOTH });
  h.S.learn.progress[SEIN] = word(5, { answers: 8 });
  h.startOne(SEIN, "fc", "learn");
  const sit = sitting(h).sit;
  assert.deepEqual([...sit.slots].sort(), [...h.app.debug!.byId(SEIN)!.irr].sort());
  h.app.run.sitNext(); // not shown: no "next" yet
  assert.equal(sit.i, 0);
  h.app.run.dontKnow();
  assert.equal(sit.shown, true);
  assert.equal(view(h)!.sheet, null);
  assert.deepEqual(sit.results, [{ slot: sit.slots[0], ok: false, given: null }]);
  assert.deepEqual(h.S.days[TODAY], day({ exercises: 1 })); // each question counts at once
  h.app.run.dontKnow(); // the form is shown: no answer
  assert.equal(sit.results.length, 1);
  h.app.run.sitNext();
  assert.equal(sit.i, 1);
  assert.equal(sit.shown, false);
  assert.equal(sitting(h).slot, sit.slots[1]);
  h.app.run.dontKnow();
  h.app.run.sitNext();
  h.app.run.dontKnow(); // the third mistake of the step
  const v = view(h)!;
  assert.equal(v.sheet!.head, "fb.wrong");
  assert.deepEqual(v.sheet!.notes, [{ code: "fb.dropped" }]);
  assert.equal(v.sheet!.table!.kind, "results");
  assert.equal(h.S.learn.progress[SEIN].step, 4);

  const r = await harness({ storage: BOTH });
  r.S.learn.progress[SEIN] = word(5);
  r.startOne(SEIN, "fc", "learn");
  allRight(r);
  const w = view(r)!;
  assert.equal(w.sheet!.head, "sit.right");
  assert.equal(w.sheet!.tone, "good");
  assert.deepEqual(w.sheet!.notes, [{ code: "sit.passed" }]);
  assert.equal(r.S.learn.progress[SEIN].step, 6);
  assert.ok(sitting(r).sit.results.every((x) => x.ok));
});

test("close and route end the run; closing writes nothing that was saved already (close-run, route)", async () => {
  const h = await harness();
  h.app.run.start("learn");
  h.writes.length = 0;
  h.app.run.close();
  assert.equal(view(h), null);
  assert.deepEqual(h.writes, []);
  assert.equal(h.value(h.app.shell.state).focus, false);
  h.app.run.start("learn");
  h.writes.length = 0;
  h.app.shell.route("#words");
  assert.equal(view(h), null);
  assert.deepEqual(h.writes, []);
  assert.equal(h.value(h.app.shell.state).tab, "words");
  h.app.run.close(); // nothing open
  h.app.run.start("learn"); // no start button on Words
  assert.equal(view(h), null);
  assert.deepEqual(h.writes, []);
});

test("done: nothing active left (advance)", async () => {
  const h = await harness();
  const tomorrow = E.addDays(TODAY, 1);
  const o = h.app.debug!.order();
  for (const id of o) h.S.learn.progress[id] = word(5, { intervalDays: 1, due: tomorrow, ...memory(TODAY) });
  h.S.learn.progress[o[0]!] = word(1); // the last active word: "I know this" on it leaves nothing
  h.app.run.start("learn");
  assert.equal(view(h)!.ex!.id, o[0]);
  h.app.run.knowNow();
  const v = view(h)!;
  assert.equal(v.done, true);
  assert.equal(v.ex, null);
  assert.equal(v.badge, null);
  assert.equal(v.sheet, null);
  assert.equal(v.canKnow, false);
  assert.equal(v.seq, 1);
  h.app.run.start("random"); // the done screen's RANDOM
  assert.equal(view(h)!.mode, "random");
  assert.ok(view(h)!.ex);
});

test("autoplay: the card is spoken when it shows, an answer speaks the word with its article, a sitting's end the infinitive (autoPlay, finish, sitNext)", async () => {
  const flow = async (autoplay: boolean): Promise<{ h: H; said: string[] }> => {
    const h = await harness({
      storage: { "da1:v2:settings": JSON.stringify({ sets: { "kurs-herbst": true, "verben-test": true }, autoplay }) },
    });
    const said: string[] = [];
    h.app.run.start("learn");
    assert.equal(ex(h).screen, "0");
    said.push(X.withArticle(ex(h).word));
    h.app.run.cardNext();
    assert.equal(ex(h).screen, "0");
    said.push(X.withArticle(ex(h).word));
    h.app.run.close();
    h.startOne(WOHNUNG, "1", "learn"); // a one-off start is not spoken
    h.app.run.dontKnow();
    said.push("die Wohnung");
    h.app.run.close();
    h.S.learn.progress[SEIN] = word(5);
    h.startOne(SEIN, "fc", "learn");
    allRight(h);
    said.push("sein");
    return { h, said };
  };
  const on = await flow(true);
  assert.deepEqual(on.h.spoken, on.said);
  const off = await flow(false);
  assert.deepEqual(off.h.spoken, []);
});

test("the badge: a level and its name, RANDOM, a forms word's level by its step, the article exercise (badge)", async () => {
  const h = await harness({ storage: BOTH });
  const badge = () => view(h)!.badge;
  h.startOne(idOf(h, "Vermieter"), "5", "learn"); // no sentence: level 5 shows 5a
  assert.equal(ex(h).screen, "5a");
  assert.deepEqual(badge(), { kind: "level", random: false, n: "5a", name: "5a" });
  h.startOne(WOHNUNG, "3", "learn");
  assert.deepEqual(badge(), { kind: "level", random: false, n: "3", name: "3" });
  h.startOne(WOHNUNG, "5", "random");
  assert.deepEqual(badge(), { kind: "level", random: true, n: "5", name: "5" });
  h.S.learn.progress[SEIN] = word(5);
  h.startOne(SEIN, "fc", "learn"); // DESIGN 11.2: the forms choice is level 1a
  assert.deepEqual(badge(), { kind: "level", random: false, n: "1a", name: "fc" });
  h.startOne(SEIN, "fs", "random"); // RANDOM of a forms word: its review level
  assert.deepEqual(badge(), { kind: "level", random: true, n: "5", name: "fs" });
  h.startOne(WOHNUNG, "art");
  assert.deepEqual(badge(), { kind: "art" });
});

// The catalog of the harness's two built-in sets over `S`, for the sheets of run states built in a test.
function catalogOf(S: Stored): Catalog {
  const cat = createCatalog({
    S,
    save: () => {},
    setFiles: createSetFiles(() => Promise.reject(new Error("offline"))),
    toast: () => {},
  });
  cat.setList(
    [sample(), formsSet()].map((file): BuiltinEntry => {
      const set = SE.checkSet(file).set!;
      const words = set.words.length;
      return { id: set.id, builtin: true, default: true, title: set.title, count: words, file: "", set, loading: null };
    }),
  );
  return cat;
}

test("the sheet: the comparison only after a wrong answer with something given, the right text by screen, the sentence, the notes in order (feedbackHTML)", async () => {
  const h = await harness({ storage: BOTH });
  const c = { S: h.S, catalog: catalogOf(h.S) };
  const exOf = (id: string, level: X.ExerciseId): Exercise => {
    h.startOne(id, level);
    return ex(h);
  };
  const sheet = (x: Exercise, fb: Partial<Feedback>, mode: Mode = "learn") =>
    sheetOf(c, {
      mode,
      ex: x,
      fb: { correct: false, res: {}, given: null, unknown: false, wrongForm: false, ...fb },
      done: false,
      relearned: 0,
    });
  const examples = h.app.debug!.examples()[WOHNUNG]!;
  const ru = h.app.debug!.translations()[WOHNUNG]!;
  const card = X.cardSentence(examples)!;
  const cardSentence = { text: card, idx: examples.indexOf(card), ru: ru[examples.indexOf(card)] ?? null };

  // level 5: the right text is the gap's word; the sentence is the one asked
  const five = exOf(WOHNUNG, "5") as Extract<Exercise, { screen: "5" }>;
  const s5 = sheet(five, { given: "Haus" })!;
  assert.deepEqual(s5.compare, { given: "Haus", right: five.target, lang: "de" });
  assert.equal(s5.tone, "bad");
  assert.equal(s5.head, "fb.wrong");
  assert.equal(s5.table, null);
  assert.deepEqual(s5.sentence, {
    text: examples[five.sentence.idx],
    idx: five.sentence.idx,
    ru: ru[five.sentence.idx] ?? null,
  });
  assert.deepEqual(s5.notes, []);
  // level 3 asking the article: the word with its article; the card's sentence
  const three = exOf(WOHNUNG, "3");
  assert.equal(three.askArticle, true);
  const s3 = sheet(three, { given: "der Wonung" })!;
  assert.deepEqual(s3.compare, { given: "der Wonung", right: "die Wohnung", lang: "de" });
  assert.deepEqual(s3.sentence, cardSentence);
  // level 1: as its options have it, the word with its article
  const one = exOf(WOHNUNG, "1") as Extract<Exercise, { screen: "1" }>;
  const wrong = one.options.find((o) => !o.ok)!.text;
  assert.deepEqual(sheet(one, { given: wrong })!.compare, { given: wrong, right: "die Wohnung", lang: "de" });
  assert.ok(one.options.some((o) => o.ok && o.text === "die Wohnung"));
  // right, or nothing given: no comparison
  const right = sheet(one, { correct: true, given: "Wohnung" })!;
  assert.equal(right.compare, null);
  assert.equal(right.head, "fb.right");
  assert.equal(right.tone, "good");
  assert.equal(sheet(one, { given: null })!.compare, null);
  assert.equal(sheet(one, { unknown: true })!.head, "fb.unknown");
  // the notes in order, the completed one with the word's rest
  h.S.learn.progress[WOHNUNG] = word(5, { intervalDays: 4, due: E.addDays(TODAY, 4), ...memory(TODAY) });
  const all = { completed: "first" as const, entered: true, dropped: true, relearn: true };
  assert.deepEqual(sheet(one, { res: all, wrongForm: true })!.notes, [
    { code: "ex.forms.wrongForm" },
    { code: "fb.completed", days: 4 },
    { code: "fb.entered" },
    { code: "fb.dropped" },
    { code: "fb.relearn" },
  ]);
  // a forms word: its own note for reaching the last step; a wrong form in a sentence or typed shows its slot
  h.S.learn.progress[SEIN] = word(7, { intervalDays: 2, due: E.addDays(TODAY, 2), ...memory(TODAY) });
  const fs = exOf(SEIN, "fs") as Extract<Exercise, { screen: "fs" }>;
  const sfs = sheet(fs, { given: "war", res: { entered: true } })!;
  assert.deepEqual(sfs.table, { kind: "slot", need: fs.slot, perf: false });
  assert.deepEqual(sfs.compare, { given: "war", right: fs.target, lang: "de" });
  assert.deepEqual(sfs.notes, [{ code: "fb.formsEntered" }]);
  assert.equal(sheet(fs, { correct: true })!.table, null);
  const ft = exOf(SEIN, "ft") as Extract<Exercise, { screen: "ft" }>;
  assert.deepEqual(sheet(ft, { given: "bin" }, "drill")!.table, { kind: "slot", need: ft.slot, perf: false });
  // no sheet without an answer, nor for a drill's right answer
  assert.equal(sheet(one, { correct: true, quiet: true }, "drill"), null);
  assert.equal(sheetOf(c, { mode: "learn", ex: one, fb: null, done: false, relearned: 0 }), null);
  assert.equal(badgeOf(c, { mode: "learn", ex: null, fb: null, done: true, relearned: 0 }), null);
});

test("the sheet after a sitting: passed with the forms path entered, not all right, dropped (sittingFeedbackHTML)", async () => {
  const h = await harness({ storage: BOTH });
  const c = { S: h.S, catalog: catalogOf(h.S) };
  h.S.learn.progress[SEIN] = word(6);
  h.startOne(SEIN, "ft");
  const ft = sitting(h);
  const [a, b] = ft.sit.slots as [F.Slot, F.Slot];
  const sheet = (correct: boolean, res: Feedback["res"]) =>
    sheetOf(c, {
      mode: "learn",
      ex: ft,
      fb: { correct, res, given: null, unknown: false, wrongForm: false, sitting: true },
      done: false,
      relearned: 0,
    })!;
  ft.sit.results = [
    { slot: a, ok: true, given: "bin" },
    { slot: b, ok: true, given: "bist" },
  ];
  const passed = sheet(true, { passed: true, entered: true });
  assert.equal(passed.head, "sit.right");
  assert.equal(passed.tone, "good");
  assert.deepEqual(passed.notes, [{ code: "sit.passed" }, { code: "fb.formsEntered" }]);
  assert.deepEqual(passed.table, {
    kind: "results",
    results: { [a]: { ok: true, given: "bin" }, [b]: { ok: true, given: "bist" } },
  });
  assert.equal(passed.compare, null);
  assert.equal(passed.sentence, null);
  assert.deepEqual(sheet(true, { passed: true, entered: false }).notes, [{ code: "sit.passed" }]);
  ft.sit.results[1] = { slot: b, ok: false, given: "bin" };
  const again = sheet(false, { passed: false, entered: false });
  assert.equal(again.head, "sit.wrong");
  assert.equal(again.tone, "bad");
  assert.deepEqual(again.notes, [{ code: "sit.again" }]);
  const dropped = sheet(false, { dropped: true });
  assert.equal(dropped.head, "fb.wrong");
  assert.deepEqual(dropped.notes, [{ code: "fb.dropped" }]);
});

test("hints: a sentence's translation opens and closes, and all close at the next exercise (hint, advance)", async () => {
  const h = await harness();
  h.startOne(WOHNUNG, "1", "learn");
  const key = `${WOHNUNG}:0`;
  h.app.run.hint(key);
  assert.deepEqual([...view(h)!.hints], [key]);
  h.app.run.hint(key);
  assert.deepEqual([...view(h)!.hints], []);
  h.app.run.hint(key);
  h.app.run.dontKnow();
  assert.deepEqual([...view(h)!.hints], [key]); // the sheet shows the sentence as it was
  h.app.run.next();
  assert.deepEqual([...view(h)!.hints], []);
  h.app.run.hint(key);
  h.startOne(WOHNUNG, "1", "learn");
  assert.deepEqual([...view(h)!.hints], []);
});

test("showing home during a run wakes nothing; back in the foreground during a run notifies nothing (viewHome, visibilitychange)", async () => {
  const h = await harness();
  const id = h.app.debug!.order().find((x) => x !== WOHNUNG)!;
  h.startOne(WOHNUNG, "1", "learn");
  h.S.learn.progress[id] = word(5, { intervalDays: 3, due: TODAY, ...memory(ago(3)) });
  let n = -1;
  const stop = h.app.shell.state.subscribe(() => n++);
  h.app.shell.visibility(true);
  assert.equal(n, 0);
  h.app.run.hint("x"); // a command during the run: views are drawn, home is not
  assert.equal(n, 1);
  assert.equal(h.S.learn.progress[id].due, TODAY);
  h.app.run.close(); // home shows
  assert.equal(h.S.learn.progress[id].due, null);
  stop();
});

test("an answer writes learn once: the answer and the next exercise together (one write per command)", async () => {
  const h = await harness();
  h.app.run.start("learn");
  h.app.run.cardNext(); // the level-0 card: the answer and the next exercise
  h.writes.length = 0;
  h.app.run.cardNext();
  assert.deepEqual(h.writes, ["da1:v2:learn", "da1:v2:days"]);
  assert.equal(h.kv.get("da1:v2:learn"), JSON.stringify(encodeLearn(h.S.learn)));
  // a judged answer: once with the answer, once more with "next" (the next exercise)
  h.startOne(WOHNUNG, "1", "learn");
  h.writes.length = 0;
  h.app.run.dontKnow();
  assert.deepEqual(h.writes, ["da1:v2:learn", "da1:v2:days"]);
});

test("a save that fails shows its toast once per visit; the app goes on (DESIGN 21)", async () => {
  const h = await harness();
  h.storage.fail = true;
  h.app.run.start("learn");
  assert.deepEqual(h.value(h.app.shell.state).toast, { code: "save.fail" });
  assert.ok(view(h)!.ex, "the run goes on");
  h.timers.advance(5000);
  h.app.run.cardNext();
  assert.equal(h.value(h.app.shell.state).toast, null, "not again in this visit");
  h.storage.fail = false;
  h.app.run.cardNext();
  assert.equal(h.kv.get("da1:v2:learn"), JSON.stringify(encodeLearn(h.S.learn)), "written again once storage works");
});

test("a time save that fails draws nothing; the next change signal shows the toast, once per visit (DESIGN 21)", async () => {
  const h = await harness();
  h.app.time.interacted();
  h.storage.fail = true;
  h.clock.shifted += 5000;
  h.app.time.interacted(); // the time added is saved: it fails
  h.clock.shifted += 5000;
  h.app.time.interacted(); // not saved yet
  h.app.shell.visibility(false); // saved on the way to the background: it fails too
  assert.equal(h.value(h.app.shell.state).toast, null);
  h.app.shell.visibility(true);
  h.app.run.start("learn");
  assert.deepEqual(h.value(h.app.shell.state).toast, { code: "save.fail" });
  h.timers.advance(5000);
  h.app.run.cardNext();
  assert.equal(h.value(h.app.shell.state).toast, null, "still once per visit");
});

test("a time save that fails while a command waits is told when the command ends, though storage works again (DESIGN 21)", async () => {
  const h = await harness({ storage: {} });
  h.app.time.interacted();
  h.storage.fail = true;
  const chosen = h.app.shell.welcomeOn(); // marks the settings, then waits for the set
  h.clock.shifted += 5000;
  h.app.time.interacted(); // a tap while the set loads: its time save takes the settings with it and fails
  h.storage.fail = false;
  await chosen;
  assert.deepEqual(h.value(h.app.shell.state).toast, { code: "save.fail" });
});

test("a save that fails on the way to the background is told when the page is shown again (DESIGN 21)", async () => {
  const h = await harness();
  h.app.time.interacted();
  h.clock.shifted += 5000;
  h.app.time.interacted(); // the time added is saved
  h.clock.shifted += 5000;
  h.app.time.interacted(); // not saved yet
  h.storage.fail = true;
  h.app.shell.visibility(false);
  h.storage.fail = false;
  assert.equal(h.value(h.app.shell.state).toast, null);
  h.app.shell.visibility(true);
  assert.deepEqual(h.value(h.app.shell.state).toast, { code: "save.fail" });
});

test("a failed save is not told while the page is hidden: the toast waits until the learner is back (DESIGN 21.1)", async () => {
  for (const inRun of [false, true]) {
    const h = await harness();
    const toast = () => h.value(h.app.shell.state).toast;
    h.app.time.interacted();
    h.clock.shifted += 5000;
    h.app.time.interacted(); // the time added is saved
    h.clock.shifted += 5000;
    h.app.time.interacted(); // not saved yet
    h.app.shell.route("#settings");
    h.app.settings.askReset();
    h.app.settings.reset(); // a toast on the screen
    h.app.shell.route("#learn");
    if (inRun) h.app.run.start("learn");
    assert.deepEqual(toast(), { code: "reset.toast" });
    h.storage.fail = true;
    h.app.shell.visibility(false);
    h.storage.fail = false;
    h.timers.advance(10_000); // that toast ends while the page is hidden: a change signal nobody sees
    assert.equal(toast(), null);
    h.app.shell.visibility(true);
    if (inRun) h.app.run.cardNext(); // the page shown again draws nothing in a run: its next command does
    assert.deepEqual(toast(), { code: "save.fail" }, inRun ? "in a run" : "at home");
  }
});

test("storage that fails all the time: the toast shows at the first change signal and never again in the visit (DESIGN 21)", async () => {
  const h = await harness();
  const toasts: unknown[] = [];
  h.app.shell.state.subscribe(({ toast }) => {
    if (toast && toast !== toasts.at(-1)) toasts.push(toast);
  });
  h.storage.fail = true;
  h.app.time.interacted();
  h.clock.shifted += 5000;
  h.app.time.interacted();
  h.app.shell.route("#words"); // saves nothing itself
  assert.deepEqual(toasts, [{ code: "save.fail" }]);
  h.timers.advance(5000); // the toast ends: a change signal that is no command
  h.app.shell.route("#learn");
  h.app.run.start("learn");
  h.app.run.cardNext();
  h.app.run.close();
  h.app.shell.visibility(false);
  h.app.shell.visibility(true);
  h.app.shell.route("#words");
  assert.equal(toasts.length, 1);
});
