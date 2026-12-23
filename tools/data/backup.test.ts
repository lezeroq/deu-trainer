// The backup check (src/data/backup.ts): a learner's backup imports unchanged, a backup of another app or with a
// broken part is refused, and the problems say what is wrong.
// Usage: node --import ./tools/ts-register.mjs --test tools/data/backup.test.ts   (or `make test`; builds the app
// into a temporary directory once per test file)
process.env.TZ = "Europe/Berlin"; // as the domain's tests (tools/domain/), with which these tests started

import assert from "node:assert/strict";
import test from "node:test";
import { checkBackup, readBackup, SETTING_CHECKS } from "../../src/data/backup.ts";
import { APP_ID, createStore, DEFAULT_SETTINGS } from "../../src/data/store.ts";
import * as E from "../../src/domain/engine.ts";
import * as SE from "../../src/domain/sets.ts";
import type { SkillLast } from "../../src/domain/skills.ts";
import * as SP from "../../src/domain/speak.ts";
import { decodeLearn, encodeWord } from "../../src/data/stored.ts";
import type { Backup, Learn, Settings, StoredDrillRecord, StoredLearn, StoredWordState } from "../../src/domain/types.ts";
import { BUILT } from "../test-built.ts";
import {
  fakeKv,
  fakeStorage,
  learnerBackup,
  loadStore,
  memory,
  sample,
  storedMemory,
  storedWord,
  TODAY,
  word,
} from "../test-helpers.ts";

// A breaker writes what the types forbid through one of these.
type Loose = Record<string, unknown>;

/* ---------------- stored progress and backups ---------------- */

test("a learner's backup imports: 60 words with the same states under <set>:<id>, tick, last, days, settings", async () => {
  const fx = learnerBackup();
  const { mem } = fakeStorage({});
  const store = await loadStore();
  assert.deepEqual(checkBackup(fx, BUILT.builtinSets), []);
  store.applyBackup(fx);
  const learn = JSON.parse(mem.get("da1:v2:learn")!) as StoredLearn;
  assert.equal(Object.keys(learn.progress).length, 60);
  for (const [key, state] of Object.entries(fx.learn.progress))
    assert.equal(JSON.stringify(learn.progress[key]), JSON.stringify(state), key);
  assert.equal(learn.tick, fx.learn.tick);
  assert.equal(learn.last, fx.learn.last);
  assert.equal(mem.get("da1:v2:days"), JSON.stringify(fx.days));
  assert.equal(mem.get("da1:v2:settings"), JSON.stringify(fx.settings));
  // the engine's next exercise: a word of the enabled sets, with a state
  const on = (set: string, group: string) =>
    SE.setOn(fx.settings, set, BUILT.index.find((e) => e.id === set)!.default) && SE.groupOn(fx.settings, set, group);
  const order = SE.orderedWords(BUILT.sets, on).map((r) => r.uid);
  const enabled = Object.keys(learn.progress).filter((id) => order.includes(id));
  assert.equal(enabled.length, 60, "every stored word is in the learning order");
  // progress on the second built-in set (a1-extra, "A1+") survives: same keys, same states
  const plus = Object.keys(fx.learn.progress).filter((k) => k.startsWith("a1-extra:"));
  assert.equal(plus.length, 12);
  for (const k of plus) {
    assert.equal(JSON.stringify(learn.progress[k]), JSON.stringify(fx.learn.progress[k]), k);
    const [set, wid] = k.split(":");
    assert.ok(
      BUILT.sets.find((x) => x.id === set)!.words.some((w) => w.id === wid),
      `${k} is a word of the built set`,
    );
  }
  const st = decodeLearn(learn);
  const pick = E.next(st, { order, today: "2026-11-25", rng: E.seeded(5), now: 0 });
  assert.ok(
    !pick.done && order.includes(pick.id) && st.progress[pick.id],
    `next exercise ${(pick as { id: string }).id}`,
  );
});

test("a backup of another app, or without an app name, is refused", async () => {
  const { mem } = fakeStorage({});
  const store = await loadStore();
  for (const app of ["an-earlier-name", undefined, 7, ""])
    assert.deepEqual(
      checkBackup({ ...learnerBackup(), app }, BUILT.builtinSets),
      [`app ${JSON.stringify(app)} is not deu-trainer`],
      `app ${app}`,
    );
  assert.equal(mem.size, 0);
  assert.equal(store.exportData([], new Date(0)).app, APP_ID, "an export carries the app's name");
});

/* ---------------- backup check ---------------- */

const BUILTIN = ["a1-core", "a1-extra"];
function backup(): Backup {
  return {
    app: "deu-trainer",
    format: 2,
    exported: "2026-03-27T08:00:00.000Z",
    settings: {
      ...DEFAULT_SETTINGS,
      lang: "en",
      sets: { "a1-extra": true, "kurs-herbst": false },
      groupsOff: { "kurs-herbst:woche-02": true },
    },
    learn: {
      tick: 12,
      last: "kurs-herbst:wohnung",
      progress: {
        "a1-core:w0001": storedWord(5, { iv: 1, due: "2026-03-28", n: 9, w: 2, ...storedMemory(TODAY, 2) }),
        "kurs-herbst:wohnung": storedWord(2),
        "gone:x": storedWord(1),
      },
    },
    days: { [TODAY]: { ms: 60000, ex: 12, ok: 10, new: 2, learned: 1, reviewed: 0 } },
    sets: [
      {
        id: "kurs-herbst",
        file: sample(),
        source: { kind: "url", url: "https://raw.githubusercontent.com/a/b/main/k.json" },
      },
    ],
  };
}

test("checkBackup accepts a backup, with the progress of sets that are not there", () => {
  assert.deepEqual(checkBackup(backup(), BUILTIN), []);
  const forms = backup();
  forms.learn.progress["verben-test:sein"] = storedWord(7, { f: 2 }); // a forms word at its sentence step
  forms.learn.progress["verben-test:fahren"] = storedWord(7, { iv: 2, due: "2026-03-29", ...storedMemory(TODAY) }); // learned
  forms.learn.progress["kurs-herbst:wohnung"]!.p = E.BIT_GAP | E.BIT_RECALL;
  assert.deepEqual(checkBackup(forms, BUILTIN), [], "steps up to 7 and p up to 3 for every word (DESIGN 11.5)");
  const fileSource = backup();
  fileSource.sets[0]!.source = { kind: "file", name: "kurs.json" };
  assert.deepEqual(checkBackup(fileSource, BUILTIN), []);
  const none = backup();
  none.sets = [];
  assert.deepEqual(checkBackup(none, BUILTIN), []);
  // the review schedule (DESIGN 14.2, 14.5): st, df and lr, rests up to MAX_IV, the target one of three
  const withMemory = backup();
  withMemory.learn.progress["a1-core:w0002"] = storedWord(5, {
    iv: E.MAX_IV,
    due: "2026-09-23",
    st: 451.2,
    df: 10,
    lr: TODAY,
  });
  withMemory.learn.progress["a1-core:w0003"] = storedWord(5, { iv: 21, st: 0.001, df: 1, lr: TODAY, n: 5 });
  withMemory.learn.progress["a1-core:w0004"] = storedWord(4, { st: 3.2, df: 5.5, lr: TODAY, n: 9 }); // dropped: memory kept
  for (const retention of E.TARGETS) {
    withMemory.settings.retention = retention;
    assert.deepEqual(checkBackup(withMemory, BUILTIN), [], `retention ${retention}`);
  }
  // a card put off for an hour (DESIGN 17): `sn`, a time, may be there on any word
  const putOff = backup();
  putOff.learn.progress["kurs-herbst:wohnung"]!.sn = Date.UTC(2026, 2, 27, 12);
  putOff.learn.progress["a1-core:w0001"]!.sn = 0;
  assert.deepEqual(checkBackup(putOff, BUILTIN), [], "sn is optional");
  // the card's last answers (DESIGN 17): `wr`, an integer 0..127, may be there on any word
  for (const wr of [0, 1, 0b1011, 127]) {
    const last = backup();
    last.learn.progress["kurs-herbst:wohnung"]!.wr = wr;
    last.learn.progress["a1-core:w0001"]!.wr = 127 - wr;
    assert.deepEqual(checkBackup(last, BUILTIN), [], `wr ${wr} is optional`);
  }
  // the translation switch (DESIGN 18): optional, true or false
  for (const tr of [true, false]) {
    const withTr = backup();
    withTr.settings.tr = tr;
    assert.deepEqual(checkBackup(withTr, BUILTIN), [], `tr ${tr}`);
  }
  assert.equal("tr" in backup().settings, false, "a backup without tr is valid (above)");
  // the switch that forgives a wrong article (DESIGN 20): optional, true or false
  for (const forgiveArticle of [true, false]) {
    const withForgive = backup();
    withForgive.settings.forgiveArticle = forgiveArticle;
    assert.deepEqual(checkBackup(withForgive, BUILTIN), [], `forgiveArticle ${forgiveArticle}`);
  }
  assert.equal("forgiveArticle" in backup().settings, false, "a backup without forgiveArticle is valid (above)");
});

test("a backup with the old switch `articles` (DESIGN 20) passes the check and imports without it", async () => {
  for (const articles of [true, false]) {
    const old = backup();
    (old.settings as Loose).articles = articles;
    assert.deepEqual(checkBackup(old, BUILTIN), [], `articles ${articles}`);
    const { mem } = fakeStorage({});
    const store = await loadStore();
    store.applyBackup(old);
    assert.ok(!("articles" in store.S.settings), "not in the settings the app holds");
    const rest: Loose = { ...old.settings };
    delete rest.articles;
    assert.equal(mem.get("da1:v2:settings"), JSON.stringify(rest), "nor in the settings stored");
    assert.ok(!("articles" in store.exportData([], new Date(0)).settings), "nor in the next export");
  }
});

test("checkBackup accepts a word marked as known after the device's date went back a day (DESIGN 21)", () => {
  const id = "a1-core:w0001";
  const rest = { intervalDays: E.MAX_IV, due: E.addDays(TODAY, E.MAX_IV + 1), answers: 9 };
  const mem = { stability: 451.2, difficulty: 5, lastReviewDay: E.addDays(TODAY, 1) };
  const learn: Learn = { tick: 0, last: null, progress: { [id]: word(5, { ...rest, ...mem }) } };
  E.markLearned(learn, id, TODAY);
  const b = backup();
  b.learn.progress[id] = encodeWord(learn.progress[id]!);
  assert.deepEqual(checkBackup(b, BUILTIN), []);
});

test("checkBackup rejects broken backups", () => {
  const breakers: Record<string, (b: Backup) => unknown> = {
    "no app name": (b) => delete (b as Partial<Backup>).app,
    "an app name that is no name": (b) => ((b as unknown as Loose).app = "Other App"),
    "another app's name": (b) => ((b as unknown as Loose).app = "an-earlier-name"),
    "format 1": (b) => ((b as unknown as Loose).format = 1),
    "unknown language": (b) => ((b.settings as Loose).lang = "xx"),
    "unknown theme": (b) => ((b.settings as Loose).theme = "blue"),
    "set switch as text": (b) => ((b.settings.sets as Loose)["a1-core"] = "on"),
    "bad set id in the switches": (b) => (b.settings.sets!.A2 = true),
    "unknown setting": (b) => ((b.settings as Loose).extra = true),
    "bad group key": (b) => (b.settings.groupsOff!["kurs-herbst"] = true),
    "group switched off as false": (b) => ((b.settings.groupsOff as Loose)["kurs-herbst:woche-01"] = false),
    "bare word id": (b) => (b.learn.progress.w0001 = storedWord(1)),
    "bad set id in a key": (b) => (b.learn.progress["Kurs:x"] = storedWord(1)),
    "bare last word": (b) => (b.learn.last = "w0001"),
    "step out of range": (b) => (b.learn.progress["a1-core:w0001"]!.s = 8),
    "right answers out of range": (b) => (b.learn.progress["a1-core:w0001"]!.p = 4),
    "interval out of range": (b) => (b.learn.progress["a1-core:w0001"]!.iv = E.MAX_IV + 1),
    "stability 0": (b) => (b.learn.progress["a1-core:w0001"]!.st = 0),
    "stability as text": (b) => ((b.learn.progress["a1-core:w0001"] as unknown as Loose).st = "3"),
    "difficulty below 1": (b) => (b.learn.progress["a1-core:w0001"]!.df = 0.5),
    "difficulty above 10": (b) => (b.learn.progress["a1-core:w0001"]!.df = 10.5),
    "bad day of the last review": (b) => (b.learn.progress["a1-core:w0001"]!.lr = "2026-3-1"),
    "unknown retention": (b) => (b.settings.retention = 0.8),
    "retention as text": (b) => ((b.settings as Loose).retention = "0.95"),
    "translation switch as text": (b) => ((b.settings as Loose).tr = "true"),
    "translation switch as a number": (b) => ((b.settings as Loose).tr = 1),
    "translation switch as null": (b) => ((b.settings as Loose).tr = null),
    "forgive switch as text": (b) => ((b.settings as Loose).forgiveArticle = "true"),
    "forgive switch as a number": (b) => ((b.settings as Loose).forgiveArticle = 1),
    "forgive switch as null": (b) => ((b.settings as Loose).forgiveArticle = null),
    "old article switch as text": (b) => ((b.settings as Loose).articles = "yes"),
    "bad due day": (b) => (b.learn.progress["a1-core:w0001"]!.due = "tomorrow"),
    "put off until a text": (b) => ((b.learn.progress["a1-core:w0001"] as unknown as Loose).sn = "1774612800000"),
    "put off until a negative time": (b) => (b.learn.progress["a1-core:w0001"]!.sn = -1),
    "put off until null": (b) => ((b.learn.progress["a1-core:w0001"] as unknown as Loose).sn = null),
    "last answers negative": (b) => (b.learn.progress["a1-core:w0001"]!.wr = -1),
    "last answers 128": (b) => (b.learn.progress["a1-core:w0001"]!.wr = 128),
    "last answers not an integer": (b) => (b.learn.progress["a1-core:w0001"]!.wr = 1.5),
    "last answers as text": (b) => ((b.learn.progress["a1-core:w0001"] as unknown as Loose).wr = "3"),
    "last answers null": (b) => ((b.learn.progress["a1-core:w0001"] as unknown as Loose).wr = null),
    "missing field": (b) => delete (b.learn.progress["kurs-herbst:wohnung"] as Partial<StoredWordState>).clean,
    "extra field": (b) => ((b.learn.progress["kurs-herbst:wohnung"] as unknown as Loose).x = 1),
    "more wrong than answers": (b) => (b.learn.progress["a1-core:w0001"]!.w = 99),
    "tick as text": (b) => ((b.learn as unknown as Loose).tick = "12"),
    "bad day key": (b) => (b.days.yesterday = b.days[TODAY]!),
    "more correct than exercises": (b) => (b.days[TODAY]!.ok = 99),
    "no days": (b) => delete (b as Partial<Backup>).days,
    "unknown key": (b) => ((b as unknown as Loose).extra = 1),
    "no sets": (b) => delete (b as Partial<Backup>).sets,
    "a built-in set among the added ones": (b) => (b.sets[0]!.id = (b.sets[0]!.file as Loose).id = "a1-core"),
    "the same set twice": (b) => b.sets.push(b.sets[0]!),
    "id other than the file's": (b) => (b.sets[0]!.id = "other"),
    "a set file that fails the check": (b) => delete (b.sets[0]!.file as Loose).words,
    "bad source": (b) => (b.sets[0]!.source = { kind: "url", url: "javascript:x" }),
    "extra field in a set": (b) => ((b.sets[0] as unknown as Loose).added = 1),
  };
  for (const [name, breakIt] of Object.entries(breakers)) {
    const b = backup();
    breakIt(b);
    assert.notDeepEqual(checkBackup(b, BUILTIN), [], name);
  }
  assert.deepEqual(checkBackup(null, BUILTIN), ["not a JSON object"]);
});

test("checkBackup knows one shape of progress: this app, steps 0–7, p 0–3, st, df and lr together (DESIGN 10.2)", () => {
  type Change = (b: Backup, e: StoredWordState, young: StoredWordState) => unknown;
  const problems = (change: Change) => {
    const b = backup();
    change(b, b.learn.progress["a1-core:w0001"]!, b.learn.progress["kurs-herbst:wohnung"]!);
    return checkBackup(b, BUILTIN);
  };
  const without = (e: Partial<StoredWordState>, ...keys: (keyof StoredWordState)[]) => keys.forEach((k) => delete e[k]);
  const cases: [string, Change, string][] = [
    ["another app", (b) => ((b as unknown as Loose).app = "an-earlier-name"), 'app "an-earlier-name" is not deu-trainer'],
    ["step 8", (b, e) => (e.s = 8), "progress a1-core:w0001 has step 8, not 0..7"],
    ["p 4", (b, e) => (e.p = 4), "progress a1-core:w0001 has p 4, not 0..3"],
    [
      "a learned word without memory",
      (b, e) => without(e, "st", "df", "lr"),
      "progress a1-core:w0001 is learned but has no memory state (st, df, lr)",
    ],
    [
      "a learned word with st only",
      (b, e) => without(e, "df", "lr"),
      "progress a1-core:w0001 has no df and lr: st, df and lr come together",
    ],
    [
      "a learned word without lr",
      (b, e) => without(e, "lr"),
      "progress a1-core:w0001 has no lr: st, df and lr come together",
    ],
    [
      "a word in learning with df only",
      (b, e, young) => (young.df = 5),
      "progress kurs-herbst:wohnung has no st and lr: st, df and lr come together",
    ],
    [
      "a word in learning with st and lr",
      (b, e, young) => Object.assign(young, { st: 3, lr: TODAY }),
      "progress kurs-herbst:wohnung has no df: st, df and lr come together",
    ],
    ["a bad stability", (b, e) => (e.st = 0), "progress a1-core:w0001 has a bad memory state (st, df, lr)"],
    ["put off until a text", (b, e, young) => ((young as unknown as Loose).sn = "soon"), 'progress kurs-herbst:wohnung has sn "soon", not a time'],
    ["last answers 128", (b, e, young) => (young.wr = 128), "progress kurs-herbst:wohnung has wr 128, not 0..127"],
  ];
  for (const [name, change, problem] of cases) assert.deepEqual(problems(change), [problem], name);
  // a word in learning without memory, and one that dropped out of its review stage with it, are fine
  assert.deepEqual(
    problems((b, e) => Object.assign(e, { s: 4, iv: 0, due: null })),
    [],
    "dropped out: memory kept",
  );
  assert.deepEqual(
    problems(() => {}),
    [],
  );
});

/* ---------------- drills (DESIGN 12.4) ---------------- */

test("checkBackup: drills are optional, any topic id, every record checked strictly (DESIGN 12.4)", () => {
  const withDrills = () => {
    const b = backup();
    b.drills = {
      articles: { "a1-core:w0007": { n: 4, w: 1, d: "2026-12-02", x: 0 } },
      forms: { "kurs-herbst:sein|du": { n: 2, w: 2, d: "2026-12-02", x: 1 } },
      "plural-2": {}, // a topic of a later version
    };
    return b;
  };
  assert.deepEqual(checkBackup(withDrills(), BUILTIN), []);
  assert.deepEqual(checkBackup(backup(), BUILTIN), [], "a backup without drills");
  const rec = (b: Backup) => b.drills!.forms!["kurs-herbst:sein|du"]!;
  const breakers: Record<string, (b: Backup) => unknown> = {
    "drills as a list": (b) => ((b as unknown as Loose).drills = []),
    "a topic id with capitals": (b) => (b.drills!.Forms = {}),
    "an empty topic id": (b) => (b.drills![""] = {}),
    "a topic that is no object": (b) => ((b.drills as Loose).forms = 3),
    "a bare word id": (b) => (b.drills!.forms!.w0007 = rec(b)),
    "a bad set id": (b) => (b.drills!.forms!["Kurs:x|du"] = rec(b)),
    "a bad set id before a part": (b) => (b.drills!.forms!["Kurs:x|du"] = rec(b)),
    "a word id with a control character": (b) => (b.drills!.forms!["kurs:x\u0001|du"] = rec(b)),
    "a missing field": (b) => delete (rec(b) as Partial<StoredDrillRecord>).d,
    "an extra field": (b) => ((rec(b) as unknown as Loose).t = 1),
    "no answer": (b) => Object.assign(rec(b), { n: 0, w: 0, x: 0 }),
    "more wrong than answers": (b) => (rec(b).w = 3),
    "x other than 0 or 1": (b) => ((rec(b) as unknown as Loose).x = 2),
    "x = 1 without a wrong answer": (b) => Object.assign(b.drills!.articles!["a1-core:w0007"]!, { w: 0, x: 1 }),
    "a bad day": (b) => (rec(b).d = "today"),
    "n as text": (b) => ((rec(b) as unknown as Loose).n = "2"),
  };
  for (const [name, breakIt] of Object.entries(breakers)) {
    const b = withDrills();
    breakIt(b);
    assert.notDeepEqual(checkBackup(b, BUILTIN), [], name);
  }
});

/* ---------------- skills (DESIGN 24) ---------------- */

test("checkBackup: skills are optional, any topic id, every day and latest answer checked strictly (DESIGN 24)", () => {
  const withSkills = () => {
    const b = backup();
    b.skills = {
      articles: {
        days: { "2026-12-02": { n: 4, ok: 3 } },
        last: { "a1-core:w0007": { d: "2026-12-02", t: 1764680000000, x: 1 } },
      },
      forms: { days: {}, last: { "kurs-herbst:sein|du": { d: "2026-12-02", t: 5, x: 0 } } },
    };
    return b;
  };
  assert.deepEqual(checkBackup(withSkills(), BUILTIN), []);
  assert.deepEqual(checkBackup(backup(), BUILTIN), [], "a backup without skills");
  const day = (b: Backup) => b.skills!.articles!.days["2026-12-02"]!;
  const last = (b: Backup) => b.skills!.articles!.last["a1-core:w0007"]!;
  const breakers: Record<string, (b: Backup) => unknown> = {
    "skills as a list": (b) => ((b as unknown as Loose).skills = []),
    "a topic id with capitals": (b) => (b.skills!.Forms = { days: {}, last: {} }),
    "a topic that is no object": (b) => ((b.skills as Loose).forms = 3),
    "a topic without last": (b) => ((b.skills as Loose).forms = { days: {} }),
    "a topic with an extra key": (b) => ((b.skills as Loose).forms = { days: {}, last: {}, x: 1 }),
    "a bad day key": (b) => (b.skills!.articles!.days.today = { n: 1, ok: 1 }),
    "a day without answers": (b) => Object.assign(day(b), { n: 0, ok: 0 }),
    "more right than answers": (b) => (day(b).ok = 5),
    "a day with an extra field": (b) => ((day(b) as unknown as Loose).w = 1),
    "a bare word id": (b) => (b.skills!.articles!.last.w0007 = last(b)),
    "a latest answer without a time": (b) => delete (last(b) as Partial<SkillLast>).t,
    "a negative time": (b) => (last(b).t = -1),
    "x other than 0 or 1": (b) => ((last(b) as unknown as Loose).x = 2),
    "a bad day": (b) => (last(b).d = "today"),
  };
  for (const [name, breakIt] of Object.entries(breakers)) {
    const b = withSkills();
    breakIt(b);
    assert.notDeepEqual(checkBackup(b, BUILTIN), [], name);
  }
});

test("readBackup: the backup when the check passes, its problems otherwise", () => {
  const fx = learnerBackup();
  const read = readBackup(fx, BUILT.builtinSets);
  assert.deepEqual(read, { backup: learnerBackup() });
  assert.equal("backup" in read && read.backup, fx, "the object itself, not a copy");
  const broken = { ...learnerBackup(), format: 1, exported: 7 };
  const problems = checkBackup(broken, BUILT.builtinSets);
  assert.ok(problems.length);
  assert.deepEqual(readBackup(broken, BUILT.builtinSets), { problems });
  assert.deepEqual(readBackup("{}", BUILT.builtinSets), { problems: ["not a JSON object"] });
  // `lang` is a language itself: a list holding one is refused (the check backs the type)
  const odd = learnerBackup();
  (odd.settings as Record<string, unknown>).lang = ["ru"];
  assert.deepEqual(readBackup(odd, BUILT.builtinSets), { problems: ["unknown language ru"] });
});

test("export → import of every setting, each one set: the same settings (SETTING_CHECKS knows every key)", () => {
  const all: Required<Settings> = {
    lang: "en",
    sets: { "a1-core": false, "kurs-herbst": true },
    autoplay: true,
    theme: "dark",
    groupsOff: { "kurs-herbst:woche-02": true },
    retention: E.TARGETS.find((t) => t !== E.TARGET)!,
    tr: true,
    forgiveArticle: true,
  };
  assert.deepEqual(
    Object.keys(all).sort(),
    Object.keys(SETTING_CHECKS)
      .filter((k) => k !== "articles")
      .sort(),
  );
  const from = createStore(fakeKv({ "da1:v2:settings": JSON.stringify(all) }).kv);
  assert.deepEqual(from.S.settings, all, "stored settings load as they are");
  const file = JSON.parse(JSON.stringify(from.exportData([], new Date(0)))) as Backup;
  assert.deepEqual(checkBackup(file, BUILT.builtinSets), []);
  const to = createStore(fakeKv({}).kv);
  to.applyBackup(file);
  assert.deepEqual(to.S.settings, all);
});

test("export → import of a word id with \"|\": its drill records pass the check (split at the last \"|\")", () => {
  const set = { ...sample(), id: "kurs-pipe" };
  set.words = [
    ...set.words,
    { id: "an|aus", w: "anmachen", ru: "включать", pos: "verb", conj: { ich: "mache an", du: "machst an", er: "macht an" } },
    { id: "Herr|Frau", w: "Herr", ru: "господин", pos: "noun", a: ["der"] },
  ];
  assert.ok(SE.checkSet(set).set, "the set passes its check");
  const store = createStore(fakeKv({}).kv);
  store.S.learn.progress["kurs-pipe:an|aus"] = word(5, { intervalDays: 3, due: "2026-03-30", ...memory(TODAY) });
  store.S.drills = {
    forms: { "kurs-pipe:an|aus|du": { answers: 2, wrongAnswers: 1, lastDay: TODAY, lastWrong: 0 } },
    articles: { "kurs-pipe:Herr|Frau": { answers: 1, wrongAnswers: 0, lastDay: TODAY, lastWrong: 0 } },
  };
  const source = { kind: "file" as const, name: "pipe.json" };
  const file = JSON.parse(JSON.stringify(store.exportData([{ id: "kurs-pipe", file: set, source }], new Date(0)))) as Backup;
  assert.deepEqual(checkBackup(file, BUILT.builtinSets), []);
  const again = createStore(fakeKv({}).kv);
  again.applyBackup(file);
  assert.deepEqual(again.S.drills, store.S.drills);
});

test("speak (DESIGN 23.7): optional in a backup, round-trips, checked strictly; no AI key, no vault in an export", () => {
  const { kv, mem } = fakeKv({
    "da1:ai:key:groq": "gsk_secret1234",
    "da1:ai:vault": '{"v":1,"ct":"sealedBundle"}',
    "da1:ai:usage": '{"groq":{"day":"x","req":1,"tok":2}}',
  });
  const store = createStore(kv);
  const none = JSON.parse(JSON.stringify(store.exportData([], new Date(0)))) as Backup;
  assert.ok(!("speak" in none), "nothing spoken: no speak key");
  assert.deepEqual(checkBackup(none, BUILT.builtinSets), []);

  const sp = SP.emptySpeak();
  const result = SP.checkedOf(
    { fixed: "Wo wohnst du?", ru: "Где ты живёшь?", mistakes: [], tips: [], reply: { de: "In Berlin.", ru: "В Берлине." } },
    "ask",
    "Wo wohnst du?",
  )!;
  SP.addEntry(sp, { id: "a-0", at: 1, topic: "wohnen", word: "wohnen", mode: "ask", mine: "Wo wohnst du?", result }, TODAY);
  // the AI's glosses (23.8) travel with an entry: of the reply on "ask", of the question on "answer"
  const gl = { Wo: "где", wohnst: "живёшь", Berlin: "Берлин" };
  const natural = { de: "Wo wohnen Sie?", ru: "Где вы живёте?", gl: { wohnen: "живёте" } };
  const glossed = { ...result, reply: { ...result.reply!, gl }, natural };
  SP.addEntry(sp, { id: "a-1", at: 2, topic: "wohnen", word: "wohnen", mode: "ask", mine: "Wo wohnst du?", result: glossed }, TODAY);
  const q = { de: "Wo wohnst du?", ru: "Где ты живёшь?", gl };
  const answered = SP.checkedOf({ fixed: "In Berlin.", ru: "В Берлине.", mistakes: [], tips: [] }, "answer", "In Berlin.")!;
  SP.addEntry(sp, { id: "a-2", at: 3, topic: "wohnen", word: "wohnen", mode: "answer", q, mine: "In Berlin.", result: answered }, TODAY);
  store.S.speak = sp;
  store.save("speak");
  const text = JSON.stringify(store.exportData([], new Date(0)));
  assert.ok(!/gsk_secret1234|sealedBundle|da1:ai/.test(text), "no key, no vault, no usage in the export");
  const exp = JSON.parse(text) as Backup;
  assert.deepEqual(exp.speak, sp);
  assert.deepEqual(checkBackup(exp, BUILT.builtinSets), []);

  const other = fakeKv({});
  const into = createStore(other.kv);
  into.applyBackup(exp);
  assert.deepEqual(into.S.speak, sp);
  assert.deepEqual(into.S.speak.history[0]!.q?.gl, gl);
  assert.deepEqual(into.S.speak.history[1]!.result.reply?.gl, gl);
  assert.deepEqual(into.S.speak.history[1]!.result.natural, natural, "the natural version travels too");
  assert.ok(![...other.mem.keys()].some((k) => k.startsWith("da1:ai:")), "an import never writes a key");
  into.applyBackup(none);
  assert.deepEqual(into.S.speak, SP.emptySpeak(), "a backup without speak has none");
  assert.equal(mem.get("da1:ai:key:groq"), "gsk_secret1234");

  const broken = (speak: unknown): string[] =>
    checkBackup({ ...exp, speak }, BUILT.builtinSets);
  assert.notDeepEqual(broken({ ...sp, extra: 1 }), []);
  assert.notDeepEqual(broken({ ...sp, turn: -1 }), []);
  assert.notDeepEqual(broken({ ...sp, history: [{ ...sp.history[0], result: { ...result, ok: false } }] }), []);
  const badGl = { ...glossed, reply: { ...glossed.reply, gl: { Wo: 1 } } };
  assert.notDeepEqual(broken({ ...sp, history: [{ ...sp.history[1], result: badGl }] }), [], "a stored bad gloss");
  assert.notDeepEqual(broken({ ...sp, days: { [TODAY]: { n: 1, ok: 2 } } }), []);
  assert.notDeepEqual(broken({ ...sp, days: { yesterday: { n: 1, ok: 1 } } }), []);
});
