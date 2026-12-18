// The stored records and the code's names (src/data/stored.ts): decode and encode give back the same record, key for
// key and in the same order, so a record read and saved again is the same JSON.
// Usage: node --import ./tools/ts-register.mjs --test tools/data/stored.test.ts   (or `make test`)
import assert from "node:assert/strict";
import test from "node:test";
import * as S from "../../src/data/stored.ts";
import * as E from "../../src/domain/engine.ts";
import type { StoredDayStats, StoredDrillRecord, StoredWordState, WordState } from "../../src/domain/types.ts";
import { readFixture, storedMemory, storedWord, TODAY } from "../test-helpers.ts";

const json = (x: unknown): string => JSON.stringify(x);

// stored -> code -> stored, and code -> stored -> code: the same JSON both ways
function bothWays(stored: StoredWordState, label: string): WordState {
  const code = S.decodeWord(stored);
  assert.equal(json(S.encodeWord(code)), json(stored), `${label}: encode(decode(stored))`);
  assert.equal(json(S.decodeWord(S.encodeWord(code))), json(code), `${label}: decode(encode(x))`);
  assert.ok(!Object.values(code).includes(undefined), `${label}: no key set to undefined`);
  return code;
}

test("a word's state: every stored key has its name, in the same order", () => {
  const full: StoredWordState = {
    ...storedWord(5, { f: 1, at: 12, p: 2, iv: 3, due: TODAY, clean: false, n: 9, w: 2, t: 1774695600000 }),
    ...storedMemory(TODAY, 2),
    wr: 0b101,
    sn: 1774699200000,
  };
  const code = bothWays(full, "every field");
  assert.deepEqual(Object.entries(code), [
    ["step", 5],
    ["mistakes", 1],
    ["nextTick", 12],
    ["reviewBits", 2],
    ["intervalDays", 3],
    ["due", TODAY],
    ["clean", false],
    ["answers", 9],
    ["wrongAnswers", 2],
    ["lastAnswerMs", 1774695600000],
    ["stability", full.st],
    ["difficulty", full.df],
    ["lastReviewDay", TODAY],
    ["recentWrongBits", 0b101],
    ["snoozedUntilMs", 1774699200000],
  ]);
});

test("a word's state: zeros stay, absent optional fields stay absent, the order of a record's history is kept", () => {
  // a fresh word: all zeros, none of st, df, lr, sn, wr
  const fresh = bothWays(S.encodeWord(E.fresh(0)), "fresh");
  assert.deepEqual(fresh, E.fresh(0));
  assert.equal(json(S.encodeWord(E.fresh(0))), '{"s":0,"f":0,"at":0,"p":0,"iv":0,"due":null,"clean":true,"n":0,"w":0,"t":0}');
  // each optional field alone
  for (const extra of [{ st: 0.5 }, { df: 1 }, { lr: TODAY }, { sn: 0 }, { wr: 0 }, { wr: 0b1 }] as Partial<StoredWordState>[])
    bothWays(storedWord(2, extra), json(extra));
  // a forms word at step 7 (its sentence step), with mistakes
  const seven = bothWays(storedWord(7, { f: 2, iv: 2, due: "2026-03-29", ...storedMemory(TODAY) }), "step 7");
  assert.deepEqual([seven.step, seven.mistakes, seven.reviewBits], [7, 2, 0]);
  // a snoozed word with a wrong mask, sn written before wr (put off, then answered wrong again)
  const snoozed: StoredWordState = { ...storedWord(1), sn: 1774699200000, wr: 0b111 };
  const code = bothWays(snoozed, "snoozed");
  assert.deepEqual(Object.keys(code).slice(-2), ["snoozedUntilMs", "recentWrongBits"]);
  assert.equal(code.snoozedUntilMs, 1774699200000);
  assert.equal(code.recentWrongBits, 0b111);
});

test("a key the tables do not know passes as it is", () => {
  const odd = { ...storedWord(1), extra: 1 } as StoredWordState;
  assert.equal((S.decodeWord(odd) as unknown as Record<string, unknown>).extra, 1);
  assert.equal(json(S.encodeWord(S.decodeWord(odd))), json(odd));
});

test("learn, days and drills: the stored parts of the fixtures read and saved again are the same JSON", () => {
  for (const learn of [readFixture("backup-v2.json").learn, readFixture("progress-v2.json").exported.learn]) {
    const code = S.decodeLearn(learn);
    assert.equal(json(S.encodeLearn(code)), json(learn));
    assert.equal(json(S.decodeLearn(S.encodeLearn(code))), json(code));
  }
  const fx = readFixture("progress-v2.json");
  for (const days of [fx.exported.days, JSON.parse(fx.localStorage["da1:v2:days"]!) as Record<string, StoredDayStats>]) {
    assert.equal(json(S.encodeDays(S.decodeDays(days))), json(days));
  }
  const day: StoredDayStats = { ms: 0, ex: 0, ok: 0, new: 0, learned: 0, reviewed: 0 };
  assert.deepEqual(S.decodeDays({ [TODAY]: day }), {
    [TODAY]: { timeMs: 0, exercises: 0, ok: 0, new: 0, learned: 0, reviewed: 0 },
  });
  assert.equal(json(S.encodeDays(S.decodeDays({ [TODAY]: day }))), json({ [TODAY]: day }));
  const rec: StoredDrillRecord = { n: 2, w: 1, d: TODAY, x: 0 };
  const drills = { forms: { "s:sein|du": rec }, articles: { "s:tisch": { n: 1, w: 1, d: TODAY, x: 1 as const } } };
  const code = S.decodeDrills(drills);
  assert.deepEqual(code.forms!["s:sein|du"], { answers: 2, wrongAnswers: 1, lastDay: TODAY, lastWrong: 0 });
  assert.equal(json(S.encodeDrills(code)), json(drills));
  assert.equal(json(S.decodeDrills(S.encodeDrills(code))), json(code));
});
