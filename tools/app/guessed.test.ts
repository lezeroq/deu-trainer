// "Guessed" (DESIGN 25; src/app/flow.ts takeBack, run.ts guessed): the sheet of a right answer in learn or RANDOM
// takes the answer back as "?". Each case runs twice from the same start, once right and "Guessed", once "?" and
// "next", and the stored progress, days and skills must come out the same (the answered word's gap aside: a draw).
// Usage: node --import ./tools/ts-register.mjs --test tools/app/guessed.test.ts   (or `make test`)
import assert from "node:assert/strict";
import test from "node:test";
import type { Exercise } from "../../src/app/exercise.ts";
import type { RunView } from "../../src/app/run.ts";
import * as D from "../../src/domain/drills.ts";
import * as E from "../../src/domain/engine.ts";
import { ago, memory, TODAY, word } from "../test-helpers.ts";
import { harness } from "./harness.ts";
import type { H } from "./harness.ts";

const WOHNUNG = "kurs-herbst:wohnung"; // die Wohnung
const SEIN = "verben-test:sein"; // a verb with a sitting
const BOTH = { "da1:v2:settings": '{"sets":{"kurs-herbst":true,"verben-test":true}}' };

const view = (h: H): RunView => h.value(h.app.run.state)!;
const ex = (h: H): Exercise => view(h).ex!;
const snapshot = (h: H): string => JSON.stringify([h.S, h.writes, view(h).ex, view(h).fb, view(h).seq]);

// Every other word of the order in the queue at level 2, so the run has a next exercise.
function queue(h: H): void {
  for (const id of h.app.debug!.order()) h.S.learn.progress[id] = word(2, { nextTick: 0 });
}
// The level-1 choice answered right.
function chooseRight(h: H): void {
  const x = ex(h) as Extract<Exercise, { screen: "1" }>;
  h.app.run.choose(x.options.findIndex((o) => o.ok));
}
// Level 5 or 5a typed right, the article with it on 5a.
function typeRight(h: H): void {
  const x = ex(h) as Extract<Exercise, { screen: "5" | "5a" }>;
  assert.equal(h.app.run.submitTyped((x.screen === "5a" ? "die " : "") + x.target), null);
}
// The stored learn, days and skills; the gap of `id` after a wrong answer is a draw of GAP_BAD, set to 0 here.
function stored(h: H, id: string): string {
  const learn = JSON.parse(h.kv.get("da1:v2:learn")!) as { tick: number; progress: Record<string, { at: number }> };
  const gap = learn.progress[id]!.at - learn.tick;
  assert.ok(gap >= E.GAP_BAD[0] && gap <= E.GAP_BAD[1], `a wrong answer's gap: ${gap}`);
  learn.progress[id]!.at = 0;
  return JSON.stringify([learn, h.kv.get("da1:v2:days"), h.kv.get("da1:v2:skills") ?? "{}"]);
}

// Twins from the same start: `start` opens the exercise of `id`, `right` answers it right. One presses "Guessed", the
// other answers "?" and goes on. Returns the guessed one.
async function twins(
  id: string,
  start: (h: H) => void,
  right: (h: H) => void,
  storage?: Record<string, string>,
): Promise<{ g: H; q: H }> {
  const [g, q] = [await harness({ storage }), await harness({ storage })];
  for (const h of [g, q]) start(h);
  right(g);
  assert.equal(view(g).fb!.correct, true);
  assert.equal(view(g).canGuess, true);
  assert.equal(view(g).canSnooze, false);
  const seq = view(g).seq;
  g.app.run.guessed();
  q.app.run.dontKnow();
  assert.equal(view(q).fb!.unknown, true);
  q.app.run.next();
  assert.equal(stored(g, id), stored(q, id));
  assert.deepEqual(g.S.skills, q.S.skills);
  assert.equal(view(g).seq, seq + 1, "the next exercise");
  assert.equal(view(g).fb, null, "no sheet");
  assert.equal(g.value(g.app.shell.state).toast, null, "no toast");
  assert.equal(ex(g).id, ex(q).id);
  assert.deepEqual([view(g).day, view(g).relearned], [view(q).day, view(q).relearned]);
  return { g, q };
}

test("a right choice at level 1 taken back: one mistake at the step, as '?'", async () => {
  const { g } = await twins(
    WOHNUNG,
    (h) => {
      queue(h);
      h.S.learn.progress[WOHNUNG] = word(1);
      h.startOne(WOHNUNG, "1", "learn");
    },
    chooseRight,
  );
  const e = g.S.learn.progress[WOHNUNG]!;
  assert.deepEqual([e.step, e.mistakes, e.answers, e.wrongAnswers, e.recentWrongBits], [1, 1, 1, 1, 0b1]);
  assert.notEqual(ex(g).id, WOHNUNG);
});

test("the second miss at a step drops a level, as '?' would have", async () => {
  const { g } = await twins(
    WOHNUNG,
    (h) => {
      queue(h);
      h.S.learn.progress[WOHNUNG] = word(1, { mistakes: E.DROP_AFTER - 1 });
      h.startOne(WOHNUNG, "1", "learn");
    },
    chooseRight,
  );
  assert.deepEqual([g.S.learn.progress[WOHNUNG]!.step, g.S.learn.progress[WOHNUNG]!.mistakes], [0, 0]);
});

test("a right answer that completed the review stage: back in the queue, nothing learned today, no skill", async () => {
  const { g } = await twins(
    WOHNUNG,
    (h) => {
      queue(h);
      h.S.learn.progress[WOHNUNG] = word(5, { reviewBits: E.BIT_GAP });
      h.startOne(WOHNUNG, "5a", "learn");
    },
    (h) => {
      typeRight(h);
      const e = h.S.learn.progress[WOHNUNG]!;
      assert.equal(view(h).fb!.res.completed, "first", "learned: it rests");
      assert.ok(e.due && e.stability && e.lastReviewDay);
      assert.equal(h.S.days[TODAY]!.learned, 1);
      assert.equal(h.S.skills.articles!.days[TODAY]!.n, 1, "the article counted");
    },
  );
  const e = g.S.learn.progress[WOHNUNG]!;
  assert.deepEqual([e.step, e.due, e.mistakes, e.reviewBits, e.intervalDays], [5, null, 1, E.BIT_GAP, 0]);
  assert.equal(e.stability, undefined, "no memory state");
  assert.equal(g.S.days[TODAY]!.learned, 0);
  assert.deepEqual(g.S.skills, {}, "'?' is no graded answer");
});

test("a learned word's review taken back: the memory state as after a wrong review", async () => {
  await twins(
    WOHNUNG,
    (h) => {
      queue(h);
      h.S.learn.progress[WOHNUNG] = word(5, { intervalDays: 3, due: null, ...memory(ago(3)) });
      h.startOne(WOHNUNG, "5", "learn");
    },
    (h) => {
      typeRight(h);
      assert.equal(view(h).fb!.res.completed, "later");
    },
  );
});

test("RANDOM: a right answer taken back sends the word to learning again, as a wrong RANDOM answer", async () => {
  const { g } = await twins(
    WOHNUNG,
    (h) => {
      for (const id of h.app.debug!.order()) h.S.learn.progress[id] = word(5, { due: E.addDays(TODAY, 1) });
      h.S.learn.progress[WOHNUNG] = word(5, { intervalDays: 3, due: E.addDays(TODAY, 2), ...memory(ago(1)) });
      h.app.run.start("random");
      assert.equal(ex(h).id, WOHNUNG);
    },
    typeRight,
  );
  const e = g.S.learn.progress[WOHNUNG]!;
  assert.deepEqual([e.step, e.due, e.wrongAnswers, view(g).relearned], [5, null, 1, 1]);
  assert.equal(view(g).mode, "random");
});

test("no button, and the command does nothing: a wrong answer, the card, a sitting, a drill, try, the peek", async (t) => {
  const h = await harness({ storage: BOTH });
  queue(h);
  const same = (what: string): void => {
    assert.equal(view(h).canGuess, false, what);
    const before = snapshot(h);
    h.app.run.guessed();
    assert.equal(snapshot(h), before, what);
  };
  h.S.learn.progress[WOHNUNG] = word(1);
  h.startOne(WOHNUNG, "1", "learn");
  same("not answered yet");
  h.app.run.dontKnow();
  same("'?'");
  h.startOne(WOHNUNG, "1", "learn");
  const x = ex(h) as Extract<Exercise, { screen: "1" }>;
  h.app.run.choose(x.options.findIndex((o) => !o.ok));
  same("a wrong answer");
  // the level-0 card goes on with no sheet
  h.startOne(WOHNUNG, "0", "learn");
  h.app.run.cardNext();
  same("after the card");
  // a sitting answered right: its sheet holds several questions
  h.S.learn.progress[SEIN] = word(5);
  h.startOne(SEIN, "fc", "learn");
  for (let i = 0; !view(h).fb; i++) {
    const s = ex(h) as Extract<Exercise, { screen: "fc" }>;
    h.app.run.fchoose(s.options.findIndex((o) => o.ok));
    assert.ok(i < 10);
  }
  assert.equal(view(h).fb!.correct, true);
  same("a sitting");
  // try
  h.startOne(WOHNUNG, "1");
  chooseRight(h);
  same("try");
  // under the peek's backdrop
  h.startOne(WOHNUNG, "5", "learn");
  typeRight(h);
  assert.equal(view(h).canGuess, true);
  h.app.peek.open("Wohnung", { start: false, mark: false, own: WOHNUNG });
  const before = snapshot(h);
  h.app.run.guessed();
  assert.equal(snapshot(h), before, "under the peek");
  h.app.peek.close();
  // once the run went on, the right answer stays
  h.app.run.next();
  same("after next");
  // a drill: its right answer has no sheet, and moves no word
  const topic: D.Topic = {
    id: "test-1",
    items: () => ["a", "b", "c", "d", "e"].map((key) => ({ key, id: WOHNUNG })),
    exercise: () => "1",
    wordOf: (key) => key,
  };
  D.TOPICS.push(topic);
  t.after(() => void D.TOPICS.splice(D.TOPICS.indexOf(topic), 1));
  h.app.run.close();
  h.app.shell.route("#drills");
  h.app.run.startDrill(topic.id);
  chooseRight(h);
  same("a drill");
});

test("the time of the day spent while the sheet showed stays", async () => {
  const h = await harness();
  queue(h);
  h.S.learn.progress[WOHNUNG] = word(1);
  h.startOne(WOHNUNG, "1", "learn");
  chooseRight(h);
  h.app.time.interacted();
  h.clock.shifted += 5000;
  h.app.time.interacted();
  h.app.run.guessed();
  const d = h.S.days[TODAY]!;
  assert.deepEqual([d.timeMs, d.exercises, d.ok], [5000, 1, 0]);
});
