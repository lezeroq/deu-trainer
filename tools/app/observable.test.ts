// The change signal and its views (src/app/observable.ts, Decision 2 of the phase-4 plan): a view computes only
// while it has subscribers, at once and after each change, and is a Svelte store.
// Usage: node --import ./tools/ts-register.mjs --test tools/app/observable.test.ts   (or `make test`)
import assert from "node:assert/strict";
import test from "node:test";
import { get } from "svelte/store";
import { createHub } from "../../src/app/observable.ts";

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
