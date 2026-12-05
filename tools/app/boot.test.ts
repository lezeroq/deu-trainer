// The start of the app (src/app/app.ts, createApp's boot): the sets from the index and IndexedDB, the first start,
// the built-in sets loading now and 300 ms later, a failed start, the voice. Each test names the app.js function it
// mirrors in brackets; the expected values come from those functions and DESIGN 10.
// Usage: node --import ./tools/ts-register.mjs --test tools/app/boot.test.ts   (or `make test`)
import assert from "node:assert/strict";
import test from "node:test";
import * as SE from "../../src/domain/sets.ts";
import type { AddedSet } from "../../src/domain/types.ts";
import { ago, memory, sample, TODAY, word } from "../test-helpers.ts";
import type { SetFileJson } from "../test-helpers.ts";
import { harness, settle } from "./harness.ts";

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

test("start-up: built-in sets from the index, the added ones after them in the order added; a built-in id wins; an added set that no longer passes keeps its problems (boot)", async () => {
  const broken = { format: 1, id: "kaputt", title: "Kaputt", words: [] };
  const h = await harness({
    added: [
      record(own("zweite", "Zweite"), "zweite", 30),
      record(own("eigene", "Eigene"), "eigene", 10),
      record(sample(), "kurs-herbst", 5), // the id of a built-in set
      record(broken, "kaputt", 20),
    ],
  });
  const src = (id: string) => ({ kind: "file", name: `${id}.json` });
  assert.deepEqual(h.app.debug!.sets(), [
    { id: "kurs-herbst", builtin: true, loaded: true, on: true, problems: undefined, source: null },
    { id: "verben-test", builtin: true, loaded: false, on: false, problems: undefined, source: null },
    { id: "eigene", builtin: false, loaded: true, on: true, problems: null, source: src("eigene") },
    {
      id: "kaputt",
      builtin: false,
      loaded: false,
      on: true,
      problems: SE.checkSet(broken).problems,
      source: src("kaputt"),
    },
    { id: "zweite", builtin: false, loaded: true, on: true, problems: null, source: src("zweite") },
  ]);
  assert.equal(h.value(h.app.shell.state).status, "ready");
  assert.ok(h.app.debug!.order().includes("eigene:bude"));
});

test("first start: no default set on, the window open, nothing stored until it is answered (boot, isFirstStart)", async () => {
  const h = await harness({ storage: {} });
  assert.deepEqual(
    h.app.debug!.sets().map((s) => s.on),
    [false, false],
  );
  assert.deepEqual(h.value(h.app.shell.state).welcome, {
    sets: [{ id: "kurs-herbst", title: sample().title, count: sample().words.length }],
  });
  assert.deepEqual(h.app.debug!.order(), []);
  assert.deepEqual(h.writes, []);
});

test("the enabled built-in sets load at start, the others 300 ms later (boot, loadAllBuiltins)", async () => {
  const h = await harness();
  assert.deepEqual(h.fetched, ["data/sets/index.json", "data/sets/kurs-herbst.json"]);
  assert.equal(h.app.debug!.allLoaded(), false);
  h.timers.advance(299);
  await settle();
  assert.equal(h.fetched.length, 2);
  h.timers.advance(1);
  await settle();
  assert.deepEqual(h.fetched, ["data/sets/index.json", "data/sets/kurs-herbst.json", "data/sets/verben-test.json"]);
  assert.equal(h.app.debug!.allLoaded(), true);
  assert.equal(h.app.debug!.sets()[1]!.loaded, true);
  assert.ok(h.app.debug!.words().some((w) => w.set === "verben-test"));
  assert.ok(!h.app.debug!.order().some((id) => id.startsWith("verben-test:"))); // loaded, still off
});

test("a failing index or enabled set fails the start; a failing other set does not (boot)", async () => {
  const index = await harness({ links: { "data/sets/index.json": { kind: "http", status: 500 } } });
  assert.equal(index.value(index.app.shell.state).status, "failed");
  const offline = { kind: "network", error: new Error("offline") } as const;
  const enabled = await harness({ links: { "data/sets/kurs-herbst.json": offline } });
  assert.equal(enabled.value(enabled.app.shell.state).status, "failed");
  enabled.timers.advance(300);
  await settle();
  assert.equal(enabled.fetched.length, 2); // a failed start schedules no further loads

  const other = await harness({ links: { "data/sets/verben-test.json": offline } });
  assert.equal(other.value(other.app.shell.state).status, "ready");
  other.timers.advance(300);
  await settle();
  assert.equal(other.app.debug!.allLoaded(), true);
  assert.equal(other.app.debug!.sets()[1]!.loaded, false);
  assert.equal(other.value(other.app.shell.state).status, "ready");
});

test("started on another tab, due words keep their day and nothing is written; home wakes them (boot, route, viewHome)", async () => {
  const id = "kurs-herbst:wohnung";
  const learn = { tick: 3, last: null, progress: { [id]: word(5, { iv: 3, due: TODAY, ...memory(ago(3)) }) } };
  const storage = { "da1:v2:settings": '{"sets":{"kurs-herbst":true}}', "da1:v2:learn": JSON.stringify(learn) };
  for (const hash of ["#words", "#settings", "#sets", "#drills"]) {
    const h = await harness({ storage, hash });
    assert.equal(h.value(h.app.shell.state).tab, hash.slice(1));
    assert.equal(h.S.learn.progress[id]!.due, TODAY, hash);
    h.timers.advance(300); // the other sets load and notify
    await settle();
    assert.equal(h.S.learn.progress[id]!.due, TODAY, hash);
    assert.deepEqual(h.writes, [], hash);
    h.app.shell.route("#learn");
    assert.equal(h.S.learn.progress[id]!.due, null, hash);
  }
  // a failed start routes nowhere (boot returns before route), and no word wakes
  const index = { "data/sets/index.json": { kind: "http", status: 500 } } as const;
  const failed = await harness({ storage, hash: "#words", links: index });
  assert.equal(failed.value(failed.app.shell.state).status, "failed");
  assert.equal(failed.value(failed.app.shell.state).tab, "learn");
  assert.equal(failed.S.learn.progress[id]!.due, TODAY);
});

test("without IndexedDB the start goes on with the built-in sets (boot, loadAddedSets)", async () => {
  const h = await harness({ db: false });
  assert.equal(h.value(h.app.shell.state).status, "ready");
  assert.deepEqual(
    h.app.debug!.sets().map((s) => s.id),
    ["kurs-herbst", "verben-test"],
  );
  assert.equal(h.app.debug!.order().length, sample().words.length);
});

test("the voice: found at start, and a change of voices notifies (findVoice, voiceschanged)", async () => {
  const on = await harness();
  assert.equal(on.value(on.app.shell.state).voice, true);
  const h = await harness({ voice: false });
  const seen: boolean[] = [];
  const stop = h.app.shell.state.subscribe((v) => seen.push(v.voice));
  assert.deepEqual(seen, [false]);
  h.voices(true);
  assert.deepEqual(seen, [false, true]);
  h.voices(true); // the voices changed, a German one still there: nothing to show again
  assert.deepEqual(seen, [false, true]);
  h.voices(false);
  assert.deepEqual(seen, [false, true, false]);
  stop();
});
