// Word sets (src/domain/sets.ts, DESIGN 10, docs/SET_FORMAT.md): the check of a set file, word identity, learning
// order, switches, changes, links, titles, the built-in sets and the preset ones.
// Usage: node --import ./tools/ts-register.mjs --test tools/domain/sets.test.ts   (or `make test`; builds the app
// into a temporary directory once)
process.env.TZ = "Europe/Berlin"; // as every domain test (the engine's and statistics' dates cross the time switches)

import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import * as SE from "../../src/domain/sets.ts";
import type { Settings } from "../../src/domain/types.ts";
import { BUILT } from "../test-built.ts";
import { codes, sample } from "../test-helpers.ts";

/* ---------------- word sets: the check (DESIGN 10.1, docs/SET_FORMAT.md) ---------------- */

test("the smallest set file gets the defaults: one group 'main' with order 100, id = w, pos other", () => {
  const res = SE.checkSet({
    format: 1,
    id: "kurs-woche-01",
    title: "Kurs",
    words: [{ w: " Wohnung ", ru: "квартира" }],
  });
  assert.deepEqual(res.problems, []);
  assert.deepEqual(res.set!.groups, [{ id: "main", title: "Kurs", order: 100 }]);
  assert.deepEqual(res.set!.words[0], {
    id: "Wohnung",
    group: "main",
    w: "Wohnung",
    ru: "квартира",
    pos: "other",
    a: [],
    pl: null,
    fem: null,
    forms: [],
    ex: [],
  });
});

test("a full set file: groups with order, words default to the first group, examples with and without translation", () => {
  const res = SE.checkSet(sample());
  assert.deepEqual(res.problems, []);
  assert.deepEqual(res.warnings, []);
  const set = res.set!;
  assert.deepEqual(set.title, { ru: "Курс: осень", en: "Course: autumn" });
  assert.deepEqual(
    set.groups.map((g) => [g.id, g.order]),
    [
      ["woche-01", 1],
      ["woche-02", 2],
    ],
  );
  const byId = Object.fromEntries(set.words.map((w) => [w.id, w]));
  assert.equal(byId.mieten!.group, "woche-01", "no group: the first group");
  assert.equal(byId.Feierabend!.group, "woche-02");
  assert.deepEqual(byId.wohnung!.ex, [
    ["Die [[Wohnung]] ist groß.", "Квартира большая."],
    ["Ich suche eine [[Wohnung]].", null],
  ]);
  assert.deepEqual(byId.wohnung!.a, ["die"]);
  assert.equal(byId.Vermieter!.fem, "die Vermieterin, -nen");
  const text = JSON.stringify(sample());
  assert.deepEqual(SE.parseSet(text).set, set, "parseSet = JSON.parse + checkSet");
  assert.deepEqual(SE.parseSet(text).file, sample(), "parseSet returns the file as it is, to be stored");
});

test("the check rejects a broken file and says which word and which field", () => {
  // a set file to break: any field may take any value
  const base = (): { [field: string]: unknown; words: Record<string, unknown>[] } => ({
    format: 1,
    id: "kurs",
    title: "T",
    words: [
      { w: "Haus", ru: "дом" },
      { w: "Baum", ru: "дерево" },
    ],
  });
  const cases: Record<string, [(f: ReturnType<typeof base>) => unknown, SE.ProblemCode]> = {
    format: [(f) => (f.format = 2), "format"],
    "set id with capitals": [(f) => (f.id = "Kurs"), "setId"],
    "set id of 41 characters": [(f) => (f.id = "a".repeat(41)), "setId"],
    "no title": [(f) => delete f.title, "title"],
    "empty title object": [(f) => (f.title = { ru: " " }), "title"],
    "groups not a list": [(f) => (f.groups = {}), "groups"],
    "group twice": [(f) => (f.groups = [{ id: "a" }, { id: "a" }]), "groupDup"],
    "bad group id": [(f) => (f.groups = [{ id: "Woche 1" }]), "groupId"],
    "group order as text": [(f) => (f.groups = [{ id: "a", order: "1" }]), "groupOrder"],
    "no words": [(f) => (f.words = []), "words"],
    "word without ru": [(f) => delete f.words[1]!.ru, "wordMissing"],
    "word without w": [(f) => (f.words[1]!.w = ""), "wordMissing"],
    "same id twice (default id = w)": [(f) => (f.words[1]!.w = "Haus"), "wordDup"],
    "unknown group": [(f) => (f.words[1]!.group = "x"), "wordGroup"],
    "article not der/die/das": [(f) => (f.words[1]!.a = ["dem"]), "wordArticle"],
    "unbalanced mark": [(f) => (f.words[1]!.ex = [["Der [[Baum ist alt."]]), "wordExample"],
    "empty mark": [(f) => (f.words[1]!.ex = [["Der [[]] ist [[Baum]]."]]), "wordExample"],
    "blank mark": [(f) => (f.words[1]!.ex = [["Der [[ ]] ist alt."]]), "wordExample"],
    "marks in the wrong order": [(f) => (f.words[1]!.ex = [["Der ]]Baum[[ ist alt."]]), "wordExample"],
    "stray closing mark": [(f) => (f.words[1]!.ex = [["Der [[Baum]] ist ]] alt [[."]]), "wordExample"],
    "a mark inside a mark": [(f) => (f.words[1]!.ex = [["Der [[Baum [[ist]] alt]]."]]), "wordExample"],
    "example of three parts": [(f) => (f.words[1]!.ex = [["a", "b", "c"]]), "wordExample"],
    "forms not a list": [(f) => (f.words[1]!.forms = "Bäume"), "wordField"],
    "plural not text": [(f) => (f.words[1]!.pl = 3), "wordField"],
    "word id of 81 characters": [(f) => (f.words[1]!.id = "x".repeat(81)), "wordId"],
    "control character in an id": [(f) => (f.words[1]!.id = "a\u0007b"), "wordId"],
  };
  for (const [name, [breakIt, code]] of Object.entries(cases)) {
    const f = base();
    breakIt(f);
    const res = SE.checkSet(f);
    assert.equal(res.set, null, name);
    assert.ok(codes(res).includes(code), `${name}: ${JSON.stringify(res.problems)}`);
  }
  const f = base();
  delete f.words[1]!.ru;
  assert.deepEqual(SE.checkSet(f).problems, [{ code: "wordMissing", n: 2, word: "Baum", field: "ru" }]);
  assert.deepEqual(codes(SE.parseSet("{ nope")), ["json"]);
  assert.deepEqual(codes(SE.parseSet("[1]")), ["notObject"]);
  const many = base();
  many.words = Array.from({ length: SE.MAX_WORDS + 1 }, (_, i) => ({ w: "w" + i, ru: "r" }));
  assert.deepEqual(codes(SE.checkSet(many)), ["tooMany"]);
  assert.deepEqual(codes(SE.parseSet(" ".repeat(SE.MAX_BYTES) + "{}")), ["tooBig"]);
  const broken = base();
  broken.words = Array.from({ length: 30 }, () => ({ w: "x" }));
  const res = SE.checkSet(broken);
  assert.equal(res.problems.length, SE.MAX_PROBLEMS + 1);
  assert.deepEqual(res.problems.at(-1), { code: "more", count: 30 - SE.MAX_PROBLEMS });
});

test("unknown fields are warnings, not problems; lenient spellings are accepted", () => {
  const res = SE.checkSet({
    format: 1,
    id: "k",
    title: "T",
    extra: 1,
    words: [{ w: "Haus", ru: "дом", note: "x", id: 7, a: "das", ex: ["Das [[Haus]] ist alt."] }],
  });
  assert.deepEqual(res.problems, []);
  assert.deepEqual(
    res.warnings.map((w) => w.code),
    ["unknownField", "unknownWordField"],
  );
  assert.deepEqual(
    [res.set!.words[0]!.id, res.set!.words[0]!.a, res.set!.words[0]!.ex],
    ["7", ["das"], [["Das [[Haus]] ist alt.", null]]],
  );
});

/* ---------------- past cards (DESIGN 16.1) ---------------- */

// The example of DESIGN 16.1 in a set with its present card; any field may be broken.
const pastFile = (): { [field: string]: unknown; words: Record<string, unknown>[] } => ({
  format: 1,
  id: "lessons",
  title: "T",
  groups: [
    { id: "verben-1", order: 1 },
    { id: "vergangenheit-1", order: 10 },
  ],
  words: [
    {
      id: "kommen-past",
      group: "vergangenheit-1",
      w: "kam",
      ru: "пришёл, приехал",
      pos: "past",
      of: "kommen",
      pret: { ich: "kam", du: "kamst", er: "kam", wir: "kamen", ihr: "kamt" },
      aux: "sein",
      pp: "gekommen",
      wrong: { pret: ["kommte", "kamm"], perf: ["hat gekommen", "ist gekommt"] },
      ex: [
        ["Er [[kam]] gestern spät nach Hause.", "Он вчера поздно пришёл домой."],
        ["Wir [[sind]] mit dem Zug [[gekommen]].", "Мы приехали на поезде."],
      ],
    },
    {
      id: "kommen",
      group: "verben-1",
      w: "kommen",
      ru: "приходить / приезжать",
      pos: "verb",
      conj: { ich: "komme", du: "kommst", er: "kommt", wir: "kommen", ihr: "kommt" },
    },
    { id: "haus", group: "verben-1", w: "Haus", ru: "дом", pos: "noun" },
  ],
});

test("a past card (DESIGN 16.1): the example is accepted, its fields kept and normalised", () => {
  const res = SE.checkSet(pastFile());
  assert.deepEqual(res.problems, []);
  assert.deepEqual(res.warnings, []);
  const card = res.set!.words[0]!;
  assert.deepEqual(
    [card.pos, card.of, card.pret, card.aux, card.pp, card.wrong],
    [
      "past",
      "kommen",
      { ich: "kam", du: "kamst", er: "kam", wir: "kamen", ihr: "kamt" },
      "sein",
      "gekommen",
      { pret: ["kommte", "kamm"], perf: ["hat gekommen", "ist gekommt"] },
    ],
  );
  assert.equal(card.conj, undefined, "a past card has no present");
  // spaces as conj has them; a separable Präteritum; `of` may name a later word; conj ignored on a past card
  const f = pastFile();
  Object.assign(f.words[0]!, {
    w: " kam  an ",
    of: "ankommen",
    pret: { ich: "kam an", du: " kamst  an", er: "kam an" },
    pp: " angekommen ",
    wrong: { pret: [" kommte an ", "kommte an"], perf: ["hat angekommen"] },
    conj: { ich: "komme", du: "kommst" },
    ex: [["Er [[kam]] um acht [[an]].", "Он прибыл в восемь."]],
  });
  f.words.push({ id: "ankommen", w: "ankommen", ru: "прибывать", conj: { ich: "komme an", er: "kommt an" } });
  const sep = SE.checkSet(f);
  assert.deepEqual(sep.problems, []);
  const c2 = sep.set!.words[0]!;
  assert.deepEqual(
    [c2.w, c2.pret, c2.pp, c2.wrong, c2.conj],
    [
      "kam an",
      { ich: "kam an", du: "kamst an", er: "kam an" },
      "angekommen",
      { pret: ["kommte an"], perf: ["hat angekommen"] },
      undefined,
    ],
  );
  // the fields of a past card mean nothing on another word: not kept, no warning
  const g = pastFile();
  Object.assign(g.words[2]!, { of: "kommen", aux: "sein", pp: "x" });
  const other = SE.checkSet(g);
  assert.deepEqual([other.problems, other.warnings], [[], []]);
  assert.equal(other.set!.words[2]!.of, undefined);
});

test("a past card: each missing or broken field is refused, with the word and the field named", () => {
  const card = (f: ReturnType<typeof pastFile>) => f.words[0]!;
  const cases: Record<string, [(f: ReturnType<typeof pastFile>) => unknown, SE.ProblemCode]> = {
    "no of": [(f) => delete card(f).of, "wordMissing"],
    "of not text": [(f) => (card(f).of = 3), "wordField"],
    "of names no word of the set": [(f) => (card(f).of = "gehen"), "wordOf"],
    "of names a word without conj": [(f) => (card(f).of = "haus"), "wordOf"],
    "of names the past card itself": [(f) => (card(f).of = "kommen-past"), "wordOf"],
    "of names a word refused by the check": [(f) => (f.words[1]!.conj = { ich: "komme" }), "wordOf"],
    "no pret": [(f) => delete card(f).pret, "wordMissing"],
    "pret not an object": [(f) => (card(f).pret = ["kam"]), "wordPret"],
    "pret with an unknown slot": [(f) => (card(f).pret = { ich: "kam", er: "kam", sie: "kam" }), "wordPret"],
    "pret with one slot": [(f) => (card(f).pret = { er: "kam" }), "wordPret"],
    "pret without er": [(f) => (card(f).pret = { ich: "kam", wir: "kamen" }), "wordPret"],
    "pret form not text": [(f) => (card(f).pret = { ich: "kam", er: "kam", wir: 3 }), "wordPret"],
    "w other than pret.er": [(f) => (card(f).w = "kamen"), "wordPret"],
    "no aux": [(f) => delete card(f).aux, "wordMissing"],
    "aux not haben or sein": [(f) => (card(f).aux = "werden"), "wordAux"],
    "no pp": [(f) => delete card(f).pp, "wordMissing"],
    "pp not text": [(f) => (card(f).pp = ["gekommen"]), "wordField"],
    "no wrong": [(f) => delete card(f).wrong, "wordMissing"],
    "wrong not an object": [(f) => (card(f).wrong = ["kommte"]), "wordWrong"],
    "wrong.pret empty": [(f) => (card(f).wrong = { pret: [], perf: ["hat gekommen"] }), "wordWrong"],
    "no wrong.perf": [(f) => (card(f).wrong = { pret: ["kommte"] }), "wordWrong"],
    "wrong.perf of blanks": [(f) => (card(f).wrong = { pret: ["kommte"], perf: [" "] }), "wordWrong"],
    "wrong.pret not text": [(f) => (card(f).wrong = { pret: [1], perf: ["hat gekommen"] }), "wordWrong"],
    "wrong.pret a right form": [
      (f) => (card(f).wrong = { pret: ["kommte", "kamen"], perf: ["x y"] }),
      "wordWrongRight",
    ],
    "wrong.perf a right form, other case": [
      (f) => (card(f).wrong = { pret: ["kommte"], perf: ["Ist gekommen"] }),
      "wordWrongRight",
    ],
    "wrong.perf a right form of another slot": [
      (f) => (card(f).wrong = { pret: ["kommte"], perf: ["sind gekommen"] }),
      "wordWrongRight",
    ],
  };
  for (const [name, [breakIt, code]] of Object.entries(cases)) {
    const f = pastFile();
    breakIt(f);
    const res = SE.checkSet(f);
    assert.equal(res.set, null, name);
    assert.ok(codes(res).includes(code), `${name}: ${JSON.stringify(res.problems)}`);
  }
  const f = pastFile();
  card(f).of = "haus";
  assert.deepEqual(SE.checkSet(f).problems, [{ code: "wordOf", n: 1, word: "kam", of: "haus" }]);
  const g = pastFile();
  card(g).wrong = { pret: ["kommte"], perf: ["ist  gekommen"] };
  assert.deepEqual(SE.checkSet(g).problems, [{ code: "wordWrongRight", n: 1, word: "kam", value: "ist gekommen" }]);
  // both du forms of hieß are right, so neither may be a wrong option
  const h = pastFile();
  Object.assign(card(h), {
    w: "hieß",
    of: "kommen",
    pret: { ich: "hieß", du: "hießest", er: "hieß", wir: "hießen", ihr: "hießt" },
    aux: "haben",
    pp: "geheißen",
    wrong: { pret: ["hies", "hießt"], perf: ["ist geheißen"] },
    ex: [],
  });
  assert.deepEqual(codes(SE.checkSet(h)), ["wordWrongRight"]);
});

test("a past card's examples whose marks spell no Präteritum or Perfekt form are a warning", () => {
  const f = pastFile();
  (f.words[0]!.ex as unknown[]).push(
    ["[[Bist]] du gestern [[gekommen]]?", "Ты вчера пришёл?"],
    ["Er [[hat]] [[gekommen]].", null],
    ["Er will [[kommen]].", null],
    ["Er kam spät.", null],
  );
  const res = SE.checkSet(f);
  assert.deepEqual(res.problems, []);
  assert.deepEqual(res.warnings, [{ code: "pastExamples", n: 1, word: "kam", count: 2, total: 6 }]);
});

/* ---------------- word sets: identity, order, changes, links ---------------- */

test("identity of a word: '<set>:<word>', split at the first colon", () => {
  assert.equal(SE.uidOf("a1-core", "w0001"), "a1-core:w0001");
  assert.deepEqual(SE.splitUid("kurs:a:b"), { set: "kurs", word: "a:b" });
  assert.equal(SE.splitUid("w0001"), null);
  assert.ok(SE.isUid("a1-core:w0001"));
  assert.ok(!SE.isUid("w0001") && !SE.isUid("A1:w") && !SE.isUid("kurs:") && !SE.isUid("kurs:" + "x".repeat(81)));
});

test("learning order: group order first, then position in the file, then the set's place in the list", () => {
  const mk = (
    id: string,
    groups: { id: string; order: number }[] | undefined,
    words: { w: string; ru: string; group?: string }[],
  ) => SE.checkSet({ format: 1, id, title: id, groups, words }).set!;
  const a = mk(
    "a",
    [
      { id: "g1", order: 10 },
      { id: "g2", order: 30 },
    ],
    [
      { w: "a1", ru: "x" },
      { w: "a2", ru: "x", group: "g2" },
      { w: "a3", ru: "x" },
    ],
  );
  const b = mk(
    "b",
    [{ id: "g", order: 10 }],
    [
      { w: "b1", ru: "x" },
      { w: "b2", ru: "x" },
      { w: "b3", ru: "x" },
    ],
  );
  const c = mk("c", undefined, [{ w: "c1", ru: "x" }]); // default order 100
  const ids = (rows: SE.OrderedWord[]) => rows.map((r) => r.uid);
  assert.deepEqual(ids(SE.orderedWords([a, b, c])), ["a:a1", "b:b1", "b:b2", "a:a3", "b:b3", "a:a2", "c:c1"]);
  assert.deepEqual(
    ids(SE.orderedWords([b, a, c])),
    ["b:b1", "a:a1", "b:b2", "b:b3", "a:a3", "a:a2", "c:c1"],
    "equal order and position: the set earlier in the list first",
  );
  const on = (set: string, group: string) => !(set === "a" && group === "g1") && set !== "c";
  assert.deepEqual(ids(SE.orderedWords([a, b, c], on)), ["b:b1", "b:b2", "b:b3", "a:a2"]);
  const row = SE.orderedWords([a])[0]!;
  assert.deepEqual([row.set.id, row.word.id, row.group.id], ["a", "a1", "g1"]);
});

test("set and group switches: absent means the set's default; only switched-off groups are stored", () => {
  const settings: Pick<Settings, "sets" | "groupsOff"> = { sets: { x: false, y: true }, groupsOff: { "y:g2": true } };
  assert.equal(SE.setOn(settings, "x", true), false);
  assert.equal(SE.setOn(settings, "y", false), true);
  assert.equal(SE.setOn(settings, "z", false), false);
  assert.equal(SE.setOn(settings, "z"), true, "an added set is on");
  assert.equal(SE.setOn({}, "z", true), true);
  assert.equal(SE.groupOn(settings, "y", "g2"), false);
  assert.equal(SE.groupOn(settings, "y", "g3"), true, "a new group is on");
  assert.equal(SE.groupOn({}, "y", "g2"), true);
});

test("what changed between two versions of a set", () => {
  const v1 = SE.checkSet(sample()).set;
  assert.equal(SE.diffSets(v1, SE.checkSet(sample()).set!).same, true, "no changes");
  const f = sample();
  f.groups!.push({ id: "woche-03", title: "Woche 3", order: 3 });
  f.words.push({ group: "woche-03", w: "Urlaub", ru: "отпуск" }, { group: "woche-03", w: "Reise", ru: "поездка" });
  f.words[1]!.ru = "арендовать";
  f.words.splice(3, 1);
  const d = SE.diffSets(v1, SE.checkSet(f).set!);
  assert.deepEqual([d.added, d.removed, d.changed, d.groupsAdded, d.groupsRemoved, d.same], [2, 1, 1, 1, 0, false]);
  const g = sample();
  g.groups![1]!.order = 0;
  const d2 = SE.diffSets(v1, SE.checkSet(g).set!);
  assert.deepEqual([d2.same, d2.other, d2.added], [false, true, 0], "a new order number is a change");
  assert.equal(SE.diffSets(null, v1!).added, 7, "a new set: every word is new");
});

test("set links: GitHub file pages become raw addresses, relative addresses resolve against the page", () => {
  const page = "http://192.168.1.20:8788/deu-trainer/?debug#sets";
  const cases: [string, string][] = [
    [
      "https://github.com/anna/woerter/blob/main/sets/kurs.json",
      "https://raw.githubusercontent.com/anna/woerter/main/sets/kurs.json",
    ],
    [
      "github.com/anna/woerter/blob/v2/kurs.json?plain=1#L3",
      "https://raw.githubusercontent.com/anna/woerter/v2/kurs.json",
    ],
    [
      "https://github.com/anna/woerter/raw/main/kurs.json",
      "https://raw.githubusercontent.com/anna/woerter/main/kurs.json",
    ],
    [
      "https://raw.githubusercontent.com/anna/woerter/main/kurs.json",
      "https://raw.githubusercontent.com/anna/woerter/main/kurs.json",
    ],
    ["  sets/kurs-woche-01.json ", "http://192.168.1.20:8788/deu-trainer/sets/kurs-woche-01.json"],
    ["/deu-trainer/sets/a.json", "http://192.168.1.20:8788/deu-trainer/sets/a.json"],
    ["https://example.org/a.json?v=1#x", "https://example.org/a.json?v=1"],
  ];
  for (const [input, want] of cases) assert.equal(SE.resolveSetUrl(input, page), want, input);
  for (const bad of ["", "   ", "javascript:alert(1)", "ftp://example.org/a.json", "data:application/json,{}"])
    assert.equal(SE.resolveSetUrl(bad, page), null, bad);
  assert.equal(
    SE.linkLabel("https://raw.githubusercontent.com/a/b/main/k.json", "http://x"),
    "raw.githubusercontent.com",
  );
  assert.equal(SE.linkLabel("http://x:1/deu-trainer/sets/k.json", "http://x:1"), "sets/k.json");
});

test("titles: a text, or the interface language, else Russian, else English", () => {
  assert.equal(SE.titleText("Kurs", "en"), "Kurs");
  assert.equal(SE.titleText({ ru: "Курс", en: "Course" }, "en"), "Course");
  assert.equal(SE.titleText({ ru: "Курс" }, "en"), "Курс");
  assert.equal(SE.titleText({ de: "Kurs" }, "en"), "Kurs");
  assert.equal(SE.titleText(null, "en", "id"), "id");
});

test("the built-in sets of the build pass the app's check, keep their word ids and come in order", () => {
  const { index, sets } = BUILT;
  assert.deepEqual(
    index.map((e) => [e.id, e.default, e.file]),
    [
      ["a1-core", true, "a1-core.json"],
      ["a1-extra", false, "a1-extra.json"],
    ],
  );
  for (const [i, set] of sets.entries()) {
    assert.equal(set.words.length, index[i]!.count);
    assert.equal(set.groups.length, 1);
    assert.ok(
      set.words.every((w) => /^w\d{4}$/.test(w.id)),
      "built-in word ids stay w0001 …",
    );
  }
  assert.deepEqual(
    sets.map((s) => s.groups[0]!.order),
    [1000, 2000],
  );
  const words = JSON.parse(fs.readFileSync(new URL("../../data/words.json", import.meta.url)) as unknown as string) as {
    id: string;
    set: string;
    rank: number;
  }[];
  const core = words.filter((w) => w.set === "a1-core").sort((x, y) => x.rank - y.rank);
  assert.deepEqual(
    sets[0]!.words.map((w) => w.id),
    core.map((w) => w.id),
    "the words of the first set in rank order",
  );
  const order = SE.orderedWords(sets).map((r) => r.uid);
  assert.equal(order.length, words.length);
  assert.ok(
    order.slice(0, core.length).every((id) => id.startsWith("a1-core:")),
    "core before extra",
  );
});

test("preset sets: the owner's two sets by their fixed links, in this order", () => {
  assert.deepEqual(SE.PRESET_SETS, [
    { id: "artsiom-a1-lessons", url: SE.LESSONS_URL },
    { id: "pronomen", url: SE.PRONOUNS_URL },
  ]);
  assert.equal(
    SE.LESSONS_URL,
    "https://raw.githubusercontent.com/lezeroq/deu-trainer/main/sets/artsiom-a1-lessons.json",
  );
  assert.equal(SE.PRONOUNS_URL, "https://raw.githubusercontent.com/lezeroq/deu-trainer/main/sets/pronomen.json");
  assert.equal(SE.presetUrl("artsiom-a1-lessons"), SE.LESSONS_URL);
  assert.equal(SE.presetUrl("pronomen"), SE.PRONOUNS_URL);
  assert.equal(SE.presetUrl("a1-core"), null);
  const own = JSON.parse(
    fs.readFileSync(new URL("../../sets/artsiom-a1-lessons.json", import.meta.url)) as unknown as string,
  ) as { id: string };
  assert.equal(own.id, SE.PRESET_SETS[0]!.id, "the file at the link is the set of that id");
  // every preset is built from data/lessons/<id>/ into sets/<id>.json (tools/build_lessons.py --set <id>)
  for (const p of SE.PRESET_SETS) {
    assert.ok(p.url.endsWith(`/sets/${p.id}.json`), p.url);
    const source = JSON.parse(
      fs.readFileSync(new URL(`../../data/lessons/${p.id}/words.json`, import.meta.url)) as unknown as string,
    ) as { id: string };
    assert.equal(source.id, p.id, "the source of the set is the set of that id");
  }
});
