// The stored progress (src/data/store.ts): the parts load, save, export and import in the same shape, byte for
// byte; the first start by content; storage that fails leaves the defaults.
// Usage: node --import ./tools/ts-register.mjs --test tools/data/store.test.ts   (or `make test`; builds the app
// into a temporary directory once per test file)
process.env.TZ = "Europe/Berlin"; // as the domain's tests (tools/domain/), with which these tests started

import assert from "node:assert/strict";
import test from "node:test";
import { checkBackup } from "../../src/data/backup.ts";
import type { KeyValue } from "../../src/data/ports.ts";
import { APP_ID, createStore, DEFAULT_SETTINGS, FORMAT } from "../../src/data/store.ts";
import { emptySpeak } from "../../src/domain/speak.ts";
import { decodeDays, decodeDrills, decodeLearn } from "../../src/data/stored.ts";
import type { Backup, StoredLearn } from "../../src/domain/types.ts";
import { BUILT } from "../test-built.ts";
import { fakeKv, fakeStorage, learnerBackup, loadStore, readFixture, storedWord, TODAY, word } from "../test-helpers.ts";

// Progress in the current shape (tools/fixtures/progress-v2.json) loads, saves and imports unchanged.
test("stored progress loads unchanged, is not rewritten, saves and imports in the same shape", async () => {
  const fx = readFixture("progress-v2.json");
  const { mem, writes } = fakeStorage(fx.localStorage);
  const store = await loadStore();
  assert.deepEqual(store.S.learn, decodeLearn(fx.exported.learn));
  assert.deepEqual(store.S.days, decodeDays(fx.exported.days));
  assert.deepEqual(store.S.settings, fx.exported.settings);
  assert.deepEqual(writes, [], "loading writes nothing");
  store.save("learn", "days", "settings");
  for (const k of ["learn", "days", "settings"])
    assert.equal(mem.get("da1:v2:" + k), fx.localStorage["da1:v2:" + k], `${k} is saved back byte for byte`);
  assert.deepEqual(checkBackup(fx.exported, BUILT.builtinSets), []);
  store.resetProgress();
  store.applyBackup(fx.exported);
  assert.deepEqual(
    [store.S.learn, store.S.days, store.S.settings],
    [decodeLearn(fx.exported.learn), decodeDays(fx.exported.days), fx.exported.settings],
  );
  const exp = store.exportData(fx.exported.sets, new Date(fx.exported.exported));
  assert.deepEqual(exp, fx.exported, "exported again: the same backup");
});

test("first start by content: no progress and no stored choice for the default sets (DESIGN 10.6)", async () => {
  const settings = (o: object) => ({ "da1:v2:settings": JSON.stringify(o) });
  const learn = (progress: StoredLearn["progress"]) => ({ "da1:v2:learn": JSON.stringify({ tick: 0, last: null, progress }) });
  const cases: [string, Record<string, string>, boolean][] = [
    ["nothing stored", {}, true],
    ["progress saved while the window was open (app in the background)", learn({}), true],
    ["only the language changed", settings({ lang: "en" }), true],
    ["a choice for another set only", settings({ sets: { "a1-extra": true } }), true],
    ["the window closed: A1 off", settings({ sets: { "a1-core": false } }), false],
    ["the window answered: A1 on", settings({ sets: { "a1-core": true } }), false],
    ["progress", learn({ "a1-core:w0001": storedWord(1) }), false],
    ["progress of an added set", learn({ "kurs:wohnung": storedWord(1) }), false],
  ];
  for (const [what, stored, want] of cases) {
    fakeStorage(stored);
    assert.equal((await loadStore()).isFirstStart(["a1-core"]), want, what);
  }
});

test("drills in storage: saved apart, exported when there are any, imported, cleared by a reset", async () => {
  const drills: NonNullable<Backup["drills"]> = { forms: { "verben-test:sein|du": { n: 1, w: 1, d: TODAY, x: 1 } } };
  const { mem } = fakeStorage({ "da1:v2:drills": JSON.stringify(drills) });
  const store = await loadStore();
  assert.deepEqual(store.S.drills, decodeDrills(drills));
  const exp = JSON.parse(JSON.stringify(store.exportData([], new Date(0)))) as Backup;
  assert.deepEqual(exp.drills, drills);
  assert.deepEqual(checkBackup(exp, BUILT.builtinSets), []);
  store.resetProgress();
  assert.deepEqual(store.S.drills, {});
  assert.equal(mem.get("da1:v2:drills"), "{}");
  assert.ok(!("drills" in store.exportData([], new Date(0))), "none: the backup has no drills key");
  store.applyBackup(exp);
  assert.deepEqual(store.S.drills, decodeDrills(drills));
  assert.equal(mem.get("da1:v2:drills"), JSON.stringify(drills));
  store.applyBackup(learnerBackup());
  assert.deepEqual(store.S.drills, {}, "a backup without drills has none");
});

test("skills in storage (DESIGN 24): saved apart, exported when there are any, imported, cleared by a reset", async () => {
  const skills: NonNullable<Backup["skills"]> = {
    articles: { days: { [TODAY]: { n: 2, ok: 1 } }, last: { "kurs-herbst:wohnung": { d: TODAY, t: 5, x: 1 } } },
  };
  const { mem } = fakeStorage({ "da1:v2:skills": JSON.stringify(skills) });
  const store = await loadStore();
  assert.deepEqual(store.S.skills, skills);
  const exp = JSON.parse(JSON.stringify(store.exportData([], new Date(0)))) as Backup;
  assert.deepEqual(exp.skills, skills);
  assert.deepEqual(checkBackup(exp, BUILT.builtinSets), []);
  store.resetProgress();
  assert.deepEqual(store.S.skills, {});
  assert.equal(mem.get("da1:v2:skills"), "{}");
  assert.ok(!("skills" in store.exportData([], new Date(0))), "none: the backup has no skills key");
  store.applyBackup(exp);
  assert.deepEqual(store.S.skills, skills);
  assert.equal(mem.get("da1:v2:skills"), JSON.stringify(skills));
  store.applyBackup(learnerBackup());
  assert.deepEqual(store.S.skills, {}, "a backup without skills has none");
});

test("skills in storage with a topic id or item key the backup check refuses: dropped, so the export imports", async () => {
  const last = { d: TODAY, t: 5, x: 1 };
  fakeStorage({
    "da1:v2:skills": JSON.stringify({
      "BAD TOPIC": { days: {}, last: { "kurs-herbst:wohnung": last } },
      articles: { days: {}, last: { "not a key": last, "kurs-herbst:wohnung": last } },
    }),
  });
  const store = await loadStore();
  assert.deepEqual(store.S.skills, { articles: { days: {}, last: { "kurs-herbst:wohnung": last } } });
  const exp = JSON.parse(JSON.stringify(store.exportData([], new Date(0)))) as Backup;
  assert.deepEqual(checkBackup(exp, BUILT.builtinSets), []);
});

test("the stored parts keep their keys and their JSON (tools/fixtures)", () => {
  const KEYS = ["da1:v2:days", "da1:v2:drills", "da1:v2:learn", "da1:v2:settings"];
  const fx = readFixture("progress-v2.json");
  const stored = fakeKv(fx.localStorage);
  const store = createStore(stored.kv);
  store.save("settings", "learn", "days", "drills");
  assert.deepEqual([...stored.mem.keys()].sort(), KEYS);
  for (const k of ["da1:v2:days", "da1:v2:learn", "da1:v2:settings"])
    assert.equal(stored.mem.get(k), fx.localStorage[k], `${k} byte for byte`);
  assert.equal(stored.mem.get("da1:v2:drills"), "{}");
  assert.equal(
    JSON.stringify(store.exportData(fx.exported.sets, new Date(fx.exported.exported))),
    JSON.stringify(fx.exported),
    "the export, key order included",
  );

  const backup = readFixture("backup-v2.json");
  const empty = fakeKv({});
  createStore(empty.kv).applyBackup(backup);
  const IMPORTED = [...KEYS, "da1:v2:skills", "da1:v2:speak"];
  assert.deepEqual([...empty.writes].sort(), IMPORTED, "an import writes the six parts, once each");
  assert.deepEqual([...empty.mem.keys()].sort(), IMPORTED);
  assert.equal(empty.mem.get("da1:v2:settings"), JSON.stringify(backup.settings));
  assert.equal(empty.mem.get("da1:v2:learn"), JSON.stringify(backup.learn));
  assert.equal(empty.mem.get("da1:v2:days"), JSON.stringify(backup.days));
  assert.equal(empty.mem.get("da1:v2:drills"), "{}");
  assert.equal(empty.mem.get("da1:v2:speak"), JSON.stringify(emptySpeak()), "a backup without speak has none");
  assert.equal(empty.mem.get("da1:v2:skills"), "{}", "a backup without skills has none");

  assert.equal(APP_ID, "deu-trainer");
  assert.equal(FORMAT, 2);
  assert.deepEqual(DEFAULT_SETTINGS, { lang: "ru", sets: {}, autoplay: false, theme: "system" });
});

test("stored settings with the old switch `articles` (DESIGN 20) load without it; loading writes nothing, the next save drops it", () => {
  const raw = '{"lang":"en","sets":{},"articles":false,"autoplay":true,"theme":"dark","forgiveArticle":true}';
  const stored = fakeKv({ "da1:v2:settings": raw });
  const store = createStore(stored.kv);
  assert.deepEqual(store.S.settings, { lang: "en", sets: {}, autoplay: true, theme: "dark", forgiveArticle: true });
  assert.deepEqual(stored.writes, [], "loading writes nothing");
  assert.equal(stored.mem.get("da1:v2:settings"), raw);
  store.save("settings");
  assert.equal(
    stored.mem.get("da1:v2:settings"),
    '{"lang":"en","sets":{},"autoplay":true,"theme":"dark","forgiveArticle":true}',
  );
});

test("storage that fails: the defaults, and saving does not throw", () => {
  const fail = (): never => {
    throw new Error("storage is blocked");
  };
  const blocked: KeyValue = { getItem: fail, setItem: fail, removeItem: fail };
  const store = createStore(blocked);
  assert.deepEqual(store.S, {
    settings: DEFAULT_SETTINGS,
    learn: { tick: 0, last: null, progress: {} },
    days: {},
    drills: {},
    speak: emptySpeak(),
    skills: {},
    ai: { provider: "groq", model: "openai/gpt-oss-120b" },
  });
  store.save("learn");
  store.save("settings", "learn", "days", "drills");

  const broken = createStore(fakeKv({ "da1:v2:learn": "{not json" }).kv);
  assert.deepEqual(broken.S.learn, { tick: 0, last: null, progress: {} });
});

test("stored parts that are not objects are read as empty, like missing ones (null, a number, a list)", () => {
  const empty = { tick: 0, last: null, progress: {} };
  for (const raw of ["null", "7", '"text"', "[]", "true"]) {
    const store = createStore(
      fakeKv({
        "da1:v2:settings": raw,
        "da1:v2:learn": raw,
        "da1:v2:days": raw,
        "da1:v2:drills": raw,
        "da1:v2:speak": raw,
        "da1:v2:skills": raw,
        "da1:v2:ai": raw,
      }).kv,
    );
    assert.deepEqual(
      store.S,
      {
        settings: DEFAULT_SETTINGS,
        learn: empty,
        days: {},
        drills: {},
        speak: emptySpeak(),
        skills: {},
        ai: { provider: "groq", model: "openai/gpt-oss-120b" },
      },
      raw,
    );
    assert.equal(store.isFirstStart(["a1-core"]), true, `${raw}: the first start can be asked`);
  }
  // inside a part: a field or an entry that is no object is empty or left out; the rest is kept
  const store = createStore(
    fakeKv({
      "da1:v2:learn": JSON.stringify({ tick: "x", last: 7, progress: null }),
      "da1:v2:days": JSON.stringify({ [TODAY]: null, "2026-03-26": { ms: 1, ex: 1, ok: 1, new: 0, learned: 0, reviewed: 0 } }),
      "da1:v2:drills": JSON.stringify({ forms: null, articles: { "a1-core:w0007": null } }),
    }).kv,
  );
  assert.deepEqual(store.S.learn, empty);
  assert.deepEqual(Object.keys(store.S.days), ["2026-03-26"]);
  assert.deepEqual(store.S.drills, { articles: {} });
  const progress = createStore(
    fakeKv({ "da1:v2:learn": JSON.stringify({ tick: 3, last: null, progress: { "a1-core:w0001": null, "a1-core:w0002": storedWord(1) } }) }).kv,
  ).S.learn;
  assert.deepEqual(progress, { tick: 3, last: null, progress: { "a1-core:w0002": word(1) } });
});

test("stored settings are checked on load: a value that fails its check is the default, or left out", () => {
  const raw = JSON.stringify({
    lang: ["ru"],
    sets: { "kurs-herbst": "on" },
    theme: 7,
    autoplay: "yes",
    retention: 0.5,
    tr: true,
    forgiveArticle: 1,
    groupsOff: { "kurs-herbst:woche-01": true },
    extra: true,
  });
  const stored = fakeKv({ "da1:v2:settings": raw });
  const store = createStore(stored.kv);
  assert.deepEqual(store.S.settings, {
    lang: "ru",
    sets: {},
    autoplay: false,
    theme: "system",
    tr: true,
    groupsOff: { "kurs-herbst:woche-01": true },
  });
  assert.deepEqual(stored.writes, [], "loading writes nothing");
  // valid settings stay as they are, key order too
  const good = '{"lang":"en","sets":{"a1-core":true},"autoplay":true,"theme":"dark","retention":0.9,"forgiveArticle":false}';
  const kept = fakeKv({ "da1:v2:settings": good });
  createStore(kept.kv).save("settings");
  assert.equal(kept.mem.get("da1:v2:settings"), good);
});

test("no store shares the defaults' `sets`: from storage, without stored settings, or from a backup", () => {
  const cases: Record<string, string>[] = [{}, { "da1:v2:settings": '{"lang":"en"}' }, { "da1:v2:settings": "null" }];
  for (const entries of cases) {
    const store = createStore(fakeKv(entries).kv);
    assert.notEqual(store.S.settings.sets, DEFAULT_SETTINGS.sets);
    store.S.settings.sets["kurs-herbst"] = true;
    assert.deepEqual(DEFAULT_SETTINGS.sets, {}, "the defaults stay empty");
  }
  const store = createStore(fakeKv({}).kv);
  const b = learnerBackup();
  delete b.settings.sets;
  store.applyBackup(b);
  assert.notEqual(store.S.settings.sets, DEFAULT_SETTINGS.sets);
});

test("saving says whether every part was written; an import and a reset too", () => {
  const { kv, mem } = fakeKv({});
  let full = false;
  const quota: KeyValue = {
    getItem: (k) => kv.getItem(k),
    setItem: (k, v) => {
      if (full && k === "da1:v2:learn") throw new Error("QuotaExceededError");
      kv.setItem(k, v);
    },
    removeItem: (k) => kv.removeItem(k),
  };
  const store = createStore(quota);
  assert.equal(store.save("learn", "days"), true);
  full = true;
  store.S.days[TODAY] = { timeMs: 1, exercises: 1, ok: 1, new: 0, learned: 0, reviewed: 0 };
  assert.equal(store.save("learn", "days"), false, "learn failed");
  assert.ok(mem.get("da1:v2:days")!.includes(TODAY), "the parts after the failing one are still written");
  assert.equal(store.save("days"), true);
  assert.equal(store.applyBackup(learnerBackup()), false);
  assert.equal(store.resetProgress(), false);
  full = false;
  assert.equal(store.applyBackup(learnerBackup()), true);
  assert.equal(store.resetProgress(), true);
});

test("reload: a part another copy of the app stored is read again; other keys change nothing", () => {
  const { kv, mem } = fakeKv({ "da1:v2:learn": JSON.stringify({ tick: 1, last: null, progress: {} }) });
  const store = createStore(kv);
  const S = store.S;
  mem.set("da1:v2:learn", JSON.stringify({ tick: 9, last: "a1-core:w0001", progress: { "a1-core:w0001": storedWord(4) } }));
  mem.set("da1:v2:settings", '{"lang":"en"}');
  assert.deepEqual(store.reload("da1:debug:shift"), []);
  assert.deepEqual(store.reload("other"), []);
  assert.equal(S.learn.tick, 1);
  assert.deepEqual(store.reload("da1:v2:learn"), ["learn"]);
  assert.equal(store.S, S, "the same object, its parts replaced");
  assert.equal(S.learn.tick, 9);
  assert.equal(S.settings.lang, "ru", "settings not read: their key did not change");
  mem.set("da1:v2:days", "null");
  assert.deepEqual(
    store.reload(null),
    ["settings", "learn", "days", "drills", "speak", "skills", "ai"],
    "storage cleared: every part",
  );
  assert.equal(S.settings.lang, "en");
  assert.deepEqual(S.days, {});
});

// The type check runs this, the tests never call it: the defaults are read-only, their `sets` too.
export function defaultsAreReadOnly(): void {
  // @ts-expect-error the defaults' sets are shared by every store
  DEFAULT_SETTINGS.sets.x = true;
  // @ts-expect-error the defaults' sets are shared by every store
  DEFAULT_SETTINGS.lang = "en";
}
