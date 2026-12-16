// Speaking (src/domain/speak.ts, DESIGN 23): the checks of what the AI returns, the history and the day counts, the
// stored part, and the cards' words.
// Usage: node --import ./tools/ts-register.mjs --test tools/domain/speak.test.ts   (or `make test`)
import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import * as SP from "../../src/domain/speak.ts";
import type { Cards, Entry } from "../../src/domain/speak.ts";

const good = {
  ok: false,
  fixed: "Wie alt bist du?",
  ru: "Сколько тебе лет?",
  mistakes: [
    {
      was: "Wie alt du bist?",
      fix: "Wie alt bist du?",
      why: "Глагол в вопросе на втором месте.",
      table: { head: ["ich", "du"], rows: [["bin", "bist"]] },
    },
  ],
  tips: [{ ru: "Можно на «Sie».", de: "Wie alt sind Sie?" }],
  reply: { de: "Ich bin 30.", ru: "Мне 30." },
};

test("a good check passes; on «You answer» it has no reply", () => {
  const c = SP.checkedOf(good, "ask", "Wie alt du bist?");
  assert.deepEqual(c, good);
  const a = SP.checkedOf(good, "answer", "Wie alt du bist?");
  assert.ok(a && !("reply" in a));
});

test("ok follows the mistakes: none is right and the sentence the learner's own; some is wrong", () => {
  const right = SP.checkedOf(
    { ...good, ok: false, mistakes: [], fixed: "Wie alt bist du, bitte?" },
    "ask",
    "wie alt bist du",
  );
  assert.equal(right?.ok, true);
  assert.equal(right?.fixed, "wie alt bist du", "a right sentence is never restyled");
  assert.equal(SP.checkedOf({ ...good, ok: true }, "ask", "x")?.ok, false);
});

test("a table that is not rectangular, a bad tip, are dropped; the rest is kept", () => {
  const m = { ...good.mistakes[0], table: { head: ["ich", "du"], rows: [["bin"]] } };
  const c = SP.checkedOf({ ...good, mistakes: [m], tips: [{ de: "no ru" }, ...good.tips] }, "ask", "x");
  assert.ok(c);
  assert.ok(!("table" in c.mistakes[0]!));
  assert.deepEqual(c.tips, good.tips);
  assert.equal(SP.tableOf({ head: [], rows: [[]] }), null);
  assert.equal(SP.tableOf({ head: ["a"], rows: [[1]] }), null);
});

test("the AI's check drops a tip not in Russian and keeps a mistake whose why is not; the prompts ask for Russian", () => {
  const topic = { id: "t", de: "Essen", ru: "Еда", words: [] };
  const de = { ru: "Füge ein Fragezeichen hinzu.", de: "Wie alt bist du?" };
  const v = { ...good, mistakes: [{ ...good.mistakes[0], why: "Akkusativ maskulin" }], tips: [de, ...good.tips] };
  const c = SP.askCheckTask(topic, "Brot", "x").check(v);
  assert.deepEqual(c?.tips, good.tips);
  assert.equal(c?.mistakes[0]?.why, "Akkusativ maskulin");
  assert.equal(
    SP.answerCheckTask(topic, "Brot", { de: "?", ru: "?" }, "x").check({ ...good, tips: [de] })?.tips.length,
    0,
  );
  assert.equal(SP.askCheckTask(topic, "Brot", "x").check({}), null);
  assert.deepEqual(SP.checkedOf({ ...good, tips: [de] }, "ask", "x")?.tips, [de], "stored entries are not rechecked");
  const t = SP.askCheckTask(topic, "Brot", "x");
  assert.match(t.system, /in Russian, in Cyrillic/);
  assert.match(t.user, /"why" a short explanation in Russian/);
  assert.match(t.user, /"ru" the tip in Russian/);
  assert.match(t.user, /never a tip about punctuation/i);
  assert.match(t.user, /"why":"объяснение по-русски"/);
  assert.match(SP.questionTask(topic, "Brot").user, /"ru":"перевод/);
});

test("the card's word: required in the learner's question, not in an answer; only grammar is a mistake", () => {
  const topic = { id: "t", de: "Arbeit und Beruf", ru: "Работа", words: [] };
  const ask = SP.askCheckTask(topic, "Büro", "x").user;
  const answer = SP.answerCheckTask(topic, "Büro", { de: "Arbeiten Sie im Büro?", ru: "?" }, "x").user;
  assert.match(ask, /The question must contain the word/);
  assert.match(answer, /The answer need not use the card's word/);
  assert.match(answer, /Never a tip about using the card's word/);
  assert.doesNotMatch(answer, /does not answer the question is a mistake/);
  for (const u of [ask, answer]) {
    assert.match(u, /Word choice and content are never mistakes/);
    assert.match(u, /at least 2 columns/);
  }
});

test("the AI's check drops a table of fewer than 2 columns; checkedOf keeps stored data unchanged", () => {
  const thin = { ...good, mistakes: [{ ...good.mistakes[0], table: { head: ["Wort"], rows: [["Büro"]] } }] };
  const c = SP.answerCheckTask({ id: "t", de: "x", ru: "x", words: [] }, "Büro", { de: "?", ru: "?" }, "x").check(thin);
  assert.ok(c && !("table" in c.mistakes[0]!));
  assert.deepEqual(
    SP.askCheckTask({ id: "t", de: "x", ru: "x", words: [] }, "Büro", "x").check(good)?.mistakes,
    good.mistakes,
  );
  assert.deepEqual(SP.checkedOf(thin, "answer", "x")?.mistakes, thin.mistakes, "stored entries are not rechecked");
});

test("missing or broken fields refuse the whole answer", () => {
  for (const k of ["fixed", "ru", "mistakes"]) {
    const v: Record<string, unknown> = { ...good };
    delete v[k];
    assert.equal(SP.checkedOf(v, "answer", "x"), null, k);
  }
  assert.equal(SP.checkedOf({ ...good, reply: undefined }, "ask", "x"), null, "«You ask» needs the reply");
  assert.equal(SP.checkedOf({ ...good, mistakes: [{ was: "a", fix: "", why: "b" }] }, "answer", "x"), null);
  assert.equal(SP.checkedOf({ ...good, tips: "none" }, "answer", "x"), null);
  assert.equal(SP.checkedOf("not json", "answer", "x"), null);
  assert.equal(SP.deRuOf({ de: " ", ru: "x" }), null);
});

const entry = (i: number, ok: boolean): Entry => ({
  id: `e${i}`,
  at: 1_800_000_000_000 + i,
  topic: "wohnen",
  word: "Wohnung",
  mode: "ask",
  mine: "Wie alt du bist?",
  result: SP.checkedOf(ok ? { ...good, mistakes: [] } : good, "ask", "Wie alt du bist?")!,
});

test("a card done: newest first, the day counted, the turn passed on; the history keeps 300", () => {
  const sp = SP.emptySpeak();
  assert.equal(SP.modeOf(sp.turn), "ask");
  SP.addEntry(sp, entry(1, true), "2026-12-16");
  SP.addEntry(sp, entry(2, false), "2026-12-16");
  assert.deepEqual(
    sp.history.map((e) => e.id),
    ["e2", "e1"],
  );
  assert.deepEqual(sp.days, { "2026-12-16": { n: 2, ok: 1 } });
  assert.equal(SP.modeOf(sp.turn), "ask");
  assert.equal(SP.modeOf(1), "answer");
  for (let i = 3; i <= 305; i++) SP.addEntry(sp, entry(i, true), "2026-12-17");
  assert.equal(sp.history.length, SP.HISTORY_MAX);
  assert.equal(sp.history[0]!.id, "e305");
});

test("day stats: only days with 5 cards or more, newest first, 14 at most; wrong = n − ok", () => {
  const days: Record<string, SP.SpeakDay> = { "2026-12-01": { n: 4, ok: 4 }, "2026-12-02": { n: 5, ok: 3 } };
  for (let d = 3; d <= 20; d++) days[`2026-12-${String(d).padStart(2, "0")}`] = { n: 6, ok: 6 };
  const shown = SP.shownDays(days);
  assert.equal(shown.length, SP.STATS_DAYS);
  assert.equal(shown[0]!.day, "2026-12-20");
  assert.ok(!shown.some((x) => x.day === "2026-12-01"));
  assert.deepEqual(SP.shownDays({ "2026-12-02": { n: 5, ok: 3 } }), [{ day: "2026-12-02", n: 5, ok: 3, wrong: 2 }]);
});

test("the stored part: good entries and days kept, bad ones dropped", () => {
  const sp = SP.emptySpeak();
  SP.addEntry(sp, entry(1, false), "2026-12-16");
  const raw = JSON.parse(JSON.stringify(sp)) as SP.Speak;
  assert.deepEqual(SP.speakOf(raw), sp);
  assert.ok(SP.entryOk(raw.history[0]));
  assert.ok(!SP.entryOk({ ...raw.history[0], extra: 1 }));
  assert.ok(!SP.entryOk({ ...raw.history[0], result: { ...good, ok: true } }), "a result not as checked");
  const bad = {
    turn: -1,
    history: [{ id: 1 }, raw.history[0]],
    days: { x: { n: 1, ok: 0 }, "2026-12-16": { n: 1, ok: 2 } },
  };
  assert.deepEqual(SP.speakOf(bad), { turn: 0, history: raw.history, days: {} });
  assert.deepEqual(SP.speakOf(null), SP.emptySpeak());
});

test("every card word is an A1 word: an answer or a plural of data/words.json", () => {
  const read = (p: string): unknown => JSON.parse(fs.readFileSync(new URL(p, import.meta.url), "utf8"));
  const cards = read("../../data/speaking/cards.json") as Cards;
  const words = read("../../data/words.json") as { answer: string; plural?: string }[];
  const known = new Set(words.flatMap((w) => [w.answer, ...(w.plural ? [w.plural] : [])]));
  const all = cards.topics.flatMap((t) => t.words.map((w) => w.w));
  assert.ok(all.length > 50);
  assert.deepEqual(
    all.filter((w) => !known.has(w)),
    [],
  );
  assert.equal(new Set(cards.topics.map((t) => t.id)).size, cards.topics.length, "topic ids are unique");
});
