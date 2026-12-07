// "Put off for an hour" (DESIGN 17; src/app/run.ts, marks.ts): the wrong answers in a row of a card in the learning
// run, the sheet's flag after the third, the card put off with an undo in the toast, and the runs that never offer it.
// Usage: node --import ./tools/ts-register.mjs --test tools/app/snooze.test.ts   (or `make test`)
import assert from "node:assert/strict";
import test from "node:test";
import type { Exercise } from "../../src/app/exercise.ts";
import { SNOOZE_AFTER } from "../../src/app/run.ts";
import type { RunView } from "../../src/app/run.ts";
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
// The level-1 choice of `id` in the learning run, answered right or wrong.
function choice(h: H, id: string, right: boolean): void {
  h.startOne(id, "1", "learn");
  const x = ex(h) as Extract<Exercise, { screen: "1" }>;
  h.app.run.choose(x.options.findIndex((o) => o.ok === right));
}
// Three wrong answers in a row on `id`: the sheet offers to put it off.
function threeWrong(h: H, id: string): void {
  for (let i = 0; i < SNOOZE_AFTER; i++) {
    h.startOne(id, "1", "learn");
    h.app.run.dontKnow();
  }
  assert.equal(offered(h), true);
}

test("three wrong answers in a row bring the button; a right one in between starts the count again", async () => {
  const h = await harness();
  h.S.learn.progress[WOHNUNG] = word(1);
  assert.equal(SNOOZE_AFTER, 3);
  choice(h, WOHNUNG, false);
  assert.equal(offered(h), false);
  h.startOne(WOHNUNG, "1", "learn");
  h.app.run.dontKnow(); // "?" is a wrong answer
  assert.equal(offered(h), false);
  choice(h, WOHNUNG, true); // a right answer: the count goes back to 0, and no button after it
  assert.equal(offered(h), false);
  choice(h, WOHNUNG, false);
  choice(h, WOHNUNG, false);
  assert.equal(offered(h), false, "two in a row since the right answer");
  choice(h, WOHNUNG, false);
  assert.equal(offered(h), true, "the third in a row");
  choice(h, WOHNUNG, false);
  assert.equal(offered(h), true, "and every one after it");
  // the level-0 card is a right answer
  h.startOne(WOHNUNG, "0", "learn");
  h.app.run.cardNext();
  choice(h, WOHNUNG, false);
  assert.equal(offered(h), false);
  // the count is per card
  const other = NOUNS[1]!;
  h.S.learn.progress[other] = word(1);
  choice(h, WOHNUNG, false);
  choice(h, other, false);
  choice(h, WOHNUNG, false);
  assert.equal(offered(h), true, "wohnung: three in a row, another card between them");
  choice(h, other, false);
  assert.equal(offered(h), false, "the other card: two");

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
  assert.equal(offered(s), true);
});

test("the button puts the card off for an hour without counting an answer; undo restores it", async () => {
  const h = await harness();
  const o = h.app.debug!.order();
  for (const id of o.slice(1)) h.S.learn.progress[id] = word(2, { at: 0 });
  h.S.learn.progress[WOHNUNG] = word(1);
  threeWrong(h, WOHNUNG);
  const before = structuredClone(h.S.learn.progress[WOHNUNG]);
  const tick = h.S.learn.tick;
  const days = JSON.stringify(h.S.days);
  const seq = view(h)!.seq;
  h.app.run.snooze();
  const e = h.S.learn.progress[WOHNUNG];
  assert.deepEqual(e, { ...before, sn: h.clock.shifted + E.SNOOZE_MS }, "only sn: step, mistakes, at stay");
  assert.equal(h.S.learn.tick, tick, "no tick");
  assert.equal(JSON.stringify(h.S.days), days, "nothing counted in the day");
  assert.equal(h.kv.get("da1:v2:learn"), JSON.stringify(h.S.learn), "stored at once");
  assert.equal(view(h)!.seq, seq + 1, "the run moves on");
  assert.notEqual(ex(h).id, WOHNUNG);
  assert.equal(view(h)!.fb, null);
  assert.deepEqual(toast(h), { code: "snooze.toast", undo: "snooze" });

  h.app.run.undoSnooze();
  assert.deepEqual(h.S.learn.progress[WOHNUNG], before, "undo: the state before the tap");
  assert.equal(h.kv.get("da1:v2:learn"), JSON.stringify(h.S.learn));
  assert.equal(toast(h), null);
  assert.equal(JSON.stringify(h.S.days), days);
  choice(h, WOHNUNG, false);
  assert.equal(offered(h), true, "undo also gives back the wrong answers in a row");

  // put off again; the next answer ends the undo; an hour later the card is back
  h.app.run.snooze();
  const sn = h.S.learn.progress[WOHNUNG].sn!;
  h.app.run.cardNext();
  h.app.run.dontKnow();
  h.app.run.next();
  h.app.run.undoSnooze(); // offered until the next answer only
  assert.equal(h.S.learn.progress[WOHNUNG].sn, sn);
  choice(h, WOHNUNG, false);
  assert.equal(offered(h), false, "the count starts again at 0 after putting off");
  assert.equal(h.S.learn.progress[WOHNUNG].sn, undefined, "an answer ends the put-off");
});

test("the last card put off ends the run for now; its undo brings it back; after the hour it is asked again", async () => {
  const h = await harness();
  const o = h.app.debug!.order();
  for (const id of o) h.S.learn.progress[id] = word(5, { iv: 3, due: E.addDays(TODAY, 2), ...memory(ago(3)) });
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
  assert.equal(h.value(h.app.home.state).queue.active, 1);
  h.app.run.start("learn");
  assert.equal(ex(h).id, WOHNUNG);
});

test("RANDOM, a drill and a one-off exercise never count or offer it, nor does a right answer", async () => {
  // RANDOM: the one learned word answered wrong again and again
  const h = await harness();
  for (const id of h.app.debug!.order()) h.S.learn.progress[id] = word(5, { due: E.addDays(TODAY, 1) });
  h.S.learn.progress[WOHNUNG] = word(5, { iv: 3, due: E.addDays(TODAY, 2), ...memory(ago(1)) });
  h.app.run.start("random");
  for (let i = 0; i < 4; i++) {
    assert.equal(ex(h).id, WOHNUNG);
    h.app.run.dontKnow();
    assert.equal(offered(h), false);
    const before = JSON.stringify(h.S);
    h.app.run.snooze();
    assert.equal(JSON.stringify(h.S), before, "no button, no put-off");
    h.app.run.next();
  }
  h.startOne(WOHNUNG, "5", "learn");
  h.app.run.dontKnow();
  assert.equal(offered(h), false, "RANDOM's mistakes were not counted");

  // try (?debug's one-off exercise)
  for (let i = 0; i < 3; i++) {
    h.startOne(WOHNUNG, "1");
    h.app.run.dontKnow();
    assert.equal(offered(h), false);
  }

  // a drill: ten wrong answers over five items, some item twice or more
  const d = await harness({ storage: BOTH });
  for (const id of NOUNS) d.S.learn.progress[id] = word(5, { iv: 3, due: E.addDays(TODAY, 2), ...memory(ago(3)) });
  d.app.shell.route("#drills");
  d.app.run.startDrill("articles");
  const wrong = new Map<string, number>();
  for (let i = 0; i < 10 && view(d)?.mode === "drill"; i++) {
    const x = ex(d) as Extract<Exercise, { screen: "art" }>;
    d.app.run.artAnswer(x.art!.options.find((a) => !x.art!.right.includes(a))!);
    wrong.set(x.id, (wrong.get(x.id) ?? 0) + 1);
    assert.equal(offered(d), false);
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
    for (const id of NOUNS) h.S.learn.progress[id] = word(1, { at });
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
  assert.equal(h.S.learn.progress[WOHNUNG]!.sn, undefined);
  assert.equal(h.kv.get("da1:v2:learn"), JSON.stringify(h.S.learn));

  // the next card is a new word: it stays, the others go
  const k = await setUp(1000);
  const keys = Object.keys(k.S.learn.progress);
  k.app.run.snooze();
  const shown = ex(k).id;
  assert.ok(!keys.includes(shown), "a new word is on the screen");
  k.app.run.undoSnooze();
  assert.deepEqual(Object.keys(k.S.learn.progress).sort(), [...keys, shown].sort());
});

test('"Уже знаю" and "Учить заново" start the count of wrong answers in a row again', async () => {
  const h = await harness();
  h.S.learn.progress[WOHNUNG] = word(1);
  choice(h, WOHNUNG, false);
  choice(h, WOHNUNG, false);
  h.startOne(WOHNUNG, "1", "learn");
  h.app.run.knowNow();
  h.S.learn.progress[WOHNUNG] = word(1);
  choice(h, WOHNUNG, false);
  assert.equal(offered(h), false, '"Уже знаю": the count was 0');
  choice(h, WOHNUNG, false);
  h.app.run.close();
  h.app.shell.route("#words");
  h.app.words.open(WOHNUNG);
  h.app.words.relearn(WOHNUNG);
  assert.equal(h.S.learn.progress[WOHNUNG], undefined);
  choice(h, WOHNUNG, false);
  assert.equal(offered(h), false, '"Учить заново": the count was 0');
  choice(h, WOHNUNG, false);
  choice(h, WOHNUNG, false);
  assert.equal(offered(h), true);
});
