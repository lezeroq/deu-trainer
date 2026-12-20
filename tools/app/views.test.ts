// Home, the done screen, the Drills screen and the statistics (src/app/home.ts, statistics.ts, run.ts): what each
// screen shows and the commands of the done screen. The brackets after a test's name tag what it covers; the expected
// values come from DESIGN.
// Usage: node --import ./tools/ts-register.mjs --test tools/app/views.test.ts   (or `make test`)
import assert from "node:assert/strict";
import test from "node:test";
import type { Counts } from "../../src/app/catalog.ts";
import { DAY_GOAL, RANDOM_MIN } from "../../src/app/home.ts";
import type { DoneView, DrillsView, HomeView } from "../../src/app/home.ts";
import type { RunView } from "../../src/app/run.ts";
import type { StatsView } from "../../src/app/statistics.ts";
import * as E from "../../src/domain/engine.ts";
import type { Track } from "../../src/domain/engine.ts";
import * as F from "../../src/domain/forms.ts";
import * as ST from "../../src/domain/stats.ts";
import type { DayStats, WordState } from "../../src/domain/types.ts";
import { ago, formsSet, memory, sample, TODAY, word } from "../test-helpers.ts";
import { harness, settle } from "./harness.ts";
import type { H } from "./harness.ts";

const BOTH = { "da1:v2:settings": '{"sets":{"kurs-herbst":true,"verben-test":true}}' };
const NOUNS = ["wohnung", "Vermieter", "Nebenkosten", "arbeit", "Feierabend"].map((w) => `kurs-herbst:${w}`);
const day = (d: Partial<DayStats>): DayStats => ({
  timeMs: 0,
  exercises: 0,
  ok: 0,
  new: 0,
  learned: 0,
  reviewed: 0,
  ...d,
});
const counts = (c: Partial<Counts>): Counts => ({ fresh: 0, learning: 0, learned: 0, mastered: 0, total: 0, ...c });
// a learned word resting until `due`, and one mastered (a rest of 21 days or more)
const learned = (due = E.addDays(TODAY, 2)): WordState => word(5, { intervalDays: 3, due, ...memory(ago(3)) });
const mastered = (): WordState => word(5, { intervalDays: 30, due: E.addDays(TODAY, 20), ...memory(ago(30)) });

// the domain's path of each of the harness's words, as the app asks it
const trackOf =
  (h: H) =>
  (id: string): Track =>
    F.trackOfWord(h.app.debug!.byId(id));
const home = (h: H): HomeView => h.value(h.app.home.state);
const drills = (h: H): DrillsView => h.value(h.app.home.drills);
const run = (h: H): RunView | null => h.value(h.app.run.state);
const done = (h: H): DoneView => run(h)!.doneView!;
const stats = (h: H): StatsView => h.value(h.app.stats.state);
// What a command must leave as it is when its button is not there (commands are total).
const same = (h: H, fn: () => unknown): void => {
  const before = JSON.stringify([h.S, h.writes, run(h), h.value(h.app.shell.state)]);
  void fn();
  assert.equal(JSON.stringify([h.S, h.writes, run(h), h.value(h.app.shell.state)]), before);
};
// The done screen of learn: every word of the order resting except `id`, at level 1; "I know this" on it leaves
// nothing active.
function toDone(h: H, id = h.app.debug!.order()[0]!): void {
  for (const x of h.app.debug!.order()) h.S.learn.progress[x] = learned();
  h.S.learn.progress[id] = word(1);
  h.app.shell.route("#learn");
  h.app.run.start("learn");
  assert.equal(run(h)!.ex!.id, id);
  h.app.run.knowNow();
  assert.equal(run(h)!.done, true);
}

test("home: today's numbers, the queue after waking, learn or done, RANDOM from ten learned words or when done with any, the open drill topics, each enabled set's counts (viewHome, drillsButton)", async () => {
  const h = await harness({ storage: BOTH });
  const order = h.app.debug!.order();
  assert.equal(order.length, 19);
  h.S.days[TODAY] = day({ timeMs: 90_000, exercises: 7, ok: 5, new: 2, learned: 1 });
  h.S.days[ago(1)] = day({ exercises: 3, ok: 3 });
  // nine learned words: the five nouns, two verbs (3 + 3 forms: the forms topic opens), and two more
  const verbs = ["verben-test:sein", "verben-test:haben"];
  for (const id of [...NOUNS, ...verbs]) h.S.learn.progress[id] = learned();
  h.S.learn.progress["kurs-herbst:mieten"] = learned();
  h.S.learn.progress["kurs-herbst:kündigen"] = mastered();
  const due = "verben-test:fahren";
  h.S.learn.progress[due] = word(5, { intervalDays: 3, due: TODAY, ...memory(ago(3)) }); // its day has come
  h.app.shell.route("#learn");
  // the due word woke before the queue was counted (viewHome: E.wake, then queueSummary)
  assert.equal(h.S.learn.progress[due].due, null);
  const v = home(h);
  assert.deepEqual(v.day, day({ timeMs: 90_000, exercises: 7, ok: 5, new: 2, learned: 1 }));
  assert.deepEqual(v.queue, E.queueSummary(h.S.learn, order, TODAY, trackOf(h), h.clock.shifted));
  assert.equal(v.queue.fresh, 9); // 19 words, 10 with progress
  assert.equal(v.queue.active, 1); // the woken word
  assert.equal(v.queue.resting, 9);
  assert.equal(v.queue.learned, 10);
  assert.equal(v.queue.mastered, 1);
  assert.equal(v.done, false);
  assert.equal(v.random, true); // ten learned words (RANDOM_MIN)
  assert.equal(RANDOM_MIN, 10);
  assert.deepEqual(v.drills, ["articles", "forms"]);
  assert.deepEqual(v.sets, [
    { id: "kurs-herbst", title: sample().title, counts: counts({ fresh: 0, learned: 6, mastered: 1, total: 7 }) },
    { id: "verben-test", title: formsSet().title, counts: counts({ fresh: 9, learned: 3, total: 12 }) },
  ]);

  // nine learned words: no RANDOM on home, and its command does nothing (commands are total)
  delete h.S.learn.progress["kurs-herbst:kündigen"];
  h.app.shell.route("#learn");
  assert.equal(home(h).random, false);
  same(h, () => h.app.run.start("random"));
  // a topic with fewer than DRILL_MIN items is not offered
  delete h.S.learn.progress[NOUNS[0]!];
  h.app.shell.route("#learn");
  assert.deepEqual(home(h).drills, ["forms"]);

  // learn: offered while words are active or new
  h.app.run.start("learn");
  assert.equal(run(h)!.mode, "learn");
  assert.ok(run(h)!.ex);

  // done: nothing active and nothing new; learn is not offered, RANDOM is with any learned word
  const k = await harness();
  for (const id of k.app.debug!.order())
    k.S.learn.progress[id] = word(5, { intervalDays: 0, due: E.addDays(TODAY, 1) });
  k.S.learn.progress[NOUNS[1]!] = learned();
  k.app.shell.route("#learn");
  const w = home(k);
  assert.equal(w.done, true);
  assert.equal(w.queue.learned, 1);
  assert.equal(w.random, true);
  assert.deepEqual(w.drills, []);
  same(k, () => k.app.run.start("learn"));
  k.app.run.start("random");
  assert.equal(run(k)!.mode, "random");
  assert.equal(run(k)!.ex!.id, NOUNS[1]);
  // done without a learned word: neither
  k.app.run.close();
  k.S.learn.progress[NOUNS[1]!] = word(5, { intervalDays: 0, due: E.addDays(TODAY, 1) });
  k.app.shell.route("#learn");
  assert.equal(home(k).done, true);
  assert.equal(home(k).random, false);
  same(k, () => k.app.run.start("random"));
  same(k, () => k.app.run.start("learn"));
});

test("done: the queue, RANDOM when anything is learned, the relearn note, the first set that is off (viewDone)", async () => {
  const h = await harness();
  assert.equal(run(h), null);
  toDone(h);
  const order = h.app.debug!.order();
  let v = done(h);
  assert.deepEqual(v.queue, E.queueSummary(h.S.learn, order, TODAY, null, h.clock.shifted));
  assert.equal(v.queue.resting, 7);
  assert.equal(v.random, true); // learned words: the done screen's RANDOM
  assert.equal(v.relearned, false);
  assert.deepEqual(v.drills, ["articles"]); // the five nouns are learned
  assert.equal(v.more, null); // the set that is off is not loaded yet
  h.timers.advance(300);
  await settle();
  v = done(h);
  assert.deepEqual(v.more, { id: "verben-test", title: formsSet().title, n: 12 });
  // a word of that set with progress is not new
  h.S.learn.progress["verben-test:sein"] = learned();
  h.sync(); // set behind the app's back
  assert.equal(done(h).more!.n, 11);
  // the run's view has no done screen while an exercise is on
  h.app.run.close();
  h.startOne(NOUNS[0]!, "1", "learn");
  assert.equal(run(h)!.doneView, null);

  // RANDOM sends its one learned word back to learning: the run is done, with the note and no RANDOM
  const k = await harness();
  k.S.learn.progress[NOUNS[0]!] = learned();
  for (const id of k.app.debug!.order().slice(1))
    k.S.learn.progress[id] = word(5, { intervalDays: 0, due: E.addDays(TODAY, 1) });
  k.app.shell.route("#learn");
  k.app.run.start("random");
  k.app.run.dontKnow();
  assert.equal(k.S.learn.progress[NOUNS[0]!]!.due, null); // back to learning
  k.S.learn.progress[NOUNS[0]!]!.intervalDays = 0; // no learned word is left (RANDOM keeps `iv`; only this ends the run)
  k.app.run.next();
  const w = done(k);
  assert.equal(run(k)!.relearned, 1);
  assert.equal(w.relearned, true);
  assert.equal(w.random, false);
  assert.equal(w.queue.active, 1);
  same(k, () => k.app.run.start("random")); // no RANDOM button on this done screen
  same(k, () => k.app.run.start("learn")); // the done screen never offers learn
});

test("the done screen: switching the offered set on starts learning; Sets ends the run and opens Sets (set-on, open-sets)", async () => {
  const h = await harness({ storage: { "da1:v2:settings": '{"sets":{"kurs-herbst":true},"autoplay":true}' } });
  h.timers.advance(300);
  await settle();
  // no done screen: the commands do nothing
  await h.app.run.setOn("verben-test");
  assert.equal(run(h), null);
  same(h, () => h.app.run.openSets());
  toDone(h);
  const spoken = h.spoken.length;
  // only the set the done screen offers
  same(h, () => h.app.run.setOn("kurs-herbst"));
  same(h, () => h.app.run.setOn("nope"));
  h.writes.length = 0;
  await h.app.run.setOn("verben-test");
  assert.deepEqual(h.S.settings.sets, { "kurs-herbst": true, "verben-test": true });
  assert.equal(h.kv.get("da1:v2:settings"), JSON.stringify(h.S.settings));
  assert.deepEqual(h.writes, ["da1:v2:settings", "da1:v2:learn"]); // switchSet, then advance
  const v = run(h)!;
  assert.equal(v.mode, "learn");
  assert.equal(v.done, false);
  assert.ok(v.ex!.id.startsWith("verben-test:")); // the new words of the set
  assert.equal(v.ex!.screen, "0");
  assert.equal(h.spoken.length, spoken); // startRun without autoPlay
  assert.ok(h.app.debug!.order().includes("verben-test:sein"));

  const k = await harness();
  toDone(k);
  k.writes.length = 0;
  k.app.run.openSets();
  assert.equal(run(k), null);
  assert.deepEqual(k.writes, [], "nothing changed since the last answer");
  assert.equal(k.value(k.app.shell.state).tab, "sets");
  assert.equal(k.value(k.app.shell.state).focus, false);
  // during an exercise there is no Sets button
  k.app.shell.route("#learn");
  k.startOne(NOUNS[0]!, "1", "learn");
  same(k, () => k.app.run.openSets());
});

test("the Drills screen: each topic with its words, the items last answered wrong, and whether it opens (viewDrills)", async () => {
  const h = await harness({ storage: BOTH });
  for (const id of NOUNS.slice(0, 4)) h.S.learn.progress[id] = learned();
  h.S.drills.articles = {
    [NOUNS[0]!]: { answers: 2, wrongAnswers: 1, lastDay: ago(1), lastWrong: 1 },
    [NOUNS[1]!]: { answers: 1, wrongAnswers: 0, lastDay: ago(1), lastWrong: 0 },
    "kurs-herbst:kündigen": { answers: 1, wrongAnswers: 1, lastDay: ago(1), lastWrong: 1 }, // not an item: the word is not learned
  };
  h.app.shell.route("#drills");
  assert.deepEqual(drills(h), {
    topics: [
      { id: "articles", words: 4, missed: 1, open: false },
      { id: "forms", words: 0, missed: 0, open: false },
    ],
    speak: 0,
  });
  h.S.learn.progress[NOUNS[4]!] = learned();
  h.S.learn.progress["verben-test:aufstehen"] = learned(); // a separable verb: every slot is an item
  h.app.shell.route("#drills");
  const t = drills(h).topics;
  assert.deepEqual(t[0], { id: "articles", words: 5, missed: 1, open: true });
  assert.equal(t[1]!.id, "forms");
  assert.equal(t[1]!.words, 1);
  assert.equal(t[1]!.open, true); // five persons
  // speaking practice: the cards checked today, other days not counted
  h.S.speak.days = { [TODAY]: { n: 3, ok: 2 }, "2020-01-01": { n: 9, ok: 9 } };
  h.app.shell.route("#drills");
  assert.equal(drills(h).speak, 3);
});

test("statistics: today with accuracy, totals by enabled set, streaks, total time, 26 weeks, the month labels, a picked day (viewStats, cal)", async () => {
  const h = await harness({ storage: BOTH });
  h.app.shell.route("#stats");
  let v = stats(h);
  assert.deepEqual(v.today, ST.emptyDay());
  assert.equal(v.accuracy, null); // no exercise today
  assert.deepEqual(v.streaks, { current: 0, longest: 0 });
  assert.equal(v.totalMs, 0);
  assert.equal(v.selected, null);

  h.S.days[TODAY] = day({ timeMs: 60_000, exercises: 8, ok: 6, new: 3, learned: 2, reviewed: 1 });
  h.S.days[ago(1)] = day({ timeMs: 30_000, exercises: 2, ok: 2 });
  h.S.days["2026-03-20"] = day({ timeMs: 5_000, exercises: 1, ok: 1, reviewed: 1 });
  h.S.learn.progress[NOUNS[0]!] = learned();
  h.S.learn.progress[NOUNS[1]!] = mastered();
  const due = "verben-test:sein";
  h.S.learn.progress[due] = word(5, { intervalDays: 3, due: TODAY, ...memory(ago(3)) });
  h.app.shell.route("#stats");
  assert.equal(h.S.learn.progress[due].due, null); // viewStats wakes due words before the levels
  v = stats(h);
  assert.deepEqual(v.today, h.S.days[TODAY]);
  assert.equal(v.accuracy, 75); // Math.round(6 / 8 * 100)
  assert.deepEqual(v.sets, [
    {
      id: "kurs-herbst",
      title: sample().title,
      total: 7,
      counts: counts({ fresh: 5, learned: 1, mastered: 1, total: 7 }),
    },
    { id: "verben-test", title: formsSet().title, total: 12, counts: counts({ fresh: 11, learned: 1, total: 12 }) },
  ]);
  assert.deepEqual(v.streaks, { current: 2, longest: 2 });
  assert.equal(v.totalMs, 95_000);
  assert.equal(v.calendar.length, 26);
  assert.deepEqual(v.calendar, ST.calendar(h.S.days, TODAY));
  assert.equal(v.calendar[0]!.monday, "2025-09-29");
  // a week is labelled with the month of its first day of a month; week 0 always has a label
  const labels = v.months.map((m, i) => [i, m]).filter(([, m]) => m);
  assert.deepEqual(labels, [
    [0, "2025-10-01"],
    [4, "2025-11-01"],
    [9, "2025-12-01"],
    [13, "2026-01-01"],
    [17, "2026-02-01"],
    [21, "2026-03-01"],
  ]);
  assert.equal(v.months.length, 26);
  assert.deepEqual(v.weekdays, ["2024-01-01", null, "2024-01-03", null, "2024-01-05", null, "2024-01-07"]);
  assert.deepEqual(v.steps, E.queueSummary(h.S.learn, h.app.debug!.order(), TODAY, trackOf(h), h.clock.shifted).steps);
  assert.equal(v.steps.length, 6);
  assert.equal(
    v.steps.reduce((a, b) => a + b),
    1,
  ); // the woken verb

  // a picked day: its numbers, or none; it stays picked across routes
  h.app.stats.select("2026-03-20");
  assert.deepEqual(stats(h).selected, {
    day: "2026-03-20",
    stats: day({ timeMs: 5_000, exercises: 1, ok: 1, reviewed: 1 }),
  });
  h.app.stats.select("2026-03-19");
  assert.deepEqual(stats(h).selected, { day: "2026-03-19", stats: null });
  h.app.shell.route("#learn");
  h.app.shell.route("#stats");
  assert.deepEqual(stats(h).selected, { day: "2026-03-19", stats: null });
  // a day that has no square (after today, before the 26 weeks), or another screen: nothing (commands are total)
  const picked = (fn: () => void): void => {
    fn();
    assert.deepEqual(stats(h).selected, { day: "2026-03-19", stats: null });
  };
  picked(() => h.app.stats.select(E.addDays(TODAY, 1)));
  picked(() => h.app.stats.select("2025-09-28"));
  h.app.shell.route("#learn");
  h.app.stats.select("2026-03-20");
  h.app.shell.route("#stats");
  picked(() => {});
  h.app.shell.route("#learn");
  h.app.run.start("learn");
  picked(() => h.app.stats.select("2026-03-20")); // a run fills the screen
  h.app.shell.route("#stats");
  h.app.stats.select(TODAY);
  assert.equal(stats(h).selected!.day, TODAY);

  // a week later week 0 has no first of a month: its first day labels it
  h.app.debug!.shiftDays(7);
  const m = stats(h).months;
  assert.equal(m[0], "2025-10-06");
  assert.equal(m[3], "2025-11-01");
});

test("the run's day line: the day's exercises and words learned (runTop)", async () => {
  const h = await harness();
  assert.equal(DAY_GOAL, 100);
  h.S.days[TODAY] = day({ exercises: 4, ok: 4, learned: 2 });
  h.app.run.start("learn");
  assert.deepEqual(run(h)!.day, day({ exercises: 4, ok: 4, learned: 2 }));
  h.app.run.cardNext();
  assert.equal(run(h)!.day.exercises, 5);
  assert.equal(run(h)!.day.learned, 2);
  h.app.run.knowNow();
  assert.equal(run(h)!.day.learned, 3);
  // the done screen shows it too
  const k = await harness();
  toDone(k);
  assert.deepEqual(run(k)!.day, day({ learned: 1, new: 1 }), "a word never answered also counts as new (DESIGN 21)");
});
