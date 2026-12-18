// Skills over the last seven days (src/domain/skills.ts, DESIGN 24): the counts of first answers, the accuracy as
// sums over the window, the items missed, Home's rows and practice, and the part kept small.
// Usage: node --import ./tools/ts-register.mjs --test tools/domain/skills.test.ts   (or `make test`)
process.env.TZ = "Europe/Berlin"; // as every domain test (the window crosses the time switch of 2026-10-25)

import assert from "node:assert/strict";
import test from "node:test";
import * as D from "../../src/domain/drills.ts";
import type { DrillItem } from "../../src/domain/drills.ts";
import * as E from "../../src/domain/engine.ts";
import * as SK from "../../src/domain/skills.ts";
import type { Skills } from "../../src/domain/skills.ts";
import { TODAY } from "../test-helpers.ts";

const ARTICLES = D.topicById("articles")!;
const FORMS = D.topicById("forms")!;
const noun = (i: number): string => `kurs:n${i}`;
const items = (n: number): DrillItem[] => Array.from({ length: n }, (_, i) => ({ key: noun(i), id: noun(i) }));
const T0 = Date.parse(`${TODAY}T10:00:00+01:00`);

// 25 first answers of 10 nouns today (three runs: 0..9, 0..9, 5..9), 17 right: wrong are nouns 0 and 1 in the first
// run, 0..4 in the second and 5 in the third, so the latest answer of nouns 0..5 is wrong, of 6..9 right.
function seventeenOf25(): Skills {
  const s: Skills = {};
  const runs: [number, boolean][] = [
    ...[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((i): [number, boolean] => [i, i > 1]),
    ...[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((i): [number, boolean] => [i, i > 4]),
    ...[5, 6, 7, 8, 9].map((i): [number, boolean] => [i, i > 5]),
  ];
  runs.forEach(([i, ok], n) => SK.note(s, "articles", noun(i), ok, true, TODAY, T0 + n));
  return s;
}

test("17 right of 25 first answers is 68%, six items missed; five right retries change neither the counts nor the 68%", () => {
  const s = seventeenOf25();
  let w = SK.weekOf(s, ARTICLES, items(10), TODAY);
  assert.deepEqual([w.attempts, w.correct, w.words, w.pct], [25, 17, 10, 68]);
  assert.deepEqual(
    w.missed.map((it) => it.key),
    [5, 4, 3, 2, 1, 0].map(noun), // the most recent first
  );
  for (let i = 0; i < 5; i++) SK.note(s, "articles", noun(i), true, false, TODAY, T0 + 100 + i); // retries
  w = SK.weekOf(s, ARTICLES, items(10), TODAY);
  assert.deepEqual([w.attempts, w.correct, w.pct], [25, 17, 68]);
  assert.deepEqual(
    w.missed.map((it) => it.key),
    [noun(5)], // a later right answer takes an item out
  );
});

test("the accuracy sums the days: 1/1 and 9/19 is 10/20; the first day out of the window leaves 9/19 (across the time switch)", () => {
  const s: Skills = {};
  const A = "2026-10-23"; // a Friday before the clocks go back (Sunday 2026-10-25)
  const B = "2026-10-26";
  SK.note(s, "articles", noun(0), true, true, A, T0);
  for (let i = 0; i < 19; i++) SK.note(s, "articles", noun(1 + (i % 4)), i < 9, true, B, T0 + 1 + i);
  const w = (today: string) => SK.weekOf(s, ARTICLES, items(5), today);
  assert.equal(E.addDays("2026-10-29", 1 - SK.WINDOW), A); // the window of the 29th starts on day A
  assert.deepEqual([w("2026-10-29").attempts, w("2026-10-29").correct, w("2026-10-29").pct], [20, 10, 50]);
  // not an average of the days' percentages ((100% + 47%) / 2)
  assert.notEqual(w("2026-10-29").pct, Math.round((100 + (9 / 19) * 100) / 2));
  assert.deepEqual([w("2026-10-30").attempts, w("2026-10-30").correct, w("2026-10-30").pct], [19, 9, 47]);
  // a day after today (the ?debug clock shifted back) is not in the window
  assert.equal(w("2026-10-25").attempts, 1);
});

test("an accuracy only from ROW_MIN first answers of ROW_WORDS words; never 0% without answers", () => {
  const s: Skills = {};
  assert.deepEqual([SK.weekOf(s, ARTICLES, [], TODAY).attempts, SK.weekOf(s, ARTICLES, [], TODAY).pct], [0, null]);
  for (let i = 0; i < 9; i++) SK.note(s, "articles", noun(i % 3), false, true, TODAY, T0 + i);
  assert.equal(SK.weekOf(s, ARTICLES, items(3), TODAY).pct, null); // 9 answers
  SK.note(s, "articles", noun(0), false, true, TODAY, T0 + 10);
  assert.equal(SK.weekOf(s, ARTICLES, items(3), TODAY).pct, 0); // 10 answers of 3 words, all wrong
  // ten answers of two verbs' slots: two words, no accuracy
  const f: Skills = {};
  for (let i = 0; i < 10; i++)
    SK.note(f, "forms", `kurs:v${i % 2}|${["ich", "du", "er"][i % 3]}`, true, true, TODAY, T0 + i);
  const fw = SK.weekOf(f, FORMS, [], TODAY);
  assert.deepEqual([fw.attempts, fw.words, fw.pct], [10, 2, null]);
});

test("missed: only the topic's items (enabled, learned words), with a wrong latest answer in the window", () => {
  const s = seventeenOf25();
  // noun 0..2 are no items now (a set switched off, a word no longer learned): never offered
  const some = items(10).slice(3);
  assert.deepEqual(
    SK.weekOf(s, ARTICLES, some, TODAY).missed.map((it) => it.key),
    [5, 4, 3].map(noun),
  );
  // eight days later the misses are out of the window
  assert.deepEqual(SK.weekOf(s, ARTICLES, some, E.addDays(TODAY, SK.WINDOW)).missed, []);
});

test("Home: the rows with an accuracy; the practice is the lowest of those with PRACTICE_MIN misses, at most PRACTICE_MAX", () => {
  const week = (id: string, pct: number | null, missed: number): SK.SkillWeek => ({
    id,
    attempts: 20,
    correct: 10,
    words: 5,
    pct,
    missed: items(missed),
  });
  assert.deepEqual(SK.todayOf([week("articles", null, 5), week("forms", null, 5)]), { rows: [], practice: null });
  // the lowest accuracy needs three misses: forms at 40% has two, so articles at 60%
  let v = SK.todayOf([week("articles", 60, 3), week("forms", 40, 2)]);
  assert.deepEqual(
    v.rows.map((r) => r.id),
    ["articles", "forms"],
  );
  assert.deepEqual(v.practice, { id: "articles", keys: items(3).map((it) => it.key) });
  v = SK.todayOf([week("articles", 60, 12), week("forms", 40, 4)]);
  assert.equal(v.practice!.id, "forms");
  v = SK.todayOf([week("articles", 50, 12), week("forms", 50, 4)]); // a tie: the first
  assert.deepEqual(v.practice, { id: "articles", keys: items(10).map((it) => it.key) });
  assert.equal(SK.todayOf([week("a", 1, 0), week("b", 1, 0), week("c", 1, 0), week("d", 1, 0)]).rows.length, 3);
});

test("the part stays small: 90 days of answers keep at most KEEP_DAYS days and the latest answers of those days", () => {
  const s: Skills = {};
  let day = "2026-09-01";
  for (let d = 0; d < 90; d++, day = E.addDays(day, 1))
    for (let i = 0; i < 40; i++) {
      // a new set of words every day, and a few of always the same
      SK.note(s, "articles", i < 5 ? noun(i) : `kurs:d${d}w${i}`, i % 3 > 0, true, day, T0 + d * 1000 + i);
      SK.note(s, "forms", `kurs:v${d}|du`, i % 2 > 0, i === 0, day, T0 + d * 1000 + i);
    }
  const last = E.addDays(day, -1);
  const from = E.addDays(last, 1 - SK.KEEP_DAYS);
  for (const r of Object.values(s)) {
    assert.ok(Object.keys(r.days).length <= SK.KEEP_DAYS);
    assert.ok(Object.keys(r.days).every((d) => d >= from));
    assert.ok(Object.values(r.last).every((l) => l.d >= from));
  }
  assert.equal(Object.keys(s.articles!.last).length, 5 + 35 * SK.KEEP_DAYS);
  assert.ok(JSON.stringify(s).length < 64_000, `${JSON.stringify(s).length} bytes`);
});

test("stored: what storage gives is read leniently, a malformed topic, day or entry dropped", () => {
  assert.deepEqual(SK.skillsOf(null), {});
  assert.deepEqual(SK.skillsOf([1]), {});
  const good = { days: { [TODAY]: { n: 2, ok: 1 } }, last: { [noun(0)]: { d: TODAY, t: 5, x: 1 } } };
  assert.deepEqual(SK.skillsOf({ articles: good }), { articles: good });
  assert.deepEqual(
    SK.skillsOf({
      articles: {
        days: { [TODAY]: { n: 1, ok: 2 }, bad: { n: 1, ok: 1 }, "2026-11-01": { n: 0, ok: 0 } },
        last: {
          [noun(0)]: { d: TODAY, t: 5, x: 2 },
          [noun(1)]: { d: TODAY, t: -1, x: 0 },
          [noun(2)]: good.last[noun(0)],
        },
      },
      forms: 3,
      x: { days: null },
    }),
    { articles: { days: {}, last: { [noun(2)]: good.last[noun(0)] } }, x: { days: {}, last: {} } },
  );
});
