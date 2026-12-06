// The ?debug clock (src/platform/clock.ts) over a stand-in key-value store: real time without ?debug, shifted by
// the stored days with it, and a shift is stored; a store that throws gives no shift and a shift that is not kept.
// Usage: node --import ./tools/ts-register.mjs --test tools/platform/clock.test.ts   (or `make test`)
import assert from "node:assert/strict";
import test from "node:test";
import type { Clock, DebugShift } from "../../src/app/ports.ts";
import type { KeyValue } from "../../src/data/ports.ts";
import { debugClock, SHIFT_KEY } from "../../src/platform/clock.ts";
import { fakeKv } from "../test-helpers.ts";

// A key-value store on a Map.
function mapKv(mem: Map<string, string>): KeyValue {
  return {
    getItem: (key) => mem.get(key) ?? null,
    setItem: (key, value) => void mem.set(key, value),
    removeItem: (key) => void mem.delete(key),
  };
}

test("the clock: real time without ?debug; with it shifted by the stored days, and a shift is stored", () => {
  const realNow = () => 1e12;
  assert.equal(SHIFT_KEY, "da1:debug:shift");

  const off = debugClock(mapKv(new Map([["da1:debug:shift", "3"]])), false, realNow);
  assert.equal(off.now(), 1e12);
  assert.equal(off.shiftDays(), 0);

  const mem = new Map([["da1:debug:shift", "3"]]);
  const on = debugClock(mapKv(mem), true, realNow);
  assert.equal(on.shiftDays(), 3);
  assert.equal(on.now(), 1e12 + 3 * 864e5);
  on.shift(2);
  assert.equal(on.shiftDays(), 5);
  assert.equal(on.now(), 1e12 + 5 * 864e5);
  assert.equal(mem.get("da1:debug:shift"), "5");

  const broken: KeyValue = {
    getItem: () => {
      throw new Error("storage disabled");
    },
    setItem: () => {
      throw new Error("storage disabled");
    },
    removeItem: () => {
      throw new Error("storage disabled");
    },
  };
  const failing = debugClock(broken, true, realNow);
  assert.equal(failing.shiftDays(), 0);
  assert.equal(failing.now(), 1e12);
  failing.shift(1);
  assert.equal(failing.shiftDays(), 1);
});

test("the clock reads Date.now at every call, not when it is made", () => {
  const clock = debugClock(fakeKv({}).kv, false);
  const dateNow = Date.now;
  try {
    Date.now = () => 5;
    assert.equal(clock.now(), 5);
  } finally {
    Date.now = dateNow;
  }
});

test("the clock is the app's Clock and DebugShift", () => {
  const { kv } = fakeKv({ "da1:debug:shift": "2" });
  const c: Clock & DebugShift = debugClock(kv, true);
  assert.equal(c.shiftDays(), 2);
});
