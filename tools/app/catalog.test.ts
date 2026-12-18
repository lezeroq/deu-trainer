// The catalog of sets and words (src/app/catalog.ts): the loaded sets, their words, the order, the sentences and their
// translations, the enabled words and the lookup, and the functions over them. The brackets after a test's name tag
// what it covers; the expected values come from DESIGN 10.
// Usage: node --import ./tools/ts-register.mjs --test tools/app/catalog.test.ts   (or `make test`)
import assert from "node:assert/strict";
import test from "node:test";
import { createCatalog, fileTitle } from "../../src/app/catalog.ts";
import type { AddedEntry, BuiltinEntry, Catalog, SetEntry } from "../../src/app/catalog.ts";
import type { Toast } from "../../src/app/codes.ts";
import type { SetFiles } from "../../src/data/setFiles.ts";
import { createStore, DEFAULT_SETTINGS } from "../../src/data/store.ts";
import type { Stored } from "../../src/data/store.ts";
import * as F from "../../src/domain/forms.ts";
import * as SE from "../../src/domain/sets.ts";
import type { AddedSet, Progress, SetFile, SetWord, Word } from "../../src/domain/types.ts";
import { fakeKv, formsSet, sample, word } from "../test-helpers.ts";
import type { SetFileJson } from "../test-helpers.ts";

const checked = (json: unknown): SetFile => SE.checkSet(json).set!;

// An added set: one word with the gloss of the sample's "Wohnung" and a sentence without a translation.
const OWN: SetFileJson = {
  format: 1,
  id: "eigene",
  title: "Eigene",
  words: [{ id: "bude", w: "Bude", ru: "квартира", pos: "noun", a: ["die"], ex: [["Die Bude ist klein."]] }],
};

interface Made {
  cat: Catalog;
  S: Stored;
  mem: Map<string, string>;
  writes: string[];
  toasts: Toast[];
  loads: string[]; // the built-in files asked for
  failing: Set<string>; // the built-in files whose load rejects
}

// A catalog over a store of `storage` (default: both built-in sets on) with the built-in entries of the sample
// (default) and the verbs (not default), and with `added` the added set OWN after them. `load`: the built-in sets
// that are on are loaded as boot() loads them ("on"), every one ("all", default) or none; then rebuild().
async function make(o: { storage?: Record<string, string>; added?: boolean; load?: "on" | "all" | "none" } = {}) {
  const storage = o.storage ?? { "da1:v2:settings": '{"sets":{"kurs-herbst":true,"verben-test":true}}' };
  const { kv, mem, writes } = fakeKv(storage);
  const store = createStore(kv);
  const S = store.S;
  const files: Record<string, unknown> = { "kurs-herbst.json": sample(), "verben-test.json": formsSet() };
  const loads: string[] = [];
  const failing = new Set<string>();
  const setFiles: SetFiles = {
    loadIndex: () => Promise.reject(new Error("not asked here")),
    loadBuiltinSet(_id, file) {
      loads.push(file);
      return failing.has(file) ? Promise.reject(new Error("offline")) : Promise.resolve(checked(files[file]));
    },
    fetchSet: () => Promise.reject(new Error("not asked here")),
  };
  const toasts: Toast[] = [];
  const cat = createCatalog({ S, save: (...keys) => store.save(...keys), setFiles, toast: (t) => toasts.push(t) });
  const builtin = (id: string, file: string, def: boolean, count: number): BuiltinEntry => {
    return { id, builtin: true, default: def, title: id, count, file, set: null, loading: null };
  };
  const list: SetEntry[] = [
    builtin("kurs-herbst", "kurs-herbst.json", true, 7),
    builtin("verben-test", "verben-test.json", false, 12),
  ];
  if (o.added) {
    const set = checked(OWN);
    const rec: AddedSet = {
      id: "eigene",
      file: OWN,
      source: { kind: "file", name: "eigene.json" },
      added: 1,
      updated: 1,
    };
    const entry: AddedEntry = {
      id: "eigene",
      builtin: false,
      default: true,
      title: set.title,
      set,
      rec,
      problems: null,
    };
    list.push(entry);
  }
  cat.setList(list);
  const load = o.load ?? "all";
  if (load === "all") await cat.loadAllBuiltins();
  if (load === "on")
    await Promise.all(
      cat.sets.filter((e): e is BuiltinEntry => e.builtin && cat.setOn(e)).map((e) => cat.loadBuiltin(e)),
    );
  cat.rebuild();
  writes.length = 0;
  return { cat, S, mem, writes, toasts, loads, failing } satisfies Made;
}

const builtinOf = (cat: Catalog, id: string): BuiltinEntry => cat.setById(id) as BuiltinEntry;

// A word that is no past card: its past fields (DESIGN 16.1) all null.
const PLAIN = { of: null, pret: null, aux: null, pp: null, wrong: null };
// A word as the catalog's rebuild makes it, keys in its order.
function appWord(uid: string, set: SetFile, x: SetWord): Word {
  const w = Object.assign(
    { id: uid, wid: x.id, set: set.id, group: x.group, w: x.w, a: x.a, pl: x.pl, fem: x.fem, ru: x.ru },
    { pos: x.pos, f: x.f ?? null, forms: x.forms, conj: x.conj ?? null },
  );
  return Object.assign(w, { vc: F.vowelChange(w), irr: F.drillSlots(w) }, PLAIN);
}

test("the words of the loaded sets in learning order, with their path, examples and translations (rebuild, trackOf)", async () => {
  const { cat } = await make();
  const sets = [checked(sample()), checked(formsSet())];
  const ordered = SE.orderedWords(sets);
  assert.deepEqual(
    cat.words.map((x) => x.id),
    ordered.map((x) => x.uid),
  );
  ordered.forEach(({ uid, set, word: x }, i) => {
    assert.equal(JSON.stringify(cat.mustWord(uid)), JSON.stringify(appWord(uid, set, x)), uid);
    assert.equal(cat.mustIndex(uid), i);
    assert.equal(cat.word(uid), cat.words[i]);
  });
  assert.equal(cat.trackOf("verben-test:sein"), "forms");
  assert.equal(cat.trackOf("verben-test:arbeiten"), "formsRegular");
  assert.equal(cat.trackOf("kurs-herbst:wohnung"), "word");

  for (const { uid, word: x } of ordered) {
    if (x.ex.length)
      assert.deepEqual(
        cat.examples[uid],
        x.ex.map((e) => e[0]),
      );
    else assert.ok(!(uid in cat.examples), uid);
    if (x.ex.some((e) => e[1]))
      assert.deepEqual(
        cat.translations[uid],
        x.ex.map((e) => e[1]),
      );
    else assert.ok(!(uid in cat.translations), uid);
    x.ex.forEach((e, i) => assert.equal(cat.translation(uid, i), e[1]));
    assert.equal(cat.translation(uid, -1), null);
    assert.equal(cat.translation(uid, x.ex.length), null);
  }
  assert.deepEqual(cat.translations["kurs-herbst:wohnung"], [cat.translation("kurs-herbst:wohnung", 0), null]);
  assert.ok(cat.lookup.get("ist")?.includes("verben-test:sein"));

  // a word with sentences, none translated: examples only
  const { cat: own } = await make({ added: true });
  assert.deepEqual(own.examples["eigene:bude"], ["Die Bude ist klein."]);
  assert.ok(!("eigene:bude" in own.translations));
  assert.equal(own.translation("eigene:bude", 0), null);
});

test("the order holds the enabled sets and groups only (computeOrder, wordOn, setOn)", async () => {
  const settings = { sets: { "verben-test": false }, groupsOff: { "kurs-herbst:woche-02": true } };
  const { cat, S } = await make({ storage: { "da1:v2:settings": JSON.stringify(settings) }, added: true });
  assert.deepEqual(cat.order, [
    "kurs-herbst:wohnung",
    "kurs-herbst:mieten",
    "kurs-herbst:Vermieter",
    "kurs-herbst:Nebenkosten",
    "eigene:bude",
  ]);
  assert.ok(cat.word("kurs-herbst:arbeit"));
  assert.ok(cat.word("verben-test:sein"));
  assert.deepEqual(cat.enabled, new Set(cat.order));
  assert.deepEqual(
    cat.enabledWords.map((w) => w.id),
    cat.order,
  );
  assert.equal(cat.setOn(cat.setById("verben-test")!), false);
  assert.equal(cat.setOn(cat.setById("kurs-herbst")!), true);
  assert.equal(cat.setOn(cat.setById("eigene")!), true); // an added set without a choice is on
  assert.equal(cat.groupOn("kurs-herbst", "woche-02"), false);
  assert.equal(cat.wordOn(cat.mustWord("kurs-herbst:arbeit")), false);
  assert.equal(cat.wordOn(cat.mustWord("kurs-herbst:wohnung")), true);
  assert.deepEqual(
    cat.enabledSets().map((e) => e.id),
    ["kurs-herbst", "eigene"],
  );
  assert.equal(cat.groupOf(cat.mustWord("kurs-herbst:arbeit"))?.id, "woche-02");

  // a built-in set without a choice has its default: the verbs are off
  S.settings = { ...S.settings, sets: {} };
  delete S.settings.groupsOff;
  cat.computeOrder();
  assert.equal(cat.order.length, 8);
  assert.ok(!cat.enabled.has("verben-test:sein"));
});

test("words by state over the enabled groups (countWords, setCounts)", async () => {
  const progress: Progress = {
    "kurs-herbst:wohnung": word(3, { intervalDays: 0 }),
    "kurs-herbst:mieten": word(5, { intervalDays: 3 }),
    "kurs-herbst:Vermieter": word(5, { intervalDays: 30 }),
    "kurs-herbst:arbeit": word(5, { intervalDays: 3 }), // a group that is off
  };
  const { cat } = await make({
    storage: {
      "da1:v2:settings": JSON.stringify({ sets: { "verben-test": true }, groupsOff: { "kurs-herbst:woche-02": true } }),
      "da1:v2:learn": JSON.stringify({ tick: 0, last: null, progress }),
    },
  });
  assert.deepEqual(cat.setCounts(cat.setById("kurs-herbst")!), {
    fresh: 1,
    learning: 1,
    learned: 1,
    mastered: 1,
    total: 4,
  });
  assert.deepEqual(cat.setCounts(cat.setById("verben-test")!), {
    fresh: 12,
    learning: 0,
    learned: 0,
    mastered: 0,
    total: 12,
  });
  assert.deepEqual(cat.countWords(cat.words), { fresh: 15, learning: 1, learned: 2, mastered: 1, total: 19 });
});

test("the first set that is off with new words in its enabled groups (nextDisabledSet)", async () => {
  const { cat, S } = await make({ storage: { "da1:v2:settings": '{"sets":{"verben-test":false}}' } });
  assert.deepEqual(cat.nextDisabledSet(), { set: cat.setById("verben-test"), n: 12 });
  assert.equal(cat.nextDisabledSet()?.set, cat.setById("verben-test"));
  for (const w of cat.words) if (w.set === "verben-test") S.learn.progress[w.id] = word(0);
  assert.equal(cat.nextDisabledSet(), null);
});

test("what a typed answer may be mistaken for (formsOf, synonymsOf, verbForms, verbParts)", async () => {
  const { cat } = await make({ added: true });
  const wohnung = cat.mustWord("kurs-herbst:wohnung");
  const bude = cat.mustWord("eigene:bude");
  assert.deepEqual(cat.formsOf({ ...wohnung, pl: "A/B (x)" }), [...wohnung.forms, "A", "B"]);
  assert.deepEqual(cat.formsOf(wohnung), [...wohnung.forms, "Wohnungen"]);
  assert.deepEqual(cat.formsOf(bude), bude.forms);
  assert.deepEqual(cat.synonymsOf(wohnung), [{ w: "Bude", forms: bude.forms }]);
  assert.deepEqual(cat.synonymsOf(bude), [{ w: "Wohnung", forms: wohnung.forms }]);
  assert.deepEqual(cat.synonymsOf(cat.mustWord("verben-test:sein")), []);

  const aufstehen = cat.mustWord("verben-test:aufstehen");
  assert.deepEqual(cat.verbForms(aufstehen), [
    ...["stehe auf", "stehst auf", "steht auf", "stehen auf", "steht auf"],
    ...["stehe auf", "stehst auf", "steht auf", "stehen auf", "aufgestanden"],
  ]);
  const parts = cat.verbParts(aufstehen);
  assert.ok(parts.includes("stehe") && parts.includes("auf"));
  assert.deepEqual(parts, ["stehe", "auf", "stehst", "steht", "stehen", "aufgestanden"]);
});

test("switching a set: a new object, a built-in one loads first, a failed load is a toast (switchSet)", async () => {
  const { cat, S, mem, writes, toasts, loads } = await make({ storage: {}, load: "on" });
  assert.deepEqual(loads, ["kurs-herbst.json"]);
  assert.notEqual(S.settings.sets, DEFAULT_SETTINGS.sets); // a store without stored sets has its own copy
  assert.ok(!cat.order.includes("verben-test:sein"));
  await cat.switchSet("verben-test", true);
  assert.deepEqual(loads, ["kurs-herbst.json", "verben-test.json"]);
  assert.ok(cat.order.includes("verben-test:sein"));
  assert.ok(cat.enabled.has("verben-test:sein"));
  assert.deepEqual(writes, ["da1:v2:settings"]);
  assert.equal(mem.get("da1:v2:settings"), JSON.stringify(S.settings));
  assert.deepEqual(S.settings.sets, { "verben-test": true });
  assert.deepEqual(DEFAULT_SETTINGS.sets, {});
  assert.deepEqual(toasts, []);

  const before = S.settings.sets;
  await cat.switchSet("verben-test", false);
  assert.notEqual(S.settings.sets, before);
  assert.deepEqual(before, { "verben-test": true });
  assert.deepEqual(S.settings.sets, { "verben-test": false });
  assert.deepEqual(loads, ["kurs-herbst.json", "verben-test.json"]);
  assert.ok(!cat.order.includes("verben-test:sein"));

  // the load fails: a toast, the choice stays stored, the order is computed again
  const failed = await make({ storage: {}, load: "on" });
  failed.failing.add("verben-test.json");
  failed.S.settings = { ...failed.S.settings, groupsOff: { "kurs-herbst:woche-02": true } };
  assert.ok(failed.cat.order.includes("kurs-herbst:arbeit"));
  await failed.cat.switchSet("verben-test", true);
  assert.deepEqual(failed.toasts, [{ code: "error.load" }]);
  assert.ok(!failed.cat.order.includes("kurs-herbst:arbeit"));
  assert.equal(failed.cat.order.length, 4);
  assert.equal(builtinOf(failed.cat, "verben-test").set, null);
  assert.deepEqual(failed.S.settings.sets, { "verben-test": true });
  assert.deepEqual(failed.writes, ["da1:v2:settings"]);
  assert.deepEqual(DEFAULT_SETTINGS.sets, {});
});

test('switching a group: only "off" is stored, groupsOff goes when empty (switchGroup)', async () => {
  const { cat, S, mem, writes } = await make();
  cat.switchGroup("kurs-herbst:woche-02", false);
  assert.deepEqual(S.settings.groupsOff, { "kurs-herbst:woche-02": true });
  assert.ok(!cat.order.includes("kurs-herbst:arbeit"));
  assert.deepEqual(writes, ["da1:v2:settings"]);
  assert.equal(mem.get("da1:v2:settings"), JSON.stringify(S.settings));

  const first = S.settings.groupsOff;
  cat.switchGroup("verben-test:verben-1", false);
  assert.deepEqual(first, { "kurs-herbst:woche-02": true }); // replaced, not changed in place
  assert.deepEqual(S.settings.groupsOff, { "kurs-herbst:woche-02": true, "verben-test:verben-1": true });
  assert.equal(cat.order.length, 4);

  cat.switchGroup("kurs-herbst:woche-02", true);
  assert.deepEqual(S.settings.groupsOff, { "verben-test:verben-1": true });
  cat.switchGroup("verben-test:verben-1", true);
  assert.ok(!("groupsOff" in S.settings));
  assert.equal(mem.get("da1:v2:settings"), JSON.stringify(S.settings));
  assert.ok(!mem.get("da1:v2:settings")!.includes("groupsOff"));
  assert.equal(cat.order.length, 19);

  cat.switchGroup("kurs-herbst:woche-01", true); // on while on: still nothing stored
  assert.ok(!("groupsOff" in S.settings));
  assert.equal(writes.length, 5);
});

test("a built-in set loads once when asked twice at once, and again after a failure (loadBuiltin)", async () => {
  const { cat, loads, failing } = await make({ load: "none" });
  assert.equal(cat.allLoaded, false);
  assert.deepEqual(cat.words, []);
  const verbs = builtinOf(cat, "verben-test");
  await Promise.all([cat.loadBuiltin(verbs), cat.loadBuiltin(verbs)]);
  assert.deepEqual(loads, ["verben-test.json"]);
  assert.equal(verbs.set?.id, "verben-test");
  assert.deepEqual(verbs.title, { ru: "Глаголы (тест)", en: "Verbs (test)" });
  assert.equal(verbs.loading, null);
  await cat.loadBuiltin(verbs);
  assert.deepEqual(loads, ["verben-test.json"]);

  const kurs = builtinOf(cat, "kurs-herbst");
  failing.add("kurs-herbst.json");
  const both = await Promise.allSettled([cat.loadBuiltin(kurs), cat.loadBuiltin(kurs)]);
  assert.deepEqual(
    both.map((r) => r.status),
    ["rejected", "rejected"],
  );
  assert.deepEqual(loads, ["verben-test.json", "kurs-herbst.json"]);
  assert.equal(kurs.set, null);
  assert.equal(kurs.loading, null);
  await assert.rejects(cat.loadAllBuiltins());
  assert.equal(cat.allLoaded, false);
  failing.clear();
  await cat.loadAllBuiltins();
  assert.deepEqual(loads, ["verben-test.json", "kurs-herbst.json", "kurs-herbst.json", "kurs-herbst.json"]);
  assert.equal(builtinOf(cat, "kurs-herbst").set?.id, "kurs-herbst"); // (kurs.set is narrowed to null above)
  assert.equal(cat.allLoaded, true);
});

test("an id that must be there throws, a guarded lookup gives undefined (mustWord, word)", async () => {
  const { cat } = await make();
  assert.throws(() => cat.mustWord("kurs-herbst:nichts"), { message: "unknown word kurs-herbst:nichts" });
  assert.throws(() => cat.mustIndex("kurs-herbst:nichts"), { message: "unknown word kurs-herbst:nichts" });
  assert.equal(cat.word("kurs-herbst:nichts"), undefined);
  assert.equal(cat.setById("nichts"), undefined);
  assert.equal(cat.trackOf("kurs-herbst:nichts"), "word");
});

test("an added set's title: its file's, else its id (boot, fileTitle)", () => {
  assert.equal(fileTitle({ title: "T" }), "T");
  assert.deepEqual(fileTitle({ title: { ru: "Р" } }), { ru: "Р" });
  assert.equal(fileTitle(7), undefined);
  assert.equal(fileTitle(null), undefined);
  assert.equal(fileTitle({}), undefined);
});
