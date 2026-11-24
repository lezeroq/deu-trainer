// End-to-end test: drives the built app in headless Chrome at phone size (390×844), light and dark.
// Usage: node tools/e2e.mjs [web-dir] [screenshot-dir] [port]
//   (or `make e2e`, which builds dist/ first; `make e2e-run WEB=<dir>` tests another build)
// It serves <web-dir> itself at http://127.0.0.1:<port>/ (default dist, 8789), with a word set file at
// deutsch-a1/sets/e2e-kurs.json whose content the test changes, and a second, cross-origin server at <port>+1.
// Set CHROME to the browser binary if it is not /usr/bin/google-chrome.
//
// The app is opened with ?debug, which exposes window.da1 (jump a word to a level, shift the clock, fake
// history, read the current exercise) so that every level can be reached and answered on purpose.
import puppeteer from "puppeteer-core";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { orderedWords } from "../app/js/sets.js";
import { loadBuiltinSets } from "./builtin_sets.mjs";

const WEB = path.resolve(process.argv[2] || "dist");
const OUT = process.argv[3] || "build/e2e";
const PORT = +(process.argv[4] || 8789);
const CHROME = process.env.CHROME || "/usr/bin/google-chrome";
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });

/* ---------------- the test servers ---------------- */

// A set file served by the test, same origin (relative link) and cross-origin; `served.v` picks its version.
const served = { v: 1, hits: 0 };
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
const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".webmanifest": "application/manifest+json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".txt": "text/plain; charset=utf-8",
};
function serveStatic(req, res) {
  const url = new URL(req.url, "http://x");
  if (url.pathname === "/deutsch-a1/sets/e2e-kurs.json") {
    served.hits++;
    res.writeHead(200, { "content-type": "application/json", "cache-control": "max-age=3600" });
    return res.end(servedSet(served.v));
  }
  if (url.pathname === "/") {
    res.writeHead(200, { "content-type": "text/html" });
    return res.end("<!doctype html><title>e2e</title>");
  }
  let file = path.join(WEB, decodeURIComponent(url.pathname));
  if (!file.startsWith(WEB)) return res.writeHead(403).end();
  if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, "index.html");
  if (!fs.existsSync(file)) return res.writeHead(404).end("not found");
  res.writeHead(200, { "content-type": TYPES[path.extname(file)] || "application/octet-stream" });
  fs.createReadStream(file).pipe(res);
}
const server = http.createServer(serveStatic).listen(PORT, "127.0.0.1");
const crossServer = http
  .createServer((req, res) => {
    if (req.url.startsWith("/kurs-x.json")) {
      res.writeHead(200, { "content-type": "application/json", "access-control-allow-origin": "*" });
      return res.end(servedSet(1).replaceAll("e2e-kurs", "e2e-cross").replace("E2E: Kurs", "E2E: cross-origin"));
    }
    res.writeHead(404).end();
  })
  .listen(PORT + 1, "127.0.0.1");
const BASE = `http://127.0.0.1:${PORT}/deutsch-a1/`;
const CROSS = `http://127.0.0.1:${PORT + 1}/kurs-x.json`;

/* ---------------- the built-in words, as the app orders them ---------------- */

const BUILT = loadBuiltinSets(WEB);
const words = orderedWords(BUILT.sets).map(({ uid, set, word }) => ({ ...word, id: uid, wid: word.id, set: set.id }));
const examples = Object.fromEntries(words.filter((w) => w.ex.length).map((w) => [w.id, w.ex.map((e) => e[0])]));
const sets = BUILT.index;
const byAnswer = (w) => words.find((x) => x.w === w);
const defaultSet = sets.find((s) => s.default);
const firstWords = words.filter((w) => w.set === defaultSet.id);

const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ["--no-sandbox"] });
const page = await browser.newPage();
await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
const problems = [];
page.on("console", (m) => {
  // a failed response is reported (or allowed) by the "response" handler below
  if (m.type() === "error" && !m.text().startsWith("Failed to load resource")) problems.push("console: " + m.text());
});
page.on("pageerror", (e) => problems.push("pageerror: " + e.message));
page.on("requestfailed", (r) => problems.push("requestfailed: " + r.url()));
// the test asks for one missing set file on purpose; any other failed response is a problem
page.on("response", (r) => {
  if (r.status() >= 400 && !r.url().endsWith("/sets/missing.json")) problems.push(`HTTP ${r.status()}: ${r.url()}`);
});

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let n = 0;
const shot = async (name, full = false) => {
  await sleep(250);
  await page.screenshot({ path: `${OUT}/${String(++n).padStart(2, "0")}-${name}.png`, fullPage: full });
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
const current = () => page.evaluate(() => JSON.parse(JSON.stringify(window.da1.current())));
// Elements that stick out of the 390 px viewport (long words, tiles, calendar outside its scroller).
const overflow = () =>
  page.evaluate(() => {
    const bad = [];
    for (const el of document.querySelectorAll("#view *")) {
      if (el.closest(".cal-scroll")) continue;
      const r = el.getBoundingClientRect();
      if (r.width && (r.right > innerWidth + 1 || r.left < -1)) bad.push(`${el.tagName}.${el.className}`);
    }
    return [...new Set(bad)];
  });
const noOverflow = async (where) => {
  const bad = await overflow();
  check(!bad.length, `nothing sticks out of the screen: ${where}${bad.length ? " " + bad.join(" ") : ""}`);
};
// Puts a word at a level and opens the exercise screen with it.
const exerciseFor = async (id, s, p = 0) => {
  if (await page.$('[data-act="close-run"]')) await click('[data-act="close-run"]');
  await page.evaluate((a, b, c) => window.da1.setLevel(a, b, c), id, s, p);
  await click('[data-act="start"][data-mode="learn"]');
  const ex = await current();
  check(ex && ex.id === id, `exercise for ${id} at step ${s}`);
  return ex;
};
const levelIs = async (lv) => check((await text(".badge.lv")).includes(lv), `badge shows level ${lv}`);

/* ---------------- first start ---------------- */

await page.goto(BASE + "?debug", { waitUntil: "networkidle0" });
await page.waitForSelector('[data-act="start"]');
await page.evaluate(() => (globalThis.firstLoad = true));
await page.waitForFunction(() => navigator.serviceWorker.controller, { timeout: 10000 });
await sleep(500);
check(await page.evaluate(() => globalThis.firstLoad === true), "first visit does not reload when the SW takes over");
await shot("home-new");
check((await text(".btn.big.primary small")).includes(String(defaultSet.count)), `${defaultSet.count} new words`);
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
await shot("level0-card");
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
const dayBefore = { learned: await learnedToday(), ex: await page.evaluate((d) => window.da1.state.days[d].ex, day) };
const entryBefore = await progressOf(known);
await shot("level0-know");
await click('[data-act="know-now"]');
const after = await progressOf(known);
check(after.iv === 5 && after.s === 5 && after.due > day, "I know this: learned with a 5-day rest");
check((await learnedToday()) === dayBefore.learned + 1, "counted as a learned word of the day");
check((await page.evaluate((d) => window.da1.state.days[d].ex, day)) === dayBefore.ex, "not counted as an exercise");
check((await current()).id !== known, "the session moves straight on");
await page.waitForSelector('#toast.show [data-act="undo-known"]');
await shot("level0-know-toast");
await click('#toast [data-act="undo-known"]');
check(
  JSON.stringify(await progressOf(known)) === JSON.stringify(entryBefore),
  "undo restores the word's previous state",
);
check((await learnedToday()) === dayBefore.learned, "undo restores the day's counter");

/* ---------------- level 1: choice ---------------- */

const tag = byAnswer("Tag");
ex = await exerciseFor(tag.id, 1);
await levelIs("1");
check(ex.options.length === 2 && ex.options.some((o) => o.text === "der Tag"), "two options, nouns with article");
await shot("level1-choice");
await click(`[data-act="choose"][data-i="${ex.options.findIndex((o) => o.ok)}"]`);
await page.waitForSelector(".sheet.good");
await click(".sheet .hint-btn");
check(await trShown(".sheet"), "light bulb in the feedback sheet shows the translation");
await shot("level1-right");
check((await text(".sheet")).includes("der Tag"), "feedback shows the word with its article");
await click("#fb-next");

/* ---------------- level 2: vowels, a long word ---------------- */

const long = byAnswer("siebenundzwanzigst");
ex = await exerciseFor(long.id, 2);
await levelIs("2");
check(ex.vowels.blanks.length === 4, "4 vowels blanked in an 18-letter word");
await shot("level2-vowels");
await noOverflow("level 2 long word");
for (const c of ex.vowels.need) await click(`[data-act="vowel"][data-c="${c}"]`);
await page.waitForSelector(".sheet.good");
await shot("level2-right");
await click("#fb-next");
// a wrong vowel fails at once and shows the answer
const name = byAnswer("Name");
ex = await exerciseFor(name.id, 2);
const wrongVowel = ex.vowels.options.find((c) => c !== ex.vowels.need[0]);
await click(`[data-act="vowel"][data-c="${wrongVowel}"]`);
await page.waitForSelector(".sheet.bad");
await shot("level2-wrong");
check(!(await page.$(".sheet .hint-btn")), "no light bulb for a sentence without translation");
await click("#fb-next");

/* ---------------- level 3: letters with the article question ---------------- */

const sehens = byAnswer("Sehenswürdigkeit");
ex = await exerciseFor(sehens.id, 3);
await levelIs("3");
check(ex.askArticle, "a noun on level 3 asks for the article");
check(ex.tiles.tiles.length === 16, "16 tiles, no extra letters on level 3");
await shot("level3-letters");
check(!!(await page.$('.ex-badges [data-act="know-now"]')), "I know this is on every exercise screen");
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
await click('[data-act="check-tiles"]');
await page.waitForSelector(".sheet.bad");
check((await text(".compare")).includes("Auf Wiederhröen"), "a wrong answer is shown against the right one");
await shot("level4-wrong");
await click("#fb-next");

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
await click("#fb-next");
ex = await exerciseFor(gapWord.id, 5);
check(!(await trShown(".exercise")), "the hint is closed again in the next exercise");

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
await click('[data-act="article"][data-a="die"]');
await page.$eval("#answer", (el) => (el.value = "STRASSE"));
await page.keyboard.press("Enter");
await page.waitForSelector(".sheet.good");
check((await text(".sheet")).includes("вернётся"), "both review exercises done: the word rests");
await shot("level5a-right");
await click("#fb-next");

/* ---------------- "don't know" ---------------- */

ex = await exerciseFor(name.id, 1);
await click('[data-act="dont-know"]');
await page.waitForSelector(".sheet.bad");
await shot("dont-know");
await click("#fb-next");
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
await click('.done-screen ~ .stack [data-act="start"][data-mode="random"]');
ex = await current();
check(["5", "5a"].includes(ex.level), "RANDOM gives level 5 or 5a");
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

/* ---------------- words ---------------- */

await click('[data-act="go"][data-tab="words"]');
await page.waitForSelector(".wrow");
check((await text("#word-list .note")).includes(String(defaultSet.count)), "word list has the enabled set");
await shot("words");
await page.type("#word-search", "sehens");
await sleep(400);
check((await page.$$(".wrow")).length === 1, "search finds Sehenswürdigkeit (without umlaut typed)");
await click('[data-act="open-word"]');
await page.waitForSelector(".wcard");
const cardHints = await page.$$eval(".examples li", (lis) => lis.map((li) => !!li.querySelector(".hint-btn")));
check(!cardHints[0] && cardHints.slice(1).every(Boolean), "word card: a light bulb on each translated example");
await click(".examples li:nth-child(2) .hint-btn");
check(
  (await text(".examples li:nth-child(2) .tr")) === `RU ${hintWords.sehens.id} 1`,
  "word card: it shows that example's translation",
);
await shot("word-card", true);
await noOverflow("word card");
await click('[data-act="relearn"]');
check((await text(".wcard")).includes("новое"), "learn again makes the word new");
await click('[data-act="know"]');
check((await progressOf(sehens.id)).iv === 5, "I know this on the word card does the same");
check((await text(".wcard")).includes("освоено"), "the card shows it learned");
await click('[data-act="close-word"]');

/* ---------------- statistics ---------------- */

await page.evaluate(() => window.da1.fakeHistory());
await click('[data-act="go"][data-tab="stats"]');
await page.waitForSelector(".cal");
check((await page.$$(".cal .sq:not(.none)")).length > 170, "calendar shows 26 weeks");
check((await page.$$(".cal .sq.today")).length === 1, "today is outlined");
await shot("stats");
await noOverflow("statistics");
const sq = await page.$$('.cal [data-act="cal"]');
await sq[sq.length - 10].evaluate((el) => el.click());
await sleep(100);
check(/упражнений/.test(await text("#cal-sel")), "tapping a day shows its numbers");
await (await page.$("#cal-sel")).evaluate((e) => e.scrollIntoView({ block: "center" }));
await shot("stats-day");
await (await page.$(".bars")).evaluate((e) => e.scrollIntoView({ block: "center" }));
await shot("stats-levels");

/* ---------------- word sets (DESIGN 10) ---------------- */

const order = () => page.evaluate(() => window.da1.order().slice());
const setsMsg = () => page.$eval("#sets-msg", (el) => el.textContent.trim());
const waitMsg = async (part) => {
  await page.waitForFunction(
    (p) => document.querySelector("#sets-msg")?.textContent.includes(p),
    { timeout: 8000 },
    part,
  );
  return setsMsg();
};
const upload = async (file) => {
  await page.evaluate(() => (document.querySelector("#sets-msg").innerHTML = ""));
  await (await page.$("#set-file")).uploadFile(file);
};
await click('[data-act="go"][data-tab="settings"]');
await shot("settings");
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
await page.type("#set-link", `http://127.0.0.1:${PORT}/deutsch-a1/sets/missing.json`);
await click('.link-form [type="submit"]');
check((await waitMsg("Не удалось загрузить")).includes("404"), "a failed fetch is reported");
check(JSON.stringify(await page.evaluate(() => window.da1.sets())) === setsBefore, "nothing changed");
fs.rmSync(bad);

// the same id again: replace after a confirmation
await upload("tools/fixtures/sample-set.json");
await page.waitForSelector('[data-act="set-replace"]');
await shot("sets-confirm-replace");
await click('[data-act="set-replace"]');
check((await waitMsg("без изменений")).length > 0, "re-importing the same file: no changes");
check(
  await page.evaluate(() => window.da1.state.settings.groupsOff?.["kurs-herbst:woche-02"] === true),
  "the group stays off after an update",
);

// delete a set, keeping its progress
await page.evaluate(() => window.da1.setLevel("e2e-cross:haus", 1));
await click('[data-act="set-ask-delete"][data-set="e2e-cross"]');
await shot("sets-confirm-delete");
await click('[data-act="set-delete"][data-keep="1"]');
await waitMsg("удалён");
check(!(await page.$('[data-set-block="e2e-cross"]')), "a deleted set is gone");
check(!!(await progressOf("e2e-cross:haus")), "its progress is kept when asked to");
check(!(await order()).some((id) => id.startsWith("e2e-cross:")), "its words left the order");

// switching the extra set on adds its words
await click('[data-set="a1-extra"]');
await sleep(200);
ord = await order();
check(
  sets.filter((x) => !x.default).every((x) => ord.filter((id) => id.startsWith(x.id + ":")).length === x.count),
  "switching a built-in set on adds its words",
);
await shot("sets-extra-on", true);

/* ---------------- settings: export, reset, import ---------------- */

await click('[data-act="go"][data-tab="settings"]');
const exported = await page.evaluate(() => window.da1.exportData());
check(
  exported.format === 2 && exported.sets.map((x) => x.id).join() === "kurs-herbst,e2e-kurs",
  "the backup is format 2 with the added sets",
);
const file = `${OUT}/export.json`;
fs.writeFileSync(file, JSON.stringify(exported));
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
fs.writeFileSync(file, JSON.stringify({ ...exported, app: "other" }));
await (await page.$("#import-file")).uploadFile(file);
await sleep(400);
check((await text("#toast")).includes("не подходит"), "a foreign file is rejected");
fs.rmSync(file);

await click('[data-act="set-lang"][data-v="en"]');
await shot("settings-en", true);
check((await text(".tabbar")).includes("Learn"), "English interface");

/* ---------------- dark theme ---------------- */

await click('[data-act="set-theme"][data-v="dark"]');
await click('[data-act="go"][data-tab="learn"]');
await shot("dark-home");
ex = await exerciseFor(sehens.id, 4);
await shot("dark-level4");
await exerciseFor(byAnswer("Fahrkartenschalter").id, 0);
await shot("dark-level0-long");
await noOverflow("level 0 long word");
await exerciseFor(tag.id, 5, 1);
await page.type("#answer", "Nacht");
await click('[data-act="article"][data-a="die"]');
await click('.typed [type="submit"]');
await page.waitForSelector(".sheet.bad");
await shot("dark-wrong");
await click("#fb-next");
await click('[data-act="close-run"]');
await click('[data-act="go"][data-tab="stats"]');
await shot("dark-stats");
await click('[data-act="go"][data-tab="words"]');
await shot("dark-words");
await click('[data-act="go"][data-tab="settings"]');
await click('[data-act="go"][data-tab="sets"]');
await page.waitForSelector('[data-set-block="kurs-herbst"]');
await shot("dark-sets", true);
// "system" follows the phone
await click('[data-act="go"][data-tab="settings"]');
await click('[data-act="set-theme"][data-v="system"]');
await page.emulateMediaFeatures([{ name: "prefers-color-scheme", value: "dark" }]);
await shot("dark-system-settings");
check(
  await page.evaluate(() => getComputedStyle(document.body).backgroundColor !== "rgb(242, 245, 244)"),
  "system theme follows prefers-color-scheme: dark",
);
await page.emulateMediaFeatures([{ name: "prefers-color-scheme", value: "light" }]);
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
await sleep(1000);
await page.setOfflineMode(true);
await page.reload({ waitUntil: "domcontentloaded" });
await page.waitForSelector(".kpis", { timeout: 8000 });
await click('[data-act="start"][data-mode="learn"]');
check(!!(await current()), "the app starts and teaches offline");
await page.setOfflineMode(false);

/* ---------------- stored progress, and the owner's converted backup ---------------- */

// A fresh browser profile; `storage` (raw localStorage entries) is written from a page of the same origin
// outside the app, so no app code runs in between.
async function freshProfile(name, storage = {}) {
  const p = await (await browser.createBrowserContext()).newPage();
  await p.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  p.on("pageerror", (e) => problems.push(`pageerror (${name}): ${e.message}`));
  await p.goto(new URL("/", BASE).href);
  await p.evaluate((raw) => {
    localStorage.clear();
    for (const [k, v] of Object.entries(raw)) localStorage.setItem(k, v);
  }, storage);
  await p.goto(BASE + "?debug", { waitUntil: "networkidle0" });
  await p.waitForSelector(".kpis");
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
// it is and opening the app does not rewrite it.
{
  const fixture = JSON.parse(fs.readFileSync(new URL("fixtures/progress-v2.json", import.meta.url)));
  const p = await freshProfile("stored progress", fixture.localStorage);
  const stored = await storageOf(p);
  check(
    Object.entries(fixture.localStorage).every(([k, v]) => stored[k] === v),
    "stored progress: opening the app does not rewrite it",
  );
  // learn is compared as stored: the home screen wakes due words in memory (DESIGN 6.2)
  const state = await p.evaluate(() => JSON.parse(JSON.stringify(window.da1.state)));
  check(
    JSON.stringify(state.days) === JSON.stringify(fixture.exported.days) &&
      JSON.stringify(state.settings) === JSON.stringify(fixture.exported.settings),
    "stored progress: days and settings load unchanged",
  );
  await nextIsSensible(p, "stored progress");
  await p.close();
}

// The owner's real progress: their format 1 export, converted once by tools/convert_backup.mjs, imported
// through Settings in a fresh profile.
{
  const v1 = JSON.parse(fs.readFileSync(new URL("fixtures/owner-backup-2026-11-24.json", import.meta.url)));
  const p = await freshProfile("owner backup import");
  await p.$eval('[data-act="go"][data-tab="settings"]', (el) => el.click());
  await p.waitForSelector("#import-file");
  await (await p.$("#import-file")).uploadFile("tools/fixtures/owner-backup-2026-11-24.v2.json");
  await sleep(800);
  check((await p.$eval("#toast", (el) => el.textContent)).includes("загружен"), "owner backup import: accepted");
  const learn = JSON.parse((await storageOf(p))["da1:v2:learn"]);
  const state = await p.evaluate(() => JSON.parse(JSON.stringify(window.da1.state)));
  check(Object.keys(learn.progress).length === 60, "owner backup import: 60 words");
  check(
    Object.entries(v1.learn.progress).every(
      ([id, e]) => JSON.stringify(learn.progress[`${BUILT.lookup.get(id)}:${id}`]) === JSON.stringify(e),
    ),
    "owner backup import: every word under <set>:<id> with the same state",
  );
  check(learn.tick === 335 && learn.last === "a1-core:w0798", "owner backup import: tick 335, last mapped");
  check(
    JSON.stringify(state.days) === JSON.stringify(v1.days) &&
      JSON.stringify(state.settings) === JSON.stringify(v1.settings),
    "owner backup import: days and settings identical",
  );
  await p.$eval('[data-act="go"][data-tab="learn"]', (el) => el.click());
  await p.waitForSelector(".kpis");
  await p.screenshot({ path: `${OUT}/${String(++n).padStart(2, "0")}-owner-progress.png` });
  await nextIsSensible(p, "owner backup import");
  await p.close();
}

await browser.close();
server.close();
crossServer.close();
const real = problems.filter((p) => !(p.startsWith("requestfailed") && p.includes("offline")));
console.log(real.length ? "\nPROBLEMS:\n" + real.join("\n") : "\nno problems");
console.log(`${n} screenshots in ${OUT}`);
process.exitCode = real.length ? 1 : 0;
