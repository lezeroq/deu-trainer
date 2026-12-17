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
  assert.match(t.user, /never about punctuation/i);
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

test("tables only for a form's mistake, of the learner's word; tips only about the sentence, none preferred", () => {
  const topic = { id: "t", de: "Familie", ru: "Семья", words: [] };
  for (const u of [
    SP.askCheckTask(topic, "Eltern", "x").user,
    SP.answerCheckTask(topic, "Eltern", { de: "?", ru: "?" }, "x").user,
  ]) {
    assert.match(u, /"table" only for a mistake in a form/);
    assert.match(u, /never for word order, a missing word/);
    assert.match(u, /Its kind matches the mistake/);
    assert.match(u, /the forms of the learner's word itself/);
    assert.match(u, /"head":\["Падеж","Ihr- \(мн\. ч\.\)"\]/);
    assert.match(u, /only about this sentence/);
    assert.match(u, /an empty list is normal and preferred/);
    assert.match(u, /never a tip the sentence already follows, never an example unrelated to the card/);
    assert.doesNotMatch(u, /"head":\["…"\]/, "the template's table has two columns");
  }
});

test("the AI's own German: common A1 words, the simple present, and a gloss of its words", () => {
  const topic = { id: "t", de: "Gesundheit / Körper", ru: "Здоровье", words: [] };
  const q = SP.questionTask(topic, "Körper");
  assert.match(q.system, /most common A1 words \(Goethe A1 Wortliste\), the simple present/);
  assert.match(q.user, /"gl": each word of that German as written there/);
  assert.match(q.user, /"gl":\{"Wort":"слово"\}/);
  const ask = SP.askCheckTask(topic, "Körper", "x").user;
  assert.match(ask, /In reply, "gl"/);
  assert.match(ask, /"reply":\{"de":"…","ru":"перевод ответа","gl":\{/);
  const gl = { Wie: "как", fühlt: "чувствует", Körper: "тело" };
  assert.deepEqual(q.check({ de: "Wie fühlt sich Ihr Körper?", ru: "Как чувствует себя ваше тело?", gl }), {
    de: "Wie fühlt sich Ihr Körper?",
    ru: "Как чувствует себя ваше тело?",
    gl,
  });
  assert.deepEqual(SP.askCheckTask(topic, "Körper", "x").check({ ...good, reply: { ...good.reply, gl } })?.reply, {
    ...good.reply,
    gl,
  });
});

test("a bad gloss is dropped, not a failure", () => {
  const de = { de: "Wie geht's?", ru: "Как дела?" };
  const many = Object.fromEntries(Array.from({ length: SP.GLOSS_MAX + 1 }, (_, i) => [`w${i}`, "x"]));
  for (const gl of [[], "x", {}, { a: 1 }, { a: "" }, { "": "x" }, { a: "x".repeat(SP.GLOSS_LEN + 1) }, many, null])
    assert.deepEqual(SP.deRuOf({ ...de, gl }), de, JSON.stringify(gl));
  assert.deepEqual(SP.glossOf({ Haus: "дом" }), { Haus: "дом" });
  assert.equal(Object.keys(SP.glossOf(Object.fromEntries(Object.entries(many).slice(1)))!).length, SP.GLOSS_MAX);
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

test("an entry with a gloss on its question and reply is kept; an old one without is too", () => {
  const gl = { Wo: "где", wohnst: "живёшь" };
  const old = JSON.parse(JSON.stringify(entry(1, false))) as Entry;
  assert.ok(SP.entryOk(old), "no gl: as stored today");
  const result = SP.checkedOf({ ...good, reply: { ...good.reply, gl } }, "ask", old.mine)!;
  const withGl = JSON.parse(JSON.stringify({ ...old, result })) as Entry;
  assert.deepEqual(withGl.result.reply?.gl, gl);
  assert.ok(SP.entryOk(withGl));
  const asked = { ...old, mode: "answer", q: { de: "Wo wohnst du?", ru: "Где ты живёшь?", gl }, result: { ...result } };
  delete (asked.result as Partial<SP.Checked>).reply;
  assert.ok(SP.entryOk(JSON.parse(JSON.stringify(asked))), "a question with its gloss");
  assert.ok(!SP.entryOk({ ...withGl, result: { ...result, reply: { ...good.reply, gl: { a: 1 } } } }));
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

test("the learner's sentence marked: green when right, only content mistakes orange, else the changes inline", () => {
  const c = (mistakes: SP.Mistake[], fixed = "-"): SP.Checked => ({
    ok: !mistakes.length,
    fixed,
    ru: "",
    mistakes,
    tips: [],
  });
  const m = (was: string, fix: string, kind?: SP.MistakeKind): SP.Mistake => ({
    was,
    fix,
    why: "y",
    ...(kind ? { kind } : {}),
  });
  const mine = "Meine Lerhrerin heißt Kate";
  const plain = (mark: "ok" | "warn" | null) => ({ mark, segs: [{ text: mine }] });
  assert.deepEqual(SP.markMine(mine, c([])), plain("ok"));
  assert.deepEqual(SP.markMine(mine, c([m(mine, "Wie heißt …?", "content")], "Wie heißt …?")), plain("warn"));
  const inline = {
    mark: null,
    segs: [{ text: "Meine " }, { was: "Lerhrerin", fix: "Lehrerin" }, { text: " heißt Kate" }],
  };
  const fixed = "Meine Lehrerin heißt Kate.";
  assert.deepEqual(SP.markMine(mine, c([m("x", "y")], fixed)), inline, "no kind is grammar; `was` is not used");
  assert.deepEqual(
    SP.markMine(mine, c([m(mine, "?", "content"), m("Lerhrerin", "Lehrerin", "grammar")], fixed)),
    inline,
    "both kinds: the changes inline",
  );
  assert.deepEqual(SP.markMine(mine, c([m("a", "b")], "meine lerhrerin, heißt Kate!")), plain(null), "no change");
});

test("the changes inline come from a word diff against fixed, at the right place", () => {
  const d = SP.diffMine;
  // a real check (Einkaufen / Preis): the second "der" is the mistake, not the first
  assert.deepEqual(d("Was ist der Preis für der Tisch", "Was ist der Preis für den Tisch?"), [
    { text: "Was ist der Preis für " },
    { was: "der", fix: "den" },
    { text: " Tisch" },
  ]);
  assert.deepEqual(d("Ich gehe Schule.", "Ich gehe zur Schule."), [
    { text: "Ich gehe " },
    { was: "", fix: "zur" },
    { text: " Schule." },
  ]);
  assert.deepEqual(d("Wie alt bist?", "Wie alt bist du?"), [
    { text: "Wie alt bist " },
    { was: "", fix: "du" },
    { text: "?" },
  ]);
  assert.deepEqual(d("Geht es gut?", "Wie geht es dir gut?")[0], { was: "", fix: "Wie" }, "missing first word");
  assert.deepEqual(d("Ich habe der der Hund", "Ich habe den Hund").filter((x) => "was" in x).length, 1);
  assert.deepEqual(d("Ich habe ein Hund und ein Katze.", "Ich habe einen Hund und eine Katze."), [
    { text: "Ich habe " },
    { was: "ein", fix: "einen" },
    { text: " Hund und " },
    { was: "ein", fix: "eine" },
    { text: " Katze." },
  ]);
  assert.deepEqual(d("Das ist das Buch von das Lehrer", "Das ist das Buch von dem Lehrer"), [
    { text: "Das ist das Buch von " },
    { was: "das", fix: "dem" },
    { text: " Lehrer" },
  ]);
  assert.deepEqual(d("Ich wohne in in Berlin", "Ich wohne in Berlin"), [
    { text: "Ich wohne in " },
    { was: "in", fix: "" },
    { text: " Berlin" },
  ]);
  assert.deepEqual(d("Ich wohne in Berlin.", "Ich wohne in Berlins."), [
    { text: "Ich wohne in " },
    { was: "Berlin", fix: "Berlins" },
    { text: "." },
  ]);
  for (const [a, b] of [
    ["wie heißt du", "Wie heißt du?"],
    ["Ich glaube, es ist gut!", "ich glaube es ist gut."],
    ["Wie geht's", "Wie gehts?"],
  ])
    assert.deepEqual(d(a!, b!), [{ text: a }], `${a} → ${b}: punctuation and case are no change`);
});

test("natural: optional, a bad one dropped; the fresh check drops one that is fixed but for case and punctuation", () => {
  const topic = { id: "t", de: "Einkaufen", ru: "Покупки", words: [] };
  const natural = { de: "Wie hoch ist der Preis für den Tisch?", ru: "Какова цена стола?", gl: { hoch: "высокий" } };
  assert.deepEqual(SP.checkedOf({ ...good, natural }, "ask", "x")?.natural, natural);
  assert.ok(!("natural" in SP.checkedOf(good, "ask", "x")!), "absent");
  for (const bad of [null, "x", { de: "x" }, { de: "", ru: "y" }])
    assert.ok(!("natural" in SP.checkedOf({ ...good, natural: bad }, "answer", "x")!), JSON.stringify(bad));
  const ask = SP.askCheckTask(topic, "Preis", "x");
  assert.deepEqual(ask.check({ ...good, natural })?.natural, natural);
  assert.ok(!("natural" in ask.check({ ...good, natural: { de: "wie ALT bist du", ru: "?" } })!), "same as fixed");
  const right = { ...good, mistakes: [], natural: { de: "Wie alt sind Sie?", ru: "Сколько вам лет?" } };
  const ok = SP.answerCheckTask(topic, "Preis", { de: "?", ru: "?" }, "Wie alt bist du").check(right);
  assert.equal(ok?.ok, true, "never a mistake");
  assert.equal(ok?.natural?.de, "Wie alt sind Sie?", "also on a right answer");
  for (const u of [ask.user, SP.answerCheckTask(topic, "Preis", { de: "?", ru: "?" }, "x").user]) {
    assert.match(u, /- natural: how a native speaker would naturally say the same thing, still A1 and short/);
    assert.match(u, /otherwise null\. Never a mistake/);
    assert.match(u, /never the natural version below/);
    assert.match(u, /"natural":\{"de":"…","ru":"перевод natural","gl":\{/);
    assert.match(u, /enough neighbouring words to be unambiguous/);
  }
  assert.match(ask.user, /natural keeps the card's word/);
  // a stored entry: with natural (after reply, as the fresh check gives it) and without both pass unchanged
  const mine = "Was ist der Preis für der Tisch";
  const v = { ...good, fixed: "Was ist der Preis für den Tisch", natural };
  const stored = (result: SP.Checked): Entry =>
    JSON.parse(JSON.stringify({ id: "e", at: 1, topic: "t", word: "Preis", mode: "ask", mine, result })) as Entry;
  assert.ok(SP.entryOk(stored(ask.check(v)!)));
  assert.ok(SP.entryOk(stored(SP.askCheckTask(topic, "Preis", mine).check(good)!)), "an old entry without it");
});

test("a mistake's kind: kept when grammar or content, dropped otherwise; old entries without it pass", () => {
  const v = (kind: unknown) => ({ ...good, mistakes: [{ ...good.mistakes[0], kind }] });
  assert.equal(SP.checkedOf(v("content"), "ask", "x")?.mistakes[0]?.kind, "content");
  assert.ok(!("kind" in SP.checkedOf(v("style"), "ask", "x")!.mistakes[0]!));
  assert.ok(SP.checkedOf(good, "ask", "x"), "no kind");
  assert.match(SP.askCheckTask({ id: "t", de: "x", ru: "x", words: [] }, "w", "x").user, /"kind" "content" for/);
});

test("the next random card: every card before any repeats, never the card just done twice in a row", () => {
  const cards = JSON.parse(
    fs.readFileSync(new URL("../../data/speaking/cards.json", import.meta.url), "utf8"),
  ) as Cards;
  const total = cards.topics.reduce((n, t) => n + t.words.length, 0);
  let seed = 7;
  const rng = (): number => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  const history: Entry[] = [];
  const key = (x: { topic: string; word: string }): string => `${x.topic}/${x.word}`;
  const done: string[] = [];
  for (let round = 0; round < 2; round++)
    for (let i = 0; i < total; i++) {
      const last = history[0] ?? null;
      const pick = SP.nextCard(cards, history, last, rng)!;
      const k = key({ topic: pick.topic.id, word: pick.word.w });
      assert.notEqual(k, last && key(last), "not the card just done");
      done.push(k);
      history.unshift({ ...entry(i, true), topic: pick.topic.id, word: pick.word.w });
    }
  assert.equal(new Set(done.slice(0, total)).size, total, "the first round: every card once");
  assert.equal(new Set(done.slice(total)).size, total, "the second round too");
  const one: Cards = { topics: [{ id: "t", de: "T", ru: "T", words: [{ w: "Haus", ru: "дом" }] }] };
  assert.equal(SP.nextCard(one, [], { topic: "t", word: "Haus" }, rng)?.word.w, "Haus", "the only card");
  assert.equal(SP.nextCard({ topics: [] }, [], null, rng), null);
});

test("a refused check says why (the request log)", () => {
  const why = (v: unknown, mode: "ask" | "answer"): string | null => {
    let r: string | null = null;
    SP.checkedOf(v, mode, "x", (s) => (r = s));
    return r;
  };
  const good = { fixed: "a", ru: "b", mistakes: [], tips: [], reply: { de: "c", ru: "d" } };
  assert.equal(why(good, "ask"), null);
  assert.equal(why([], "ask"), "not an object");
  assert.equal(why({ ...good, fixed: "" }, "ask"), "fixed: not a text");
  assert.equal(why({ ...good, mistakes: {} }, "ask"), "mistakes: not a list");
  const m = { was: "a", fix: "b", why: "c" };
  assert.equal(why({ ...good, mistakes: [m, { ...m, why: 1 }] }, "answer"), "mistakes[1].why: not a text");
  assert.equal(why({ ...good, reply: { de: "c" } }, "ask"), "reply.ru: not a text");
  assert.equal(why({ ...good, reply: undefined }, "answer"), null, "no reply asked on an answer");
  assert.equal(why({ ...good, tips: "x" }, "answer"), "tips: not a list");
});
