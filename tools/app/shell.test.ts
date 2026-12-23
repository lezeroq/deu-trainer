// The shell (src/app/shell.ts): tabs and routing, the toast, the first-start window, and the due words woken when home
// or the statistics show (DESIGN 21.1). The brackets after a test's name tag what it covers; the expected values come
// from DESIGN.
// Usage: node --import ./tools/ts-register.mjs --test tools/app/shell.test.ts   (or `make test`)
import assert from "node:assert/strict";
import test from "node:test";
import { keysStart } from "../../src/app/ai.ts";
import type { Toast } from "../../src/app/codes.ts";
import type { AppState } from "../../src/app/context.ts";
import { createToaster, TOAST_ACTION_MS, TOAST_MS } from "../../src/app/shell.ts";
import { speakStart } from "../../src/app/speak.ts";
import { encodeLearn } from "../../src/data/stored.ts";
import * as E from "../../src/domain/engine.ts";
import type { Settings } from "../../src/domain/types.ts";
import { ago, formsSet, memory, sample, TODAY, word } from "../test-helpers.ts";
import { harness, NOON, queueTimers, settle } from "./harness.ts";
import type { H } from "./harness.ts";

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
  h.app.shell.go("words"); // A.go routes at once
  assert.equal(tab(), "words");
});

test("shiftDays moves today and the queue, not real time (da1.shiftDays)", async () => {
  const h = await harness();
  const id = h.app.debug!.order()[0]!;
  const tomorrow = E.addDays(TODAY, 1);
  h.S.learn.progress[id] = word(5, { intervalDays: 3, due: tomorrow, ...memory(ago(2)) });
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
  k.startOne(k.app.debug!.order()[0]!, "1", "learn");
  k.app.run.knowNow();
  const action = k.value(k.app.shell.state).toast!;
  assert.equal(action.undo, "known");
  const timers = queueTimers();
  const state: AppState = {
    status: "ready",
    hidden: false,
    tab: "learn",
    welcome: false,
    toast: null,
    toastUndo: null,
    update: false,
    server: null,
    checking: false,
    voice: true,
    run: null,
    hints: new Set(),
    undo: null,
    lastSentence: new Map(),
    lastBlanks: new Map(),
    calSel: null,
    wordId: null,
    words: { filter: "all", term: "", limit: 300 },
    peek: null,
    confirm: null,
    sets: { msg: null, confirm: null, link: "", busy: false, syncing: null, unread: false },
    speak: speakStart(),
    aiTest: null,
    aiKeys: keysStart(),
    aiLogErrors: false,
  };
  let changed = 0;
  const t = createToaster({ state, timers, changed: () => changed++ });
  const plain: Toast = { code: "error.load" };
  t.toast(action);
  assert.equal(state.toastUndo, "known");
  timers.advance(TOAST_MS);
  assert.equal(state.toast, action);
  timers.advance(TOAST_ACTION_MS - TOAST_MS);
  assert.equal(state.toast, null);
  assert.equal(changed, 1);
  // hidden, the toast has no button: its undo is gone with it (DESIGN 21)
  assert.equal(state.toastUndo, null);
  t.toast(action);
  t.hide();
  assert.equal(state.toastUndo, null);
  t.toast(action);
  timers.advance(5000);
  t.toast(plain); // replaces it, and the action's timer with its own
  assert.equal(state.toastUndo, null); // and its markup: no button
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

test("welcome: without the window, or during a run, its buttons do nothing (commands are total; render's ui.welcome && !ui.run)", async () => {
  // What the window's buttons must leave as they are when the window is not drawn.
  const same = async (h: H, fn: () => unknown): Promise<void> => {
    const look = (): string => JSON.stringify([h.S, h.writes, h.fetched, h.value(h.app.shell.state)]);
    const before = look();
    await fn();
    await settle();
    assert.equal(look(), before);
  };
  // answered: the window is gone
  const answered = await harness({ storage: {} });
  answered.app.shell.welcomeClose();
  await same(answered, () => answered.app.shell.welcomeOn());
  await same(answered, () => answered.app.shell.welcomeClose());
  // never open: a device that has chosen its sets
  const chosen = await harness();
  await same(chosen, () => chosen.app.shell.welcomeOn());
  await same(chosen, () => chosen.app.shell.welcomeClose());
  // open, under a run (the debug button's try on a word of a set still off): no window is drawn
  const h = await harness({ storage: {} });
  h.timers.advance(300);
  await settle();
  h.startOne("kurs-herbst:wohnung", "1");
  assert.equal(h.value(h.app.shell.state).focus, true);
  assert.ok(h.value(h.app.shell.state).welcome);
  await same(h, () => h.app.shell.welcomeOn());
  await same(h, () => h.app.shell.welcomeClose());
  h.app.run.close();
  h.app.shell.welcomeClose(); // after the run the window is there again
  assert.equal(h.value(h.app.shell.state).welcome, null);
});

test("speak: a word heading's or an example sentence's button speaks its text, nothing without a voice; nothing else changes (speak)", async () => {
  const h = await harness();
  const seen: unknown[] = [];
  const stop = h.app.shell.state.subscribe((v) => seen.push(v));
  const before = JSON.stringify([h.S, h.writes]);
  h.app.shell.speak("die Wohnung");
  h.app.shell.speak("Ich suche eine Wohnung.");
  assert.deepEqual(h.spoken, ["die Wohnung", "Ich suche eine Wohnung."]);
  assert.equal(seen.length, 1); // speaking draws nothing
  assert.equal(JSON.stringify([h.S, h.writes]), before);
  stop();
  const mute = await harness({ voice: false });
  mute.app.shell.speak("die Wohnung");
  assert.deepEqual(mute.spoken, []);
});

test("routing to home or the statistics wakes due words and saves that; another tab does not (viewHome, viewStats)", async () => {
  const h = await harness();
  const id = h.app.debug!.order()[0]!;
  const due = () => word(5, { intervalDays: 3, due: TODAY, ...memory(ago(3)) });
  for (const [hash, woken] of [
    ["#words", false],
    ["#settings", false],
    ["#sets", false],
    ["#drills", false],
    ["#learn", true],
    ["#stats", true],
  ] as const) {
    h.S.learn.progress[id] = due();
    h.writes.length = 0;
    h.app.shell.route(hash);
    assert.equal(h.S.learn.progress[id].due, woken ? null : TODAY, hash);
    assert.deepEqual(h.writes, woken ? ["da1:v2:learn"] : [], `${hash}: saved with the waking`);
  }
  assert.equal(h.kv.get("da1:v2:learn"), JSON.stringify(encodeLearn(h.S.learn)));
});

test("a change signal that is no command (the toast's end) wakes nothing (the views only read)", async () => {
  const h = await harness();
  const id = h.app.debug!.order()[0]!;
  h.app.shell.route("#settings");
  h.app.settings.askReset();
  h.app.settings.reset(); // a toast
  h.app.shell.route("#learn");
  h.S.learn.progress[id] = word(5, { intervalDays: 3, due: TODAY, ...memory(ago(3)) });
  h.writes.length = 0;
  h.timers.advance(5000); // the toast ends: a change signal
  assert.equal(h.value(h.app.shell.state).toast, null);
  assert.equal(h.S.learn.progress[id].due, TODAY, "not woken");
  assert.deepEqual(h.writes, []);
  h.app.shell.visibility(true); // the page shown again: a command that shows home
  assert.equal(h.S.learn.progress[id].due, null);
  assert.deepEqual(h.writes, ["da1:v2:learn"]);
});

test("first start: a setting changed under the window does not end it; nothing of the default set is stored (DESIGN 10.6, 21)", async () => {
  const h = await harness({ storage: {} });
  h.app.shell.route("#settings"); // the page under the window (reached with the keyboard)
  h.app.settings.setLang("en");
  assert.deepEqual(JSON.parse(h.kv.get("da1:v2:settings")!), {
    lang: "en",
    sets: {},
    autoplay: false,
    theme: "system",
  });
  assert.deepEqual(h.S.settings.sets, {});
  assert.ok(h.value(h.app.shell.state).welcome, "the window stays");
  const next = await harness({ storage: Object.fromEntries(h.kv) });
  assert.ok(next.value(next.app.shell.state).welcome, "the next start has it again");
  assert.deepEqual(next.app.debug!.order(), []);
});

test("another copy of the app stores progress: this one takes it and never writes its older parts over it (DESIGN 21)", async () => {
  const h = await harness();
  const other = { tick: 9, last: "kurs-herbst:wohnung", progress: { "kurs-herbst:wohnung": word(4) } };
  h.storage.other("da1:v2:learn", JSON.stringify(other));
  assert.deepEqual(h.S.learn, other);
  assert.equal(h.value(h.app.shell.state).toast, null, "no run: no toast");
  h.writes.length = 0;
  h.app.shell.visibility(false); // this copy changed nothing: it writes nothing
  assert.deepEqual(h.writes, []);
  assert.equal(h.kv.get("da1:v2:learn"), JSON.stringify(other));
  // a key of another app or of ?debug changes nothing
  const before = JSON.stringify(h.S);
  h.storage.other("da1:debug:shift", "2");
  h.storage.other("other", "x");
  assert.equal(JSON.stringify(h.S), before);
});

test("a save that failed here is not tried again: another copy's newer progress stays (DESIGN 21)", async () => {
  const h = await harness();
  h.app.run.start("learn");
  h.storage.fail = true;
  h.app.run.cardNext(); // an answer: learn and days are not stored
  h.app.run.close();
  h.storage.fail = false;
  const learn = JSON.stringify({ tick: 9, last: null, progress: { "kurs-herbst:wohnung": word(4) } });
  const days = '{"2026-01-01":{"ms":5000,"ex":7,"ok":7,"new":0,"learned":0,"reviewed":0}}';
  h.kv.set("da1:v2:learn", learn); // both are stored before this copy gets the first event
  h.kv.set("da1:v2:days", days);
  h.writes.length = 0;
  h.app.shell.storageChanged("da1:v2:learn");
  h.app.shell.storageChanged("da1:v2:days");
  h.app.shell.visibility(false);
  h.app.shell.visibility(true);
  assert.deepEqual(h.writes, []);
  assert.deepEqual([h.kv.get("da1:v2:learn"), h.kv.get("da1:v2:days")], [learn, days]);
});

test("another copy stores progress during a run: the run ends and goes home with a toast; the undo is gone (DESIGN 21)", async () => {
  const h = await harness();
  h.app.shell.route("#words");
  h.app.words.open("kurs-herbst:wohnung");
  h.app.words.markKnown("kurs-herbst:wohnung"); // an undo on offer
  h.startOne("kurs-herbst:mieten", "1", "learn");
  assert.ok(h.value(h.app.run.state));
  h.storage.other("da1:v2:days", "{}");
  assert.equal(h.value(h.app.run.state), null);
  const shell = h.value(h.app.shell.state);
  assert.deepEqual([shell.tab, shell.focus, shell.toast], ["learn", false, { code: "sync.elsewhere" }]);
  const learn = JSON.stringify(h.S.learn);
  h.app.words.undoKnown();
  assert.equal(JSON.stringify(h.S.learn), learn, "the undo of the older state is gone");
});

test("another copy answers the first-start window: it closes here, and its sets load (DESIGN 21)", async () => {
  const h = await harness({ storage: {} });
  assert.ok(h.value(h.app.shell.state).welcome);
  h.storage.other("da1:v2:settings", '{"sets":{"kurs-herbst":true}}');
  assert.equal(h.value(h.app.shell.state).welcome, null);
  await settle();
  assert.ok(h.app.debug!.order().includes("kurs-herbst:wohnung"));
});
