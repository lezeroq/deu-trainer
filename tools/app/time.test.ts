// Time tracking (src/app/time.ts) and the return to the foreground (src/app/shell.ts's visibility): the active time
// of the day, the saves on hiding the page, the service worker's update check and the update banner. Each test names
// the app.js function it mirrors in brackets; the expected values come from those functions and DESIGN.
// Usage: node --import ./tools/ts-register.mjs --test tools/app/time.test.ts   (or `make test`)
import assert from "node:assert/strict";
import test from "node:test";
import { UPDATE_EVERY } from "../../src/app/shell.ts";
import { ago, memory, TODAY, word } from "../test-helpers.ts";
import { harness, NOON } from "./harness.ts";
import type { H } from "./harness.ts";

const SEC = 1000;

// How often the shell's views are notified from now on; `stop` ends the count.
function notifications(h: H): { count: () => number; stop: () => void } {
  let n = -1; // the call at subscribe is no notification
  const stop = h.app.shell.state.subscribe(() => n++);
  return { count: () => n, stop };
}

test("an interaction adds the active gap to today; the days are saved with time added, at most every 10 s (interacted)", async () => {
  const h = await harness();
  h.writes.length = 0;
  const seen = notifications(h);
  const at = (s: number) => {
    h.clock.shifted = NOON + s * SEC; // the shiftable clock; real time stands still
    h.app.time.interacted();
  };
  at(0); // no interaction before: no time, nothing to save
  assert.equal(h.S.days[TODAY]?.ms ?? 0, 0);
  assert.deepEqual(h.writes, []);
  at(5); // 5 s after the last one: counted, and the first save
  assert.equal(h.S.days[TODAY]!.ms, 5 * SEC);
  assert.deepEqual(h.writes, ["da1:v2:days"]);
  at(9); // counted, not saved (4 s since the last save)
  assert.equal(h.S.days[TODAY]!.ms, 9 * SEC);
  assert.deepEqual(h.writes, ["da1:v2:days"]);
  at(70); // a pause over a minute: not counted; the 4 s before it are saved now
  assert.equal(h.S.days[TODAY]!.ms, 9 * SEC);
  assert.deepEqual(h.writes, ["da1:v2:days", "da1:v2:days"]);
  at(75); // counted, not saved (5 s since the last save)
  assert.equal(h.S.days[TODAY]!.ms, 14 * SEC);
  assert.deepEqual(h.writes, ["da1:v2:days", "da1:v2:days"]);
  assert.equal((JSON.parse(h.kv.get("da1:v2:days")!) as Record<string, { ms: number }>)[TODAY]!.ms, 9 * SEC);
  assert.equal(seen.count(), 0); // an interaction draws nothing
  seen.stop();
});

test("hiding the page saves the time not saved yet and starts a new gap; with nothing changed it writes nothing (visibilitychange)", async () => {
  const h = await harness();
  const at = (s: number) => {
    h.clock.shifted = NOON + s * SEC;
    h.app.time.interacted();
  };
  at(0);
  at(5); // saved
  at(8); // not saved yet
  assert.equal(h.S.days[TODAY]!.ms, 8 * SEC);
  h.writes.length = 0;
  const seen = notifications(h);
  h.app.shell.visibility(false);
  assert.deepEqual(h.writes, ["da1:v2:days"], "the days; learn was saved with every change");
  assert.equal(h.kv.get("da1:v2:days"), JSON.stringify(h.S.days));
  assert.equal(seen.count(), 0); // hiding draws nothing
  seen.stop();
  at(13); // back 5 s later: the time away is not counted
  assert.equal(h.S.days[TODAY]!.ms, 8 * SEC);
  h.writes.length = 0;
  h.app.shell.visibility(false);
  assert.deepEqual(h.writes, [], "nothing changed since: nothing is written (DESIGN 21: two open copies)");
  at(15);
  at(17);
  assert.equal(h.S.days[TODAY]!.ms, 10 * SEC);
});

test("back in the foreground the service worker is asked each time; the counted check at most once an hour of real time (visibilitychange, checkForUpdate)", async () => {
  assert.equal(UPDATE_EVERY, 3_600_000);
  const h = await harness();
  const da1 = h.app.debug!;
  h.updates.registered = true;
  h.app.shell.visibility(true); // the first listener asks; the counted check: not an hour since the app was made
  assert.deepEqual(h.updates.calls, ["update"]);
  assert.equal(da1.updateChecks(), 0);
  h.clock.real = NOON + UPDATE_EVERY - 1;
  h.app.shell.visibility(true);
  assert.deepEqual(h.updates.calls, ["update", "update"]);
  assert.equal(da1.updateChecks(), 0);
  h.clock.real = NOON + UPDATE_EVERY; // an hour: the counted check asks too
  h.app.shell.visibility(true);
  assert.deepEqual(h.updates.calls, ["update", "update", "update", "update"]);
  assert.equal(da1.updateChecks(), 1);
  h.app.shell.visibility(true); // at once after: only the first listener
  assert.equal(h.updates.calls.length, 5);
  assert.equal(da1.updateChecks(), 1);
  da1.shiftDays(3); // the shifted clock moving days changes nothing
  h.app.shell.visibility(true);
  assert.equal(h.updates.calls.length, 6);
  assert.equal(da1.updateChecks(), 1);
  assert.equal(da1.updateChecks(UPDATE_EVERY), 1); // moves the last check an hour back
  h.app.shell.visibility(true);
  assert.deepEqual(h.updates.calls.slice(6), ["update", "update"]);
  assert.equal(da1.updateChecks(), 2);
  assert.ok(h.updates.calls.every((c) => c === "update"));

  // no service worker registered: no call, no count
  const none = await harness();
  none.clock.real = NOON + 2 * UPDATE_EVERY;
  none.app.shell.visibility(true);
  assert.deepEqual(none.updates.calls, []);
  assert.equal(none.app.debug!.updateChecks(), 0);
});

test("back in the foreground the views are notified unless a run is open (visibilitychange)", async () => {
  const h = await harness();
  const id = h.app.debug!.order()[0]!;
  const seen = notifications(h);
  h.S.learn.progress[id] = word(5, { iv: 3, due: TODAY, ...memory(ago(3)) });
  h.app.shell.visibility(true);
  assert.equal(seen.count(), 1);
  assert.equal(h.S.learn.progress[id].due, null); // home is drawn again: due words wake (viewHome)
  h.app.shell.route("#words");
  h.app.shell.visibility(true);
  assert.equal(seen.count(), 3);
  // a run is open: nothing is drawn again (app.js: `if (!ui.run) render()`), so nothing wakes either
  h.app.shell.route("#learn");
  h.app.run.start("learn");
  const n = seen.count();
  h.S.learn.progress[id] = word(5, { iv: 3, due: TODAY, ...memory(ago(3)) });
  h.app.shell.visibility(true);
  assert.equal(seen.count(), n);
  assert.equal(h.S.learn.progress[id].due, TODAY);
  seen.stop();
});

test("an update ready shows the banner; applying it asks the service worker (showUpdate, update-reload)", async () => {
  const h = await harness();
  h.updates.registered = true;
  const seen = notifications(h);
  void h.app.shell.applyUpdate(); // no banner, no button: nothing happens
  assert.deepEqual(h.updates.calls, []);
  assert.equal(h.value(h.app.shell.state).update, false);
  h.updates.waiting = true; // the service worker found a new version waiting
  h.app.shell.updateReady();
  assert.equal(h.value(h.app.shell.state).update, true);
  assert.equal(seen.count(), 1);
  void h.app.shell.applyUpdate();
  assert.deepEqual(h.updates.calls, ["apply"]);
  assert.equal(seen.count(), 1); // update-reload draws nothing: the page reloads
  seen.stop();
});
