// Verbs with forms (src/domain/forms.ts and the forms track of src/domain/engine.ts, DESIGN 11): the table of
// forms, vowel changes, the forms exercises and the steps of a forms word.
// Usage: node --import ./tools/ts-register.mjs --test tools/domain/forms.test.ts   (or `make test`)
process.env.TZ = "Europe/Berlin"; // as every domain test (the engine's and statistics' dates cross the time switches)

import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import * as E from "../../src/domain/engine.ts";
import * as F from "../../src/domain/forms.ts";
import * as FSRS from "../../src/domain/fsrs.ts";
import * as SE from "../../src/domain/sets.ts";
import type { Conj, Learn, Slot } from "../../src/domain/types.ts";
import {
  ago,
  between,
  codes,
  formsSet,
  ids,
  memory,
  pastSet,
  r4,
  sample,
  sentenceSet,
  TODAY,
  word,
} from "../test-helpers.ts";
import type { Picked, SetWordJson } from "../test-helpers.ts";

/* ---------------- verbs with forms (DESIGN 11) ---------------- */

const conjOf = (...f: string[]): F.Conj =>
  Object.fromEntries(F.SLOTS.map((s, i) => [s, f[i]] as const).filter(([, v]) => v));
// A part of a form in the table of forms.
type Part = ReturnType<typeof F.formsTable>["rows"][number]["parts"][number];
// A form as text: [differs], ·ending, _x where the regular form has the letters x more.
const showParts = (parts: Part[]) =>
  parts
    .map((p) => (p.k === "irr" ? `[${p.t}]` : p.k === "end" ? `·${p.t}` : p.k === "miss" ? `_${p.m}` : p.t))
    .join("");
const table = (w: string, ...f: string[]) => {
  const tb = F.formsTable({ w, conj: conjOf(...f) });
  return [tb.regular, tb.rows.map((r) => showParts(r.parts)).join("  ")];
};

test("table of forms: endings apart, what differs from the regular pattern marked, regular verbs noted", () => {
  const cases: Record<string, [string[], boolean, string]> = {
    sein: [["bin", "bist", "ist", "sind", "seid"], false, "[bin]  [bi]·st  [is]·t  s[ind]  sei[d]"],
    haben: [["habe", "hast", "hat", "haben", "habt"], false, "hab·e  ha_b·st  ha_b·t  hab·en  hab·t"],
    arbeiten: [
      ["arbeite", "arbeitest", "arbeitet", "arbeiten", "arbeitet"],
      true,
      "arbeit·e  arbeit·est  arbeit·et  arbeit·en  arbeit·et",
    ],
    heißen: [["heiße", "heißt", "heißt", "heißen", "heißt"], true, "heiß·e  heiß·t  heiß·t  heiß·en  heiß·t"],
    fahren: [["fahre", "fährst", "fährt", "fahren", "fahrt"], false, "fahr·e  f[ä]hr·st  f[ä]hr·t  fahr·en  fahr·t"],
    nehmen: [["nehme", "nimmst", "nimmt", "nehmen", "nehmt"], false, "nehm·e  n[im]m·st  n[im]m·t  nehm·en  nehm·t"],
    wissen: [["weiß", "weißt", "weiß", "wissen", "wisst"], false, "w[eiß]_e  w[eiß]·t  w[eiß]_t  wiss·en  wiss·t"],
    können: [["kann", "kannst", "kann", "können", "könnt"], false, "k[a]nn_e  k[a]nn·st  k[a]nn_t  könn·en  könn·t"],
    möchten: [
      ["möchte", "möchtest", "möchte", "möchten", "möchtet"],
      false,
      "möcht·e  möcht·est  möchte_t  möcht·en  möcht·et",
    ],
    aufstehen: [
      ["stehe auf", "stehst auf", "steht auf", "stehen auf", "steht auf"],
      true,
      "steh·e auf  steh·st auf  steh·t auf  steh·en auf  steh·t auf",
    ],
    fernsehen: [
      ["sehe fern", "siehst fern", "sieht fern", "sehen fern", "seht fern"],
      false,
      "seh·e fern  s[i]eh·st fern  s[i]eh·t fern  seh·en fern  seh·t fern",
    ],
    einladen: [
      ["lade ein", "lädst ein", "lädt ein", "laden ein", "ladet ein"],
      false,
      "lad·e ein  l[ä]d·st ein  l[ä]d·t ein  lad·en ein  lad·et ein",
    ],
    tun: [["tue", "tust", "tut", "tun", "tut"], true, "tu·e  tu·st  tu·t  tu·n  tu·t"],
    werden: [["werde", "wirst", "wird", "werden", "werdet"], false, "werd·e  w[ir]·st  w[i]rd_t  werd·en  werd·et"],
    wehtun: [
      ["tue weh", "tust weh", "tut weh", "tun weh", "tut weh"],
      true,
      "tu·e weh  tu·st weh  tu·t weh  tu·n weh  tu·t weh",
    ],
    öffnen: [["öffne", "öffnest", "öffnet", "öffnen", "öffnet"], true, "öffn·e  öffn·est  öffn·et  öffn·en  öffn·et"],
    essen: [["esse", "isst", "isst", "essen", "esst"], false, "ess·e  [i]ss·t  [i]ss·t  ess·en  ess·t"],
    halten: [["halte", "hältst", "hält", "halten", "haltet"], false, "halt·e  h[ä]lt·st  h[ä]lt_t  halt·en  halt·et"],
  };
  for (const [w, [forms, regular, shown]] of Object.entries(cases))
    assert.deepEqual(table(w, ...forms), [regular, shown], w);
  // fewer slots, in slot order whatever the order in the file
  const two = F.formsTable({ w: "möchten", conj: { er: "möchte", ich: "möchte" } });
  assert.deepEqual(
    two.rows.map((r) => [r.slot, r.label]),
    [
      ["ich", "ich"],
      ["er", "er/sie/es"],
    ],
  );
  assert.equal(F.SLOT_LABEL.wir, "wir / sie / Sie");
});

test("table of forms: the letters the regular form would have where a form has fewer", () => {
  const missingOf = (w: string, ...f: string[]) =>
    F.formsTable({ w, conj: conjOf(...f) }).rows.map((r) =>
      r.parts
        .filter((p) => p.k === "miss")
        .map((p) => p.m)
        .join(),
    );
  assert.deepEqual(missingOf("haben", "habe", "hast", "hat", "haben", "habt"), ["", "b", "b", "", ""]);
  assert.deepEqual(missingOf("können", "kann", "kannst", "kann", "können", "könnt"), ["e", "", "t", "", ""]);
  // er wird against werd-e-t: the missing ending is -t (the linking -e- is not shown), with the changed vowel
  assert.deepEqual(missingOf("werden", "werde", "wirst", "wird", "werden", "werdet"), ["", "", "t", "", ""]);
  const wird = F.formsTable({ w: "werden", conj: conjOf("werde", "wirst", "wird", "werden", "werdet") }).rows[2]!;
  assert.deepEqual(
    wird.parts.map((p) => [p.t, p.k ?? "", p.m ?? ""]),
    [
      ["w", "", ""],
      ["i", "irr", ""],
      ["rd", "", ""],
      ["", "miss", "t"],
    ],
  );
  assert.equal(wird.parts.map((p) => p.t).join(""), "wird", "the parts spell the form: the mark takes no letters");
});

test("table of forms: a verb whose every form is irregular is shown plain; one regular form keeps the marks", () => {
  const plain = (w: string, ...f: string[]) => F.formsTable({ w, conj: conjOf(...f) }).plain;
  assert.equal(plain("sein", "bin", "bist", "ist", "sind", "seid"), true);
  assert.equal(plain("haben", "habe", "hast", "hat", "haben", "habt"), false);
  assert.equal(plain("wissen", "weiß", "weißt", "weiß", "wissen", "wisst"), false);
  assert.equal(plain("können", "kann", "kannst", "kann", "können", "könnt"), false);
  assert.equal(plain("werden", "werde", "wirst", "wird", "werden", "werdet"), false);
  assert.equal(plain("arbeiten", "arbeite", "arbeitest", "arbeitet", "arbeiten", "arbeitet"), false);
  const sein = F.formsTable({ w: "sein", conj: conjOf("bin", "bist", "ist", "sind", "seid") });
  assert.deepEqual(F.irregularSlots({ w: "sein", conj: conjOf("bin", "bist", "ist", "sind", "seid") }).length, 5);
  assert.deepEqual(
    sein.rows.map((r) => r.parts.map((p) => p.t).join("")),
    ["bin", "bist", "ist", "sind", "seid"],
    "the parts still spell the forms",
  );
});

test("regular pattern: stem without -en/-n and the separable prefix, -e- after t/d, -t after s/ß/z/x", () => {
  const forms = (w: string, conj: F.Conj = { ich: "x", du: "y" }) => F.regularForms(w, conj).forms;
  assert.deepEqual(Object.values(forms("lernen")), ["lerne", "lernst", "lernt", "lernen", "lernt"]);
  assert.deepEqual(Object.values(forms("arbeiten")), ["arbeite", "arbeitest", "arbeitet", "arbeiten", "arbeitet"]);
  assert.deepEqual(Object.values(forms("rechnen")), ["rechne", "rechnest", "rechnet", "rechnen", "rechnet"]);
  assert.deepEqual(Object.values(forms("tanzen")), ["tanze", "tanzt", "tanzt", "tanzen", "tanzt"]);
  assert.deepEqual(Object.values(forms("wohnen")), ["wohne", "wohnst", "wohnt", "wohnen", "wohnt"]);
  const r = F.regularForms("aufstehen", { ich: "stehe auf", du: "stehst auf" });
  assert.deepEqual([r.prefix, r.base, r.stem, r.forms.ihr], ["auf", "stehen", "steh", "steht auf"]);
  assert.equal(F.separablePrefix({ du: "siehst fern", ich: "sehe fern" }), "fern");
  assert.equal(F.separablePrefix({ ich: "bin", du: "bist" }), "");
});

test("slots of an example: the marks joined by a space spell a slot's form; shared forms count for each", () => {
  const conj = formsSet().words[2]!.conj; // aufstehen
  assert.deepEqual(F.exampleSlots("Ich [[stehe]] um sieben Uhr [[auf]].", conj), ["ich"]);
  assert.deepEqual(F.exampleSlots("[[Steht]] ihr früh [[auf]]?", conj), ["er", "ihr"]);
  assert.deepEqual(F.exampleSlots("Ich will früh [[aufstehen]].", conj), [], "an infinitive: shown only");
  assert.deepEqual(F.exampleSlots("Ich [[stehe]] früh.", conj), [], "one part of a separable form is not a form");
  assert.deepEqual(F.exampleSlots("Kein Wort markiert.", conj), []);
  const sein = formsSet().words[0]!.conj;
  assert.deepEqual(F.exampleSlots("[[Bist]] du zu Hause?", sein), ["du"]);
});

test("forms choice: the distinct forms and the infinitive, shuffled, at least three", () => {
  const sein = formsSet().words[0]!;
  const opts = F.formOptions(sein, E.seeded(3));
  assert.deepEqual([...opts].sort(), ["bin", "bist", "ist", "seid", "sein", "sind"]);
  const auf = formsSet().words[2]!;
  assert.deepEqual([...F.formOptions(auf, E.seeded(1))].sort(), [
    "aufstehen",
    "stehe auf",
    "stehen auf",
    "stehst auf",
    "steht auf",
  ]);
  const few = F.formOptions({ w: "möchten", conj: { ich: "möchte", er: "möchte" }, forms: [] }, E.seeded(2));
  assert.ok(few.length >= F.MIN_OPTIONS && few.includes("möchte") && few.includes("möchten"), few.join());
  const orders = new Set([1, 2, 3, 4, 5].map((n) => F.formOptions(sein, E.seeded(n)).join()));
  assert.ok(orders.size > 1, "shuffled");
});

test("step 7 sentences: slots rotate with right answers, sentences rotate within a slot, a mistake asks the slot again", () => {
  const sein = formsSet().words[0]!;
  const sentences = sein.ex.map((e) => e[0]);
  // every sentence step 7 may show, by slot (the right answers and mistakes of many answers)
  const shown = (ex: string[], conj: Conj, seed = 0) => {
    const by: Partial<Record<Slot, Set<number>>> = {};
    for (let r = 0; r < 30; r++)
      for (let m = 0; m < 4; m++) {
        const p = F.pickFormSentence(ex, conj, { right: r, mistakes: m, seed })!;
        (by[p.slot] ??= new Set()).add(p.idx);
      }
    return by;
  };
  const bySlot = shown(sentences, sein.conj, 7);
  assert.deepEqual(Object.keys(bySlot).sort(), [...F.SLOTS].sort(), "every slot has a sentence");
  assert.ok(!Object.values(bySlot).some((s) => s.has(6)), "the infinitive sentence is never asked");
  // ten right answers in a row from any start cover every slot
  for (const start of [0, 3, 11]) {
    const seen = new Set<string>();
    for (let r = start; r < start + 10; r++)
      seen.add(F.pickFormSentence(sentences, sein.conj, { right: r, seed: 7 })!.slot);
    assert.equal(seen.size, F.SLOTS.length, `from ${start}`);
  }
  // a slot's sentences come round in turn: "er" has two, so the same one only every second time
  const er: number[] = [];
  for (let r = 0; r < 20; r++) {
    const p = F.pickFormSentence(sentences, sein.conj, { right: r, seed: 7 })!;
    if (p.slot === "er") er.push(p.idx);
  }
  assert.deepEqual(er.slice(0, 2).sort(), [2, 5]);
  assert.deepEqual(er.slice(2, 4), er.slice(0, 2), "after both, again in the same order");
  // a wrong answer: the same slot, the next sentence of it
  const first = F.pickFormSentence(sentences, sein.conj, { right: 4, seed: 7 })!;
  const again = F.pickFormSentence(sentences, sein.conj, { right: 4, mistakes: 1, seed: 7 })!;
  assert.equal(again.slot, first.slot);
  if (bySlot[first.slot]!.size > 1) assert.notEqual(again.idx, first.idx);
  // never the sentence shown last when there is another
  const avoid = F.pickFormSentence(sentences, sein.conj, { right: 4, seed: 7, avoid: first.idx })!;
  assert.notEqual(avoid.idx, first.idx);
  assert.equal(F.pickFormSentence(["Ich will [[sein]]."], sein.conj), null, "no sentence spells a form");
  // a form two slots share goes to the slot with fewer sentences, so each keeps one
  const auf = formsSet().words[2]!;
  const s2 = shown(
    auf.ex.map((e) => e[0]),
    auf.conj,
  );
  assert.deepEqual(Object.fromEntries(Object.entries(s2).map(([k, v]) => [k, v.size])), {
    ich: 1,
    du: 1,
    er: 1,
    wir: 1,
    ihr: 1,
  });
});

test("tapping a word: tokens of a sentence, the lookup over forms, conj, plurals and adjective endings", () => {
  // a token is text or a word: read here as either
  const toks: { word?: string; text?: string; mark?: boolean; start?: boolean; part: number }[] = F.sentenceTokens(
    "Ich [[stehe]] um sieben Uhr [[auf]]. Kommst du?",
  );
  assert.deepEqual(
    toks.filter((x) => x.word).map((x) => [x.word, x.mark, x.start, x.part]),
    [
      ["Ich", false, true, 0],
      ["stehe", true, false, 1],
      ["um", false, false, 2],
      ["sieben", false, false, 2],
      ["Uhr", false, false, 2],
      ["auf", true, false, 3],
      ["Kommst", false, true, 4],
      ["du", false, false, 4],
    ],
  );
  assert.equal(
    toks.map((x) => x.word ?? x.text).join(""),
    "Ich stehe um sieben Uhr auf. Kommst du?",
    "nothing of the text is lost",
  );
  const words = [
    { id: "s:aufstehen", w: "aufstehen", forms: ["aufgestanden"], conj: { ich: "stehe auf", du: "stehst auf" } },
    { id: "s:kommen", w: "kommen", forms: ["kommst", "kommt"] },
    { id: "s:haus", w: "Haus", pl: "Häuser", pos: "noun" },
    { id: "s:schoen", w: "schön", pos: "adjective" },
    { id: "s:leise", w: "leise", pos: "adj / adv / pronoun / prep / other" },
    { id: "s:essen", w: "essen", forms: ["isst"] },
    { id: "s:Essen", w: "Essen", pos: "noun" },
    { id: "x:kommen", w: "kommen", forms: ["kommst"] },
    { id: "s:zuhause", w: "zu Hause", pos: "phrase" },
    { id: "s:hause", w: "Hause" },
  ];
  const map = F.buildLookup(words);
  const find = (t: string, o?: Parameters<typeof F.lookupWord>[2]) => F.lookupWord(map, t, o);
  assert.deepEqual(find("stehe"), ["s:aufstehen"], "the verb part of a separable form");
  assert.deepEqual(find("Häuser"), ["s:haus"]);
  assert.deepEqual(find("schönen"), ["s:schoen"]);
  assert.deepEqual(find("leisen"), ["s:leise"], "leise + n, not leisee");
  assert.deepEqual(find("Kommst"), [], "a capital letter inside a sentence: no match");
  assert.deepEqual(find("Kommst", { start: true }), ["s:kommen", "x:kommen"], "at the start: any case");
  assert.deepEqual(find("essen"), ["s:essen"], "verb and noun told apart by case");
  assert.deepEqual(find("Essen", { start: true }), ["s:Essen", "s:essen"]);
  assert.deepEqual(find("kommst", { own: "x:kommen" }), ["x:kommen", "s:kommen"], "the sentence's word first");
  assert.deepEqual(
    find("kommst", { preferred: (id) => id.startsWith("x:") }),
    ["x:kommen", "s:kommen"],
    "then the enabled sets",
  );
  assert.deepEqual(find("auf", { mark: true, own: "s:aufstehen" }), ["s:aufstehen"], "a marked part: the word itself");
  assert.deepEqual(find("Wort"), []);
  assert.deepEqual(find("Hause"), ["s:hause", "s:zuhause"], "a word of a phrase, after the word itself");
  assert.deepEqual(find("zu"), [], "short words of a phrase are not looked up");
  // a typed answer that is another word of the sets (a gap that fits several verbs): any case, the first word
  assert.deepEqual(F.otherWords(map, "Kommst", "s:aufstehen"), ["s:kommen", "x:kommen"]);
  assert.deepEqual(F.otherWords(map, "stehe auf", "s:aufstehen"), [], "the asked word itself is left out");
  assert.deepEqual(F.otherWords(map, "haus", "s:x"), ["s:haus"], "a noun typed in small letters");
  assert.deepEqual(F.otherWords(map, "blabla", "s:x"), []);
  assert.deepEqual(F.otherWords(map, "  ", "s:x"), []);
});

test("set files: conj is checked and kept in slot order; examples that spell no form are a warning", () => {
  const res = SE.checkSet(formsSet());
  assert.deepEqual(res.problems, []);
  assert.deepEqual(res.warnings, [{ code: "conjExamples", n: 1, word: "sein", count: 1, total: 7 }]);
  const sein = res.set!.words[0]!;
  assert.deepEqual(sein.conj, { ich: "bin", du: "bist", er: "ist", wir: "sind", ihr: "seid" });
  const one = (conj: unknown) =>
    SE.checkSet({ format: 1, id: "k", title: "T", words: [{ w: "sein", ru: "быть", conj }] });
  assert.deepEqual(one({ du: " siehst   fern ", ich: "sehe fern" }).set!.words[0]!.conj, {
    ich: "sehe fern",
    du: "siehst fern",
  });
  assert.deepEqual(codes(one({ ich: "bin" })), ["wordConj"], "at least two slots");
  assert.deepEqual(codes(one(["bin", "bist"])), ["wordConj"]);
  assert.deepEqual(codes(one({ ich: "bin", du: 3 })), ["wordConj"]);
  assert.deepEqual(codes(one({ ich: "bin", sie: "ist" })), ["wordConjSlot"]);
  assert.equal(one(null).set!.words[0]!.conj, undefined, "null: no forms");
  assert.equal(SE.checkSet(sample()).set!.words[0]!.conj, undefined, "a word without conj has none");
  assert.ok(!SE.diffSets(res.set, res.set!).changed);
  const changed = structuredClone(formsSet());
  changed.words[0]!.conj.ihr = "seiet";
  assert.equal(SE.diffSets(res.set, SE.checkSet(changed).set!).changed, 1, "a changed form is a changed word");
});

// A forms word in an engine state: track() says which ids are forms words ("v": irregular forms, "r": all regular).
const FCTX = (extra: Partial<E.EngineCtx> = {}) => ({
  today: TODAY,
  rng: E.seeded(1),
  track: (id: string): E.Track => (id.startsWith("v") ? "forms" : id.startsWith("r") ? "formsRegular" : "word"),
  ...extra,
  now: extra.now ?? 0,
});

test("irregular slots: the persons whose form differs from the regular pattern", () => {
  const ws = Object.fromEntries(formsSet().words.map((w) => [w.id, w]));
  assert.deepEqual(F.irregularSlots(ws.sein), ["ich", "du", "er", "wir", "ihr"]);
  assert.deepEqual(F.irregularSlots(ws.fahren), ["du", "er"]);
  assert.deepEqual(F.irregularSlots(ws.arbeiten), []);
  assert.deepEqual(F.irregularSlots(ws.aufstehen), []);
  assert.deepEqual(F.irregularSlots({ w: "Haus", ru: "дом" } as SetWordJson), [], "no conj, no forms");
});

// A verb for the vowel-change tests: infinitive and the five forms ich, du, er, wir, ihr.
const verb = (w: string, ...f: string[]) => ({ w, conj: conjOf(...f) });
const vc = (w: string, ...f: string[]) => {
  const v = F.vowelChange(verb(w, ...f));
  return v && `${v.pattern}${v.deviates ? " +" : ""} ${v.drill.join("+")}`;
};

test("vowel-change verbs: e → i, e → ie, a → ä, au → äu in du and er, the rest regular", () => {
  assert.equal(vc("sprechen", "spreche", "sprichst", "spricht", "sprechen", "sprecht"), "e → i du");
  assert.equal(vc("geben", "gebe", "gibst", "gibt", "geben", "gebt"), "e → i du");
  assert.equal(vc("lesen", "lese", "liest", "liest", "lesen", "lest"), "e → ie du", "s-stem: du liest");
  assert.equal(vc("essen", "esse", "isst", "isst", "essen", "esst"), "e → i du", "the stem begins with the vowel");
  assert.equal(vc("vergessen", "vergesse", "vergisst", "vergisst", "vergessen", "vergesst"), "e → i du");
  assert.equal(vc("empfehlen", "empfehle", "empfiehlst", "empfiehlt", "empfehlen", "empfehlt"), "e → ie du");
  assert.equal(vc("fahren", "fahre", "fährst", "fährt", "fahren", "fahrt"), "a → ä du");
  assert.equal(vc("gefallen", "gefalle", "gefällst", "gefällt", "gefallen", "gefallt"), "a → ä du");
  assert.equal(vc("laufen", "laufe", "läufst", "läuft", "laufen", "lauft"), "au → äu du");
  // separable: the base verb's stem changes
  assert.equal(vc("fernsehen", "sehe fern", "siehst fern", "sieht fern", "sehen fern", "seht fern"), "e → ie du");
  assert.equal(vc("abfahren", "fahre ab", "fährst ab", "fährt ab", "fahren ab", "fahrt ab"), "a → ä du");
  // the rule plus one more difference: nimmst (consonant), lädt (no -e-); er drilled only when it does not
  // follow from du by the regular endings
  assert.equal(vc("nehmen", "nehme", "nimmst", "nimmt", "nehmen", "nehmt"), "e → i + du");
  assert.equal(vc("einladen", "lade ein", "lädst ein", "lädt ein", "laden ein", "ladet ein"), "a → ä + du+er");
  assert.deepEqual(F.vowelChange(verb("nehmen", "nehme", "nimmst", "nimmt", "nehmen", "nehmt"))!.rows, ["du", "er"]);
  assert.deepEqual(F.vowelChange(verb("fahren", "fahre", "fährst", "fährt", "fahren", "fahrt"))!.rows, []);
  // not a vowel change
  const no = {
    sein: ["bin", "bist", "ist", "sind", "seid"],
    haben: ["habe", "hast", "hat", "haben", "habt"],
    werden: ["werde", "wirst", "wird", "werden", "werdet"],
    können: ["kann", "kannst", "kann", "können", "könnt"],
    wollen: ["will", "willst", "will", "wollen", "wollt"],
    mögen: ["mag", "magst", "mag", "mögen", "mögt"],
    möchten: ["möchte", "möchtest", "möchte", "möchten", "möchtet"],
    wissen: ["weiß", "weißt", "weiß", "wissen", "wisst"],
    kommen: ["komme", "kommst", "kommt", "kommen", "kommt"],
    arbeiten: ["arbeite", "arbeitest", "arbeitet", "arbeiten", "arbeitet"],
    lesen: ["lese", "lest", "lest", "lesen", "lest"],
  };
  for (const [w, f] of Object.entries(no)) assert.equal(vc(w, ...f), null, w);
  assert.equal(F.vowelChange({ w: "Haus", ru: "дом" } as SetWordJson), null);
});

test("persons drilled on levels 1a and 4a: du for a vowel change, du and er when er does not follow", () => {
  const ws = Object.fromEntries(formsSet().words.map((w) => [w.id, w]));
  assert.deepEqual(F.drillSlots(ws.fahren), ["du"]);
  assert.deepEqual(F.drillSlots(ws.zurückfahren), ["du"]);
  assert.deepEqual(F.drillSlots(ws.sein), ["ich", "du", "er", "wir", "ihr"], "no rule: every irregular person");
  assert.deepEqual(F.drillSlots(ws.haben), ["du", "er"]);
  assert.deepEqual(F.drillSlots(ws.arbeiten), [], "a regular verb skips the sittings");
  assert.deepEqual(F.drillSlots(verb("einladen", "lade ein", "lädst ein", "lädt ein", "laden ein", "ladet ein")), [
    "du",
    "er",
  ]);
});

test("the owner's verbs (sets/artsiom-a1-lessons.json): which change their stem vowel", () => {
  const file = new URL("../../sets/artsiom-a1-lessons.json", import.meta.url);
  const set = SE.checkSet(JSON.parse(fs.readFileSync(file, "utf8"))).set!;
  const kinds: Record<string, string[]> = {};
  for (const w of set.words) {
    if (!w.conj) continue; // the set's other words: nouns, adverbs, prepositions
    const v = F.vowelChange(w);
    const k = v ? v.pattern : F.isRegularVerb(w) ? "regular" : "other";
    (kinds[k] ||= []).push(w.w);
  }
  for (const k of Object.keys(kinds)) kinds[k]!.sort();
  assert.deepEqual(kinds["e → i"], [
    "essen",
    "geben",
    "helfen",
    "mitnehmen",
    "nehmen",
    "sprechen",
    "treffen",
    "vergessen",
  ]);
  assert.deepEqual(kinds["e → ie"], ["empfehlen", "fernsehen", "lesen", "sehen"]);
  assert.deepEqual(kinds["a → ä"], [
    "abfahren",
    "anfangen",
    "einladen",
    "einschlafen",
    "fahren",
    "gefallen",
    "schlafen",
    "tragen",
    "waschen",
    "zurückfahren",
  ]);
  assert.deepEqual(kinds["au → äu"], ["laufen"]);
  assert.deepEqual(kinds.other, [
    "haben",
    "können",
    "möchten",
    "mögen",
    "müssen",
    "sein",
    "werden",
    "wissen",
    "wollen",
  ]);
  assert.equal(kinds.regular!.length, 35); // schreiben and buchstabieren (Lektion 1) among them
});

test("regular verbs: no irregular person, so no table of forms (DESIGN 11.3)", () => {
  const ws = formsSet().words;
  assert.deepEqual(
    ws.filter((w) => F.isRegularVerb(w)).map((w) => w.id),
    ["arbeiten", "aufstehen"],
  );
  assert.equal(
    F.isRegularVerb({ w: "Haus", ru: "дом" } as SetWordJson),
    false,
    "a word without forms is no regular verb",
  );
});

test("forms word: the exercise of each step; steps 0–4 go up on a right answer and down after 2 wrong", () => {
  const exs = [0, 1, 2, 3, 4, 5, 6, 7].map((s) => E.exerciseFor(word(s), E.seeded(1), "forms"));
  assert.deepEqual(exs, ["0", "1", "2", "3", "5a", "fc", "ft", "fs"]);
  for (const s of [0, 1, 2, 3, 4]) {
    const st = { tick: 10, last: null, progress: { v1: word(s) } };
    E.answer(st, "v1", exs[s]!, true, FCTX());
    assert.equal(st.progress.v1.step, s + 1, `step ${s} right`);
    const st2 = { tick: 10, last: null, progress: { v1: word(s) } };
    E.answer(st2, "v1", exs[s]!, false, FCTX());
    const r = E.answer(st2, "v1", exs[s]!, false, FCTX());
    assert.equal(st2.progress.v1.step, Math.max(0, s - 1), `step ${s} wrong twice`);
    assert.equal(r.dropped, true);
  }
  // the next() pick gives a forms word its exercise
  const st = { tick: 5, last: null, progress: { v1: word(5, { nextTick: 0 }), w1: word(2, { nextTick: 1 }) } };
  const ctx = { order: ["v1", "w1"], ...FCTX() };
  assert.deepEqual([(E.next(st, ctx) as Picked).ex], ["fc"]);
});

test("a verb without irregular forms: from step 4 straight to the sentences, and back to step 4", () => {
  assert.deepEqual(E.TRACKS.formsRegular.steps, [0, 1, 2, 3, 4, 7]);
  const st = { tick: 0, last: null, progress: { r1: word(4) } };
  const r = E.answer(st, "r1", "5a", true, FCTX());
  assert.deepEqual([r.entered, st.progress.r1.step, st.progress.r1.clean], [true, 7, true]);
  assert.equal(E.exerciseFor(st.progress.r1, E.seeded(1), "formsRegular"), "fs");
  for (let i = 0; i < 3; i++) E.answer(st, "r1", "fs", false, FCTX());
  assert.equal(st.progress.r1.step, 4, "three wrong sentences: back to step 4");
  // the right answers to learn it: 4 (steps 1–4, the card is no answer) + 1 sentence, and the card
  const st2: Learn = { tick: 0, last: null, progress: {} };
  let rights = 0;
  for (let i = 0; i < 30 && !st2.progress.r2?.intervalDays; i++) {
    const e = st2.progress.r2 || E.fresh(0);
    const res = E.answer(st2, "r2", E.exerciseFor(e, E.seeded(1), "formsRegular"), true, FCTX());
    rights++;
    if (res.completed) break;
  }
  assert.equal(rights, 6, "a regular verb: 6 right answers (card included)");
  // fit: a stored step the path does not have falls back to the one before
  const x = word(6, { mistakes: 2 });
  E.fit(x, "formsRegular");
  assert.deepEqual([x.step, x.mistakes], [4, 0]);
});

test("right answers until a verb is learned: regular 6, fahren 8 (a → ä: du only), sein 16", () => {
  const ws = Object.fromEntries(formsSet().words.map((w) => [w.id, w]));
  const rightsToLearn = (w: SetWordJson | undefined) => {
    const irr = F.drillSlots(w);
    const track = (): E.Track => (irr.length ? "forms" : "formsRegular");
    const ctx = FCTX({ track });
    const st = { tick: 0, last: null, progress: { x: E.fresh(0) } };
    let rights = 0;
    for (let i = 0; i < 40; i++) {
      const e = st.progress.x;
      const ex = E.exerciseFor(e, E.seeded(1), track());
      if (ex === "fc" || ex === "ft") {
        irr.forEach(() => E.answerSlot(st, "x", true, ctx));
        rights += irr.length;
        E.endSitting(st, "x", true, ctx);
      } else {
        rights++;
        if (E.answer(st, "x", ex, true, ctx).completed) return rights;
      }
    }
    return null;
  };
  assert.deepEqual(
    ["arbeiten", "aufstehen", "fahren", "sein"].map((id) => rightsToLearn(ws[id])),
    [6, 6, 8, 16],
  );
});

test("forms sitting: the irregular persons once; all right passes the step, mistakes add up, the third goes back", () => {
  const st = { tick: 20, last: null, progress: { v1: word(5, { nextTick: 3 }) } };
  const e = () => st.progress.v1;
  // a clean sitting of five questions: five exercises, then one step up
  for (let i = 0; i < 5; i++) assert.deepEqual(E.answerSlot(st, "v1", true, FCTX()).dropped, false);
  assert.equal(st.tick, 25);
  let r: ReturnType<typeof E.endSitting> | ReturnType<typeof E.answerSlot> | ReturnType<typeof E.answer> = E.endSitting(
    st,
    "v1",
    true,
    FCTX(),
  );
  assert.deepEqual([r.passed, e().step, e().mistakes, e().answers], [true, 6, 0, 5]);
  assert.ok(between(e().nextTick, E.GAP_OK, 25));
  // step 6: a sitting with one mistake is repeated later; its mistake stays counted
  E.answerSlot(st, "v1", true, FCTX());
  r = E.answerSlot(st, "v1", false, FCTX());
  assert.deepEqual([r.dropped, e().mistakes, e().wrongAnswers, e().clean], [false, 1, 1, false]);
  E.answerSlot(st, "v1", true, FCTX());
  r = E.endSitting(st, "v1", false, FCTX());
  assert.deepEqual([r.passed, e().step, e().mistakes], [false, 6, 1]);
  assert.ok(between(e().nextTick, E.GAP_BAD, st.tick));
  // the next sitting: two more mistakes; the third of the step moves the word back at once
  E.answerSlot(st, "v1", false, FCTX());
  assert.equal(e().mistakes, 2);
  r = E.answerSlot(st, "v1", false, FCTX());
  assert.deepEqual([r.dropped, e().step, e().mistakes], [true, 5, 0]);
  // three mistakes at step 5: back to step 4
  for (let i = 0; i < 3; i++) r = E.answerSlot(st, "v1", false, FCTX());
  assert.deepEqual([r.dropped, e().step], [true, 4]);
  // passing step 6 enters step 7 with a clean slate (`p` means nothing on the path: cleared)
  const st2 = { tick: 0, last: null, progress: { v1: word(6, { reviewBits: 4, clean: false }) } };
  r = E.endSitting(st2, "v1", true, FCTX());
  assert.deepEqual(
    [r.entered, st2.progress.v1.step, st2.progress.v1.reviewBits, st2.progress.v1.clean],
    [true, 7, 0, true],
  );
  // answer() on a sitting step is a sitting of one question
  const st3 = { tick: 0, last: null, progress: { v1: word(6) } };
  r = E.answer(st3, "v1", "ft", true, FCTX());
  assert.deepEqual([r.entered, st3.progress.v1.step, st3.tick], [true, 7, 1]);
});

test("forms step 7: one right answer makes the word learned; wrong ones before it; three send it to step 6", () => {
  const st = { tick: 0, last: null, progress: { v1: word(7) } };
  const e = () => st.progress.v1;
  E.answer(st, "v1", "fs", false, FCTX());
  E.answer(st, "v1", "fs", false, FCTX());
  assert.deepEqual([e().step, e().reviewBits, e().mistakes, e().clean], [7, 0, 2, false], "two wrong: still at step 7");
  const r = E.answer(st, "v1", "fs", true, FCTX());
  assert.equal(r.completed, "first");
  assert.deepEqual(
    [e().intervalDays, e().due, e().reviewBits, e().mistakes, e().step],
    [1, E.addDays(TODAY, 1), 0, 0, 7],
  );
  // three wrong answers: back to step 6
  const st2 = { tick: 0, last: null, progress: { v1: word(7) } };
  for (let i = 0; i < 2; i++) assert.equal(E.answer(st2, "v1", "fs", false, FCTX()).dropped, false);
  const d = E.answer(st2, "v1", "fs", false, FCTX());
  assert.deepEqual(
    [d.dropped, st2.progress.v1.step, st2.progress.v1.reviewBits, st2.progress.v1.mistakes],
    [true, 6, 0, 0],
  );
});

test("forms word reviews: one sentence; right grows the rest, a mistake is one wrong review, three relearn", () => {
  // a 2-day word, learned without a wrong answer and right after 1 day: first("good") and one right review
  const learned = FSRS.review(FSRS.first("good"), 1, true);
  const st = {
    tick: 50,
    last: null,
    progress: {
      v1: word(7, {
        intervalDays: 2,
        due: TODAY,
        reviewBits: 0,
        stability: r4(learned.S),
        difficulty: r4(learned.D),
        lastReviewDay: ago(2),
      }),
      w1: word(5, { intervalDays: 2, due: TODAY, ...memory(ago(2)) }),
    },
  };
  const ctx = { order: ["v1", "w1"], ...FCTX() };
  E.wake(st, TODAY, ctx.order, ctx.track, 0);
  assert.deepEqual(
    [st.progress.v1.step, st.progress.w1.step, st.progress.v1.due],
    [7, 5, null],
    "each wakes at its last step",
  );
  const pick = E.next(st, ctx) as Picked;
  assert.equal(pick.ex, pick.id === "v1" ? "fs" : "5");
  // right on its day: a right review after 2 days
  let r = E.answer(st, "v1", "fs", true, FCTX());
  const mem = FSRS.review({ S: r4(learned.S), D: r4(learned.D) }, 2, true);
  assert.equal(r.completed, "later");
  assert.deepEqual([st.progress.v1.stability, st.progress.v1.lastReviewDay], [r4(mem.S), TODAY]);
  const [lo, hi] = FSRS.fuzzRange(FSRS.interval(r4(mem.S), E.TARGET))!;
  assert.ok(st.progress.v1.intervalDays >= lo && st.progress.v1.intervalDays <= hi && st.progress.v1.intervalDays > 2);
  // a mistake, then right: one wrong review, then it rests interval(S)
  const lr = E.addDays(TODAY, -6);
  st.progress.v1 = word(7, { intervalDays: 6, stability: 16.13, difficulty: 2.1, lastReviewDay: lr });
  E.answer(st, "v1", "fs", false, FCTX());
  E.answer(st, "v1", "fs", false, FCTX());
  const wrong = FSRS.review({ S: 16.13, D: 2.1 }, 6, false);
  assert.deepEqual([st.progress.v1.stability, st.progress.v1.step], [r4(wrong.S), 7], "two mistakes: one wrong review");
  r = E.answer(st, "v1", "fs", true, FCTX());
  assert.deepEqual([r.completed, st.progress.v1.intervalDays], ["later", FSRS.interval(r4(wrong.S), E.TARGET)]);
  // three mistakes in a review: back to step 6, learned again (one right sentence), the memory kept
  st.progress.v1 = word(7, { intervalDays: 6, stability: 16.13, difficulty: 2.1, lastReviewDay: lr });
  for (let i = 0; i < 3; i++) r = E.answer(st, "v1", "fs", false, FCTX());
  assert.deepEqual(
    [r.dropped, st.progress.v1.step, st.progress.v1.intervalDays, st.progress.v1.stability],
    [true, 6, 0, r4(wrong.S)],
  );
});

test("forms word: RANDOM asks a form in a sentence; a mistake sends it back to step 7; 'I know this' rests it there", () => {
  const st = {
    tick: 9,
    last: null,
    progress: { v1: word(7, { intervalDays: 3, due: E.addDays(TODAY, 2), ...memory(ago(1)) }) },
  };
  const pick = E.randomNext(st, { order: ["v1"], rng: E.seeded(2), track: FCTX().track, now: 0 });
  assert.deepEqual(pick, { id: "v1", ex: "fs" });
  const regular = {
    tick: 9,
    last: null,
    progress: { r1: word(7, { intervalDays: 2, due: E.addDays(TODAY, 1), ...memory(ago(1)) }) },
  };
  assert.deepEqual(
    E.randomNext(regular, { order: ["r1"], rng: E.seeded(2), track: () => "formsRegular", now: 0 }),
    { id: "r1", ex: "fs" },
    "a regular verb too",
  );
  E.randomAnswer(st, "v1", false, { rng: E.seeded(1), track: FCTX().track, today: TODAY });
  assert.deepEqual(
    [st.progress.v1.step, st.progress.v1.intervalDays, st.progress.v1.due, st.progress.v1.reviewBits],
    [7, 3, null, 0],
  );
  assert.deepEqual([st.progress.v1.lastReviewDay, st.progress.v1.clean], [TODAY, false]);
  const st2: Learn = { tick: 0, last: null, progress: {} };
  E.markLearned(st2, "r1", TODAY, "formsRegular");
  assert.deepEqual(
    [st2.progress.r1!.step, st2.progress.r1!.intervalDays, st2.progress.r1!.stability],
    [7, 3, FSRS.W[3]],
  );
});

test("levels shown: six, 0–5; a verb's forms choice is 1a and its forms typing 4a, both counted under 4", () => {
  const show = (track: E.Track) =>
    E.TRACKS[track].steps.map((s) => {
      const l = E.levelOf(track, s);
      return `${l.label}/${l.bucket}`;
    });
  assert.deepEqual(show("word"), ["0/0", "1/1", "2/2", "3/3", "4/4", "5/5"]);
  assert.deepEqual(show("forms"), ["0/0", "1/1", "2/2", "3/3", "4/4", "1a/4", "4a/4", "5/5"]);
  assert.deepEqual(show("formsRegular"), ["0/0", "1/1", "2/2", "3/3", "4/4", "5/5"]);
  assert.deepEqual(E.levelOf("formsRegular", 6), { label: "4", bucket: 4 }, "a step the path has not: the one before");
  assert.deepEqual(E.levelOf("word", 8), { label: "5", bucket: 5 }, "beyond the last step: the last level");
  for (const track of Object.keys(E.TRACKS) as E.Track[])
    for (const s of E.TRACKS[track].steps) assert.ok(E.levelOf(track, s).bucket < E.LEVEL_BUCKETS, `${track} ${s}`);
});

test("tracks: forms words in the six level buckets of the queue summary; a state read on the other track is fitted", () => {
  const st = {
    tick: 0,
    last: null,
    progress: { v1: word(6), v2: word(7, { intervalDays: 1, ...memory(ago(1)) }), w1: word(5), w2: word(7) },
  };
  const q = E.queueSummary(st, ["v1", "v2", "w1", "w2"], TODAY, FCTX().track, 0);
  assert.deepEqual(q.steps, [0, 0, 0, 0, 1, 3], "4a in bucket 4; w2 (step 7 on the word track) in its review stage");
  assert.equal(q.due, 1);
  const x = word(7, { reviewBits: 1 });
  E.fit(x, "word");
  assert.deepEqual(
    [x.step, x.reviewBits],
    [5, 0],
    "a verb whose set lost its forms: the review stage, its count cleared",
  );
  const y = word(5, { reviewBits: 3 });
  E.fit(y, "forms");
  assert.deepEqual([y.step, y.reviewBits], [5, 0], "`p` means nothing on the forms path: cleared");
});

test("verbs at their sentence count in the queue limit like every other word (DESIGN 6.3)", () => {
  assert.equal((E as unknown as Record<string, unknown>).SENTENCE_ROOM, undefined, "no allowance for a sentence stage");
  const order = [...Array.from({ length: E.MAX_ACTIVE }, (_, i) => "v" + i), ...ids(10)];
  const ctx = { order, ...FCTX() };
  const st = {
    tick: 100,
    last: null,
    progress: Object.fromEntries(order.slice(0, E.MAX_ACTIVE).map((id, i) => [id, word(7, { nextTick: 200 + i })])),
  };
  assert.equal(E.next(st, ctx).introduced.length, 0, "a full queue of verbs at their sentence: nothing new");
});

test("debug placeAt: the word placed comes next, also right after a sentence of another verb", () => {
  const st = {
    tick: 50,
    last: "v1",
    progress: { v1: word(7, { nextTick: 60 }), v2: word(3, { nextTick: 70 }), w0001: word(3, { nextTick: 20 }) },
  };
  E.placeAt(st, "v2", 7);
  assert.equal((E.next(st, { order: ["v1", "v2", "w0001"], ...FCTX() }) as Picked).id, "v2");
});

test("after a sentence of a verb the earliest due word comes, another sentence too", () => {
  const st = {
    tick: 50,
    last: "v1",
    progress: { v1: word(7, { nextTick: 60 }), v2: word(7, { nextTick: 10 }), w0001: word(3, { nextTick: 20 }) },
  };
  assert.equal((E.next(st, { order: ["v1", "v2", "w0001"], ...FCTX() }) as Picked).id, "v2");
});

test("words without forms behave exactly as before when a track is given", () => {
  const run = (withTrack: boolean) => {
    const st = E.newState();
    const order = ids(40);
    const rng = E.seeded(9);
    const learner = E.seeded(4);
    const log: string[] = [];
    let day = TODAY;
    for (let i = 0; i < 1500; i++) {
      if (i % 150 === 0) day = E.addDays(day, 1);
      const ctx = { order, today: day, rng, now: 0, ...(withTrack ? { track: (): E.Track => "word" } : {}) };
      const p = E.next(st, ctx);
      if (p.done) continue;
      const res = E.answer(st, p.id, p.ex, learner() < 0.85, ctx);
      log.push(p.id + p.ex + JSON.stringify(res));
    }
    return [log, st];
  };
  assert.deepEqual(run(true), run(false));
});

/* ---------------- past cards (DESIGN 16) ---------------- */

// A past card as the set check gives it (DESIGN 16.1): the Präteritum by slot, the helper and the Partizip II.
const past = (w: string, pret: string[], aux: string, pp: string) => ({
  w,
  pos: "past",
  pret: conjOf(...pret),
  aux,
  pp,
});
const kommenPast = () => past("kam", ["kam", "kamst", "kam", "kamen", "kamt"], "sein", "gekommen");
const ankommenPast = () =>
  past("kam an", ["kam an", "kamst an", "kam an", "kamen an", "kamt an"], "sein", "angekommen");
const machenPast = () => past("machte", ["machte", "machtest", "machte", "machten", "machtet"], "haben", "gemacht");
const seinPast = () => past("war", ["war", "warst", "war", "waren", "wart"], "sein", "gewesen");
const heissenPast = (du = "hießest") => past("hieß", ["hieß", du, "hieß", "hießen", "hießt"], "haben", "geheißen");
// A past card's track in an engine state: "p" ids have an irregular Präteritum slot, "q" ids none.
const PCTX = (extra: Partial<E.EngineCtx> = {}) => ({
  today: TODAY,
  rng: E.seeded(1),
  track: (id: string): E.Track => (id.startsWith("p") ? "past" : id.startsWith("q") ? "pastRegular" : "word"),
  ...extra,
  now: extra.now ?? 0,
});

test("past card: pos 'past' alone makes one", () => {
  assert.equal(F.isPast(kommenPast()), true);
  assert.equal(F.isPast({ w: "kommen", pos: "verb" }), false);
  assert.equal(F.isPast({ w: "kam", pos: undefined }), false);
  assert.equal(F.isPast(null), false);
});

test("the regular Präteritum from the er form: weak -te, strong; -est after s/ß/z, -et after t/d (DESIGN 16.3)", () => {
  const row = (er: string) => F.SLOTS.map((s) => F.regularPret(er)[s]).join(" ");
  assert.equal(row("machte"), "machte machtest machte machten machtet", "weak: er + st, n, t");
  assert.equal(row("arbeitete"), "arbeitete arbeitetest arbeitete arbeiteten arbeitetet");
  assert.equal(row("kam"), "kam kamst kam kamen kamt", "strong: er + st, en, t");
  assert.equal(row("war"), "war warst war waren wart");
  assert.equal(row("hieß"), "hieß hießest hieß hießen hießt", "after ß the du form takes -est");
  assert.equal(row("las"), "las lasest las lasen last");
  assert.equal(row("fand"), "fand fandst fand fanden fandet", "after d the ihr form takes -et");
  assert.equal(row("hielt"), "hielt hieltst hielt hielten hieltet");
  assert.equal(row("kam an"), "kam an kamst an kam an kamen an kamt an", "a separable verb: the prefix stays last");
  // a strong er form ending in -e takes -n for wir (DESIGN 16.3)
  assert.equal(row("wurde"), "wurde wurdest wurde wurden wurdet", "an -e er form: wir + n");
  assert.equal(row("schrie"), "schrie schriest schrie schrien schriet");
  assert.deepEqual(
    F.pretIrregularSlots(past("wurde", ["wurde", "wurdest", "wurde", "wurden", "wurdet"], "sein", "geworden")),
    [],
  );
});

test("irregular Präteritum slots: those that differ from the pattern; du of hieß with or without -e-", () => {
  assert.deepEqual(F.pretIrregularSlots(kommenPast()), []);
  assert.deepEqual(F.pretIrregularSlots(machenPast()), []);
  assert.deepEqual(F.pretIrregularSlots(seinPast()), [], "war, warst, war, waren, wart: strong and regular");
  assert.deepEqual(F.pretIrregularSlots(ankommenPast()), []);
  assert.deepEqual(F.pretIrregularSlots(heissenPast("hießest")), []);
  assert.deepEqual(F.pretIrregularSlots(heissenPast("hießt")), [], "both du forms of hieß are regular");
  const odd = past("kam", ["kam", "kamest", "kam", "kamen", "kamet"], "sein", "gekommen");
  assert.deepEqual(F.pretIrregularSlots(odd), ["du", "ihr"]);
  assert.deepEqual(F.pretIrregularSlots({ w: "kommen", pos: "verb" }), [], "no past card, no slots");
  // the sittings of a past card ask its irregular Präteritum slots (drillSlots)
  assert.deepEqual(F.drillSlots(odd), ["du", "ihr"]);
  assert.deepEqual(F.drillSlots(kommenPast()), []);
  // the accepted spellings of a slot: the du form of hieß either way
  assert.deepEqual(F.pretVariants(heissenPast(), "du"), ["hießest", "hießt"]);
  assert.deepEqual(F.pretVariants(heissenPast("hießt"), "du"), ["hießt", "hießest"]);
  assert.deepEqual(F.pretVariants(heissenPast(), "ihr"), ["hießt"]);
  assert.deepEqual(F.pretVariants(kommenPast(), "du"), ["kamst"]);
  assert.deepEqual(F.pretVariants(odd, "du"), ["kamest"], "an irregular form has no variant");
});

test("the Präteritum table: endings apart, what differs marked, the table shows the du form as written", () => {
  const show = (w: ReturnType<typeof past>) =>
    F.pretTable(w)
      .rows.map((r) => showParts(r.parts))
      .join("  ");
  assert.equal(show(kommenPast()), "kam  kam·st  kam  kam·en  kam·t");
  assert.equal(show(machenPast()), "machte  machte·st  machte  machte·n  machte·t");
  assert.equal(show(heissenPast()), "hieß  hieß·est  hieß  hieß·en  hieß·t");
  assert.equal(show(heissenPast("hießt")), "hieß  hieß·t  hieß  hieß·en  hieß·t");
  assert.equal(show(ankommenPast()), "kam an  kam·st an  kam an  kam·en an  kam·t an");
  const odd = past("kam", ["kam", "kamest", "kam", "kamen", "kamet"], "sein", "gekommen");
  assert.equal(show(odd), "kam  kam[e]st  kam  kam·en  kam[e]t");
  assert.deepEqual(
    [F.pretTable(kommenPast()).regular, F.pretTable(odd).regular, F.pretTable(odd).plain],
    [true, false, false],
  );
  assert.deepEqual(
    F.pretTable(odd).rows.map((r) => [r.slot, r.label, r.form, r.irregular]),
    [
      ["ich", "ich", "kam", false],
      ["du", "du", "kamest", true],
      ["er", "er/sie/es", "kam", false],
      ["wir", "wir / sie / Sie", "kamen", false],
      ["ihr", "ihr", "kamet", true],
    ],
  );
});

test("Perfekt: the present of the helper plus the Partizip II, for every slot", () => {
  assert.deepEqual(
    F.SLOTS.map((s) => F.perfektOf("haben", "gemacht", s)),
    ["habe gemacht", "hast gemacht", "hat gemacht", "haben gemacht", "habt gemacht"],
  );
  assert.deepEqual(
    F.SLOTS.map((s) => F.perfektOf("sein", "gekommen", s)),
    ["bin gekommen", "bist gekommen", "ist gekommen", "sind gekommen", "seid gekommen"],
  );
  assert.deepEqual(F.pastForms(kommenPast()), {
    pret: { ich: "kam", du: "kamst", er: "kam", wir: "kamen", ihr: "kamt" },
    perf: { ich: "bin gekommen", du: "bist gekommen", er: "ist gekommen", wir: "sind gekommen", ihr: "seid gekommen" },
  });
  assert.equal(F.pastForms(seinPast()).perf.er, "ist gewesen");
  // a blank participle gives no Perfekt (no helper alone)
  assert.equal(F.perfektOf("sein", "", "ich"), "");
  assert.equal(F.perfektOf("haben", "  ", "er"), "");
  assert.deepEqual(F.pastForms({ ...kommenPast(), pp: "" }).perf, {});
  const two = { ...machenPast(), pret: { er: "machte", wir: "machten" } };
  assert.deepEqual(F.pastForms(two).perf, { er: "hat gemacht", wir: "haben gemacht" }, "the slots of pret only");
});

test("pastSlotOf: the marks of a sentence as a Präteritum or a Perfekt form, in any case", () => {
  const k = kommenPast();
  assert.deepEqual(F.pastSlotOf("kam", k), { tense: "pret", slot: "ich" }, "a form two slots share: the first");
  assert.deepEqual(F.pastSlotOf("kamen", k), { tense: "pret", slot: "wir" });
  assert.deepEqual(F.pastSlotOf("Kamst", k), { tense: "pret", slot: "du" }, "a capital at the start");
  assert.deepEqual(F.pastSlotOf("ist gekommen", k), { tense: "perf", slot: "er" });
  assert.deepEqual(F.pastSlotOf("Bist gekommen", k), { tense: "perf", slot: "du" }, "the helper first in a question");
  assert.deepEqual(F.pastSlotOf("seid  gekommen", k), { tense: "perf", slot: "ihr" });
  assert.deepEqual(F.pastSlotOf("hat gemacht", machenPast()), { tense: "perf", slot: "er" });
  const an = ankommenPast();
  assert.deepEqual(F.pastSlotOf("kamst an", an), { tense: "pret", slot: "du" }, "a separable Präteritum: two marks");
  assert.deepEqual(F.pastSlotOf("sind angekommen", an), { tense: "perf", slot: "wir" });
  assert.equal(F.pastSlotOf("kommt", k), null, "the present is no past form");
  assert.equal(F.pastSlotOf("hat gekommen", k), null, "the wrong helper");
  assert.equal(F.pastSlotOf("gekommen", k), null, "the participle alone");
  assert.equal(F.pastSlotOf("kam", { w: "kommen", pos: "verb" }), null, "no past card");
});

test("step-7 sentences of a past card rotate between Präteritum and Perfekt and through the persons", () => {
  const k = kommenPast();
  const sentences = [
    "Ich [[kam]] gestern spät.",
    "Er [[kam]] mit dem Zug.",
    "Du [[kamst]] zu spät.",
    "Wir [[kamen]] um acht.",
    "Ihr [[kamt]] nicht.",
    "Ich [[bin]] gestern [[gekommen]].",
    "[[Bist]] du gestern [[gekommen]]?",
    "Sie [[ist]] nicht [[gekommen]].",
    "Wir [[sind]] mit dem Bus [[gekommen]].",
    "Ihr [[seid]] zu spät [[gekommen]].",
    "Ich will morgen [[kommen]].",
  ];
  const picks = Array.from({ length: 10 }, (_, r) => F.pickPastSentence(sentences, k, { right: r, seed: 3 })!);
  for (let i = 1; i < picks.length; i++) assert.notEqual(picks[i]!.tense, picks[i - 1]!.tense, `answer ${i}`);
  assert.equal(new Set(picks.map((p) => `${p.tense} ${p.slot}`)).size, 10, "ten right answers: every form once");
  for (const p of picks) assert.deepEqual(F.pastSlotOf(F.marksOf(sentences[p.idx]!).join(" "), k)?.tense, p.tense);
  assert.ok(!picks.some((p) => p.idx === 10), "a sentence that spells no past form is never asked");
  const again = F.pickPastSentence(sentences, k, { right: 0, seed: 3, avoid: picks[0]!.idx })!;
  assert.notEqual(again.idx, picks[0]!.idx, "the sentence shown last is not repeated");
  assert.equal(F.pickPastSentence(["Ich will [[kommen]]."], k), null);
});

test("past card path: card, Präteritum and Perfekt choice and typing, the sittings, a sentence at step 7", () => {
  assert.deepEqual(E.TRACKS.past.steps, [0, 1, 2, 3, 4, 5, 6, 7]);
  assert.deepEqual(E.TRACKS.pastRegular.steps, [0, 1, 2, 3, 4, 7]);
  assert.deepEqual([E.TRACKS.past.sittings, E.TRACKS.pastRegular.sittings], [[5, 6], []]);
  assert.deepEqual([E.TRACKS.past.review, E.TRACKS.pastRegular.review], [7, 7]);
  const exs = [0, 1, 2, 3, 4, 5, 6, 7].map((s) => E.exerciseFor(word(s), E.seeded(1), "past"));
  assert.deepEqual(exs, ["0", "pc", "pp", "pt", "pf", "fc", "ft", "fs"]);
  const reg = E.TRACKS.pastRegular.steps.map((s) => E.exerciseFor(word(s), E.seeded(1), "pastRegular"));
  assert.deepEqual(reg, ["0", "pc", "pp", "pt", "pf", "fs"]);
  for (const track of ["past", "pastRegular"] as const)
    assert.deepEqual(
      [1, 2, 3, 4, 5, 6, 7].map((s) => E.TRACKS[track].drop(s)),
      [2, 2, 2, 2, 3, 3, 3],
      `${track}: drops as a verb with forms`,
    );
  assert.equal(E.isFormsTrack("past") && E.isFormsTrack("pastRegular"), true, "a step-7 path");
  const exported = (m: object, name: string) => name in m;
  assert.ok(!exported(E, "isPastTrack") && !exported(F, "formSentences"), "no export that only the tests use");
  // levels as a verb's: 1a and 4a counted under 4
  for (let s = 0; s <= 8; s++) {
    assert.deepEqual(E.levelOf("past", s), E.levelOf("forms", s), `past ${s}`);
    assert.deepEqual(E.levelOf("pastRegular", s), E.levelOf("formsRegular", s), `pastRegular ${s}`);
  }
  // steps 1–4 go up on a right answer and down after two wrong
  for (const s of [1, 2, 3, 4]) {
    const st = { tick: 10, last: null, progress: { p1: word(s) } };
    E.answer(st, "p1", exs[s]!, true, PCTX());
    assert.equal(st.progress.p1.step, s + 1, `step ${s} right`);
    const st2 = { tick: 10, last: null, progress: { p1: word(s) } };
    E.answer(st2, "p1", exs[s]!, false, PCTX());
    assert.equal(E.answer(st2, "p1", exs[s]!, false, PCTX()).dropped, true);
    assert.equal(st2.progress.p1.step, s - 1, `step ${s} wrong twice`);
  }
  // a regular past card: from step 4 to the sentences, and three wrong sentences back to step 4
  const st = { tick: 0, last: null, progress: { q1: word(4) } };
  const r = E.answer(st, "q1", "pf", true, PCTX());
  assert.deepEqual([r.entered, st.progress.q1.step], [true, 7]);
  for (let i = 0; i < 3; i++) E.answer(st, "q1", "fs", false, PCTX());
  assert.equal(st.progress.q1.step, 4);
  // a sitting at step 5 of a past card with irregular slots: two slots right, then step 6
  const st2 = { tick: 0, last: null, progress: { p2: word(5) } };
  E.answerSlot(st2, "p2", true, PCTX());
  E.answerSlot(st2, "p2", true, PCTX());
  assert.deepEqual([E.endSitting(st2, "p2", true, PCTX()).passed, st2.progress.p2.step], [true, 6]);
  // three mistakes of a sitting step: one step back
  for (let i = 0; i < 3; i++) E.answerSlot(st2, "p2", false, PCTX());
  assert.equal(st2.progress.p2.step, 5);
});

test("right answers until a past card is learned: 6 without an irregular slot, 1 + 4 + 2n + 1 with n", () => {
  const rightsToLearn = (irr: number) => {
    const track = (): E.Track => (irr ? "past" : "pastRegular");
    const ctx = PCTX({ track });
    const st = { tick: 0, last: null, progress: { x: E.fresh(0) } };
    let rights = 0;
    for (let i = 0; i < 40; i++) {
      const ex = E.exerciseFor(st.progress.x, E.seeded(1), track());
      if (ex === "fc" || ex === "ft") {
        for (let j = 0; j < irr; j++) E.answerSlot(st, "x", true, ctx);
        rights += irr;
        E.endSitting(st, "x", true, ctx);
      } else {
        rights++;
        const res = E.answer(st, "x", ex, true, ctx);
        if (res.completed) return [rights, res.completed, st.progress.x.step, st.progress.x.intervalDays > 0];
      }
    }
    return null;
  };
  assert.deepEqual(rightsToLearn(0), [6, "first", 7, true]);
  assert.deepEqual(rightsToLearn(2), [10, "first", 7, true]);
});

test("past card: RANDOM and reviews ask a sentence; 'I know this' rests it at step 7; other paths' states fitted", () => {
  const st = {
    tick: 9,
    last: null,
    progress: { p1: word(7, { intervalDays: 3, due: E.addDays(TODAY, 2), ...memory(ago(1)) }) },
  };
  assert.deepEqual(E.randomNext(st, { order: ["p1"], rng: E.seeded(2), track: PCTX().track, now: 0 }), {
    id: "p1",
    ex: "fs",
  });
  const due = { tick: 50, last: null, progress: { q1: word(7, { intervalDays: 2, due: TODAY, ...memory(ago(2)) }) } };
  E.wake(due, TODAY, ["q1"], PCTX().track, 0);
  assert.equal(due.progress.q1.step, 7, "wakes at step 7");
  assert.equal((E.next(due, { order: ["q1"], ...PCTX() }) as Picked).ex, "fs");
  const st2: Learn = { tick: 0, last: null, progress: {} };
  E.markLearned(st2, "q1", TODAY, "pastRegular");
  assert.deepEqual([st2.progress.q1!.step, st2.progress.q1!.intervalDays > 0], [7, true]);
  // a word's review stage with both bits, read on a past path: its count cut to one right answer
  const a = word(5, { reviewBits: 3 });
  E.fit(a, "past");
  assert.deepEqual([a.step, a.reviewBits], [5, 0]);
  const b = word(5, { reviewBits: 3, mistakes: 1 });
  E.fit(b, "pastRegular");
  assert.deepEqual([b.step, b.mistakes], [4, 0], "a step the path has not: the one before");
  const c = word(7, { reviewBits: 1 });
  E.fit(c, "sentence");
  assert.deepEqual([c.step, c.reviewBits], [5, 0], "a past card's step 7 read as a sentence card");
});

test("past card head line and right answers: kam · ist gekommen; other words keep their article", () => {
  assert.equal(F.pastHead(kommenPast()), "kam · ist gekommen");
  assert.equal(F.pastHead(machenPast(), ", "), "machte, hat gemacht");
  assert.equal(F.headOf({ ...ankommenPast() }), "kam an · ist angekommen");
  assert.equal(F.headOf({ w: "Tag", pos: "noun", a: ["der"] }), "der Tag", "any other word: with its article");
  assert.equal(F.headOf({ w: "kommen", pos: "verb" }), "kommen");
  assert.deepEqual([F.pastRight(kommenPast(), "pret"), F.pastRight(kommenPast(), "perf")], ["kam", "ist gekommen"]);
});

test("past card levels 1 and 2: the right form of er and one wrong option of the tense, shuffled", () => {
  const card = { ...kommenPast(), wrong: { pret: ["kommte", "kamm"], perf: ["hat gekommen", "ist gekommt"] } };
  const seen = new Set<string>();
  for (let seed = 1; seed <= 20; seed++) {
    const rng = E.seeded(seed);
    for (const tense of ["pret", "perf"] as const) {
      const c = F.pastChoice(card, tense, rng);
      assert.equal(c.options.length, 2);
      assert.equal(c.options[c.right], tense === "pret" ? "kam" : "ist gekommen");
      const other = c.options[1 - c.right]!;
      assert.ok(card.wrong[tense].includes(other), other);
      seen.add(`${tense}:${c.right}:${other}`);
    }
  }
  assert.ok(seen.size >= 6, "both wrong options and both places come up");
  assert.deepEqual(F.pastChoice({ ...kommenPast(), wrong: null }, "pret", E.seeded(1)), { options: ["kam"], right: 0 });
});

test("past card forms: every Präteritum spelling, the Perfekt, the participle; typed forms judged", () => {
  assert.deepEqual(F.pastWordForms(kommenPast()), [
    "kam",
    "kamst",
    "kamen",
    "kamt",
    "bin gekommen",
    "bist gekommen",
    "ist gekommen",
    "sind gekommen",
    "seid gekommen",
    "gekommen",
  ]);
  assert.deepEqual(F.pastWordForms(heissenPast()).slice(0, 4), ["hieß", "hießest", "hießt", "hießen"]);
  const forms = F.pastWordForms(kommenPast());
  const judge = (typed: string, right: string[]) => F.judgeForm(typed, right, forms);
  assert.equal(judge("Ist  Gekommen", ["ist gekommen"]), "ok", "case and spaces");
  assert.equal(judge("hat gekommen", ["ist gekommen"]), "wrong", "a wrong helper is wrong");
  assert.equal(judge("gekommen", ["ist gekommen"]), "form", "the participle alone: the right word, another form");
  assert.equal(judge("kamen", ["kam"]), "form");
  assert.equal(judge("  ", ["kam"]), "empty");
  assert.equal(F.judgeForm("hiesst", F.pretVariants(heissenPast(), "du"), F.pastWordForms(heissenPast())), "ok");
  assert.equal(F.judgeForm("hießest", F.pretVariants(heissenPast(), "du"), []), "ok", "both du spellings");
});

test("judging a typed form: a sitting's slot, step 7's gaps, a past card's du either way", () => {
  const kommen = { w: "kommen", pos: "verb", conj: conjOf("komme", "kommst", "kommt", "kommen", "kommt") };
  const forms = ["komme", "kommst", "kommt", "kommen"];
  const slot = (typed: string, target: string) => F.judgeSlot(typed, { word: kommen, slot: "du", target, forms });
  assert.equal(slot("Kommst", "kommst"), "ok");
  assert.equal(slot("kommt", "kommst"), "form", "another form of the verb");
  assert.equal(slot("gehst", "kommst"), "wrong");
  assert.equal(slot(" ", "kommst"), "empty");
  const hiess = { ...heissenPast(), pos: "past" };
  const pastForms = F.pastWordForms(hiess);
  assert.deepEqual(F.slotSpellings(hiess, "du", "hießest"), ["hießest", "hießt"]);
  assert.deepEqual(F.slotSpellings(kommen, "du", "kommst"), ["kommst"]);
  assert.equal(F.judgeSlot("hiesst", { word: hiess, slot: "du", target: "hießest", forms: pastForms }), "ok");
  assert.equal(F.judgeSlot("hießen", { word: hiess, slot: "du", target: "hießest", forms: pastForms }), "form");
  // the gaps: each against its form; together in either spelling of a Präteritum
  const gaps = (values: string[], q: Partial<Parameters<typeof F.judgeGaps>[1]> = {}) =>
    F.judgeGaps(values, { word: kommen, slot: "du", targets: ["kommst"], target: "kommst", pret: false, forms, ...q });
  assert.deepEqual(gaps(["kommst"]), { ok: true, ofThisVerb: true, wrongForm: false });
  assert.deepEqual(gaps(["kommt"]), { ok: false, ofThisVerb: true, wrongForm: true });
  assert.deepEqual(gaps(["gehst"]), { ok: false, ofThisVerb: false, wrongForm: false });
  const pair = { targets: ["kommst", "an"], target: "kommst … an", forms: ["kommst", "an", "kommt"] };
  assert.deepEqual(gaps(["kommst", "an"], pair), { ok: true, ofThisVerb: true, wrongForm: false });
  assert.deepEqual(gaps(["kommt", "an"], pair), { ok: false, ofThisVerb: true, wrongForm: true });
  const pret = { word: hiess, targets: ["hießest"], target: "hießest", forms: pastForms };
  assert.equal(gaps(["hießt"], { ...pret, pret: true }).ok, true, "the other spelling of du");
  assert.equal(gaps(["hießt"], { ...pret, pret: false }).ok, false, "a Perfekt sentence reads no Präteritum");
});

test("judging ich of a verb on -eln or -ern: right with or without the -e- of its stem (DESIGN 11.2)", () => {
  const verb = (w: string, ...f: string[]) => ({ w, pos: "verb", conj: conjOf(...f) });
  const klingeln = verb("klingeln", "klingle", "klingelst", "klingelt", "klingeln", "klingelt");
  const cases: [ReturnType<typeof verb>, string, string][] = [
    [klingeln, "klingle", "klingele"],
    [verb("bügeln", "bügle", "bügelst", "bügelt", "bügeln", "bügelt"), "bügle", "bügele"],
    [verb("klingeln", "klingele", "klingelst", "klingelt", "klingeln", "klingelt"), "klingele", "klingle"],
    [verb("wandern", "wandere", "wanderst", "wandert", "wandern", "wandert"), "wandere", "wandre"],
    [verb("feiern", "feiere", "feierst", "feiert", "feiern", "feiert"), "feiere", "feire"],
    [
      verb("weiterfeiern", "feiere weiter", "feierst weiter", "feiert weiter", "feiern weiter", "feiert weiter"),
      "feiere weiter",
      "feire weiter",
    ],
  ];
  for (const [word, own, other] of cases) {
    const forms = F.distinctForms(word.conj);
    const slot = (typed: string) => F.judgeSlot(typed, { word, slot: "ich", target: own, forms });
    assert.deepEqual([slot(own), slot(other)], ["ok", "ok"], own);
    const targets = own.split(" ");
    const gaps = (values: string[]) =>
      F.judgeGaps(values, { word, slot: "ich", targets, target: targets.join(" … "), pret: false, forms }).ok;
    assert.deepEqual([gaps(targets), gaps(other.split(" "))], [true, true], `${own} in a sentence`);
    if (targets.length > 1) assert.equal(gaps([other.split(" ")[0]!, "an"]), false, "the prefix still counts");
  }
  const judge = (typed: string, slot: Slot = "ich") => {
    const q = { word: klingeln, slot, target: klingeln.conj[slot]!, forms: F.distinctForms(klingeln.conj) };
    const gap = F.judgeGaps([typed], { ...q, targets: [q.target], pret: false });
    return [F.judgeSlot(typed, q), gap.ok];
  };
  assert.deepEqual(judge("klingel"), ["wrong", false]);
  assert.deepEqual(judge("klinglest"), ["wrong", false]);
  assert.deepEqual(judge("klinglest", "du"), ["wrong", false], "only ich drops the -e-");
  assert.deepEqual(judge("klingele", "du"), ["wrong", false], "… and is right only for ich");
  // no other verb gets a second spelling: a stem without the -e-, an ich form of its own, -een
  const none: [string, string][] = [
    ["lernen", "lerne"],
    ["wollen", "will"],
    ["spielen", "spiele"],
    ["teern", "teere"],
    ["sammeln", "sammel"],
  ];
  for (const [w, ich] of none) assert.deepEqual(F.slotSpellings({ w, conj: { ich, wir: w } }, "ich", ich), [ich], w);
});

test("the card's sentence: a past card's of the tense asked, another word's first marked one, none for its Perfekt", () => {
  const ex = ["Er kam gestern.", "Wir [[sind]] mit dem Zug [[gekommen]].", "Er [[kam]] gestern spät nach Hause."];
  assert.equal(F.cardSentenceIndex(ex, kommenPast(), "pret"), 2);
  assert.equal(F.cardSentenceIndex(ex, kommenPast(), "perf"), 1);
  assert.equal(F.cardSentenceIndex(ex, kommenPast(), null), 1, "no tense: the first marked one");
  const tag = { w: "Tag", pos: "noun" };
  assert.equal(F.cardSentenceIndex(["Ein Tag.", "Der [[Tag]] ist lang."], tag, "pret"), 1);
  assert.equal(F.cardSentenceIndex(["Ein Tag."], tag, null), 0, "else the first one");
  assert.equal(F.cardSentenceIndex(["Ein Tag."], tag, "perf"), -1);
  assert.equal(F.cardSentenceIndex(undefined, tag, null), -1);
  assert.equal(F.cardSentenceIndex(undefined, kommenPast(), "pret"), -1);
});

test("past card: the card's sentences, one of each tense; the lookup finds its Präteritum and participle", () => {
  const ex = [
    "Er kam gestern.",
    "Wir [[sind]] mit dem Zug [[gekommen]].",
    "Er [[kam]] gestern spät nach Hause.",
    "Du [[kamst]] spät.",
  ];
  assert.deepEqual(F.pastCardSentences(ex, kommenPast()), { pret: 2, perf: 1 });
  assert.deepEqual(F.pastCardSentences(ex.slice(2), kommenPast()), { pret: 0, perf: -1 });
  assert.deepEqual(F.lookupForms(kommenPast()).sort(), ["gekommen", "kam", "kamen", "kamst", "kamt"]);
  assert.deepEqual(F.lookupForms(ankommenPast()).sort(), ["angekommen", "kam", "kamen", "kamst", "kamt"]);
  assert.ok(F.lookupForms(heissenPast()).includes("hießt") && F.lookupForms(heissenPast()).includes("hießest"));
  const map = F.buildLookup([
    { id: "s:kommen", w: "kommen", pos: "verb", conj: { ich: "komme", er: "kommt" } },
    { id: "s:kommen-past", ...kommenPast() },
  ]);
  assert.deepEqual(F.lookupWord(map, "kam"), ["s:kommen-past"], "kam leads to the past card");
  assert.deepEqual(F.lookupWord(map, "Kam", { start: true }), ["s:kommen-past"]);
  assert.deepEqual(F.lookupWord(map, "ist"), [], "the helper is no form of the past card");
});

test("the lookup: a past card's own forms lead to it first, also where its present card has them too", () => {
  const map = F.buildLookup([
    { id: "s:sein", w: "sein", pos: "verb", conj: { ich: "bin", er: "ist" }, forms: ["war", "warst", "gewesen"] },
    { id: "s:kommen", w: "kommen", pos: "verb", conj: { ich: "komme", er: "kommt" }, forms: ["gekommen"] },
    { id: "s:kommen-past", ...kommenPast() },
    { id: "s:sein-past", ...seinPast() },
  ]);
  assert.deepEqual(F.lookupWord(map, "gekommen"), ["s:kommen-past", "s:kommen"]);
  assert.deepEqual(F.lookupWord(map, "war"), ["s:sein-past", "s:sein"]);
  assert.deepEqual(F.lookupWord(map, "War", { start: true }), ["s:sein-past", "s:sein"]);
  assert.deepEqual(F.lookupWord(map, "gewesen"), ["s:sein-past", "s:sein"]);
  assert.deepEqual(F.lookupWord(map, "ist"), ["s:sein"], "the present keeps its own forms");
  // the sentence's own word still comes first
  assert.deepEqual(F.lookupWord(map, "war", { own: "s:sein" }), ["s:sein", "s:sein-past"]);
  // two past cards with a form in common: in learning order, both before the present card
  const two = F.buildLookup([
    { id: "s:kommen", w: "kommen", pos: "verb", conj: { ich: "komme", er: "kommt" }, forms: ["kam"] },
    { id: "s:kommen-past", ...kommenPast() },
    { id: "s:ankommen-past", ...ankommenPast() },
  ]);
  assert.deepEqual(F.lookupWord(two, "kam"), ["s:kommen-past", "s:ankommen-past", "s:kommen"]);
});

test("the path of a word, from the word alone (trackOfWord): the app, the simulator and the tests ask this", () => {
  const sets = [sample(), formsSet(), pastSet(), sentenceSet()].map((f) => SE.checkSet(f).set!);
  const of = (setId: string, id: string): E.Track =>
    F.trackOfWord(sets.find((s) => s.id === setId)!.words.find((w) => w.id === id));
  const verbs = formsSet().id;
  const past = pastSet().id;
  assert.equal(of(sample().id, "wohnung"), "word");
  assert.equal(of(verbs, "sein"), "forms");
  assert.equal(of(verbs, "arbeiten"), "formsRegular");
  assert.equal(of(past, "finden-past"), "past");
  assert.equal(of(past, "buchstabieren-past"), "pastRegular");
  assert.equal(of(past, "kommen"), "formsRegular");
  assert.equal(of(sentenceSet().id, "eilig"), "sentence");
  assert.equal(F.trackOfWord(null), "word");
  // a past or sentence card is never a forms word, whatever else it holds
  assert.equal(F.trackOfWord({ w: "Eilig?", pos: "sentence", conj: formsSet().words[0]!.conj }), "sentence");
});
