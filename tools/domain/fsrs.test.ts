// The review schedule (src/domain/fsrs.ts, DESIGN 14): the numbers of the reference implementation, the rests of
// DESIGN 14.1 and the mastered rest.
// Usage: node --import ./tools/ts-register.mjs --test tools/domain/fsrs.test.ts   (or `make test`)
process.env.TZ = "Europe/Berlin"; // as every domain test (the engine's and statistics' dates cross the time switches)

import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import * as E from "../../src/domain/engine.ts";
import * as FSRS from "../../src/domain/fsrs.ts";
import { ago, memory, TODAY, word } from "../test-helpers.ts";

/* ---------------- 14 the review schedule: fsrs.ts and the engine ---------------- */

// tools/fixtures/fsrs-vectors.json: numbers of the reference implementation (py-fsrs), made by
// tools/fsrs_vectors.py (its header says how).
interface Vectors {
  source: string;
  parameters: number[];
  first: Record<FSRS.GradeName, FSRS.Memory>;
  recall: { t: number; S: number; R: number }[];
  review: { S: number; D: number; t: number; grade: FSRS.GradeName; S2: number; D2: number }[];
  interval: { S: number; target: number; max: number; days: number }[];
  chains: { target: number; first: FSRS.GradeName; rests: number[] }[];
  fuzz: { days: number; max: number; fuzzed: Record<string, number> }[];
}
let vectors: Vectors | null = null;
const fsrsVectors = (): Vectors =>
  (vectors ??= JSON.parse(
    fs.readFileSync(new URL("../fixtures/fsrs-vectors.json", import.meta.url), "utf8"),
  ) as Vectors);
const close = (a: number, b: number, what: string) =>
  assert.ok(Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(b)), `${what}: ${a} vs ${b}`);

test("fsrs.ts: the parameters, first states, recall and reviews of the reference implementation", () => {
  const VECTORS = fsrsVectors();
  assert.match(VECTORS.source, /fsrs 6\./);
  assert.deepEqual([...FSRS.W], VECTORS.parameters);
  assert.equal(FSRS.W.length, 21);
  for (const [grade, want] of Object.entries(VECTORS.first)) {
    const got = FSRS.first(grade as FSRS.GradeName);
    close(got.S, want.S, `first ${grade} S`);
    close(got.D, want.D, `first ${grade} D`);
  }
  for (const r of VECTORS.recall) close(FSRS.recall(r.t, r.S), r.R, `recall ${r.t} ${r.S}`);
  assert.ok(VECTORS.review.length > 200);
  for (const r of VECTORS.review) {
    const got = FSRS.review({ S: r.S, D: r.D }, r.t, r.grade);
    close(got.S, r.S2, `S after ${r.grade} at ${r.t} from ${r.S}/${r.D}`);
    close(got.D, r.D2, `D after ${r.grade} at ${r.t} from ${r.S}/${r.D}`);
  }
  // a right review is "good", a wrong one "again"
  const s = { S: 19.83, D: 2.12 };
  assert.deepEqual(FSRS.review(s, 8, true), FSRS.review(s, 8, "good"));
  assert.deepEqual(FSRS.review(s, 8, false), FSRS.review(s, 8, "again"));
});

test("fsrs.ts: intervals at the three targets, review chains and the fuzz range of the reference", () => {
  const VECTORS = fsrsVectors();
  for (const r of VECTORS.interval) assert.equal(FSRS.interval(r.S, r.target, r.max), r.days, `${r.S} at ${r.target}`);
  for (const r of VECTORS.chains) {
    let mem = FSRS.first(r.first);
    const rests: number[] = [];
    for (let i = 0; i < r.rests.length; i++) {
      rests.push(FSRS.interval(mem.S, r.target, 180));
      mem = FSRS.review(mem, rests.at(-1)!, true);
    }
    assert.deepEqual(rests, r.rests, `${r.first} at ${r.target}`);
  }
  for (const r of VECTORS.fuzz)
    for (const [x, days] of Object.entries(r.fuzzed))
      assert.equal(
        FSRS.fuzz(r.days, () => +x, r.max),
        days,
        `fuzz of ${r.days} (max ${r.max}) at ${x}`,
      );
  assert.equal(FSRS.fuzzRange(2), null, "no fuzz below 2.5 days");
  assert.deepEqual(FSRS.fuzzRange(3), [2, 4]);
  assert.equal(FSRS.roundHalfEven(2.5), 2);
  assert.equal(FSRS.roundHalfEven(3.5), 4);
});

test("DESIGN 14.1: the rests at 95 % without fuzz come out of fsrs.ts", () => {
  const rests = (grade: FSRS.GradeName, n: number) => {
    let mem = FSRS.first(grade);
    const out: number[] = [];
    for (let i = 0; i < n; i++) {
      out.push(FSRS.interval(mem.S, E.TARGET, E.MAX_IV));
      mem = FSRS.review(mem, out.at(-1)!, true);
    }
    return out;
  };
  assert.deepEqual(rests("good", 7), [1, 3, 8, 19, 43, 89, 175], "learned without a wrong answer");
  assert.deepEqual(rests("hard", 7), [1, 2, 4, 8, 16, 30, 53], "learned with wrong answers");
  assert.deepEqual(rests("easy", 6), [3, 9, 23, 54, 117, 180], "'Уже знаю'");
  // the rest is 0.40 · S at 95 %; a word due after 8 days and still known after 30 rests 39 days, not 19
  assert.equal(Math.round(((0.95 ** (1 / FSRS.DECAY) - 1) / FSRS.FACTOR) * 100) / 100, 0.4);
  const at8 = { S: 19.83, D: 2.12 };
  assert.equal(FSRS.interval(at8.S, E.TARGET), 8);
  assert.equal(FSRS.interval(FSRS.review(at8, 8, true).S, E.TARGET), 19);
  assert.equal(FSRS.interval(FSRS.review(at8, 30, true).S, E.TARGET), 39);
  // never longer than MAX_IV, fuzz included
  assert.equal(FSRS.interval(1000, E.TARGET, E.MAX_IV), E.MAX_IV);
  assert.ok(FSRS.fuzz(E.MAX_IV, () => 0.999, E.MAX_IV) <= E.MAX_IV);
});

test("DESIGN 14.4: mastered is a rest of MATURE_IV = 21 days or more; MAX_IV is 180", () => {
  assert.deepEqual([E.MATURE_IV, E.MAX_IV, E.TARGET, E.TARGETS], [21, 180, 0.95, [0.95, 0.93, 0.9]]);
  assert.equal(E.wordStatus(word(5, { intervalDays: 20, ...memory(ago(20)) })), "learned");
  assert.equal(E.wordStatus(word(5, { intervalDays: 21, ...memory(ago(21)) })), "mastered");
  assert.equal(
    E.wordStatus(word(4, { intervalDays: 0, stability: 50, difficulty: 3, lastReviewDay: TODAY })),
    "learning",
    "dropped out: learning",
  );
});
