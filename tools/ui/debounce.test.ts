// The search's debounce (src/ui/actions/debounce.ts, Decision 12 of the phase-5 plan): app.js's searchTimer, with
// a flush that Words calls before any other command, so a search still waiting is sent first.
// Usage: node --import ./tools/ts-register.mjs --test tools/ui/debounce.test.ts   (or `make test`)
import assert from "node:assert/strict";
import test, { mock } from "node:test";
import { SEARCH_MS, debounce } from "../../src/ui/actions/debounce.ts";

const setup = () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  const sent: string[] = [];
  return { sent, d: debounce<string>(SEARCH_MS, (v) => sent.push(v)) };
};

test("a call waits 150 ms; a new call starts the wait again", (t) => {
  t.after(() => mock.timers.reset());
  const { sent, d } = setup();
  assert.equal(SEARCH_MS, 150);
  d.call("s");
  mock.timers.tick(149);
  assert.deepEqual(sent, []);
  d.call("se");
  mock.timers.tick(149);
  assert.deepEqual(sent, [], "the second call waits again");
  mock.timers.tick(1);
  assert.deepEqual(sent, ["se"], "only the last value is sent");
  mock.timers.tick(1000);
  assert.deepEqual(sent, ["se"], "once");
});

test("flush sends a waiting value at once, and then nothing", (t) => {
  t.after(() => mock.timers.reset());
  const { sent, d } = setup();
  d.call("sehens");
  d.flush();
  assert.deepEqual(sent, ["sehens"]);
  mock.timers.tick(1000);
  d.flush();
  assert.deepEqual(sent, ["sehens"]);
});

test("flush with nothing waiting does nothing", (t) => {
  t.after(() => mock.timers.reset());
  const { sent, d } = setup();
  d.flush();
  d.call("x");
  mock.timers.tick(150);
  d.flush();
  assert.deepEqual(sent, ["x"]);
});

test("cancel drops the waiting value", (t) => {
  t.after(() => mock.timers.reset());
  const { sent, d } = setup();
  d.call("x");
  d.cancel();
  mock.timers.tick(1000);
  d.flush();
  assert.deepEqual(sent, []);
});
