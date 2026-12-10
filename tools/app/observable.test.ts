// The change signal and its views (src/app/observable.ts, Decision 2 of the phase-4 plan): a view computes only
// while it has subscribers, at once and after each change, and is a Svelte store; the harness checks that every
// command ends with the signal.
// Usage: node --import ./tools/ts-register.mjs --test tools/app/observable.test.ts   (or `make test`)
import assert from "node:assert/strict";
import test from "node:test";
import { get } from "svelte/store";
import { createHub } from "../../src/app/observable.ts";
import { word } from "../test-helpers.ts";
import { harness } from "./harness.ts";

const WOHNUNG = "kurs-herbst:wohnung";

test("a view gives its value at once and after each change, only while subscribed", () => {
  const hub = createHub(() => {});
  let computed = 0;
  const seen: number[] = [];
  const view = hub.view(() => ++computed);
  assert.equal(computed, 0);
  const stop = view.subscribe((v) => seen.push(v));
  assert.deepEqual(seen, [1]);
  hub.changed();
  assert.deepEqual(seen, [1, 2]);
  stop();
  hub.changed();
  assert.equal(computed, 2);
  assert.deepEqual(seen, [1, 2]);
});

test("a view is a Svelte store", () => {
  const hub = createHub(() => {});
  assert.equal(get(hub.view(() => 7)), 7);
});

test("changed() runs the hook before it notifies", () => {
  const calls: string[] = [];
  const hub = createHub(() => calls.push("before"));
  hub.view(() => 0).subscribe(() => calls.push("run"));
  calls.length = 0; // the call at subscribe
  hub.changed();
  assert.deepEqual(calls, ["before", "run"]);
});

test("one compute per changed() for all subscribers of a view", () => {
  const hub = createHub(() => {});
  let computed = 0;
  const view = hub.view(() => ++computed);
  const a: number[] = [];
  const b: number[] = [];
  view.subscribe((v) => a.push(v));
  view.subscribe((v) => b.push(v));
  assert.equal(computed, 2); // once for each new subscriber
  hub.changed();
  assert.equal(computed, 3);
  assert.deepEqual(a, [1, 3]);
  assert.deepEqual(b, [2, 3]);
});

test("a subscription removed during a round is not called in it", () => {
  const hub = createHub(() => {});
  let n = 0;
  const view = hub.view(() => n);
  const b: number[] = [];
  let stopB = (): void => {};
  view.subscribe((v) => {
    if (v === 1) stopB();
  });
  stopB = view.subscribe((v) => b.push(v));
  n = 1;
  hub.changed();
  assert.deepEqual(b, [0]);
});

test("a changed() from a subscriber leaves every subscriber on the latest value, in order", () => {
  const calls: string[] = [];
  const hub = createHub(() => calls.push("before"));
  let state = 0;
  const view = hub.view(() => state);
  const seen: string[] = [];
  view.subscribe((v) => {
    seen.push(`a${v}`);
    if (v === 1) {
      state = 2;
      hub.changed();
    }
  });
  view.subscribe((v) => seen.push(`b${v}`));
  seen.length = 0;
  state = 1;
  hub.changed();
  assert.deepEqual(seen, ["a1", "b1", "a2", "b2"]);
  assert.deepEqual(calls, ["before", "before"]);
});

test("a subscribe whose compute throws leaves no subscription behind", () => {
  const hub = createHub(() => {});
  let fail = true;
  let computed = 0;
  const view = hub.view(() => {
    computed++;
    if (fail) throw new Error("boom");
    return 1;
  });
  const seen: number[] = [];
  assert.throws(() => view.subscribe((v) => seen.push(v)), /boom/);
  fail = false;
  hub.changed();
  assert.equal(computed, 1);
  assert.deepEqual(seen, []);
});

test("the harness holds every command to the change signal: a screen changed without it fails the test that reads it", async () => {
  const h = await harness();
  h.app.shell.route("#words");
  h.app.words.open(WOHNUNG);
  assert.equal(h.value(h.app.words.state).card!.relearn, false);
  // what a command that forgot hub.changed() leaves: the state changed, the screen as it was
  h.S.learn.progress[WOHNUNG] = word(2);
  assert.throws(() => h.value(h.app.words.state), /a view changed without the change signal/);
  // with the signal (any command), or taken as it is, it reads
  h.sync();
  assert.equal(h.value(h.app.words.state).card!.relearn, true);
  h.S.learn.progress[WOHNUNG] = word(3);
  h.app.words.close();
  assert.equal(h.value(h.app.words.state).card, null);
});
