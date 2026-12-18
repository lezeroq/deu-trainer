// "Put off for an hour" (DESIGN 17; src/app/run.ts, marks.ts): a card's last seven answers in the learning run (`wr`,
// stored with its state), the sheet's flag after three wrong of them, the card put off with an undo in the toast, and
// the runs that never touch `wr` or offer it.
// Usage: node --import ./tools/ts-register.mjs --test tools/app/snooze.test.ts   (or `make test`)
import assert from "node:assert/strict";
import test from "node:test";
import type { Exercise } from "../../src/app/exercise.ts";
import type { RunView } from "../../src/app/run.ts";
import { encodeLearn } from "../../src/data/stored.ts";
import * as E from "../../src/domain/engine.ts";
import { ago, memory, TODAY, word } from "../test-helpers.ts";
import { harness } from "./harness.ts";
import type { H } from "./harness.ts";

const WOHNUNG = "kurs-herbst:wohnung";
const SEIN = "verben-test:sein"; // a verb with every person irregular: a sitting asks several persons
const BOTH = { "da1:v2:settings": '{"sets":{"kurs-herbst":true,"verben-test":true}}' };
const NOUNS = ["wohnung", "Vermieter", "Nebenkosten", "arbeit", "Feierabend"].map((w) => `kurs-herbst:${w}`);

const view = (h: H): RunView | null => h.value(h.app.run.state);
const ex = (h: H): Exercise => view(h)!.ex!;
const offered = (h: H): boolean => view(h)!.canSnooze;
const toast = (h: H) => h.value(h.app.shell.state).toast;
const wr = (h: H, id = WOHNUNG): number | undefined => h.S.learn.progress[id]?.recentWrongBits;
// what is stored of `id` (the learn part of localStorage)
const stored = (h: H, id = WOHNUNG) =>
  (JSON.parse(h.kv.get("da1:v2:learn")!) as { progress: Record<string, { wr?: number }> }).progress[id];
// The level-1 choice of `id` in the learning run, answered right or wrong.
function choice(h: H, id: string, right: boolean): void {
  h.startOne(id, "1", "learn");
  const x = ex(h) as Extract<Exercise, { screen: "1" }>;
  h.app.run.choose(x.options.findIndex((o) => o.ok === right));
}
// Answers of `id` at level 1, "W" wrong and "R" right, oldest first; whether the sheet offers to put it off after each.
function answers(h: H, seq: string, id = WOHNUNG): boolean[] {
  return [...seq].map((x) => (choice(h, id, x === "R"), offered(h)));
}
// Three wrong answers in a row on `id`: the sheet offers to put it off.
function threeWrong(h: H, id: string): void {
  for (let i = 0; i < E.SNOOZE_AFTER; i++) {
    h.startOne(id, "1", "learn");
    h.app.run.dontKnow();
  }
  assert.equal(offered(h), true);
}

test("three wrong of the card's last seven answers bring the button, right answers in between or not", async () => {
  const h = await harness();
  h.S.learn.progress[WOHNUNG] = word(1);
  assert.equal(E.SNOOZE_AFTER, 3);
  assert.equal(E.SNOOZE_WINDOW, 7);
  choice(h, WOHNUNG, false);
  assert.equal(wr(h), 0b1);
  assert.equal(stored(h)!.wr, 0b1, "stored with the answer");
  assert.equal(offered(h), false);
  choice(h, WOHNUNG, true);
  assert.equal(offered(h), false, "never after a right answer");
  h.startOne(WOHNUNG, "1", "learn");
  h.app.run.dontKnow(); // "?" is a wrong answer
  assert.equal(offered(h), false, "two wrong");
  choice(h, WOHNUNG, true);
  choice(h, WOHNUNG, false);
  assert.equal(wr(h), 0b10101);
  assert.equal(offered(h), true, "W R W R W: the third wrong, right answers between them");
  assert.equal(h.kv.get("da1:v2:learn"), JSON.stringify(encodeLearn(h.S.learn)));
  choice(h, WOHNUNG, true);
  assert.equal(offered(h), false, "a right answer: no button");
  choice(h, WOHNUNG, false);
  assert.equal(offered(h), true, "four of the last seven");
  // only the last seven count: W R W R W R W, then R R R R R, then W W
  assert.deepEqual(answers(h, "RRRRR"), [false, false, false, false, false]);
  assert.equal(wr(h), 0b100000, "one wrong left of the last seven");
  assert.deepEqual(answers(h, "WW"), [false, false], "R R R R R W W: the older wrongs are out of the window");
  assert.deepEqual(answers(h, "W"), [true]);

  // the count is per card
  const p = await harness();
  const other = NOUNS[1]!;
  p.S.learn.progress[WOHNUNG] = word(1);
  p.S.learn.progress[other] = word(1);
  choice(p, WOHNUNG, false);
  choice(p, other, false);
  choice(p, WOHNUNG, false);
  choice(p, other, true);
  choice(p, WOHNUNG, false);
  assert.equal(offered(p), true, "wohnung: three, another card between them");
  choice(p, other, false);
  assert.equal(offered(p), false, "the other card: two");
  assert.deepEqual([wr(p), wr(p, other)], [0b111, 0b101]);

  // each question of a sitting counts: three wrong persons end the sitting (one step down) with the button
  const s = await harness({ storage: BOTH });
  s.S.learn.progress[SEIN] = word(5);
  s.startOne(SEIN, "fc", "learn");
  s.app.run.dontKnow();
  s.app.run.sitNext();
  s.app.run.dontKnow();
  s.app.run.sitNext();
  s.app.run.dontKnow();
  assert.equal(view(s)!.sheet!.head, "fb.wrong");
  assert.equal(wr(s, SEIN), 0b111);
  assert.equal(stored(s, SEIN)!.wr, 0b111);
  assert.equal(offered(s), true);
});

test("the plain card leaves wr: a level-1 card dropped to it keeps its two wrong answers", async () => {
  const h = await harness();
  h.S.learn.progress[WOHNUNG] = word(1);
  answers(h, "WW");
  assert.equal(h.S.learn.progress[WOHNUNG].step, 0, "two wrong at level 1: down to the plain card");
  h.startOne(WOHNUNG, "0", "learn");
  h.app.run.cardNext();
  assert.equal(h.S.learn.progress[WOHNUNG].answers, 3, "the card was answered");
  assert.equal(wr(h), 0b11, "and left wr as it was");
  assert.deepEqual(answers(h, "W"), [true], "the next wrong is the third");
});

test("wr is stored: after a restart the third wrong answer still brings the button", async () => {
  const h = await harness();
  h.S.learn.progress[WOHNUNG] = word(1);
  answers(h, "WRW");
  h.app.run.close();
  const r = await harness({ storage: Object.fromEntries(h.kv) });
  assert.equal(wr(r), 0b101, "read back");
  assert.deepEqual(answers(r, "W"), [true]);
});

test("the button puts the card off for an hour without counting an answer; undo restores it", async () => {
  const h = await harness();
  const o = h.app.debug!.order();
  for (const id of o.slice(1)) h.S.learn.progress[id] = word(2, { nextTick: 0 });
  h.S.learn.progress[WOHNUNG] = word(1);
  threeWrong(h, WOHNUNG);
  const before = structuredClone(h.S.learn.progress[WOHNUNG]);
  const tick = h.S.learn.tick;
  const days = JSON.stringify(h.S.days);
  const seq = view(h)!.seq;
  h.app.run.snooze();
  const { recentWrongBits: last, ...rest } = before;
  assert.equal(last, 0b111);
  const e = h.S.learn.progress[WOHNUNG];
  assert.deepEqual(
    e,
    { ...rest, snoozedUntilMs: h.clock.shifted + E.SNOOZE_MS },
    "snoozedUntilMs set, recentWrongBits gone: step, mistakes, nextTick stay",
  );
  assert.equal(h.S.learn.tick, tick, "no tick");
  assert.equal(JSON.stringify(h.S.days), days, "nothing counted in the day");
  assert.equal(h.kv.get("da1:v2:learn"), JSON.stringify(encodeLearn(h.S.learn)), "stored at once");
  assert.equal(view(h)!.seq, seq + 1, "the run moves on");
  assert.notEqual(ex(h).id, WOHNUNG);
  assert.equal(view(h)!.fb, null);
  assert.deepEqual(toast(h), { code: "snooze.toast", undo: "snooze" });

  h.app.run.undoSnooze();
  assert.deepEqual(h.S.learn.progress[WOHNUNG], before, "undo: the state before the tap, wr included");
  assert.equal(h.kv.get("da1:v2:learn"), JSON.stringify(encodeLearn(h.S.learn)));
  assert.equal(toast(h), null);
  assert.equal(JSON.stringify(h.S.days), days);
  choice(h, WOHNUNG, false);
  assert.equal(offered(h), true, "undo also gives back the last answers");

  // put off again; the next answer ends the undo; an hour later the card is back
  h.app.run.snooze();
  const sn = h.S.learn.progress[WOHNUNG].snoozedUntilMs!;
  h.app.run.cardNext();
  h.app.run.dontKnow();
  h.app.run.next();
  h.app.run.undoSnooze(); // offered until the next answer only
  assert.equal(h.S.learn.progress[WOHNUNG].snoozedUntilMs, sn);
  assert.equal(wr(h), undefined);
  choice(h, WOHNUNG, false);
  assert.equal(offered(h), false, "the last answers start afresh after putting off");
  assert.equal(wr(h), 0b1);
  assert.equal(h.S.learn.progress[WOHNUNG].snoozedUntilMs, undefined, "an answer ends the put-off");
});

test("the last card put off ends the run for now; its undo brings it back; after the hour it is asked again", async () => {
  const h = await harness();
  const o = h.app.debug!.order();
  for (const id of o)
    h.S.learn.progress[id] = word(5, { intervalDays: 3, due: E.addDays(TODAY, 2), ...memory(ago(3)) });
  h.S.learn.progress[WOHNUNG] = word(1);
  threeWrong(h, WOHNUNG);
  h.app.run.snooze();
  assert.equal(view(h)!.done, true, "nothing else is active");
  assert.equal(h.value(h.app.home.state).queue.active, 0, "home counts it in no level");
  h.app.run.undoSnooze();
  assert.equal(view(h)!.done, false);
  assert.equal(ex(h).id, WOHNUNG, "advance: the engine picks it again");
  threeWrong(h, WOHNUNG);
  h.app.run.snooze();
  assert.equal(view(h)!.done, true);
  h.app.run.close();
  h.clock.shifted += E.SNOOZE_MS;
  h.sync(); // the hour passes without a command: home shows it at the next one
  assert.equal(h.value(h.app.home.state).queue.active, 1);
  h.app.run.start("learn");
  assert.equal(ex(h).id, WOHNUNG);
});

test("RANDOM, a drill and a one-off exercise never touch wr or offer it, nor does a right answer", async () => {
  // RANDOM: the one learned word, with one wrong of its last answers, answered wrong again and again
  const h = await harness();
  for (const id of h.app.debug!.order()) h.S.learn.progress[id] = word(5, { due: E.addDays(TODAY, 1) });
  h.S.learn.progress[WOHNUNG] = word(5, {
    intervalDays: 3,
    due: E.addDays(TODAY, 2),
    ...memory(ago(1)),
    recentWrongBits: 0b1,
  });
  h.app.run.start("random");
  for (let i = 0; i < 4; i++) {
    assert.equal(ex(h).id, WOHNUNG);
    h.app.run.dontKnow();
    assert.equal(wr(h), 0b1, "RANDOM leaves wr");
    assert.equal(offered(h), false);
    const before = JSON.stringify(h.S);
    h.app.run.snooze();
    assert.equal(JSON.stringify(h.S), before, "no button, no put-off");
    h.app.run.next();
  }
  h.startOne(WOHNUNG, "5", "learn");
  h.app.run.dontKnow();
  assert.equal(offered(h), false, "RANDOM's mistakes were not counted");
  assert.equal(wr(h), 0b11);

  // try (?debug's one-off exercise)
  for (let i = 0; i < 3; i++) {
    h.startOne(WOHNUNG, "1");
    h.app.run.dontKnow();
    assert.equal(offered(h), false);
    assert.equal(wr(h), 0b11, "try leaves wr");
  }

  // a drill: ten wrong answers over five items, some item twice or more
  const d = await harness({ storage: BOTH });
  for (const id of NOUNS)
    d.S.learn.progress[id] = word(5, { intervalDays: 3, due: E.addDays(TODAY, 2), ...memory(ago(3)) });
  d.app.shell.route("#drills");
  d.app.run.startDrill("articles");
  const wrong = new Map<string, number>();
  for (let i = 0; i < 10 && view(d)?.mode === "drill"; i++) {
    const x = ex(d) as Extract<Exercise, { screen: "art" }>;
    d.app.run.artAnswer(x.art!.options.find((a) => !x.art!.right.includes(a))!);
    wrong.set(x.id, (wrong.get(x.id) ?? 0) + 1);
    assert.equal(offered(d), false);
    assert.equal(wr(d, x.id), undefined, "a drill leaves wr");
    d.app.run.next();
  }
  assert.ok(
    Math.max(...wrong.values()) >= 2,
    `a card answered wrong twice in the drill (${[...wrong.values()].join(", ")})`,
  );
  d.app.run.close();
  for (const id of NOUNS) {
    d.startOne(id, "5", "learn");
    d.app.run.dontKnow();
    assert.equal(offered(d), false, `${id}: the drill's mistakes were not counted`);
  }

  // right answers: never the button
  const r = await harness();
  r.S.learn.progress[WOHNUNG] = word(1);
  threeWrong(r, WOHNUNG);
  choice(r, WOHNUNG, true);
  assert.equal(offered(r), false);
});

test("undo also takes back the new words the put-off let in, unless answered or on the screen (DESIGN 17, 6.2)", async () => {
  // five young words (wohnung among them), the rest new: the put-off leaves four, too few, and a batch comes in
  const setUp = async (at: number): Promise<H> => {
    const h = await harness({ storage: BOTH });
    for (const id of NOUNS) h.S.learn.progress[id] = word(1, { nextTick: at });
    threeWrong(h, WOHNUNG);
    return h;
  };
  // the next card is one of the young words: every new word goes again
  const h = await setUp(-100);
  const before = Object.keys(h.S.learn.progress).sort();
  h.app.run.snooze();
  const added = Object.keys(h.S.learn.progress).filter((id) => !before.includes(id));
  assert.equal(added.length, E.BATCH);
  assert.ok(NOUNS.slice(1).includes(ex(h).id));
  h.app.run.undoSnooze();
  assert.deepEqual(Object.keys(h.S.learn.progress).sort(), before);
  assert.equal(h.S.learn.progress[WOHNUNG]!.snoozedUntilMs, undefined);
  assert.equal(h.kv.get("da1:v2:learn"), JSON.stringify(encodeLearn(h.S.learn)));

  // the next card is a new word: it stays, the others go
  const k = await setUp(1000);
  const keys = Object.keys(k.S.learn.progress);
  k.app.run.snooze();
  const shown = ex(k).id;
  assert.ok(!keys.includes(shown), "a new word is on the screen");
  k.app.run.undoSnooze();
  assert.deepEqual(Object.keys(k.S.learn.progress).sort(), [...keys, shown].sort());
});

test('"Уже знаю", "Учить заново" and a reset clear wr with the card\'s state', async () => {
  const h = await harness();
  h.S.learn.progress[WOHNUNG] = word(1);
  choice(h, WOHNUNG, false);
  choice(h, WOHNUNG, false);
  h.startOne(WOHNUNG, "1", "learn");
  h.app.run.knowNow();
  assert.equal(wr(h), undefined, '"Уже знаю": wr removed');
  assert.equal(stored(h)!.wr, undefined);
  h.app.run.undoKnown();
  assert.equal(wr(h), 0b11, "its undo gives it back");
  h.startOne(WOHNUNG, "1", "learn");
  h.app.run.knowNow();
  assert.equal(wr(h), undefined);
  choice(h, WOHNUNG, false);
  assert.equal(offered(h), false, '"Уже знаю": one wrong since');
  choice(h, WOHNUNG, false);
  h.app.run.close();
  h.app.shell.route("#words");
  h.app.words.open(WOHNUNG);
  h.app.words.relearn(WOHNUNG);
  assert.equal(h.S.learn.progress[WOHNUNG], undefined, '"Учить заново": the state gone, wr with it');
  choice(h, WOHNUNG, false);
  assert.equal(offered(h), false, '"Учить заново": one wrong since');
  choice(h, WOHNUNG, false);
  choice(h, WOHNUNG, false);
  assert.equal(offered(h), true);
  // a reset of the progress (Settings)
  h.app.run.close();
  h.app.shell.route("#settings");
  h.app.settings.askReset();
  h.app.settings.reset();
  assert.equal(h.S.learn.progress[WOHNUNG], undefined);
  choice(h, WOHNUNG, false);
  assert.equal(offered(h), false, "a reset: one wrong since");
  assert.equal(wr(h), 0b1);
});
