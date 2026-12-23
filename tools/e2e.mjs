// End-to-end test: drives the built app in headless Chrome at phone size (390×844), light and dark.
// Usage: node --import ./tools/ts-register.mjs tools/e2e.mjs [web-dir] [screenshot-dir] [port]
//   (or `make e2e`, which builds dist/ first; `make e2e-run WEB=<dir>` tests another build)
// The build has one page, the folder (index.html), and the test opens it (`make e2e-run`, and so CI). Besides its
// checks, the run makes an accessibility audit at each screenshot (a11yProblems), and its end checks that every
// screenshot had it.
// It serves <web-dir> itself at http://127.0.0.1:<port>/ (default dist, 8789), with a word set file at
// sets/e2e-kurs.json whose content the test changes, and a second, cross-origin server at <port>+1. The
// offline checks take the server off the network too (testServer): only what the service worker cached answers.
// Set CHROME to the browser binary if it is not /usr/bin/google-chrome.
//
// Every page the test opens is the same in every run (`prepare`): `new Date()` and `Date.now()` are frozen at
// E2E_NOW (default 2026-11-28T10:00:00+01:00), Math.random is mulberry32 seeded with E2E_SEED (default 1, again from
// the seed in every new document), the time zone is E2E_TZ (default Europe/Berlin). E2E_STILL=1 also turns motion
// off (prefers-reduced-motion) and hides the caret, so that two runs of one build give the same screenshots.
// Each run writes into <screenshot-dir> the screenshots and texts.json (the visible text at each one). The exit status
// is 1 on any problem: a failed check, a console or page error, an HTTP error, a failed request (offline excluded).
//
// The app is opened with ?debug, which exposes window.da1 (jump a word to a level, shift the clock, fake
// history, read the current exercise) so that every level can be reached and answered on purpose.
import puppeteer from "puppeteer-core";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { encodeDays, encodeLearn } from "../src/data/stored.ts";
import { orderedWords } from "../src/domain/sets.ts";
import { STR } from "../src/i18n/i18n.ts";
import { loadBuiltinSets } from "./builtin_sets.mjs";
import { TYPES, blankPage, leftBehind, preparePage, serveFile, testServer, watch as watchPage } from "./e2e_lib.mjs";

const WEB = path.resolve(process.argv[2] || "dist");
const OUT = process.argv[3] || "build/e2e";
const PORT = +(process.argv[4] || 8789);
const CHROME = process.env.CHROME || "/usr/bin/google-chrome";
const NOW = Date.parse(process.env.E2E_NOW || "2026-11-28T10:00:00+01:00");
const SEED = +(process.env.E2E_SEED || 1);
const TZ = process.env.E2E_TZ || "Europe/Berlin";
const STILL = process.env.E2E_STILL === "1";
if (Number.isNaN(NOW) || !Number.isInteger(SEED)) throw new Error("E2E_NOW must be a date-time, E2E_SEED an integer");
// the build's version: the update section serves the build as a new version of it (`served.bump`)
const VERSION = /VERSION = "([^"]+)"/.exec(fs.readFileSync(path.join(WEB, "js/version.js"), "utf8"))[1];
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });

/* ---------------- the test servers ---------------- */

// A set file served by the test, same origin (relative link) and cross-origin; `served.v` picks its version. With
// `served.bump` the build is a new version: sw.js and js/version.js are answered with VERSION-2 for VERSION. With
// `served.version` js/version.js alone names that version (DESIGN 19: the server's version, sw.js unchanged).
const served = { v: 1, hits: 0, bump: false, version: null };
function servedSet(v) {
  const words = [
    {
      id: "haus",
      w: "Haus",
      ru: "дом",
      pos: "noun",
      a: ["das"],
      pl: "Häuser",
      ex: [["Das [[Haus]] ist alt.", "Дом старый."]],
    },
    { id: "garten", w: "Garten", ru: "сад", pos: "noun", a: ["der"] },
  ];
  const groups = [{ id: "woche-01", title: "Woche 1", order: 5 }];
  if (v >= 2) {
    groups.push({ id: "woche-02", title: "Woche 2", order: 6 });
    words.push({ group: "woche-02", w: "Küche", ru: "кухня", pos: "noun", a: ["die"] });
    words.push({ group: "woche-02", w: "kochen", ru: "готовить", pos: "verb" });
  }
  return JSON.stringify({ format: 1, id: "e2e-kurs", title: "E2E: Kurs", groups, words });
}
// The set file and `served.bump`, else the build as the host serves it (serveFile).
function serveStatic(req, res) {
  const url = new URL(req.url, "http://x");
  if (url.pathname === "/sets/e2e-kurs.json") {
    served.hits++;
    res.writeHead(200, { "content-type": "application/json", "cache-control": "max-age=3600" });
    return res.end(servedSet(served.v));
  }
  if (served.version && url.pathname === "/js/version.js") {
    res.writeHead(200, { "content-type": TYPES[".js"] });
    return res.end(`export const VERSION = "${served.version}";\n`);
  }
  if (served.bump && ["/sw.js", "/js/version.js"].includes(url.pathname)) {
    res.writeHead(200, { "content-type": TYPES[".js"] });
    return res.end(fs.readFileSync(path.join(WEB, url.pathname), "utf8").replaceAll(VERSION, VERSION + "-2"));
  }
  serveFile(WEB, req, res);
}
// `offline(page, on)`: the page offline and the server dropping every connection (testServer), or both back
const { server, net, offline } = testServer(serveStatic);
server.listen(PORT, "127.0.0.1");
const crossServer = http
  .createServer((req, res) => {
    if (req.url.startsWith("/kurs-x.json")) {
      res.writeHead(200, { "content-type": "application/json", "access-control-allow-origin": "*" });
      return res.end(servedSet(1).replaceAll("e2e-kurs", "e2e-cross").replace("E2E: Kurs", "E2E: cross-origin"));
    }
    res.writeHead(404).end();
  })
  .listen(PORT + 1, "127.0.0.1");
const BASE = `http://127.0.0.1:${PORT}/`;
// the app's page, the folder; every navigation to the app opens it
const APP = BASE;
const CROSS = `http://127.0.0.1:${PORT + 1}/kurs-x.json`;

/* ---------------- the built-in words, as the app orders them ---------------- */

const BUILT = loadBuiltinSets(WEB);
const words = orderedWords(BUILT.sets).map(({ uid, set, word }) => ({ ...word, id: uid, wid: word.id, set: set.id }));
const examples = Object.fromEntries(words.filter((w) => w.ex.length).map((w) => [w.id, w.ex.map((e) => e[0])]));
const sets = BUILT.index;
const byAnswer = (w) => words.find((x) => x.w === w);
const defaultSet = sets.find((s) => s.default);
const firstWords = words.filter((w) => w.set === defaultSet.id);

/* ---------------- the pages: one clock, one random sequence, one time zone ---------------- */

// The media features of every page: with E2E_STILL no motion; `scheme` sets prefers-color-scheme (null: the
// browser's). Each call replaces all of them, so the dark-theme check goes through this too.
const media = (p, scheme = null) =>
  p.emulateMediaFeatures([
    ...(STILL ? [{ name: "prefers-reduced-motion", value: "reduce" }] : []),
    ...(scheme ? [{ name: "prefers-color-scheme", value: scheme }] : []),
  ]);
// A page as the test opens it: phone size with touch, the time zone, the frozen clock and the seeded random (from
// E2E_NOW, or `opts.now` for this page; `opts.tick` lets its clock run on from there), still with E2E_STILL
// (preparePage, whose media features are media(p)'s).
const prepare = (p, opts = {}) =>
  preparePage(p, { now: opts.now ?? NOW, seed: SEED, tz: TZ, still: STILL, tick: !!opts.tick });
const problems = [];
// What every page reports (watchPage): console errors, crashes and failed responses; `label` names a page other
// than the main one in its problems, `net` reports its loads that fail without an answer.
const watch = (p, label = "", opts = {}) => watchPage(p, problems, label, opts);
// Still screenshots are drawn whole: with partial raster an edge's anti-aliasing next to what changed just before
// can keep a pixel of a frame drawn in between, a level or two off, by the machine's speed.
const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: true,
  args: ["--no-sandbox", ...(STILL ? ["--disable-partial-raster"] : [])],
});
// A prepared page in a fresh browser context (its own storage and service workers); `opts.name` labels its problems.
async function newPage(opts = {}) {
  const p = await (await browser.createBrowserContext()).newPage();
  await prepare(p, opts);
  watch(p, opts.name ?? "page", { net: true });
  return p;
}
const page = await browser.newPage();
await prepare(page);
watch(page);
// while offline, a load that cannot be made is marked so (no problem at the end: the offline checks say what failed);
// the version request a navigation cut short is none
page.on("requestfailed", (r) => {
  if (!leftBehind(r)) problems.push(`requestfailed${net.offline ? " (offline)" : ""}: ${r.url()}`);
});

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// A state the app reaches on its own time (a debounce, a timer): `ready`, asked every 50 ms until it holds or `ms`
// pass (an error, such as an element gone between two reads, counts as not yet); whether it held. It throws
// nothing: the check after it says what failed.
const until = async (ready, ms = 5000) => {
  const holds = async () => {
    try {
      return !!(await ready());
    } catch {
      return false;
    }
  };
  for (const end = Date.now() + ms; !(await holds()); await sleep(50)) if (Date.now() > end) return false;
  return true;
};

// What the run checks at every screenshot, in the page: every button,
// link and field has an accessible name; every element with an action is a button (or hidden from assistive
// technology); no positive tabindex; every icon is hidden; the view is main#view. Each problem is a line.
function a11yProblems() {
  const what = (el) =>
    el.tagName.toLowerCase() +
    (el.id ? "#" + el.id : "") +
    [...el.classList].map((c) => "." + c).join("") +
    (el.dataset.act ? `[data-act="${el.dataset.act}"]` : "");
  // the text an assistive technology reads: without the parts hidden from it (aria-hidden="true")
  const spoken = (el) =>
    [...el.childNodes]
      .map((c) =>
        c.nodeType === Node.TEXT_NODE
          ? c.textContent
          : c.nodeType === Node.ELEMENT_NODE && c.getAttribute("aria-hidden") !== "true"
            ? spoken(c)
            : "",
      )
      .join("");
  const text = (el) => (el ? spoken(el) : "").trim();
  const named = (el) =>
    !!(
      el.getAttribute("aria-label")?.trim() ||
      (el.getAttribute("aria-labelledby") || "").split(/\s+/).some((id) => text(id && document.getElementById(id))) ||
      text(el) ||
      [...(el.labels || [])].some((l) => text(l)) ||
      el.getAttribute("title")?.trim()
    );
  const bad = [];
  const fields = 'button, [role="button"], a[href], input:not([type="hidden"]):not([hidden]), select, textarea';
  for (const el of document.querySelectorAll(fields)) if (!named(el)) bad.push(`${what(el)} has no accessible name`);
  for (const el of document.querySelectorAll("[data-act]"))
    if (!el.matches('button, a, [role="button"]') && el.getAttribute("aria-hidden") !== "true")
      bad.push(`${what(el)} has an action but is no button`);
  for (const el of document.querySelectorAll("[tabindex]"))
    if (+el.getAttribute("tabindex") > 0) bad.push(`${what(el)} has a positive tabindex`);
  for (const el of document.querySelectorAll("svg"))
    if (el.getAttribute("aria-hidden") !== "true") bad.push(`${what(el)} is not hidden from assistive technology`);
  if (!document.querySelector("main#view")) bad.push("no main#view");
  return bad;
}

let n = 0;
// The visible text of the page at each screenshot, by "<name>#<k>" (the k-th shot of that name). `p` is the main
// page unless another page (a fresh profile) is shot.
const texts = {};
const shots = {};
// The accessibility audit of `p` as it is shown (a11yProblems), its problems under `name`; the screenshots audited,
// which the end of the run checks against the screenshots taken.
let audited = 0;
const audit = async (name, p) => {
  for (const a of await p.evaluate(a11yProblems)) problems.push(`a11y (${name}): ${a}`);
  audited++;
};
// A screenshot at once, without shot's wait and readings (a state that lasts only a moment), then its audit.
const snap = async (name, p = page) => {
  await p.screenshot({ path: `${OUT}/${String(++n).padStart(2, "0")}-${name}.png` });
  await audit(name, p);
};
const shot = async (name, full = false, p = page) => {
  await sleep(250);
  await p.screenshot({ path: `${OUT}/${String(++n).padStart(2, "0")}-${name}.png`, fullPage: full });
  shots[name] = (shots[name] || 0) + 1;
  // a toast that has gone keeps its last message, invisible (opacity 0), which the visible text leaves out
  texts[`${name}#${shots[name]}`] = await p.evaluate(() => {
    const gone = document.querySelector("#toast:not(.show)");
    const style = gone?.getAttribute("style") ?? null;
    if (gone) gone.style.display = "none";
    const visible = document.body.innerText;
    // the toast as it was, without a style attribute it did not have
    if (gone && style === null) gone.removeAttribute("style");
    else if (gone) gone.setAttribute("style", style);
    return visible;
  });
  await audit(name, p);
};
// A tap at the first `sel`'s place on the screen, as a finger does it: what lies over it, or lets no tap through,
// counts (`click` below calls the element's own click).
const tapAt = async (sel) => {
  const b = await (await page.waitForSelector(sel, { visible: true, timeout: 5000 })).boundingBox();
  await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2);
  await sleep(100);
};
const click = async (sel) => {
  await page.waitForSelector(sel, { visible: true, timeout: 5000 });
  await page.$eval(sel, (el) => el.click());
  await sleep(60);
};
const text = (sel) => page.$eval(sel, (el) => el.textContent.trim());
const check = (cond, msg) => {
  if (!cond) problems.push("check failed: " + msg);
  else console.log("ok  " + msg);
};
// The end of the run: the problems found and the number of screenshots; the exit code says whether there were any.
async function finish() {
  check(n > 0 && audited === n, `every screenshot was audited for accessibility (${audited} of ${n})`);
  fs.writeFileSync(`${OUT}/texts.json`, JSON.stringify(texts, null, 1) + "\n");
  await browser.close();
  server.close();
  crossServer.close();
  const real = problems.filter((p) => !(p.startsWith("requestfailed") && p.includes("offline")));
  console.log(real.length ? "\nPROBLEMS:\n" + real.join("\n") : "\nno problems");
  console.log(`${n} screenshots in ${OUT}`);
  process.exit(real.length ? 1 : 0);
}
// Settings, then a theme ("dark" or "system").
async function pickTheme(v) {
  await click('[data-act="go"][data-tab="settings"]');
  await click(`[data-act="set-theme"][data-v="${v}"]`);
}
process.on("unhandledRejection", async (e) => {
  console.log("FAILED:", e.message);
  try {
    await page.screenshot({ path: `${OUT}/zz-failure.png` });
  } catch {
    /* no page left to capture */
  }
  console.log(problems.join("\n"));
  process.exit(1);
});
// The colour at the top (DESIGN 22.7): html's class and overscroll, the theme-color metas, and the header colour.
const topColour = () =>
  page.evaluate(() => {
    const root = document.documentElement;
    return {
      bandTop: root.classList.contains("band-top"),
      overscroll: getComputedStyle(root).overscrollBehaviorY,
      metas: [...document.querySelectorAll('meta[name="theme-color"]')].map((m) => m.content),
      want: getComputedStyle(root).getPropertyValue("--header").trim(),
    };
  });
const current = () => page.evaluate(() => JSON.parse(JSON.stringify(window.da1.current())));
// The feedback sheet goes within 5 s (false when it stays). No button or field keeps the focus (Enter acts on it).
const sheetGone = () =>
  page
    .waitForFunction(() => !document.querySelector(".sheet"), { timeout: 5000 })
    .then(
      () => true,
      () => false,
    );
const noFocus = () => page.evaluate(() => !document.activeElement?.matches("button, input"));
// Enter presses nothing: a button or link that kept the focus would get a click from it. Whether none did.
const enterPressesNothing = async () => {
  await page.evaluate(() => {
    window.e2eClicks = [];
    window.e2eOnClick = (e) => window.e2eClicks.push(e.target);
    addEventListener("click", window.e2eOnClick, true);
  });
  await page.keyboard.press("Enter");
  await sleep(100);
  return page.evaluate(() => {
    removeEventListener("click", window.e2eOnClick, true);
    return window.e2eClicks.length === 0;
  });
};
// The toast has gone (it shows 2.4 s, 6 s with an undo). A screenshot taken near its end would show it or not by
// the machine's speed, so its text would differ between runs: such a shot waits for this first.
const toastGone = () => page.waitForFunction(() => !document.querySelector("#toast.show"), { timeout: 8000 });
// A toast that goes while a screen waits as `ready` left it: a file that is no backup, refused on Settings (it
// changes nothing; 2.4 s). `ready` goes to the screen and sets it up; it runs again with a new toast until the toast
// still shows when it is done (a slow machine). Then the toast goes; whether it showed until `ready` was done.
const whileToast = async (ready) => {
  const file = `${OUT}/not-a-backup.json`;
  fs.writeFileSync(file, "{}");
  let showing = false;
  for (let i = 0; i < 3 && !showing; i++) {
    await click('[data-act="go"][data-tab="settings"]');
    await (await page.$("#import-file")).uploadFile(file);
    await page.waitForSelector("#toast.show");
    await ready();
    showing = !!(await page.$("#toast.show"));
  }
  fs.rmSync(file);
  await toastGone();
  return showing;
};
// The keyboard on a toast: Tab from the last tab reaches its button (`act`) if it has one, and Enter presses it;
// whether it got there. The focus is let go after it. A toast that has gone has no button (DESIGN 21).
const keyToToast = async (act) => {
  await page.evaluate(() => [...document.querySelectorAll("#tabbar button")].at(-1).focus());
  await page.keyboard.press("Tab");
  const there = await page.evaluate((a) => document.activeElement?.matches(`#toast [data-act="${a}"]`), act);
  if (there) await page.keyboard.press("Enter");
  await sleep(100);
  await page.evaluate(() => document.activeElement?.blur());
  return there;
};
// Elements that stick out of the 390 px viewport (long words, tiles, calendar outside its scroller).
const overflow = (p = page) =>
  p.evaluate(() => {
    const bad = [];
    for (const el of document.querySelectorAll("#view *")) {
      if (el.closest(".cal-scroll")) continue;
      const r = el.getBoundingClientRect();
      if (r.width && (r.right > innerWidth + 1 || r.left < -1)) bad.push(`${el.tagName}.${el.className}`);
    }
    return [...new Set(bad)];
  });
const noOverflow = async (where, p = page) => {
  const bad = await overflow(p);
  check(!bad.length, `nothing sticks out of the screen: ${where}${bad.length ? " " + bad.join(" ") : ""}`);
};
// Puts a word at a level and opens the exercise screen with it.
const exerciseFor = async (id, step, reviewBits = 0) => {
  if (await page.$('[data-act="close-run"]')) await click('[data-act="close-run"]');
  await page.evaluate((a, b, c) => window.da1.setLevel(a, b, c), id, step, reviewBits);
  await click('[data-act="start"][data-mode="learn"]');
  const ex = await current();
  check(ex && ex.id === id, `exercise for ${id} at step ${step}`);
  return ex;
};
const levelIs = async (lv) => check((await text(".badge.lv")).includes(lv), `badge shows level ${lv}`);
// "I know this" (DESIGN 5): where the button sits on an exercise screen, and what the bottom bar holds.
const knowSpot = () =>
  page.evaluate(() => {
    const k = document.querySelector('.ex-badges .know-btn[data-act="know-now"]');
    const b = document.querySelector(".ex-badges .badge.lv");
    const kr = k?.getBoundingClientRect();
    const br = b?.getBoundingClientRect();
    return {
      know: kr ? { left: kr.left, right: kr.right, top: kr.top, bottom: kr.bottom } : null,
      apart: !!(kr && br) && (br.right <= kr.left || br.bottom <= kr.top),
      others: document.querySelectorAll('[data-act="know-now"]').length,
      bar: [...document.querySelectorAll(".actionbar button")].map(
        (x) => x.dataset.act + (x.matches(".primary") ? "+" : ""),
      ),
    };
  });
let knowAt = null; // the button's place on the first exercise checked; every other screen must match it
const knowTopRight = async (where) => {
  const k = await knowSpot();
  check(
    !!k.know && k.others === 1 && k.know.right > 390 - 40 && k.know.top < 200 && k.apart,
    `${where}: “I know this” at the top right, clear of the badge`,
  );
  if (!knowAt) knowAt = k.know;
  else
    check(
      !!k.know && Math.abs(k.know.right - knowAt.right) < 1 && Math.abs(k.know.top - knowAt.top) < 1,
      `${where}: “I know this” in the same place as on the other exercises`,
    );
  return k;
};
const cardBarOnlyNext = async (where) => {
  const k = await knowTopRight(where);
  check(JSON.stringify(k.bar) === JSON.stringify(["card-next+"]), `${where}: the bar has only “Дальше” (${k.bar})`);
};

/* ---------------- first start ---------------- */

await page.goto(APP + "?debug", { waitUntil: "networkidle0" });
// a fresh device: the first-start window over a home screen with no set on (DESIGN 10.6)
await page.waitForSelector("#modal .welcome");
check(
  (await text("#modal .welcome")).includes(`${sets.find((x) => x.default).title.ru ?? "A1"}`) &&
    (await text("#modal .welcome")).includes(String(defaultSet.count)),
  "first start: the window offers the default set with its word count",
);
check(
  (await page.evaluate(() => window.da1.sets().every((x) => !x.on))) && !!(await page.$("#view .kpis")),
  "first start: no set is on and the home screen renders behind the window",
);
await shot("welcome");
await click('[data-act="welcome-on"]');
await page.waitForFunction(() => !document.querySelector("#modal .welcome") && window.da1.order().length > 0);
check(
  await page.evaluate(() => window.da1.sets().some((x) => x.builtin && x.on)),
  "first start: switched on, the default set loads",
);
await page.waitForSelector('[data-act="start"]');
await page.evaluate(() => (globalThis.firstLoad = true));
await page.waitForFunction(() => navigator.serviceWorker.controller, { timeout: 10000 });
await sleep(500);
check(await page.evaluate(() => globalThis.firstLoad === true), "first visit does not reload when the SW takes over");
await shot("home-new");
{
  const t = await topColour();
  check(
    t.bandTop && t.overscroll === "none" && t.metas.every((c) => c === t.want),
    `home: the band on top, the theme colour the header's, no pull (${JSON.stringify(t)})`,
  );
}
check(
  (await text('[data-act="start"][data-mode="learn"] small')).includes(String(defaultSet.count)),
  `${defaultSet.count} new words`,
);
check((await text(".tabbar")).includes("Учить"), "Russian interface by default");

/* ---------------- translations of example sentences ---------------- */

// The translations come inside the set files; the sets that are off load after the first screen. The test then
// adds made-up translations for a few words, so the hint steps do not depend on how much the content agents
// have translated; "Name" gets none at all.
await page.waitForFunction(() => window.da1.allLoaded(), { timeout: 10000 });
const realRu = Object.fromEntries(
  words.filter((w) => w.ex.some((e) => e[1])).map((w) => [w.id, w.ex.map((e) => e[1])]),
);
check(
  JSON.stringify(await page.evaluate(() => window.da1.translations())) === JSON.stringify(realRu),
  `translations come with the sets (${Object.values(realRu).flat().filter(Boolean).length} sentences)`,
);
check(
  JSON.stringify(await page.evaluate(() => window.da1.sets().map((x) => [x.id, x.loaded, x.on]))) ===
    JSON.stringify(sets.map((x) => [x.id, true, x.default])),
  "every built-in set loaded, the default ones on",
);
const fakeRu = (id, skip = []) => (examples[id] || []).map((s, i) => (skip.includes(i) ? null : `RU ${id} ${i}`));
const hintWords = {
  card: firstWords[0],
  tag: byAnswer("Tag"),
  sehens: byAnswer("Sehenswürdigkeit"),
  none: byAnswer("Name"),
};
const injected = { ...realRu };
for (const w of [hintWords.card, hintWords.tag]) injected[w.id] = fakeRu(w.id);
injected[hintWords.sehens.id] = fakeRu(hintWords.sehens.id, [0]);
delete injected[hintWords.none.id];
const injectRu = (extra = {}) => page.evaluate((d) => window.da1.setTranslations(d), { ...injected, ...extra });
await injectRu();
const trShown = (scope) => page.$eval(scope, (el) => [...el.querySelectorAll(".tr")].some((p) => !p.hidden));

/* ---------------- level 0: card ---------------- */

await click('[data-act="start"][data-mode="learn"]');
let ex = await current();
check(ex.level === "0" && ex.id === firstWords[0].id, "first exercise is the card of the most frequent word");
await levelIs("0");
await cardBarOnlyNext("card");
await shot("level0-card");
{
  const bg = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--bg").trim());
  const t = await topColour();
  check(!t.bandTop && t.metas.every((c) => c === bg), `the run has no band: the theme colour the page's (${t.metas})`);
}
check(!!(await page.$(".wcard .hint-btn")), "light bulb next to the card's sentence");
check(!(await trShown(".wcard")), "the translation is hidden until asked for");
await click(".wcard .hint-btn");
check(await trShown(".wcard"), "tapping the light bulb shows the translation");
check((await text(".wcard .tr")).startsWith(`RU ${ex.id}`), "it is the translation of that sentence");
await shot("level0-hint");
await click(".wcard .hint-btn");
check(!(await trShown(".wcard")), "tapping again hides it");
await click('[data-act="card-next"]');
ex = await current();
check(ex.level === "0" && ex.id === firstWords[1].id, "the next card follows straight away");

/* ---------------- "I know this" on the card, with undo ---------------- */

const day = await page.evaluate(() => window.da1.today());
const learnedToday = () => page.evaluate((d) => window.da1.state.days[d]?.learned ?? 0, day);
const progressOf = (id) => page.evaluate((i) => window.da1.state.learn.progress[i] ?? null, id);
const known = ex.id;
const dayBefore = {
  learned: await learnedToday(),
  ex: await page.evaluate((d) => window.da1.state.days[d].exercises, day),
};
const entryBefore = await progressOf(known);
// young words of the queue (introduced, levels 0–2, never learned)
const youngCount = () =>
  page.evaluate(
    () =>
      window.da1.order().filter((id) => {
        const e = window.da1.state.learn.progress[id];
        return e && e.due === null && e.step <= 2 && e.intervalDays === 0;
      }).length,
  );
const youngBefore = await youngCount();
const keysBefore = await page.evaluate(() => Object.keys(window.da1.state.learn.progress));
await shot("level0-know");
await click('.ex-badges [data-act="know-now"]');
const after = await progressOf(known);
const replacement = (await page.evaluate(() => Object.keys(window.da1.state.learn.progress))).filter(
  (id) => !keysBefore.includes(id),
);
check(
  replacement.length === 1 && (await youngCount()) === youngBefore,
  `a young word marked as known: the next new word takes its place (${replacement})`,
);
check((await current()).id === replacement[0] && (await current()).level === "0", "… and its card comes next");
check(
  after.intervalDays >= 2 &&
    after.intervalDays <= 4 &&
    after.step === 5 &&
    after.due > day &&
    after.stability === 8.2956 &&
    after.lastReviewDay === day,
  `I know this: learned with first("easy") and its rest of 3 days, spread (${after.intervalDays})`,
);
check((await learnedToday()) === dayBefore.learned + 1, "counted as a learned word of the day");
check(
  (await page.evaluate((d) => window.da1.state.days[d].exercises, day)) === dayBefore.ex,
  "not counted as an exercise",
);
check((await current()).id !== known, "the session moves straight on");
await page.waitForSelector('#toast.show [data-act="undo-known"]');
check((await text("#toast")).includes(`вернётся через ${after.intervalDays} дн`), "the toast says the real rest");
await shot("level0-know-toast");
await click('#toast [data-act="undo-known"]');
check(
  JSON.stringify(await progressOf(known)) === JSON.stringify(entryBefore),
  "undo restores the word's previous state",
);
check((await learnedToday()) === dayBefore.learned, "undo restores the day's counter");
check(!!(await progressOf(replacement[0])), "the word that took its place stays: it is on the screen");
// on the word page: a young word marked as known is replaced; undo takes the replacement back out
{
  const youngId = firstWords[3].id;
  await click('[data-act="close-run"]');
  await click('[data-act="go"][data-tab="words"]');
  await page.waitForSelector("#word-search");
  const keys = await page.evaluate(() => Object.keys(window.da1.state.learn.progress));
  await page.$eval(
    "#word-search",
    (el, w) => {
      el.value = w;
      el.dispatchEvent(new Event("input", { bubbles: true }));
    },
    firstWords[3].w,
  );
  await sleep(400);
  await click(`[data-act="open-word"][data-id="${youngId}"]`);
  await page.waitForSelector('.wcard ~ .stack [data-act="know"]');
  await click('[data-act="know"]');
  const added = (await page.evaluate(() => Object.keys(window.da1.state.learn.progress))).filter(
    (id) => !keys.includes(id),
  );
  check(added.length === 1, `word page: a young word marked as known is replaced (${added})`);
  await page.waitForSelector('#toast.show [data-act="undo-known"]');
  await click('#toast [data-act="undo-known"]');
  check(
    !(await progressOf(added[0])) && (await progressOf(youngId)).step === 0,
    "undo: the word back at its level, the replacement out of the queue again",
  );
  // the toast has gone and another tab is shown: its undo has gone with it, and the keyboard finds no button there
  // (DESIGN 21)
  const young = await progressOf(youngId);
  const today = await page.evaluate((d) => ({ ...window.da1.state.days[d] }), day);
  await click('[data-act="know"]');
  check((await progressOf(youngId)).intervalDays >= 1, "word page: marked as known again");
  const replaced = (await page.evaluate(() => Object.keys(window.da1.state.learn.progress))).filter(
    (id) => !keys.includes(id),
  );
  await toastGone();
  await click('[data-act="go"][data-tab="settings"]');
  check(!(await keyToToast("undo-known")), "a toast that has gone leaves no undo for the keyboard");
  check((await progressOf(youngId)).intervalDays >= 1, "… and the word stays learned");
  // the young word and the day back as they were for the rest of the test, as the undo would have put them
  await page.evaluate(
    (id, prev, gone, d, stats) => {
      const p = window.da1.state.learn.progress;
      p[id] = prev;
      for (const x of gone) delete p[x];
      window.da1.state.days[d] = stats;
    },
    youngId,
    young,
    replaced,
    day,
    today,
  );
  await click('[data-act="go"][data-tab="words"]');
  await page.waitForSelector('[data-act="close-word"]');
  await click('[data-act="close-word"]');
  await page.$eval("#word-search", (el) => {
    el.value = "";
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await click('[data-act="go"][data-tab="learn"]');
}

/* ---------------- level 1: choice ---------------- */

const tag = byAnswer("Tag");
ex = await exerciseFor(tag.id, 1);
await levelIs("1");
check(ex.options.length === 2 && ex.options.some((o) => o.text === "der Tag"), "two options, nouns with article");
await shot("level1-choice");
// picked from the keyboard: the option does not keep the focus, so Enter goes on from the sheet below
await page.focus(`[data-act="choose"][data-i="${ex.options.findIndex((o) => o.ok)}"]`);
await page.keyboard.press("Enter");
await page.waitForSelector(".sheet.good");
check(await noFocus(), "an option picked with Enter keeps no focus");
await click(".sheet .hint-btn");
check(await trShown(".sheet"), "light bulb in the feedback sheet shows the translation");
await shot("level1-right");
check((await text(".sheet")).includes("der Tag"), "feedback shows the word with its article");
await page.keyboard.press("Enter");
check(await sheetGone(), "… and Enter goes on from the sheet");

/* ---------------- level 2: vowels, a long word ---------------- */

const long = byAnswer("siebenundzwanzigst");
ex = await exerciseFor(long.id, 2);
await levelIs("2");
check(ex.vowels.blanks.length === 4, "4 vowels blanked in an 18-letter word");
check(!!(await page.$('[data-act="check-vowels"][disabled]')), "Check is off until a blank is filled");
await shot("level2-vowels");
await noOverflow("level 2 long word");
const vs = ex.vowels;
// fill every blank, the first one wrong: nothing is judged while filling. Real taps (a tapped button gets the
// focus): the keys and blanks keep none, as the screen is drawn anew, so the keyboard goes on from them
const tap = async (sel) => {
  await page.click(sel);
  await sleep(60);
};
const wrongFirst = vs.options.find((c) => c !== vs.need[0]);
await tap(`[data-act="vowel"][data-c="${wrongFirst}"]`);
for (const c of vs.need.slice(1)) await tap(`[data-act="vowel"][data-c="${c}"]`);
check(
  !(await page.$(".sheet")) && !(await page.$(".boxes .cell.ok, .boxes .cell.bad, .boxes .cell.shown")),
  "a wrong letter is not judged while filling, and nothing is coloured right or wrong",
);
check(
  (await current()).vowels.filled.every((x) => x != null),
  "every blank filled, in order",
);
await shot("level2-filled");
// a letter key tapped with no blank left does nothing and draws nothing: the key keeps the focus
await tap(`[data-act="vowel"][data-c="${vs.options[0]}"]`);
check(
  (await page.evaluate((c) => document.activeElement?.matches(`[data-act="vowel"][data-c="${c}"]`), vs.options[0])) &&
    (await current()).vowels.filled.join("") === [wrongFirst, ...vs.need.slice(1)].join(""),
  "a letter key tapped with no blank left keeps the focus, and changes nothing",
);
await page.evaluate(() => document.activeElement?.blur());
// one tap on the wrong blank clears and selects it; the next letter, typed, goes there, and Enter checks (the
// blank keeps no focus: Enter on it would clear the letter again)
await tap('[data-act="vblank"][data-b="0"]');
let cur = await current();
check(cur.vowels.filled[0] === null && cur.vowels.sel === 0, "tapping a filled blank clears and selects it");
check(await noFocus(), "a tapped blank keeps no focus");
await page.keyboard.press(vs.need[0]);
check((await current()).vowels.filled.join("") === vs.need.join(""), "the right letter replaces it");
await page.keyboard.press("Enter");
await page.waitForSelector(".sheet.good", { timeout: 3000 });
check((await page.$$(".boxes .cell.ok")).length === 4, "after Check every blank is marked right");
await shot("level2-right");
await click("#fb-next");
// keyboard: letter keys fill, Backspace clears the blank before, Enter checks; a blank left empty is wrong
const name = byAnswer("Name");
ex = await exerciseFor(name.id, 2);
const nv = ex.vowels;
await tap(`[data-act="vowel"][data-c="${nv.need[0]}"]`);
check(await noFocus(), "a tapped letter key keeps no focus");
await page.keyboard.press(nv.options.find((c) => c !== nv.need[1]) || nv.need[1]);
await page.keyboard.press("Backspace");
cur = await current();
check(cur.vowels.filled[1] === null && cur.vowels.filled[0] === nv.need[0], "Backspace clears the blank before");
await page.keyboard.press("Enter");
await page.waitForSelector(".sheet.bad", { timeout: 3000 });
check(
  (await text(".compare .yours")).includes("_") && (await page.$$(".boxes .cell.shown")).length === 1,
  "Check with a blank left empty: wrong, the empty blank shown as _ and then with its letter",
);
check((await page.$$(".boxes .cell.ok")).length === 1, "the right blank is marked right");
await shot("level2-wrong");
check(!(await page.$(".sheet .hint-btn")), "no light bulb for a sentence without translation");
await click("#fb-next");
// a blank takes the case of its letter: the noun's first letter shows as a capital, while filling and answered
ex = await exerciseFor(byAnswer("Uhr").id, 2);
check(ex.vowels.blanks.join() === "0", "the only vowel of “Uhr” is its first letter");
await page.keyboard.press("u");
check((await text(".boxes")).replace(/\s/g, "") === "Uhr", `“u” into the first blank shows ${await text(".boxes")}`);
await page.keyboard.press("Enter");
await page.waitForSelector(".sheet.good");
check((await text(".boxes")).replace(/\s/g, "") === "Uhr", "… and once answered too");
await click("#fb-next");

/* ---------------- level 3: letters with the article question ---------------- */

const sehens = byAnswer("Sehenswürdigkeit");
await exerciseFor(sehens.id, 0);
await cardBarOnlyNext("card of a long word");
await noOverflow("level 0 long word");
await shot("level0-long");
ex = await exerciseFor(sehens.id, 3);
await levelIs("3");
check(ex.askArticle, "a noun on level 3 asks for the article");
check(ex.tiles.tiles.length === 16, "16 tiles, no extra letters on level 3");
await shot("level3-letters");
await knowTopRight("level 3");
await noOverflow("level 3 tiles");
await click('[data-act="article"][data-a="die"]');
const place = async (chars, exo) => {
  const used = new Set(exo.tiles.used.filter((x) => x !== null));
  const free = exo.tiles.tiles.map((t) => (used.has(t.id) ? null : t));
  for (const c of chars) {
    const i = free.findIndex((t) => t && t.ch === c);
    const tile = free[i];
    free[i] = null;
    await click(`[data-act="tile"][data-id="${tile.id}"]`);
  }
};
await place([..."Sehensw"], ex);
await shot("level3-half");
// take the last letter back and put it again
await click(`[data-act="slot"][data-i="6"]`);
check((await page.$$(".cell.slot.filled")).length === 6, "a placed letter can be taken back");
await place([..."würdigkeit"], await current()); // "w" again: it was taken back
await shot("level3-full");
await click('[data-act="check-tiles"]');
await page.waitForSelector(".sheet.good");
check(!(await page.$('[data-act="know-now"]')), "no I know this once answered");
await shot("level3-right");
await click("#fb-next");

/* ---------------- level 4: letters plus wrong ones, a phrase, answered wrong ---------------- */

const phrase = byAnswer("Auf Wiederhören");
ex = await exerciseFor(phrase.id, 4);
await levelIs("4");
check(ex.tiles.tiles.length === 14 + 4, "14 letters + 4 wrong ones");
check(ex.tiles.slots[3] === " ", "the space is fixed");
await shot("level4-letters");
await noOverflow("level 4 phrase");
await place([..."AufWiederhröen"], ex);
// a free tile tapped with every slot full does nothing and draws nothing: the tile keeps the focus
const freeTile = (exo, ch) => {
  const used = new Set(exo.tiles.used.filter((x) => x !== null));
  return exo.tiles.tiles.find((t) => !used.has(t.id) && (ch === undefined || t.ch === ch));
};
const filled = async () => (await page.$$(".cell.slot.filled")).length;
const spare = freeTile(await current());
await tap(`[data-act="tile"][data-id="${spare.id}"]`);
check(
  (await page.evaluate((i) => document.activeElement?.matches(`[data-act="tile"][data-id="${i}"]`), spare.id)) &&
    (await filled()) === 14,
  "a tile tapped with every slot full keeps the focus, and places nothing",
);
await page.evaluate(() => document.activeElement?.blur());
// the last letter taken back and its tile tapped again: the tile lets go of the focus, Enter places nothing more
await click('[data-act="slot"][data-i="14"]');
await tap(`[data-act="tile"][data-id="${freeTile(await current(), "n").id}"]`);
check((await noFocus()) && (await filled()) === 14, "a tapped tile keeps no focus");
await page.keyboard.press("Enter");
await sleep(100);
check((await filled()) === 14 && !(await page.$(".sheet")), "… Enter after it places nothing");
// the bar's Check tapped lets go of the focus: Enter then goes on from the sheet
await tap('[data-act="check-tiles"]');
await page.waitForSelector(".sheet.bad");
check(await noFocus(), "the exercise bar's tapped button keeps no focus");
check((await text(".compare")).includes("Auf Wiederhröen"), "a wrong answer is shown against the right one");
await shot("level4-wrong");
await page.keyboard.press("Enter");
check(await sheetGone(), "… Enter after it goes on from the sheet");

/* ---------------- level 5: gap in a sentence ---------------- */

const single = (s) => (s.match(/\[\[.+?\]\]/g) || []).length === 1;
// a word of the default set, preferably one whose gap sentences all want another form than the base form
const gaps = (w) => (examples[w.id] || []).filter(single);
const gapWord =
  firstWords.find(
    (w) => gaps(w).length && gaps(w).every((s) => !s.toLowerCase().includes(`[[${w.w.toLowerCase()}]]`)),
  ) || firstWords.find((w) => gaps(w).length);
await injectRu({ [gapWord.id]: fakeRu(gapWord.id) });
ex = await exerciseFor(gapWord.id, 5);
await levelIs("5");
check(!(await trShown(".exercise")), "gap exercise: the translation does not open by itself");
const tickBefore = await page.evaluate(() => JSON.stringify(window.da1.state.learn));
await page.type("#answer", "x");
await click(".exercise .hint-btn");
check(
  (await text(".exercise .tr")) === `RU ${gapWord.id} ${ex.sentence.idx}`,
  "gap exercise: the light bulb shows the sentence's translation",
);
check((await page.$eval("#answer", (el) => el.value)) === "x", "what was typed stays");
check(
  (await page.evaluate(() => JSON.stringify(window.da1.state.learn))) === tickBefore && !(await page.$(".sheet")),
  "a hint is not an answer: nothing in the schedule changes",
);
await page.$eval("#answer", (el) => (el.value = ""));
check(ex.screen === "5" && !!ex.sentence, `gap sentence for “${gapWord.w}”: ${ex.target}`);
await shot("level5-gap-hint");
await noOverflow("level 5");
if (ex.target.toLowerCase() !== gapWord.w.toLowerCase()) {
  await page.type("#answer", gapWord.w);
  await page.keyboard.press("Enter");
  await page.waitForSelector(".fb-note.warn");
  check(
    (await text(".fb-note.warn")).includes("форм"),
    `base form “${gapWord.w}” for “${ex.target}”: right word, wrong form`,
  );
  await shot("level5-form");
}
await page.$eval("#answer", (el) => (el.value = ""));
await page.type("#answer", ex.target);
await page.keyboard.press("Enter");
await page.waitForSelector(".sheet.good");
check(!!(await page.$(".sheet .hint-btn")), "the feedback sheet has the light bulb too");
await shot("level5-right");
// under the sheet the exercise is locked, but not its bulb and its words
await tapAt(".exercise .hint-btn");
check(!(await trShown(".exercise")), "answered: a tap on the gap's bulb closes the translation");
await tapAt(".exercise .hint-btn");
check(await trShown(".exercise"), "… and opens it again");
await tapAt(".exercise .tw:not(.none)");
const tapped = !!(await page.$(".sheet.peek"));
check(tapped, "answered: a tap on a word of the sentence opens its card");
if (tapped) await click('.peek-top [data-act="peek-close"]');
check(!!(await page.$(".sheet.good")), "… over the sheet, which stays");
await click("#fb-next");
// DESIGN 18: the gap's bulb is a switch; opened in the exercise before, the next gap opens with its translation
ex = await exerciseFor(gapWord.id, 5);
const trSwitch = () => page.evaluate(() => window.da1.state.settings.tr);
const bulbOn = () => page.$eval(".exercise .hint-btn", (b) => b.getAttribute("aria-pressed") === "true");
check((await trSwitch()) === true, "the gap's bulb switched the translation on");
check(
  ex.screen === "5" && (await text(".exercise .tr")) === `RU ${gapWord.id} ${ex.sentence.idx}` && (await bulbOn()),
  "the next gap opens with its translation, the bulb on",
);
await shot("level5-gap-tr-on");
await noOverflow("level 5, translation on");
await click(".exercise .hint-btn");
check(!(await trShown(".exercise")) && !(await bulbOn()) && (await trSwitch()) === false, "the bulb switches it off");
ex = await exerciseFor(gapWord.id, 5);
check(!(await trShown(".exercise")), "off: the next gap opens closed");

/* ---------------- level 5a: recall with article ---------------- */

const strasse = byAnswer("Straße");
ex = await exerciseFor(strasse.id, 5, 1);
await levelIs("5a");
check(ex.askArticle, "recall of a noun asks for the article");
check(!(await page.$('[data-act="insert"]')), "no helper keys for ä ö ü ß");
await page.type("#answer", "Straße");
await shot("level5a-recall");
await page.keyboard.press("Enter");
await page.waitForSelector(".fb-note.warn");
check((await text(".fb-note.warn")).includes("артикль"), "asks for the article before checking");
check((await page.$eval("#answer", (el) => el.value)) === "Straße", "… and keeps what was typed");
// real taps (they move the focus): the field gets it back with its text, as the screen is drawn anew
const answerFocused = () => page.$eval("#answer", (el) => (el === document.activeElement ? el.value : null));
await page.click('form.typed button[type="submit"]');
await sleep(60);
check(
  (await answerFocused()) === "Straße",
  "“check” again without the article: the field keeps the text and the focus",
);
await click('[data-act="article"][data-a="die"]');
check((await page.$eval("#answer", (el) => el.value)) === "Straße", "picking the article keeps what was typed");
await page.click('[data-act="article"][data-a="die"]');
await sleep(60);
check((await answerFocused()) === "Straße", "the same article tapped again: the field keeps the text and the focus");
await page.$eval("#answer", (el) => (el.value = "STRASSE"));
// "check" pressed with Enter: the button, disabled under the sheet, keeps no focus, so Enter goes on from the sheet
await page.focus('form.typed button[type="submit"]');
await page.keyboard.press("Enter");
await page.waitForSelector(".sheet.good");
check(await noFocus(), "“check” pressed with Enter keeps no focus");
check((await text(".sheet")).includes("вернётся через 1 день"), "both exercises of the first time done: rests 1 day");
const strasseLearned = await progressOf(strasse.id);
check(
  strasseLearned.intervalDays === 1 && strasseLearned.stability === 2.3065,
  'learned for the first time: first("good")',
);
await shot("level5a-right");
await tapAt('.exercise [data-act="article"][data-a="der"]');
check(
  (await current()).article === "die" && (await noFocus()) && !!(await page.$(".sheet.good")),
  "answered: a tap on an article does nothing",
);
await page.keyboard.press("Enter");
check(await sheetGone(), "… and Enter goes on from the sheet");

/* ---------------- a review of a learned word: one exercise (DESIGN 14.3) ---------------- */

await click('[data-act="close-run"]');
const reviewDay = await page.evaluate(() => window.da1.today());
// woken today after a rest of 8 days with stability 19.83: one right answer, then it rests 19 days, spread 16–22
await page.evaluate((id) => {
  const d = new Date(window.da1.today() + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() - 8);
  const lr = d.toISOString().slice(0, 10);
  const e = window.da1.state.learn.progress[id];
  Object.assign(e, {
    step: 5,
    reviewBits: 0,
    mistakes: 0,
    clean: true,
    intervalDays: 8,
    due: null,
    stability: 19.83,
    difficulty: 2.12,
    lastReviewDay: lr,
  });
  window.da1.again(id);
}, strasse.id);
await click('[data-act="start"][data-mode="learn"]');
ex = await current();
check(ex.id === strasse.id && ["5", "5a"].includes(ex.level), `the review asks one of 5 and 5a (${ex.level})`);
if (ex.level === "5a") {
  await click('[data-act="article"][data-a="die"]');
  await page.type("#answer", "Straße");
} else await page.type("#answer", ex.target);
await page.keyboard.press("Enter");
await page.waitForSelector(".sheet.good");
const reviewed = await progressOf(strasse.id);
check(
  reviewed.due !== null &&
    reviewed.intervalDays >= 16 &&
    reviewed.intervalDays <= 22 &&
    reviewed.lastReviewDay === reviewDay,
  `one right answer: the review is done, the word rests ${reviewed.intervalDays} days`,
);
check((await text(".sheet")).includes(`вернётся через ${reviewed.intervalDays} д`), "the sheet says the real rest");
await shot("review-right");
await click("#fb-next");

/* ---------------- "don't know" ---------------- */

ex = await exerciseFor(name.id, 1);
await click('[data-act="dont-know"]');
await page.waitForSelector(".sheet.bad");
await shot("dont-know");
await click("#fb-next");
// a typed answer's "don't know" pressed with Enter: disabled under the sheet, it keeps no focus; Enter goes on
await exerciseFor(gapWord.id, 5);
await page.focus('form.typed [data-act="dont-know"]');
await page.keyboard.press("Enter");
await page.waitForSelector(".sheet.bad");
check(await noFocus(), "level 5: “don't know” pressed with Enter keeps no focus");
await page.keyboard.press("Enter");
check(await sheetGone(), "… and Enter goes on from the sheet");
await click('[data-act="close-run"]');

/* ---------------- put off for an hour (DESIGN 17) ---------------- */

// the card's last answers (`recentWrongBits`, stored as `wr`) emptied here (the answers above counted); the plain card leaves them, then W R W W:
// the third wrong of the last seven brings the button, the right answer between them or not
await exerciseFor(name.id, 0);
await page.evaluate((id) => delete window.da1.state.learn.progress[id].recentWrongBits, name.id);
await click('[data-act="card-next"]');
check((await progressOf(name.id)).recentWrongBits === undefined, "the plain card leaves the last answers as they are");
const putOffSeq = "WRWW";
for (let i = 0; i < putOffSeq.length; i++) {
  ex = await exerciseFor(name.id, 1);
  if (putOffSeq[i] === "W") await click('[data-act="dont-know"]');
  else await click(`[data-act="choose"][data-i="${ex.options.findIndex((o) => o.ok)}"]`);
  await page.waitForSelector(putOffSeq[i] === "W" ? ".sheet.bad" : ".sheet.good");
  const offered = !!(await page.$('.sheet [data-act="snooze"]'));
  const last = i === putOffSeq.length - 1;
  check(offered === last, `${putOffSeq.slice(0, i + 1)}: “Отложить на час” ${last ? "offered" : "not offered"}`);
  if (!last) await click("#fb-next");
}
check(
  (await page.evaluate((id) => JSON.parse(localStorage.getItem("da1:v2:learn")).progress[id].wr, name.id)) === 0b1011,
  "the last answers are stored with the card: wr 0b1011",
);
const snoozeRow = await page.evaluate(() => {
  const s = document.querySelector('.sheet [data-act="snooze"]').getBoundingClientRect();
  const n = document.querySelector("#fb-next").getBoundingClientRect();
  return {
    beside: s.right <= n.left && Math.abs(s.top - n.top) < 1,
    primary: !!document.querySelector("#fb-next.primary"),
  };
});
check(snoozeRow.beside && snoozeRow.primary, "“Отложить на час” beside “Дальше”, which stays the primary button");
check(await noFocus(), "the sheet with “Отложить на час”: no button has the focus, Enter goes on");
await noOverflow("the sheet with “Отложить на час”");
await shot("snooze-offered");
const snoozedBefore = await progressOf(name.id);
const todayEx = () => page.evaluate(() => window.da1.state.days[window.da1.today()].exercises);
const exSnooze = await todayEx();
await click('.sheet [data-act="snooze"]');
await page.waitForSelector('#toast.show [data-act="undo-snooze"]');
const snoozed = await progressOf(name.id);
check(
  snoozed.snoozedUntilMs > (await page.evaluate(() => Date.now())) &&
    snoozed.recentWrongBits === undefined &&
    JSON.stringify({ ...snoozed, snoozedUntilMs: undefined }) ===
      JSON.stringify({ ...snoozedBefore, snoozedUntilMs: undefined, recentWrongBits: undefined }),
  "put off: snoozedUntilMs in an hour, recentWrongBits gone, the rest of the word's state as it was",
);
check((await todayEx()) === exSnooze, "putting off is no exercise of the day");
check((await current()).id !== name.id, "the run moves on to another card");
check((await text("#toast")).includes("Отложено на час"), "the toast says the card is put off");
await shot("snooze-toast");
await click('#toast [data-act="undo-snooze"]');
check(
  JSON.stringify(await progressOf(name.id)) === JSON.stringify(snoozedBefore),
  "undo restores the card, recentWrongBits too",
);
// dark: one more wrong answer, four of the last seven (the undo gave them back); Enter goes on and puts nothing off
await click('[data-act="close-run"]');
await pickTheme("dark");
await click('[data-act="go"][data-tab="learn"]');
await exerciseFor(name.id, 1);
await click('[data-act="dont-know"]');
await page.waitForSelector('.sheet.bad [data-act="snooze"]');
await shot("dark-snooze-offered");
await page.keyboard.press("Enter");
check(await sheetGone(), "Enter on the sheet with “Отложить на час” is “Дальше”");
check((await progressOf(name.id)).snoozedUntilMs === undefined, "… and puts nothing off");
await click('[data-act="close-run"]');
await pickTheme("system");
await click('[data-act="go"][data-tab="learn"]');

/* ---------------- guessed (DESIGN 25) ---------------- */

// a right answer brings “Наугад” beside “Дальше”; it counts the answer as “?” and goes on with no sheet
ex = await exerciseFor(name.id, 1);
const guessBefore = await progressOf(name.id);
const dayOf = () => page.evaluate(() => window.da1.state.days[window.da1.today()]);
const dayGuess = await dayOf();
await click(`[data-act="choose"][data-i="${ex.options.findIndex((o) => o.ok)}"]`);
await page.waitForSelector('.sheet.good [data-act="guessed"]');
const guessRow = await page.evaluate(() => {
  const s = document.querySelector('.sheet [data-act="guessed"]').getBoundingClientRect();
  const n = document.querySelector("#fb-next").getBoundingClientRect();
  return {
    beside: s.right <= n.left && Math.abs(s.top - n.top) < 1,
    primary: !!document.querySelector("#fb-next.primary"),
  };
});
check(guessRow.beside && guessRow.primary, "“Наугад” beside “Дальше”, which stays the primary button");
await noOverflow("the sheet with “Наугад”");
await shot("guessed-offered");
await click('.sheet [data-act="guessed"]');
check(await sheetGone(), "“Наугад” goes on with no sheet");
const guessed = await progressOf(name.id);
const dayGuessed = await dayOf();
check(
  guessed.step === 1 &&
    guessed.mistakes === 1 &&
    guessed.wrongAnswers === guessBefore.wrongAnswers + 1 &&
    dayGuessed.exercises === dayGuess.exercises + 1 &&
    dayGuessed.ok === dayGuess.ok,
  "… and counts the answer as “?”: one mistake at level 1, a wrong exercise of the day",
);
check((await current()).id !== name.id, "the run moves on to another card");
await click('[data-act="close-run"]');

/* ---------------- done for today, RANDOM ---------------- */

await page.evaluate(() => window.da1.restAll());
await page.waitForSelector(".done-card");
await shot("home-done");
// the last word in the queue: answering it ends the day
await exerciseFor(strasse.id, 5, 1);
await click('[data-act="article"][data-a="die"]');
await page.type("#answer", "strasse");
await page.keyboard.press("Enter");
await click("#fb-next");
await page.waitForSelector(".done-screen");
check(true, "done screen when every word rests");
await shot("done");
check(!!(await page.$('.done-screen ~ .stack [data-tab="drills"]')), "the done screen offers the drills");
await click('.done-screen ~ .stack [data-act="start"][data-mode="random"]');
ex = await current();
// RANDOM asks a verb with forms its sentence (DESIGN 11.2), any other word level 5 or 5a; the built-in sets have
// verbs with forms, so either can be drawn
const randomVerb = !!(await page.evaluate((id) => window.da1.conj(id), ex.id));
check(
  randomVerb ? ex.level === "fs" : ["5", "5a"].includes(ex.level),
  `RANDOM gives a verb its sentence, another word level 5 or 5a (${ex.id}: ${ex.level})`,
);
await knowTopRight("RANDOM");
await shot("random");
await click('[data-act="dont-know"]');
await page.waitForSelector(".sheet.bad");
check((await text(".sheet")).includes("снова в очереди"), "a RANDOM mistake sends the word back to learning");
await shot("random-wrong");
await click("#fb-next");
await click('[data-act="close-run"]');
await page.waitForSelector(".kpis");
await shot("home-after", true);
check((await text(".qrows")).includes("Отдыхают"), "queue summary on the home screen");

/* ---------------- drills: practice by topic (DESIGN 12) ---------------- */

// Every word of the default set is learned (restAll above), its verbs with forms among them: the forms topic is
// open. A drill counts in the day's statistics and keeps the learning state as it is.
{
  const td = await page.evaluate(() => window.da1.today());
  const dayOf = () => page.evaluate((d) => ({ ...window.da1.state.days[d] }), td);
  const learnNow = () => page.evaluate(() => JSON.stringify(window.da1.state.learn));
  const recordOf = (key) => page.evaluate((k) => window.da1.state.drills.forms?.[k] ?? null, key);
  const keyOf = (cur) => `${cur.id}|${cur.slot}`;
  const learnBefore = await learnNow();
  const dayBefore = await dayOf();
  // the learned words carry the memory of the review schedule, which a drill must leave as it is (DESIGN 14.9)
  check(
    await page.evaluate(() => {
      const learned = Object.values(window.da1.state.learn.progress).filter((e) => e.intervalDays >= 1);
      return (
        learned.length > 100 &&
        learned.every((e) => e.stability > 0 && e.difficulty >= 1 && typeof e.lastReviewDay === "string")
      );
    }),
    "the learned words have st, df and lr before the drill",
  );
  check(
    /Формы глаголов · Разговорная практика A1$/.test(await text('[data-act="go"][data-tab="drills"]')),
    "home: the drills button, speaking practice last",
  );
  await click('[data-act="go"][data-tab="drills"]');
  await page.waitForSelector('.drill-topic[data-topic="forms"]');
  check(
    !(await page.$eval('.drill-topic[data-topic="forms"]', (b) => b.disabled)) &&
      /\d+ (слов|слова|слово)/.test(await text('.drill-topic[data-topic="forms"]')),
    "the Drills screen: the forms topic with the number of its words",
  );
  await shot("drills");
  // speaking practice: an entry of the Drills screen, not a tab; its screen keeps Learn current and goes back to Drills
  check(
    (await text('.drill-speak[data-tab="speak"]')).includes("Разговорная практика A1") &&
      (await page.$$eval("#tabbar button", (bs) => bs.map((b) => b.dataset.tab).join())) ===
        "learn,words,stats,settings",
    "the Drills screen: speaking practice last; four tabs",
  );
  await click('.drill-speak[data-tab="speak"]');
  await page.waitForSelector('[data-act="speak-random"]');
  check(
    (await page.$eval("#tabbar [aria-current=page]", (b) => b.dataset.tab)) === "learn" &&
      (await text("h1.tb-title")) === "Разговорная практика A1",
    "the speak screen: its title, Learn current in the tab bar",
  );
  await shot("speak");
  await click('[data-act="go"][data-tab="drills"]');
  await page.waitForSelector('.drill-topic[data-topic="forms"]');
  await click('.drill-topic[data-topic="forms"]');
  let cur = await current();
  check(
    cur.level === "ft" && cur.sit.slots.length === 1 && cur.sit.slots[0] === cur.slot,
    `a drill of forms asks one person, typed (${cur.id} ${cur.slot})`,
  );
  check((await text(".badge.lv")) === "Формы глаголов", "the badge is the topic's name, without a level");
  check(!(await page.$(".know-btn")) && !(await page.$(".sitbar")), "no “I know this”, no row of persons");
  await shot("drill-forms");
  await noOverflow("drill");

  // right: confirmed in place, the next exercise by itself
  await page.type("#answer", cur.target);
  await page.keyboard.press("Enter");
  await page.waitForSelector("#answer.ok");
  check(
    !(await page.$(".sheet")) && (await text(".fprompt .gap.ok")) === cur.target,
    "a right answer: no sheet, the form shown in place",
  );
  await snap("drill-right");
  check((await recordOf(keyOf(cur)))?.lastWrong === 0, "the item's record: answered right");
  await page.waitForFunction(() => !document.querySelector(".drill-tap"), { timeout: 2000 });
  const second = await current();
  check(second.id !== cur.id, `the next exercise came by itself, another verb (${second.id} ${second.slot})`);

  // right again, and a tap moves on at once
  await page.type("#answer", second.target);
  await page.keyboard.press("Enter");
  await page.waitForSelector(".drill-tap");
  await page.$eval(".drill-tap", (el) => el.click());
  check(!(await page.$(".drill-tap")) && (await current()).id !== second.id, "a tap moves on at once");

  // wrong: the sheet with the right form against the given one and the table, the person marked
  cur = await current();
  await page.type("#answer", "xyzt");
  await page.keyboard.press("Enter");
  await page.waitForSelector(".sheet.bad");
  check(
    (await text(".sheet .compare .yours")) === "xyzt" && (await text(".sheet .compare dd:last-of-type")) === cur.target,
    "a wrong answer: the sheet shows the given form against the right one",
  );
  check(!!(await page.$(".sheet .ftable tr.need")), "the sheet has the table of forms with the person marked");
  await shot("drill-wrong");
  check((await recordOf(keyOf(cur)))?.lastWrong === 1, "the item's record: answered wrong");
  await click("#fb-next");
  // "?" counts as wrong
  const unknown = await current();
  await click('[data-act="dont-know"]');
  await page.waitForSelector(".sheet.bad");
  check((await recordOf(keyOf(unknown)))?.wrongAnswers === 1, "“?” is a wrong answer");
  await click("#fb-next");

  const dayAfter = await dayOf();
  check(
    dayAfter.exercises === dayBefore.exercises + 4 && dayAfter.ok === dayBefore.ok + 2,
    "the day counts four exercises, two right",
  );
  check(
    (await learnNow()) === learnBefore,
    "the learning state, stability, difficulty and lastReviewDay included, is unchanged by the drill",
  );
  check(
    await page.evaluate(() => localStorage.getItem("da1:v2:drills") === JSON.stringify(window.da1.exportData().drills)),
    "the records are stored at once",
  );
  await click('[data-act="close-run"]');
  await page.waitForSelector('.drill-topic[data-topic="forms"]');
  check(
    (await text('.drill-topic[data-topic="forms"]')).includes("с ошибкой: 2"),
    "closing the run returns to the Drills screen, which counts the items answered wrong",
  );
  await shot("drills-missed");

  // dark
  await pickTheme("dark");
  await page.evaluate(() => (location.hash = "drills"));
  await page.waitForSelector(".drill-topic");
  await shot("dark-drills");
  await click('.drill-topic[data-topic="forms"]');
  cur = await current();
  await shot("dark-drill-forms");
  await page.type("#answer", cur.target);
  await page.keyboard.press("Enter");
  await page.waitForSelector("#answer.ok");
  await snap("dark-drill-right");
  await page.waitForFunction(() => !document.querySelector(".drill-tap"), { timeout: 2000 });
  await click('[data-act="dont-know"]');
  await page.waitForSelector(".sheet.bad");
  await shot("dark-drill-wrong");
  await click("#fb-next");
  await click('[data-act="close-run"]');
  await pickTheme("system");
  await click('[data-act="go"][data-tab="learn"]');
}

// A topic with fewer than DRILL_MIN items: shown disabled with its count, and no drills button on the home screen.
{
  const p = await freshProfile("drills, too few");
  const verb = firstWords.find((w) => w.conj && Object.keys(w.conj).length < 5);
  // a verb that dropped out of its review stage keeps its memory (DESIGN 14.3) but is not learned: no items
  const dropped = firstWords.find((w) => w.conj && Object.keys(w.conj).length === 5);
  await p.evaluate(
    (id, out) => {
      window.da1.setLevel(id, 7);
      // learned today without a wrong answer: first("good")
      const lr = window.da1.today();
      Object.assign(window.da1.state.learn.progress[id], {
        intervalDays: 1,
        answers: 6,
        stability: 2.3065,
        difficulty: 2.1181,
        lastReviewDay: lr,
      });
      window.da1.setLevel(out, 6);
      Object.assign(window.da1.state.learn.progress[out], {
        intervalDays: 0,
        answers: 20,
        wrongAnswers: 3,
        stability: 9.4,
        difficulty: 4.2,
        lastReviewDay: "2026-01-05",
      });
      location.hash = "drills";
    },
    verb.id,
    dropped.id,
  );
  await p.waitForSelector('.drill-topic[data-topic="forms"]');
  const topic = await p.$eval('.drill-topic[data-topic="forms"]', (b) => ({ off: b.disabled, text: b.textContent }));
  check(
    topic.off && topic.text.includes("1 слово"),
    `too few items: the topic is disabled with its count (${verb.w}; ${dropped.w}, dropped out, not counted)`,
  );
  await snap("drills-disabled", p);
  await p.evaluate(() => (location.hash = "learn"));
  await p.waitForSelector(".kpis");
  check(
    (await p.$eval('[data-tab="drills"] small', (b) => b.textContent.trim())) === "Разговорная практика A1",
    "too few items: the drills button names only speaking practice",
  );
  await p.close();
}

/* ---------------- Home's last seven days and its practice (DESIGN 24) ---------------- */

// A fresh profile with every word learned, `due` of them due today, and the skills `skills(nouns, verbs, today, now)`
// gives; Home drawn again. 375 px wide, as the smaller iPhones.
async function todayProfile(name, due, skills) {
  const p = await freshProfile(name);
  await p.setViewport({ width: 375, height: 844, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  const nouns = firstWords.filter((w) => w.pos === "noun" && w.a?.length).map((w) => w.id);
  const verbs = firstWords.filter((w) => w.conj).map((w) => w.id);
  const [today, now] = await p.evaluate(() => [window.da1.today(), Date.now()]);
  await p.evaluate(
    (due, skills) => {
      window.da1.restAll();
      const today = window.da1.today();
      for (const id of window.da1.order().slice(0, due)) window.da1.state.learn.progress[id].due = today;
      window.da1.state.skills = skills;
      location.hash = "stats";
    },
    due,
    skills(nouns, verbs, today, now),
  );
  await p.waitForSelector(".kpis.five");
  await p.evaluate(() => (location.hash = "learn"));
  await p.waitForSelector(".due-line");
  return p;
}
const tapIn = async (p, sel) => {
  await p.waitForSelector(sel, { visible: true, timeout: 5000 });
  await p.$eval(sel, (el) => el.click());
  await sleep(60);
};

// Populated: 17 of 25 articles this week, six nouns last answered wrong; verb forms 9 of 12. Home shows both rows, the
// practice of the six misses; a row opens the statistics at its skill; the practice runs to its summary and leaves
// learn as it was.
{
  const p = await todayProfile("today, populated", 5, (nouns, verbs, today, now) => ({
    articles: {
      days: { [today]: { n: 25, ok: 17 } },
      last: Object.fromEntries(nouns.slice(0, 10).map((id, i) => [id, { d: today, t: now - i, x: i < 6 ? 1 : 0 }])),
    },
    forms: {
      days: { [today]: { n: 12, ok: 9 } },
      last: Object.fromEntries(verbs.slice(0, 3).map((id) => [`${id}|du`, { d: today, t: now - 100, x: 0 }])),
    },
  }));
  const rows = await p.$$eval(".week-row", (bs) => bs.map((b) => b.textContent.replace(/\s+/g, " ").trim()));
  check(
    rows.join(" | ") === "Артикли17 из 25 · 68% | Формы глаголов9 из 12 · 75%",
    `Home: a row per skill, right of first answers and the accuracy (${rows.join(" | ")})`,
  );
  check((await p.$eval(".due-line", (e) => e.textContent.trim())) === "К повторению: 5 слов", "Home: the words due");
  check(
    (await p.$eval(".practice", (e) => e.textContent.replace(/\s+/g, " ").trim())).startsWith(
      "Повторить артикли Недавние ошибки: 6",
    ),
    "Home: the practice of the six misses",
  );
  check(!(await p.$(".week .btn.primary")), "Home: the practice's button is not filled (“learn” stays the one)");
  await shot("today-home", true, p);
  await noOverflow("Home with the last seven days, 375 px", p);
  await media(p, "dark");
  await shot("dark-today-home", true, p);
  await media(p);
  await p.setViewport({ width: 320, height: 844, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  await shot("today-home-320", true, p);
  await noOverflow("Home with the last seven days, 320 px", p);
  await p.setViewport({ width: 375, height: 844, deviceScaleFactor: 1, isMobile: true, hasTouch: true });

  // a row: the statistics, at its skill, with the misses listed
  await tapIn(p, '.week-row[data-topic="articles"]');
  await p.waitForSelector("#skill-articles");
  await sleep(150);
  const top = await p.$eval("#skill-articles", (e) => e.getBoundingClientRect().top);
  check(top >= 0 && top < 300, `a row opens the statistics at its skill (top ${Math.round(top)})`);
  check((await p.$$("#skill-articles .missed li")).length === 6, "the statistics list the six misses");
  await shot("today-stats", false, p);

  // the practice: the first answer wrong, the rest right, to the summary
  await tapIn(p, '[data-act="go"][data-tab="learn"]');
  const learnBefore = await p.evaluate(() => JSON.stringify(window.da1.state.learn));
  await tapIn(p, '[data-act="practice"]');
  const asked = new Set();
  for (let i = 0; i < 30 && !(await p.$(".practice-done")); i++) {
    const cur = await p.evaluate(() => JSON.parse(JSON.stringify(window.da1.current())));
    asked.add(cur.id);
    const a = i === 0 ? cur.art.options.find((o) => !cur.art.right.includes(o)) : cur.art.right[0];
    await tapIn(p, `[data-act="art-answer"][data-a="${a}"]`);
    if (i === 0) {
      await p.waitForSelector(".sheet.bad");
      await tapIn(p, "#fb-next");
    } else await p.waitForFunction(() => !document.querySelector(".drill-tap"), { timeout: 3000 });
  }
  const tally = await p.$$eval(".practice-done .tally b", (bs) => bs.map((b) => b.textContent.trim()));
  check(
    asked.size === 6 && tally.join() === "5,1",
    `the practice asks the six misses; right the first time 5, fixed 1 (${asked.size}; ${tally.join()})`,
  );
  check(
    (await p.evaluate(() => JSON.stringify(window.da1.state.learn))) === learnBefore,
    "the practice leaves learn (every schedule) as it was",
  );
  await shot("today-practice-done", false, p);
  await media(p, "dark");
  await shot("dark-today-practice-done", false, p);
  await media(p);
  await tapIn(p, '.practice-done ~ .stack [data-act="close-run"]');
  await p.waitForSelector(".due-line");
  check(!(await p.$(".practice")), "back on Home: no practice once every miss is right");
  await p.close();
}

// Empty: nothing answered, nothing due: no rows, "Nothing to review today", "learn" stays.
{
  const p = await freshProfile("today, empty");
  await p.setViewport({ width: 375, height: 844, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  await p.evaluate(() => (location.hash = "stats"));
  await p.waitForSelector(".kpis.five");
  await p.evaluate(() => (location.hash = "learn"));
  await p.waitForSelector(".due-line");
  check(
    (await p.$eval(".due-line", (e) => e.textContent.trim())) === "На сегодня повторений нет" &&
      !(await p.$(".week")) &&
      !!(await p.$('[data-act="start"][data-mode="learn"]')),
    "Home, nothing answered or due: no rows, nothing to review, “learn” offered",
  );
  await shot("today-home-empty", false, p);
  await media(p, "dark");
  await shot("dark-today-home-empty", false, p);
  await p.close();
}

// Sparse: six answers this week: no row on Home, the counts alone in the statistics.
{
  const p = await todayProfile("today, sparse", 0, (nouns, verbs, today, now) => ({
    articles: {
      days: { [today]: { n: 6, ok: 4 } },
      last: Object.fromEntries(nouns.slice(0, 4).map((id, i) => [id, { d: today, t: now - i, x: i < 2 ? 1 : 0 }])),
    },
  }));
  check(!(await p.$(".week")), "sparse: no row on Home");
  await shot("today-home-sparse", false, p);
  await media(p, "dark");
  await shot("dark-today-home-sparse", false, p);
  await media(p);
  await p.evaluate(() => (location.hash = "stats"));
  await p.waitForSelector("#skill-articles");
  const line = await p.$eval("#skill-articles .label", (e) => e.textContent.replace(/\s+/g, " ").trim());
  check(line === "Артикли 4 из 6", `sparse: the statistics show the counts alone (${line})`);
  await p.close();
}

// The articles topic: every learned noun with an article, asked with the article exercise (DESIGN 13).
{
  const learnNow = () => page.evaluate(() => JSON.stringify(window.da1.state.learn));
  const recordOf = (key) => page.evaluate((k) => window.da1.state.drills.articles?.[k] ?? null, key);
  const learnBefore = await learnNow();
  await page.evaluate(() => (location.hash = "drills"));
  await page.waitForSelector('.drill-topic[data-topic="articles"]');
  check(
    (await page.$$eval(".drill-topic", (bs) => bs.map((b) => b.dataset.topic))).join() === "articles,forms",
    "the Drills screen: articles, then verb forms",
  );
  const nouns = firstWords.filter((w) => w.pos === "noun" && w.a?.length).length;
  check(
    !(await page.$eval('.drill-topic[data-topic="articles"]', (b) => b.disabled)) &&
      (await text('.drill-topic[data-topic="articles"]')).includes(String(nouns)),
    `the articles topic with the number of its nouns (${nouns})`,
  );
  await shot("drills-both");
  await click('.drill-topic[data-topic="articles"]');
  let cur = await current();
  check(cur.screen === "art" && !!cur.art, `an articles drill asks the article exercise (${cur.id})`);
  check((await text(".badge.lv")) === "Артикли", "the badge is the topic's name, not “Артикль”");
  check(!(await page.$(".know-btn")) && !(await page.$(".sitbar")), "articles drill: no “I know this”, no persons");
  await shot("drill-articles");
  await noOverflow("articles drill");

  // right: the answered state stays visible, no sheet, the next noun by itself
  await click(`[data-act="art-answer"][data-a="${cur.art.right[0]}"]`);
  check(
    !(await page.$(".sheet")) &&
      !!(await page.$(".drill-tap")) &&
      (await text(".art-word .gap")) === cur.art.right.join("/") &&
      !!(await page.$(`.art-pick .art.ok[data-a="${cur.art.right[0]}"]`)),
    "articles drill, right: the article in the gap, its button green, no sheet",
  );
  await snap("drill-articles-right");
  check((await recordOf(cur.id))?.lastWrong === 0, "articles drill: the record of the noun, answered right");
  await page.waitForFunction(() => !document.querySelector(".drill-tap"), { timeout: 2000 });
  const next = await current();
  check(next.screen === "art" && next.id !== cur.id, `articles drill: the next noun came by itself (${next.id})`);

  // wrong: the sheet, the tapped article against the whole word
  cur = next;
  const wrongPick = ["der", "die", "das"].find((a) => !cur.art.right.includes(a));
  await click(`[data-act="art-answer"][data-a="${wrongPick}"]`);
  await page.waitForSelector(".sheet.bad");
  check(
    (await text(".sheet .compare .yours")).startsWith(wrongPick + " ") &&
      !!(await page.$(`.art-pick .art.bad[data-a="${wrongPick}"]`)),
    "articles drill, wrong: the sheet with the tapped article, the pick red",
  );
  await shot("drill-articles-wrong");
  check((await recordOf(cur.id))?.lastWrong === 1, "articles drill: the record of the noun, answered wrong");
  await click("#fb-next");
  // "?" is wrong too
  cur = await current();
  await click('[data-act="dont-know"]');
  await page.waitForSelector(".sheet.bad");
  check((await recordOf(cur.id))?.wrongAnswers === 1, "articles drill: “?” is a wrong answer");
  await click("#fb-next");

  // the close button during the pause after a right answer closes the run (a real tap, through the overlay)
  cur = await current();
  await click(`[data-act="art-answer"][data-a="${cur.art.right[0]}"]`);
  await page.waitForSelector(".drill-tap");
  await page.click('.focus-top [data-act="close-run"]');
  await sleep(900);
  check(
    !(await page.evaluate(() => window.da1.current())) && !!(await page.$('.drill-topic[data-topic="articles"]')),
    "the close button during the pause closes the run: back on the Drills screen",
  );
  check((await learnNow()) === learnBefore, "articles drill: the learning state, st, df and lr included, is unchanged");

  // dark
  await pickTheme("dark");
  await page.evaluate(() => (location.hash = "drills"));
  await page.waitForSelector('.drill-topic[data-topic="articles"]');
  await shot("dark-drills-both");
  await click('.drill-topic[data-topic="articles"]');
  cur = await current();
  await shot("dark-drill-articles");
  await click(`[data-act="art-answer"][data-a="${cur.art.right[0]}"]`);
  await snap("dark-drill-articles-right");
  await page.waitForFunction(() => !document.querySelector(".drill-tap"), { timeout: 2000 });
  cur = await current();
  await click(`[data-act="art-answer"][data-a="${["der", "die", "das"].find((a) => !cur.art.right.includes(a))}"]`);
  await page.waitForSelector(".sheet.bad");
  await shot("dark-drill-articles-wrong");
  await click("#fb-next");
  await click('[data-act="close-run"]');
  await pickTheme("system");
  await click('[data-act="go"][data-tab="learn"]');
}

/* ---------------- words ---------------- */

await click('[data-act="go"][data-tab="words"]');
await page.waitForSelector(".wrow");
// a filter tapped within the search's 150 ms: the list is that of the search typed
await page.$eval("#word-search", (el) => {
  el.value = "sehens";
  el.dispatchEvent(new Event("input", { bubbles: true }));
  document.querySelector('[data-act="word-filter"][data-f="all"]').click();
});
check(
  (await page.$$eval(".wrow", (els) => els.map((el) => el.dataset.id))).join() === sehens.id,
  "a filter tapped right after typing keeps the search",
);
// the back gesture within the search's 150 ms: the search is kept for the return
await page.$eval("#word-search", (el) => {
  el.value = "sehe";
  el.dispatchEvent(new Event("input", { bubbles: true }));
  location.hash = "learn";
});
await page.waitForSelector('[data-act="start"]');
await click('[data-act="go"][data-tab="words"]');
await page.waitForSelector("#word-search");
check(
  (await page.$eval("#word-search", (el) => el.value)) === "sehe" &&
    (await page.$$eval(".wrow", (els) => els.map((el) => el.dataset.id))).includes(sehens.id) &&
    (await page.$$eval(".wrow", (els) => els.length)) < 10,
  "the address bar routing right after typing keeps the search",
);
await page.$eval("#word-search", (el) => {
  el.value = "";
  el.dispatchEvent(new Event("input", { bubbles: true }));
});
await sleep(400);
check((await text("#word-list .note")).includes(String(defaultSet.count)), "word list has the enabled set");
await shot("words");
await page.type("#word-search", "sehens");
await sleep(400);
check((await page.$$(".wrow")).length === 1, "search finds Sehenswürdigkeit (without umlaut typed)");
await click('[data-act="open-word"]');
await page.waitForSelector(".wcard");
// Words tapped from another tab shows the card still open and lets go of the focus: Enter does not tap Words again
// (Words on Words closes the card)
await click('[data-act="go"][data-tab="learn"]');
await tap('[data-act="go"][data-tab="words"]');
check((await noFocus()) && !!(await page.$(".wcard")), "a tapped tab keeps no focus; the word's card is still open");
await page.keyboard.press("Enter");
await sleep(100);
check(!!(await page.$(".wcard")), "… Enter after it leaves the card open");
const cardHints = await page.$$eval(".examples li", (lis) => lis.map((li) => !!li.querySelector(".hint-btn")));
check(!cardHints[0] && cardHints.slice(1).every(Boolean), "word card: a light bulb on each translated example");
await click(".examples li:nth-child(2) .hint-btn");
check(
  (await text(".examples li:nth-child(2) .tr")) === `RU ${hintWords.sehens.id} 1`,
  "word card: it shows that example's translation",
);
await shot("word-card", true);
await noOverflow("word card");
const sehensBefore = JSON.stringify(await progressOf(sehens.id));
await click('[data-act="relearn"]');
check((await text(".wcard")).includes("новое"), "learn again makes the word new");
await page.waitForSelector('#toast.show [data-act="undo-reset"]');
check((await text("#toast")).includes("снова новое"), "learn again: a toast with an undo");
await click('#toast [data-act="undo-reset"]');
check(
  JSON.stringify(await progressOf(sehens.id)) === sehensBefore && !(await text(".wcard")).includes("новое"),
  "learn again: the undo puts the word back exactly as it was",
);
await click('[data-act="relearn"]');
check((await text('[data-act="know"]')) === "Уже знаю", "the word page's button has the exercise button's name");
await page.click('[data-act="know"]');
await sleep(60);
const sehensKnown = await progressOf(sehens.id);
check(
  sehensKnown.intervalDays >= 2 && sehensKnown.intervalDays <= 4 && sehensKnown.stability === 8.2956,
  "I know this on the word card does the same",
);
// the tapped button keeps no focus (the card is drawn anew): Enter does not mark the word again with a new
// rest, which would also leave the toast's undo with the first mark
await page.keyboard.press("Enter");
await sleep(100);
check(
  JSON.stringify(await progressOf(sehens.id)) === JSON.stringify(sehensKnown),
  "Enter after “I know this” on the word card marks nothing again",
);
check((await text(".wcard")).includes("выучено · отдыхает до"), "the card shows it learned, resting until its day");
// mastered from a rest of three weeks (DESIGN 14.4)
await page.evaluate((id) => {
  const d = new Date(window.da1.today() + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + 21);
  Object.assign(window.da1.state.learn.progress[id], { intervalDays: 21, due: d.toISOString().slice(0, 10) });
  localStorage.setItem("da1:v2:learn", JSON.stringify(window.da1.exportData().learn)); // stored as the app stores it
}, sehens.id);
await click('[data-act="close-word"]');
await click('[data-act="open-word"]');
await page.waitForSelector(".wcard");
check((await text(".wcard")).includes("освоено"), "a rest of 21 days: mastered");
await click('[data-act="close-word"]');

/* ---------------- swiping a row of the word list (DESIGN 7) ---------------- */

// Real touch input (Chrome's own gesture handling): a sideways move swipes the row, an upward one scrolls.
{
  const row = (id) => `.wrow[data-id="${id}"]`;
  const offset = (id) => page.$eval(row(id), (el) => el.style.transform);
  const exists = async (sel) => !!(await page.$(sel));
  // the page's next rendered frame and the task after it: what the page does once a state shows (a hash change, a
  // redraw) has happened by then, so a check that something did not happen reads after it
  const frame = () => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => setTimeout(r))));
  const scrollY = () => page.evaluate(() => window.scrollY);
  const setFilter = async (f) => {
    await click(`[data-act="word-filter"][data-f="${f}"]`);
    await page.waitForSelector(".wrow");
  };
  const setSearch = async (term) => {
    await page.$eval(
      "#word-search",
      (el, v) => {
        el.value = v;
        el.dispatchEvent(new Event("input", { bubbles: true }));
      },
      term,
    );
    await sleep(300);
  };
  // the id of the first row below the middle of the screen
  const rowAtMiddle = () =>
    page.evaluate(
      () =>
        [...document.querySelectorAll(".wrow")].find((el) => el.getBoundingClientRect().top >= innerHeight / 2).dataset
          .id,
    );
  // a touch from one side of the row by dx (and dy); without `end` the finger stays down
  const swipeRow = async (id, dx, { dy = 0, end = true } = {}) => {
    const b = await (await page.$(row(id))).boundingBox();
    const x0 = dx < 0 ? b.x + b.width - 30 : b.x + 30,
      y0 = b.y + b.height / 2;
    await page.touchscreen.touchStart(x0, y0);
    for (let i = 1; i <= 12; i++) await page.touchscreen.touchMove(x0 + (dx * i) / 12, y0 + (dy * i) / 12);
    if (end) {
      await page.touchscreen.touchEnd();
      await sleep(350);
    }
  };
  // a click with the mouse (pointerdown, then click): Chrome sends no click for a touch tap this soon after a swipe
  const mouseOn = async (sel) => {
    const b = await (await page.$(sel)).boundingBox();
    await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
  };
  const tapOn = async (sel, dx = 0) => {
    const b = await (await page.$(sel)).boundingBox();
    await page.touchscreen.tap(b.x + b.width / 2 + dx, b.y + b.height / 2);
    await sleep(350);
  };
  const noSideScroll = async (where) =>
    check(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      `swipe: no sideways scroll of the page (${where})`,
    );
  const count = () => text("#word-list .note");

  // every word has been started by now: 30 of them are made new for this part and put back after it
  const madeNew = await page.evaluate(() => {
    const learn = window.da1.state.learn;
    const ids = window.da1
      .order()
      .filter((id) => learn.progress[id])
      .slice(-30);
    const saved = Object.fromEntries(ids.map((id) => [id, learn.progress[id]]));
    for (const id of ids) delete learn.progress[id];
    localStorage.setItem("da1:v2:learn", JSON.stringify(window.da1.exportData().learn));
    return saved;
  });
  await toastGone(); // the card toast
  await click('[data-act="go"][data-tab="words"]');
  await setSearch("");
  await setFilter("new");
  check((await page.$$(".wrow")).length === 30, "swipe: 30 new words in the list");
  await page.evaluate(() => window.scrollTo(0, 600));
  await sleep(200);
  const y0 = await scrollY();
  const fresh = await rowAtMiddle();
  const countBefore = await count();

  // a short swipe left: the row stays open with "Уже знаю" in view
  await swipeRow(fresh, -130);
  check((await offset(fresh)) === "translateX(-96px)", "swipe: a short swipe left leaves the row open");
  const knowBtn = `.wrows li:has(> ${row(fresh)}) .wact.know`;
  check(
    (await text(knowBtn)) === "Уже знаю" &&
      (await page.$eval(knowBtn, (el) => Math.round(el.getBoundingClientRect().width))) === 96,
    "swipe: the green Уже знаю button is in view at the right edge",
  );
  check(!(await exists(".wcard")) && (await scrollY()) === y0, "swipe: the word does not open, the list stays put");
  await noSideScroll("open row");
  await shot("words-swipe-know");
  // a tap on the button marks the word learned; the row leaves the "new" list, the list keeps its place
  await tapOn(knowBtn);
  const knownEntry = await progressOf(fresh);
  check(knownEntry?.intervalDays >= 1, "swipe: a tap on Уже знаю marks the word learned");
  await page.waitForSelector('#toast.show [data-act="undo-known"]');
  check(
    !(await exists(row(fresh))) && (await count()) !== countBefore,
    "swipe: the word leaves the list of new words (the filter no longer matches)",
  );
  check(
    (await scrollY()) === y0 &&
      (await page.$eval('[data-act="word-filter"][data-f="new"]', (el) => el.ariaPressed)) === "true",
    "swipe: the list keeps its scroll position and filter",
  );
  await click('#toast [data-act="undo-known"]');
  check(
    (await progressOf(fresh)) === null && (await exists(row(fresh))) && (await count()) === countBefore,
    "swipe: undo makes the word new again, back in the list",
  );
  check((await scrollY()) === y0, "swipe: undo keeps the scroll position");
  // the toast's undo clicked as a full swipe's row slides out (200 ms, with motion): the swipe's action waits for
  // the click, so the undo takes back the word of the toast clicked (the swipe before), and then the swipe acts. Which
  // toast showed at the click is read as the click starts (a slow machine may let the swipe act first, even between
  // the mouse's press and its click).
  {
    await page.emulateMediaFeatures([]); // motion, also with E2E_STILL
    const first = await rowAtMiddle();
    const second = await page.$eval(`.wrows li:has(> ${row(first)}) + li .wrow`, (el) => el.dataset.id);
    const stateOf = () =>
      page.evaluate(
        (ids) => JSON.stringify([ids.map((id) => window.da1.state.learn.progress[id]), window.da1.state.days]),
        [first, second],
      );
    const stateBefore = await stateOf();
    await swipeRow(first, -320);
    await page.waitForSelector('#toast.show [data-act="undo-known"]');
    check((await progressOf(first))?.intervalDays >= 1, "swipe: a full swipe left marks the word learned");
    // on window, capturing: before any listener of the page
    await page.evaluate((id) => {
      addEventListener(
        "click",
        (e) => {
          if (e.target.closest?.("#toast")) window.e2eSwipedAtTap ??= !!window.da1.state.learn.progress[id];
        },
        true,
      );
    }, second);
    await swipeRow(second, -320, { end: false });
    await page.touchscreen.touchEnd();
    await mouseOn('#toast [data-act="undo-known"]');
    // the click is done, and so is the swipe (its 200 ms), unless it acted before the click and was undone by it;
    // never so (the undo took back the swipe's word as it acted first): the check fails
    const settled = await page
      .waitForFunction(
        (id) => window.e2eSwipedAtTap !== undefined && (window.e2eSwipedAtTap || !!window.da1.state.learn.progress[id]),
        { timeout: 3000 },
        second,
      )
      .then(
        () => true,
        () => false,
      );
    const swipedFirst = await page.evaluate(() => window.e2eSwipedAtTap);
    const [undone, kept] = swipedFirst ? [second, first] : [first, second];
    const ok = settled && (await progressOf(undone)) === null && (await progressOf(kept))?.intervalDays >= 1;
    check(
      ok,
      `swipe: the toast's undo clicked as a full swipe ends takes back the toast's word (${swipedFirst ? "the swipe's" : "the one before"}), the swipe acts`,
    );
    if (await page.$('#toast.show [data-act="undo-known"]')) await click('#toast [data-act="undo-known"]');
    // what a failed check leaves (a word still learned, the day's count) is put back, so the test goes on; after a
    // check that passed, the two undos leave the state as it was, and anything else is a difference the later
    // shots show
    if (!ok) {
      await page.evaluate(
        (ids, saved) => {
          const S = window.da1.state;
          const [entries, days] = JSON.parse(saved);
          ids.forEach((id, i) => (entries[i] ? (S.learn.progress[id] = entries[i]) : delete S.learn.progress[id]));
          for (const d of Object.keys(S.days)) delete S.days[d];
          Object.assign(S.days, days);
          const stored = window.da1.exportData(); // learn and days with their stored keys
          localStorage.setItem("da1:v2:learn", JSON.stringify(stored.learn));
          localStorage.setItem("da1:v2:days", JSON.stringify(stored.days));
        },
        [first, second],
        stateBefore,
      );
      await setFilter("new");
    }
    await media(page);
  }

  // a new word does not move to the right
  await swipeRow(fresh, 150);
  check(
    (await offset(fresh)) === "" && !(await exists(".wact.reset")) && (await progressOf(fresh)) === null,
    "swipe: a new word cannot be swiped right",
  );
  // a move more up than sideways scrolls the list and swipes nothing
  await swipeRow(fresh, -40, { dy: -160 });
  check(
    (await offset(fresh)) === "" &&
      !(await exists(".wrows li.swiped")) &&
      !(await exists(".wcard")) &&
      (await progressOf(fresh)) === null,
    "swipe: a move more up than sideways swipes nothing",
  );
  check((await scrollY()) > y0, "swipe: … and scrolls the list as before");
  // a scroll of the list closes an open row
  const other = await rowAtMiddle();
  await swipeRow(other, -130);
  check((await offset(other)) === "translateX(-96px)", "swipe: open again");
  await page.evaluate(() => window.scrollBy(0, 120));
  await until(async () => (await offset(other)) === "");
  check((await offset(other)) === "", "swipe: a scroll of the list closes the open row");
  // a search typed (no tap) draws the list anew: an open row is closed, also when the
  // search takes it out of the list and back. At the top of the list, so the search moves no scroll (a scroll
  // closes an open row anyway)
  {
    await page.evaluate(() => window.scrollTo(0, 0));
    await sleep(200);
    const typedRow = await page.$eval(".wrow", (el) => el.dataset.id);
    const w = await page.evaluate((id) => window.da1.byId(id).w.toLowerCase(), typedRow);
    const closed = async () => (await offset(typedRow)) === "" && !(await exists(".wrows .wact"));
    const rowIds = () => page.$$eval(".wrow", (els) => els.map((el) => el.dataset.id).join());
    const listBefore = await rowIds();
    // the keys typed, then the list's redraw 150 ms after the last one: until `drawn` holds, which only the redraw
    // can make true (the open row closed, or gone, or the whole list back); whether it did
    const type = async (keys, drawn) => {
      await page.focus("#word-search");
      for (const k of keys) await (k.length === 1 ? page.keyboard.type(k) : page.keyboard.press(k));
      return until(drawn);
    };
    const listBack = async () => (await rowIds()) === listBefore;
    await swipeRow(typedRow, -130);
    check((await offset(typedRow)) === "translateX(-96px)", "swipe: open before a search is typed");
    await type([...w.slice(0, 4)], async () => (await exists(row(typedRow))) && (await closed()));
    check(
      (await scrollY()) === 0 && (await exists(row(typedRow))) && (await closed()),
      "swipe: a search typed that keeps the open row closes it",
    );
    check(await type(Array(4).fill("Backspace"), listBack), "swipe: … the search taken back, the whole list is back");
    await swipeRow(typedRow, -130);
    // another word of the list (plain letters) that the open row's word and gloss do not contain: the list stays,
    // with that word, and the open row leaves it
    const otherWord = await page.$$eval(
      ".wrow",
      (els, id) => {
        const of = (x) => window.da1.byId(x);
        const own = of(id);
        return els
          .map((el) => of(el.dataset.id).w.toLowerCase())
          .find((v) => /^[a-z]{3,}$/.test(v) && !own.w.toLowerCase().includes(v) && !own.ru.toLowerCase().includes(v));
      },
      typedRow,
    );
    await type([...otherWord], async () => !(await exists(row(typedRow))));
    check(
      !(await exists(row(typedRow))) && (await page.$$(".wrow")).length > 0,
      `swipe: a search typed takes the open row out of the list, which stays (${otherWord})`,
    );
    await type(Array(otherWord.length).fill("Backspace"), listBack);
    check(
      (await page.$eval("#word-search", (el) => el.value)) === "" && (await exists(row(typedRow))) && (await closed()),
      "swipe: … and back: the row comes back closed, without its buttons",
    );
    await page.evaluate(() => document.activeElement?.blur());
  }
  // a tap on the open row closes it and does not open the word
  const tapped = await rowAtMiddle();
  await swipeRow(tapped, -130);
  await tapOn(row(tapped), -60);
  check(
    (await offset(tapped)) === "" && !(await exists(".wcard")),
    "swipe: a tap on the open row closes it, the word does not open",
  );
  // a swipe of another row closes the open one
  await swipeRow(tapped, -130);
  const next = await page.$eval(`.wrows li:has(> ${row(tapped)}) + li .wrow`, (el) => el.dataset.id);
  await swipeRow(next, -130);
  check(
    (await offset(tapped)) === "" && (await offset(next)) === "translateX(-96px)",
    "swipe: a swipe of another row closes the open one",
  );
  // a tap on a closed row opens the word as before
  const y1 = await scrollY();
  await tapOn(row(tapped));
  check(
    (await exists(".wcard")) && (await text(".wcard .wde")).length > 0,
    "swipe: a tap on a closed row opens the word",
  );
  await click('[data-act="close-word"]');
  check((await scrollY()) === y1, "swipe: back from the word, the list is where it was");
  check(!(await exists(".wrows .wact")), "swipe: back from the word, no row keeps its swipe buttons");
  // with the mouse: a drag opens the row, and the click after the drag does not open the word
  {
    const b = await (await page.$(row(tapped))).boundingBox();
    const y = b.y + b.height / 2;
    await page.mouse.move(b.x + b.width - 30, y);
    await page.mouse.down();
    for (let i = 1; i <= 10; i++) await page.mouse.move(b.x + b.width - 30 - 13 * i, y);
    await page.mouse.up();
    await until(async () => (await offset(tapped)) === "translateX(-96px)");
    await frame();
    check(
      (await offset(tapped)) === "translateX(-96px)" && !(await exists(".wcard")),
      "swipe: a mouse drag opens the row and does not open the word",
    );
    await page.mouse.click(b.x + 60, y);
    await until(async () => (await offset(tapped)) === "");
    await frame();
    check((await offset(tapped)) === "" && !(await exists(".wcard")), "swipe: a click on the open row closes it");
  }

  // a long swipe right on a learned word: the red button fills the row, letting go makes the word new at once
  await setFilter("learned");
  await page.evaluate(() => window.scrollTo(0, 0));
  await sleep(200);
  const learnedIds = await page.$$eval(".wrow", (els) => els.map((el) => el.dataset.id));
  const learned = learnedIds.find((id) => id !== sehens.id);
  check(!!learned, "swipe: a learned word to swipe right");
  const learnedBefore = JSON.stringify(await progressOf(learned));
  const learnedCount = await count();
  await swipeRow(learned, 140);
  check((await offset(learned)) === "translateX(96px)", "swipe: a short swipe right leaves the row open");
  const resetBtn = `.wrows li:has(> ${row(learned)}) .wact.reset`;
  check((await text(resetBtn)) === "Учить заново", "swipe: the red Учить заново button is at the left edge");
  await shot("words-swipe-reset");
  await swipeRow(learned, 300 - 96, { end: false }); // from the open row on: past half the row
  check(await exists(`${resetBtn}.full`), "swipe: past half the row the button fills it");
  await shot("words-swipe-full");
  await page.touchscreen.touchEnd();
  await until(async () => (await progressOf(learned)) === null);
  check((await progressOf(learned)) === null, "swipe: letting go there makes the word new at once");
  await page.waitForSelector('#toast.show [data-act="undo-reset"]');
  check(
    !(await exists(row(learned))) && (await count()) !== learnedCount,
    "swipe: the word leaves the list of learned words",
  );
  await click('#toast [data-act="undo-reset"]');
  check(
    JSON.stringify(await progressOf(learned)) === learnedBefore && (await exists(row(learned))),
    "swipe: undo puts the word back exactly as it was",
  );
  // a tab tapped while the row slides out: the word is still made new
  await swipeRow(learned, 300, { end: false });
  await page.touchscreen.touchEnd();
  await click('[data-act="go"][data-tab="learn"]');
  await until(async () => (await progressOf(learned)) === null);
  check((await progressOf(learned)) === null, "swipe: leaving the screen as the row slides out still acts");
  if (await page.$('#toast.show [data-act="undo-reset"]')) await click('#toast [data-act="undo-reset"]');
  check(JSON.stringify(await progressOf(learned)) === learnedBefore, "swipe: … and its undo puts it back");
  await click('[data-act="go"][data-tab="words"]');
  await page.waitForSelector(row(learned));
  // With motion (also with E2E_STILL), a full swipe's action waits 200 ms for the row to slide out, and a search
  // reaches the list 150 ms after the last key; within that time a click on a tab or the browser's back leaves the
  // list: the swipe still acts, and the search typed is the list's when it comes back. The click is a tap elsewhere
  // as a whole (on the new page its press sends the swipe, and its click would too; the press alone is checked below).
  await page.emulateMediaFeatures([]);
  // home after leaving the list; the swipe's toast undone; the list again
  const backToList = async () => {
    await page.waitForFunction(() => location.hash === "#learn" && !!document.querySelector('[data-act="start"]'));
    if (await page.$('#toast.show [data-act="undo-reset"]')) await click('#toast [data-act="undo-reset"]');
    await click('[data-act="go"][data-tab="words"]');
    await page.waitForSelector("#word-search");
  };
  for (const [how, leave] of [
    ["a click on a tab", () => mouseOn('[data-act="go"][data-tab="learn"]')],
    ["the browser's back", () => page.evaluate(() => history.back())],
  ]) {
    await swipeRow(learned, 300, { end: false });
    await page.touchscreen.touchEnd();
    await leave();
    await until(async () => (await progressOf(learned)) === null);
    check((await progressOf(learned)) === null, `swipe: ${how} as the row slides out: the swipe acts`);
    await backToList();
    check(JSON.stringify(await progressOf(learned)) === learnedBefore, `swipe: … ${how}: its undo puts it back`);
    await page.waitForSelector(row(learned));
  }
  // the press of a tap
  // elsewhere sends the waiting action at once, before the finger lifts or any click comes. Read in the page as the
  // press starts (window, capturing) and once the page's listeners have had it (window, bubbling); again when the
  // swipe's timer came first (a slow machine).
  {
    const tabBox = await (await page.$('[data-act="go"][data-tab="learn"]')).boundingBox();
    let press = null;
    for (let i = 0; i < 3 && !press?.waiting; i++) {
      await swipeRow(learned, 300, { end: false });
      // the listeners after the swipe's own press, the finger still down
      await page.evaluate((id) => {
        const learnedNow = () => !!window.da1.state.learn.progress[id];
        window.e2ePress = null;
        addEventListener("pointerdown", () => (window.e2ePress = { waiting: learnedNow() }), {
          capture: true,
          once: true,
        });
        addEventListener("pointerdown", () => (window.e2ePress.acted = !learnedNow()), { once: true });
      }, learned);
      await page.touchscreen.touchEnd();
      await page.touchscreen.touchStart(tabBox.x + tabBox.width / 2, tabBox.y + tabBox.height / 2);
      press = await page.evaluate(() => window.e2ePress);
      await page.touchscreen.touchEnd();
      // the swipe's toast undone (a click may follow the lift, or none so soon after a swipe); the list again
      await page.waitForSelector('#toast.show [data-act="undo-reset"]');
      await click('#toast [data-act="undo-reset"]');
      if (!(await page.$("#word-search"))) await click('[data-act="go"][data-tab="words"]');
      await page.waitForSelector(row(learned));
    }
    check(
      !!press?.waiting && press.acted === true && JSON.stringify(await progressOf(learned)) === learnedBefore,
      "swipe: the press of a tap elsewhere sends the waiting swipe at once (the new page)",
    );
  }
  await setFilter("all");
  for (const [how, leave] of [
    ["a click on a tab", () => mouseOn('[data-act="go"][data-tab="learn"]')],
    ["the browser's back", () => page.evaluate(() => history.back())],
  ]) {
    await page.focus("#word-search");
    await page.keyboard.type("sehensw");
    await leave();
    // the search's 150 ms pass while the list is away: nothing shows them (no list to draw), so this is time, not a
    // state to wait for; what the check reads waits for its state below
    await sleep(300);
    await backToList();
    await until(async () => (await page.$$eval(".wrow", (els) => els.map((el) => el.dataset.id).join())) === sehens.id);
    check(
      (await page.$eval("#word-search", (el) => el.value)) === "sehensw" &&
        (await page.$$eval(".wrow", (els) => els.map((el) => el.dataset.id).join())) === sehens.id,
      `words: a search typed just before ${how} is the list's when it comes back`,
    );
    await setSearch("");
  }
  await setFilter("learned");
  await media(page);
  // letting go before half the row snaps back to the open row
  await swipeRow(learned, 170);
  check(
    (await offset(learned)) === "translateX(96px)" && (await progressOf(learned)) !== null,
    "swipe: short of half: open",
  );
  await tapOn("#word-list .note");
  check((await offset(learned)) === "", "swipe: a tap elsewhere closes the row");

  // the 30 words made new are put back
  await page.evaluate((saved) => {
    const learn = window.da1.state.learn;
    for (const [id, e] of Object.entries(saved)) learn.progress[id] ??= e;
    localStorage.setItem("da1:v2:learn", JSON.stringify(window.da1.exportData().learn));
  }, madeNew);

  // A full swipe deep in the list (all words, scrolled well down): the list keeps its rows, so what is in view does not
  // move (drawing the list anew would give the rows above the viewport the placeholder height of `content-visibility`
  // and move it down). The run checks that: the row in the middle of the view before the swipe's action is the one
  // after it, where it was.
  {
    await setFilter("all");
    await setSearch("");
    await page.evaluate(() => window.scrollTo(0, 2000));
    await sleep(300);
    const deep = await rowAtMiddle();
    const deepBefore = JSON.stringify(await progressOf(deep));
    const topOf = (id) => page.$eval(row(id), (el) => el.getBoundingClientRect().top);
    const deepTop = await topOf(deep);
    await swipeRow(deep, 300);
    await page.waitForSelector('#toast.show [data-act="undo-reset"]');
    check((await progressOf(deep)) === null, "swipe: a full swipe right deep in the list makes the word new");
    {
      // the same row, and where it was to the pixel: a shift by less than a row leaves the same row in the middle
      const middle = await rowAtMiddle();
      const top = await topOf(deep);
      const same = middle === deep && Math.abs(top - deepTop) <= 1;
      check(
        same,
        "swipe: deep in the list, the row in the middle of the view stays the same row (the new page)" +
          (same ? "" : ` (${deep} at ${deepTop} before, ${middle} after, ${deep} at ${top})`),
      );
    }
    await shot("words-swipe-deep");
    await click('#toast [data-act="undo-reset"]');
    check(JSON.stringify(await progressOf(deep)) === deepBefore, "swipe: … and its undo puts it back");
    await toastGone();
  }

  // dark theme, a long word
  await pickTheme("dark");
  await click('[data-act="go"][data-tab="words"]');
  await setFilter("all");
  await setSearch("sehens");
  await swipeRow(sehens.id, 130);
  check((await offset(sehens.id)) === "translateX(96px)", "swipe (dark): the long word's row is open");
  await noSideScroll("dark, long word");
  await shot("dark-words-swipe-reset");
  await setSearch("");
  const darkRow = await rowAtMiddle();
  const darkBefore = JSON.stringify(await progressOf(darkRow));
  await swipeRow(darkRow, -130);
  check((await offset(darkRow)) === "translateX(-96px)", "swipe (dark): open with Уже знаю");
  await shot("dark-words-swipe-know");
  await pickTheme("system");
  await click('[data-act="go"][data-tab="words"]');
  check(
    JSON.stringify(await progressOf(darkRow)) === darkBefore && (await offset(darkRow)) === "",
    "swipe: leaving the tab with an open row does nothing to the word, the row comes back closed",
  );
}

/* ---------------- the article exercise (DESIGN 13) ---------------- */

// Under ?debug the word page of a noun opens the exercise for that word as a one-off run ("try"): one exercise,
// nothing stored or counted, back to the word page.
{
  const searchWords = async (term) => {
    await click('[data-act="go"][data-tab="words"]');
    if (await page.$('[data-act="close-word"]')) await click('[data-act="close-word"]');
    await page.$eval("#word-search", (el) => (el.value = ""));
    await page.type("#word-search", term);
  };
  const openWordPage = async (w) => {
    await searchWords(w.w);
    await page.waitForSelector(`[data-act="open-word"][data-id="${w.id}"]`, { timeout: 3000 });
    await click(`[data-act="open-word"][data-id="${w.id}"]`);
    await page.waitForSelector(".wcard");
  };
  // progress and the day's counts, in memory and as stored (active time is counted on any key press: left out)
  const stored = () =>
    page.evaluate(() => {
      const counts = (days, time) => JSON.stringify(days, (k, v) => (k === time ? undefined : v));
      return {
        learn: JSON.stringify(window.da1.state.learn),
        days: counts(window.da1.state.days, "timeMs"),
        savedLearn: localStorage.getItem("da1:v2:learn"),
        savedDays: counts(JSON.parse(localStorage.getItem("da1:v2:days") || "{}"), "ms"),
      };
    });
  const openArt = async (w) => {
    await openWordPage(w);
    await click(`[data-act="debug-try"][data-id="${w.id}"][data-ex="art"]`);
    await page.waitForSelector('.exercise[data-screen="art"]');
  };
  const backOnWordPage = async (w, what) => {
    await page.waitForSelector(".wcard");
    check(
      !(await page.$(".exercise")) && (await text(".wcard .wde")).includes(w.w),
      `article exercise: ${what} goes back to the word page`,
    );
  };
  const tisch = byAnswer("Tisch");
  const mail = words.find((w) => w.a?.length === 2 && w.set === defaultSet.id);
  check(!!tisch && !!mail, `test nouns: Tisch and ${mail?.a.join("/")} ${mail?.w} (two articles)`);

  // right answer: nothing in the stored progress or the statistics changes
  await toastGone(); // the undo before
  await openArt(tisch);
  const before = await stored();
  check((await text(".badge.lv")) === "Артикль", "article exercise: the badge reads Артикль, no level");
  check(!(await page.$(".know-btn")), "article exercise: no I-know-this button");
  check(
    (await page.$$eval(".art-pick .art", (b) => b.map((x) => x.textContent))).join() === "der,die,das",
    "article exercise: der, die, das in that order",
  );
  check(
    (await text(".art-word .gap")) === "" && (await text(".art-word .art-noun")) === "Tisch",
    "article exercise: the noun with an empty gap before it",
  );
  check((await text(".exercise .gloss")) === tisch.ru, "article exercise: the gloss under the noun");
  check(!(await page.$('[data-act="check"], .actionbar .btn.primary')), "article exercise: no check button");
  await shot("art-tisch");
  await noOverflow("article exercise");
  await click('[data-act="art-answer"][data-a="der"]');
  await page.waitForSelector(".sheet.good");
  check(
    (await text(".art-word .gap")) === "der" && !!(await page.$('.art-pick .art.ok[data-a="der"]')),
    "article exercise, right: the article in the gap and its button green",
  );
  check((await text(".sheet .wde")) === "der Tisch", "article exercise, right: the sheet shows the whole word");
  check(!(await page.$(".sheet .compare")), "article exercise, right: no comparison");
  check(JSON.stringify(await stored()) === JSON.stringify(before), "article exercise (try): nothing stored changes");
  await shot("art-right");
  await click("#fb-next");
  await backOnWordPage(tisch, "next after the answer");

  // wrong answer: the tapped article against the right one
  await click(`[data-act="debug-try"][data-id="${tisch.id}"]`);
  await page.waitForSelector('.exercise[data-screen="art"]');
  await click('[data-act="art-answer"][data-a="das"]');
  await page.waitForSelector(".sheet.bad");
  check(
    (await text(".sheet .compare .yours")) === "das Tisch" &&
      (await text(".sheet .compare dd:last-of-type")) === "der Tisch",
    "article exercise, wrong: das Tisch against der Tisch",
  );
  check(
    !!(await page.$('.art-pick .art.bad[data-a="das"]')) && !!(await page.$('.art-pick .art.ok[data-a="der"]')),
    "article exercise, wrong: the pick red, the right one green",
  );
  check(JSON.stringify(await stored()) === JSON.stringify(before), "article exercise (try): a mistake stores nothing");
  await shot("art-wrong");
  await click('[data-act="close-run"]');
  await backOnWordPage(tisch, "closing");

  // keyboard: 1 2 3 are der die das
  await click(`[data-act="debug-try"][data-id="${tisch.id}"]`);
  await page.waitForSelector('.exercise[data-screen="art"]');
  await page.keyboard.press("1");
  await page.waitForSelector(".sheet.good");
  check(true, "article exercise: key 1 answers der");
  await page.keyboard.press("Enter");
  await backOnWordPage(tisch, "Enter on the sheet");

  // a noun with two articles: either is right, the sheet shows both
  await openArt(mail);
  await click(`[data-act="art-answer"][data-a="${mail.a[1]}"]`);
  await page.waitForSelector(".sheet.good");
  check(
    (await text(".sheet .wde")) === `${mail.a.join("/")} ${mail.w}`,
    `two articles: ${mail.a[1]} is right, the sheet shows ${mail.a.join("/")}`,
  );
  check(
    (await page.$$eval(".art-pick .art.ok", (b) => b.length)) === 2,
    "two articles: both buttons green after the answer",
  );
  await shot("art-two-right");
  await click("#fb-next");
  await click(`[data-act="debug-try"][data-id="${mail.id}"]`);
  await page.waitForSelector('.exercise[data-screen="art"]');
  const third = ["der", "die", "das"].find((a) => !mail.a.includes(a));
  await click(`[data-act="art-answer"][data-a="${third}"]`);
  await page.waitForSelector(".sheet.bad");
  check(
    (await text(".sheet .compare dd:last-of-type")) === `${mail.a.join("/")} ${mail.w}`,
    `two articles: ${third} is wrong, the right answer shows both`,
  );
  await shot("art-two-wrong");
  await click("#fb-next");

  // a long noun; "?" counts as wrong
  await openArt(sehens);
  await shot("art-long");
  await noOverflow("article exercise, Sehenswürdigkeit");
  await click('[data-act="dont-know"]');
  await page.waitForSelector(".sheet.bad");
  check((await text(".sheet .fb")).includes("Ничего"), "article exercise: ? counts as wrong");
  await shot("art-long-unknown");
  await noOverflow("article exercise sheet, Sehenswürdigkeit");
  await click("#fb-next");

  // a word without an article has no such button
  const verb = words.find((w) => w.pos === "verb" && w.set === defaultSet.id);
  await openWordPage(verb);
  check(!(await page.$('[data-act="debug-try"]')), "no article exercise on the page of a verb");

  // dark
  await pickTheme("dark");
  await openArt(sehens);
  await shot("dark-art-long");
  await click('[data-act="art-answer"][data-a="das"]');
  await page.waitForSelector(".sheet.bad");
  await shot("dark-art-wrong");
  await click('[data-act="close-run"]');
  await openArt(mail);
  await click(`[data-act="art-answer"][data-a="${mail.a[0]}"]`);
  await page.waitForSelector(".sheet.good");
  await shot("dark-art-two-right");
  await click("#fb-next");
  check(JSON.stringify(await stored()) === JSON.stringify(before), "article exercises (try): still nothing stored");
  await pickTheme("system");
  // leave the word list as the test found it
  await searchWords("sehens");
  await sleep(400);
  await click('[data-act="go"][data-tab="learn"]');
}

/* ---------------- statistics ---------------- */

await page.evaluate(() => window.da1.fakeHistory());
await click('[data-act="go"][data-tab="stats"]');
await page.waitForSelector(".cal");
check((await page.$$(".cal .sq:not(.none)")).length > 170, "calendar shows 26 weeks");
check((await page.$$(".cal .sq.today")).length === 1, "today is outlined");
await shot("stats");
await noOverflow("statistics");
// The calendar shows its end whenever the screen is drawn: a toast that goes draws nothing, so the learner's
// scroll stays; back in the foreground the screen is drawn and the calendar shows its end again.
{
  const calLeft = () => page.$eval("#cal-scroll", (el) => el.scrollLeft);
  let end = 0;
  const showing = await whileToast(async () => {
    await click('[data-act="go"][data-tab="stats"]');
    await page.waitForSelector(".cal");
    end = await calLeft();
    await page.$eval("#cal-scroll", (el) => (el.scrollLeft = 0));
  });
  await sleep(100);
  check(end > 0 && showing && (await calLeft()) === 0, `the calendar keeps its scroll when a toast goes (${end})`);
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  const atEnd = await page
    .waitForFunction((e) => document.querySelector("#cal-scroll").scrollLeft === e, { timeout: 2000 }, end)
    .then(
      () => true,
      () => false,
    );
  check(atEnd, "back in the foreground the calendar shows its end again");
}
// The time on Home and on the statistics is read when the screen is drawn (drawn.svelte.ts): time spent
// since (a tap on a heading, which draws nothing) shows only at the next draw, not when a toast goes. A page whose
// clock moves: a word marked known raises a toast for 6 s, the screen is drawn from its tab with the day's time at 0,
// then the time is put just short of a minute, so the tap's half second goes over it. Again with the next word, at
// most three times, until the toast still shows at the tap (a slow machine).
async function timeStays(name, tab, ready, heading) {
  const p = await newPage({ tick: true, name: `${name}'s time` });
  await p.goto(APP + "?debug", { waitUntil: "networkidle0" });
  await p.waitForSelector("#modal .welcome");
  await p.$eval('[data-act="welcome-on"]', (el) => el.click());
  await p.waitForFunction(() => document.querySelector("#modal").hidden && window.da1.order().length > 0);
  const ids = await p.evaluate(() => window.da1.order().slice(0, 3));
  const td = await p.evaluate(() => window.da1.today());
  const setTime = (ms) => p.evaluate((d, v) => (window.da1.state.days[d].timeMs = v), td, ms);
  const timeText = () => p.$eval(".kpis b", (el) => el.textContent.trim());
  let r = null;
  for (const id of ids) {
    await p.$eval('[data-act="go"][data-tab="words"]', (el) => el.click());
    if (await p.$('[data-act="close-word"]')) await p.$eval('[data-act="close-word"]', (el) => el.click());
    await p.waitForSelector(`[data-act="open-word"][data-id="${id}"]`);
    await p.$eval(`[data-act="open-word"][data-id="${id}"]`, (el) => el.click());
    await p.waitForSelector('[data-act="know"]');
    await p.$eval('[data-act="know"]', (el) => el.click()); // a toast for 6 s
    await p.waitForSelector("#toast.show");
    await setTime(0);
    await (await p.$(`[data-act="go"][data-tab="${tab}"]`)).tap();
    await p.waitForSelector(ready);
    const drawn = await timeText();
    await setTime(59_800);
    await sleep(500);
    await (await p.$(heading)).tap();
    const ms = await p.evaluate((d) => window.da1.state.days[d].timeMs, td);
    r = { drawn, ms, showing: !!(await p.$("#toast.show")) };
    await p.waitForFunction(() => !document.querySelector("#toast.show"), { timeout: 8000 });
    if (r.showing) break;
  }
  check(
    r.showing && r.ms >= 60_000 && r.drawn === "0 мин" && (await timeText()) === r.drawn,
    `${name}: the time drawn stays when a toast goes (${r.drawn}, now ${r.ms} ms)`,
  );
  await p.close();
}
await timeStays("home", "learn", ".queue", ".queue h2");
await timeStays("statistics", "stats", ".cal", "h2");
const sq = await page.$$('.cal [data-act="cal"]');
await sq[sq.length - 10].evaluate((el) => el.click());
await sleep(100);
check(/упражнений/.test(await text("#cal-sel")), "tapping a day shows its numbers");
await (await page.$("#cal-sel")).evaluate((e) => e.scrollIntoView({ block: "center" }));
await shot("stats-day");
await (await page.$(".bars")).evaluate((e) => e.scrollIntoView({ block: "center" }));
await shot("stats-levels");
// a picked day keeps the calendar's scroll: the squares stay under the finger; then the day picked
// above again, so the later shots show it as before
{
  const calLeft = () => page.$eval("#cal-scroll", (el) => el.scrollLeft);
  const pick = (i) => page.$$eval('.cal [data-act="cal"]', (els, k) => els.at(k).click(), i);
  await page.$eval("#cal-scroll", (el) => (el.scrollLeft = 60));
  const left = await calLeft();
  await pick(-20);
  await sleep(100);
  check(left > 0 && (await calLeft()) === left, `a picked day keeps the calendar's scroll (${left})`);
  await pick(-10);
  await sleep(100);
  check((await calLeft()) === left, "… also at the next pick");
  // a day tapped lets go of the focus (the screen is drawn anew): Enter does not tap it again
  await tap('.cal [data-act="cal"].sel');
  const picked = await text("#cal-sel");
  check(await noFocus(), "a tapped day of the calendar keeps no focus");
  check((await enterPressesNothing()) && (await text("#cal-sel")) === picked, "… Enter after it presses nothing");
}

/* ---------------- word sets (DESIGN 10) ---------------- */

const order = () => page.evaluate(() => window.da1.order().slice());
const setsMsg = () => page.$eval("#sets-msg", (el) => el.textContent.trim());
// The message shown before a file is picked or a question answered (null when none shows): the next waitMsg waits
// for another one. (The test leaves the page's own elements alone: the new page keeps them between draws.)
let msgBefore = null;
const msgNow = () => page.evaluate(() => document.querySelector("#sets-msg")?.textContent.trim() ?? null);
const waitMsg = async (part) => {
  await page.waitForFunction(
    (p, before) => {
      const msg = document.querySelector("#sets-msg")?.textContent.trim();
      return !!msg?.includes(p) && msg !== before;
    },
    { timeout: 8000 },
    part,
    msgBefore,
  );
  msgBefore = null;
  return setsMsg();
};
const upload = async (file) => {
  msgBefore = await msgNow();
  await (await page.$("#set-file")).uploadFile(file);
};
await click('[data-act="go"][data-tab="settings"]');
await shot("settings");
// the target of the review schedule and its attribution (DESIGN 14.1, 14.8)
check((await text(".about")).includes("FSRS") && (await text(".about")).includes("py-fsrs"), "About: the schedule");
const targetOn = () => page.$$eval('[data-act="set-retention"]', (els) => els.map((el) => el.ariaPressed).join(" "));
check((await targetOn()) === "true false false", "target 95 % by default, three to choose");
await click('[data-act="set-retention"][data-v="0.9"]');
check((await page.evaluate(() => window.da1.state.settings.retention)) === 0.9, "target 90 % stored");
check((await targetOn()) === "false false true", "… and shown");
await shot("settings-target", true);
// a tapped segment lets go of the focus (the screen is drawn anew)
await tap('[data-act="set-retention"][data-v="0.95"]');
check(
  (await noFocus()) && (await page.evaluate(() => window.da1.state.settings.retention)) === 0.95,
  "a tapped segment of Settings keeps no focus",
);
check((await enterPressesNothing()) && (await targetOn()) === "true false false", "… Enter after it presses nothing");
// DESIGN 20: the article is always asked; a switch forgives a wrong one when the word is right
const forgiveOn = () => page.evaluate(() => window.da1.state.settings.forgiveArticle);
check(
  !(await page.$("#set-articles")) && !(await page.$eval("#set-forgive-article", (el) => el.checked)),
  "Settings: no switch for asking the article; the one that forgives a wrong article is off",
);
await click("#set-forgive-article");
check((await forgiveOn()) === true, "… switched on, it is stored");
await shot("settings-forgive-article");
await click('[data-act="go"][data-tab="learn"]');
await exerciseFor(strasse.id, 5, 1);
await click('[data-act="article"][data-a="der"]');
await page.type("#answer", "Straße");
await page.keyboard.press("Enter");
await page.waitForSelector(".sheet.good");
check(
  (await text(".sheet .fb-note.warn")) === "Артикль: die Straße" &&
    !!(await page.$('[data-act="article"][data-a="der"].bad')) &&
    !!(await page.$('[data-act="article"][data-a="die"].ok')),
  "the word right, the article wrong: right, the right article in a warning note, the picker marks both",
);
await shot("level5a-forgiven");
await click("#fb-next");
await click('[data-act="close-run"]');
await click('[data-act="go"][data-tab="settings"]');
await click("#set-forgive-article");
check((await forgiveOn()) === false, "… and switched off again");
await click('[data-act="go"][data-tab="sets"]');
await page.waitForSelector('[data-set-block="a1-core"]');
check((await text(".tb-title")) === "Наборы слов", "Settings opens the Sets screen");
check(
  await page.$eval(
    '[data-set="a1-core"]',
    (el) => el.checked && !document.querySelector('[data-set="a1-extra"]').checked,
  ),
  "built-in sets: core on, extra off",
);
check((await text('[data-set-block="a1-core"] .set-head small')).includes("встроенный"), "built-in source shown");
await shot("sets");
await noOverflow("sets screen");

// add from a file: a set with two groups, order 1 and 2, before the built-in sets (1000, 2000)
const coreBefore = (await order()).filter((id) => id.startsWith("a1-core:")).length;
await upload("tools/fixtures/sample-set.json");
check((await waitMsg("добавлен")).includes("7 слов, 2 группы"), "a set from a file is added: 7 words, 2 groups");
await page.waitForSelector('[data-set-block="kurs-herbst"]');
let ord = await order();
check(ord[0] === "kurs-herbst:wohnung", "its first group comes first in the learning order");
check(
  ord.indexOf("kurs-herbst:arbeit") > ord.indexOf("kurs-herbst:Nebenkosten") &&
    ord.indexOf("kurs-herbst:arbeit") < ord.indexOf(ord.find((id) => id.startsWith("a1-core:"))),
  "group 2 after group 1, both before the core words",
);
check((await text('[data-set-block="kurs-herbst"]')).includes("Woche 2: Arbeit"), "its groups are listed");
await shot("sets-added", true);
await noOverflow("sets screen with an added set");

// a group switched off leaves the order; its progress is kept
await page.evaluate(() => window.da1.setLevel("kurs-herbst:arbeit", 2));
const arbeit = await progressOf("kurs-herbst:arbeit");
await click('[data-group="kurs-herbst:woche-02"]');
ord = await order();
check(
  !ord.includes("kurs-herbst:arbeit") && ord.includes("kurs-herbst:wohnung"),
  "a group switched off leaves the order",
);
check(
  await page.evaluate(() => window.da1.state.settings.groupsOff?.["kurs-herbst:woche-02"] === true),
  "settings.groupsOff stores it",
);
check(JSON.stringify(await progressOf("kurs-herbst:arbeit")) === JSON.stringify(arbeit), "its progress is kept");
check((await order()).filter((id) => id.startsWith("a1-core:")).length === coreBefore, "core words unaffected");

// the word card shows set and group
await click('[data-act="go"][data-tab="words"]');
await page.$eval("#word-search", (el) => {
  el.value = "wohnung";
  el.dispatchEvent(new Event("input", { bubbles: true }));
});
await sleep(400);
await click('[data-act="open-word"][data-id="kurs-herbst:wohnung"]');
await page.waitForSelector(".wcard .facts");
const facts = await text(".wcard .facts");
check(facts.includes("Курс: осень") && facts.includes("Woche 1: Wohnen"), "the word card shows set and group");
await shot("word-card-added-set");
await click('[data-act="close-word"]');
await page.$eval("#word-search", (el) => {
  el.value = "";
  el.dispatchEvent(new Event("input", { bubbles: true }));
});
await click('[data-act="go"][data-tab="settings"]');
await click('[data-act="go"][data-tab="sets"]');

// add from a link: a relative address on the same server
await page.type("#set-link", "sets/e2e-kurs.json");
// typing in the middle of the link keeps the caret: the screen drawn again at each key leaves the field as it is
const typedLink = await page.$eval("#set-link", (el) => el.value);
await page.focus("#set-link");
await page.$eval("#set-link", (el) => el.setSelectionRange(4, 4));
await page.keyboard.type("x");
await page.keyboard.press("Backspace");
check(
  await page.$eval("#set-link", (el, v) => el.selectionStart === 4 && el.value === v, typedLink),
  "typing in the middle of the link keeps the caret",
);
// a change of the app that draws nothing on this screen (a toast going): the field keeps what was typed and its caret
const linkShown = await whileToast(async () => {
  await click('[data-act="go"][data-tab="sets"]');
  await page.focus("#set-link");
  await page.$eval("#set-link", (el) => el.setSelectionRange(4, 4));
});
check(
  linkShown &&
    (await page.$eval(
      "#set-link",
      (el, v) => el === document.activeElement && el.selectionStart === 4 && el.value === v,
      typedLink,
    )),
  "the link typed keeps its text and caret when a toast goes",
);
await click('.link-form [type="submit"]');
check((await waitMsg("добавлен")).includes("2 слова"), "a set from a relative link is added");
check((await text('[data-set-block="e2e-kurs"] .set-head small')).includes("sets/e2e-kurs.json"), "the link is shown");
check(
  (await page.evaluate(() => window.da1.state.settings.sets["e2e-kurs"])) === undefined,
  "a new set is on without a stored switch",
);
const hitsAfterAdd = served.hits;
// progress of a word of it, then the file gains a group, then resync
await page.evaluate(() => window.da1.setLevel("e2e-kurs:haus", 3));
const haus = await progressOf("e2e-kurs:haus");
served.v = 2;
await click('[data-act="set-resync"][data-set="e2e-kurs"]');
const resynced = await waitMsg("обновлён");
check(resynced.includes("+2 слова") && resynced.includes("1 новая группа"), `resync tells what changed: ${resynced}`);
check(served.hits === hitsAfterAdd + 1, "resync fetched the file from the server, not from a cache");
check(
  JSON.stringify(await progressOf("e2e-kurs:haus")) === JSON.stringify(haus),
  "progress of an existing word survives",
);
ord = await order();
check(ord.includes("e2e-kurs:Küche") && ord.includes("e2e-kurs:kochen"), "the new group is on");
await shot("sets-resynced", true);
await click('[data-act="set-resync"][data-set="e2e-kurs"]');
check((await waitMsg("без изменений")).length > 0, "a second resync: no changes");

// a cross-origin link (like raw.githubusercontent.com)
await page.$eval("#set-link", (el) => (el.value = ""));
await page.type("#set-link", CROSS);
await click('.link-form [type="submit"]');
await waitMsg("добавлен");
check(!!(await page.$('[data-set-block="e2e-cross"]')), "a set from a cross-origin link is added");

// broken files change nothing
const setsBefore = JSON.stringify(await page.evaluate(() => window.da1.sets()));
const bad = `${OUT}/bad-set.json`;
fs.writeFileSync(
  bad,
  JSON.stringify({ format: 1, id: "kaputt", title: "K", words: [{ w: "a", ru: "b" }, { w: "c" }] }),
);
await upload(bad);
check((await waitMsg("не загружен")).includes("Слово 2 (c): нет поля «ru»"), "a bad file says which word and field");
await shot("sets-bad-file");
fs.writeFileSync(bad, JSON.stringify({ format: 1, id: "a1-core", title: "K", words: [{ w: "a", ru: "b" }] }));
await upload(bad);
check((await waitMsg("встроенный")).length > 0, "a built-in id is refused");
fs.writeFileSync(bad, "{ not json");
await upload(bad);
check((await waitMsg("JSON")).length > 0, "not JSON is refused");
await page.$eval("#set-link", (el) => (el.value = ""));
await page.type("#set-link", `http://127.0.0.1:${PORT}/sets/missing.json`);
await click('.link-form [type="submit"]');
check((await waitMsg("Не удалось загрузить")).includes("404"), "a failed fetch is reported");
check(JSON.stringify(await page.evaluate(() => window.da1.sets())) === setsBefore, "nothing changed");
fs.rmSync(bad);

// the same id again: replace after a confirmation
await upload("tools/fixtures/sample-set.json");
await page.waitForSelector('[data-act="set-replace"]');
await shot("sets-confirm-replace");
msgBefore = await msgNow();
await click('[data-act="set-replace"]');
check((await waitMsg("без изменений")).length > 0, "re-importing the same file: no changes");
check(
  await page.evaluate(() => window.da1.state.settings.groupsOff?.["kurs-herbst:woche-02"] === true),
  "the group stays off after an update",
);

// delete a set, keeping its progress. A real tap on its Delete, scrolled into view below the message of the replace:
// the screen is drawn anew at the same scroll, so what was below the message moves up by its height; the tapped
// command lets go of the focus, so Enter does not press it again (which would close
// the question)
await page.evaluate(() => window.da1.setLevel("e2e-cross:haus", 1));
{
  const del = '[data-act="set-ask-delete"][data-set="e2e-cross"]';
  await page.$eval(del, (el) => el.scrollIntoView({ block: "center" }));
  const before = await page.evaluate(() => ({ y: scrollY, msg: !!document.querySelector("#sets-msg .set-msg") }));
  await tap(del);
  const y = await page.evaluate(() => scrollY);
  check(
    before.y > 0 && before.msg && !(await page.$("#sets-msg .set-msg")) && y === before.y,
    `a Delete tapped below a message keeps the page's scroll (${before.y} → ${y})`,
  );
}
check(
  (await noFocus()) && !!(await page.$('[data-act="set-delete"][data-keep="1"]')),
  "a tapped command of Sets keeps no focus",
);
check(
  (await enterPressesNothing()) && (await page.$$('[data-act="set-delete"][data-keep="1"]')).length === 1,
  "… Enter after it presses nothing",
);
// a failed check (Enter pressed Delete again) leaves the question closed: it is asked again, so the test goes on
if (!(await page.$('[data-act="set-delete"]'))) await click('[data-act="set-ask-delete"][data-set="e2e-cross"]');
await shot("sets-confirm-delete");
await click('[data-act="set-delete"][data-keep="1"]');
await waitMsg("удалён");
check(!(await page.$('[data-set-block="e2e-cross"]')), "a deleted set is gone");
check(!!(await progressOf("e2e-cross:haus")), "its progress is kept when asked to");
check(!(await order()).some((id) => id.startsWith("e2e-cross:")), "its words left the order");
await tap('[data-act="set-ask-delete"][data-set="e2e-kurs"]');
await tap('[data-act="sets-cancel"]');
check((await noFocus()) && !(await page.$('[data-act="set-delete"]')), "… nor does its question's Cancel");

// switching the extra set on adds its words
await click('[data-set="a1-extra"]');
await sleep(200);
ord = await order();
check(
  sets.filter((x) => !x.default).every((x) => ord.filter((id) => id.startsWith(x.id + ":")).length === x.count),
  "switching a built-in set on adds its words",
);
await shot("sets-extra-on", true);

/* ---------------- verbs with forms, tappable words (DESIGN 11) ---------------- */

// tools/fixtures/forms-set.json: sein (irregular), arbeiten (regular), aufstehen (separable), fahren
const FX = JSON.parse(fs.readFileSync(new URL("fixtures/forms-set.json", import.meta.url)));
const V = (id) => `${FX.id}:${id}`;
const conjOf = (id) => FX.words.find((w) => w.id === id).conj;
const dayEx = () => page.evaluate((d) => window.da1.state.days[d]?.exercises ?? 0, day);
// The word comes next with its state as it is (mistakes and right answers kept).
const again = async (id) => {
  if (await page.$('[data-act="close-run"]')) await click('[data-act="close-run"]');
  await page.evaluate((i) => window.da1.again(i), id);
  await click('[data-act="start"][data-mode="learn"]');
  const cur = await current();
  check(cur && cur.id === id, `${id} again, at step ${cur?.step}`);
  return cur;
};
// The answer field and what is asked stay in view above an on-screen keyboard: the viewport shrinks to 390×430.
const keyboardCheck = async (what, top) => {
  await page.setViewport({ width: 390, height: 430, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  await page.evaluate(() => document.querySelector("#view .gap-in, #answer")?.focus());
  await sleep(450);
  const r = await page.evaluate((sel) => {
    const f = document.activeElement.getBoundingClientRect();
    const t = document.querySelector(sel).getBoundingClientRect();
    return { field: f.bottom <= innerHeight && f.top >= 0, top: t.top >= 0 && t.top < innerHeight };
  }, top);
  check(r.field && r.top, `with the keyboard open the field and ${top} stay in view: ${what}`);
  await shot(`keyboard-${what}`);
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  await sleep(150);
};
// A text area that the keyboard would hide (the screen now ends 60 px above its bottom edge) is scrolled above it.
const scrolledAbove = async (p, sel, whose) => {
  const size = { width: 390, height: 844, deviceScaleFactor: 1, isMobile: true, hasTouch: true };
  const bottom = await p.$eval(sel, (el) => {
    el.focus({ preventScroll: true });
    return el.getBoundingClientRect().bottom;
  });
  await p.setViewport({ ...size, height: Math.round(bottom) - 60 });
  await sleep(450);
  const room = await p.$eval(sel, (el) => innerHeight - el.getBoundingClientRect().bottom);
  check(room >= 0, `${whose} text area is scrolled above the keyboard (${room} px to spare)`);
  await p.setViewport(size);
  await sleep(150);
};
await upload("tools/fixtures/forms-set.json");
check((await waitMsg("добавлен")).includes("12 слов"), "a set of verbs with forms is added");
await click('[data-act="go"][data-tab="learn"]');
check(
  (await page.$$eval(".lvls .lvl", (els) => els.map((e) => e.textContent))).join() === "0,1,2,3,4,5",
  "home shows six levels, 0–5, also with verbs with forms",
);
await shot("home-with-verbs", true);

// step 0: the card with the table of forms, irregular parts marked
ex = await exerciseFor(V("sein"), 0);
check((await text(".badge.lv")) === "Уровень 0 · Карточка", "a forms word has levels like any word");
check(
  (
    await page.$$eval(".wcard .ftable tr", (rows) =>
      rows.map((r) => [...r.cells].map((c) => c.textContent.trim()).join(" ")),
    )
  ).join(" | ") === "ich bin | du bist | er/sie/es ist | wir / sie / Sie sind | ihr seid",
  "the card has the table: persons and forms in order",
);
check(
  !(await page.$(".wcard .ftable mark.fi, .wcard .ftable .fe, .wcard .ftable .fm")),
  "sein: every form is irregular, so the forms are shown plain",
);
check(!(await page.$(".wcard .fnote")), "no note under the table");
await cardBarOnlyNext("card of a verb with forms");
await shot("forms-card-irregular");
await noOverflow("card with the table of forms");
// a stem-vowel change is a rule: a tag after the infinitive instead of the table; a verb that also deviates
// (nimmst) shows its du and er rows under the tag
const vowelCard = async (id, tag, rows, name) => {
  await exerciseFor(V(id), 0);
  const r = await page.evaluate(() => ({
    tag: document.querySelector(".wcard .wde .wreg")?.textContent ?? null,
    rows: [...document.querySelectorAll(".wcard .ftable tr th")].map((th) => th.textContent),
  }));
  check(
    r.tag === tag && JSON.stringify(r.rows) === JSON.stringify(rows),
    `${id}: “${tag}”, rows ${rows.join(",") || "none"}`,
  );
  await noOverflow(`${id} card`);
  if (name) await shot(name);
};
await vowelCard("sprechen", "(e → i)", [], "forms-card-sprechen");
await vowelCard("lesen", "(e → ie)", [], "forms-card-lesen");
await vowelCard("fahren", "(a → ä)", [], "forms-card-stem-change");
await vowelCard("nehmen", "(e → i)", ["du", "er/sie/es"], "forms-card-nehmen");
check(
  (await page.$$eval(".wcard .ftable mark.fi", (m) => m.map((x) => x.textContent))).join() === "im,im",
  "nehmen: what differs highlighted in its two rows",
);
await vowelCard("einladen", "(a → ä)", ["du", "er/sie/es"]);
ex = await exerciseFor(V("arbeiten"), 0);
check(
  !(await page.$(".wcard .ftable, .wcard .forms-h")) && (await text(".wcard .wde .wreg")) === "(прав.)",
  "arbeiten: a regular verb has no table, only “(прав.)” after the infinitive",
);
check(
  (await page.$$eval(".wcard [data-act='speak']", (b) => b.map((x) => x.dataset.text).join())) === "arbeiten" ||
    !(await page.$(".wcard [data-act='speak']")),
  "the marker is not spoken",
);
await shot("forms-card-regular");
await click('[data-act="card-next"]');
check((await progressOf(V("arbeiten"))).step === 1, "the card leads to step 1");

// Letters the regular form would have (ha|b|st, kann|e|, wird|t|): drawn struck through above the join; the
// word itself is not moved by a pixel and the letters do not reach the row above.
const missingMarks = () =>
  page.evaluate(() =>
    [...document.querySelectorAll(".wcard .ftable tr, .sheet.peek .ftable tr")].map((tr) => {
      const td = tr.querySelector(".ff");
      const width = (el) => {
        const r = document.createRange();
        r.selectNodeContents(el);
        return r.getBoundingClientRect().width;
      };
      const plain = td.cloneNode(true);
      plain.querySelectorAll(".fm").forEach((m) => m.remove());
      td.after(plain);
      const same = Math.abs(width(td) - width(plain)) < 0.01;
      plain.remove();
      const ghosts = [...td.querySelectorAll(".fm")].map((m) => {
        const before = getComputedStyle(m, "::before");
        return { m: m.dataset.m, strike: before.textDecorationLine.includes("line-through") };
      });
      const fm = td.querySelector(".fm");
      // the ghost's top: the anchor's top minus the drawn letters (bottom offset + their line height)
      const clear =
        !fm ||
        fm.getBoundingClientRect().top - 0.8 * parseFloat(getComputedStyle(td).fontSize) >=
          tr.getBoundingClientRect().top - 1;
      return { form: td.getAttribute("aria-label"), text: td.textContent, same, ghosts, clear };
    }),
  );
ex = await exerciseFor(V("haben"), 0);
let marks = await missingMarks();
check(
  JSON.stringify(marks.map((r) => r.ghosts.map((g) => g.m).join())) === JSON.stringify(["", "b", "b", "", ""]) &&
    marks.every((r) => r.ghosts.every((g) => g.strike)),
  "haben: a struck-through b above ha|st and ha|t",
);
check(
  marks.every((r) => r.same && r.clear && r.text === r.form),
  "the words read unbroken (no letter moved, the label is the form) and the letters stay below the row above: " +
    JSON.stringify(marks),
);
await shot("forms-card-haben");
ex = await exerciseFor(V("können"), 0);
marks = await missingMarks();
check(
  JSON.stringify(marks.map((r) => r.ghosts.map((g) => g.m).join())) === JSON.stringify(["e", "", "t", "", ""]) &&
    marks.every((r) => r.same && r.clear),
  "können: e after ich kann, t after er kann, with k[a]nn highlighted: " + JSON.stringify(marks),
);
check((await page.$$(".wcard .ftable mark.fi")).length === 3, "können: the changed vowel is highlighted too");
await shot("forms-card-koennen");
await click('.wcard .tw[data-m="1"]');
await page.waitForSelector(".sheet.peek .ftable");
check((await missingMarks()).filter((r) => r.ghosts.length).length >= 2, "the word sheet draws them too");
await shot("peek-koennen");
await click('.peek-top [data-act="peek-close"]');
ex = await exerciseFor(V("werden"), 0);
marks = await missingMarks();
check(
  JSON.stringify(marks.map((r) => r.ghosts.map((g) => g.m).join())) === JSON.stringify(["", "", "t", "", ""]) &&
    marks.every((r) => r.same && r.clear),
  "werden: w[i]rd with a t after it: " + JSON.stringify(marks),
);
await shot("forms-card-werden");
ex = await exerciseFor(V("zurückfahren"), 0);
await noOverflow("a long separable form: fährst zurück");
await shot("forms-card-long");

// tapping words of an example: a word of the sets opens its card over the exercise, closing goes back
ex = await exerciseFor(V("aufstehen"), 0);
await click('.wcard .tw[data-m="1"]');
await page.waitForSelector(".sheet.peek");
check((await text(".sheet.peek .peek-word")).includes("aufstehen"), "a marked word opens the sentence's own word");
check(
  !(await page.$(".sheet.peek .peek-word:first-of-type .ftable")) &&
    (await text(".sheet.peek .peek-word .wreg")) === "(прав.)",
  "a regular verb in the word sheet: the marker, no table",
);
await shot("peek-own-word");
await click('.peek-top [data-act="peek-close"]');
// the headline with the marker wraps with the word at 390 px
check(
  (await text(".wcard .wde")) === "aufstehen (прав.)" && !(await page.$(".wcard .ftable")),
  "aufstehen: the marker on the card",
);
await noOverflow("a regular separable verb with its marker");
await shot("forms-card-aufstehen");
await click('.wcard .tw[data-m="1"]');
await page.waitForSelector(".sheet.peek");
await click('.peek-top [data-act="peek-close"]');
check(!(await page.$(".sheet.peek")) && (await current()).id === V("aufstehen"), "closing returns to the exercise");
const cardWords = await page.$$eval(".wcard .tw", (els) => els.map((e) => e.textContent));
const found = await page.evaluate(
  (ws) => ws.filter((w) => window.da1.lookup(w).length && !w.startsWith("steh") && w !== "auf"),
  cardWords,
);
check(found.length > 0, `other words of the sentence are found in the sets: ${found.join(", ")}`);
await page.$$eval(".wcard .tw", (els, w) => els.find((e) => e.textContent === w).click(), found.at(-1));
await page.waitForSelector(".sheet.peek");
check((await text(".sheet.peek .peek-t")) === found.at(-1), `tapping “${found.at(-1)}” opens its card`);
await shot("peek-word");
await noOverflow("word sheet");
await page.keyboard.press("Escape");
check(!(await page.$(".sheet.peek")), "Escape closes the word card");

// step 1: the infinitive for the Russian word
ex = await exerciseFor(V("sein"), 1);
check(ex.level === "1" && ex.options.some((o) => o.text === "sein"), "step 1: choice of the infinitive");
await click(`[data-act="choose"][data-i="${ex.options.findIndex((o) => o.ok)}"]`);
await page.waitForSelector(".sheet.good");
check((await progressOf(V("sein"))).step === 2, "step 1 passed: vowels next (no early forms choice)");
await click("#fb-next");
check(
  (await exerciseFor(V("sein"), 2)).level === "2" && (await exerciseFor(V("sein"), 4)).level === "5a",
  "steps 2–4 of a verb: vowels, letters, the infinitive typed",
);
await click('[data-act="close-run"]');

// a regular verb: after typing the infinitive straight to the sentences
ex = await exerciseFor(V("arbeiten"), 4);
check(ex.level === "5a", "arbeiten at step 4: type the infinitive");
await page.type("#answer", "arbeiten");
await page.keyboard.press("Enter");
await page.waitForSelector(".sheet.good");
let pr = await progressOf(V("arbeiten"));
check(
  pr.step === 7 && (await text(".sheet")).includes("формы в предложениях") && !/\d+ из 10/.test(await text(".sheet")),
  "a regular verb skips the forms levels: level 5, the count of sentences hidden",
);
await click("#fb-next");

// step 5: forms choice of the irregular persons (sein: all five), all right
ex = await exerciseFor(V("sein"), 5);
check(ex.level === "fc" && ex.sit.slots.length === 5, "level 1a: a sitting over sein's five irregular persons");
check((await text(".badge.lv")) === "Уровень 1a · Формы", "the forms choice is level 1a");
check(
  [...ex.options.map((o) => o.text)].sort().join() === "bin,bist,ist,seid,sein,sind",
  "options: the forms and the infinitive",
);
await knowTopRight("a sitting of forms");
await shot("forms-choice");
await noOverflow("forms choice");
const exBefore = await dayEx();
for (let i = 0; i < 5; i++) {
  const cur = await current();
  check(cur.sit.i === i && !(await page.$(".sheet")), `question ${i + 1}: ${cur.slot}`);
  await click(`[data-act="fchoose"][data-i="${cur.options.findIndex((o) => o.ok)}"]`);
}
await page.waitForSelector(".sheet.good");
check((await text(".sheet .fb")).includes("Все формы верно"), "all right: the sitting is passed");
check((await progressOf(V("sein"))).step === 6, "… and the word is at step 6");
check((await dayEx()) === exBefore + 5, "each question counts as an exercise");
await shot("forms-choice-done");
await click("#fb-next");

// a vowel-change verb: one form, du, on levels 1a and 4a; er too when it does not follow from du (lädt)
ex = await exerciseFor(V("fahren"), 5);
check(
  ex.sit.slots.join() === "du" && (await page.$$(".sitbar .chip")).length === 1,
  "fahren (a → ä): level 1a asks du only",
);
await shot("forms-choice-du-only");
ex = await exerciseFor(V("fahren"), 6);
check(ex.sit.slots.join() === "du", "… and level 4a too");
ex = await exerciseFor(V("einladen"), 5);
check([...ex.sit.slots].sort().join() === "du,er", "einladen: du and er (lädt does not follow from lädst)");
ex = await exerciseFor(V("nehmen"), 5);
check(ex.sit.slots.join() === "du", "nehmen: du only (nimmt follows from nimmst)");
// haben: only du and er are irregular; a mistake shows the right form, the sitting is repeated later
ex = await exerciseFor(V("haben"), 5);
check(
  [...ex.sit.slots].sort().join() === "du,er" && (await page.$$(".sitbar .chip")).length === 2,
  "only the irregular persons are asked, and only they have a chip",
);
check(ex.options.length === 5, "the options are still all the forms of the verb");
await click(`[data-act="fchoose"][data-i="${ex.options.findIndex((o) => !o.ok)}"]`);
await page.waitForSelector('[data-act="sit-next"]');
check(
  !!(await page.$(".fchoices .is-correct")) && !!(await page.$(".fchoices .is-wrong")),
  "a wrong pick shows the right one",
);
await shot("forms-choice-wrong");
await click('[data-act="sit-next"]');
ex = await current();
await click(`[data-act="fchoose"][data-i="${ex.options.findIndex((o) => o.ok)}"]`);
await page.waitForSelector(".sheet.bad");
check((await text(".sheet .fb")).includes("Не все формы верно"), "one mistake: the sitting is not passed");
check(!/\d+ из \d+/.test(await text(".sheet")), "no counters on the sheet");
pr = await progressOf(V("haben"));
check(pr.step === 5 && pr.mistakes === 1, "still step 5, one mistake counted");
check((await page.$$(".sheet .ftable tr.missed")).length === 1, "the table marks the missed person");
check((await page.$$(".sheet .ftable tr")).length === 5, "… in the whole table of forms");
await shot("forms-choice-again");
await click("#fb-next");
// the next sitting: two more mistakes make three, the word goes one step back at once
ex = await again(V("haben"));
await click(`[data-act="fchoose"][data-i="${ex.options.findIndex((o) => !o.ok)}"]`);
await click('[data-act="sit-next"]');
ex = await current();
await click(`[data-act="fchoose"][data-i="${ex.options.findIndex((o) => !o.ok)}"]`);
await page.waitForSelector(".sheet.bad");
pr = await progressOf(V("haben"));
check(pr.step === 4 && pr.mistakes === 0, "the third mistake at step 5: back to step 4");
check((await text(".sheet")).includes("уровень ниже"), "… and the sheet says so");
await click("#fb-next");

// step 6: forms typing; another form of the verb is wrong, with a note
ex = await exerciseFor(V("sein"), 6);
check(ex.level === "ft" && (await text(".fprompt")).includes("(sein)"), "level 4a: type the form");
check((await text(".badge.lv")) === "Уровень 4a · Формы письменно", "the forms typing is level 4a");
await keyboardCheck("forms-typing", ".fprompt");
const otherForm = Object.values(conjOf("sein")).find((f) => f !== ex.target);
await page.type("#answer", otherForm);
await page.keyboard.press("Enter");
await page.waitForSelector(".fcorr");
check((await text(".typed .fb-note.warn")).includes("форма того же глагола"), "another form: wrong, with a note");
check((await text(".fcorr")).includes(ex.target), "the right form is shown");
await shot("forms-typing-wrong");
await page.keyboard.press("Enter");
check(
  (await current()).sit.i === 1 && (await page.evaluate(() => document.activeElement?.id)) === "answer",
  "Enter goes on, the field keeps the focus (the keyboard stays up)",
);
for (let i = 1; i < 5; i++) {
  const cur = await current();
  await page.type("#answer", cur.target);
  if (i === 2) await shot("forms-typing");
  await page.keyboard.press("Enter");
  await sleep(80);
}
await page.waitForSelector(".sheet.bad");
check((await text(".sheet .fb")).includes("Не все формы верно"), "level 4a: one mistake, repeated later");
await click("#fb-next");
ex = await again(V("sein"));
for (let i = 0; i < 5; i++) {
  const cur = await current();
  await page.type("#answer", cur.target.toUpperCase());
  await page.keyboard.press("Enter");
  await sleep(80);
}
await page.waitForSelector(".sheet.good");
pr = await progressOf(V("sein"));
check(pr.step === 7 && pr.reviewBits === 0, "step 6 passed: step 7, no right answers yet");
check((await text(".sheet")).includes("формы в предложениях"), "the sheet says what comes next");
await click("#fb-next");

// step 7: the form in a sentence, two gaps for a separable verb; one right answer makes it learned
ex = await exerciseFor(V("aufstehen"), 7);
check(ex?.level === "fs" && ex.targets?.length === 2, `step 7: two gaps (${ex?.targets?.join(" … ") ?? ex?.level})`);
check((await page.$$(".exercise .gap-in")).length === 2, "two fields in the sentence");
check(
  !(await page.$(".exercise .fsent b")) && (await page.$$(".exercise .fsent .tw")).length > 0,
  "before the answer the missing word is not tappable, the others are",
);
await keyboardCheck("forms-gap2", ".fsent");
await page.type(".gap-in[data-i='0']", ex.targets[0]);
await page.keyboard.press("Enter");
check((await page.evaluate(() => document.activeElement?.dataset.i)) === "1", "Enter in the first gap moves on");
check(
  (await page.$eval(".gap-in[data-i='0']", (el) => el.value)) === ex.targets[0],
  "… and the first gap keeps what was typed",
);
await shot("forms-gap2");
await noOverflow("two gaps");
await page.type(".gap-in[data-i='1']", ex.targets[1]);
await page.keyboard.press("Enter");
await page.waitForSelector(".sheet.good");
pr = await progressOf(V("aufstehen"));
check(pr.intervalDays === 1 && pr.due > day && pr.reviewBits === 0, "one right answer: learned, rests until tomorrow");
check((await text(".sheet")).includes("вернётся"), "the sheet says when it comes back");
await shot("forms-gap2-right");
await click(".sheet .tw");
await page.waitForSelector(".sheet.peek");
check(true, "after the answer every word of the sentence is tappable");
await click('.peek-top [data-act="peek-close"]');
await click("#fb-next");

// step 7 rotation: each right answer (here: each review) asks the next person with another sentence
ex = await exerciseFor(V("sein"), 7);
check((await text(".badge.lv")) === "Уровень 5 · Форма в предложении", "the sentences are level 5");
const slotsAsked = [],
  sentencesAsked = [];
for (let i = 0; i < 5; i++) {
  slotsAsked.push(ex.slot);
  sentencesAsked.push(ex.sentence.idx);
  if (i === 1) {
    // a form of another verb of the sets fits the gap: no mistake the first time, the translation opens
    check(!(await page.$(".exercise .hint")), "the sentence step does not name the verb");
    const before = await progressOf(V("sein"));
    await page.type(".gap-in", "arbeite");
    await page.keyboard.press("Enter");
    await page.waitForSelector(".typed .fb-note.warn");
    check((await text(".typed .fb-note.warn")).includes("другое слово"), "another verb typed: “another word”");
    check(await trShown(".exercise"), "… the translation of the sentence opens");
    check(
      JSON.stringify(await progressOf(V("sein"))) === JSON.stringify(before) && !(await page.$(".sheet")),
      "… and it is no answer: nothing counted",
    );
    check((await page.$eval(".gap-in", (el) => el.value)) === "", "… the gap is empty for one more try");
    await shot("forms-gap1-other-word");
  }
  await page.type(".gap-in", ex.targets[0]);
  await page.keyboard.press("Enter");
  await page.waitForSelector(".sheet.good");
  if (i === 0) {
    check(!(await page.$(".sheet .ftable")), "a right sentence: no table of forms on the sheet");
    await shot("forms-gap1-right");
  }
  ex = await exerciseFor(V("sein"), 7);
}
check(
  new Set(slotsAsked).size === 5 && new Set(sentencesAsked).size === 5,
  `five right answers: five persons, five sentences (${slotsAsked.join(" ")})`,
);
check((await progressOf(V("sein"))).intervalDays >= 1, "each right sentence learned it");
await shot("forms-gap1");
// a wrong answer keeps the count; another form of the verb is wrong too; the next time another sentence
const asked = ex.sentence.idx;
const wrongForm = Object.values(conjOf("sein")).find((f) => f.toLowerCase() !== ex.targets[0].toLowerCase());
await page.type(".gap-in", wrongForm);
await page.keyboard.press("Enter");
await page.waitForSelector(".sheet.bad");
check((await text(".sheet")).includes("форма того же глагола"), "step 7: another form is wrong, with a note");
pr = await progressOf(V("sein"));
check(pr.reviewBits === 0 && pr.mistakes === 1 && pr.step === 7, "a wrong answer: still at step 7, one mistake");
check(!/\d+ из 10/.test(await text(".sheet")), "the count of right sentences is hidden");
// a wrong sentence: the whole table of forms on the sheet, the row of the person asked marked
const neededRow = () =>
  page.evaluate(() => {
    const rows = [...document.querySelectorAll(".sheet .ftable tr")];
    const need = rows.filter((r) => r.classList.contains("need"));
    return { rows: rows.length, need: need.map((r) => r.querySelector("th").textContent) };
  });
let nr = await neededRow();
check(
  nr.rows === 5 &&
    nr.need.length === 1 &&
    nr.need[0] === { ich: "ich", du: "du", er: "er/sie/es", wir: "wir / sie / Sie", ihr: "ihr" }[ex.slot],
  `a wrong sentence of sein: the table, the row of “${ex.slot}” marked (${JSON.stringify(nr)})`,
);
await shot("forms-gap-wrong-sein");
await click("#fb-next");
// a regular verb too (its only table): "Не знаю"
ex = await exerciseFor(V("arbeiten"), 7);
await click('[data-act="dont-know"]');
await page.waitForSelector(".sheet.bad");
nr = await neededRow();
check(
  nr.rows === 5 && nr.need.length === 1 && !(await page.$(".sheet .wreg")),
  `a wrong sentence of a regular verb: its table of five forms, one row marked (${JSON.stringify(nr)})`,
);
await shot("forms-gap-wrong-regular");
await click("#fb-next");
// a long separable form on a short screen: the sheet scrolls inside, "next" stays reachable
ex = await exerciseFor(V("zurückfahren"), 7);
await page.setViewport({ width: 390, height: 600, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
await click('[data-act="dont-know"]');
await page.waitForSelector(".sheet.bad .ftable");
// the sheet slides in (0.18 s): measure where it comes to rest, not in the middle of the slide
await page.evaluate(() => Promise.all(document.getAnimations().map((an) => an.finished)));
const sheetFit = await page.evaluate(() => {
  const sh = document.querySelector(".sheet.bad");
  const b = document.querySelector("#fb-next").getBoundingClientRect();
  return { scrolls: sh.scrollHeight > sh.clientHeight, next: b.bottom <= innerHeight && b.top >= 0 };
});
check(sheetFit.next, `short screen: “next” stays reachable (${JSON.stringify(sheetFit)})`);
check((await text(".sheet .ftable")).includes("zurück"), "the separable forms in the table");
await noOverflow("feedback with a long separable table");
await shot("forms-gap-wrong-short-screen");
await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
await click("#fb-next");

// level 5 of a verb: the bulb in two stages (the translation, then the infinitive as well), then a switch of the
// translation (DESIGN 18); without a translation used up after the infinitive. Hints are free and start closed
// with every sentence while the switch is off. zurückfahren has a sentence with and one without a translation,
// asked in turn.
const hintState = () =>
  page.evaluate(() => {
    const box = document.querySelector("#view .fsent").closest(".sent");
    const tr = box.querySelector('[data-hint="tr"]');
    const inf = box.querySelector('[data-hint="inf"]');
    const btn = box.querySelector('[data-act="hint-forms"]');
    return {
      tr: tr ? !tr.hidden : null,
      inf: !inf.hidden,
      infText: inf.textContent,
      used: btn.disabled,
      on: btn.getAttribute("aria-pressed") === "true",
      sw: window.da1.state.settings.tr,
    };
  });
const hintCases = new Set();
for (let round = 0; round < 2; round++) {
  ex = await exerciseFor(V("zurückfahren"), 7);
  let hs = await hintState();
  check(hs.tr !== true && !hs.inf && !hs.used, `sentence ${round + 1}: the hints start closed`);
  const before = JSON.stringify(await progressOf(V("zurückfahren")));
  await page.type(".gap-in[data-i='0']", ex.targets[0]);
  await click('[data-act="hint-forms"]');
  check(
    (await page.evaluate(() => document.activeElement?.dataset.i)) === "0",
    "the bulb leaves the focus in the gap being typed",
  );
  hs = await hintState();
  if (hs.tr !== null) {
    hintCases.add("translated");
    check(hs.tr && !hs.inf && !hs.used && hs.on && hs.sw === true, "first tap: the translation only, switched on");
    await shot("forms-hint-1");
    await click('[data-act="hint-forms"]');
    hs = await hintState();
    check(
      hs.tr && hs.inf && !hs.used && hs.on && hs.infText === "zurückfahren",
      "second tap: the infinitive as well, the bulb still on",
    );
    await shot("forms-hint-2");
    await click('[data-act="hint-forms"]');
    hs = await hintState();
    check(!hs.tr && hs.inf && !hs.on && hs.sw === false, "third tap: the translation closes, switched off");
    await shot("forms-hint-3");
  } else {
    hintCases.add("untranslated");
    check(hs.inf && hs.used && hs.infText === "zurückfahren", "no translation: the first tap shows the infinitive");
    await shot("forms-hint-untranslated");
  }
  check(
    JSON.stringify(await progressOf(V("zurückfahren"))) === before && !(await page.$(".sheet")),
    "the hints are free: nothing counted",
  );
  check(
    (await page.$eval(".gap-in[data-i='0']", (el) => el.value)) === ex.targets[0],
    "what was typed stays while the hints open",
  );
  await page.type(".gap-in[data-i='1']", ex.targets[1]);
  await page.keyboard.press("Enter");
  await page.waitForSelector(".sheet.good");
  await click("#fb-next");
}
check(hintCases.size === 2, "both a translated and an untranslated sentence were asked");
ex = await again(V("sein"));
check(ex.sentence.idx !== asked, "after a mistake another sentence");
await click('[data-act="close-run"]');

// the word page: the table, all examples with tappable words; a word in no set says so
await click('[data-act="go"][data-tab="words"]');
await page.$eval("#word-search", (el) => {
  el.value = "sein";
  el.dispatchEvent(new Event("input", { bubbles: true }));
});
await sleep(400);
check(
  (await page.$eval(`[data-act="open-word"][data-id="${V("sein")}"] .dots`, (el) => el.children.length)) === 6,
  "the word list shows six level dots for a verb too",
);
await shot("forms-word-list");
await click(`[data-act="open-word"][data-id="${V("sein")}"]`);
await page.waitForSelector(".wcard .ftable");
check(
  (await page.$$eval(".debug [data-act='debug-level']", (els) => els.map((e) => e.textContent))).join() ===
    "0,1,2,3,4,1a,4a,5",
  "debug: a forms word's steps by their level labels",
);
check((await text(".wcard .facts")).includes("уровень 5"), "the word page names the level");
check((await page.$$(".examples .tw")).length > 20, "the examples' words are tappable");
const unknownWord = await page.$(".examples .tw.none");
check(!!unknownWord, "a word in no set does not look tappable");
await unknownWord.evaluate((el) => el.click());
await page.waitForSelector("#toast.show");
check((await text("#toast")).includes("нет в ваших наборах"), "… and a tap says it is not in the sets");
await shot("forms-word-page", true);
await noOverflow("word page with forms");
await toastGone(); // the next word pages and statistics without it
await click('[data-act="close-word"]');
await page.$eval("#word-search", (el) => {
  el.value = "können";
  el.dispatchEvent(new Event("input", { bubbles: true }));
});
await sleep(400);
await click(`[data-act="open-word"][data-id="${V("können")}"]`);
await page.waitForSelector(".wcard .ftable .fm");
marks = await missingMarks();
check(
  marks.every((r) => r.same && r.clear),
  "word page: the lacking letters drawn, words unmoved: " + JSON.stringify(marks),
);
await shot("forms-word-page-koennen");
await click('[data-act="close-word"]');
await page.$eval("#word-search", (el) => {
  el.value = "aufstehen";
  el.dispatchEvent(new Event("input", { bubbles: true }));
});
await sleep(400);
await click(`[data-act="open-word"][data-id="${V("aufstehen")}"]`);
await page.waitForSelector(".wcard .wreg");
check(!(await page.$(".wcard .ftable")), "word page of a regular verb: the marker, no table");
await noOverflow("word page of a regular verb");
await shot("forms-word-page-aufstehen");
await click('[data-act="close-word"]');
await page.$eval("#word-search", (el) => {
  el.value = "";
  el.dispatchEvent(new Event("input", { bubbles: true }));
});
await click('[data-act="go"][data-tab="stats"]');
await page.waitForSelector(".bars");
check((await page.$$(".bars .bar")).length === 6, "statistics: six levels");
await (await page.$(".bars")).evaluate((e) => e.scrollIntoView({ block: "center" }));
await shot("stats-levels-forms");

/* ---------------- sentence cards (DESIGN 15) ---------------- */

// tools/fixtures/sentence-set.json: three sentences in its first group, the longest of the owner's among them, one in
// its second. Every level through da1.setLevel; a right answer, a right one with a typo (the sheet marks the word),
// a wrong one; the word list and the word page; light and dark. The set is deleted with its progress at the end.
{
  const SX = JSON.parse(fs.readFileSync(new URL("fixtures/sentence-set.json", import.meta.url)));
  const S = (id) => `${SX.id}:${id}`;
  const LONG = SX.words[0]; // "Ich möchte in meiner Wohnung übernachten."
  const KOMMST = SX.words[1]; // "Kommst Du mit?"
  const LONG_ID = S(LONG.id);
  const sentWords = (w) => w.split(/\s+/).map((x) => x.replace(/^[.,!?„“"]+|[.,!?„“"]+$/g, ""));
  const typo = (w) => w.slice(0, -2) + w.at(-1) + w.at(-2); // the last two letters swapped: one typo
  const sheetNotes = () => page.$$eval(".sheet .fb-note", (els) => els.map((e) => e.textContent.trim()).join(" "));
  // the words of the sheet's sentence marked as typos
  const marked = () => page.$$eval(".sheet .wde mark.typo", (els) => els.map((e) => e.textContent));
  await click('[data-act="go"][data-tab="settings"]');
  await click('[data-act="go"][data-tab="sets"]');
  await upload("tools/fixtures/sentence-set.json");
  check((await waitMsg("добавлен")).includes("4 слова, 2 группы"), "a set of sentence cards is added");
  await click('[data-act="go"][data-tab="learn"]');

  // each level of the longest sentence, light then dark
  const levels = async (dark) => {
    const pre = dark ? "dark-" : "";
    // level 0: the card
    await exerciseFor(LONG_ID, 0);
    check((await text(".badge.lv")) === "Уровень 0 · Карточка", "a sentence card's level 0 is the card");
    check((await text(".wcard .wde")) === LONG.w && (await text(".wcard .gloss")) === LONG.ru, "card: sentence, ru");
    check(!(await page.$(".wcard .ftable, .wcard .example, .wcard .wpl")), "card: no table, example or plural");
    await cardBarOnlyNext("card of a sentence");
    await shot(`${pre}sentence-card`);
    await noOverflow("sentence card");
    // level 1: its translation among two others, the number keys pick
    let ex = await exerciseFor(LONG_ID, 1);
    check(ex.screen === "sc" && (await text(".badge.lv")) === "Уровень 1 · Перевод", "level 1: the choice");
    check((await text(".exercise .sent-de")) === LONG.w, "level 1: the German sentence");
    const opts = await page.$$eval('[data-act="choose"]', (b) => b.map((x) => x.textContent.trim()));
    check(
      opts.length === 3 && new Set(opts).size === 3 && opts.includes(LONG.ru),
      `level 1: three different translations, one right (${opts.join(" | ")})`,
    );
    await knowTopRight("sentence level 1");
    await shot(`${pre}sentence-choice`);
    await noOverflow("sentence choice");
    await page.keyboard.press(String(ex.options.findIndex((o) => o.ok) + 1));
    await page.waitForSelector(".sheet.good");
    check(!!(await page.$('[data-act="choose"].is-correct')), "level 1: the right one green");
    await shot(`${pre}sentence-choice-right`);
    await noOverflow("sentence choice, sheet");
    await page.keyboard.press("Enter");
    check(await sheetGone(), "level 1: Enter goes on");
    // level 2: the words as tiles in order, the full stop after the slots
    ex = await exerciseFor(LONG_ID, 2);
    check(ex.screen === "so" && (await text(".badge.lv")) === "Уровень 2 · Порядок слов", "level 2: word order");
    check(
      (await page.$$('[data-act="order-tile"]')).length === 6 && (await text(".exercise .end")) === ".",
      "level 2: six tiles without punctuation, the full stop apart",
    );
    check(!!(await page.$('[data-act="check-order"][disabled]')), "level 2: Check waits for every tile");
    await shot(`${pre}sentence-order`);
    await noOverflow("sentence order");
    // the keyboard goes on from a placed tile to the next one not placed, and then to Check
    const taken = [];
    const focusOn = () =>
      page.evaluate(() => {
        const a = document.activeElement;
        return a?.dataset.act === "order-tile" ? `tile ${a.dataset.i}` : (a?.dataset.act ?? null);
      });
    let onTiles = true;
    for (const w of sentWords(LONG.w)) {
      const i = ex.order.tiles.findIndex((t, k) => t === w && !taken.includes(k));
      taken.push(i);
      await tap(`[data-act="order-tile"][data-i="${i}"]`);
      const f = await focusOn();
      if (taken.length < 6) onTiles &&= /^tile \d$/.test(f) && !taken.includes(Number(f.slice(5)));
      else check(f === "check-order", `level 2: with every tile placed the focus is on Check (${f})`);
    }
    check(onTiles, "level 2: after a tile the focus is on a tile not placed yet");
    check(
      (await page.$$eval('[data-act="order-slot"]', (b) => b.map((x) => x.textContent.trim()).join(" "))) ===
        sentWords(LONG.w).join(" "),
      "level 2: the tiles stand in the slots in the order tapped",
    );
    await shot(`${pre}sentence-order-placed`);
    await noOverflow("sentence order, every tile placed");
    await page.keyboard.press("Enter");
    await page.waitForSelector(".sheet.good");
    check(await noFocus(), "level 2: Enter on Check checks, and the sheet keeps no focus");
    check((await page.$$(".exercise .slot.ok")).length === 6, "level 2, right: every slot green");
    await shot(`${pre}sentence-order-right`);
    await click("#fb-next");
    // level 3: two blanks in a sentence of six words; one typed with a typo is right, the word marked
    ex = await exerciseFor(LONG_ID, 3);
    check(ex.screen === "sg" && (await page.$$(".exercise .gap-in")).length === 2, "level 3: two blanks");
    await shot(`${pre}sentence-blanks`);
    await noOverflow("sentence blanks");
    const words = sentWords(LONG.w);
    const [b0, b1] = ex.blanks;
    await page.type('.gap-in[data-i="0"]', words[b0]);
    await page.keyboard.press("Enter"); // on to the empty blank
    check(
      await page.evaluate(() => document.activeElement?.matches('.gap-in[data-i="1"]')),
      "level 3: Enter in a blank moves on to the empty one",
    );
    await page.type('.gap-in[data-i="1"]', typo(words[b1]));
    await page.keyboard.press("Enter");
    await page.waitForSelector(".sheet.good");
    check(
      JSON.stringify(await marked()) === JSON.stringify([words[b1]]) &&
        (await text(".sheet .typed-as")).includes(typo(words[b1])),
      `level 3, a typo in “${words[b1]}”: right, the word marked, what was typed under it`,
    );
    await shot(`${pre}sentence-blanks-typo`);
    await noOverflow("sentence blanks, sheet with a typo");
    await click("#fb-next");
    // level 4: the first letters; a wrong sentence
    ex = await exerciseFor(LONG_ID, 4);
    check(
      ex.screen === "sh" && (await text(".hint-line")) === "I__ m_____ i_ m_____ W______ ü__________.",
      "level 4: first letters",
    );
    await shot(`${pre}sentence-hint`);
    await noOverflow("sentence hint");
    await page.type("#answer", "Ich möchte in meiner Wohnung schlafen");
    await page.keyboard.press("Enter");
    await page.waitForSelector(".sheet.bad");
    check(
      (await text(".sheet .compare .yours")) === "Ich möchte in meiner Wohnung schlafen" &&
        (await page.$eval("#answer", (el) => el.value)) === "Ich möchte in meiner Wohnung schlafen",
      "level 4, wrong: what was typed against the sentence, kept in the field",
    );
    await shot(`${pre}sentence-hint-wrong`);
    await noOverflow("sentence hint, wrong");
    await click("#fb-next");
    // level 5: from memory, typos and no capitals or umlauts: right, learned
    ex = await exerciseFor(LONG_ID, 5);
    check(ex.screen === "sw" && (await text(".badge.lv")) === "Уровень 5 · Предложение", "level 5: the sentence");
    check(!(await page.$(".hint-line")), "level 5: no first letters");
    await shot(`${pre}sentence-write`);
    await page.type("#answer", "ich mochte in meiner wohnung ubernachten");
    await page.keyboard.press("Enter");
    await page.waitForSelector(".sheet.good");
    check(
      JSON.stringify(await marked()) === JSON.stringify(["möchte", "übernachten"]) &&
        (await sheetNotes()).includes("Предложение выучено"),
      "level 5: ä/ö/ü typed as plain letters are typos within the limit; the sentence is learned",
    );
    await shot(`${pre}sentence-write-typo`);
    await noOverflow("sentence written, sheet with typos");
    await click("#fb-next");
    // a question mark and a capital inside: the tiles without it, a wrong order
    ex = await exerciseFor(S(KOMMST.id), 2);
    check((await text(".exercise .end")) === "?", "level 2: the question mark after the slots");
    for (let i = 0; i < 3; i++) await tap(`[data-act="order-tile"][data-i="${i}"]`);
    await click('[data-act="check-order"]');
    await page.waitForSelector(".sheet.bad");
    check(
      (await text(".sheet .compare .yours")) === `${ex.order.tiles.join(" ")}?` &&
        (await page.$$(".exercise .slot.bad")).length >= 2,
      "level 2, wrong: the order given, the slots out of place red",
    );
    await shot(`${pre}sentence-order-wrong`);
    await click("#fb-next");
    // level 1, a wrong pick: the Russian pick against the Russian translation
    ex = await exerciseFor(S(KOMMST.id), 1);
    const wrong = ex.options.findIndex((o) => !o.ok);
    await click(`[data-act="choose"][data-i="${wrong}"]`);
    await page.waitForSelector(".sheet.bad");
    const cmp = await page.$$eval(".sheet .compare dd", (els) => els.map((e) => [e.textContent.trim(), e.lang]));
    check(
      JSON.stringify(cmp) ===
        JSON.stringify([
          [ex.options[wrong].text, "ru"],
          [KOMMST.ru, "ru"],
        ]),
      `level 1, wrong: the pick against the translation, both Russian (${JSON.stringify(cmp)})`,
    );
    await shot(`${pre}sentence-choice-wrong`);
    await noOverflow("sentence choice, wrong");
    await click("#fb-next");
    await click('[data-act="close-run"]');
  };
  await levels(false);

  // the typed sentence stays in view above an on-screen keyboard
  await exerciseFor(LONG_ID, 5);
  await keyboardCheck("sentence-write", ".exercise .gloss");
  await scrolledAbove(page, "#answer", "a sentence card's");
  await exerciseFor(LONG_ID, 3);
  await keyboardCheck("sentence-blanks", ".exercise .gloss");
  await click('[data-act="close-run"]');

  // the word list wraps the sentence and its translation; the word page has no examples
  const wordPage = async (dark) => {
    const pre = dark ? "dark-" : "";
    await click('[data-act="go"][data-tab="words"]');
    if (await page.$('[data-act="close-word"]')) await click('[data-act="close-word"]');
    await page.$eval("#word-search", (el) => {
      el.value = "möchte";
      el.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await page.waitForSelector(`[data-act="open-word"][data-id="${LONG_ID}"]`);
    const row = await page.$eval(`[data-act="open-word"][data-id="${LONG_ID}"]`, (el) => ({
      de: el.querySelector(".wde-s").textContent,
      ru: el.querySelector(".wru").textContent,
      cut: el.querySelector(".wru").scrollWidth > el.querySelector(".wru").clientWidth,
    }));
    check(row.de === LONG.w && row.ru === LONG.ru && !row.cut, "word list: the sentence and its translation, whole");
    await shot(`${pre}sentence-word-list`);
    await noOverflow("word list with a sentence");
    await click(`[data-act="open-word"][data-id="${LONG_ID}"]`);
    await page.waitForSelector(".wcard");
    check(
      (await text(".wcard .wde")) === LONG.w &&
        !(await page.$(".section-h, .examples, .wcard .ftable")) &&
        (await text(".wcard .facts")).includes("предложение"),
      "word page: the sentence, no examples, no table; its part of speech",
    );
    check(
      (await page.$$eval(".debug [data-act='debug-level']", (els) => els.map((e) => e.textContent.trim()))).join() ===
        "0,1,2,3,4,5",
      "debug: a sentence card's steps are the levels 0–5",
    );
    await shot(`${pre}sentence-word-page`, true);
    await noOverflow("word page of a sentence");
    await click('[data-act="close-word"]');
    await page.$eval("#word-search", (el) => {
      el.value = "";
      el.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await sleep(300);
  };
  await wordPage(false);

  await pickTheme("dark");
  await click('[data-act="go"][data-tab="learn"]');
  await levels(true);
  await wordPage(true);
  await pickTheme("system");

  // the set goes with its progress: the backup below holds the sets it held before
  await click('[data-act="go"][data-tab="sets"]');
  await click(`[data-act="set-ask-delete"][data-set="${SX.id}"]`);
  await click('[data-act="set-delete"][data-keep="0"]');
  await waitMsg("удалён");
  check(
    !(await page.evaluate(
      (p) => Object.keys(window.da1.state.learn.progress).some((id) => id.startsWith(p)),
      `${SX.id}:`,
    )),
    "the sentence set and its progress are gone",
  );
}

/* ---------------- past cards (DESIGN 16) ---------------- */

// tools/fixtures/past-set.json: four verbs and their past cards, buchstabieren's with the longest head line, finden's
// with an irregular du (fandest). Every level through da1.setLevel, light and dark: the card, the choices, the typed
// forms (a wrong helper), a Präteritum and a Perfekt sentence with the bulb, the sittings of 1a and 4a; the word list,
// the word pages and their links, `kam` tapped. The set is deleted with its progress at the end.
{
  const PX = JSON.parse(fs.readFileSync(new URL("fixtures/past-set.json", import.meta.url)));
  const P = (id) => `${PX.id}:${id}`;
  const BUCH = P("buchstabieren-past");
  const FAND = P("finden-past");
  const KAM = P("kommen-past");
  const HEAD = "buchstabierte · hat buchstabiert";
  await click('[data-act="go"][data-tab="settings"]');
  await click('[data-act="go"][data-tab="sets"]');
  await upload("tools/fixtures/past-set.json");
  check((await waitMsg("добавлен")).includes("8 слов, 2 группы"), "a set of past cards is added");
  await click('[data-act="go"][data-tab="learn"]');
  // the head line wraps between its two forms, never inside one: each form on one line
  const headWhole = (sel) =>
    page.$$eval(`${sel} .wde .wpart`, (els) => els.length === 2 && els.every((e) => e.getClientRects().length === 1));
  // step 7 with a sentence of `tense`: the right answers so far turn the rotation (DESIGN 16.2)
  const sentenceOf = async (id, tense) => {
    for (let k = 0; k < 10; k++) {
      if (await page.$('[data-act="close-run"]')) await click('[data-act="close-run"]');
      await page.evaluate(
        (a, n) => {
          window.da1.setLevel(a, 7);
          Object.assign(window.da1.state.learn.progress[a], { answers: n, wrongAnswers: 0 });
        },
        id,
        k,
      );
      await click('[data-act="start"][data-mode="learn"]');
      const ex = await current();
      if (ex.tense === tense) return ex;
    }
    check(false, `a ${tense} sentence of ${id}`);
    return current();
  };

  const levels = async (dark) => {
    const pre = dark ? "dark-" : "";
    // level 0: the head line, the past translation, the infinitive, the Präteritum with the Perfekt, two sentences
    await exerciseFor(BUCH, 0);
    check((await text(".badge.lv")) === "Уровень 0 · Карточка", "a past card's level 0 is the card");
    check(
      (await text(".wcard .wde")) === HEAD && (await text(".wcard .gloss")) === "произнёс по буквам",
      "card: the head line and the past translation",
    );
    check(await headWhole(".wcard"), "card: the head line wraps between its forms");
    check(
      (await text(".wcard .present-of")) === "buchstabieren — произносить по буквам",
      "card: the infinitive and its translation",
    );
    const rows = await page.$$eval(".wcard .ftable tr", (r) =>
      r.map((x) => [...x.cells].map((c) => c.textContent.trim()).join(" ")),
    );
    check(
      rows.length === 6 && rows[5] === "Perfekt hat buchstabiert" && (await text(".wcard .forms-h")) === "Präteritum",
      `card: five Präteritum rows and the Perfekt (${rows.join(" | ")})`,
    );
    check((await page.$$(".wcard .example")).length === 2, "card: one sentence of each tense");
    await cardBarOnlyNext("card of a past card");
    await shot(`${pre}past-card`);
    await noOverflow("past card");
    // level 1: the Präteritum of er among two; a wrong pick
    let ex = await exerciseFor(BUCH, 1);
    check(ex.level === "pc" && (await text(".badge.lv")) === "Уровень 1 · Präteritum", "level 1: Präteritum");
    check((await text(".exercise .past-q")) === "buchstabieren → Präteritum", "level 1: the infinitive and the tense");
    check(ex.options.length === 2 && ex.options.find((o) => o.ok).text === "buchstabierte", "level 1: two options");
    await knowTopRight("past level 1");
    await shot(`${pre}past-pret-choice`);
    await noOverflow("past level 1");
    await page.keyboard.press(String(ex.options.findIndex((o) => !o.ok) + 1));
    await page.waitForSelector(".sheet.bad");
    check(
      (await text(".sheet .compare .yours")) === ex.options.find((o) => !o.ok).text &&
        (await text(".sheet .wde")) === HEAD &&
        (await text(".sheet .present-of")) === "buchstabieren — произносить по буквам",
      "level 1, wrong: the pick against the form; the sheet's head line and infinitive",
    );
    await shot(`${pre}past-pret-choice-wrong`);
    await noOverflow("past level 1, sheet");
    await click("#fb-next");
    // level 2: the Perfekt of er among two; the right one
    ex = await exerciseFor(BUCH, 2);
    check(ex.level === "pp" && (await text(".badge.lv")) === "Уровень 2 · Perfekt", "level 2: Perfekt");
    check((await text(".exercise .past-q")) === "buchstabieren → Perfekt", "level 2: the infinitive and the tense");
    await shot(`${pre}past-perf-choice`);
    await noOverflow("past level 2");
    await click(`[data-act="choose"][data-i="${ex.options.findIndex((o) => o.ok)}"]`);
    await page.waitForSelector(".sheet.good");
    await shot(`${pre}past-perf-choice-right`);
    await click("#fb-next");
    // level 3: the Präteritum typed, the past translation as a hint; capitals are free
    ex = await exerciseFor(BUCH, 3);
    check(ex.level === "pt" && (await text(".exercise .hint")) === "Подсказка: произнёс по буквам", "level 3: hint");
    await shot(`${pre}past-pret-typed`);
    await page.type("#answer", "Buchstabierte");
    await page.keyboard.press("Enter");
    await page.waitForSelector(".sheet.good");
    await shot(`${pre}past-pret-typed-right`);
    await click("#fb-next");
    // level 4: the Perfekt typed; the wrong helper is wrong, the sheet shows both
    ex = await exerciseFor(BUCH, 4);
    check(ex.level === "pf" && (await text(".exercise .past-q")) === "buchstabieren → Perfekt", "level 4: Perfekt");
    await shot(`${pre}past-perf-typed`);
    await page.type("#answer", "ist buchstabiert");
    await page.keyboard.press("Enter");
    await page.waitForSelector(".sheet.bad");
    check(
      (await text(".sheet .compare .yours")) === "ist buchstabiert" &&
        (await page.$$eval(".sheet .compare dd", (d) => d[1].textContent.trim())) === "hat buchstabiert",
      "level 4, a wrong helper: wrong, what was typed against the Perfekt",
    );
    await shot(`${pre}past-perf-typed-wrong`);
    await noOverflow("past level 4, sheet");
    await click("#fb-next");
    // level 5: a Präteritum sentence, right
    ex = await sentenceOf(BUCH, "pret");
    check(
      ex.targets.length === 1 && (await text(".badge.lv")) === "Уровень 5 · Форма в предложении",
      "a Präteritum gap",
    );
    await shot(`${pre}past-sentence-pret`);
    await noOverflow("past sentence, Präteritum");
    await page.type(".gap-in[data-i='0']", ex.targets[0]);
    await page.keyboard.press("Enter");
    await page.waitForSelector(".sheet.good");
    await shot(`${pre}past-sentence-pret-right`);
    await click("#fb-next");
    // a Perfekt sentence: two gaps; the bulb's second stage is the infinitive; a wrong helper marks the Perfekt row
    ex = await sentenceOf(BUCH, "perf");
    check(ex.targets.length === 2 && ex.targets[1] === "buchstabiert", "a Perfekt: the helper and the participle");
    await click('[data-act="hint-forms"]');
    await click('[data-act="hint-forms"]');
    check((await text('[data-hint="inf"]')) === "buchstabieren", "the bulb's second stage: the infinitive");
    await shot(`${pre}past-sentence-perf-hint`);
    await noOverflow("past sentence, Perfekt");
    await click('[data-act="hint-forms"]'); // the translation closes, the switch off again (DESIGN 18)
    check(
      (await page.evaluate(() => window.da1.state.settings.tr)) === false &&
        (await page.$eval('[data-hint="tr"]', (el) => el.hidden)),
      "the used-up bulb switches the translation off",
    );
    await page.type(".gap-in[data-i='0']", "bin");
    await page.type(".gap-in[data-i='1']", "buchstabiert");
    await page.keyboard.press("Enter");
    await page.waitForSelector(".sheet.bad");
    check(
      !!(await page.$(".sheet .ftable tr.perf.need")) && !(await page.$(".sheet .ftable tr.need:not(.perf)")),
      "a Perfekt sentence, a wrong helper: wrong, the Perfekt row marked",
    );
    await shot(`${pre}past-sentence-perf-wrong`, true);
    await noOverflow("past sentence, sheet");
    await click("#fb-next");
    // levels 1a and 4a: finden's irregular du, "du ___ (finden, Prät.)"
    ex = await exerciseFor(FAND, 5);
    check(
      ex.screen === "fc" && (await text(".badge.lv")) === "Уровень 1a · Формы" && ex.slot === "du",
      "level 1a: the irregular Präteritum slot",
    );
    check(
      (await text(".fprompt")).replace(/\s+/g, " ") === "du (finden, Prät.)",
      `level 1a: the person, the gap, the infinitive (${await text(".fprompt")})`,
    );
    await shot(`${pre}past-forms-choice`);
    await noOverflow("past forms choice");
    await click(`[data-act="fchoose"][data-i="${ex.options.findIndex((o) => o.ok)}"]`);
    await page.waitForSelector(".sheet.good");
    await click("#fb-next");
    ex = await exerciseFor(FAND, 6);
    check(ex.screen === "ft" && (await text(".badge.lv")) === "Уровень 4a · Формы письменно", "level 4a: typed");
    await page.type("#answer", "fandst");
    await page.keyboard.press("Enter");
    await page.waitForSelector(".fcorr");
    check((await text(".fcorr b")) === "fandest", "level 4a, wrong: the right form shown");
    await shot(`${pre}past-forms-typing-wrong`);
    await page.keyboard.press("Enter");
    await page.waitForSelector(".sheet.bad");
    check(!!(await page.$(".sheet .ftable tr.missed")), "the sitting's sheet: the missed person marked");
    await shot(`${pre}past-forms-sitting-sheet`, true);
    await click("#fb-next");
    await click('[data-act="close-run"]');
  };

  // the word list shows the head line; the past card's page links to its present card and back; kam tapped
  const wordPages = async (dark) => {
    const pre = dark ? "dark-" : "";
    const search = (term) =>
      page.$eval(
        "#word-search",
        (el, v) => {
          el.value = v;
          el.dispatchEvent(new Event("input", { bubbles: true }));
        },
        term,
      );
    await click('[data-act="go"][data-tab="words"]');
    if (await page.$('[data-act="close-word"]')) await click('[data-act="close-word"]');
    await search("buchstab");
    await page.waitForSelector(`[data-act="open-word"][data-id="${BUCH}"]`);
    check(
      (await text(`[data-act="open-word"][data-id="${BUCH}"] .wde-s`)) === HEAD,
      "word list: the past card's head line",
    );
    await shot(`${pre}past-word-list`);
    await noOverflow("word list with a past card");
    await click(`[data-act="open-word"][data-id="${BUCH}"]`);
    await page.waitForSelector(".wcard");
    check(await headWhole(".wcard"), "word page: the head line wraps between its forms");
    check((await text(".wcard .facts")).includes("прошедшее время"), "word page: the part of speech");
    check(
      (await page.$$eval(".debug [data-act='debug-level']", (els) => els.map((e) => e.textContent.trim()))).join() ===
        "0,1,2,3,4,5",
      "debug: a regular past card's steps are the levels 0–5",
    );
    await shot(`${pre}past-word-page`, true);
    await noOverflow("word page of a past card");
    // the infinitive opens the present card's page, which has a line back to the past card
    await click(`.wcard [data-act="open-linked"][data-id="${P("buchstabieren")}"]`);
    await page.waitForSelector(`.wcard [data-act="open-linked"][data-id="${BUCH}"]`);
    check(
      (await text(".wcard .wde")).startsWith("buchstabieren") &&
        (await text(`.wcard [data-act="open-linked"]`)).replace(/\s+/g, " ") === `Прошедшее: ${HEAD}`,
      "the present card's page: its past card's line",
    );
    check(await noFocus(), "the linked page keeps no focus");
    await shot(`${pre}past-present-page`, true);
    await noOverflow("word page of a present card with a past card");
    await click(`.wcard [data-act="open-linked"][data-id="${BUCH}"]`);
    await page.waitForSelector(`.wcard [data-act="open-linked"][data-id="${P("buchstabieren")}"]`);
    await click('[data-act="close-word"]');
    // kam in finden's sentence leads to kommen's past card
    await search("fand");
    await click(`[data-act="open-word"][data-id="${FAND}"]`);
    await page.waitForSelector(".wcard");
    await click('.examples .tw[data-t="kam"]');
    await page.waitForSelector(`.sheet.peek [data-peek="${KAM}"]`);
    check(
      (await text(`.sheet.peek [data-peek="${KAM}"] .wde`)) === "kam · ist gekommen" &&
        (await text(`.sheet.peek [data-peek="${KAM}"] .present-of`)) === "kommen — приходить / приезжать",
      "kam tapped: the past card of kommen",
    );
    await shot(`${pre}past-peek`);
    await click('.peek-top [data-act="peek-close"]');
    await click('[data-act="close-word"]');
    await search("");
    await sleep(300);
  };

  await levels(false);
  await wordPages(false);
  await pickTheme("dark");
  await click('[data-act="go"][data-tab="learn"]');
  await levels(true);
  await wordPages(true);
  await pickTheme("system");

  // the set goes with its progress: the backup below holds the sets it held before
  await click('[data-act="go"][data-tab="sets"]');
  await click(`[data-act="set-ask-delete"][data-set="${PX.id}"]`);
  await click('[data-act="set-delete"][data-keep="0"]');
  await waitMsg("удалён");
  check(
    !(await page.evaluate(
      (p) => Object.keys(window.da1.state.learn.progress).some((id) => id.startsWith(p)),
      `${PX.id}:`,
    )),
    "the past set and its progress are gone",
  );
}

/* ---------------- settings: export, reset, import ---------------- */

await click('[data-act="go"][data-tab="settings"]');
const exported = await page.evaluate(() => window.da1.exportData());
check(
  exported.format === 2 && exported.sets.map((x) => x.id).join() === "kurs-herbst,e2e-kurs,verben-test",
  "the backup is format 2 with the added sets",
);
const file = `${OUT}/export.json`;
fs.writeFileSync(file, JSON.stringify(exported));
// the question before the reset, shot, then cancelled: it goes, and nothing is reset
const progressCount = () => page.evaluate(() => Object.keys(window.da1.state.learn.progress).length);
const beforeReset = await progressCount();
await click('[data-act="ask-reset"]');
await page.waitForSelector('[data-act="reset-do"]', { visible: true });
await shot("settings-confirm-reset", true);
await click('[data-act="confirm-cancel"]');
check(
  !(await page.$('[data-act="reset-do"]')) && beforeReset > 0 && (await progressCount()) === beforeReset,
  "reset: cancel closes the question and resets nothing",
);
await click('[data-act="ask-reset"]');
await click('[data-act="reset-do"]');
check(
  await page.evaluate(() => Object.keys(window.da1.state.learn.progress).length === 0),
  "reset empties the progress",
);
await click('[data-act="go"][data-tab="sets"]');
await click('[data-act="set-ask-delete"][data-set="kurs-herbst"]');
await click('[data-act="set-delete"][data-keep="0"]');
await waitMsg("удалён");
await click('[data-act="go"][data-tab="settings"]');
const input = await page.$("#import-file");
await input.uploadFile(file);
await sleep(700);
check(
  await page.evaluate(
    (k) => Object.keys(window.da1.state.learn.progress).length === k,
    Object.keys(exported.learn.progress).length,
  ),
  "import restores the progress",
);
check(
  await page.evaluate(() => window.da1.sets().some((x) => x.id === "kurs-herbst" && x.loaded)),
  "import restores a deleted added set",
);
fs.writeFileSync(file, JSON.stringify({ ...exported, app: "Another App", format: 1 }));
await (await page.$("#import-file")).uploadFile(file);
await sleep(400);
check((await text("#toast")).includes("не подходит"), "a foreign file is rejected");
fs.rmSync(file);

await page.evaluate(() => (window.e2eSamePage = true));
await click('[data-act="set-lang"][data-v="en"]');
check(
  (await text(".tabbar")).includes(STR.en["tab.learn"]) && (await page.evaluate(() => window.e2eSamePage === true)),
  "the language changes at once",
);
// the foreign file's toast goes first: a toast still showing follows the language (docs/design/IMPLEMENTATION.md,
// "The screens")
await toastGone();
await shot("settings-en", true);
check((await text(".tabbar")).includes("Learn"), "English interface");

/* ---------------- dark theme ---------------- */

await click('[data-act="set-theme"][data-v="dark"]');
await click('[data-act="go"][data-tab="learn"]');
await shot("dark-home");
ex = await exerciseFor(sehens.id, 4);
await knowTopRight("dark level 4");
await shot("dark-level4");
ex = await exerciseFor(long.id, 2);
await click(`[data-act="vowel"][data-c="${ex.vowels.need[0]}"]`);
await click(`[data-act="vowel"][data-c="${ex.vowels.options.find((c) => c !== ex.vowels.need[1])}"]`);
await shot("dark-level2-filling");
await click('[data-act="check-vowels"]');
await page.waitForSelector(".sheet.bad");
await shot("dark-level2-checked");
await click("#fb-next");
await exerciseFor(byAnswer("Fahrkartenschalter").id, 0);
await cardBarOnlyNext("dark card of a long word");
await shot("dark-level0-long");
await noOverflow("level 0 long word");
await exerciseFor("verben-test:sein", 0);
await shot("dark-forms-card-sein");
await exerciseFor("verben-test:fahren", 0);
await shot("dark-forms-card");
await exerciseFor("verben-test:sprechen", 0);
await shot("dark-forms-card-sprechen");
await exerciseFor("verben-test:lesen", 0);
await shot("dark-forms-card-lesen");
await exerciseFor("verben-test:nehmen", 0);
await shot("dark-forms-card-nehmen");
await exerciseFor("verben-test:können", 0);
await shot("dark-forms-card-koennen");
await exerciseFor("verben-test:aufstehen", 0);
await shot("dark-forms-card-aufstehen");
await click('.wcard .tw[data-m="1"]');
await page.waitForSelector(".sheet.peek");
await shot("dark-peek-aufstehen");
await click('.peek-top [data-act="peek-close"]');
await click(".wcard .tw");
await page.waitForSelector(".sheet.peek");
await shot("dark-peek");
await click('.peek-top [data-act="peek-close"]');
ex = await exerciseFor("verben-test:sein", 5);
await click(`[data-act="fchoose"][data-i="${ex.options.findIndex((o) => !o.ok)}"]`);
await shot("dark-forms-choice-wrong");
ex = await exerciseFor("verben-test:aufstehen", 7);
await page.type(".gap-in[data-i='0']", ex.targets[0]);
await shot("dark-forms-gap2");
await click('[data-act="dont-know"]');
await page.waitForSelector(".sheet.bad .ftable tr.need");
await shot("dark-forms-gap-wrong");
await click("#fb-next");
for (let round = 0; round < 2; round++) {
  ex = await exerciseFor(V("zurückfahren"), 7);
  if (await page.$('.fsent ~ [data-hint="tr"], .sent [data-hint="tr"]')) break;
  await page.type(".gap-in[data-i='0']", ex.targets[0]);
  await page.type(".gap-in[data-i='1']", ex.targets[1]);
  await page.keyboard.press("Enter");
  await page.waitForSelector(".sheet.good");
  await click("#fb-next");
}
await click('[data-act="hint-forms"]');
await shot("dark-forms-hint-1");
await click('[data-act="hint-forms"]');
await shot("dark-forms-hint-2");
await click('[data-act="close-run"]');
// the verb's bulb switched the translation on: a word's gap opens with it (DESIGN 18); its bulb switches it off
await page.evaluate(
  (id, ru) => window.da1.setTranslations({ ...window.da1.translations(), [id]: ru }),
  gapWord.id,
  fakeRu(gapWord.id),
);
ex = await exerciseFor(gapWord.id, 5, 2); // 5a passed: the gap, whatever the random draws before
check(
  (await page.evaluate(() => window.da1.state.settings.tr)) === true &&
    (await text(".exercise .tr")) === `RU ${gapWord.id} ${ex.sentence.idx}` &&
    (await page.$eval(".exercise .hint-btn", (b) => b.getAttribute("aria-pressed") === "true")),
  "dark: the gap opens with its translation after the verb's bulb",
);
await shot("dark-level5-gap-tr-on");
await click(".exercise .hint-btn");
check((await page.evaluate(() => window.da1.state.settings.tr)) === false, "dark: the gap's bulb switches it off");
await click('[data-act="close-run"]');
// a forgiven wrong article (DESIGN 20)
await click('[data-act="go"][data-tab="settings"]');
await click("#set-forgive-article");
await click('[data-act="go"][data-tab="learn"]');
await exerciseFor(tag.id, 5, 1);
await page.type("#answer", "Tag");
await click('[data-act="article"][data-a="das"]');
await click('.typed [type="submit"]');
await page.waitForSelector(".sheet.good .fb-note.warn");
await shot("dark-forgiven");
await click("#fb-next");
await exerciseFor(tag.id, 5, 1);
await page.type("#answer", "Nacht");
await click('[data-act="article"][data-a="die"]');
await click('.typed [type="submit"]');
await page.waitForSelector(".sheet.bad");
await shot("dark-wrong");
await click("#fb-next");
// English: “Guessed” beside “Next”; Enter is “Next”
ex = await exerciseFor(name.id, 1);
await click(`[data-act="choose"][data-i="${ex.options.findIndex((o) => o.ok)}"]`);
await page.waitForSelector('.sheet.good [data-act="guessed"]');
check((await text('.sheet [data-act="guessed"]')) === STR.en.guessed, "the button says “Guessed”");
await noOverflow("the sheet with “Guessed”");
await shot("dark-guessed-offered");
await page.keyboard.press("Enter");
check(await sheetGone(), "Enter on the sheet with “Guessed” is “Next”");
check((await progressOf(name.id)).step === 2, "… and the right answer stays");
await click('[data-act="close-run"]');
await click('[data-act="go"][data-tab="stats"]');
await shot("dark-stats");
await click('[data-act="go"][data-tab="words"]');
await shot("dark-words");
await click('[data-act="go"][data-tab="settings"]');
await click("#set-forgive-article"); // off again
await click('[data-act="go"][data-tab="sets"]');
await page.waitForSelector('[data-set-block="kurs-herbst"]');
await shot("dark-sets", true);
// "system" follows the phone
await click('[data-act="go"][data-tab="settings"]');
await click('[data-act="set-theme"][data-v="system"]');
await media(page, "dark");
await shot("dark-system-settings");
check(
  await page.evaluate(() => getComputedStyle(document.body).backgroundColor !== "rgb(251, 244, 236)"),
  "system theme follows prefers-color-scheme: dark",
);
await media(page, "light");
await click('[data-act="set-lang"][data-v="ru"]');

/* ---------------- persistence and offline ---------------- */

await click('[data-act="go"][data-tab="learn"]');
const before = await page.evaluate(() => window.da1.state.learn.tick);
await page.reload({ waitUntil: "networkidle0" });
await page.waitForSelector(".kpis");
check((await page.evaluate(() => window.da1.state.learn.tick)) === before, "progress survives a reload");
check(
  await page.evaluate(() => window.da1.sets().some((x) => x.id === "e2e-kurs" && x.loaded)),
  "added sets survive a reload",
);
check(await page.evaluate(async () => !!(await navigator.serviceWorker.ready).active), "service worker active");
// back in the foreground the app asks for a new version, at most once an hour
{
  const fg = () => page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  const checks = (back = 0) => page.evaluate((b) => window.da1.updateChecks(b), back);
  await page.waitForFunction(() => window.da1.updateChecks() >= 0);
  const c0 = await checks();
  await fg();
  check((await checks()) === c0, "foreground within the hour: no update check");
  await checks(61 * 60 * 1000);
  await fg();
  check((await checks()) === c0 + 1, "foreground after an hour: the app asks for an update");
  await fg();
  check((await checks()) === c0 + 1, "… and not again right after");
}
await sleep(1000);
await offline(page, true);
// the reload itself must succeed: one that never ends leaves the page from before it, whose .kpis would pass
const reloaded = await page.reload({ waitUntil: "domcontentloaded" }).then(
  () => true,
  () => false,
);
const offlineStart =
  reloaded &&
  (await page.waitForSelector(".kpis", { timeout: 8000 }).then(
    () => true,
    () => false,
  ));
if (offlineStart) await click('[data-act="start"][data-mode="learn"]');
check(offlineStart && !!(await current()), "the app starts and teaches offline");
await offline(page, false);
// a failed start leaves the browser's error page: the app again, so that the run goes on and reports the check
if (!offlineStart) await page.goto(APP + "?debug", { waitUntil: "networkidle0" });

/* ---------------- stored progress, and an imported backup ---------------- */

// A fresh browser profile; `storage` (raw localStorage entries) is written from a page of the same origin
// outside the app, so no app code runs in between.
// A fresh device (no storage) gets the first-start window, which is answered with "switch on" unless
// `welcome` is "keep". `init` runs in every new document before the page's scripts (after the frozen clock);
// `now` is the page's frozen time instead of E2E_NOW; `base` the app's address (localhost for WebAuthn, which
// refuses an IP address); `before(p)` runs before the first page opens.
async function freshProfile(name, storage = {}, { welcome = "on", init, now, base = BASE, before } = {}) {
  const p = await newPage({ name, now });
  if (init) await p.evaluateOnNewDocument(init);
  if (before) await before(p);
  await blankPage(p, base);
  await p.evaluate((raw) => {
    localStorage.clear();
    for (const [k, v] of Object.entries(raw)) localStorage.setItem(k, v);
  }, storage);
  await p.goto(base + "?debug", { waitUntil: "networkidle0" });
  await p.waitForSelector(".kpis");
  if (welcome === "on" && (await p.$("#modal .welcome"))) {
    await p.$eval('[data-act="welcome-on"]', (el) => el.click());
    await p.waitForFunction(() => document.querySelector("#modal").hidden && window.da1.order().length > 0);
  }
  return p;
}
// The engine's next exercise is a word the app knows, of the enabled sets.
async function nextIsSensible(p, what) {
  await p.$eval('[data-act="start"][data-mode="learn"]', (el) => el.click());
  await sleep(150);
  const r = await p.evaluate(() => {
    const ex = window.da1.current();
    return ex && { id: ex.id, known: !!window.da1.byId(ex.id), enabled: window.da1.order().includes(ex.id) };
  });
  check(!!r && r.known && r.enabled, `${what}: the next exercise is a known, enabled word (${r?.id})`);
  await p.$eval('[data-act="close-run"]', (el) => el.click());
}
const storageOf = (p) => p.evaluate(() => ({ ...localStorage }));

// Progress in the current shape (with a word of a set that is not there, and a group switched off) loads as
// it is and opening the app does not rewrite it, except learn: home wakes the due words and saves that (DESIGN 21.1).
{
  const fixture = JSON.parse(fs.readFileSync(new URL("fixtures/progress-v2.json", import.meta.url)));
  const p = await freshProfile("stored progress", fixture.localStorage, { welcome: "keep" });
  check(!(await p.$("#modal .welcome")), "a device with progress: no first-start window");
  const stored = await storageOf(p);
  check(
    Object.entries(fixture.localStorage).every(([k, v]) => k === "da1:v2:learn" || stored[k] === v),
    "stored progress: opening the app does not rewrite it",
  );
  // learn as the app holds it: the home screen woke the due words (DESIGN 6.2) and saved that
  const state = await p.evaluate(() => JSON.parse(JSON.stringify(window.da1.state)));
  check(
    stored["da1:v2:learn"] === JSON.stringify(encodeLearn(state.learn)),
    "stored progress: the woken words are saved",
  );
  check(
    JSON.stringify(encodeDays(state.days)) === JSON.stringify(fixture.exported.days) &&
      JSON.stringify(state.settings) === JSON.stringify(fixture.exported.settings),
    "stored progress: days and settings load unchanged",
  );
  await nextIsSensible(p, "stored progress");
  await p.close();
}

// A learner's backup (tools/fixtures/backup-v2.json, synthetic: 60 words, verbs on their forms path among them),
// imported through Settings in a fresh profile.
{
  const fx = JSON.parse(fs.readFileSync(new URL("fixtures/backup-v2.json", import.meta.url)));
  const p = await freshProfile("backup import");
  await p.$eval('[data-act="go"][data-tab="settings"]', (el) => el.click());
  await p.waitForSelector("#import-file");
  await (await p.$("#import-file")).uploadFile("tools/fixtures/backup-v2.json");
  await sleep(800);
  check((await p.$eval("#toast", (el) => el.textContent)).includes("загружен"), "backup import: accepted");
  const learn = JSON.parse((await storageOf(p))["da1:v2:learn"]);
  const state = await p.evaluate(() => JSON.parse(JSON.stringify(window.da1.state)));
  check(Object.keys(learn.progress).length === 60, "backup import: 60 words");
  check(
    Object.entries(fx.learn.progress).every(([key, e]) => JSON.stringify(learn.progress[key]) === JSON.stringify(e)),
    "backup import: a backup of this version passes unchanged, every word with the same state",
  );
  check(learn.tick === fx.learn.tick && learn.last === fx.learn.last, "backup import: tick and last");
  check(
    JSON.stringify(encodeDays(state.days)) === JSON.stringify(fx.days) &&
      JSON.stringify(state.settings) === JSON.stringify(fx.settings),
    "backup import: days and settings identical",
  );
  await p.$eval('[data-act="go"][data-tab="learn"]', (el) => el.click());
  await p.waitForSelector(".kpis");
  await snap("imported-progress", p);
  await nextIsSensible(p, "backup import");
  await p.close();
}

// The app goes to the background while the first-start window is open (nothing changed, so nothing is written,
// DESIGN 21): the window is still there at the next start, and A1 stays off until it is answered (DESIGN 10.6).
{
  const p = await freshProfile("first start, hidden", {}, { welcome: "keep" });
  check(!!(await p.$("#modal .welcome")), "fresh device, hidden: the first-start window");
  await p.evaluate(() => {
    Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  const stored = await storageOf(p);
  check(
    stored["da1:v2:learn"] === undefined && stored["da1:v2:settings"] === undefined,
    "fresh device, hidden: nothing changed, nothing was written (the settings not either)",
  );
  await p.reload({ waitUntil: "networkidle0" });
  await p.waitForSelector(".kpis");
  check(
    !!(await p.$("#modal .welcome")) && (await p.evaluate(() => window.da1.sets().every((x) => !x.on))),
    "fresh device, hidden, reloaded: the window is still there, A1 off",
  );
  await p.close();
}

// The first-start window can be closed without switching anything on; it does not come back (DESIGN 10.6).
{
  const p = await freshProfile("first start, closed", {}, { welcome: "keep" });
  check(!!(await p.$("#modal .welcome")), "fresh device: the first-start window");
  await p.$eval('[data-act="welcome-close"]', (el) => el.click());
  await p.waitForFunction(() => document.querySelector("#modal").hidden);
  check(
    (await p.evaluate(() => window.da1.sets().every((x) => !x.on))) && !!(await p.$("#view .kpis")),
    "window closed: no set on, the home screen renders",
  );
  await p.reload({ waitUntil: "networkidle0" });
  await p.waitForSelector(".kpis");
  check(
    !(await p.$("#modal .welcome")) && (await p.evaluate(() => window.da1.sets().every((x) => !x.on))),
    "window closed: it does not come back, the sets stay off",
  );
  await p.close();
}

// A key held down acts once (DESIGN 5): the browser repeats its keydown until it is let go.
{
  const p = await freshProfile("held key");
  const at = () =>
    p.evaluate(() => {
      const ex = window.da1.current();
      return ex && [ex.id, ex.screen, ex.sit?.i ?? ""].join(" ");
    });
  const start = () => p.$eval('[data-act="start"][data-mode="learn"]', (el) => el.click());
  // Enter pressed, what the press led to, then five repeats and the key let go: where they led
  const hold = async () => {
    await p.keyboard.down("Enter");
    await sleep(100);
    const pressed = await at();
    for (let i = 0; i < 5; i++) {
      await p.keyboard.down("Enter");
      await sleep(60);
    }
    await p.keyboard.up("Enter");
    return { pressed, held: await at() };
  };
  await start();
  await p.waitForSelector('[data-act="card-next"]');
  const card = await at();
  const passed = await hold();
  check(
    passed.pressed !== card && passed.held === passed.pressed,
    `a held Enter passes one new card (${card} → ${passed.pressed} → ${passed.held})`,
  );
  await p.$eval('[data-act="close-run"]', (el) => el.click());
  await p.evaluate((id) => window.da1.setLevel(id, 5, 1), byAnswer("kommen").id);
  await start();
  await p.type("#answer", "kommen");
  const answered = await hold();
  check(
    answered.held === answered.pressed && !!(await p.$(".sheet.good")),
    `a held Enter checks the answer and leaves its sheet open (${answered.pressed} → ${answered.held})`,
  );
  // a sitting keeps the focus in its field, whose form Enter submits: "check", then "next" from the right form
  await p.$eval('[data-act="close-run"]', (el) => el.click());
  await p.evaluate((id) => window.da1.setLevel(id, 6), byAnswer("sein").id);
  await start();
  await p.type("#answer", "x");
  const wrong = await hold();
  check(
    wrong.held === wrong.pressed && !!(await p.$(".fcorr")),
    `a held Enter leaves a sitting's right form on the screen (${wrong.pressed} → ${wrong.held})`,
  );
  await p.close();
}

// Sets screen: the address of each built-in set; the preset links of the owner's two sets, the lessons set added and
// resynced with the fetch stubbed (no request leaves the test).
{
  const PRESET = "https://raw.githubusercontent.com/lezeroq/deu-trainer/main/sets/artsiom-a1-lessons.json";
  const PRONOUNS = "https://raw.githubusercontent.com/lezeroq/deu-trainer/main/sets/pronomen.json";
  const ADD = '[data-preset="artsiom-a1-lessons"] [data-act="preset-add"]';
  const lessons = fs.readFileSync(new URL("../sets/artsiom-a1-lessons.json", import.meta.url), "utf8");
  const stub = (p) =>
    p.evaluate(
      (url, txt) => {
        const real = window.fetch.bind(window);
        window.presetFetches = 0;
        window.fetch = (u, o) => {
          if (String(u) !== url) return real(u, o);
          window.presetFetches++;
          return Promise.resolve(new Response(txt, { status: 200, headers: { "Content-Type": "application/json" } }));
        };
      },
      PRESET,
      lessons,
    );
  const lessonsSet = async (p) =>
    (await p.evaluate(() => window.da1.sets())).find((x) => x.id === "artsiom-a1-lessons");
  const msg = (p) => p.$eval("#sets-msg", (el) => el.textContent);

  const p = await freshProfile("preset link");
  await p.evaluate(() => (location.hash = "sets"));
  await p.waitForSelector('[data-act="preset-add"]');
  const srcs = await p.$$eval(".set-src", (els) => els.map((el) => el.textContent));
  check(
    sets.every((s) => srcs.some((x) => x.endsWith(`/data/sets/${s.file}`))),
    `the built-in sets show their address (${srcs.slice(0, 2).join(", ")})`,
  );
  check(srcs.includes(PRESET) && srcs.includes(PRONOUNS), "the preset sets show their links before they are added");
  const presets = await p.$$eval("[data-preset]", (els) => els.map((el) => el.dataset.preset));
  check(
    presets.join() === "artsiom-a1-lessons,pronomen" && (await p.$$('[data-act="preset-add"]')).length === 2,
    `both preset blocks, in order, each with Add (${presets.join(", ")})`,
  );
  await snap("sets-preset", p);
  await stub(p);
  await p.$eval(ADD, (el) => el.click());
  await p.waitForFunction(() => window.da1.sets().some((x) => x.id === "artsiom-a1-lessons"), { timeout: 5000 });
  let set = await lessonsSet(p);
  check(
    set.source?.kind === "url" && set.source.url === PRESET && set.on && !(await p.$(ADD)),
    "preset: added from its link, on, the Add button gone",
  );
  check(!!(await p.$('[data-preset="pronomen"] [data-act="preset-add"]')), "preset: the other one is still offered");
  check((await msg(p)).includes("добавлен"), "preset: the screen says it was added");
  await p.$eval('[data-set-block="artsiom-a1-lessons"] [data-act="set-resync"]', (el) => el.click());
  await p.waitForFunction(() => document.querySelector("#sets-msg").textContent.includes("без изменений"));
  check((await p.evaluate(() => window.presetFetches)) === 2, "preset: Resync fetches the preset link again");
  await p.close();

  // the same set on the device from another source (the relative link): the preset recognises it by its id
  const q = await freshProfile("preset over another source");
  await q.evaluate(() => (location.hash = "sets"));
  await q.waitForSelector("#set-link");
  await q.type("#set-link", "sets/artsiom-a1-lessons.json");
  await q.$eval('[data-form="set-link"]', (f) => f.requestSubmit());
  await q.waitForFunction(() => window.da1.sets().some((x) => x.id === "artsiom-a1-lessons"), { timeout: 5000 });
  set = await lessonsSet(q);
  check(
    set.source?.url === `${BASE}sets/artsiom-a1-lessons.json` && !(await q.$(ADD)),
    "a set of the preset's id from another source: no second Add",
  );
  await stub(q);
  await q.$eval('[data-set-block="artsiom-a1-lessons"] [data-act="set-resync"]', (el) => el.click());
  await q.waitForFunction(() => document.querySelector("#sets-msg").textContent.includes("без изменений"));
  set = await lessonsSet(q);
  check(
    set.source?.url === PRESET && (await q.evaluate(() => window.presetFetches)) === 1,
    "Resync of it fetches the preset link and switches its source to it",
  );
  await q.close();
}

/* ---------------- without IndexedDB (set before load) ---------------- */

// A browser that refuses IndexedDB, in a fresh profile each, set before the app's
// scripts run: missing (`window.indexedDB` undefined), blocked (reading it throws a SecurityError, as a private
// window may) and `indexedDB.open` throwing. Each stub checks itself in the same script (`e2eStub`). In all three
// there are no added sets and learning works; missing or blocked, the Sets screen says it cannot keep added sets
// and adding one answers that; when only `open` throws the browser has IndexedDB (no note) and the set fails to save.
{
  const noDb = STR.ru["sets.noDb"];
  const saveFail = STR.ru["sets.saveFail"].split("{why}")[0];
  const cases = [
    {
      name: "missing",
      shot: "nodb-missing",
      init: () => {
        Object.defineProperty(window, "indexedDB", { value: undefined, configurable: true });
        window.e2eStubHolds = () => typeof indexedDB === "undefined";
        window.e2eStub = window.e2eStubHolds();
      },
    },
    {
      name: "blocked",
      shot: "nodb-blocked",
      init: () => {
        Object.defineProperty(window, "indexedDB", {
          get() {
            throw new DOMException("denied", "SecurityError");
          },
          configurable: true,
        });
        const read = () => typeof indexedDB;
        window.e2eStubHolds = () => {
          try {
            read();
            return false;
          } catch (e) {
            return e.name === "SecurityError";
          }
        };
        window.e2eStub = window.e2eStubHolds();
      },
    },
    {
      name: "open throws",
      shot: "nodb-open-throws",
      init: () => {
        IDBFactory.prototype.open = () => {
          throw new DOMException("no", "UnknownError");
        };
        window.e2eStubHolds = () => {
          try {
            indexedDB.open("e2e");
            return false;
          } catch (e) {
            return typeof indexedDB === "object" && e.name === "UnknownError";
          }
        };
        window.e2eStub = window.e2eStubHolds();
      },
    },
  ];
  for (const c of cases) {
    const at = `IndexedDB ${c.name}`;
    const p = await freshProfile(at, {}, { init: c.init });
    // what the stub's own script found before the app, and the same again now that the app has started
    check(
      await p.evaluate(() => window.e2eStub === true && window.e2eStubHolds() === true),
      `${at}: the stub is in place before the app's scripts run, and still after`,
    );
    const added = () => p.evaluate(() => window.da1.sets().filter((s) => !s.builtin));
    check(!(await added()).length, `${at}: no added sets`);
    await p.evaluate(() => (location.hash = "sets"));
    // the screen is drawn with its sets and the field; missing or blocked, the note is waited for
    await p.waitForSelector("#set-link");
    await p.waitForSelector(".set-src");
    if (c.name !== "open throws")
      await p
        .waitForFunction(
          (t) => [...document.querySelectorAll(".warn-note")].some((el) => el.textContent.trim() === t),
          { timeout: 5000 },
          noDb,
        )
        .catch(() => {});
    const notes = await p.$$eval(".warn-note", (els) => els.map((el) => el.textContent.trim()));
    if (c.name === "open throws") check(!notes.includes(noDb), `${at}: no such note`);
    else check(notes.includes(noDb), `${at}: the Sets screen says it cannot keep added sets`);
    // Missing or blocked, Add from a file, the link field and its Add button are disabled: no set can be added (main
    // answers a form sent by a script anyway with sets.noDb; the new page's app layer refuses a command whose control
    // is disabled, IMPLEMENTATION.md, "The app layer"). When only `open` throws they work, and the set fails to save.
    const off = await p.evaluate(() =>
      ['[data-act="set-add-file"]', "#set-link", '[data-form="set-link"] [type="submit"]'].map(
        (sel) => document.querySelector(sel).disabled,
      ),
    );
    if (c.name !== "open throws") check(off.every(Boolean), `${at}: adding from a file or a link is disabled (${off})`);
    else {
      check(!off.some(Boolean), `${at}: adding from a file or a link is there (${off})`);
      await p.type("#set-link", "sets/e2e-kurs.json");
      await p.$eval('[data-form="set-link"] [type="submit"]', (el) => el.click());
      await p
        .waitForFunction(
          (w) => document.querySelector("#sets-msg").textContent.trim().startsWith(w),
          { timeout: 5000 },
          saveFail,
        )
        .catch(() => {});
      const said = await p.$eval("#sets-msg", (el) => el.textContent.trim());
      check(said.startsWith(saveFail), `${at}: adding a set fails to save (${said})`);
    }
    check(!(await added()).length, `${at}: still no added set`);
    await shot(c.shot, true, p);
    await p.$eval('[data-act="go"][data-tab="learn"]', (el) => el.click());
    await p.waitForSelector(".kpis");
    await nextIsSensible(p, at);
    await p.close();
  }
}

/* ---------------- the ?debug helpers ---------------- */

// main's window.da1: `state` and 20 functions.
const HELPERS = [
  "state",
  "words",
  "conj",
  "peek",
  "lookup",
  "examples",
  "current",
  "today",
  "setLevel",
  "again",
  "updateChecks",
  "exportData",
  "sets",
  "order",
  "allLoaded",
  "byId",
  "shiftDays",
  "restAll",
  "translations",
  "setTranslations",
  "fakeHistory",
];
// the new page's da1 beyond main's: the word card's debug buttons (IMPLEMENTATION.md, "The app layer")
const NEXT_HELPERS = ["level", "tryArt"];
// The names of da1 (`names`) against main's HELPERS plus `more`: those it has beyond them, those it lacks.
const helperNames = (names, more) => {
  const want = [...HELPERS, ...more];
  return { extra: names.filter((k) => !want.includes(k)).sort(), missing: want.filter((k) => !names.includes(k)) };
};
/* ---------------- the speak buttons reach the voice ---------------- */

// A German voice stands in for the browser's speech synthesis (headless Chrome has none): each speak button is
// tapped where it shows, at its centre, so a part drawn over it fails too, and what it says reaches the voice.
{
  const p = await freshProfile(
    "speech",
    {},
    {
      init: () => {
        window.e2eSpoken = [];
        const voice = { lang: "de-DE", name: "e2e", default: true, localService: true, voiceURI: "e2e" };
        const synth = {
          speaking: false,
          pending: false,
          paused: false,
          getVoices: () => [voice],
          speak: (u) => window.e2eSpoken.push(u.text),
          cancel() {},
          resume() {},
          addEventListener() {},
        };
        Object.defineProperty(window, "speechSynthesis", { value: synth, configurable: true });
        window.SpeechSynthesisUtterance = class {
          constructor(text) {
            this.text = text;
          }
        };
      },
    },
  );
  const spoken = () => p.evaluate(() => window.e2eSpoken.at(-1));
  const tap = async (sel) => {
    const b = await (await p.$(sel)).boundingBox();
    await p.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2);
    await sleep(150);
  };
  await p.evaluate(() => (location.hash = "words"));
  await p.waitForSelector('[data-act="open-word"]');
  await p.$eval('[data-act="open-word"]', (el) => el.click());
  await p.waitForSelector(".wpage .sh-disc [data-act='speak']");
  const disc = await p.$eval(".wpage .sh-disc [data-act='speak']", (el) => el.dataset.text);
  await tap(".wpage .sh-disc [data-act='speak']");
  check(!!disc && (await spoken()) === disc, `speech: the word page's disc says the word (${disc})`);
  await p.waitForSelector(".examples [data-act='speak']");
  const sentence = await p.$eval(".examples [data-act='speak']", (el) => el.dataset.text);
  await tap(".examples [data-act='speak']");
  check((await spoken()) === sentence, "speech: an example's speak button says its sentence");
  await p.$eval('[data-act="close-word"]', (el) => el.click());
  await p.evaluate(() => (location.hash = "learn"));
  await p.waitForSelector('[data-act="start"][data-mode="learn"]');
  await p.$eval('[data-act="start"][data-mode="learn"]', (el) => el.click());
  await p.waitForSelector(".whead [data-act='speak']");
  const word = await p.$eval(".whead [data-act='speak']", (el) => el.dataset.text);
  await tap(".whead [data-act='speak']");
  check((await spoken()) === word, "speech: the card's speak button says the word");
  await p.close();
}

// In a fresh profile with the stored progress of tools/fixtures/progress-v2.json: the helpers are there; the sets
// load, an exercise and a peek open; then each writing helper in turn, followed where it shows by a screenshot. Then
// the day near midnight.
{
  const fixture = JSON.parse(fs.readFileSync(new URL("fixtures/progress-v2.json", import.meta.url)));
  const p = await freshProfile("?debug", fixture.localStorage, { welcome: "keep" });
  const go = (sel) => p.$eval(sel, (el) => el.click());
  const tab = async (name, ready) => {
    await go(`[data-act="go"][data-tab="${name}"]`);
    await p.waitForSelector(ready);
  };
  const lacking = await p.evaluate(
    (names) =>
      names.filter((k) => typeof window.da1?.[k] !== (k === "state" ? "object" : "function") || !window.da1[k]),
    HELPERS,
  );
  check(!lacking.length, `?debug: window.da1 has every helper of main${lacking.length ? ` (not ${lacking})` : ""}`);
  // and nothing else: main's names exactly and the app's two more (level, tryArt)
  const names = await p.evaluate(() => Object.keys(window.da1));
  const { extra, missing } = helperNames(names, NEXT_HELPERS);
  check(
    !extra.length && !missing.length,
    "?debug: window.da1 has no other helper than main's, level and tryArt" +
      `${extra.length ? ` (also ${extra})` : ""}${missing.length ? ` (not ${missing})` : ""}`,
  );
  await p.waitForFunction(() => window.da1.allLoaded(), { timeout: 10000 });
  await go('[data-act="start"][data-mode="learn"]');
  await p.waitForFunction(() => window.da1.current());
  await go('[data-act="close-run"]');
  await p.waitForSelector('[data-act="start"][data-mode="learn"]');
  // a word with an example sentence at step 5: a gap in a sentence whose other words can be tapped
  const withEx = await p.evaluate(() => window.da1.order().find((id) => window.da1.examples()[id]?.length));
  await p.evaluate((id) => window.da1.setLevel(id, 5), withEx);
  await go('[data-act="start"][data-mode="learn"]');
  await p.waitForSelector(".exercise .tw:not(.none)");
  await go(".exercise .tw:not(.none)");
  await p.waitForSelector(".sheet.peek");
  await go('.peek-top [data-act="peek-close"]');
  await go('[data-act="close-run"]');
  await p.waitForSelector(".kpis");

  const first = await p.evaluate(() => window.da1.order()[0]);
  await p.evaluate((id) => window.da1.setLevel(id, 5), first);
  await shot("debug-setlevel", false, p);
  await p.evaluate((id) => window.da1.again(id), first);
  await p.evaluate(() => window.da1.shiftDays(1));
  await tab("settings", ".debug");
  await p.$eval(".debug", (el) => el.scrollIntoView({ block: "center" }));
  await shot("debug-shift", false, p);
  await p.evaluate(() => window.da1.restAll());
  await tab("learn", ".kpis");
  await shot("debug-rest", false, p);
  // two made-up translations, as the test's `injected`: the first two words of the order with an example
  const [a, b] = await p.evaluate(() =>
    window.da1
      .order()
      .filter((id) => window.da1.examples()[id]?.length)
      .slice(0, 2),
  );
  await p.evaluate(
    (ids) => {
      const made = Object.fromEntries(ids.map((id) => [id, window.da1.examples()[id].map((s, i) => `RU ${id} ${i}`)]));
      window.da1.setTranslations({ ...window.da1.translations(), ...made });
    },
    [a, b],
  );
  await tab("words", "#word-search");
  await p.type("#word-search", await p.evaluate((id) => window.da1.byId(id).w, a));
  await p.waitForSelector(`[data-act="open-word"][data-id="${a}"]`);
  await go(`[data-act="open-word"][data-id="${a}"]`);
  // its first example's translation open: the made-up one
  await p.waitForSelector('.examples [data-act="hint"]');
  await go('.examples [data-act="hint"]');
  const shown = await p.$$eval(".examples .tr", (els) => els.filter((el) => !el.hidden).map((el) => el.textContent));
  check(shown[0] === `RU ${a} 0`, `?debug: setTranslations: the word card shows a made-up translation (${shown})`);
  await shot("debug-translations", false, p);
  await go('[data-act="close-word"]');
  await p.evaluate(() => window.da1.fakeHistory());
  await tab("stats", ".bars");
  await shot("debug-history", false, p);
  await p.evaluate(() => {
    window.da1.updateChecks(61 * 60 * 1000);
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await p.close();

  // "today" is the local day near midnight, Berlin time
  for (const [label, at, day] of [
    ["before", "2026-11-28T23:30:00+01:00", "2026-11-28"],
    ["after", "2026-11-29T00:30:00+01:00", "2026-11-29"],
  ]) {
    const q = await freshProfile(`midnight, ${label}`, fixture.localStorage, { welcome: "keep", now: Date.parse(at) });
    await q.waitForFunction(() => window.da1.allLoaded(), { timeout: 10000 });
    const today = await q.evaluate(() => window.da1.today());
    check(today === day, `?debug: today is the local day ${label} midnight (${today})`);
    await q.close();
  }
}

/* ---------------- speaking with a stand-in AI (DESIGN 23) ---------------- */

// The AI request log as stored: a failed attempt (cut off) and the one after it that worked.
const AI_LOG = [
  {
    time: "2026-11-28 10:15:04",
    provider: "groq",
    model: "openai/gpt-oss-120b",
    task: "answer",
    attempt: 2,
    of: 3,
    status: "200",
    ms: 912,
    tokens: 420,
    finish: "stop",
    code: "ok",
    learner: "Meine Gesundheit ist wunderbar!",
    content:
      '{"ok":true,"fixed":"Meine Gesundheit ist wunderbar!","ru":"Моё здоровье прекрасно!","mistakes":[],"tips":[]}',
  },
  {
    time: "2026-11-28 10:15:01",
    provider: "groq",
    model: "openai/gpt-oss-120b",
    task: "answer",
    attempt: 1,
    of: 3,
    status: "200",
    ms: 1834,
    tokens: 1520,
    finish: "length",
    code: "ai.format",
    reason: "finish_reason=length: the answer was cut off",
    learner: "Meine Gesundheit ist wunderbar!",
    content: '{"ok":true,"fixed":"Meine Gesundheit ist wun',
  },
];

/* the AI keys' helpers (the vault: DESIGN 23.6) */

// The AI's question answered in the page (window.fetch for api.groq.com only), counted in window.e2eAsked.
const askedStub = () => {
  const real = window.fetch;
  window.e2eAsked = 0;
  window.fetch = (url, opts) => {
    if (!String(url).startsWith("https://api.groq.com/")) return real(url, opts);
    window.e2eAsked++;
    const content = { de: "Wo wohnen Sie?", ru: "Где вы живёте?" };
    const body = { choices: [{ message: { content: JSON.stringify(content) } }], usage: { total_tokens: 50 } };
    return Promise.resolve(new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } }));
  };
};
const LOCAL = `http://localhost:${PORT}/`;
const SYNTHETIC = "gsk_e2e_synthetic_9876";
const PASSPHRASE = "e2e correct horse battery";
// Settings' AI block opened, the key typed and saved: it waits for the vault.
async function typeKey(p) {
  await p.evaluate(() => (location.hash = "settings"));
  await p.waitForSelector('[data-act="ai-open"]');
  await p.$eval('[data-act="ai-open"]', (el) => el.click());
  await p.waitForSelector("#ai-key");
  await p.type("#ai-key", SYNTHETIC);
  await p.$eval('[data-act="ai-key-save"]', (el) => el.click());
  await p.waitForSelector('[data-hook="keys-pending"]');
}
// What localStorage holds of the key: the vault item, and whether the key is anywhere in plain text.
const storedKeys = (p) =>
  p.evaluate((secret) => {
    const all = Object.keys(localStorage).map((k) => [k, localStorage.getItem(k)]);
    return {
      vault: JSON.parse(localStorage.getItem("da1:ai:vault") ?? "null"),
      plain: all.some(([k, v]) => k.startsWith("da1:ai:key:") || v.includes(secret)),
    };
  }, SYNTHETIC);
// The speak screen's card for the AI to ask: its question shows, the one request of this page.
async function askedOnCard(p, what) {
  await p.waitForSelector(".speak-card .q", { timeout: 8000 });
  check((await p.evaluate(() => window.e2eAsked)) === 1, `${what}: the AI asked its question`);
}
async function openCard(p) {
  await p.evaluate(() => (location.hash = "speak"));
  await p.waitForSelector('[data-act="speak-open"]');
  await p.$eval('[data-act="speak-open"]', (el) => el.click());
}
// The key typed and sealed with the passphrase: Settings shows it saved, the vault open.
async function vaultKey(p) {
  await typeKey(p);
  await p.waitForSelector('[data-act="keys-setup-pass"]');
  await p.type("#keys-new", PASSPHRASE);
  await p.type("#keys-again", PASSPHRASE);
  await p.$eval('[data-act="keys-setup-pass"]', (el) => el.click());
  await p.waitForSelector('[data-hook="ai-key-saved"]', { timeout: 10000 });
}
const AI_TURN = { "da1:v2:speak": JSON.stringify({ turn: 1, history: [], days: {} }) };

// A page with a virtual platform authenticator over CDP (on localhost, a secure origin). `late`: the page sees no PRF
// output at create (as Safari may give), only at get; window.e2eCreatePrf says whether the authenticator gave one.
async function withAuthenticator(name, hasPrf, late = false) {
  let cdp;
  const p = await freshProfile(name, AI_TURN, {
    init: askedStub,
    base: LOCAL,
    before: async (q) => {
      if (late)
        await q.evaluateOnNewDocument(() => {
          const create = navigator.credentials.create.bind(navigator.credentials);
          navigator.credentials.create = async (o) => {
            const c = await create(o);
            const ext = c?.getClientExtensionResults() ?? {};
            window.e2eCreatePrf = !!ext.prf?.results;
            if (c) c.getClientExtensionResults = () => ({ ...ext, prf: { enabled: !!ext.prf?.enabled } });
            return c;
          };
        });
      cdp = await q.createCDPSession();
      await cdp.send("WebAuthn.enable");
      await cdp.send("WebAuthn.addVirtualAuthenticator", {
        options: {
          protocol: "ctap2",
          transport: "internal",
          hasResidentKey: true,
          hasUserVerification: true,
          isUserVerified: true,
          hasPrf,
        },
      });
    },
  });
  return p;
}

// The AI's calls answered in the page (window.fetch for api.groq.com only), with a key in the vault and the AI's
// turn to ask: its question's words in no set open the sheet with its gloss (23.8).
{
  const p = await freshProfile(
    "speaking",
    {
      "da1:v2:speak": JSON.stringify({ turn: 1, history: [], days: {} }),
      "da1:ai:log": JSON.stringify(AI_LOG),
    },
    {
      init: () => {
        const real = window.fetch;
        window.fetch = (url, opts) => {
          if (!String(url).startsWith("https://api.groq.com/")) return real(url, opts);
          const user = JSON.parse(opts.body).messages[1].content;
          const content = /Ask the learner one short question/.test(user)
            ? {
                de: "Wie fühlt sich Ihr Rücken heute?",
                ru: "Как сегодня ваша спина?",
                gl: { Wie: "как", fühlt: "чувствует", sich: "себя", Ihr: "ваш", Rücken: "спина", heute: "сегодня" },
              }
            : {
                ok: false,
                fixed: "Was ist der Preis für den Tisch?",
                ru: "Какая цена у стола?",
                mistakes: [
                  {
                    was: "für der Tisch",
                    fix: "für den Tisch",
                    why: "После «für» нужен винительный падеж (Akkusativ).",
                    kind: "grammar",
                    table: {
                      head: ["Падеж", "der Tisch"],
                      rows: [
                        ["Nominativ", "der"],
                        ["Akkusativ", "den"],
                      ],
                    },
                  },
                ],
                tips: [],
                natural: {
                  de: "Wie hoch ist der Preis für den Tisch?",
                  ru: "Какова цена стола?",
                  gl: { Wie: "как", hoch: "высокий", Preis: "цена", Tisch: "стол" },
                },
              };
          const body = { choices: [{ message: { content: JSON.stringify(content) } }], usage: { total_tokens: 50 } };
          return Promise.resolve(
            new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } }),
          );
        };
      },
    },
  );
  await vaultKey(p);
  await p.evaluate(() => (location.hash = "speak"));
  await p.waitForSelector('[data-act="speak-open"]');
  await p.$eval('[data-act="speak-open"]', (el) => el.click());
  await p.waitForSelector('.speak-card .q [data-act="tap"]');
  // a word of the question that no loaded set has, glossed by the AI: tappable, its sheet shows the gloss
  const glossed = await p.$$eval('.speak-card .q [data-act="tap"]', (els) =>
    els.filter((el) => !el.classList.contains("none")).map((el) => el.dataset.t),
  );
  check(glossed.length === 6, `speaking: every glossed word of the AI's question is tappable (${glossed})`);
  let shown = null;
  for (const w of glossed) {
    await p.$eval(`.speak-card .q [data-t="${w}"]`, (el) => el.click());
    await p.waitForSelector(".sheet.peek");
    if (await p.$('.sheet.peek [data-peek="gloss"]')) shown = w;
    if (shown) break;
    await p.$eval('.peek-top [data-act="peek-close"]', (el) => el.click());
    await p.waitForFunction(() => !document.querySelector(".sheet.peek"));
  }
  const gl = { Wie: "как", fühlt: "чувствует", sich: "себя", Ihr: "ваш", Rücken: "спина", heute: "сегодня" };
  check(
    !!shown && (await p.$eval('.sheet.peek [data-peek="gloss"]', (el) => el.textContent)).includes(gl[shown]),
    `speaking: a word in no set opens the sheet with the AI's gloss (${shown})`,
  );
  await shot("peek-gloss", false, p);
  await p.$eval('.peek-top [data-act="peek-close"]', (el) => el.click());
  // the learner's sentence in the result: the word fixed changes red and struck, at its place (not the first "der");
  // the more natural version with its translation, its words tappable
  await scrolledAbove(p, ".speak-in", "the speaking card's");
  await p.type(".speak-in", "Was ist der Preis für der Tisch");
  await p.$eval('[data-act="speak-check"]', (el) => el.click());
  await p.waitForSelector(".sres");
  check(
    (await p.$eval(".sres .mine", (el) => el.textContent.replace(/\s+/g, " ").trim())) ===
      "Was ist der Preis für der den Tisch" &&
      (await p.$$eval(".sres .mine s", (els) => els.map((el) => el.textContent).join())) === "der" &&
      (await p.$eval(".sres .mine b", (el) => el.textContent.trim())) === "den",
    "speaking: the learner's sentence with the changed word struck and its fix after it",
  );
  check(
    (await p.$eval(".sres .natural", (el) => el.textContent.replace(/\s+/g, " ").trim())) ===
      "Естественнее Wie hoch ist der Preis für den Tisch? Какова цена стола?" &&
      (await p.$$eval('.sres .natural [data-act="tap"]:not(.none)', (els) => els.length)) >= 4,
    "speaking: the more natural version, its words tappable",
  );
  await shot("speak-result", true, p);
  await media(p, "dark");
  await shot("speak-result-dark", true, p);
  await media(p);
  // Settings' AI block: one line until opened; then the model list, the key, today's usage of the model (2 calls)
  await p.evaluate(() => (location.hash = "settings"));
  await p.waitForSelector('[data-act="ai-open"]');
  check(
    (await p.$eval('[data-act="ai-open"]', (el) => el.textContent.replace(/\s+/g, " ").trim())) ===
      "Groq · GPT-OSS 120B · осталось ≈ 99%" && !(await p.$("#ai-model")),
    "settings: the AI block closed is one line with what is left",
  );
  await p.$eval(".group.ai", (el) => el.scrollIntoView({ block: "start" }));
  await shot("settings-ai", false, p);
  await p.$eval('[data-act="ai-open"]', (el) => el.click());
  await p.waitForSelector("select#ai-model");
  check(
    (await p.$$eval("#ai-model option", (os) => os.length)) === 2 &&
      (await p.$eval(".group.ai", (el) => el.textContent)).includes("Сегодня: 2 из 1000 запросов"),
    "settings: the AI block open has the model list and today's usage",
  );
  await p.$eval(".group.ai", (el) => el.scrollIntoView({ block: "start" }));
  await shot("settings-ai-open", false, p);
  await media(p, "dark");
  await shot("settings-ai-open-dark", false, p);
  await media(p);
  // the AI request log: from Settings, every entry as text, newest first, the failed one red; the filter
  await p.$eval('[data-act="go"][data-tab="ailog"]', (el) => el.click());
  await p.waitForSelector(".ailog");
  const logText = () => p.$$eval(".ailog p", (els) => els.map((el) => [el.textContent, el.classList.contains("err")]));
  const entries = await logText();
  check(
    entries.length === 2 &&
      entries[0][0].startsWith("2026-11-28 10:15:04  ok  groq openai/gpt-oss-120b  answer  2/3  200  912ms") &&
      !entries[0][1] &&
      entries[1][0].includes("ERROR ai.format") &&
      entries[1][0].includes("\n  reason: finish_reason=length") &&
      entries[1][1],
    "AI log: the entries as text, newest first, the failed one marked",
  );
  check(!(await p.$eval("#ailog-all", (el) => el.checked)), "AI log: only the failed requests by default");
  await shot("ailog", true, p);
  await p.$eval('[data-act="ailog-errors"][data-v="true"]', (el) => el.click());
  await p.waitForFunction(() => document.querySelectorAll(".ailog p").length === 1);
  check((await logText())[0][1], "AI log: the filter shows only the errors");
  await media(p, "dark");
  await shot("ailog-dark", true, p);
  await media(p);
  // a check the provider refuses leaves the text to edit: "Check" and "Try again" are on while the field has text, and
  // "Try again" sends what it holds then
  await p.evaluate(() => {
    const real = window.fetch;
    window.e2eSent = [];
    window.fetch = (url, opts) => {
      if (!String(url).startsWith("https://api.groq.com/")) return real(url, opts);
      window.e2eSent.push(JSON.parse(opts.body).messages[1].content);
      return Promise.resolve(new Response("{}", { status: 401 }));
    };
  });
  await openCard(p);
  await p.waitForSelector(".speak-in");
  await p.type(".speak-in", "Wo du wohnst?");
  await p.$eval('[data-act="speak-check"]', (el) => el.click());
  await p.waitForSelector('[data-act="speak-retry"]');
  const buttonsOff = () =>
    p.$$eval('[data-act="speak-check"], [data-act="speak-retry"]', (els) => els.map((el) => el.disabled).join());
  const withText = await buttonsOff();
  await p.$eval(".speak-in", (el) => {
    el.value = "";
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
  const without = await buttonsOff();
  check(
    withText === "false,false" && without === "true,true",
    `speaking: after a failed check both buttons follow the field (${withText}; ${without})`,
  );
  await p.type(".speak-in", "Wo wohnst du?");
  await shot("speak-error", true, p);
  await p.$eval('[data-act="speak-retry"]', (el) => el.click());
  await p.waitForFunction(() => window.e2eSent.length === 2);
  const [first, again] = await p.evaluate(() => window.e2eSent);
  check(
    first.includes("Wo du wohnst?") && again.includes("Wo wohnst du?") && !again.includes("Wo du wohnst?"),
    "speaking: 'Try again' sends the edited text",
  );
  // Enter held (DESIGN 5): on "Check", on again as soon as the provider refuses, it asks once; in the field it makes
  // a new line at every repeat
  await p.waitForSelector('[data-act="speak-check"]:enabled');
  const holdEnter = async (selector) => {
    await p.focus(selector);
    for (let i = 0; i < 6; i++) {
      await p.keyboard.down("Enter"); // the first is the press, the others its repeats
      await sleep(60);
    }
    await p.keyboard.up("Enter");
  };
  await holdEnter('[data-act="speak-check"]');
  const asked = await p.evaluate(() => window.e2eSent.length - 2);
  check(asked === 1, `speaking: a held Enter on "Check" asks the AI once (${asked})`);
  await holdEnter(".speak-in");
  const lines = await p.$eval(".speak-in", (el) => el.value.split("\n").length - 1);
  check(lines === 6, `speaking: a held Enter in the field makes new lines (${lines})`);
  await p.close();
}

/* ---------------- the AI keys' vault (DESIGN 23.6) ---------------- */

// The passphrase: the key typed, the vault set up, the AI used; reloaded it is locked, a wrong passphrase says so,
// the right one unlocks and the card goes on.
{
  const p = await freshProfile("ai-keys-pass", AI_TURN, { init: askedStub });
  await typeKey(p);
  await p.waitForSelector('[data-act="keys-setup-pass"]');
  check(
    (await p.$eval('input[autocomplete="username"]', (el) => el.value)) === "AI keys" &&
      !!(await p.$('#keys-new[autocomplete="new-password"]')) &&
      !!(await p.$('#keys-again[autocomplete="new-password"]')),
    "AI keys: the passphrase setup names its user and asks a new password twice",
  );
  await p.type("#keys-new", "short");
  await p.type("#keys-again", "short");
  await p.$eval('[data-act="keys-setup-pass"]', (el) => el.click());
  await p.waitForSelector('[data-hook="keys-msg"]');
  check(
    (await p.$eval('[data-hook="keys-msg"]', (el) => el.textContent)) === "Не меньше 12 символов.",
    "AI keys: too short",
  );
  await p.$eval("#keys-new", (el) => (el.value = ""));
  await p.$eval("#keys-again", (el) => (el.value = ""));
  await p.type("#keys-new", PASSPHRASE);
  await p.type("#keys-again", PASSPHRASE);
  await shot("ai-keys-setup", false, p);
  await p.$eval('[data-act="keys-setup-pass"]', (el) => el.click());
  await p.waitForSelector('[data-hook="ai-key-saved"]', { timeout: 10000 });
  const kept = await storedKeys(p);
  check(
    kept.vault?.method === "passphrase" &&
      kept.vault.iter === 600000 &&
      !kept.plain &&
      (await p.$eval('[data-hook="keys-state"]', (el) => el.textContent.trim())) === "Ключи: Groq · открыты",
    "AI keys: the passphrase vault holds the key, sealed; Settings shows it unlocked",
  );
  await shot("ai-keys-open", false, p);
  await openCard(p);
  await askedOnCard(p, "AI keys, unlocked");
  await p.reload({ waitUntil: "networkidle0" });
  await openCard(p);
  await p.waitForSelector("#keys-pass");
  check((await p.evaluate(() => window.e2eAsked)) === 0, "AI keys: reloaded, locked: no request");
  await shot("ai-keys-locked", false, p);
  await p.type("#keys-pass", "e2e wrong horse battery");
  await p.$eval('[data-act="keys-unlock"]', (el) => el.click());
  await p.waitForSelector('[data-hook="keys-msg"]', { timeout: 10000 });
  check(
    (await p.$eval('[data-hook="keys-msg"]', (el) => el.textContent)) === "Неверный пароль.",
    "AI keys: a wrong passphrase",
  );
  await p.type("#keys-pass", PASSPHRASE);
  await p.$eval('[data-act="keys-unlock"]', (el) => el.click());
  await askedOnCard(p, "AI keys, unlocked on the card");
  // the reset, after its question: no vault, no key
  await p.evaluate(() => (location.hash = "settings"));
  await p.waitForSelector('[data-act="ai-open"]');
  await p.$eval('[data-act="ai-open"]', (el) => el.click());
  await p.waitForSelector('[data-act="keys-ask-reset"]');
  await p.$eval('[data-act="keys-ask-reset"]', (el) => el.click());
  await p.waitForSelector('[data-act="keys-reset"]');
  await p.$eval('[data-act="keys-reset"]', (el) => el.click());
  await p.waitForSelector("#ai-key");
  check(
    !(await storedKeys(p)).vault && !(await p.$('[data-hook="keys-state"]')),
    "AI keys: the reset deletes the vault",
  );
  await p.close();
}

{
  const p = await withAuthenticator("ai-keys-passkey", true);
  await typeKey(p);
  await p.waitForSelector('[data-act="keys-setup-passkey"]');
  await shot("ai-keys-passkey-setup", false, p);
  await p.$eval('[data-act="keys-setup-passkey"]', (el) => el.click());
  await p.waitForSelector('[data-hook="ai-key-saved"]', { timeout: 10000 });
  const kept = await storedKeys(p);
  check(
    kept.vault?.method === "passkey" && typeof kept.vault.cred === "string" && !("iter" in kept.vault) && !kept.plain,
    `AI keys: the passkey vault holds the key, sealed (${JSON.stringify(kept.vault?.method)})`,
  );
  await p.reload({ waitUntil: "networkidle0" });
  await openCard(p);
  await p.waitForSelector('[data-act="keys-unlock"]');
  check(
    (await p.$eval('[data-act="keys-unlock"]', (el) => el.textContent.trim())) === "Открыть с Face ID",
    "AI keys: Face ID unlocks",
  );
  await p.$eval('[data-act="keys-unlock"]', (el) => el.click());
  await askedOnCard(p, "AI keys, unlocked with the passkey");
  await p.close();
}
// PRF enabled at create but no output (Safari): a second step with its own tap reads it; no vault before it.
{
  const p = await withAuthenticator("ai-keys-late", true, true);
  await typeKey(p);
  await p.waitForSelector('[data-act="keys-setup-passkey"]');
  await p.$eval('[data-act="keys-setup-passkey"]', (el) => el.click());
  await p.waitForSelector('[data-act="keys-confirm-passkey"]', { timeout: 10000 });
  check(
    (await p.$eval('[data-act="keys-confirm-passkey"]', (el) => el.textContent.trim())) === "Подтвердить Face ID" &&
      !(await storedKeys(p)).vault &&
      !!(await p.$('[data-hook="keys-pending"]')),
    `AI keys: no PRF output at create: a second button, no vault yet (the authenticator gave one: ${await p.evaluate(() => window.e2eCreatePrf)})`,
  );
  await shot("ai-keys-passkey-confirm", false, p);
  await p.$eval('[data-act="keys-confirm-passkey"]', (el) => el.click());
  await p.waitForSelector('[data-hook="ai-key-saved"]', { timeout: 10000 });
  check((await storedKeys(p)).vault?.method === "passkey", "AI keys: the second tap makes the passkey vault");
  await p.reload({ waitUntil: "networkidle0" });
  await openCard(p);
  await p.waitForSelector('[data-act="keys-unlock"]');
  await p.$eval('[data-act="keys-unlock"]', (el) => el.click());
  await askedOnCard(p, "AI keys, the two-step passkey unlocks");
  await p.close();
}
{
  const p = await withAuthenticator("ai-keys-noprf", false);
  await typeKey(p);
  await p.waitForSelector('[data-act="keys-setup-passkey"]');
  await p.$eval('[data-act="keys-setup-passkey"]', (el) => el.click());
  await p.waitForSelector('[data-act="keys-setup-pass"]', { timeout: 10000 });
  check(
    (await p.$eval('[data-hook="keys-msg"]', (el) => el.textContent)).includes("«AI keys»") &&
      !(await storedKeys(p)).vault,
    "AI keys: a passkey without PRF: no vault, the passphrase instead, and why",
  );
  await shot("ai-keys-noprf", false, p);
  await p.type("#keys-new", PASSPHRASE);
  await p.type("#keys-again", PASSPHRASE);
  await p.$eval('[data-act="keys-setup-pass"]', (el) => el.click());
  await p.waitForSelector('[data-hook="ai-key-saved"]', { timeout: 10000 });
  check((await storedKeys(p)).vault?.method === "passphrase", "AI keys: after it, the passphrase vault");
  await p.close();
}

/* ---------------- the service worker: install, offline, navigation, update ---------------- */

// On the main page, which the service worker controls since the first start: the install (one cache, holding every file
// of sw.js's list), every address of the app opened under it online and offline, then a new version of the build
// (`served.bump`): the foreground check finds it, the banner shows, its button reloads into the new version with the
// progress as it was, which starts offline. The run opens the folder, index.html and the two addresses the new page had
// before the switch, each online and offline: the app opens under the service worker at each, from the cached "./"
// where the build has no such file, and no 404 reaches the page (any HTTP error is a problem of the run). The run also
// checks that the folder and index.html are the new interface (its script /js/index-…), and that the reload is the same
// page. The last section: `served.bump` stays set.
{
  const list = JSON.parse(
    /const ASSETS = (\[[\s\S]*?\]);/.exec(fs.readFileSync(path.join(WEB, "sw.js"), "utf8"))[1],
  ).map((u) => new URL(u, BASE).href);
  check(list.length > 0, `sw.js lists the files it precaches (${list.length})`);
  const cached = await page.evaluate(async (urls) => {
    const keys = await caches.keys();
    const cache = keys.length === 1 ? await caches.open(keys[0]) : null;
    const missing = [];
    for (const u of urls) if (!(await cache?.match(u))) missing.push(u);
    return { keys, missing };
  }, list);
  check(
    JSON.stringify(cached.keys) === JSON.stringify(["da1-" + VERSION]) && !cached.missing.length,
    "the service worker installed one cache, da1-<VERSION>, with every file of its list " +
      `(${cached.keys}${cached.missing.length ? `; not ${cached.missing}` : ""})`,
  );

  // the module scripts of the page shown: /js/index-… the app's
  const scripts = () => page.$$eval('script[type="module"]', (els) => els.map((el) => el.src)).catch(() => []);
  const ownScript = "/js/index-";
  // An address of the app: it opens, the service worker controls it and the home screen shows (Chrome's error page
  // has no navigator.serviceWorker); whether it did, and its scripts.
  const opens = async (at) => {
    const loaded = await page.goto(BASE + at + "?debug", { waitUntil: "domcontentloaded" }).then(
      () => true,
      () => false,
    );
    const home =
      loaded &&
      (await page.waitForSelector(".kpis", { timeout: 8000 }).then(
        () => true,
        () => false,
      ));
    const controlled = await page.evaluate(() => !!navigator.serviceWorker?.controller).catch(() => false);
    return { app: home && controlled, scripts: await scripts() };
  };
  for (const how of ["online", "offline"]) {
    await offline(page, how === "offline");
    for (const at of ["", "index.html"]) {
      const r = await opens(at);
      const name = at || "the folder";
      check(r.app, `${name} opens the app under the service worker, ${how}`);
      check(r.app && r.scripts.some((s) => s.includes("/js/index-")), `… ${name} is the new interface, ${how}`);
    }
    for (const at of ["next.html", "next"]) {
      const r = await opens(at);
      check(r.app, `${at} opens the app under the service worker, ${how}`);
    }
  }
  await offline(page, false);
  await page.goto(APP + "?debug", { waitUntil: "networkidle0" });
  await page.waitForSelector(".kpis");

  // DESIGN 19, the version asked of the server: js/version.js names another version (sw.js unchanged, so no service
  // worker waits). Back in the foreground the app asks: the banner shows, and About reads "<own> → <server's>".
  const OTHER = "e2e0other0";
  const lang = await page.evaluate(() => document.documentElement.lang);
  const bannerShown = () =>
    page.evaluate(() => {
      const el = document.querySelector("#update");
      return !!el && !el.hidden && !!el.querySelector('[data-act="update-reload"]');
    });
  const foreground = () => page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  served.version = OTHER;
  await foreground();
  check(await until(bannerShown), "the server's other version shows the update banner (no service worker waits)");
  await click('[data-act="go"][data-tab="settings"]');
  await page.waitForSelector('.about [data-act="update-check"]');
  const aboutLine = () => text(".about .mono");
  check(
    (await aboutLine()) === STR[lang]["about.versionNew"].replace("{v}", VERSION).replace("{s}", OTHER),
    `About shows the server's version after the own (${await aboutLine()})`,
  );
  const button = await page.$eval('.about [data-act="update-check"]', (el) => {
    const icon = el.querySelector("svg").getBoundingClientRect();
    const line = el.parentElement;
    return {
      name: el.getAttribute("aria-label"),
      icon: icon.height,
      font: parseFloat(getComputedStyle(line).fontSize),
      lineHeight: line.getBoundingClientRect().height,
    };
  });
  check(
    button.name === STR[lang]["update.check"] && Math.abs(button.icon - button.font) < 1,
    `About's round arrow: named "${button.name}", the height of the text (${button.icon} px, text ${button.font} px)`,
  );
  check(button.lineHeight < button.font * 2, `… on the version's one line (${button.lineHeight} px)`);
  await page.$eval(".about", (el) => el.scrollIntoView({ block: "center" }));
  await shot("version-newer");

  // the About button with the server at the app's own version: "the latest version", the banner and the arrow go
  served.version = VERSION;
  await click('.about [data-act="update-check"]');
  const latest = await until(async () => (await text("#toast.show")) === STR[lang]["update.latest"]);
  check(latest, `the About button, same version: the toast "${STR[lang]["update.latest"]}"`);
  check(
    (await aboutLine()) === STR[lang]["about.version"].replace("{v}", VERSION) && !(await bannerShown()),
    `… About shows the own version alone, no banner (${await aboutLine()})`,
  );
  await snap("version-latest");
  await toastGone().catch(() => {});

  // the full update: the server names another version again, no service worker waits; the banner's button deletes
  // the app's caches (da1-*) and its service worker and reloads the page from the network, which installs the
  // service worker anew. A cache of another name stays; the progress stays.
  await click('[data-act="go"][data-tab="learn"]');
  served.version = OTHER;
  await foreground();
  check(await until(bannerShown), "the server's other version shows the banner again");
  // the banner is in the page, above the screen's header (DESIGN 19): it covers no button, scrolls away, and the
  // notch is paid for once, by the banner, with the header's colour behind it; not in a run
  const cdp = await page.createCDPSession();
  const inset = (top) => cdp.send("Emulation.setSafeAreaInsetsOverride", { insets: { top } });
  const bannerPlace = () =>
    page.evaluate(() => {
      const box = (el) => el.getBoundingClientRect();
      const b = box(document.querySelector("#update"));
      const band = document.querySelector("#view .screen-head > .band");
      const first = [...band.children].find((el) => box(el).height);
      return {
        covered: [...document.querySelectorAll("#view button, #tabbar button")]
          .filter((el) => {
            const r = box(el);
            return r.height && r.top < b.bottom && r.bottom > b.top && r.left < b.right && r.right > b.left;
          })
          .map((el) => el.dataset.act),
        top: b.top + scrollY,
        gap: box(band).top - b.bottom,
        text: box(document.querySelector("#update span")).top - b.top,
        under: box(first).top - box(band).top,
        colours: [document.querySelector("#update"), band].map((el) => getComputedStyle(el).backgroundColor),
      };
    });
  const openDrills = async () => {
    await click('[data-act="go"][data-tab="drills"]');
    await page.waitForSelector("#view .back");
  };
  for (const [name, open] of [
    ["home", () => click('[data-act="go"][data-tab="learn"]')],
    ["drills", openDrills],
  ]) {
    await open();
    const flat = await bannerPlace();
    check(!flat.covered.length, `${name}: the update banner covers no button (${flat.covered.join(" ")})`);
    check(
      Math.abs(flat.top) < 1 && Math.abs(flat.gap) < 1 && flat.colours[0] === flat.colours[1],
      `… it stands at the page's top, right above the header and in its colour (${JSON.stringify(flat)})`,
    );
    await inset(47);
    const notch = await bannerPlace();
    check(
      Math.abs(notch.text - flat.text - 47) < 1 && Math.abs(notch.under - flat.under) < 1,
      `… and only the banner makes room for the notch (${notch.text}, ${notch.under})`,
    );
    await shot(`update-banner-${name}-notch`);
    await inset(0);
    await shot(`update-banner-${name}`);
    await media(page, "dark");
    await shot(`update-banner-${name}-dark`);
    await media(page);
  }
  await click('[data-act="go"][data-tab="learn"]');
  await click('[data-act="start"][data-mode="learn"]');
  await page.waitForSelector(".focus-top");
  check(!(await bannerShown()), "no update banner while a run is open");
  await click('[data-act="close-run"]');
  check(await until(bannerShown), "… it shows once the run is closed");
  await cdp.detach();
  served.version = null; // the server's "new" version is the build itself, so the reloaded page is up to date
  const before = await page.evaluate(async () => {
    await (await caches.open("da1-e2e-left")).put("x", new Response("x"));
    await (await caches.open("e2e-not-the-app")).put("x", new Response("x"));
    window.e2eBeforeFull = true;
    return { tick: window.da1.state.learn.tick, keys: await caches.keys() };
  });
  check(before.keys.includes("da1-" + VERSION), `before the full update: the app's cache is there (${before.keys})`);
  await Promise.all([
    page.waitForNavigation({ waitUntil: "networkidle0", timeout: 15000 }),
    page.$eval('[data-act="update-reload"]', (el) => el.click()),
  ]);
  await page.waitForSelector(".kpis");
  check(!(await page.evaluate(() => window.e2eBeforeFull)), "the full update reloads the page");
  const after = await page
    .waitForFunction(
      async (v) => {
        const keys = await caches.keys();
        return !!navigator.serviceWorker.controller && keys.includes("da1-" + v) && keys;
      },
      { polling: 100, timeout: 10000 },
      VERSION,
    )
    .then(
      (h) => h.jsonValue(),
      () => page.evaluate(() => caches.keys()),
    );
  check(
    Array.isArray(after) && !after.includes("da1-e2e-left") && after.includes("e2e-not-the-app"),
    `… the app's caches went, another stayed, and the new service worker controls the page with its cache (${after})`,
  );
  check(
    (await page.evaluate(() => window.da1.state.learn.tick)) === before.tick,
    `… with the progress as it was (tick ${before.tick})`,
  );
  check(!(await bannerShown()), "… and no banner: the server's version is the page's");
  await page.evaluate(() => caches.delete("e2e-not-the-app"));

  // the update: the foreground check an hour after the last one asks for sw.js, which is a new version now (the
  // registration may still be on its way after the load: asked again until the check is counted)
  served.bump = true;
  const c0 = await page.evaluate(() => window.da1.updateChecks());
  await page
    .waitForFunction(
      (c) => {
        if (window.da1.updateChecks() > c) return true;
        window.da1.updateChecks(61 * 60 * 1000);
        document.dispatchEvent(new Event("visibilitychange"));
        return window.da1.updateChecks() > c;
      },
      { polling: 250, timeout: 10000 },
      c0,
    )
    .catch(() => {});
  const banner = await page
    .waitForFunction(
      () => {
        const el = document.querySelector("#update");
        return !!el && !el.hidden && !!el.querySelector('[data-act="update-reload"]');
      },
      { timeout: 10000 },
    )
    .then(
      () => true,
      () => false,
    );
  check(banner, "a new version shows the update banner");
  await shot("update-banner");
  // the banner may come from the server's version first (DESIGN 19): the service worker's path needs it installing
  // or waiting; a tap while it installs waits for it (DESIGN 21)
  check(
    await until(
      () =>
        page.evaluate(async () => {
          const r = await navigator.serviceWorker.getRegistration();
          return !!(r?.waiting || r?.installing);
        }),
      10000,
    ),
    "the new service worker installs or waits",
  );
  const tick = await page.evaluate(() => window.da1.state.learn.tick);
  if (banner)
    await Promise.all([
      page.waitForNavigation({ waitUntil: "networkidle0", timeout: 15000 }),
      page.$eval('[data-act="update-reload"]', (el) => el.click()),
    ]);
  await page.waitForSelector(".kpis");
  // the old cache goes when the new version activates, which may end just after the reload
  const newCache = await page
    .waitForFunction(
      async (v) => JSON.stringify(await caches.keys()) === JSON.stringify([`da1-${v}-2`]),
      { polling: 100, timeout: 5000 },
      VERSION,
    )
    .then(
      () => true,
      () => false,
    );
  check(newCache, `the reload is the new version (${await page.evaluate(() => caches.keys())})`);
  check(
    (await scripts()).some((s) => s.includes(ownScript)),
    `… the same page (${ownScript})`,
  );
  check(
    tick > 0 && (await page.evaluate(() => window.da1.state.learn.tick)) === tick,
    `… with the progress as it was (tick ${tick})`,
  );
  await click('[data-act="go"][data-tab="settings"]');
  await page.waitForSelector(".about .mono");
  const about = await text(".about .mono");
  check(about.includes(VERSION + "-2"), `Settings' about line shows the new version (${about})`);
  await page.$eval(".about", (el) => el.scrollIntoView({ block: "center" }));
  await shot("update-settings");
  await click('[data-act="go"][data-tab="learn"]');
  await offline(page, true);
  // the reload itself must succeed (one that never ends leaves the page from before it)
  const reloaded = await page.reload({ waitUntil: "domcontentloaded" }).then(
    () => true,
    () => false,
  );
  const offlineHome =
    reloaded &&
    (await page.waitForSelector(".kpis", { timeout: 8000 }).then(
      () => true,
      () => false,
    ));
  if (offlineHome) await click('[data-act="start"][data-mode="learn"]');
  check(offlineHome && !!(await current()), "the new version starts offline");
  await offline(page, false);
}

await finish();
