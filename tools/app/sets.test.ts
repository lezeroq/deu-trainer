// The Sets screen (src/app/sets.ts): the view, switching sets and groups, adding a set from a file or a link (the
// owner's preset links too), resync, delete, what changed and the problems of a bad file. The brackets after a test's
// name tag what it covers; the expected values come from DESIGN 10 (word sets).
// Usage: node --import ./tools/ts-register.mjs --test tools/app/sets.test.ts   (or `make test`)
import assert from "node:assert/strict";
import test from "node:test";
import type { SetsMessage } from "../../src/app/codes.ts";
import type { PickedFile } from "../../src/app/ports.ts";
import type { SetBlock, SetsView } from "../../src/app/sets.ts";
import type { FetchedSet } from "../../src/data/setFiles.ts";
import { encodeDrills } from "../../src/data/stored.ts";
import * as SE from "../../src/domain/sets.ts";
import type { AddedSet, SetSource } from "../../src/domain/types.ts";
import { formsSet, sample, word } from "../test-helpers.ts";
import type { SetFileJson } from "../test-helpers.ts";
import { harness, NOON, settle } from "./harness.ts";
import type { H, HarnessOptions } from "./harness.ts";

const LINK = "https://example.org/eigene.json";
const PRESET = SE.LESSONS_URL;
const PRESET_ID = "artsiom-a1-lessons";
const PRONOUNS = SE.PRONOUNS_URL;
const PRONOUNS_ID = "pronomen";
// The preset blocks the view shows, in this order, with whether Add can be pressed.
const offered = (can: boolean, ...ids: string[]): SetsView["presets"] =>
  ids.map((id) => ({ id, url: id === PRONOUNS_ID ? PRONOUNS : PRESET, can }));
const BASE = "http://127.0.0.1:8789/"; // the harness's page

// An added set as written: three groups, two of the same order (shown by order, then position).
const own = (id = "eigene", title: SetFileJson["title"] = "Eigene", extra: SetFileJson["words"] = []): SetFileJson => ({
  format: 1,
  id,
  title,
  groups: [
    { id: "b", title: "B", order: 2 },
    { id: "a", title: "A", order: 1 },
    { id: "c", title: "C", order: 2 },
  ],
  words: [
    { id: "bude", group: "a", w: "Bude", ru: "квартира", pos: "noun", a: ["die"] },
    { id: "tisch", group: "b", w: "Tisch", ru: "стол", pos: "noun", a: ["der"] },
    { id: "stuhl", group: "c", w: "Stuhl", ru: "стул", pos: "noun", a: ["der"] },
    ...extra,
  ],
});
const record = (file: unknown, id: string, source: SetSource, added: number): AddedSet => ({
  id,
  file,
  source,
  added,
  updated: added,
});
const fromLink = (url: string): SetSource => ({ kind: "url", url });
const fromFile = (name: string): SetSource => ({ kind: "file", name });
const text = (file: unknown): FetchedSet => ({ kind: "text", text: JSON.stringify(file) });
const picked = (file: unknown, name = "eigene.json"): PickedFile => {
  const s = JSON.stringify(file);
  return { name, size: s.length, text: () => Promise.resolve(s) };
};
const checked = (file: unknown) => SE.checkSet(file).set!;

const view = (h: H): SetsView => h.value(h.app.sets.state);
const block = (h: H, id: string): SetBlock | undefined => view(h).blocks.find((b) => b.id === id);
const storedSettings = (h: H) => JSON.parse(h.kv.get("da1:v2:settings")!) as { sets?: unknown; groupsOff?: unknown };
const msg = (h: H): SetsMessage | null => view(h).msg;
// Everything a refused command or a failed store must leave as it is.
const snapshot = (h: H): string =>
  JSON.stringify([h.S, [...h.kv], h.writes, [...(h.db ?? [])], h.app.debug!.sets(), h.app.debug!.order()]);
// A command that cannot be given: nothing changes, not even the screen, and nothing is fetched.
async function same(h: H, fn: () => unknown): Promise<void> {
  const before = JSON.stringify([snapshot(h), h.fetched, view(h)]);
  await fn();
  await settle();
  assert.equal(JSON.stringify([snapshot(h), h.fetched, view(h)]), before);
}
// A file or link that is refused: a message, and nothing stored.
async function unchanged(h: H, fn: () => unknown): Promise<void> {
  const before = snapshot(h);
  await fn();
  assert.equal(snapshot(h), before);
}
async function onSets(o: HarnessOptions = {}): Promise<H> {
  const h = await harness(o);
  h.app.shell.route("#sets");
  return h;
}

test("the screen: each set with its line, source and switch, its groups by order, built-in files' addresses, the actions of an added set; presets not on the device; without IndexedDB adding is off (viewSets, setBlock, presetBlocks)", async () => {
  const learned = word(5, { intervalDays: 3 });
  const h = await onSets({
    storage: {
      "da1:v2:settings": JSON.stringify({ sets: { "kurs-herbst": true }, groupsOff: { "kurs-herbst:woche-02": true } }),
      "da1:v2:learn": JSON.stringify({
        tick: 0,
        last: null,
        progress: {
          "kurs-herbst:wohnung": learned,
          "kurs-herbst:arbeit": word(1),
          "eigene:bude": word(6, { intervalDays: 30 }),
        },
      }),
    },
    added: [
      record(own(), "eigene", fromLink(LINK), 5),
      record({ format: 1, id: "kaputt", title: "Kaputt", words: [] }, "kaputt", fromFile("kaputt.json"), 6),
      record(own("datei", "Datei"), "datei", fromFile(""), 7),
      record(own("hier", "Hier"), "hier", fromLink(`${BASE}sets/hier.json`), 8),
    ],
  });
  const counts = (fresh: number, learning: number, learnedN: number, mastered: number) => ({
    fresh,
    learning,
    learned: learnedN,
    mastered,
    total: fresh + learning + learnedN + mastered,
  });
  const ownGroups = (id: string, on: boolean, c: ReturnType<typeof counts>[]) =>
    [
      ["a", "A", 1],
      ["b", "B", 2],
      ["c", "C", 2],
    ].map(([g, title, order], i) => ({
      key: `${id}:${g}`,
      id: g,
      title,
      order,
      counts: c[i],
      on: true,
      disabled: !on,
    }));
  const added = (resync: boolean) => ({ kind: "added", resync, busy: false, syncing: false, confirmDelete: false });
  const v = view(h);
  assert.deepEqual(v.blocks, [
    {
      id: "kurs-herbst",
      title: sample().title,
      builtin: true,
      on: true,
      disabled: false,
      // every word of the set counts, a group that is off too
      line: { kind: "loaded", counts: counts(5, 1, 1, 0), source: { kind: "builtin" } },
      groups: [
        {
          key: "kurs-herbst:woche-01",
          id: "woche-01",
          title: "Woche 1: Wohnen",
          order: 1,
          counts: counts(3, 0, 1, 0),
          on: true,
          disabled: false,
        },
        {
          key: "kurs-herbst:woche-02",
          id: "woche-02",
          title: "Woche 2: Arbeit",
          order: 2,
          counts: counts(2, 1, 0, 0),
          on: false,
          disabled: false,
        },
      ],
      problems: null,
      actions: { kind: "builtin", url: `${BASE}data/sets/kurs-herbst.json` },
    },
    {
      id: "verben-test",
      title: formsSet().title,
      builtin: true,
      on: false,
      disabled: false,
      line: { kind: "waiting", count: 12 }, // loads 300 ms after the first screen
      groups: [],
      problems: null,
      actions: { kind: "builtin", url: `${BASE}data/sets/verben-test.json` },
    },
    {
      id: "eigene",
      title: "Eigene",
      builtin: false,
      on: true,
      disabled: false,
      line: { kind: "loaded", counts: counts(2, 0, 0, 1), source: { kind: "link", host: "example.org" } },
      groups: ownGroups("eigene", true, [counts(0, 0, 0, 1), counts(1, 0, 0, 0), counts(1, 0, 0, 0)]),
      problems: null,
      actions: added(true),
    },
    {
      id: "kaputt",
      title: "Kaputt",
      builtin: false,
      on: true,
      disabled: true,
      line: { kind: "problems", source: { kind: "file", name: "kaputt.json" } },
      groups: [],
      problems: SE.checkSet({ format: 1, id: "kaputt", title: "Kaputt", words: [] }).problems,
      actions: added(false),
    },
    {
      id: "datei",
      title: "Datei",
      builtin: false,
      on: true,
      disabled: false,
      line: { kind: "loaded", counts: counts(3, 0, 0, 0), source: { kind: "file", name: "?" } },
      groups: ownGroups("datei", true, [counts(1, 0, 0, 0), counts(1, 0, 0, 0), counts(1, 0, 0, 0)]),
      problems: null,
      actions: added(false),
    },
    {
      id: "hier",
      title: "Hier",
      builtin: false,
      on: true,
      disabled: false,
      // a link of the app's own site shows its last two parts
      line: { kind: "loaded", counts: counts(3, 0, 0, 0), source: { kind: "link", host: "sets/hier.json" } },
      groups: ownGroups("hier", true, [counts(1, 0, 0, 0), counts(1, 0, 0, 0), counts(1, 0, 0, 0)]),
      problems: null,
      actions: added(true),
    },
  ]);
  assert.deepEqual(
    [v.presets, v.db, v.busy, v.link, v.msg, v.replace],
    [offered(true, PRESET_ID, PRONOUNS_ID), true, false, "", null, null],
  );

  // the second built-in set loads: its groups show, disabled while the set is off
  h.timers.advance(300);
  await settle();
  const verben = block(h, "verben-test")!;
  assert.deepEqual(verben.line, { kind: "loaded", counts: counts(12, 0, 0, 0), source: { kind: "builtin" } });
  assert.deepEqual(
    verben.groups.map((g) => [g.key, g.on, g.disabled]),
    [["verben-test:verben-1", true, true]],
  );

  // a preset set on the device (from any source) is not offered and is resynced from its link; the other one is
  const p = await onSets({ added: [record(own(PRESET_ID, "Lessons"), PRESET_ID, fromFile("l.json"), 5)] });
  assert.deepEqual(view(p).presets, offered(true, PRONOUNS_ID));
  assert.deepEqual(block(p, PRESET_ID)!.actions, added(true));

  // without IndexedDB: no adding, the preset's Add off
  const n = await onSets({ db: false });
  assert.deepEqual([view(n).db, view(n).presets], [false, offered(false, PRESET_ID, PRONOUNS_ID)]);
});

test("switches: a set (a built-in one loads first), a group; a set with problems and the groups of a set that is off stay (switchSet, switchGroup, change)", async () => {
  const h = await onSets({
    added: [record({ format: 1, id: "kaputt", title: "Kaputt", words: [] }, "kaputt", fromFile("k.json"), 6)],
  });
  await h.app.sets.switchSet("verben-test", true); // not loaded yet: loaded now
  assert.deepEqual(block(h, "verben-test")!.line.kind, "loaded");
  assert.equal(block(h, "verben-test")!.on, true);
  assert.ok(h.app.debug!.order().includes("verben-test:sein"));
  assert.deepEqual(storedSettings(h).sets, { "kurs-herbst": true, "verben-test": true });

  h.app.sets.switchGroup("kurs-herbst:woche-02", false);
  assert.deepEqual(storedSettings(h).groupsOff, { "kurs-herbst:woche-02": true });
  assert.equal(block(h, "kurs-herbst")!.groups[1]!.on, false);
  assert.ok(!h.app.debug!.order().includes("kurs-herbst:arbeit"));
  h.app.sets.switchGroup("kurs-herbst:woche-02", true);
  assert.equal(storedSettings(h).groupsOff, undefined);

  await h.app.sets.switchSet("kurs-herbst", false);
  assert.equal(block(h, "kurs-herbst")!.groups[0]!.disabled, true);
  // what cannot be switched on the screen (commands are total): a disabled switch, a group of a set that is off, an
  // unknown set or group, any switch on another screen
  await same(h, () => h.app.sets.switchSet("kaputt", false));
  await same(h, () => h.app.sets.switchGroup("kurs-herbst:woche-01", false));
  await same(h, () => h.app.sets.switchSet("nichts", true));
  await same(h, () => h.app.sets.switchGroup("verben-test:nichts", false));
  h.app.shell.route("#settings");
  await same(h, () => h.app.sets.switchSet("kurs-herbst", true));
  await same(h, () => h.app.sets.switchGroup("verben-test:verben-1", false));
});

test("adding from a link: past every cache, checked, stored with real-time stamps, reported; the field clears (set-link, fetchSet, storeSet)", async () => {
  const h = await onSets({ links: { [LINK]: text(own()) } });
  h.app.debug!.shiftDays(3); // the ?debug day moves; the stamps stay real
  h.clock.real = NOON + 1234;
  h.app.sets.typeLink(` ${LINK}#oben `);
  assert.equal(view(h).link, ` ${LINK}#oben `);
  await h.app.sets.addLink(` ${LINK}#oben `);
  assert.equal(h.fetched.at(-1), LINK);
  assert.deepEqual(h.db!.get("eigene"), {
    id: "eigene",
    file: own(),
    source: { kind: "url", url: LINK },
    added: h.clock.real,
    updated: h.clock.real,
  });
  assert.deepEqual(msg(h), {
    ok: true,
    code: "sets.added",
    set: { id: "eigene", title: "Eigene" },
    words: 3,
    groups: 3,
  });
  assert.deepEqual([view(h).link, view(h).busy, view(h).replace], ["", false, null]);
  assert.equal(block(h, "eigene")!.line.kind, "loaded");
  assert.ok(h.app.debug!.order().includes("eigene:bude")); // an added set is on
  assert.deepEqual(h.writes, []); // settings untouched: an added set is on by default
});

test("a link that fails: the browser's error text, or HTTP and the status (fetchSet)", async () => {
  const links: Record<string, FetchedSet> = { [LINK]: { kind: "network", error: new TypeError("Failed to fetch") } };
  const h = await onSets({ links });
  await unchanged(h, () => h.app.sets.addLink(LINK));
  assert.deepEqual(msg(h), { ok: false, code: "sets.fetchFail", url: LINK, why: "Failed to fetch" });
  assert.deepEqual([view(h).link, view(h).busy], [LINK, false]); // the field keeps the text
  links[LINK] = { kind: "http", status: 404 };
  await unchanged(h, () => h.app.sets.addLink(LINK));
  assert.deepEqual(msg(h), { ok: false, code: "sets.fetchFail", url: LINK, why: "HTTP 404" });
  links[LINK] = { kind: "network", error: "offline" }; // whatever was thrown, as text
  await h.app.sets.addLink(LINK);
  assert.deepEqual(msg(h), { ok: false, code: "sets.fetchFail", url: LINK, why: "offline" });
});

test("a link text that is no link is refused before any fetch (resolveSetUrl)", async () => {
  const h = await onSets();
  const fetched = h.fetched.length;
  for (const typed of ["ftp://example.org/x.json", "", "   "]) {
    await h.app.sets.addLink(typed);
    assert.deepEqual(msg(h), { ok: false, code: "sets.badLink" });
    assert.equal(view(h).link, typed);
  }
  assert.equal(h.fetched.length, fetched);
  // a relative address is fetched from the app's site; a GitHub page from its raw file
  await h.app.sets.addLink("sets/kurs.json");
  await h.app.sets.addLink("github.com/u/r/blob/main/s.json");
  assert.deepEqual(h.fetched.slice(fetched), [
    `${BASE}sets/kurs.json`,
    "https://raw.githubusercontent.com/u/r/main/s.json",
  ]);
});

test("an id already there: an added set after a confirmation, a built-in one refused; an update of another id refused (receiveSet)", async () => {
  const newer = own("eigene", "Eigene 2", [
    { id: "lampe", group: "a", w: "Lampe", ru: "лампа", pos: "noun", a: ["die"] },
  ]);
  const links: Record<string, FetchedSet> = { [LINK]: text(newer) };
  const h = await onSets({ links, added: [record(own(), "eigene", fromFile("eigene.json"), 5)] });
  const old = h.db!.get("eigene");
  h.clock.real = NOON + 99;

  // adding a set that is there asks first; nothing changes until "Replace"
  await unchanged(h, () => h.app.sets.addLink(LINK));
  assert.deepEqual([view(h).replace, msg(h), view(h).link], ["eigene", null, LINK]);
  h.app.sets.cancel();
  assert.equal(view(h).replace, null);
  await same(h, () => h.app.sets.replace()); // closed: Replace is gone
  await h.app.sets.readFile(picked(newer), null);
  assert.equal(view(h).replace, "eigene");
  assert.deepEqual(h.db!.get("eigene"), old);

  await h.app.sets.replace();
  assert.deepEqual(h.db!.get("eigene"), {
    id: "eigene",
    file: newer,
    source: { kind: "file", name: "eigene.json" },
    added: 5, // kept
    updated: NOON + 99,
  });
  assert.deepEqual(msg(h), {
    ok: true,
    code: "sets.updated",
    set: { id: "eigene", title: "Eigene 2" },
    changes: SE.diffSets(checked(own()), checked(newer)),
  });
  assert.deepEqual(SE.diffSets(checked(own()), checked(newer)), {
    added: 1,
    removed: 0,
    changed: 0,
    groupsAdded: 0,
    groupsRemoved: 0,
    other: true, // the title
    same: false,
  });
  assert.equal(view(h).replace, null);
  assert.equal(block(h, "eigene")!.title, "Eigene 2");
  assert.ok(h.app.debug!.order().includes("eigene:lampe"));

  // a built-in set's id is refused, from a link or a file
  links[LINK] = text(sample());
  await unchanged(h, () => h.app.sets.addLink(LINK));
  assert.deepEqual(msg(h), { ok: false, code: "sets.builtinId", id: "kurs-herbst" });
  await unchanged(h, () => h.app.sets.readFile(picked(sample()), null));
  assert.deepEqual(msg(h), { ok: false, code: "sets.builtinId", id: "kurs-herbst" });

  // the update of one set with the file of another
  await unchanged(h, () => h.app.sets.readFile(picked(own("andere")), "eigene"));
  assert.deepEqual(msg(h), { ok: false, code: "sets.otherId", id: "andere", want: "eigene" });
});

test("resync: a preset fetches its preset link whatever its source, others their link; the report of what changed (set-resync, changesText)", async () => {
  const lessons = own(PRESET_ID, "Lessons");
  const links: Record<string, FetchedSet> = { [PRESET]: text(lessons), [LINK]: text(own()) };
  const h = await onSets({
    links,
    added: [
      record(own(PRESET_ID, "Lessons"), PRESET_ID, fromFile("lessons.json"), 3),
      record(own(), "eigene", fromLink(LINK), 4),
      record(own("datei"), "datei", fromFile("datei.json"), 5),
    ],
  });
  h.clock.real = NOON + 7;
  await h.app.sets.resync(PRESET_ID);
  assert.equal(h.fetched.at(-1), PRESET);
  assert.deepEqual(msg(h), { ok: true, code: "sets.same", set: { id: PRESET_ID, title: "Lessons" } });
  assert.deepEqual(h.db!.get(PRESET_ID), {
    id: PRESET_ID,
    file: lessons,
    source: { kind: "url", url: PRESET }, // it comes from the link now
    added: 3,
    updated: NOON + 7,
  });

  // a changed file: one word changed, one gone, a group added
  const changed = own();
  changed.words = [{ ...changed.words[0]!, ru: "жильё" }, changed.words[1]!];
  changed.groups!.push({ id: "d", title: "D", order: 3 });
  links[LINK] = text(changed);
  await h.app.sets.resync("eigene");
  assert.equal(h.fetched.at(-1), LINK);
  assert.deepEqual(msg(h), {
    ok: true,
    code: "sets.updated",
    set: { id: "eigene", title: "Eigene" },
    changes: { added: 0, removed: 1, changed: 1, groupsAdded: 1, groupsRemoved: 0, other: false, same: false },
  });
  assert.equal(h.db!.get("eigene")!.added, 4);

  // the link now holds another set: refused
  links[LINK] = text(own("andere"));
  await unchanged(h, () => h.app.sets.resync("eigene"));
  assert.deepEqual(msg(h), { ok: false, code: "sets.otherId", id: "andere", want: "eigene" });

  // no Resync for a set from a file, nor for a built-in set (commands are total)
  await same(h, () => h.app.sets.resync("datei"));
  await same(h, () => h.app.sets.resync("kurs-herbst"));
  await same(h, () => h.app.sets.resync("nichts"));
  h.app.shell.route("#learn");
  await same(h, () => h.app.sets.resync("eigene"));
});

test("adding a preset expects its id (preset-add)", async () => {
  const links: Record<string, FetchedSet> = { [PRESET]: text(own("anders")) };
  const h = await onSets({ links });
  await unchanged(h, () => h.app.sets.addPreset(PRESET_ID));
  assert.equal(h.fetched.at(-1), PRESET);
  assert.deepEqual(msg(h), { ok: false, code: "sets.otherId", id: "anders", want: PRESET_ID });

  links[PRESET] = text(own(PRESET_ID, "Lessons"));
  h.clock.real = NOON + 11;
  await h.app.sets.addPreset(PRESET_ID);
  assert.deepEqual(msg(h), {
    ok: true,
    code: "sets.added",
    set: { id: PRESET_ID, title: "Lessons" },
    words: 3,
    groups: 3,
  });
  assert.deepEqual(h.db!.get(PRESET_ID), {
    id: PRESET_ID,
    file: own(PRESET_ID, "Lessons"),
    source: { kind: "url", url: PRESET },
    added: NOON + 11,
    updated: NOON + 11,
  });
  assert.deepEqual(view(h).presets, offered(true, PRONOUNS_ID));

  // the second preset, from its own link
  links[PRONOUNS] = text(own(PRONOUNS_ID, "Pronomen"));
  await h.app.sets.addPreset(PRONOUNS_ID);
  assert.equal(h.fetched.at(-1), PRONOUNS);
  assert.deepEqual(msg(h), {
    ok: true,
    code: "sets.added",
    set: { id: PRONOUNS_ID, title: "Pronomen" },
    words: 3,
    groups: 3,
  });
  assert.deepEqual(h.db!.get(PRONOUNS_ID)!.source, { kind: "url", url: PRONOUNS });
  assert.deepEqual(view(h).presets, []);
  // now on the device, or no preset at all: no Add (commands are total)
  await same(h, () => h.app.sets.addPreset(PRESET_ID));
  await same(h, () => h.app.sets.addPreset(PRONOUNS_ID));
  await same(h, () => h.app.sets.addPreset("eigene"));
});

test("from a file: too big, unreadable, bad, an update of the set (readSetFile)", async () => {
  const h = await onSets({ added: [record(own(), "eigene", fromLink(LINK), 5)] });
  const big: PickedFile = { name: "big.json", size: SE.MAX_BYTES + 1, text: () => assert.fail("not read") };
  await unchanged(h, () => h.app.sets.readFile(big, null));
  assert.deepEqual(msg(h), { ok: false, code: "sets.bad", problems: [{ code: "tooBig", mb: 5 }], errors: [] });

  const gone: PickedFile = { name: "x.json", size: 10, text: () => Promise.reject(new Error("The file is gone")) };
  await unchanged(h, () => h.app.sets.readFile(gone, null));
  assert.deepEqual(msg(h), { ok: false, code: "sets.bad", problems: [], errors: ["The file is gone"] });

  const bad = { format: 1, id: "neu", title: "Neu" };
  await unchanged(h, () => h.app.sets.readFile(picked(bad), null));
  assert.deepEqual(msg(h), {
    ok: false,
    code: "sets.bad",
    problems: SE.parseSet(JSON.stringify(bad)).problems,
    errors: [],
  });
  assert.deepEqual(SE.parseSet(JSON.stringify(bad)).problems, [{ code: "words" }]);
  const notJson: PickedFile = { name: "x.json", size: 3, text: () => Promise.resolve("{no") };
  await h.app.sets.readFile(notJson, null);
  assert.deepEqual(
    (msg(h) as Extract<SetsMessage, { code: "sets.bad" }>).problems.map((p) => p.code),
    ["json"],
  );

  // the update of the set: no question, the file is its source now
  h.clock.real = NOON + 5;
  const newer = own("eigene", "Eigene", [
    { id: "lampe", group: "a", w: "Lampe", ru: "лампа", pos: "noun", a: ["die"] },
  ]);
  await h.app.sets.readFile(picked(newer, "neu.json"), "eigene");
  assert.equal(view(h).replace, null);
  assert.deepEqual(h.db!.get("eigene"), {
    id: "eigene",
    file: newer,
    source: { kind: "file", name: "neu.json" },
    added: 5,
    updated: NOON + 5,
  });
  assert.deepEqual(msg(h), {
    ok: true,
    code: "sets.updated",
    set: { id: "eigene", title: "Eigene" },
    changes: { added: 1, removed: 0, changed: 0, groupsAdded: 0, groupsRemoved: 0, other: false, same: false },
  });
  assert.equal(block(h, "eigene")!.line.kind, "loaded");
  assert.deepEqual(block(h, "eigene")!.line, {
    kind: "loaded",
    counts: { fresh: 4, learning: 0, learned: 0, mastered: 0, total: 4 },
    source: { kind: "file", name: "neu.json" },
  });

  // a new set from a file
  await h.app.sets.readFile(picked(own("zweite", { ru: "Вторая", en: "Second" }), "zweite.json"), null);
  assert.deepEqual(msg(h), {
    ok: true,
    code: "sets.added",
    set: { id: "zweite", title: { ru: "Вторая", en: "Second" } },
    words: 3,
    groups: 3,
  });
  assert.deepEqual(h.db!.get("zweite")!.source, { kind: "file", name: "zweite.json" });
});

test("without IndexedDB nothing is stored (receiveSet)", async () => {
  const h = await onSets({ db: false, links: { [LINK]: text(own()) } });
  await unchanged(h, () => h.app.sets.readFile(picked(own()), null));
  assert.deepEqual(msg(h), { ok: false, code: "sets.noDb" });
  // the file's own problems and a built-in id come first
  await h.app.sets.readFile(picked({ format: 2 }), null);
  assert.equal(msg(h)!.code, "sets.bad");
  await h.app.sets.readFile(picked(sample()), null);
  assert.equal(msg(h)!.code, "sets.builtinId");
  // the field is disabled and Add off: a link is not even fetched (commands are total)
  await same(h, () => h.app.sets.addLink(LINK));
  await same(h, () => h.app.sets.typeLink(LINK));
  await same(h, () => h.app.sets.addPreset(PRESET_ID));
});

test("storing fails: the message with the browser's text, nothing changes (storeSet, deleteSet)", async () => {
  const h = await onSets({
    storage: {
      "da1:v2:settings": JSON.stringify({
        sets: { "kurs-herbst": true, eigene: true },
        groupsOff: { "eigene:a": true },
      }),
      "da1:v2:learn": JSON.stringify({ tick: 0, last: "eigene:bude", progress: { "eigene:bude": word(2) } }),
    },
    added: [record(own(), "eigene", fromLink(LINK), 5)],
    links: { [LINK]: text(own("eigene", "Neu")) },
  });
  h.dbErrors.set("eigene", new Error("QuotaExceededError"));
  h.dbErrors.set("zweite", "blocked"); // whatever was thrown, as text
  await unchanged(h, () => h.app.sets.resync("eigene"));
  assert.deepEqual(msg(h), { ok: false, code: "sets.saveFail", why: "QuotaExceededError" });
  assert.equal(block(h, "eigene")!.title, "Eigene");
  await unchanged(h, () => h.app.sets.readFile(picked(own("zweite")), null));
  assert.deepEqual(msg(h), { ok: false, code: "sets.saveFail", why: "blocked" });
  assert.equal(block(h, "zweite"), undefined);

  h.app.sets.askDelete("eigene");
  await unchanged(h, () => h.app.sets.delete(false));
  assert.deepEqual(msg(h), { ok: false, code: "sets.saveFail", why: "QuotaExceededError" });
  assert.equal(block(h, "eigene")!.actions.kind, "added");
  assert.deepEqual(block(h, "eigene")!.actions, {
    kind: "added",
    resync: true,
    busy: false,
    syncing: false,
    confirmDelete: false,
  });
});

test("delete: asks, keeps the progress or not, drops the set's switches and groups (set-ask-delete, deleteSet)", async () => {
  const progress = { "eigene:bude": word(2), "eigene:tisch": word(1), "kurs-herbst:wohnung": word(1) };
  const start = (groupsOff: Record<string, true>): Promise<H> =>
    onSets({
      storage: {
        "da1:v2:settings": JSON.stringify({ sets: { "kurs-herbst": true, eigene: false, andere: true }, groupsOff }),
        "da1:v2:learn": JSON.stringify({ tick: 3, last: "eigene:bude", progress }),
      },
      added: [record(own(), "eigene", fromLink(LINK), 5), record(own("andere"), "andere", fromFile("a.json"), 6)],
    });
  const h = await start({ "eigene:a": true, "kurs-herbst:woche-02": true, "andere:b": true });

  // the question opens and closes with the same button; a built-in set has none (commands are total)
  await h.app.sets.readFile(picked({ format: 2 }), null); // a message, closed by the question
  h.app.sets.askDelete("eigene");
  assert.deepEqual(
    [block(h, "eigene")!.actions, msg(h)],
    [{ kind: "added", resync: true, busy: false, syncing: false, confirmDelete: true }, null],
  );
  h.app.sets.askDelete("eigene");
  assert.equal((block(h, "eigene")!.actions as { confirmDelete: boolean }).confirmDelete, false);
  await same(h, () => h.app.sets.delete(true)); // no question open
  await same(h, () => h.app.sets.askDelete("kurs-herbst"));
  await same(h, () => h.app.sets.askDelete("nichts"));
  h.app.sets.askDelete("eigene");
  h.app.sets.askDelete("andere"); // another set's question replaces it
  assert.deepEqual(
    view(h).blocks.map((b) => (b.actions as { confirmDelete?: boolean }).confirmDelete),
    [undefined, undefined, false, true],
  );
  h.app.sets.cancel();
  assert.equal((block(h, "andere")!.actions as { confirmDelete: boolean }).confirmDelete, false);
  await same(h, () => h.app.sets.cancel()); // nothing open

  // keep the progress
  h.app.sets.askDelete("eigene");
  const writes = h.writes.length;
  await h.app.sets.delete(true);
  assert.deepEqual(msg(h), { ok: true, code: "sets.deleted" });
  assert.equal(block(h, "eigene"), undefined);
  assert.equal(h.db!.has("eigene"), false);
  assert.deepEqual(h.writes.slice(writes), ["da1:v2:settings"]);
  const stored = storedSettings(h);
  assert.deepEqual(
    [stored.sets, stored.groupsOff],
    [
      { "kurs-herbst": true, andere: true },
      { "kurs-herbst:woche-02": true, "andere:b": true },
    ],
  );
  assert.deepEqual(Object.keys(h.S.learn.progress), Object.keys(progress));
  assert.equal(h.S.learn.last, "eigene:bude");
  assert.ok(!h.app.debug!.order().some((id) => id.startsWith("eigene:")));

  // the progress goes too; the last word was the set's; the set's groups were the only ones off
  const g = await start({ "eigene:a": true });
  g.app.sets.askDelete("eigene");
  const w = g.writes.length;
  await g.app.sets.delete(false);
  assert.deepEqual(g.writes.slice(w), ["da1:v2:settings", "da1:v2:learn", "da1:v2:drills"]);
  assert.equal("groupsOff" in g.S.settings, false);
  assert.deepEqual(g.S.learn.progress, { "kurs-herbst:wohnung": word(1) });
  assert.equal(g.S.learn.last, null);
  assert.equal((JSON.parse(g.kv.get("da1:v2:learn")!) as { last: unknown }).last, null);
  assert.deepEqual(msg(g), { ok: true, code: "sets.deleted" });
  assert.deepEqual(
    g.app.debug!.sets().map((s) => s.id),
    ["kurs-herbst", "verben-test", "andere"],
  );
});

test("busy while a link is fetched; Add and Resync do nothing then (fetchSet)", async () => {
  const h = await onSets({
    links: { [LINK]: text(own()), [PRESET]: text(own(PRESET_ID)) },
    added: [record(own("andere"), "andere", fromLink("https://example.org/andere.json"), 5)],
  });
  await h.app.sets.readFile(picked({ format: 2 }), null); // a message, cleared when the fetch starts
  const adding = h.app.sets.addLink(LINK);
  const v = view(h);
  assert.deepEqual([v.busy, v.msg, v.link], [true, null, LINK]);
  assert.deepEqual(v.presets, offered(false, PRESET_ID, PRONOUNS_ID));
  assert.deepEqual(block(h, "andere")!.actions, {
    kind: "added",
    resync: true,
    busy: true,
    syncing: false,
    confirmDelete: false,
  });
  const fetched = h.fetched.length;
  void h.app.sets.addLink(PRESET);
  void h.app.sets.resync("andere");
  void h.app.sets.addPreset(PRESET_ID);
  assert.equal(h.fetched.length, fetched);
  assert.deepEqual(view(h).link, LINK);
  await adding;
  assert.deepEqual([view(h).busy, msg(h)!.code, view(h).link], [false, "sets.added", ""]);
  assert.equal(view(h).presets[0]!.can, true);
  await h.app.sets.addPreset(PRESET_ID);
  assert.equal(msg(h)!.code, "sets.added");
});

test("routing closes the confirmations, and the message outside Sets (route)", async () => {
  const h = await onSets({
    links: { [LINK]: text(own()) },
    added: [record(own(), "eigene", fromLink(LINK), 5), record(own("andere"), "andere", fromFile("a.json"), 6)],
  });
  await h.app.sets.addLink(LINK);
  assert.equal(view(h).replace, "eigene");
  h.app.shell.route("#sets"); // the same tab again
  assert.equal(view(h).replace, null);
  await same(h, () => h.app.sets.replace());

  await h.app.sets.readFile(picked({ format: 2 }), null);
  h.app.shell.route("#sets");
  assert.equal(msg(h)!.code, "sets.bad"); // the message stays on Sets
  h.app.shell.route("#settings");
  h.app.shell.route("#sets");
  assert.equal(msg(h), null); // and goes on another tab
  h.app.sets.askDelete("andere");
  h.app.shell.route("#settings");
  await same(h, () => h.app.sets.delete(false));
  h.app.shell.route("#sets");
  assert.deepEqual(block(h, "andere")!.actions, {
    kind: "added",
    resync: false,
    busy: false,
    syncing: false,
    confirmDelete: false,
  });

  // a replace question that arrives after the learner left Sets cannot be answered there (commands are total)
  h.app.shell.route("#sets");
  const late = h.app.sets.addLink(LINK);
  h.app.shell.route("#learn");
  await late;
  assert.equal(view(h).replace, "eigene");
  await same(h, () => h.app.sets.replace());
  await same(h, () => h.app.sets.cancel());
  h.app.shell.route("#sets");
  assert.equal(view(h).replace, null); // and routing back closes it

  // the commands of the screen do nothing on another one (commands are total)
  h.app.shell.route("#learn");
  await same(h, () => h.app.sets.addLink(LINK));
  await same(h, () => h.app.sets.typeLink("x"));
  await same(h, () => h.app.sets.askDelete("andere"));
  await same(h, () => h.app.sets.addPreset(PRESET_ID));
});

test("delete with its progress drops the set's drill records too; keeping the progress keeps them (DESIGN 21)", async () => {
  const rec = { answers: 2, wrongAnswers: 1, lastDay: "2026-03-26", lastWrong: 1 as const };
  const drills = {
    articles: { "eigene:bude": rec, "kurs-herbst:wohnung": rec, "eigene-zwei:bude": rec },
    forms: { "eigene:sein|du": rec, "eigene:a|b|er": rec, "kurs-herbst:sein|du": rec },
  };
  const start = (): Promise<H> =>
    onSets({
      storage: {
        "da1:v2:settings": '{"sets":{"kurs-herbst":true}}',
        "da1:v2:drills": JSON.stringify(encodeDrills(drills)),
      },
      added: [record(own(), "eigene", fromLink(LINK), 5)],
    });
  const h = await start();
  h.app.sets.askDelete("eigene");
  await h.app.sets.delete(false);
  const left = {
    articles: { "kurs-herbst:wohnung": rec, "eigene-zwei:bude": rec },
    forms: { "kurs-herbst:sein|du": rec },
  };
  assert.deepEqual(h.S.drills, left);
  assert.equal(h.kv.get("da1:v2:drills"), JSON.stringify(encodeDrills(left)));
  const k = await start();
  k.app.sets.askDelete("eigene");
  await k.app.sets.delete(true);
  assert.deepEqual(k.S.drills, drills);
});

test("delete is refused while that set's Resync runs; another set's Delete is not (DESIGN 21)", async () => {
  const h = await onSets({
    links: { [LINK]: text(own()) },
    added: [record(own(), "eigene", fromLink(LINK), 5), record(own("andere"), "andere", fromFile("a.json"), 6)],
  });
  h.app.sets.askDelete("eigene"); // the question is open when the Resync starts
  const syncing = h.app.sets.resync("eigene");
  assert.equal((block(h, "eigene")!.actions as { syncing: boolean }).syncing, true, "its Delete is disabled");
  assert.equal((block(h, "andere")!.actions as { syncing: boolean }).syncing, false);
  await h.app.sets.delete(false);
  assert.ok(block(h, "eigene"), "not deleted");
  assert.ok(h.db!.has("eigene"));
  h.app.sets.askDelete("eigene");
  assert.equal(
    (block(h, "eigene")!.actions as { confirmDelete: boolean }).confirmDelete,
    true,
    "the question as it was",
  );
  await syncing;
  assert.deepEqual(msg(h), { ok: true, code: "sets.same", set: { id: "eigene", title: "Eigene" } });
  assert.equal((block(h, "eigene")!.actions as { syncing: boolean }).syncing, false);
  h.app.sets.askDelete("eigene");
  await h.app.sets.delete(false);
  assert.equal(block(h, "eigene"), undefined, "deleted once the Resync has ended");
  await settle();
  assert.equal(block(h, "eigene"), undefined, "and it stays deleted");
});

test("a set link whose Content-Length is above 5 MB is refused before the download", async () => {
  const h = await onSets({ links: { [LINK]: { kind: "tooBig" } } });
  await unchanged(h, () => h.app.sets.addLink(LINK));
  assert.deepEqual(msg(h), { ok: false, code: "sets.bad", problems: [{ code: "tooBig", mb: 5 }], errors: [] });
  assert.equal(view(h).busy, false);
});

test("added sets that cannot be read at the start: a toast, and no preset to add in that visit (DESIGN 21)", async () => {
  const h = await onSets({ dbRead: false });
  assert.deepEqual(h.value(h.app.shell.state).toast, { code: "sets.readFail" });
  assert.deepEqual(view(h).presets, []);
  assert.equal(view(h).db, true, "adding a set from a file or a link still works");
  const fine = await onSets();
  assert.equal(fine.value(fine.app.shell.state).toast, null);
  assert.deepEqual(
    view(fine).presets.map((p) => p.id),
    [PRESET_ID, PRONOUNS_ID],
  );
});
