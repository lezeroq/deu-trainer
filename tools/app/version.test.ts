// The version asked of the server (DESIGN 19, src/app/shell.ts): the hash read out of js/version.js, the checks at
// the start and on every return to the foreground, the banner and About's "<own> → <server>", the About button's
// answers and the taking of a new version (a waiting service worker, else the full update, refused without the
// server). The port is the harness's stand-in: what the server answers, and the calls the app makes.
// Usage: node --import ./tools/ts-register.mjs --test tools/app/version.test.ts   (or `make test`)
import assert from "node:assert/strict";
import test from "node:test";
import { INSTALL_WAIT_MS, versionOf } from "../../src/app/shell.ts";
import { harness, OWN_VERSION, settle, versionJs } from "./harness.ts";
import type { H } from "./harness.ts";

const NEW = "9f8e7d6c5b";

const view = (h: H) => {
  const v = h.value(h.app.shell.state);
  return { update: v.update, server: v.server, checking: v.checking, toast: v.toast };
};
const quiet = { update: false, server: null, checking: false, toast: null };

test("versionOf: the hash of js/version.js; null without one or for anything else", () => {
  assert.equal(versionOf('export const VERSION = "0a1b2c3d4e";\n'), "0a1b2c3d4e");
  assert.equal(versionOf(versionJs(OWN_VERSION)), OWN_VERSION);
  assert.equal(versionOf('export const VERSION="abc-2";'), "abc-2"); // the e2e test's next version
  assert.equal(versionOf('export const VERSION = "";\n'), null);
  assert.equal(versionOf("export const VERSION = undefined;\n"), null);
  assert.equal(versionOf('export const NOT_VERSION = "0a1b2c3d4e";'), null);
  assert.equal(versionOf('export const VERSION = "<script>";'), null);
  for (const garbage of ["", "not found", "<!doctype html><title>Error</title>", "{}", "\u0000\u0001"])
    assert.equal(versionOf(garbage), null, JSON.stringify(garbage));
});

test("the start asks the server once: a newer version shows the banner and About's arrow; the same or none, nothing", async () => {
  const none = await harness();
  await settle();
  assert.equal(none.updates.server.asked, 1);
  assert.deepEqual(view(none), quiet);

  const same = await harness({ server: versionJs(OWN_VERSION) });
  await settle();
  assert.equal(same.updates.server.asked, 1);
  assert.deepEqual(view(same), quiet);

  const garbage = await harness({ server: "<!doctype html>" });
  await settle();
  assert.deepEqual(view(garbage), quiet);

  const newer = await harness({ server: versionJs(NEW) });
  await settle();
  assert.equal(newer.updates.server.asked, 1);
  assert.deepEqual(view(newer), { ...quiet, update: true, server: NEW });
  assert.deepEqual(newer.updates.calls, []); // asking takes nothing
});

test("a failed start asks the server too: a newer version may start where this one cannot", async () => {
  const h = await harness({
    server: versionJs(NEW),
    links: { "data/sets/index.json": { kind: "http", status: 500 } },
  });
  await settle();
  assert.equal(h.value(h.app.shell.state).status, "failed");
  assert.equal(h.value(h.app.shell.state).update, true);
});

test("every return to the foreground asks the server, a run open or not; hiding asks nothing", async () => {
  const h = await harness();
  await settle();
  h.app.shell.visibility(false);
  assert.equal(h.updates.server.asked, 1);
  h.app.shell.visibility(true);
  h.app.shell.visibility(true);
  await settle();
  assert.equal(h.updates.server.asked, 3); // each time, not once an hour
  assert.deepEqual(view(h), quiet);

  h.app.run.start("learn");
  h.updates.server.text = versionJs(NEW); // deployed while the app was away
  h.app.shell.visibility(true);
  await settle();
  assert.equal(h.updates.server.asked, 4);
  assert.deepEqual(view(h), { ...quiet, update: true, server: NEW });

  // the server has no answer: what was found stays
  h.updates.server.text = null;
  h.app.shell.visibility(true);
  await settle();
  assert.deepEqual(view(h), { ...quiet, update: true, server: NEW });
  // the server is back at the app's own version: the banner and the arrow go
  h.updates.server.text = versionJs(OWN_VERSION);
  h.app.shell.visibility(true);
  await settle();
  assert.deepEqual(view(h), quiet);
});

test("the same version again keeps the banner of a waiting service worker", async () => {
  const h = await harness({ server: versionJs(NEW) });
  await settle();
  h.updates.waiting = true;
  h.app.shell.updateReady();
  h.updates.server.text = versionJs(OWN_VERSION);
  h.app.shell.visibility(true);
  await settle();
  assert.deepEqual(view(h), { ...quiet, update: true });
});

test("the About button: the same version says so, no answer says so; nothing is taken", async () => {
  const h = await harness({ server: versionJs(OWN_VERSION) });
  await settle();
  await h.app.shell.checkUpdate();
  assert.equal(h.updates.server.asked, 2);
  assert.deepEqual(view(h), { ...quiet, toast: { code: "update.latest" } });

  for (const text of [null, "", "<!doctype html>"]) {
    h.updates.server.text = text;
    await h.app.shell.checkUpdate();
    assert.deepEqual(view(h), { ...quiet, toast: { code: "update.offline" } }, JSON.stringify(text));
  }
  assert.deepEqual(h.updates.calls, []);
});

test("the About button with a newer version takes it: a waiting service worker, else the full update", async () => {
  // a waiting service worker takes over
  const waiting = await harness();
  await settle();
  waiting.updates.waiting = true;
  waiting.updates.server.text = versionJs(NEW);
  await waiting.app.shell.checkUpdate();
  assert.deepEqual(waiting.updates.calls, ["apply"]);
  assert.equal(view(waiting).checking, true); // the page reloads: the button stays disabled

  // none waits: the server answers, so the caches and the worker go and the page reloads
  const full = await harness();
  await settle();
  full.updates.server.text = versionJs(NEW);
  await full.app.shell.checkUpdate();
  assert.deepEqual(full.updates.calls, ["reachable", "reinstall"]);
  assert.deepEqual(view(full), { ...quiet, update: true, server: NEW, checking: true });

  // the version file came, but the page does not: refused with a toast, nothing changes
  const down = await harness();
  await settle();
  down.updates.server.text = versionJs(NEW);
  down.updates.server.up = false;
  await down.app.shell.checkUpdate();
  assert.deepEqual(down.updates.calls, ["reachable"]);
  assert.deepEqual(view(down), { ...quiet, update: true, server: NEW, toast: { code: "update.offline" } });
});

test("the banner's button: the waiting service worker, else the full update, refused without the server", async () => {
  const waiting = await harness({ server: versionJs(NEW) });
  await settle();
  waiting.updates.waiting = true;
  await waiting.app.shell.applyUpdate();
  assert.deepEqual(waiting.updates.calls, ["apply"]);

  const down = await harness({ server: versionJs(NEW) });
  await settle();
  down.updates.server.up = false;
  await down.app.shell.applyUpdate();
  assert.deepEqual(down.updates.calls, ["reachable"]);
  assert.deepEqual(view(down), { ...quiet, update: true, server: NEW, toast: { code: "update.offline" } });
  down.updates.server.up = true; // back online: the next tap takes it
  await down.app.shell.applyUpdate();
  assert.deepEqual(down.updates.calls, ["reachable", "reachable", "reinstall"]);
  assert.equal(view(down).checking, true);
  await down.app.shell.applyUpdate(); // a second tap while the page reloads does nothing
  assert.deepEqual(down.updates.calls, ["reachable", "reachable", "reinstall"]);
});

test("the banner's button is not there in a run: nothing is taken until it is closed", async () => {
  const h = await harness({ server: versionJs(NEW) });
  await settle();
  h.updates.waiting = true;
  h.app.run.start("learn");
  await h.app.shell.applyUpdate();
  assert.deepEqual(h.updates.calls, []);
  assert.deepEqual(view(h), { ...quiet, update: true, server: NEW }); // the new version is not forgotten
  h.app.run.close();
  await h.app.shell.applyUpdate();
  assert.deepEqual(h.updates.calls, ["apply"]);
});

test("the banner tapped while the new service worker installs: it waits for it, then the normal update; the full update only when none installs in time", async () => {
  const deferred = () => {
    let done!: (ok: boolean) => void;
    const p = new Promise<boolean>((resolve) => (done = resolve));
    return { p, done };
  };
  // installed within the wait: the waiting worker takes over, no full update
  const ok = await harness({ server: versionJs(NEW) });
  await settle();
  const install = deferred();
  ok.updates.installing = install.p;
  const tap = ok.app.shell.applyUpdate();
  await settle();
  assert.deepEqual(ok.updates.calls, []);
  assert.equal(view(ok).checking, true); // the About button is disabled while it waits
  ok.timers.advance(INSTALL_WAIT_MS - 1);
  install.done(true);
  await tap;
  assert.deepEqual(ok.updates.calls, ["apply"]);
  assert.equal(view(ok).checking, true); // the page reloads

  // the About button takes the same way
  const about = await harness();
  await settle();
  about.updates.server.text = versionJs(NEW);
  about.updates.installing = Promise.resolve(true);
  await about.app.shell.checkUpdate();
  assert.deepEqual(about.updates.calls, ["apply"]);

  // the worker fails to install: the full update at once
  const failed = await harness({ server: versionJs(NEW) });
  await settle();
  failed.updates.installing = Promise.resolve(false);
  await failed.app.shell.applyUpdate();
  assert.deepEqual(failed.updates.calls, ["reachable", "reinstall"]);

  // it never ends: the full update after INSTALL_WAIT_MS
  const stuck = await harness({ server: versionJs(NEW) });
  await settle();
  stuck.updates.installing = deferred().p;
  const late = stuck.app.shell.applyUpdate();
  await settle();
  stuck.timers.advance(INSTALL_WAIT_MS - 1);
  await settle();
  assert.deepEqual(stuck.updates.calls, []);
  stuck.timers.advance(1);
  await late;
  assert.deepEqual(stuck.updates.calls, ["reachable", "reinstall"]);
});

test("the About button is disabled while its check runs: a second tap and the banner do nothing", async () => {
  const h = await harness();
  await settle();
  let answer!: () => void;
  h.updates.server.hold = new Promise((resolve) => (answer = resolve));
  h.updates.server.text = versionJs(OWN_VERSION);
  const first = h.app.shell.checkUpdate();
  assert.equal(view(h).checking, true);
  await h.app.shell.checkUpdate();
  h.app.shell.updateReady();
  await h.app.shell.applyUpdate();
  assert.equal(h.updates.server.asked, 2); // the start's and the first tap's
  assert.deepEqual(h.updates.calls, []);
  answer();
  await first;
  assert.deepEqual(view(h), { ...quiet, update: true, toast: { code: "update.latest" } });
  h.updates.server.hold = null;
  await h.app.shell.checkUpdate(); // free again
  assert.equal(h.updates.server.asked, 3);
});
