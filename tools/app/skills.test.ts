// Skills and Home's practice (DESIGN 24): which answers count for a skill, Home's rows and practice, the practice run
// with its summary, and the statistics' list of misses. The learning state never changes with a practice.
// Usage: node --import ./tools/ts-register.mjs --test tools/app/skills.test.ts   (or `make test`)
import assert from "node:assert/strict";
import test from "node:test";
import type { Exercise } from "../../src/app/exercise.ts";
import { DRILL_PAUSE } from "../../src/app/flow.ts";
import type { HomeView } from "../../src/app/home.ts";
import type { RunView } from "../../src/app/run.ts";
import * as E from "../../src/domain/engine.ts";
import type { Skills } from "../../src/domain/skills.ts";
import type { WordState } from "../../src/domain/types.ts";
import { ago, memory, TODAY, word } from "../test-helpers.ts";
import { harness } from "./harness.ts";
import type { H } from "./harness.ts";

const BOTH = { "da1:v2:settings": '{"sets":{"kurs-herbst":true,"verben-test":true}}' };
const NOUNS = ["wohnung", "Vermieter", "Nebenkosten", "arbeit", "Feierabend"].map((w) => `kurs-herbst:${w}`);
const WOHNUNG = NOUNS[0]!;
const SEIN = "verben-test:sein";
const learned = (): WordState => word(5, { intervalDays: 3, due: E.addDays(TODAY, 2), ...memory(ago(3)) });

const view = (h: H): RunView | null => h.value(h.app.run.state);
const home = (h: H): HomeView => h.value(h.app.home.state);
const ex = (h: H): Exercise => view(h)!.ex!;
const art = (h: H): Extract<Exercise, { screen: "art" }> => ex(h) as Extract<Exercise, { screen: "art" }>;
const answerArt = (h: H, right: boolean): void => {
  const a = art(h).art!;
  h.app.run.artAnswer(right ? a.right[0]! : a.options.find((o) => !a.right.includes(o))!);
};
// What a command must leave as it is when its button is not there.
const same = (h: H, fn: () => unknown): void => {
  const before = JSON.stringify([h.S, h.writes, view(h), h.value(h.app.shell.state)]);
  void fn();
  assert.equal(JSON.stringify([h.S, h.writes, view(h), h.value(h.app.shell.state)]), before);
};

// The five nouns learned; this week 20 first answers of articles, 10 right, the last answer of `missed` wrong.
async function withMisses(missed: string[], o = { storage: BOTH }): Promise<H> {
  const h = await harness(o);
  for (const id of NOUNS) h.S.learn.progress[id] = learned();
  const skills: Skills = { articles: { days: { [TODAY]: { n: 20, ok: 10 } }, last: {} } };
  NOUNS.forEach((id, i) => (skills.articles!.last[id] = { d: TODAY, t: i + 1, x: missed.includes(id) ? 1 : 0 }));
  h.S.skills = skills;
  h.sync();
  return h;
}

test("learn: the article picked at 5a is the skill's answer, forgiven or not; 'don't know', level 5 and try are none", async () => {
  const h = await harness({
    storage: { "da1:v2:settings": '{"sets":{"kurs-herbst":true,"verben-test":true},"forgiveArticle":true}' },
  });
  h.startOne(WOHNUNG, "5a", "learn");
  h.app.run.article("der");
  h.app.run.submitTyped("Wohnung");
  assert.equal(view(h)!.fb!.correct, true, "forgiven");
  assert.deepEqual(h.S.skills.articles!.days[TODAY], { n: 1, ok: 0 }, "the article was wrong");
  assert.equal(h.S.skills.articles!.last[WOHNUNG]!.x, 1);
  h.startOne(WOHNUNG, "5a", "learn");
  h.app.run.dontKnow();
  h.startOne(WOHNUNG, "5", "learn");
  h.app.run.dontKnow();
  h.startOne(WOHNUNG, "5a", "try");
  h.app.run.article("die");
  h.app.run.submitTyped("Wohnung");
  assert.deepEqual(h.S.skills, { articles: h.S.skills.articles }, "no other skill");
  assert.deepEqual(h.S.skills.articles!.days[TODAY], { n: 1, ok: 0 }, "none of them counted");
  // a new run: the right article counts, and the item's latest answer is right
  h.startOne(WOHNUNG, "5a", "learn");
  h.app.run.article("die");
  h.app.run.submitTyped("Wohnung");
  assert.deepEqual(h.S.skills.articles!.days[TODAY], { n: 2, ok: 1 });
  assert.equal(h.S.skills.articles!.last[WOHNUNG]!.x, 0);
});

test("learn: each slot of a sitting is a form's answer; 'don't know' is none", async () => {
  const h = await harness({ storage: BOTH });
  h.S.learn.progress[SEIN] = word(5);
  h.startOne(SEIN, "fc", "learn");
  const first = ex(h) as Extract<Exercise, { screen: "fc" }>;
  const slot = first.slot; // the sitting moves on to its next slot
  h.app.run.fchoose(first.options.findIndex((o) => o.ok));
  assert.deepEqual(h.S.skills.forms!.days[TODAY], { n: 1, ok: 1 });
  assert.deepEqual(Object.keys(h.S.skills.forms!.last), [`${SEIN}|${slot}`]);
  h.app.run.dontKnow();
  assert.deepEqual(h.S.skills.forms!.days[TODAY], { n: 1, ok: 1 }, "'don't know': no answer");
});

test("a drill: the first answer of an item counts, a retry only moves its latest answer; a second tap is nothing", async () => {
  const h = await withMisses([]);
  h.S.skills = {};
  h.sync();
  h.app.shell.route("#drills");
  h.app.run.startDrill("articles");
  const id = ex(h).id;
  answerArt(h, false);
  same(h, () => answerArt(h, true)); // the sheet is open: the second tap does nothing
  assert.deepEqual(h.S.skills.articles!.days[TODAY], { n: 1, ok: 0 });
  // on through the run until the item comes back, then right
  const seen = new Set([id]);
  h.app.run.next();
  for (let i = 0; i < 20 && ex(h).id !== id; i++) {
    seen.add(ex(h).id);
    answerArt(h, true);
    h.timers.advance(DRILL_PAUSE);
  }
  assert.equal(ex(h).id, id, "the item came back");
  answerArt(h, true);
  assert.deepEqual(h.S.skills.articles!.days[TODAY], { n: seen.size, ok: seen.size - 1 }, "the retry not counted");
  assert.equal(h.S.skills.articles!.last[id]!.x, 0, "but it is the latest answer");
});

test("Home: the rows and the practice; a set switched off takes its misses away", async () => {
  let h = await withMisses(NOUNS.slice(0, 3));
  assert.deepEqual(home(h).skills, {
    rows: [{ id: "articles", attempts: 20, correct: 10, pct: 50 }],
    practice: { id: "articles", n: 3 },
  });
  h.app.shell.route("#stats");
  const st = h.value(h.app.stats.state).skills;
  assert.deepEqual(
    st.map((s) => [s.id, s.attempts, s.correct, s.pct]),
    [["articles", 20, 10, 50]],
  );
  assert.deepEqual(
    st[0]!.missed.map((m) => m.key),
    [NOUNS[2], NOUNS[1], NOUNS[0]], // the most recent first
  );
  assert.equal(st[0]!.missed[2]!.de, "die Wohnung");
  // two misses: a row, no practice
  h = await withMisses(NOUNS.slice(0, 2));
  assert.equal(home(h).skills.practice, null);
  assert.equal(home(h).skills.rows.length, 1);
  // the set off: no items, no misses, and the rows still count the answers
  h = await withMisses(NOUNS.slice(0, 3), { storage: { "da1:v2:settings": '{"sets":{"verben-test":true}}' } });
  assert.deepEqual(home(h).skills.practice, null);
  // nothing answered: no rows
  h = await harness({ storage: BOTH });
  assert.deepEqual(home(h).skills, { rows: [], practice: null });
});

test("the practice: Home's misses as a drill to the end, the summary, another round; learn never changes", async () => {
  const h = await withMisses(NOUNS.slice(0, 3));
  const learn = structuredClone(h.S.learn);
  // the button is on home only, with no run
  h.app.shell.route("#drills");
  same(h, () => h.app.run.practice());
  same(h, () => h.app.run.practiceAgain());
  h.app.shell.route("#learn");
  h.app.run.practice();
  assert.equal(view(h)!.mode, "drill");
  same(h, () => h.app.run.practice());
  // the first item wrong, then every one right
  const asked: string[] = [];
  let wrong = true;
  for (let i = 0; i < 20 && !view(h)!.done; i++) {
    asked.push(ex(h).id);
    answerArt(h, !wrong);
    if (wrong) h.app.run.next();
    else h.timers.advance(DRILL_PAUSE);
    wrong = false;
  }
  assert.ok(view(h)!.done);
  assert.deepEqual(new Set(asked), new Set(NOUNS.slice(0, 3)), "only the misses");
  assert.deepEqual(view(h)!.practice, { topic: "articles", first: 2, fixed: 1 });
  assert.equal(view(h)!.doneView, null);
  same(h, () => h.app.run.start("random")); // the done screen's buttons are not on the summary
  same(h, () => h.app.run.openSets());
  assert.deepEqual(h.S.learn, learn, "the schedule and every word's state unchanged");
  // every miss answered right: Home offers no practice again today. Another round, the first answer wrong again: the
  // summary counts it, the day does not (its first answers were counted in the round before)
  const days = structuredClone(h.S.skills.articles!.days);
  h.app.run.practiceAgain();
  assert.equal(view(h)!.done, false);
  answerArt(h, false);
  h.app.run.next();
  for (let i = 0; i < 20 && !view(h)!.done; i++) {
    answerArt(h, true);
    h.timers.advance(DRILL_PAUSE);
  }
  assert.deepEqual(view(h)!.practice, { topic: "articles", first: 2, fixed: 1 });
  assert.deepEqual(h.S.skills.articles!.days, days, "another round leaves the day's counts");
  h.app.run.practiceAgain();
  assert.equal(view(h)!.done, false);
  for (let i = 0; i < 20 && !view(h)!.done; i++) {
    answerArt(h, true);
    h.timers.advance(DRILL_PAUSE);
  }
  assert.deepEqual(view(h)!.practice, { topic: "articles", first: 3, fixed: 0 });
  h.app.run.close();
  assert.equal(view(h), null);
  assert.equal(h.value(h.app.shell.state).tab, "learn", "back to home");
  assert.equal(home(h).skills.practice, null);
  assert.deepEqual(h.S.learn, learn);
});
