// Settings, reset, export and import (src/app/settings.ts). The brackets after a test's name tag what it covers; the
// expected values come from DESIGN 10 (the Settings screen, the backup).
// Usage: node --import ./tools/ts-register.mjs --test tools/app/settings.test.ts   (or `make test`)
import assert from "node:assert/strict";
import test from "node:test";
import type { SettingsView } from "../../src/app/settings.ts";
import { TOAST_MS } from "../../src/app/shell.ts";
import { DEFAULT_SETTINGS } from "../../src/data/store.ts";
import { decodeDays, decodeDrills, decodeLearn, encodeDays, encodeDrills, encodeLearn } from "../../src/data/stored.ts";
import * as E from "../../src/domain/engine.ts";
import type { AddedSet, Backup } from "../../src/domain/types.ts";
import { ago, formsSet, sample, storedWord, TODAY, word } from "../test-helpers.ts";
import type { SetFileJson } from "../test-helpers.ts";
import { harness, NOON, settle } from "./harness.ts";
import type { H } from "./harness.ts";

const own = (id: string, title: string): SetFileJson => ({
  format: 1,
  id,
  title,
  words: [{ id: "bude", w: "Bude", ru: "квартира", pos: "noun", a: ["die"] }],
});
const record = (file: SetFileJson | Record<string, unknown>, id: string, added: number): AddedSet => ({
  id,
  file,
  source: { kind: "file", name: `${id}.json` },
  added,
  updated: added,
});
const view = (h: H): SettingsView => h.value(h.app.settings.state);
const toast = (h: H): unknown => h.value(h.app.shell.state).toast;
const stored = (h: H): unknown => JSON.parse(h.kv.get("da1:v2:settings")!);
// Everything a refused command or import must leave as it is.
const snapshot = (h: H): string =>
  JSON.stringify([h.S, [...h.kv], h.writes, [...(h.db ?? [])], h.app.debug!.sets(), h.app.debug!.order()]);
const same = (h: H, fn: () => unknown): void => {
  const before = JSON.stringify([snapshot(h), view(h), toast(h)]);
  void fn();
  assert.equal(JSON.stringify([snapshot(h), view(h), toast(h)]), before);
};

// A backup over the harness's sets: progress on the built-in set and on an added one, which it brings.
function backup(sets: Backup["sets"] = [entry("eigene")]): Backup {
  return {
    app: "deu-trainer",
    format: 2,
    exported: "2026-03-20T08:00:00.000Z",
    settings: { lang: "en", sets: { "kurs-herbst": true }, forgiveArticle: true, theme: "dark", retention: 0.9 },
    learn: {
      tick: 4,
      last: "kurs-herbst:wohnung",
      progress: {
        "kurs-herbst:wohnung": storedWord(2),
        "kurs-herbst:mieten": storedWord(1),
        "eigene:bude": storedWord(3),
      },
    },
    days: { [ago(1)]: { ms: 60000, ex: 3, ok: 2, new: 1, learned: 0, reviewed: 0 } },
    drills: { articles: { "kurs-herbst:wohnung": { n: 2, w: 1, d: ago(1), x: 1 } } },
    sets,
  };
}
function entry(id: string): Backup["sets"][number] {
  return { id, file: own(id, id.toUpperCase()), source: { kind: "url", url: `https://example.org/${id}.json` } };
}

test("settings: the sets that are on, the switches, the target (0.95 when none is chosen), language and theme as stored (viewSettings)", async () => {
  const h = await harness({
    storage: { "da1:v2:settings": '{"sets":{"kurs-herbst":true},"forgiveArticle":true,"lang":"en","theme":"dark"}' },
    added: [record({ format: 1, id: "kaputt", title: "Kaputt", words: [] }, "kaputt", 5)], // on, not loaded
  });
  h.app.shell.route("#settings");
  assert.equal(E.TARGET, 0.95);
  assert.deepEqual(view(h), {
    setsOn: [
      { id: "kurs-herbst", title: sample().title },
      { id: "kaputt", title: "Kaputt" },
    ],
    forgiveArticle: true,
    autoplay: false,
    voice: true,
    retention: 0.95,
    targets: E.TARGETS,
    lang: "en",
    theme: "dark",
    confirmReset: false,
    debug: { shift: 0, today: TODAY },
  });
  h.app.debug!.shiftDays(2);
  assert.deepEqual(view(h).debug, { shift: 2, today: E.addDays(TODAY, 2) });

  const plain = await harness({
    storage: { "da1:v2:settings": '{"sets":{"verben-test":true,"kurs-herbst":false},"retention":0.9}' },
    debug: false,
  });
  plain.app.shell.route("#settings");
  const v = view(plain);
  assert.deepEqual(
    [v.setsOn, v.forgiveArticle, v.retention, v.lang, v.theme, v.debug],
    [[{ id: "verben-test", title: formsSet().title }], false, 0.9, "ru", "system", null],
  );
});

test("the old switch `articles` (DESIGN 20): stored or in a backup, it is not read, and the next save drops it", async () => {
  const h = await harness({
    storage: { "da1:v2:settings": '{"sets":{"kurs-herbst":true},"articles":false,"theme":"dark"}' },
  });
  assert.equal(h.value(h.app.shell.state).status, "ready");
  assert.ok(!("articles" in h.S.settings), "not in the settings the app holds");
  assert.equal(h.kv.get("da1:v2:settings"), '{"sets":{"kurs-herbst":true},"articles":false,"theme":"dark"}', "kept");
  h.app.shell.route("#settings");
  assert.equal(view(h).forgiveArticle, false, "the new switch is off");
  // the article is asked all the same
  h.startOne("kurs-herbst:wohnung", "3", "learn");
  assert.equal(h.value(h.app.run.state)?.ex?.askArticle, true, "a noun on level 3 is asked its article");
  h.app.run.close();
  h.app.shell.route("#settings");
  h.app.settings.setTheme("light");
  assert.deepEqual(stored(h), { ...DEFAULT_SETTINGS, sets: { "kurs-herbst": true }, theme: "light" }, "dropped");

  // a backup of before, with either value: it imports, and the switch is not stored
  for (const articles of [true, false]) {
    const k = await harness({ db: false });
    k.app.shell.route("#settings");
    const b = { ...backup([]), settings: { lang: "en" as const, sets: {}, articles, theme: "dark" as const } };
    await k.app.settings.importBackup(JSON.stringify(b));
    assert.deepEqual(toast(k), { code: "set.import.ok" }, `articles: ${articles}`);
    assert.ok(!("articles" in k.S.settings));
    assert.equal(k.kv.get("da1:v2:settings"), JSON.stringify({ ...DEFAULT_SETTINGS, lang: "en", theme: "dark" }));
    const exported = JSON.parse(k.app.settings.exportFile().json) as Backup;
    assert.ok(!("articles" in exported.settings), "nor exported");
  }
});

test("autoplay shows on only with a German voice (viewSettings)", async () => {
  const h = await harness({ storage: { "da1:v2:settings": '{"sets":{"kurs-herbst":true},"autoplay":true}' } });
  h.app.shell.route("#settings");
  assert.deepEqual([view(h).autoplay, view(h).voice], [true, true]);
  h.voices(false);
  assert.deepEqual([view(h).autoplay, view(h).voice], [false, false]);
  same(h, () => h.app.settings.setAutoplay(false)); // the switch is disabled without a voice (commands are total)
  h.voices(true);
  assert.equal(view(h).autoplay, true);
  h.app.settings.setAutoplay(false);
  assert.deepEqual([view(h).autoplay, h.S.settings.autoplay], [false, false]);
});

test("each setting is stored at once (set-lang, set-theme, set-retention, set-forgive-article, set-autoplay)", async () => {
  const h = await harness();
  h.app.shell.route("#settings");
  const S = { ...DEFAULT_SETTINGS, sets: { "kurs-herbst": true } };
  const steps: [() => void, Record<string, unknown>][] = [
    [() => h.app.settings.setLang("en"), { lang: "en" }],
    [() => h.app.settings.setTheme("dark"), { theme: "dark" }],
    [() => h.app.settings.setRetention(0.9), { retention: 0.9 }],
    [() => h.app.settings.setForgiveArticle(true), { forgiveArticle: true }],
    [() => h.app.settings.setAutoplay(true), { autoplay: true }],
    [() => h.app.settings.setRetention(0.95), { retention: 0.95 }],
  ];
  let want: Record<string, unknown> = S;
  for (const [act, change] of steps) {
    const writes = h.writes.length;
    act();
    want = { ...want, ...change };
    assert.equal(h.kv.get("da1:v2:settings"), JSON.stringify(want), JSON.stringify(change));
    assert.deepEqual(h.writes.slice(writes), ["da1:v2:settings"]);
  }
  assert.deepEqual(
    [view(h).lang, view(h).theme, view(h).retention, view(h).forgiveArticle, view(h).autoplay],
    ["en", "dark", 0.95, true, true],
  );
  // a target that is not offered, and the switches on another screen, change nothing (commands are total)
  same(h, () => h.app.settings.setRetention(0.8));
  h.app.shell.route("#learn");
  same(h, () => h.app.settings.setLang("ru"));
  same(h, () => h.app.settings.setTheme("light"));
  same(h, () => h.app.settings.setRetention(0.93));
  same(h, () => h.app.settings.setForgiveArticle(false));
  same(h, () => h.app.settings.setAutoplay(false));
  same(h, () => h.app.settings.askReset());
});

test("reset asks first; it clears learn, days, drills and skills, and says so; routing closes the question (ask-reset, reset-do, route)", async () => {
  const h = await harness();
  h.S.learn.progress["kurs-herbst:wohnung"] = word(3);
  h.S.learn.tick = 7;
  h.S.days[TODAY] = { timeMs: 1000, exercises: 2, ok: 1, new: 1, learned: 0, reviewed: 0 };
  h.S.drills = { articles: { "kurs-herbst:wohnung": { answers: 1, wrongAnswers: 0, lastDay: TODAY, lastWrong: 0 } } };
  h.S.skills = {
    articles: { days: { [TODAY]: { n: 1, ok: 0 } }, last: { "kurs-herbst:wohnung": { d: TODAY, t: 1, x: 1 } } },
  };
  h.app.shell.route("#settings");
  same(h, () => h.app.settings.reset()); // "yes" shows with the question only
  same(h, () => h.app.settings.cancelReset());
  h.app.settings.askReset();
  assert.equal(view(h).confirmReset, true);
  h.app.settings.askReset(); // the button again closes it
  assert.equal(view(h).confirmReset, false);
  h.app.settings.askReset();
  h.app.settings.cancelReset();
  assert.equal(view(h).confirmReset, false);
  assert.equal(h.S.learn.tick, 7);

  h.app.settings.askReset();
  const writes = h.writes.length;
  h.app.settings.reset();
  assert.deepEqual(h.S.learn, { tick: 0, last: null, progress: {} });
  assert.deepEqual([h.S.days, h.S.drills, h.S.skills], [{}, {}, {}]);
  assert.deepEqual(h.writes.slice(writes), ["da1:v2:learn", "da1:v2:days", "da1:v2:drills", "da1:v2:skills"]);
  assert.deepEqual(
    ["learn", "days", "drills", "skills"].map((k) => h.kv.get(`da1:v2:${k}`)),
    ['{"tick":0,"last":null,"progress":{}}', "{}", "{}", "{}"],
  );
  assert.deepEqual(toast(h), { code: "reset.toast" });
  assert.equal(view(h).confirmReset, false);

  h.app.settings.askReset();
  h.app.shell.route("#learn");
  h.app.shell.route("#settings");
  assert.equal(view(h).confirmReset, false);
});

test("export: named by the shifted day, stamped with real time, with the added sets (export)", async () => {
  const h = await harness({
    added: [
      record(own("eigene", "Eigene"), "eigene", 10),
      record({ format: 1, id: "kaputt", title: "Kaputt", words: [] }, "kaputt", 20), // not loaded: not exported
    ],
  });
  h.app.shell.route("#settings");
  h.app.debug!.shiftDays(3);
  h.clock.real = NOON + 4321;
  const { name, json } = h.app.settings.exportFile();
  assert.equal(name, "deu-trainer-2026-03-30.json");
  const want = {
    app: "deu-trainer",
    format: 2,
    exported: new Date(NOON + 4321).toISOString(),
    settings: h.S.settings,
    learn: encodeLearn(h.S.learn),
    days: encodeDays(h.S.days),
    sets: [{ id: "eigene", file: own("eigene", "Eigene"), source: { kind: "file", name: "eigene.json" } }],
  };
  assert.equal(json, JSON.stringify(want));
  assert.deepEqual(h.app.debug!.exportData(), want, "da1.exportData");
  // the drills are there once there are records
  h.S.drills = { articles: { "kurs-herbst:wohnung": { answers: 1, wrongAnswers: 0, lastDay: TODAY, lastWrong: 0 } } };
  const withDrills = JSON.parse(h.app.settings.exportFile().json) as Backup;
  assert.deepEqual(withDrills.drills, encodeDrills(h.S.drills));
  assert.deepEqual(Object.keys(withDrills), [
    "app",
    "format",
    "exported",
    "settings",
    "learn",
    "days",
    "drills",
    "sets",
  ]);
});

test("import: not JSON, or a failed check, is refused with one toast and changes nothing (importBackup)", async (t) => {
  const warn = t.mock.method(console, "warn", () => {});
  const h = await harness();
  h.app.shell.route("#settings");
  const before = snapshot(h);
  await h.app.settings.importBackup("{ not json");
  assert.deepEqual(toast(h), { code: "set.import.bad" });
  assert.equal(snapshot(h), before);
  const [first] = warn.mock.calls;
  assert.equal(first!.arguments[0], "import rejected:");
  assert.match(first!.arguments[1] as string, /^SyntaxError: /);

  h.timers.advance(TOAST_MS); // the toast is gone before the next import
  assert.equal(toast(h), null);
  const builtin = backup([{ ...entry("kurs-herbst"), file: sample() }]); // a built-in set cannot come with a backup
  await h.app.settings.importBackup(JSON.stringify(builtin));
  assert.deepEqual(toast(h), { code: "set.import.bad" });
  assert.equal(snapshot(h), before);
  assert.deepEqual(warn.mock.calls[1]!.arguments, ["import rejected:", ["sets 1: kurs-herbst is a built-in set"]]);
  await h.app.settings.importBackup("null");
  assert.deepEqual(warn.mock.calls[2]!.arguments, ["import rejected:", ["not a JSON object"]]);
  assert.equal(warn.mock.callCount(), 3);
  assert.equal(snapshot(h), before);
});

test("import: the backup's sets stored with real-time stamps, then its progress; without IndexedDB the progress only (importBackup)", async () => {
  const h = await harness({ added: [record(own("eigene", "Eigene"), "eigene", 10)] });
  h.app.shell.route("#settings");
  h.app.debug!.shiftDays(5); // the stamps are real time all the same
  h.clock.real = NOON + 777;
  const b = backup([entry("eigene"), entry("zweite")]);
  await h.app.settings.importBackup(JSON.stringify(b));
  assert.deepEqual(toast(h), { code: "set.import.sets", n: 2 });
  // a set already there keeps its `added`; both are stamped `updated` now, in real time
  assert.deepEqual(h.db!.get("eigene"), { ...entry("eigene"), added: 10, updated: NOON + 777 });
  assert.deepEqual(h.db!.get("zweite"), { ...entry("zweite"), added: NOON + 777, updated: NOON + 777 });
  const sets = h.app.debug!.sets().map((s) => [s.id, s.loaded, s.on, s.source]);
  assert.deepEqual(sets.slice(2), [
    ["eigene", true, true, entry("eigene").source],
    ["zweite", true, true, entry("zweite").source],
  ]);
  assert.deepEqual(
    h.app.debug!.sets().map((s) => s.id),
    ["kurs-herbst", "verben-test", "eigene", "zweite"],
  );
  // the progress, statistics and drills as they are; the settings over the defaults
  assert.deepEqual(
    [h.S.learn, h.S.days, h.S.drills],
    [decodeLearn(b.learn), decodeDays(b.days), decodeDrills(b.drills!)],
  );
  assert.equal(h.kv.get("da1:v2:settings"), JSON.stringify({ ...DEFAULT_SETTINGS, ...b.settings }));
  assert.equal(h.kv.get("da1:v2:learn"), JSON.stringify(b.learn));
  assert.ok(h.app.debug!.order().includes("eigene:bude"));
  assert.ok(h.app.debug!.order().includes("zweite:bude"), "the words of the new set are in the order");
  assert.equal(view(h).lang, "en");

  // without IndexedDB: the progress, and a note that the sets were not kept
  const none = await harness({ db: false });
  none.app.shell.route("#settings");
  await none.app.settings.importBackup(JSON.stringify(b));
  assert.deepEqual(toast(none), { code: "set.import.noDb" });
  assert.deepEqual(none.S.learn, decodeLearn(b.learn));
  assert.deepEqual(
    none.app.debug!.sets().map((s) => s.id),
    ["kurs-herbst", "verben-test"],
  );
  // a backup without sets
  const plain = await harness({ db: false });
  plain.app.shell.route("#settings");
  await plain.app.settings.importBackup(JSON.stringify({ ...backup([]), drills: undefined }));
  assert.deepEqual(toast(plain), { code: "set.import.ok" });
  assert.deepEqual(plain.S.drills, {}, "a backup without drills clears them");
});

test("import: a put that fails stops before the progress is applied (importBackup)", async () => {
  const h = await harness();
  h.app.shell.route("#settings");
  h.S.learn.progress["kurs-herbst:wohnung"] = word(4);
  h.dbErrors.set("zweite", new Error("The quota has been exceeded."));
  const learn = JSON.stringify(h.S);
  const kv = JSON.stringify([...h.kv]);
  const order = h.app.debug!.order();
  await h.app.settings.importBackup(JSON.stringify(backup([entry("eigene"), entry("zweite")])));
  assert.deepEqual(toast(h), { code: "sets.saveFail", why: "The quota has been exceeded." });
  assert.equal(JSON.stringify(h.S), learn, "S as before");
  assert.equal(JSON.stringify([...h.kv]), kv);
  // a set stored before the failing one stays stored and listed, with its words (the catalog rebuilds)
  assert.deepEqual([...h.db!.keys()], ["eigene"]);
  assert.deepEqual(
    h.app.debug!.sets().map((s) => s.id),
    ["kurs-herbst", "verben-test", "eigene"],
  );
  assert.deepEqual(h.app.debug!.order(), [
    ...order,
    ...h.app
      .debug!.words()
      .filter((w) => w.set === "eigene")
      .map((w) => w.id),
  ]);
  assert.ok(
    h.app.debug!.order().some((id) => id.startsWith("eigene:")),
    "the words of the stored set are there",
  );

  // an error that is no Error is shown as it is
  h.dbErrors.set("dritte", "blocked");
  await h.app.settings.importBackup(JSON.stringify(backup([entry("dritte")])));
  assert.deepEqual(toast(h), { code: "sets.saveFail", why: "blocked" });
  assert.equal(JSON.stringify(h.S), learn);
});

test("import: the first-start window closes and the enabled sets load (importBackup)", async () => {
  const h = await harness({ storage: {} });
  assert.notEqual(h.value(h.app.shell.state).welcome, null);
  assert.deepEqual(h.app.debug!.order(), []);
  const b = backup([]);
  b.settings.sets = { "verben-test": true }; // kurs-herbst: on by default
  b.learn.progress["verben-test:sein"] = storedWord(2);
  h.app.shell.route("#settings");
  await h.app.settings.importBackup(JSON.stringify(b));
  assert.equal(h.value(h.app.shell.state).welcome, null);
  assert.deepEqual(
    h.app.debug!.sets().map((s) => [s.id, s.loaded, s.on]),
    [
      ["kurs-herbst", true, true],
      ["verben-test", true, true],
    ],
  );
  assert.ok(h.fetched.includes("data/sets/verben-test.json"));
  assert.ok(h.app.debug!.order().includes("verben-test:sein"));
  assert.ok(h.app.debug!.order().includes("kurs-herbst:wohnung"));
  assert.deepEqual(toast(h), { code: "set.import.ok" });
});

test("import: a built-in set that fails to load is left for later (importBackup)", async () => {
  const h = await harness({ storage: {}, links: { "data/sets/verben-test.json": { kind: "http", status: 500 } } });
  const b = backup([]);
  b.settings.sets = { "verben-test": true };
  h.app.shell.route("#settings");
  await h.app.settings.importBackup(JSON.stringify(b));
  await settle();
  assert.deepEqual(toast(h), { code: "set.import.ok" });
  assert.deepEqual(h.S.learn, decodeLearn(b.learn));
  assert.deepEqual(
    h.app.debug!.sets().map((s) => [s.id, s.loaded]),
    [
      ["kurs-herbst", true],
      ["verben-test", false],
    ],
  );
});

test("odd stored settings are read as their defaults (each setting through its check)", async () => {
  const h = await harness({
    storage: { "da1:v2:settings": '{"sets":{"kurs-herbst":true},"lang":["ru"],"theme":7,"autoplay":"yes"}' },
  });
  assert.equal(h.value(h.app.shell.state).status, "ready");
  assert.equal(h.value(h.app.shell.state).lang, "ru");
  h.app.shell.route("#settings");
  assert.equal(view(h).lang, "ru");
  assert.equal(view(h).theme, "system");
  assert.equal(view(h).autoplay, false);
  h.app.shell.route("#learn");
  h.app.run.start("learn");
  assert.ok(h.value(h.app.run.state)?.ex, "a learn run starts");
  assert.deepEqual(h.spoken, [], '"yes" is no "on"');
  h.app.run.close();
  h.app.shell.route("#settings");
  h.app.settings.setTheme("dark");
  assert.deepEqual(stored(h), { lang: "ru", sets: { "kurs-herbst": true }, autoplay: false, theme: "dark" });
});

test("an import whose progress cannot be written says so instead of loaded; a reset too (DESIGN 21)", async () => {
  const h = await harness({ db: false });
  h.app.shell.route("#settings");
  h.storage.fail = true;
  await h.app.settings.importBackup(JSON.stringify({ ...backup([]) }));
  assert.deepEqual(toast(h), { code: "save.fail" });
  h.timers.advance(TOAST_MS);
  h.app.settings.askReset();
  h.app.settings.reset();
  assert.deepEqual(toast(h), { code: "save.fail" }, "said again: the learner asked for it");
  h.storage.fail = false;
  await h.app.settings.importBackup(JSON.stringify({ ...backup([]) }));
  assert.deepEqual(toast(h), { code: "set.import.ok" });
});

test("a backup file that breaks off while it is read is no backup; nothing changes (importFile)", async () => {
  const h = await harness();
  h.app.shell.route("#settings");
  const before = snapshot(h);
  await h.app.settings.importFile({
    name: "b.json",
    size: 10,
    text: () => Promise.reject(new Error("NotReadableError")),
  });
  assert.deepEqual(toast(h), { code: "set.import.bad" });
  assert.equal(snapshot(h), before);
  const text = JSON.stringify(backup([]));
  await h.app.settings.importFile({ name: "b.json", size: text.length, text: () => Promise.resolve(text) });
  assert.deepEqual(toast(h), { code: "set.import.ok" });
  assert.deepEqual(h.S.learn, decodeLearn(backup([]).learn));
});
