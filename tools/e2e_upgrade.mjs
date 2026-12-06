// The upgrade gate (Decision 3 of the phase-7 plan): a phone that runs the installed app of one build updates to
// another build at the same address, as the owner's phone does after a deploy.
// Usage: node --import ./tools/ts-register.mjs tools/e2e_upgrade.mjs <from-web> <to-web> <out> <port>
//   (or `make upgrade WEB=<dir>`: from main's build, `make main-app`, to the build in <dir>)
// One test server at http://127.0.0.1:<port>/ serves <from-web> as the host serves it (serveFile), then, at the
// deploy, <to-web> at the same URLs. Two fresh profiles (cases), each with the app of <from-web> installed (its
// service worker in control, its one cache), the stored progress of tools/fixtures/progress-v2.json and the owner's
// lessons set added through Sets' link field (sets/artsiom-a1-lessons.json, which both builds must have):
// - open: the app stays open across the deploy; the foreground check (as tools/e2e.mjs triggers it) finds the new
//   version, the banner shows, its button reloads the page.
// - cold: the app is closed at the deploy and opened anew (a tap on the home-screen icon): the old service worker
//   serves the old page, whose browser-made update check shows the banner (if headless Chrome makes none within
//   15 s, one visibilitychange, which a phone sends when the app comes to the front, and the check says so); it is
//   left without a tap, and the app opened again shows the banner at once (the waiting version), which is tapped.
// After the reload, in both cases: the new page runs (its module script /js/index-…, no js/app.js, da1.level, the
// home screen under a controller), exactly one cache is left (da1-<to>), every `da1:` key of localStorage is byte for
// byte as before the deploy and the added set is listed (the Sets screen and da1.sets()), Settings shows the new
// version and the app starts offline (the page offline and the server unreachable). A console error, a page error,
// an HTTP answer ≥ 400 or a failed request (offline excluded) is a problem. Every page has the frozen clock, the
// seeded random and the time zone of tools/e2e.mjs (E2E_NOW, E2E_SEED, E2E_TZ), so the stored progress does not move
// between the snapshot and the check.
// Screenshots <case>-banner.png and <case>-after.png in <out>. Exit 1 on any problem, failed check or crash, and at
// once when both builds have the same version ("nothing to upgrade").
import puppeteer from "puppeteer-core";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { preparePage, serveFile, watch } from "./e2e_lib.mjs";

const [fromArg, toArg, OUT, portArg] = process.argv.slice(2);
if (!fromArg || !toArg || !OUT || !portArg) {
  console.log("usage: tools/e2e_upgrade.mjs <from-web> <to-web> <out> <port>");
  process.exit(1);
}
const FROM = path.resolve(fromArg);
const TO = path.resolve(toArg);
const PORT = +portArg;
const CHROME = process.env.CHROME || "/usr/bin/google-chrome";
const NOW = Date.parse(process.env.E2E_NOW || "2026-11-28T10:00:00+01:00");
const SEED = +(process.env.E2E_SEED || 1);
const TZ = process.env.E2E_TZ || "Europe/Berlin";
if (Number.isNaN(NOW) || !Number.isInteger(SEED)) throw new Error("E2E_NOW must be a date-time, E2E_SEED an integer");

const versionOf = (web) =>
  /VERSION = "([^"]+)"/.exec(fs.readFileSync(path.join(web, "deu-trainer/js/version.js"), "utf8"))[1];
const V_FROM = versionOf(FROM);
const V_TO = versionOf(TO);
const LAST = `upgrade: ${V_FROM} → ${V_TO}`;
if (V_FROM === V_TO) {
  console.log(`${LAST}: nothing to upgrade (both builds are version ${V_FROM})`);
  process.exit(1);
}
const SET = "artsiom-a1-lessons";
for (const web of [FROM, TO])
  if (!fs.existsSync(path.join(web, `deu-trainer/sets/${SET}.json`)))
    throw new Error(`${web} has no deu-trainer/sets/${SET}.json`);
const fixture = JSON.parse(fs.readFileSync(new URL("fixtures/progress-v2.json", import.meta.url)));
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });

// the deploy: the server's root switches from the old build to the new one. While the phone is `offline`, the server
// drops every connection: the page's offline mode (setOfflineMode) does not reach the service worker's own fetches.
let root = FROM;
let offline = false;
const server = http.createServer((req, res) => (offline ? req.socket.destroy() : serveFile(root, req, res)));
await new Promise((ok) => server.listen(PORT, "127.0.0.1", ok));
const BASE = `http://127.0.0.1:${PORT}/deu-trainer/`;
const BLANK = new URL("/", BASE).href;

const problems = [];
const check = (cond, msg, detail = "") => {
  if (!cond) problems.push(`check failed: ${msg}${detail ? ` (${detail})` : ""}`);
  else console.log("ok  " + msg);
};
const settle = (promise) =>
  promise.then(
    () => true,
    () => false,
  );

const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ["--no-sandbox"] });
// A prepared, watched page in `context` (a profile); `label` names it in the problems.
async function openPage(context, label) {
  const p = await context.newPage();
  await preparePage(p, { now: NOW, seed: SEED, tz: TZ, still: false, tick: false });
  watch(p, problems, label);
  p.on("requestfailed", (r) => {
    // while offline, the loads that cannot be made are no problem
    if (!offline) problems.push(`requestfailed (${label}): ${r.url()} ${r.failure()?.errorText ?? ""}`);
  });
  return p;
}
async function crash(e) {
  console.log("FAILED:", e?.stack || e);
  if (problems.length) console.log(problems.join("\n"));
  console.log(`${LAST}: crashed`);
  await browser.close().catch(() => {});
  server.close();
  process.exit(1);
}
process.on("unhandledRejection", crash);

/* ---------------- what the cases share ---------------- */

// every `da1:` key of localStorage and its value, in key order
const storedDa1 = () =>
  Object.fromEntries(
    Object.keys(localStorage)
      .filter((k) => k.startsWith("da1:"))
      .sort()
      .map((k) => [k, localStorage.getItem(k)]),
  );
const cacheKeys = (p) => p.evaluate(() => caches.keys()).catch(() => null);
// exactly the one cache of version `v`, within `ms`
const oneCache = (p, v, ms) =>
  settle(
    p.waitForFunction(
      async (name) => JSON.stringify(await caches.keys()) === JSON.stringify([name]),
      { polling: 100, timeout: ms },
      `da1-${v}`,
    ),
  );
const banner = (p, ms) =>
  settle(
    p.waitForFunction(
      () => {
        const el = document.querySelector("#update");
        return !!el && !el.hidden && !!el.querySelector('[data-act="update-reload"]');
      },
      { timeout: ms },
    ),
  );
// The banner's button; the page reloads (controllerchange) into the new version. Whether it did.
const tap = (p) =>
  Promise.all([
    settle(p.waitForNavigation({ waitUntil: "networkidle0", timeout: 15000 })),
    p.$eval('[data-act="update-reload"]', (el) => el.click()),
  ]).then(([navigated]) => navigated);

// A fresh profile with the old build's app installed, the stored progress and the lessons set added; the snapshot
// of what must outlast the deploy. The page is left on the blank page of the origin (outside the app's scope), so
// the old app has stored what it stores when it goes, and the snapshot is what the next start reads.
async function install(c) {
  root = FROM;
  const context = await browser.createBrowserContext();
  const p = await openPage(context, c);
  await p.goto(BASE + "?debug", { waitUntil: "networkidle0" });
  const controlled = await settle(p.waitForFunction(() => !!navigator.serviceWorker.controller, { timeout: 10000 }));
  const cached = await oneCache(p, V_FROM, 10000);
  const keys = await cacheKeys(p);
  // the stored progress, written from a page of the same origin outside the app (as e2e.mjs's freshProfile)
  await p.goto(BLANK);
  await p.evaluate((raw) => {
    localStorage.clear();
    for (const [k, v] of Object.entries(raw)) localStorage.setItem(k, v);
  }, fixture.localStorage);
  await p.goto(BASE + "?debug", { waitUntil: "networkidle0" });
  await p.waitForSelector(".kpis");
  // the owner's lessons set through Sets' link field: IndexedDB holds an added set
  await p.evaluate(() => (location.hash = "sets"));
  await p.waitForSelector("#set-link");
  await p.type("#set-link", `sets/${SET}.json`);
  await p.$eval('[data-form="set-link"]', (f) => f.requestSubmit());
  const added = await settle(
    p.waitForFunction((id) => window.da1.sets().some((x) => x.id === id && x.loaded), { timeout: 5000 }, SET),
  );
  const sets = await p.evaluate(() =>
    window.da1
      .sets()
      .filter((s) => !s.builtin)
      .map((s) => s.id),
  );
  await p.goto(BLANK);
  const stored = await p.evaluate(storedDa1);
  const tick = JSON.parse(stored["da1:v2:learn"] ?? "{}").tick ?? 0;
  const k = Object.keys(stored).length;
  // every stored part the fixture has (learn, days, settings; drills only after a drill's answer)
  const parts = Object.keys(fixture.localStorage).every((key) => key in stored);
  check(
    controlled && cached && added && parts && k >= 3 && tick > 0,
    `${c}: main's app is installed (one cache, da1-${V_FROM}) with progress and an added set`,
    `controller ${controlled}, caches ${JSON.stringify(keys)}, added set ${added}, ${k} keys, tick ${tick}`,
  );
  return { context, p, snapshot: { stored, sets, tick, k } };
}

// After the tap on the banner (`reloaded`: the page navigated): the new page, one cache, the progress and the added
// set, Settings' version, offline.
async function after(c, p, { stored, sets, tick, k }, reloaded) {
  const home = await settle(p.waitForSelector(".kpis", { timeout: 8000 }));
  const shown = await p.evaluate(() => ({
    scripts: [...document.querySelectorAll('script[type="module"]')].map((el) => el.src),
    level: typeof window.da1?.level,
    controlled: !!navigator.serviceWorker.controller,
  }));
  check(
    reloaded &&
      home &&
      shown.controlled &&
      shown.scripts.some((s) => s.includes("/js/index-")) &&
      !shown.scripts.some((s) => /\/js\/app\.js$/.test(s)) &&
      shown.level === "function",
    `${c}: the reload runs the new page`,
    `reloaded ${reloaded}, home ${home}, controller ${shown.controlled}, scripts ${shown.scripts.join(" ")}, da1.level ${shown.level}`,
  );
  const one = await oneCache(p, V_TO, 5000);
  check(one, `${c}: one cache, da1-${V_TO}`, `caches ${JSON.stringify(await cacheKeys(p))}`);

  const now = await p.evaluate(storedDa1);
  const changed = [...new Set([...Object.keys(stored), ...Object.keys(now)])].filter((x) => stored[x] !== now[x]);
  const tickNow = await p.evaluate(() => window.da1.state.learn.tick).catch(() => null);
  await p.evaluate(() => (location.hash = "sets"));
  const block = await settle(p.waitForSelector(`[data-set-block="${SET}"]`, { timeout: 5000 }));
  const listed = await settle(
    p.waitForFunction(
      (ids) => ids.every((id) => window.da1.sets().some((x) => x.id === id && !x.builtin && x.loaded)),
      { timeout: 5000 },
      sets,
    ),
  );
  check(
    !changed.length && tickNow === tick && block && listed,
    `${c}: the progress is as it was (${k} keys, tick ${tick}) and the added set is there`,
    `changed ${JSON.stringify(changed)}, tick ${tickNow}, Sets shows it ${block}, da1.sets() lists ${listed}`,
  );

  await p.$eval('[data-act="go"][data-tab="settings"]', (el) => el.click());
  const about = await settle(p.waitForSelector(".about .mono", { timeout: 5000 }))
    .then((ok) => ok && p.$eval(".about .mono", (el) => el.textContent.trim()))
    .catch(() => "");
  check(String(about).includes(V_TO), `${c}: Settings shows the new version`, `about line "${about}"`);
  await p.$eval(".about", (el) => el.scrollIntoView({ block: "center" })).catch(() => {});
  await p.screenshot({ path: path.join(OUT, `${c}-after.png`) });

  await p.$eval('[data-act="go"][data-tab="learn"]', (el) => el.click());
  offline = true;
  await p.setOfflineMode(true);
  await p.reload({ waitUntil: "domcontentloaded" }).catch(() => {});
  const offHome = await settle(p.waitForSelector(".kpis", { timeout: 8000 }));
  let teaches = false;
  if (offHome) {
    await p.$eval('[data-act="start"][data-mode="learn"]', (el) => el.click());
    teaches = await settle(p.waitForFunction(() => !!window.da1.current(), { timeout: 5000 }));
  }
  check(offHome && teaches, `${c}: the new version starts offline`, `home ${offHome}, an exercise ${teaches}`);
  await p.setOfflineMode(false);
  offline = false;
}

/* ---------------- open: the app open across the deploy ---------------- */

{
  const c = "open";
  const { context, p, snapshot } = await install(c);
  await p.goto(BASE + "?debug", { waitUntil: "networkidle0" });
  await p.waitForSelector(".kpis");
  root = TO;
  // the foreground check an hour after the last one asks for sw.js (the registration may still be on its way after
  // the load: asked again until the check is counted)
  const c0 = await p.evaluate(() => window.da1.updateChecks());
  await p
    .waitForFunction(
      (n) => {
        if (window.da1.updateChecks() > n) return true;
        window.da1.updateChecks(61 * 60 * 1000);
        document.dispatchEvent(new Event("visibilitychange"));
        return window.da1.updateChecks() > n;
      },
      { polling: 250, timeout: 10000 },
      c0,
    )
    .catch(() => {});
  const shows = await banner(p, 10000);
  check(shows, `${c}: a new version shows the update banner`);
  await p.screenshot({ path: path.join(OUT, `${c}-banner.png`) });
  await after(c, p, snapshot, shows && (await tap(p)));
  await context.close();
}

/* ---------------- cold: the app opened anew after the deploy ---------------- */

{
  const c = "cold";
  const { context, p, snapshot } = await install(c);
  await p.close();
  root = TO;
  // a tap on the home-screen icon: the old service worker serves the old page, and the browser checks for an update
  const q = await openPage(context, c);
  await q.goto(BASE + "?debug", { waitUntil: "networkidle0" });
  await q.waitForSelector(".kpis");
  let shows = await banner(q, 15000);
  let poked = false;
  if (!shows) {
    poked = true;
    await q.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    shows = await banner(q, 10000);
  }
  check(
    shows,
    `${c}: a new version shows the update banner after the app is opened anew` +
      (poked ? " (after one visibilitychange: the browser made no check of its own within 15 s)" : ""),
  );
  await q.screenshot({ path: path.join(OUT, `${c}-banner.png`) });
  // The next start, while the new version waits: the banner shows at once (main's reg.waiting path). The new
  // version waits only while a page of the old one is open: once the last one has gone the browser activates it,
  // and the next start is the new page with no banner (Chrome does so within moments, not at a set time). So the
  // page is opened anew before the one left without a tap is closed, as a phone keeps an app's page in the
  // background; the tap comes after that close.
  const r = await openPage(context, c);
  await r.goto(BASE + "?debug", { waitUntil: "networkidle0" });
  const again = await banner(r, 5000);
  await q.close();
  check(again, `${c}: … and again at the next start, while the new version waits`);
  await after(c, r, snapshot, again && (await tap(r)));
  await context.close();
}

await browser.close();
server.close();
console.log(problems.length ? "\nPROBLEMS:\n" + problems.join("\n") + "\n" : "");
console.log(`${LAST}: 2 cases, ${problems.length ? `${problems.length} problems` : "no problems"}`);
process.exit(problems.length ? 1 : 0);
