// The upgrade gate (Decision 3 of the phase-7 plan): a phone that runs the installed app of one build updates to
// another build at the same address, as the owner's phone does after a deploy.
// Usage: node --import ./tools/ts-register.mjs tools/e2e_upgrade.mjs <from-web> <to-web> <out> <port>
//   (or `make upgrade WEB=<dir>`: from main's build, `make main-app`, to the build in <dir>)
// One test server at http://127.0.0.1:<port>/ serves <from-web> as the host serves it (serveFile), then, at the deploy,
// <to-web> at the same URLs. Three fresh profiles (cases: open, cold, killed), each with the app of <from-web>
// installed (its service worker in control, its one cache), the stored progress of tools/fixtures/progress-v2.json and
// the owner's lessons set added through Sets' link field (sets/artsiom-a1-lessons.json, which both builds must have):
// - open: the app stays open across the deploy; the foreground check (as tools/e2e.mjs triggers it) finds the new
//   version, the banner shows, its button reloads the page.
// - cold: the app is closed at the deploy and opened anew (a tap on the home-screen icon): the old service worker
//   serves the old page, whose browser-made update check shows the banner (if headless Chrome makes none within
//   15 s, one visibilitychange, which a phone sends when the app comes to the front, and the check says so); it is
//   left without a tap, and the app opened again shows the banner at once (the waiting version), which is tapped.
// - killed: as cold up to the banner, then every page of the app is closed without a tap (the phone's system ends an
//   app in the background; a home-screen app has one page) and the app is opened anew. Either path the browser takes
//   is right: the new page at once (the waiting version activated once no page of the old one was open), or the old
//   page with the banner, which is tapped.
// Then, in every case: the new page runs (the module script that <to-web>'s index.html names, the home screen under a
// controller, no banner), exactly one cache is left (da1-<to>), every `da1:` key of localStorage is byte for byte as
// before the deploy and the added set is listed (the Sets screen and da1.sets()), the new page read the stored days
// and settings (Statistics' calendar shades the stored days, Settings shows the stored theme), Settings shows the new
// version and the app starts offline (the page offline and the server unreachable). A console error, a page error,
// an HTTP answer ≥ 400 or a failed request (offline excluded) is a problem. Every page has the frozen clock, the
// seeded random and the time zone of tools/e2e.mjs (E2E_NOW, E2E_SEED, E2E_TZ), so the stored progress does not move
// between the snapshot and the check.
// Screenshots <case>-banner.png and <case>-after.png in <out>. Exit 1 on any problem, failed check or crash, and at
// once when both builds have the same version ("nothing to upgrade").
import puppeteer from "puppeteer-core";
import fs from "node:fs";
import path from "node:path";
import { isDeepStrictEqual } from "node:util";
import { decodeDays } from "../src/data/stored.ts";
import { shade } from "../src/domain/stats.ts";
import { leftBehind, preparePage, serveFile, testServer, watch } from "./e2e_lib.mjs";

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

// the deploy: the server's root switches from the old build to the new one. `offline(p, on)`: the page offline and
// the server dropping every connection (testServer: the page's offline mode does not reach the service worker's own
// fetches), or both back.
let root = FROM;
const { server, net, offline } = testServer((req, res) => serveFile(root, req, res));
await new Promise((ok) => server.listen(PORT, "127.0.0.1", ok));
const BASE = `http://127.0.0.1:${PORT}/deu-trainer/`;
const BLANK = new URL("/", BASE).href;
// the new page: the one module script that <to-web>'s index.html names, as a URL
const TO_SCRIPT = (() => {
  const html = fs.readFileSync(path.join(TO, "deu-trainer/index.html"), "utf8");
  const srcs = (html.match(/<script\b[^>]*>/g) || [])
    .filter((tag) => /\stype="module"/.test(tag))
    .map((tag) => /\ssrc="([^"]+)"/.exec(tag)?.[1]);
  if (srcs.length !== 1 || !srcs[0]) throw new Error(`${TO}: index.html has no single module script (${srcs})`);
  return new URL(srcs[0], BASE).href;
})();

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
    // while offline, the loads that cannot be made are no problem; nor the version request a reload cut short
    if (!net.offline && !leftBehind(r))
      problems.push(`requestfailed (${label}): ${r.url()} ${r.failure()?.errorText ?? ""}`);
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

// After the new version came (`reloaded`: the page navigated to it; `how`: "the reload" after the banner's tap, or
// "the next start"): the new page, one cache, the progress and the added set, the stored days and settings read,
// Settings' version, offline.
async function after(c, p, { stored, sets, tick, k }, reloaded, how = "the reload") {
  const home = await settle(p.waitForSelector(".kpis", { timeout: 8000 }));
  // the old cache goes when the new version activates, which may end just after the reload
  const one = await oneCache(p, V_TO, 5000);
  const shown = await p.evaluate(() => ({
    scripts: [...document.querySelectorAll('script[type="module"]')].map((el) => el.src),
    controlled: !!navigator.serviceWorker.controller,
    banner: !!document.querySelector("#update:not([hidden])"),
  }));
  check(
    reloaded && home && shown.controlled && shown.scripts.includes(TO_SCRIPT) && !shown.banner,
    `${c}: ${how} runs the new page`,
    `reloaded ${reloaded}, home ${home}, controller ${shown.controlled}, scripts ${shown.scripts.join(" ")} ` +
      `(the new page's ${TO_SCRIPT}), banner shown ${shown.banner}`,
  );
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

  // the stored days and settings, read by the new page: its state holds every stored day and setting as stored (the
  // settings it has no value for keep their defaults), Statistics' calendar shades each day it shows by the stored
  // days (stats.ts's shade), Settings shows the stored theme
  const days = decodeDays(JSON.parse(stored["da1:v2:days"] ?? "{}")); // with the names the new page holds them by
  const settings = JSON.parse(stored["da1:v2:settings"] ?? "{}");
  const holds = (got, want) =>
    !!got && Object.keys(want).length > 0 && Object.entries(want).every(([x, v]) => isDeepStrictEqual(got[x], v));
  const state = await p
    .evaluate(() => JSON.stringify({ days: window.da1.state.days, settings: window.da1.state.settings }))
    .then((j) => JSON.parse(j))
    .catch(() => null);
  await p.$eval('[data-act="go"][data-tab="stats"]', (el) => el.click());
  const squares = await settle(p.waitForSelector('.cal [data-act="cal"][data-day]', { timeout: 5000 })).then((ok) =>
    ok
      ? p.$$eval('.cal [data-act="cal"][data-day]', (els) =>
          els.map((el) => [el.dataset.day, (/\bs(\d)\b/.exec(el.className) || [])[1]]),
        )
      : [],
  );
  const offShade = squares.filter(([day, s]) => s !== String(shade(days[day])));
  const activeShown = squares.filter(([day]) => shade(days[day]) > 0).length;
  await p.$eval('[data-act="go"][data-tab="settings"]', (el) => el.click());
  const about = await settle(p.waitForSelector(".about .mono", { timeout: 5000 }))
    .then((ok) => ok && p.$eval(".about .mono", (el) => el.textContent.trim()))
    .catch(() => "");
  const theme = await p.$eval('[data-act="set-theme"][aria-pressed="true"]', (el) => el.dataset.v).catch(() => null);
  check(
    holds(state?.days, days) &&
      holds(state?.settings, settings) &&
      activeShown > 0 &&
      !offShade.length &&
      !!settings.theme &&
      theme === settings.theme,
    `${c}: the new page read the stored days and settings (Statistics shades ${activeShown} stored days, ` +
      `Settings shows the theme ${settings.theme})`,
    `state as stored: days ${holds(state?.days, days)}, settings ${holds(state?.settings, settings)}; ` +
      `${squares.length} squares, shaded otherwise ` +
      `${JSON.stringify(offShade.slice(0, 5))}; theme pressed ${theme}`,
  );
  check(String(about).includes(V_TO), `${c}: Settings shows the new version`, `about line "${about}"`);
  await p.$eval(".about", (el) => el.scrollIntoView({ block: "center" })).catch(() => {});
  await p.screenshot({ path: path.join(OUT, `${c}-after.png`) });

  await p.$eval('[data-act="go"][data-tab="learn"]', (el) => el.click());
  await offline(p, true);
  // the reload itself must succeed: one that never ends leaves the page from before it, whose .kpis would pass
  const offReload = await settle(p.reload({ waitUntil: "domcontentloaded" }));
  const offHome = offReload && (await settle(p.waitForSelector(".kpis", { timeout: 8000 })));
  let teaches = false;
  if (offHome) {
    await p.$eval('[data-act="start"][data-mode="learn"]', (el) => el.click());
    teaches = await settle(p.waitForFunction(() => !!window.da1.current(), { timeout: 5000 }));
  }
  check(
    offHome && teaches,
    `${c}: the new version starts offline`,
    `reloaded ${offReload}, home ${offHome}, an exercise ${teaches}`,
  );
  await offline(p, false);
}

// The app opened anew after the deploy, in `context` (a tap on the home-screen icon): the old service worker serves the
// old page, and the browser checks for an update; the banner shows (else after one visibilitychange). The page.
async function openAfterDeploy(c, context) {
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
  return q;
}

/* ---------------- open: the app open across the deploy ---------------- */

async function open() {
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

async function cold() {
  const c = "cold";
  const { context, p, snapshot } = await install(c);
  await p.close();
  root = TO;
  const q = await openAfterDeploy(c, context);
  // The next start, while the new version waits: the banner shows at once (main's reg.waiting path). The new
  // version waits only while a page of the old one is open: once the last one has gone the browser activates it,
  // and the next start is the new page with no banner (Chrome does so within moments, not at a set time; the case
  // `killed` takes that path). So the page is opened anew before the one left without a tap is closed, as a phone
  // keeps an app's page in the background; the tap comes after that close.
  const r = await openPage(context, c);
  await r.goto(BASE + "?debug", { waitUntil: "networkidle0" });
  const again = await banner(r, 5000);
  await q.close();
  check(again, `${c}: … and again at the next start, while the new version waits`);
  await after(c, r, snapshot, again && (await tap(r)));
  await context.close();
}

/* ---------------- killed: every page closed while the new version waits, then the app opened anew ---------------- */

async function killed() {
  const c = "killed";
  // the blank page `p`, outside the app's scope, stays open: from it the service worker's state is read
  const { context, p, snapshot } = await install(c);
  root = TO;
  const q = await openAfterDeploy(c, context);
  // the app ended without a tap: its one page closed. The waiting version activates once no page of the old one is
  // open, or at the next start: up to 10 s for the first, read from the blank page; either way is right.
  await q.close();
  const activated = await settle(
    p.waitForFunction(
      async () => {
        const reg = await navigator.serviceWorker.getRegistration("/deu-trainer/");
        return !!reg?.active && !reg.waiting && !reg.installing;
      },
      { polling: 100, timeout: 10000 },
    ),
  );
  // the next start: the new page at once, or the old page with the banner (then tapped)
  const r = await openPage(context, c);
  await r.goto(BASE + "?debug", { waitUntil: "networkidle0" });
  const way = await r
    .waitForFunction(
      (src) => {
        const scripts = [...document.querySelectorAll('script[type="module"]')].map((el) => el.src);
        if (scripts.includes(src) && document.querySelector(".kpis")) return "new";
        const el = document.querySelector("#update");
        return !!el && !el.hidden && !!el.querySelector('[data-act="update-reload"]') && "banner";
      },
      { polling: 100, timeout: 15000 },
      TO_SCRIPT,
    )
    .then(
      (h) => h.jsonValue(),
      () => null,
    );
  const reloaded = way === "new" || (way === "banner" && (await tap(r)));
  check(
    reloaded,
    `${c}: the app opened anew after every page closed comes to the new version` +
      (way === "new" ? " (at once)" : way === "banner" ? " (the banner, then its reload)" : ""),
    `the new version active before the start ${activated}, the next start showed ${way ?? "neither the new page nor the banner"}`,
  );
  await after(c, r, snapshot, reloaded, way === "new" ? "the next start" : "the reload");
  await context.close();
}

// A failure outside a check (a wait that throws, a page gone) ends the run through crash(), which prints the problems
// found so far: Node ends a module whose top-level await rejects without an unhandledRejection.
const CASES = [open, cold, killed];
try {
  for (const run of CASES) await run();
} catch (e) {
  await crash(e);
}
await browser.close();
server.close();
console.log(problems.length ? "\nPROBLEMS:\n" + problems.join("\n") + "\n" : "");
console.log(`${LAST}: ${CASES.length} cases, ${problems.length ? `${problems.length} problems` : "no problems"}`);
process.exit(problems.length ? 1 : 0);
