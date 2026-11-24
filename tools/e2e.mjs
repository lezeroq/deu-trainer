// End-to-end test: drives the built app in headless Chrome at phone size (390×844), light and dark.
// Usage: node tools/e2e.mjs [base-url] [screenshot-dir]   (or `make e2e`, which builds and serves dist/ first)
// Set CHROME to the browser binary if it is not /usr/bin/google-chrome.
//
// The app is opened with ?debug, which exposes window.da1 (jump a word to a level, shift the clock, fake
// history, read the current exercise) so that every level can be reached and answered on purpose.
import puppeteer from "puppeteer-core";
import fs from "node:fs";

const BASE = process.argv[2] || "http://127.0.0.1:8789/deutsch-a1/";
const OUT = process.argv[3] || "build/e2e";
const CHROME = process.env.CHROME || "/usr/bin/google-chrome";
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });

const words = await (await fetch(new URL("data/words.json", BASE))).json();
const sets = await (await fetch(new URL("data/sets.json", BASE))).json();
const examples = await (await fetch(new URL("data/examples.json", BASE))).json();
const byAnswer = (w) => words.find((x) => x.w === w);
const defaultSet = sets.find((s) => s.default);
const firstWords = words.filter((w) => w.set === defaultSet.id);

const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ["--no-sandbox"] });
const page = await browser.newPage();
await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
const problems = [];
page.on("console", (m) => {
  if (m.type() === "error") problems.push("console: " + m.text());
});
page.on("pageerror", (e) => problems.push("pageerror: " + e.message));
page.on("requestfailed", (r) => problems.push("requestfailed: " + r.url()));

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

// The real file loads in the background. The test then adds made-up translations for a few words, so the
// hint steps do not depend on how much the content agents have translated; "Name" gets none at all.
const realRu = await (await fetch(new URL("data/examples-ru.json", BASE))).json();
await page.waitForFunction(() => window.da1.translations() !== null, { timeout: 10000 });
check(
  JSON.stringify(await page.evaluate(() => window.da1.translations())) === JSON.stringify(realRu),
  `translations load in the background (${Object.values(realRu).flat().filter(Boolean).length} sentences)`,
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

/* ---------------- settings: export, reset, import ---------------- */

await click('[data-act="go"][data-tab="settings"]');
await shot("settings");
const exported = await page.evaluate(() => window.da1.exportData());
const file = `${OUT}/export.json`;
fs.writeFileSync(file, JSON.stringify(exported));
await click('[data-act="ask-reset"]');
await click('[data-act="reset-do"]');
check(
  await page.evaluate(() => Object.keys(window.da1.state.learn.progress).length === 0),
  "reset empties the progress",
);
const input = await page.$("#import-file");
await input.uploadFile(file);
await sleep(500);
check(
  await page.evaluate(
    (k) => Object.keys(window.da1.state.learn.progress).length === k,
    Object.keys(exported.learn.progress).length,
  ),
  "import restores the progress",
);
fs.writeFileSync(file, JSON.stringify({ ...exported, app: "other" }));
await (await page.$("#import-file")).uploadFile(file);
await sleep(400);
check((await text("#toast")).includes("не подходит"), "a foreign file is rejected");
fs.rmSync(file);

// every set has a switch; turning one on adds its words
const extraSet = sets.find((s) => !s.default);
if (extraSet) {
  await click(`#set-${extraSet.id}`);
  await click('[data-act="go"][data-tab="words"]');
  await page.$eval("#word-search", (el) => {
    el.value = "";
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await sleep(300);
  check(
    (await text("#word-list .note")).includes(String(defaultSet.count + extraSet.count)),
    `turning on “${extraSet.id}” adds its words`,
  );
  await click('[data-act="go"][data-tab="settings"]');
}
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
check(await page.evaluate(async () => !!(await navigator.serviceWorker.ready).active), "service worker active");
await sleep(1000);
await page.setOfflineMode(true);
await page.reload({ waitUntil: "domcontentloaded" });
await page.waitForSelector(".kpis", { timeout: 8000 });
await click('[data-act="start"][data-mode="learn"]');
check(!!(await current()), "the app starts and teaches offline");
await page.setOfflineMode(false);

/* ---------------- progress stored by an earlier version ---------------- */

// A fresh profile holding exactly what an earlier version wrote must load it unchanged.
const fixture = JSON.parse(fs.readFileSync(new URL("fixtures/progress-v1.json", import.meta.url)));
const old = await (await browser.createBrowserContext()).newPage();
await old.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
old.on("pageerror", (e) => problems.push("pageerror (old progress): " + e.message));
// write the storage from a page of the same origin outside the app, so no app code runs in between
await old.goto(new URL("/", BASE).href);
await old.evaluate((raw) => {
  localStorage.clear();
  for (const [k, v] of Object.entries(raw)) localStorage.setItem(k, v);
}, fixture.localStorage);
await old.goto(BASE + "?debug", { waitUntil: "networkidle0" });
await old.waitForSelector(".kpis");
const loaded = await old.evaluate(() => JSON.parse(JSON.stringify(window.da1.state)));
check(
  JSON.stringify(loaded.learn) === JSON.stringify(fixture.exported.learn) &&
    JSON.stringify(loaded.days) === JSON.stringify(fixture.exported.days) &&
    JSON.stringify(loaded.settings) === JSON.stringify(fixture.exported.settings),
  `progress stored by version ${fixture.version} loads unchanged`,
);
const stored = await old.evaluate(() => ({ ...localStorage }));
check(
  Object.entries(fixture.localStorage).every(
    ([k, v]) => JSON.stringify(JSON.parse(stored[k])) === JSON.stringify(JSON.parse(v)),
  ),
  "opening the app does not rewrite it",
);
await old.screenshot({ path: `${OUT}/${String(++n).padStart(2, "0")}-old-progress.png` });

await browser.close();
const real = problems.filter((p) => !(p.startsWith("requestfailed") && p.includes("offline")));
console.log(real.length ? "\nPROBLEMS:\n" + real.join("\n") : "\nno problems");
console.log(`${n} screenshots in ${OUT}`);
process.exitCode = real.length ? 1 : 0;
