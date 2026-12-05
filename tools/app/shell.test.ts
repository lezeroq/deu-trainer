// The shell (src/app/shell.ts): tabs and routing, the toast, the first-start window, and the due words woken when
// home or the statistics show (Decision 9). Each test names the app.js function it mirrors in brackets; the expected
// values come from those functions and DESIGN.
// Usage: node --import ./tools/ts-register.mjs --test tools/app/shell.test.ts   (or `make test`)
import assert from "node:assert/strict";
import test from "node:test";
import type { Toast } from "../../src/app/codes.ts";
import type { AppState } from "../../src/app/context.ts";
import { createToaster, TOAST_ACTION_MS, TOAST_MS } from "../../src/app/shell.ts";
import * as E from "../../src/domain/engine.ts";
import type { Settings } from "../../src/domain/types.ts";
import { ago, formsSet, memory, sample, TODAY, word } from "../test-helpers.ts";
import { harness, NOON, queueTimers } from "./harness.ts";

test('route: a known tab, else learn, from "#tab" or "tab" (route)', async () => {
  const h = await harness();
  const tab = () => h.value(h.app.shell.state).tab;
  assert.equal(tab(), "learn");
  for (const t of ["learn", "words", "stats", "settings", "sets", "drills"] as const) {
    h.app.shell.route("#" + t);
    assert.equal(tab(), t);
    h.app.shell.route("learn");
    h.app.shell.route(t);
    assert.equal(tab(), t);
  }
  for (const hash of ["", "#", "#nope", "home", "#Words"]) {
    h.app.shell.route("#stats");
    h.app.shell.route(hash);
    assert.equal(tab(), "learn", hash);
  }
  h.app.shell.go("words"); // A.go routes at once (Decision 7)
  assert.equal(tab(), "words");
});

test("shiftDays moves today and the queue, not real time (da1.shiftDays)", async () => {
  const h = await harness();
  const id = h.app.debug!.order()[0]!;
  const tomorrow = E.addDays(TODAY, 1);
  h.S.learn.progress[id] = word(5, { iv: 3, due: tomorrow, ...memory(ago(2)) });
  h.app.shell.route("#learn");
  assert.equal(h.S.learn.progress[id].due, tomorrow);
  h.app.debug!.shiftDays(1);
  assert.equal(h.app.debug!.today(), tomorrow);
  assert.equal(h.S.learn.progress[id].due, null); // woken on home
  assert.equal(h.clock.real, NOON);
  assert.equal(h.clock.shifted, NOON + 864e5);
});

test("a toast lasts 2.4 s, one with an action 6 s; a new one replaces it and its timer (toast, hideToast)", async () => {
  assert.equal(TOAST_MS, 2400);
  assert.equal(TOAST_ACTION_MS, 6000);
  // through the app: a default set that fails to load at "switch on" (switchSet's toast)
  const h = await harness({ storage: {}, links: { "data/sets/kurs-herbst.json": { kind: "http", status: 404 } } });
  const seen: (Toast | null)[] = [];
  const stop = h.app.shell.state.subscribe((v) => seen.push(v.toast));
  await h.app.shell.welcomeOn();
  assert.deepEqual(h.value(h.app.shell.state).toast, { code: "error.load" });
  h.timers.advance(TOAST_MS - 1);
  assert.deepEqual(h.value(h.app.shell.state).toast, { code: "error.load" });
  h.timers.advance(1);
  assert.equal(h.value(h.app.shell.state).toast, null);
  assert.equal(seen.at(-1), null); // the timer's end is shown
  stop();

  // the toast itself; a toast with a button names it in `undo`: the toast of "I know this"
  const k = await harness();
  k.app.run.startOne(k.app.debug!.order()[0]!, "1", "learn");
  k.app.run.knowNow();
  const action = k.value(k.app.shell.state).toast!;
  assert.equal(action.undo, "known");
  const timers = queueTimers();
  const state: AppState = {
    status: "ready",
    tab: "learn",
    welcome: false,
    toast: null,
    update: false,
    voice: true,
    run: null,
    hints: new Set(),
    undo: null,
    lastSentence: new Map(),
    calSel: null,
    wordId: null,
    words: { filter: "all", term: "", limit: 300 },
    peek: null,
    confirm: null,
    sets: { msg: null, confirm: null, link: "", busy: false },
  };
  let changed = 0;
  const t = createToaster({ state, timers, changed: () => changed++ });
  const plain: Toast = { code: "error.load" };
  t.toast(action);
  timers.advance(TOAST_MS);
  assert.equal(state.toast, action);
  timers.advance(TOAST_ACTION_MS - TOAST_MS);
  assert.equal(state.toast, null);
  assert.equal(changed, 1);
  t.toast(action);
  timers.advance(5000);
  t.toast(plain); // replaces it, and the action's timer with its own
  timers.advance(1000); // the action's 6 s are over
  assert.equal(state.toast, plain);
  timers.advance(TOAST_MS - 1000);
  assert.equal(state.toast, null);
  t.toast(plain);
  t.hide(); // hideToast stops the timer: a later toast is not cut short by it
  assert.equal(state.toast, null);
  timers.advance(1000);
  t.toast(action);
  timers.advance(TOAST_MS);
  assert.equal(state.toast, action);
});

test("welcome: switching on turns on every default built-in set and loads it; closing stores it off (welcome-on, welcome-close)", async () => {
  const builtins = [
    { file: sample(), default: true },
    { file: formsSet(), default: true },
  ];
  const on = await harness({ storage: {}, builtins });
  assert.deepEqual(on.fetched, ["data/sets/index.json"]);
  assert.ok(on.value(on.app.shell.state).welcome);
  await on.app.shell.welcomeOn();
  assert.equal(on.value(on.app.shell.state).welcome, null);
  assert.deepEqual(on.S.settings.sets, { "kurs-herbst": true, "verben-test": true });
  assert.deepEqual(on.fetched.slice(1), ["data/sets/kurs-herbst.json", "data/sets/verben-test.json"]);
  assert.equal(on.app.debug!.order().length, sample().words.length + formsSet().words.length);
  assert.deepEqual((JSON.parse(on.kv.get("da1:v2:settings")!) as Settings).sets, {
    "kurs-herbst": true,
    "verben-test": true,
  });

  const off = await harness({ storage: {} });
  off.app.shell.welcomeClose();
  assert.equal(off.value(off.app.shell.state).welcome, null);
  assert.deepEqual(off.writes, ["da1:v2:settings"]);
  assert.deepEqual((JSON.parse(off.kv.get("da1:v2:settings")!) as Settings).sets, { "kurs-herbst": false });
  assert.deepEqual(off.app.debug!.order(), []);
});

test("showing home or the statistics wakes due words; another tab does not; nothing is saved (viewHome, viewStats)", async () => {
  const h = await harness();
  const id = h.app.debug!.order()[0]!;
  const due = () => word(5, { iv: 3, due: TODAY, ...memory(ago(3)) });
  for (const [hash, woken] of [
    ["#words", false],
    ["#settings", false],
    ["#sets", false],
    ["#drills", false],
    ["#learn", true],
    ["#stats", true],
  ] as const) {
    h.S.learn.progress[id] = due();
    h.app.shell.route(hash);
    assert.equal(h.S.learn.progress[id].due, woken ? null : TODAY, hash);
  }
  assert.ok(!h.writes.includes("da1:v2:learn"));
});
