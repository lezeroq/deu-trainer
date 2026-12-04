// UI and routing. The learning rules live in src/domain/engine.ts, exercise building in src/domain/exercises.ts,
// statistics in src/domain/stats.ts, storage in src/data/ (the browser's part in src/platform/) and every interface
// string in src/i18n/.
import { LANGS, t, tn, setLang, getLang, hasKey, fmtDay, fmtDuration } from "../../src/i18n/i18n.ts";
import { createStore } from "../../src/data/store.ts";
import { checkBackup } from "../../src/data/backup.ts";
import { browserKeyValue } from "../../src/platform/storage.ts";
import { createAddedSets, SETS_DB } from "../../src/data/addedSets.ts";
import { indexedDbStore } from "../../src/platform/indexeddb.ts";
import * as SE from "../../src/domain/sets.ts";
import * as E from "../../src/domain/engine.ts";
import * as X from "../../src/domain/exercises.ts";
import * as F from "../../src/domain/forms.ts";
import * as ST from "../../src/domain/stats.ts";
import * as D from "../../src/domain/drills.ts";
import { VERSION } from "./version.js";

const kv = browserKeyValue();
const { S, save, exportData, applyBackup, resetProgress, isFirstStart } = createStore(kv);
const { dbAvailable, loadAddedSets, putAddedSet, deleteAddedSet } = createAddedSets(indexedDbStore(SETS_DB));

const RANDOM_MIN = 10; // learned words needed before RANDOM appears on the home screen
const DAY_GOAL = 100; // exercises that fill the thin progress line of the day
const LIST_PAGE = 300; // words rendered at once in the word list
const DRILL_PAUSE = 700; // a drill moves on by itself this long after a right answer (DESIGN 12.5)

const ICON = (d) =>
  `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const ICONS = {
  learn: ICON(
    '<path d="M4 5.5h6.5a2 2 0 0 1 2 2V19a1.6 1.6 0 0 0-1.6-1.6H4z"/><path d="M20 5.5h-6.5a2 2 0 0 0-1 .3"/><path d="M20 5.5v11.9h-6.9a1.6 1.6 0 0 0-1.6 1.6"/>',
  ),
  words: ICON(
    '<path d="M9 6.5h11M9 12h11M9 17.5h11"/><circle cx="4.5" cy="6.5" r="1.2"/><circle cx="4.5" cy="12" r="1.2"/><circle cx="4.5" cy="17.5" r="1.2"/>',
  ),
  stats: ICON('<path d="M4 20V10M10 20V4M16 20v-7M21 20H3"/>'),
  settings: ICON(
    '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
  ),
  close: ICON('<path d="M6 6l12 12M18 6 6 18"/>'),
  left: ICON('<path d="m15 5-7 7 7 7"/>'),
  right: ICON('<path d="m9 5 7 7-7 7"/>'),
  check: ICON('<path d="m5 12.5 4.5 4.5L19 7.5"/>'),
  again: ICON('<path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3L4.5 9"/><path d="M4.5 4.5V9H9"/>'),
  cross: ICON('<path d="M7 7l10 10M17 7 7 17"/>'),
  speaker: ICON(
    '<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/>',
  ),
  shuffle: ICON(
    '<path d="M3 7h3.5c4.5 0 6.5 10 11 10H21M3 17h3.5c1.7 0 3-1.4 4.1-3.2M14 10.2C15 8.4 16.3 7 18 7h3M18.5 4.5 21 7l-2.5 2.5M18.5 14.5 21 17l-2.5 2.5"/>',
  ),
  bulb: ICON(
    '<path d="M9.5 18h5M10.5 21h3"/><path d="M12 3a6 6 0 0 0-3.7 10.7c.7.6 1.2 1.4 1.2 2.3h5c0-.9.5-1.7 1.2-2.3A6 6 0 0 0 12 3Z"/>',
  ),
  moon: ICON('<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z"/>'),
  drill: ICON('<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.5"/><circle cx="12" cy="12" r="0.8"/>'),
};

const $ = (sel, root = document) => root.querySelector(sel);
const esc = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c],
  );
const shuffle = (arr) => {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};

/* ---------------- clock (shiftable with ?debug) ---------------- */

const DEBUG = new URLSearchParams(location.search).has("debug");
const SHIFT_KEY = "da1:debug:shift";
let shiftDays = 0;
try {
  if (DEBUG) shiftDays = +(localStorage.getItem(SHIFT_KEY) || 0);
} catch {
  /* no storage: no shift */
}
const now = () => Date.now() + shiftDays * 864e5;
const today = () => E.dayKey(new Date(now()));

/* ---------------- data ---------------- */

// Every set in list order: the built-in ones (data/sets/index.json), then the added ones in the order they
// were added. { id, builtin, default, title, count, file (built-in file name), set (the normalised set, null
// until loaded), rec (added sets: the IndexedDB record), problems (an added set that no longer passes) }.
let SETS = [];
let WORDS = []; // the words of every loaded set in learning order, switches ignored (distractors, synonyms)
const BY_ID = new Map(); // "<set>:<word>" -> word { id, wid, set, group, w, a, pl, fem, ru, pos, f, forms, conj }
const IDX = new Map();
let EXAMPLES = {}; // id -> [sentence, ...]
let EXAMPLES_RU = {}; // id -> [ru | null, ...] aligned with EXAMPLES; words without any translation are absent
let ORDER = []; // learning order of the enabled words (DESIGN 10.5)
let ENABLED = new Set(); // the ids of ORDER
let LOOKUP = new Map(); // written form -> word ids, for a word tapped in an example (DESIGN 11.4)
const SAME_GLOSS = new Map(); // gloss -> words
let allLoaded = false; // every built-in set loaded (the disabled ones load after the first screen)

const setById = (id) => SETS.find((x) => x.id === id);
const setOn = (entry) => SE.setOn(S.settings, entry.id, entry.builtin ? !!entry.default : true);
const groupOn = (setId, groupId) => SE.groupOn(S.settings, setId, groupId);
const wordOn = (w) => groupOn(w.set, w.group) && setOn(setById(w.set));
const enabledSets = () => SETS.filter((x) => x.set && setOn(x));
const titleOf = (v, fallback = "") => SE.titleText(v, getLang(), fallback);
const setTitle = (entry) => (entry ? titleOf(entry.title, entry.id) : "");
const groupOf = (w) => setById(w.set)?.set?.groups.find((g) => g.id === w.group);
const posText = (pos) => (hasKey("pos." + pos) ? t("pos." + pos) : pos);
// The path of a word in the engine (DESIGN 11.2): a word with `conj` is "forms" when some of its forms are
// irregular (they get the sittings), "formsRegular" when none is; every other word is "word".
const trackOf = (id) => {
  const w = BY_ID.get(id);
  return !F.isFormsWord(w) ? "word" : w.irr.length ? "forms" : "formsRegular";
};
// The engine's context for the learning flow; target: the learner's target of the review schedule (DESIGN 14.1).
const engineCtx = () => ({
  order: ORDER,
  today: today(),
  rng: Math.random,
  now: now(),
  track: trackOf,
  target: S.settings.retention,
});

// Rebuilds the word tables from the loaded sets (after a set was loaded, added, updated or deleted).
function rebuild() {
  WORDS = [];
  BY_ID.clear();
  IDX.clear();
  SAME_GLOSS.clear();
  EXAMPLES = {};
  EXAMPLES_RU = {};
  for (const { uid, set, word: x } of SE.orderedWords(SETS.filter((e) => e.set).map((e) => e.set))) {
    const w = { id: uid, wid: x.id, set: set.id, group: x.group, w: x.w, a: x.a, pl: x.pl, fem: x.fem, ru: x.ru };
    Object.assign(w, { pos: x.pos, f: x.f ?? null, forms: x.forms, conj: x.conj ?? null });
    w.vc = F.vowelChange(w); // a stem-vowel change of du and er as a rule (e → i …), or null
    w.irr = F.drillSlots(w); // the persons asked in the sittings (levels 1a, 4a)
    IDX.set(uid, WORDS.length);
    WORDS.push(w);
    BY_ID.set(uid, w);
    if (!SAME_GLOSS.has(w.ru)) SAME_GLOSS.set(w.ru, []);
    SAME_GLOSS.get(w.ru).push(w);
    if (x.ex.length) {
      EXAMPLES[uid] = x.ex.map((e) => e[0]);
      if (x.ex.some((e) => e[1])) EXAMPLES_RU[uid] = x.ex.map((e) => e[1]);
    }
  }
  LOOKUP = F.buildLookup(WORDS);
  computeOrder();
}

function computeOrder() {
  ORDER = WORDS.filter(wordOn).map((w) => w.id);
  ENABLED = new Set(ORDER);
}

// The first set that is off and still has new words in its enabled groups (offered on the done screen).
function nextDisabledSet() {
  for (const set of SETS) {
    if (!set.set || setOn(set)) continue;
    const n = WORDS.filter((w) => w.set === set.id && groupOn(w.set, w.group) && !S.learn.progress[w.id]).length;
    if (n) return { set, n };
  }
  return null;
}

// Words by state: of a set's enabled groups (home, statistics), or of any list of words (the Sets screen).
function countWords(words) {
  const r = { fresh: 0, learning: 0, learned: 0, mastered: 0, total: 0 };
  for (const w of words) {
    r.total++;
    const st = E.wordStatus(S.learn.progress[w.id]);
    if (st === "new") r.fresh++;
    else r[st]++;
  }
  return r;
}
const setCounts = (set) => countWords(ORDER.map((id) => BY_ID.get(id)).filter((w) => w.set === set.id));

async function loadJSON(path, fallback) {
  try {
    const res = await fetch(path);
    if (!res.ok) throw new Error(res.status);
    return await res.json();
  } catch (e) {
    if (fallback === undefined) throw e;
    return fallback;
  }
}

// Loads a built-in set file through the same check as an added set.
async function loadBuiltin(entry) {
  if (entry.set) return;
  if (!entry.loading)
    entry.loading = loadJSON("data/sets/" + entry.file).then((obj) => {
      const res = SE.checkSet(obj);
      if (!res.set || res.set.id !== entry.id) throw new Error(`built-in set ${entry.id} does not pass the check`);
      entry.set = res.set;
      entry.title = res.set.title;
    });
  try {
    await entry.loading;
  } finally {
    entry.loading = null;
  }
}

async function loadAllBuiltins() {
  await Promise.all(SETS.filter((e) => e.builtin).map(loadBuiltin));
  allLoaded = true;
}

const addedRecords = () => SETS.filter((e) => !e.builtin && e.set).map((e) => e.rec);

const formsOf = (w) => {
  const list = w.forms.slice();
  if (w.pl) list.push(...w.pl.split("/").map((p) => p.replace(/\s*\(.*\)\s*/g, "").trim()));
  return list;
};
const synonymsOf = (w) =>
  (SAME_GLOSS.get(w.ru) || []).filter((o) => o.id !== w.id).map((o) => ({ w: o.w, forms: o.forms }));
// What a typed form of a forms word may be mistaken for: every form of the verb (DESIGN 11.2).
const verbForms = (w) => [...F.conjSlots(w.conj).map((s) => w.conj[s]), ...w.forms];
// The same for one gap of a separable form: every word of every form.
const verbParts = (w) => [...new Set(verbForms(w).flatMap((f) => f.split(" ")))];

/* ---------------- ui state ---------------- */

const ui = {
  tab: "learn",
  run: null, // { mode: "learn" | "random" | "drill", ex, fb, done, relearned, drill: { topic, items, run, item } }
  peek: null, // { word, ids }: the card sheet of a word tapped in an example (DESIGN 11.4)
  wordId: null,
  hints: new Set(), // example sentences whose translation is open ("id:index"); reset with every exercise
  // the last "I know this" { kind: "known", id, day, prev, counted, added } or "Learn again" { kind: "reset", id,
  // saved }, until the next answer
  undo: null,
  words: { filter: "all", term: "", limit: LIST_PAGE },
  confirm: null,
  calSel: null,
  lastSentence: new Map(), // word id -> index of the gap sentence shown last
  // Sets screen: msg { ok, text, list } after an add / update; confirm { kind: "replace", ... } | { kind:
  // "delete", id }; link: the typed address; busy: a fetch or store is running
  sets: { msg: null, confirm: null, link: "", busy: false },
  welcome: false, // the first-start window (DESIGN 10.6) is open
};
let swReg = null;

/* ---------------- speech ---------------- */

let germanVoice = null;
function findVoice() {
  if (!("speechSynthesis" in window)) return;
  const voices = speechSynthesis.getVoices();
  germanVoice = voices.find((v) => v.lang === "de-DE") || voices.find((v) => /^de\b|^de[-_]/i.test(v.lang)) || null;
}
function speak(text) {
  if (!germanVoice || !text) return;
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.voice = germanVoice;
  u.lang = germanVoice.lang;
  u.rate = 0.9;
  speechSynthesis.speak(u);
}
const speakBtn = (text, cls = "") =>
  germanVoice
    ? `<button type="button" class="icon-btn speak ${cls}" data-act="speak" data-text="${esc(text)}" aria-label="${esc(t("speak.label"))}">${ICONS.speaker}</button>`
    : "";

/* ---------------- time tracking ---------------- */

let lastInteraction = 0;
let lastTimeSave = 0;
function interacted() {
  const n = now();
  ST.addTime(S.days, today(), ST.activeGap(lastInteraction, n));
  lastInteraction = n;
  if (n - lastTimeSave > 10_000) {
    lastTimeSave = n;
    save("days");
  }
}
for (const ev of ["pointerdown", "keydown", "input"]) document.addEventListener(ev, interacted, { passive: true });
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") {
    save("days", "learn");
    lastInteraction = 0;
  } else {
    if (swReg) swReg.update().catch(() => {});
    if (!ui.run) render();
  }
});

/* ---------------- learning flow ---------------- */

function startRun(mode) {
  ui.run = { mode, ex: null, fb: null, done: false, relearned: 0 };
  advance();
  render(true);
}

// One exercise of one word, outside the learning flow: `level` is an exercise id ("art", DESIGN 13). Mode "try"
// (?debug, the word page) is a one-off run: its answer changes nothing stored, "next" and closing go back.
function startOne(id, level, mode = "try") {
  if (!BY_ID.has(id)) return;
  ui.run = { mode, ex: null, fb: null, done: false, relearned: 0 };
  ui.hints = new Set();
  ui.run.ex = buildExercise(id, level);
  render(true);
}

function advance() {
  const r = ui.run;
  r.fb = null;
  ui.hints = new Set();
  if (r.mode === "drill") return drillAdvance(r);
  const ctx = engineCtx();
  const pick = r.mode === "random" ? E.randomNext(S.learn, ctx) : E.next(S.learn, ctx);
  save("learn");
  if (pick.done) {
    r.ex = null;
    r.done = true;
    return;
  }
  r.done = false;
  r.ex = buildExercise(pick.id, pick.ex);
}

// `item`: the item of a drill (drills.ts), which says what to ask (forms: one slot).
function buildExercise(id, level, item = null) {
  const word = BY_ID.get(id);
  const e = S.learn.progress[id];
  const ex = { id, level, screen: level, word, article: null, retried: false, note: null };
  ex.forms = F.isFormsWord(word);
  ex.step = e ? e.s : 0;
  if (level === "fc" || level === "ft") {
    // a sitting: every irregular person once, in random order (DESIGN 11.2)
    ex.sit = { slots: item?.slot ? [item.slot] : shuffle(word.irr), i: 0, results: [], shown: false };
    prepSlot(ex);
  } else if (level === "fs") buildFormGap(ex, e);
  if (level === "1") {
    const d = X.distractor(WORDS, IDX.get(id), Math.random);
    ex.options = shuffle(
      [{ text: X.withArticle(word), ok: true }].concat(d ? [{ text: X.withArticle(d), ok: false }] : []),
    );
  } else if (level === "2") {
    const bv = X.blankVowels(word.w, Math.random);
    ex.vowels = { ...bv, filled: bv.blanks.map(() => null), sel: 0 }; // sel: the blank the next letter goes into
  } else if (level === "3" || level === "4") {
    const tl = X.buildTiles(word.w, Math.random, level === "4");
    ex.tiles = { ...tl, used: tl.slots.map(() => null) }; // slot -> tile id
  } else if (level === "5") {
    const list = EXAMPLES[id] || [];
    const i = X.pickGapSentence(list, ui.lastSentence.get(id), Math.random);
    if (i < 0) ex.screen = "5a";
    else {
      ui.lastSentence.set(id, i);
      const parts = X.parseSentence(list[i]);
      ex.sentence = { idx: i, parts };
      ex.target = parts.find((p) => p.mark).mark;
    }
  } else if (level === X.ART) ex.art = X.buildArticleExercise(word); // DESIGN 13: { noun, options, right }
  if (ex.screen === "5a") ex.target = word.w;
  ex.askArticle = X.asksArticle(word, ex.screen, S.settings.articles);
  return ex;
}

// The current question of a sitting: its slot, the right form and, for the forms choice, the options.
function prepSlot(ex) {
  const sit = ex.sit;
  ex.slot = sit.slots[sit.i];
  ex.target = ex.word.conj[ex.slot];
  ex.picked = null;
  ex.typed = null;
  ex.verdict = null;
  ex.note = null;
  if (ex.level === "fc")
    ex.options = F.formOptions(ex.word, Math.random).map((text) => ({ text, ok: X.same(text, ex.target) }));
}

// Step 8: an example with the form missing (two gaps for a separable verb), rotating over slots and sentences;
// a word without such a sentence gets one typed form instead.
function buildFormGap(ex, e) {
  const list = EXAMPLES[ex.id] || [];
  const pick = F.pickFormSentence(list, ex.word.conj, {
    right: e ? e.n - e.w : 0,
    mistakes: e ? e.f : 0,
    seed: F.hashSeed(ex.id),
    avoid: ui.lastSentence.get(ex.id) ?? -1,
  });
  if (!pick) {
    const slots = F.conjSlots(ex.word.conj);
    ex.slot = slots[Math.floor(Math.random() * slots.length)];
    ex.targets = [ex.word.conj[ex.slot]];
    ex.target = ex.targets[0];
    ex.sentence = null;
    return;
  }
  ui.lastSentence.set(ex.id, pick.idx);
  const parts = X.parseSentence(list[pick.idx]);
  ex.sentence = { idx: pick.idx, parts };
  ex.slot = pick.slot;
  ex.targets = parts.filter((p) => p.mark !== undefined).map((p) => p.mark);
  ex.target = ex.targets.join(" … ");
}

// Records the answer of the current exercise and opens the feedback sheet (level 0: goes straight on).
function finish(correct, extra = {}) {
  const r = ui.run,
    ex = r.ex;
  if (!ex || r.fb) return;
  if (r.mode === "drill") return drillAnswer(correct, extra);
  if (ui.undo) {
    ui.undo = null; // undo is offered until the next answer
    hideToast();
  }
  const ctx = engineCtx();
  let res;
  if (r.mode === "try") {
    res = {}; // a one-off run: nothing in learn or the day's statistics
  } else if (r.mode === "random") {
    res = E.randomAnswer(S.learn, ex.id, correct, ctx);
    if (res.relearn) r.relearned++;
    ST.countAnswer(S.days, today(), correct, {});
  } else {
    res = E.answer(S.learn, ex.id, ex.level, correct, ctx);
    ST.countAnswer(S.days, today(), correct, res);
  }
  if (r.mode !== "try") save("learn", "days");
  if (ex.level === "0" && r.mode === "learn") {
    advance();
    render(true);
    autoPlay();
    return;
  }
  r.fb = { correct, res, given: extra.given ?? null, unknown: !!extra.unknown, wrongForm: !!extra.wrongForm };
  render();
  if (S.settings.autoplay) speak(X.withArticle(ex.word));
}

/* ---------------- sittings of a forms word (DESIGN 11.2) ---------------- */

// One answered question of a sitting: it counts as an exercise at once. Right: the next slot; wrong: the
// right form is shown until "next"; the third mistake of the step ends the sitting (one step back).
function sitAnswer(correct, given = null) {
  const r = ui.run,
    ex = r.ex,
    sit = ex?.sit;
  if (!sit || r.fb || sit.shown) return;
  if (r.mode === "drill")
    return drillAnswer(correct, { given, unknown: given === null, wrongForm: ex.verdict === "form" });
  if (ui.undo) {
    ui.undo = null;
    hideToast();
  }
  const res = E.answerSlot(S.learn, ex.id, correct, engineCtx());
  ST.countAnswer(S.days, today(), correct, res);
  save("learn", "days");
  sit.results.push({ slot: ex.slot, ok: correct, given });
  if (res.dropped) {
    r.fb = { correct: false, res, sitting: true };
    render();
    return;
  }
  if (correct) return sitNext();
  sit.shown = true;
  render();
  focusAnswer();
}

// The next question, or the end of the sitting: all right passes the step, otherwise it is asked again later.
function sitNext() {
  const r = ui.run,
    ex = r.ex,
    sit = ex?.sit;
  if (!sit || r.fb) return;
  sit.i += 1;
  sit.shown = false;
  if (sit.i < sit.slots.length) {
    prepSlot(ex);
    render();
    focusAnswer();
    return;
  }
  const allRight = sit.results.every((x) => x.ok);
  const res = E.endSitting(S.learn, ex.id, allRight, engineCtx());
  save("learn");
  r.fb = { correct: allRight, res, sitting: true };
  render();
  if (S.settings.autoplay) speak(ex.word.w);
}

/* ---------------- drills (DESIGN 12) ---------------- */

const enabledWords = () => ORDER.map((id) => BY_ID.get(id));
// The topics with their items over the enabled words: [{ topic, items }].
const drillTopics = () => D.topicItems(enabledWords(), S.learn.progress);
let drillTimer = null;

// The home and done screens offer the drills once a topic has enough items; the line names those topics.
function drillsButton() {
  const open = drillTopics().filter((x) => x.items.length >= D.DRILL_MIN);
  if (!open.length) return "";
  const names = open.map((x) => t("drill." + x.topic.id)).join(" · ");
  return `<button type="button" class="btn big" data-act="go" data-tab="drills">${ICONS.drill}<span>${esc(t("drills.title"))}</span><small>${esc(names)}</small></button>`;
}

function startDrill(topicId) {
  const topic = D.topicById(topicId);
  const items = topic ? topic.items(enabledWords(), S.learn.progress) : [];
  if (items.length < D.DRILL_MIN) return;
  ui.run = { mode: "drill", ex: null, fb: null, done: false, relearned: 0, drill: { topic, items, run: D.newRun() } };
  advance();
  render(true);
}

// The next item (12.2), shown by the exercise its topic names, built as in learning.
function drillAdvance(r) {
  clearTimeout(drillTimer);
  const d = r.drill;
  d.item = D.nextItem(d.items, S.drills[d.topic.id] || {}, d.run, Math.random);
  r.ex = d.item ? buildExercise(d.item.id, d.topic.exercise(d.item), d.item) : null;
  if (!r.ex) ui.run = null;
}

// An answer in a drill (12.3): the item's record and the day's statistics as in RANDOM; the learning state stays
// as it is. Right: confirmed in place (no sheet), the next exercise after DRILL_PAUSE or on a tap; wrong: the
// feedback sheet, which waits for "next".
function drillAnswer(correct, extra = {}) {
  const r = ui.run,
    ex = r.ex,
    d = r.drill;
  D.record(S.drills, d.topic.id, d.item.key, correct, today());
  D.noteAnswer(d.run, d.item, correct, Math.random);
  ST.countAnswer(S.days, today(), correct, {});
  save("drills", "days");
  r.fb = { correct, res: {}, quiet: correct, given: extra.given ?? null, unknown: !!extra.unknown };
  r.fb.wrongForm = !!extra.wrongForm;
  render();
  if (S.settings.autoplay) speak(ex.sit ? ex.target : X.withArticle(ex.word));
  if (correct)
    drillTimer = setTimeout(() => {
      if (ui.run === r && r.fb?.quiet) A.next();
    }, DRILL_PAUSE);
}

// Keeps the keyboard up between typed questions: the answer field (or the first empty gap) gets the focus.
function focusAnswer() {
  const ex = ui.run?.ex;
  // a drill's right answer keeps it too: the next exercise follows in a moment
  if (!ex || (ui.run.fb && !ui.run.fb.quiet) || !["5", "5a", "ft", "fs"].includes(ex.screen)) return;
  const fields = [...document.querySelectorAll("#view .gap-in, #answer")];
  (fields.find((f) => !f.value && !f.readOnly) || fields[0])?.focus({ preventScroll: true });
}

function autoPlay() {
  const ex = ui.run?.ex;
  if (S.settings.autoplay && ex && ex.screen === "0") speak(X.withArticle(ex.word));
}

/* ---------------- building blocks ---------------- */

const lenClass = (s) => (s.length > 18 ? " len-xl" : s.length > 12 ? " len-l" : "");

// An example sentence: the marked word in bold, every word tappable (DESIGN 11.4). `own`: the id of the word
// the sentence belongs to; `gap(mark, i)`: the HTML that replaces the i-th mark (an exercise before its answer).
function sentenceHTML(s, own = null, gap = null) {
  const toks = F.sentenceTokens(s);
  let mi = 0;
  return X.parseSentence(s)
    .map((p, part) => {
      if (p.mark !== undefined && gap) return gap(p.mark, mi++);
      const html = toks
        .filter((x) => x.part === part)
        .map((x) => (x.word === undefined ? esc(x.text) : tapWord(x, own)))
        .join("");
      return p.mark !== undefined ? `<b>${html}</b>` : html;
    })
    .join("");
}

const lookupOpts = (x, own) => ({ start: x.start, mark: x.mark, own, preferred: (id) => ENABLED.has(id) });
// A word of an example: tappable; one that matches no word of the loaded sets does not look so.
function tapWord(x, own) {
  const hit = F.lookupWord(LOOKUP, x.word, lookupOpts(x, own)).length > 0;
  return `<span class="tw${hit ? "" : " none"}" data-act="tap" data-t="${esc(x.word)}"${x.start ? ' data-s="1"' : ""}${x.mark ? ' data-m="1"' : ""}${own ? ` data-own="${esc(own)}"` : ""}>${esc(x.word)}</span>`;
}

/* ---------------- the table of forms (DESIGN 11.3) ---------------- */

const partsHTML = (parts, plain = false) =>
  plain
    ? esc(parts.map((p) => p.t).join(""))
    : parts
        .map((p) =>
          p.k === "irr"
            ? `<mark class="fi">${esc(p.t)}</mark>`
            : p.k === "end"
              ? `<span class="fe">${esc(p.t)}</span>`
              : p.k === "miss"
                ? `<span class="fm" data-m="${esc(p.m)}" aria-hidden="true"></span>`
                : esc(p.t),
        )
        .join("");

const isRegularVerb = (w) => F.isFormsWord(w) && !w.irr.length;
// The table of forms on the card, the word page and the word sheet: verbs with an irregular form only.
// A vowel-change verb shows its tag instead; one that also deviates (nimmst, lädt) its du and er rows.
const tableOf = (w) => {
  if (!F.isFormsWord(w) || isRegularVerb(w)) return "";
  if (w.vc) return w.vc.rows.length ? formsTableHTML(w, null, null, w.vc.rows) : "";
  return formsTableHTML(w);
};

// The forms of a verb by person, endings quiet, what is irregular in the accent colour. `results`: the answers
// of a sitting by slot ({ ok, given }), shown in a third column. `need`: the slot a sentence asked for, its row
// marked quietly in the accent colour.
function formsTableHTML(w, results = null, need = null, only = null) {
  const tb = F.formsTable(w);
  const rows = tb.rows
    .filter((r) => !only || only.includes(r.slot))
    .map((r) => {
      const res = results?.[r.slot];
      const mark = !results
        ? ""
        : !res
          ? "<td></td>"
          : res.ok
            ? `<td class="fres ok">${ICONS.check}</td>`
            : `<td class="fres bad">${res.given ? `<s lang="de">${esc(res.given)}</s>` : ICONS.cross}</td>`;
      const cls = res && !res.ok ? "missed" : r.slot === need ? "need" : "";
      return `<tr${cls ? ` class="${cls}"` : ""}><th scope="row" lang="de">${esc(r.label)}</th><td class="ff" lang="de" aria-label="${esc(r.form)}">${partsHTML(r.parts, tb.plain)}</td>${mark}</tr>`;
    })
    .join("");
  return `<div class="fbox"><p class="forms-h">${esc(t("forms.title"))}</p><table class="ftable"><tbody>${rows}</tbody></table></div>`;
}

// The Russian translation of example sentence `idx` of a word, if the translations have loaded and have it.
const ruOf = (id, idx) => (idx >= 0 && EXAMPLES_RU[id] && EXAMPLES_RU[id][idx]) || null;

// Light-bulb button and the (hidden until tapped) translation of an example sentence; empty without one.
function hintParts(id, idx) {
  const ru = ruOf(id, idx);
  if (!ru) return { btn: "", tr: "" };
  const key = `${id}:${idx}`,
    open = ui.hints.has(key);
  return {
    btn: `<button type="button" class="hint-btn" data-act="hint" data-key="${esc(key)}" aria-pressed="${open}" aria-label="${esc(t("hint.label"))}">${ICONS.bulb}</button>`,
    tr: `<p class="tr" lang="ru" data-tr="${esc(key)}"${open ? "" : " hidden"}>${esc(ru)}</p>`,
  };
}

// An example sentence (already rendered HTML) with its hint button and translation.
function sentenceBlock(id, idx, html, cls) {
  const h = hintParts(id, idx);
  if (!h.btn) return `<p class="${cls}" lang="de">${html}</p>`;
  return `<div class="sent"><div class="sent-row"><p class="${cls}" lang="de">${html}</p>${h.btn}</div>${h.tr}</div>`;
}

// The sentence of a verb's level 5 with its two-stage light bulb (DESIGN 11.2): the first tap shows the
// translation, the second adds the infinitive; then the bulb is used up. Without a translation the first tap
// shows the infinitive. ex.hintStage: how many stages are open.
function formsHintStages(ex) {
  return ruOf(ex.id, ex.sentence.idx) ? 2 : 1;
}
function formsHintBlock(ex, html) {
  const ru = ruOf(ex.id, ex.sentence.idx);
  const stages = formsHintStages(ex);
  const st = Math.min(ex.hintStage || 0, stages);
  const used = st >= stages;
  const label = used ? "hint.used" : ru && st === 0 ? "hint.label" : "hint.verb";
  return `<div class="sent"><div class="sent-row"><p class="sentence fsent" lang="de">${html}</p><button type="button" class="hint-btn${used ? " used" : ""}" data-act="hint-forms" aria-pressed="${st > 0}" aria-label="${esc(t(label))}"${used ? " disabled" : ""}>${ICONS.bulb}</button></div>${
    ru ? `<p class="tr" lang="ru" data-hint="tr"${st >= 1 ? "" : " hidden"}>${esc(ru)}</p>` : ""
  }<p class="hint-inf" lang="de" data-hint="inf"${used ? "" : " hidden"}>${esc(ex.word.w)}</p></div>`;
}

// The next stage of the bulb, without a re-render (what was typed and the keyboard stay).
function openFormsHint() {
  const ex = ui.run?.ex;
  if (!ex || ex.screen !== "fs" || !ex.sentence) return;
  const stages = formsHintStages(ex);
  ex.hintStage = Math.min(stages, (ex.hintStage || 0) + 1);
  const box = $("#view .fsent")?.closest(".sent");
  if (!box) return;
  const used = ex.hintStage >= stages;
  const tr = box.querySelector('[data-hint="tr"]');
  if (tr) tr.hidden = false;
  box.querySelector('[data-hint="inf"]').hidden = !used;
  const btn = box.querySelector('[data-act="hint-forms"]');
  btn.setAttribute("aria-pressed", "true");
  btn.setAttribute("aria-label", t(used ? "hint.used" : "hint.verb"));
  btn.classList.toggle("used", used);
  btn.disabled = used;
}

// The headline of a word. `reg`: a regular verb gets the quiet marker "(прав.)" after its infinitive instead of
// a table of forms (card, word page, word sheet); it is no part of what is spoken or typed.
function wordHead(w, big = true, reg = false) {
  const pl = X.pluralText(w);
  const tag = !reg ? "" : isRegularVerb(w) ? t("forms.reg") : w.vc ? t("forms.vowel", { pattern: w.vc.pattern }) : "";
  const mark = tag ? ` <span class="wreg">${esc(tag)}</span>` : "";
  return `<div class="whead${big ? " big" : ""}">
    <div class="wline"><span class="wde${lenClass(X.withArticle(w))}" lang="de">${esc(X.withArticle(w))}${mark}</span>${speakBtn(X.withArticle(w))}</div>
    ${pl ? `<p class="wpl" lang="de">${esc(t("plural"))} ${esc(pl)}</p>` : ""}
    ${w.fem ? `<p class="wpl" lang="de">${esc(w.fem)}</p>` : ""}
  </div>`;
}

// The level a learner sees for a word's state (engine.levelOf: 0–5, a verb's extra levels 1a and 4a).
const levelFor = (e, track = "word") => E.levelOf(track, Math.min(e.s, E.reviewOf(track)));

// Six dots, one per level, filled up to the main level the word is at (a verb at 1a or 4a: four).
function dotsHTML(e, track = "word") {
  const filled = !e ? 0 : e.iv >= 1 ? E.LEVEL_BUCKETS : levelFor(e, track).bucket;
  return `<span class="dots${e && e.iv >= 1 ? " done" : ""}" aria-hidden="true">${Array.from(
    { length: E.LEVEL_BUCKETS },
    (_, i) => `<i class="${i < filled ? "on" : ""}"></i>`,
  ).join("")}</span>`;
}

function statusText(e, track = "word") {
  const td = today();
  if (!e) return t("status.new");
  if (E.isResting(e, td))
    return `${t(E.wordStatus(e) === "mastered" ? "status.mastered" : "status.learned")} · ${t("status.resting", { date: fmtDay(e.due, { day: "numeric", month: "long" }) })}`;
  const level = levelFor(e, track).label;
  if (e.iv >= 1 && e.s >= E.reviewOf(track)) return `${t("status.learned")} · ${t("status.learning", { level })}`;
  return t("status.learning", { level });
}

function confirmBox(text, yesAct, yesLabel) {
  return `<div class="confirm" role="alert"><p>${esc(text)}</p><div class="row-btns"><button type="button" class="btn danger" data-act="${yesAct}">${esc(yesLabel)}</button><button type="button" class="btn" data-act="confirm-cancel">${esc(t("cancel"))}</button></div></div>`;
}

const switchRow = (id, label, note, on, disabled = false, attrs = "") =>
  `<label class="switch-row${disabled ? " disabled" : ""}"><span><b>${esc(label)}</b>${note ? `<small>${esc(note)}</small>` : ""}</span><input type="checkbox" class="switch" id="${esc(id)}"${on ? " checked" : ""}${disabled ? " disabled" : ""} ${attrs}></label>`;

/* ---------------- view: home ---------------- */

function viewHome() {
  const td = today();
  E.wake(S.learn, td, ORDER, trackOf);
  const q = E.queueSummary(S.learn, ORDER, td, trackOf);
  const d = S.days[td] || ST.emptyDay();
  const learnedAll = E.learnedIds(S.learn, ORDER).length;
  const done = q.active === 0 && q.fresh === 0;
  const levels = q.steps.map((n, i) => `<li><span class="lvl">${i}</span><b>${n}</b></li>`).join("");
  const main = done
    ? `<section class="card done-card"><div class="done-mark">${ICONS.check}</div><div><h2>${esc(t("done.title"))}</h2><p class="muted">${esc(t("done.body", { resting: q.resting, tomorrow: q.tomorrow }))}</p><button type="button" class="btn small" data-act="go" data-tab="sets">${esc(t("home.sets"))}</button></div></section>`
    : `<button type="button" class="btn primary big" data-act="start" data-mode="learn"><span>${esc(t("home.learn"))}</span><small>${esc(t("home.learn.sub", { active: q.active, fresh: q.fresh }))}</small></button>`;
  const random =
    learnedAll >= RANDOM_MIN || (done && learnedAll > 0)
      ? `<button type="button" class="btn big" data-act="start" data-mode="random">${ICONS.shuffle}<span>${esc(t("home.random"))}</span><small>${esc(t("home.random.sub"))}</small></button>`
      : `<p class="note center">${esc(t("home.random.locked"))}</p>`;
  const drills = drillsButton();
  return `
    <section class="kpis">
      <div><b>${esc(fmtDuration(d.ms))}</b><span>${esc(t("kpi.time"))}</span></div>
      <div><b>${d.ex}</b><span>${esc(t("kpi.exercises"))}</span></div>
      <div><b>${d.learned}</b><span>${esc(t("kpi.learnedToday"))}</span></div>
    </section>
    ${main}
    ${random}
    ${drills}
    ${enabledSets()
      .map((set) => {
        const c = setCounts(set);
        return `<section class="card set-card"><div class="pc-top"><h2>${esc(setTitle(set))}</h2><span class="muted small">${esc(t("home.setLearned", { n: c.learned + c.mastered, total: c.total }))}</span></div>${stackBar(c, false)}</section>`;
      })
      .join("")}
    <section class="card queue">
      <div class="pc-top"><h2>${esc(t("home.queue"))}</h2></div>
      <ul class="qrows">
        <li><span>${esc(t("q.new"))}</span><b>${q.fresh}</b></li>
        <li><span>${esc(t("q.learning"))}</span><b>${q.active}</b></li>
        <li class="sub"><ul class="lvls" aria-label="${esc(t("q.levels"))}">${levels}</ul></li>
        <li><span>${esc(t("q.due"))}</span><b>${q.due}</b></li>
        <li><span>${esc(t("q.resting"))}</span><b>${q.resting}</b></li>
        <li><span>${esc(t("q.learned"))}</span><b>${q.learned}</b></li>
        <li><span>${esc(t("q.mastered"))}</span><b>${q.mastered}</b></li>
      </ul>
    </section>`;
}

/* ---------------- view: exercise ---------------- */

function runTop() {
  const d = S.days[today()] || ST.emptyDay();
  const pct = Math.min(100, Math.round((d.ex / DAY_GOAL) * 100));
  return `<div class="focus-top">
      <button type="button" class="icon-btn" data-act="close-run" aria-label="${esc(t("close"))}">${ICONS.close}</button>
      <div class="meter" role="progressbar" aria-valuemin="0" aria-valuemax="${DAY_GOAL}" aria-valuenow="${Math.min(d.ex, DAY_GOAL)}"><span style="width:${pct}%"></span></div>
    </div>
    <p class="run-meta">${esc(t("run.progress", { ex: d.ex, learned: d.learned }))}</p>`;
}

function viewDone() {
  const td = today();
  const q = E.queueSummary(S.learn, ORDER, td, trackOf);
  const more = nextDisabledSet();
  const learned = E.learnedIds(S.learn, ORDER).length;
  return `${runTop()}
    <section class="card summary-card done-screen">
      <div class="done-mark">${ICONS.check}</div>
      <h2>${esc(t("done.title"))}</h2>
      <p class="muted">${esc(t("done.body", { resting: q.resting, tomorrow: q.tomorrow }))}</p>
      ${ui.run.relearned ? `<p class="fb-note warn">${esc(t("done.relearn"))}</p>` : ""}
    </section>
    <div class="stack">
      ${learned ? `<p class="note">${esc(t("done.random"))}</p><button type="button" class="btn primary big" data-act="start" data-mode="random">${ICONS.shuffle}<span>${esc(t("home.random"))}</span></button>` : ""}
      ${drillsButton()}
      ${more ? `<p class="note">${esc(t("done.set", { title: setTitle(more.set), words: tn("words", more.n) }))}</p><button type="button" class="btn" data-act="set-on" data-set="${esc(more.set.id)}">${esc(t("done.set.on", { title: setTitle(more.set) }))}</button>` : ""}
      <button type="button" class="btn" data-act="open-sets">${esc(t("home.sets"))}</button>
      <button type="button" class="btn" data-act="close-run">${esc(t("done.home"))}</button>
    </div>`;
}

function badge(ex) {
  // a drill: the topic's name, whatever its exercise (also before the article exercise's own badge)
  if (ui.run.mode === "drill")
    return `<div class="ex-badges"><span class="badge lv new">${esc(t("drill." + ui.run.drill.topic.id))}</span></div>`;
  // the article exercise has no level and no "I know this" (it asks the article, not the word)
  if (ex.screen === X.ART) return `<div class="ex-badges"><span class="badge lv">${esc(t("level.art"))}</span></div>`;
  const random = ui.run.mode === "random";
  const lv = ex.level === "5" && ex.screen === "5a" ? "5a" : ex.level;
  // a forms word: the level of its step (DESIGN 11.2: 0–5, the forms choice 1a, the forms typing 4a)
  const num = t("level.badge", {
    n: ex.forms ? E.levelOf(trackOf(ex.id), random ? E.FORMS_REVIEW : ex.step).label : lv,
  });
  return `<div class="ex-badges">${random ? `<span class="badge lv new">${esc(t("level.random"))} · ${esc(num)}</span>` : `<span class="badge lv">${esc(num)} · ${esc(t("level." + lv))}</span>`}${!ui.run.fb ? `<button type="button" class="know-btn" data-act="know-now">${ICONS.check}<span>${esc(t("ex.know"))}</span></button>` : ""}</div>`;
}

// The slots of a sitting as a row of chips: answered right or wrong, the current one, the ones to come.
function sitBar(ex) {
  const sit = ex.sit;
  const chips = sit.slots
    .map((slot, i) => {
      const r = sit.results[i];
      const cls = r ? (r.ok ? " ok" : " bad") : i === sit.i ? " cur" : "";
      return `<li class="chip${cls}" lang="de">${esc(F.SLOT_LABEL[slot])}</li>`;
    })
    .join("");
  return `<ol class="sitbar" aria-label="${esc(t("level.fc"))}">${chips}</ol>`;
}

// "du ___ (sein)": the person, the gap, the infinitive.
function slotPrompt(ex) {
  const shown = ex.sit?.shown || ui.run.fb;
  const fill = shown && (ex.screen === "fc" || ui.run.mode === "drill"); // a drill shows the form after an answer
  return `<p class="fprompt" lang="de"><span class="fpron">${esc(F.SLOT_LABEL[ex.slot])}</span> <span class="gap${ui.run.fb?.quiet ? " ok" : ""}">${fill ? esc(ex.target) : "&nbsp;"}</span> <span class="finf">(${esc(ex.word.w)})</span></p>`;
}

function prompt(ex, title) {
  return `<p class="ex-title">${esc(title)}</p><p class="gloss${ex.word.ru.length > 34 ? " long" : ""}">${esc(ex.word.ru)}</p>`;
}

function articlePicker(ex) {
  if (!ex.askArticle) return "";
  const lock = !!ui.run.fb;
  return `<div class="articles" role="group" aria-label="${esc(t("ex.article"))}">${X.ARTICLES.map((a) => {
    let cls = ex.article === a ? " on" : "";
    if (lock && X.articleRight(ex.word, a)) cls += " ok";
    else if (lock && ex.article === a) cls += " bad";
    return `<button type="button" class="art${cls}" data-act="article" data-a="${a}" aria-pressed="${ex.article === a}" lang="de">${a}</button>`;
  }).join("")}</div>`;
}

// Characters of a word in boxes, grouped by its words so phrases wrap at spaces.
function charBoxes(chars, cell) {
  const groups = [[]];
  chars.forEach((c, i) => {
    if (c === " ") groups.push([]);
    else groups[groups.length - 1].push(i);
  });
  const long = chars.length > 12 ? " small" : "";
  return `<div class="boxes${long}" lang="de">${groups.map((g) => `<span class="bgroup">${g.map((i) => cell(chars[i], i)).join("")}</span>`).join("")}</div>`;
}

function viewExercise() {
  const r = ui.run,
    ex = r.ex,
    w = ex.word,
    fb = r.fb;
  let body = "",
    bar = "";
  const dontKnow = `<button type="button" class="btn" data-act="dont-know"${fb ? " disabled" : ""}>${esc(t("dontKnow"))}</button>`;
  switch (ex.screen) {
    case "0": {
      const s = X.cardSentence(EXAMPLES[w.id]);
      const si = s ? EXAMPLES[w.id].indexOf(s) : -1;
      body = `<section class="card wcard">${wordHead(w, true, true)}<p class="gloss">${esc(w.ru)}</p>${tableOf(w)}${s ? sentenceBlock(w.id, si, sentenceHTML(s, w.id), "example") : ""}</section>`;
      bar = `<button type="button" class="btn primary" data-act="card-next">${esc(t("next"))}</button>`;
      break;
    }
    case "1": {
      body = `${prompt(ex, t("ex.choose"))}<div class="choices">${ex.options
        .map((o, i) => {
          let cls = "";
          if (fb) cls = o.ok ? " is-correct" : ex.picked === i ? " is-wrong" : " dim";
          return `<button type="button" class="choice${cls}${lenClass(o.text)}" data-act="choose" data-i="${i}" lang="de"${fb ? ' aria-disabled="true"' : ""}>${esc(o.text)}</button>`;
        })
        .join("")}</div>`;
      bar = dontKnow;
      break;
    }
    case "2": {
      const v = ex.vowels;
      // nothing is judged before "check": filled blanks look alike; after it right, wrong and shown
      const marks = fb ? X.judgeBlanks(v.filled, v.need).marks : null;
      const cell = (c, i) => {
        const bi = v.blanks.indexOf(i);
        if (bi < 0) return `<span class="cell">${esc(c)}</span>`;
        const got = v.filled[bi];
        const show = got ?? (fb ? c : "");
        const cls = fb
          ? marks[bi] === true
            ? " ok"
            : marks[bi] === false
              ? " bad"
              : " shown"
          : `${got ? " filled" : ""}${bi === v.sel ? " cur" : ""}`;
        return `<button type="button" class="cell blank${cls}" data-act="vblank" data-b="${bi}"${fb ? " disabled" : ""} aria-pressed="${bi === v.sel}">${esc(show)}</button>`;
      };
      body = `${prompt(ex, t("ex.vowels"))}${charBoxes(v.chars, cell)}<div class="keys vowels">${v.options
        .map(
          (c) =>
            `<button type="button" class="key" data-act="vowel" data-c="${esc(c)}"${fb ? " disabled" : ""} lang="de">${esc(c)}</button>`,
        )
        .join("")}</div>`;
      const any = v.filled.some((x) => x != null);
      bar = `${dontKnow}<button type="button" class="btn primary" data-act="check-vowels"${any && !fb ? "" : " disabled"}>${esc(t("check"))}</button>`;
      break;
    }
    case "3":
    case "4": {
      const tl = ex.tiles;
      const cell = (c, i) => {
        if (tl.slots[i] !== null) return `<span class="cell fixed">${esc(c === " " ? "" : c)}</span>`;
        const tid = tl.used[i];
        const ch = tid === null ? "" : tl.tiles[tid].ch;
        let cls = tid === null ? "" : " filled";
        if (fb) cls += X.same(ch, c) ? " ok" : " bad";
        return `<button type="button" class="cell slot${cls}" data-act="slot" data-i="${i}"${tid === null || fb ? " disabled" : ""}>${esc(ch)}</button>`;
      };
      const usedIds = new Set(tl.used.filter((x) => x !== null));
      const full = tl.used.every((x, i) => x !== null || tl.slots[i] !== null);
      body = `${prompt(ex, t("ex.letters"))}${articlePicker(ex)}${charBoxes(tl.chars, cell)}<div class="keys tiles">${tl.tiles
        .map(
          (tile) =>
            `<button type="button" class="key tile${usedIds.has(tile.id) ? " used" : ""}" data-act="tile" data-id="${tile.id}"${usedIds.has(tile.id) || fb ? " disabled" : ""} lang="de">${esc(tile.ch)}</button>`,
        )
        .join("")}</div>`;
      bar = `${dontKnow}<button type="button" class="btn primary" data-act="check-tiles"${full && !fb ? "" : " disabled"}>${esc(t("check"))}</button>`;
      break;
    }
    case "5":
    case "5a": {
      const sentence =
        ex.screen === "5"
          ? `${sentenceBlock(
              w.id,
              ex.sentence.idx,
              sentenceHTML(
                EXAMPLES[w.id][ex.sentence.idx],
                w.id,
                (mark) => `<span class="gap">${fb ? esc(mark) : "&nbsp;"}</span>`,
              ),
              "sentence",
            )}<p class="hint">${esc(t("ex.hint", { gloss: w.ru }))}</p>`
          : "";
      const head =
        ex.screen === "5" ? `<p class="ex-title">${esc(t("ex.gap"))}</p>${sentence}` : prompt(ex, t("ex.recall"));
      body = `${head}${articlePicker(ex)}
        <form class="typed" data-form="typed" autocomplete="off">
          <input id="answer" class="answer" type="text" lang="de" value="${esc(fb ? (ex.typed ?? "") : "")}" aria-label="${esc(t("ex.input"))}" autocapitalize="off" autocomplete="off" autocorrect="off" spellcheck="false" enterkeyhint="done"${fb ? " disabled" : ""}>
          ${ex.note ? `<p class="fb-note warn" role="status">${esc(ex.note)}</p>` : ""}
          <div class="row-btns typed-btns">${dontKnow}<button type="submit" class="btn primary"${fb ? " disabled" : ""}>${esc(t("check"))}</button></div>
        </form>`;
      break;
    }
    case "fc": {
      const sit = ex.sit;
      const lock = sit.shown;
      body = `${prompt(ex, t("ex.forms.choose"))}${sitBar(ex)}${slotPrompt(ex)}<div class="choices fchoices">${ex.options
        .map((o, i) => {
          let cls = "";
          if (lock) cls = o.ok ? " is-correct" : ex.picked === i ? " is-wrong" : " dim";
          return `<button type="button" class="choice${cls}${lenClass(o.text)}" data-act="fchoose" data-i="${i}" lang="de"${lock ? ' aria-disabled="true"' : ""}>${esc(o.text)}</button>`;
        })
        .join("")}</div>`;
      bar = lock
        ? `<button type="button" class="btn primary" data-act="sit-next">${esc(t("next"))}</button>`
        : dontKnow;
      break;
    }
    case "ft": {
      const sit = ex.sit;
      const drilled = r.mode === "drill" && !!fb; // a drill's answer: right in place, wrong under the sheet
      const ok = drilled && fb.correct;
      const lock = sit.shown || drilled;
      body = `${prompt(ex, t("ex.forms.type"))}${r.mode === "drill" ? "" : sitBar(ex)}
        <form class="typed" data-form="slot" autocomplete="off">
          ${slotPrompt(ex)}
          <input id="answer" class="answer${ok ? " ok" : lock ? " bad" : ""}" type="text" lang="de" value="${esc(lock ? (ex.typed ?? "") : "")}" aria-label="${esc(t("ex.forms.input"))}" autocapitalize="off" autocomplete="off" autocorrect="off" spellcheck="false" enterkeyhint="${lock ? "next" : "done"}"${lock ? " readonly" : ""}>
          ${sit.shown ? `<p class="fcorr" role="status"><span>${esc(t("fb.correct"))}</span> <b lang="de">${esc(ex.target)}</b></p>` : ""}
          ${ex.note ? `<p class="fb-note warn" role="status">${esc(ex.note)}</p>` : ""}
          <div class="row-btns typed-btns">${
            sit.shown
              ? `<button type="submit" class="btn primary">${esc(t("next"))}</button>`
              : `${dontKnow}<button type="submit" class="btn primary"${drilled ? " disabled" : ""}>${esc(t("check"))}</button>`
          }</div>
        </form>`;
      break;
    }
    case "fs": {
      const two = ex.targets.length > 1;
      const field = (i, last) =>
        `<input class="gap-in${ex.sentence ? "" : " answer"}" ${ex.sentence ? "" : 'id="answer" '}data-i="${i}" type="text" lang="de" value="${esc(fb ? (ex.typedGaps?.[i] ?? "") : "")}" aria-label="${esc(two ? t("ex.forms.gapInput", { n: i + 1 }) : t("ex.forms.input"))}" autocapitalize="off" autocomplete="off" autocorrect="off" spellcheck="false" enterkeyhint="${last ? "done" : "next"}"${fb ? " disabled" : ""}>`;
      const sentence = ex.sentence
        ? formsHintBlock(
            ex,
            sentenceHTML(EXAMPLES[w.id][ex.sentence.idx], w.id, (mark, i) =>
              fb ? `<span class="gap">${esc(mark)}</span>` : field(i, i === ex.targets.length - 1),
            ),
          )
        : `${slotPrompt(ex)}${field(0, true)}`;
      body = `<p class="ex-title">${esc(t(two ? "ex.forms.gap2" : "ex.forms.gap"))}</p>
        <form class="typed" data-form="gaps" autocomplete="off">
          ${sentence}
          ${ex.note ? `<p class="fb-note warn" role="status">${esc(ex.note)}</p>` : ""}
          <div class="row-btns typed-btns">${dontKnow}<button type="submit" class="btn primary"${fb ? " disabled" : ""}>${esc(t("check"))}</button></div>
        </form>`;
      break;
    }
    case X.ART: {
      // DESIGN 13: "___ Tisch", the gloss, der / die / das; a tap is the answer. Answered: the right article(s)
      // in the gap, the right buttons green, a wrong pick red.
      const a = ex.art;
      body = `<p class="art-word${lenClass(a.noun)}" lang="de"><span class="gap">${fb ? esc(a.right.join("/")) : "&nbsp;"}</span> <span class="art-noun">${esc(a.noun)}</span></p>
        <p class="gloss${w.ru.length > 34 ? " long" : ""}">${esc(w.ru)}</p>
        <div class="articles art-pick" role="group" aria-label="${esc(t("ex.article"))}">${a.options
          .map((o) => {
            const cls = !fb ? "" : a.right.includes(o) ? " ok" : ex.article === o ? " bad" : " dim";
            return `<button type="button" class="art${cls}" data-act="art-answer" data-a="${o}" lang="de"${fb ? ' aria-disabled="true"' : ""}>${o}</button>`;
          })
          .join("")}</div>`;
      bar = dontKnow;
      break;
    }
  }
  return `${runTop()}${badge(ex)}<div class="exercise${fb ? " answered" : ""}" data-level="${ex.level}" data-screen="${ex.screen}" data-id="${esc(ex.id)}">${body}</div>
    ${bar && !fb ? `<div class="actionbar">${bar}</div>` : ""}
    ${fb && !fb.quiet ? feedbackHTML() : ""}${fb?.quiet ? `<div class="drill-tap" data-act="next" aria-hidden="true"></div>` : ""}`;
}

function feedbackHTML() {
  const r = ui.run,
    ex = r.ex,
    fb = r.fb,
    w = ex.word;
  if (fb.sitting) return sittingFeedbackHTML();
  const head = fb.correct
    ? `<p class="fb good">${ICONS.check}<b>${esc(t("fb.right"))}</b></p>`
    : `<p class="fb bad">${ICONS.cross}<b>${esc(t(fb.unknown ? "fb.unknown" : "fb.wrong"))}</b></p>`;
  const right = ["5", "fs", "ft"].includes(ex.screen)
    ? ex.target
    : ex.askArticle || ex.screen === X.ART
      ? X.withArticle(w)
      : w.w;
  const compare =
    !fb.correct && fb.given
      ? `<dl class="compare"><dt>${esc(t("fb.yours"))}</dt><dd class="yours" lang="de">${esc(fb.given)}</dd><dt>${esc(t("fb.correct"))}</dt><dd lang="de">${esc(right)}</dd></dl>`
      : "";
  const sentence = ex.sentence ? EXAMPLES[w.id][ex.sentence.idx] : X.cardSentence(EXAMPLES[w.id]);
  const sentIdx = ex.sentence ? ex.sentence.idx : sentence ? EXAMPLES[w.id].indexOf(sentence) : -1;
  const e = S.learn.progress[w.id];
  const notes = [];
  if (fb.wrongForm) notes.push(t("ex.forms.wrongForm"));
  if (fb.res.completed) notes.push(t("fb.completed", { days: tn("days", e.iv) }));
  if (fb.res.entered) notes.push(t(ex.forms ? "fb.formsEntered" : "fb.entered"));
  if (fb.res.dropped) notes.push(t("fb.dropped"));
  if (fb.res.relearn) notes.push(t("fb.relearn"));
  return `<div class="sheet ${fb.correct ? "good" : "bad"}" role="dialog" aria-live="polite">
    ${head}${compare}
    ${wordHead(w, false)}
    <p class="gloss small">${esc(w.ru)}</p>
    ${["fs", "ft"].includes(ex.screen) && !fb.correct ? formsTableHTML(w, null, ex.slot) : ""}
    ${sentence ? sentenceBlock(w.id, sentIdx, sentenceHTML(sentence, w.id), "example") : ""}
    ${notes.map((n) => `<p class="fb-note">${esc(n)}</p>`).join("")}
    <button type="button" class="btn primary wide" id="fb-next" data-act="next">${esc(t("next"))}</button>
  </div>`;
}

// The end of a sitting: every form with what was answered, and what happens to the word.
function sittingFeedbackHTML() {
  const r = ui.run,
    ex = r.ex,
    fb = r.fb,
    w = ex.word,
    sit = ex.sit;
  const head = fb.correct
    ? `<p class="fb good">${ICONS.check}<b>${esc(t("sit.right"))}</b></p>`
    : `<p class="fb bad">${ICONS.cross}<b>${esc(fb.res.dropped ? t("fb.wrong") : t("sit.wrong"))}</b></p>`;
  const results = Object.fromEntries(sit.results.map((x) => [x.slot, x]));
  const notes = [];
  if (fb.res.dropped) notes.push(t("fb.dropped"));
  else if (fb.res.passed) {
    notes.push(t("sit.passed"));
    if (fb.res.entered) notes.push(t("fb.formsEntered"));
  } else notes.push(t("sit.again"));
  return `<div class="sheet ${fb.correct ? "good" : "bad"}" role="dialog" aria-live="polite">
    ${head}
    ${wordHead(w, false)}
    <p class="gloss small">${esc(w.ru)}</p>
    ${formsTableHTML(w, results)}
    ${notes.map((n) => `<p class="fb-note">${esc(n)}</p>`).join("")}
    <button type="button" class="btn primary wide" id="fb-next" data-act="next">${esc(t("next"))}</button>
  </div>`;
}

function submitTyped() {
  const ex = ui.run?.ex;
  if (!ex || ui.run.fb) return;
  const input = $("#answer");
  const typed = input ? input.value : "";
  if (ex.askArticle && !ex.article) {
    ex.note = t("ex.pickArticle");
    renderKeepInput(typed);
    return;
  }
  const v = X.judge(typed, { target: ex.target, word: ex.word, forms: formsOf(ex.word), others: synonymsOf(ex.word) });
  if (v === "empty") {
    ex.note = t("ex.empty");
    renderKeepInput(typed);
    return;
  }
  if ((v === "form" || v === "synonym") && !ex.retried) {
    ex.retried = true;
    ex.note = t(v === "form" ? "ex.form" : "ex.synonym");
    renderKeepInput("");
    return;
  }
  // exercise 5: another word of the sets that fits the gap gets one more try, with the translation shown
  if (v === "wrong" && ex.screen === "5" && !ex.retried && F.otherWords(LOOKUP, typed, ex.id).length) {
    otherWordRetry(ex);
    renderKeepInput("");
    return;
  }
  const articleOk = !ex.askArticle || X.articleRight(ex.word, ex.article);
  const given = (ex.askArticle ? ex.article + " " : "") + typed.trim();
  ex.typed = typed;
  finish(v === "ok" && articleOk, { given });
}

function renderKeepInput(value) {
  render();
  const input = $("#answer");
  if (input) {
    input.value = value;
    input.focus();
  }
}

// A typed form in a sitting (step 7). Another form of the verb is wrong, with a note (DESIGN 11.2).
function submitSlot() {
  const ex = ui.run?.ex;
  if (!ex?.sit || ui.run.fb) return;
  if (ex.sit.shown) return sitNext();
  const typed = $("#answer")?.value ?? "";
  const v = X.judge(typed, { target: ex.target, word: ex.word, forms: verbForms(ex.word) });
  if (v === "empty") {
    ex.note = t("ex.empty");
    return renderKeepInput(typed);
  }
  ex.typed = typed;
  ex.verdict = v;
  ex.note = v === "form" ? t("ex.forms.wrongForm") : null;
  sitAnswer(v === "ok", typed.trim());
}

// Step 8: the gaps of a sentence (two for a separable verb). Enter in a gap moves on to an empty one first.
function submitGaps() {
  const ex = ui.run?.ex;
  if (!ex || ex.screen !== "fs" || ui.run.fb) return;
  const fields = [...document.querySelectorAll("#view .gap-in")];
  const values = fields.map((f) => f.value);
  const empty = fields.findIndex((f) => !f.value.trim());
  if (empty >= 0) {
    const from = fields.indexOf(document.activeElement);
    if (from >= 0 && empty > from && values.some((v) => v.trim())) return fields[empty].focus();
    ex.note = t(fields.length > 1 ? "ex.forms.fill" : "ex.empty");
    render();
    document.querySelectorAll("#view .gap-in").forEach((f, i) => {
      f.value = values[i];
      growGap(f);
    });
    return document.querySelectorAll("#view .gap-in")[empty]?.focus();
  }
  const two = ex.targets.length > 1;
  const verdicts = values.map((v, i) =>
    X.judge(v, { target: ex.targets[i], word: ex.word, forms: two ? verbParts(ex.word) : verbForms(ex.word) }),
  );
  const correct = verdicts.every((v) => v === "ok");
  // The gap may fit another verb: what was typed (the pair together) is no form of this verb but a word of the
  // sets. The first time that is no mistake: a note, the translation, one more try (DESIGN 11.2).
  const ofThisVerb = verdicts.some((v) => v === "ok" || v === "form");
  if (!correct && !ofThisVerb && !ex.retried && ex.sentence && F.otherWords(LOOKUP, values[0], ex.id).length) {
    otherWordRetry(ex);
    render();
    return focusAnswer();
  }
  ex.typedGaps = values;
  const wrongForm = !correct && verdicts.some((v) => v === "form");
  finish(correct, { given: values.map((v) => v.trim()).join(" … "), wrongForm });
}

// One more try after "another word fits here": the note and, where there is one, the sentence's translation.
function otherWordRetry(ex) {
  ex.retried = true;
  const key = ex.sentence ? `${ex.id}:${ex.sentence.idx}` : null;
  const hint = key && ruOf(ex.id, ex.sentence.idx);
  if (hint) ui.hints.add(key);
  // a verb's sentence: the bulb starts again, with the translation the note points to open
  if (ex.screen === "fs") ex.hintStage = hint ? 1 : 0;
  ex.note = t(hint ? "ex.otherWord" : "ex.otherWordNoHint");
}

/* ---------------- level 2: filling the vowels ---------------- */

function fillVowel(c) {
  const v = ui.run?.ex?.vowels;
  if (!v || ui.run.fb) return;
  const at = v.sel ?? X.nextEmpty(v.filled);
  if (at == null) return;
  v.filled[at] = c;
  v.sel = X.nextEmpty(v.filled, at);
  render();
}

// Backspace: the filled blank before the selection (or the last one) is cleared and selected.
function clearVowel() {
  const v = ui.run?.ex?.vowels;
  if (!v || ui.run.fb) return;
  const before = v.sel ?? v.filled.length;
  for (let i = before - 1; i >= 0; i--)
    if (v.filled[i] != null) {
      v.filled[i] = null;
      v.sel = i;
      return render();
    }
}

// "Check": the whole word is judged once; empty blanks are wrong.
function checkVowels() {
  const ex = ui.run?.ex,
    v = ex?.vowels;
  if (!v || ui.run.fb || !v.filled.some((x) => x != null)) return;
  const { ok } = X.judgeBlanks(v.filled, v.need);
  finish(ok, { given: ok ? null : X.enteredWord(v.chars, v.blanks, v.filled) });
}

/* ---------------- the card of a word tapped in an example (DESIGN 11.4) ---------------- */

const PEEK_MAX = 6;

function peekWordHTML(w) {
  const set = setById(w.set);
  const group = groupOf(w);
  const where = [setTitle(set)];
  if (group && set.set.groups.length > 1) where.push(titleOf(group.title, group.id));
  const off = !ENABLED.has(w.id);
  return `<section class="peek-word" data-peek="${esc(w.id)}">
    ${wordHead(w, false, true)}
    <p class="gloss small">${esc(w.ru)}</p>
    ${tableOf(w)}
    <p class="note">${esc(where.join(" · "))}${off ? ` · ${esc(t("peek.off"))}` : ""}</p>
  </section>`;
}

function renderPeek() {
  let el = $("#peek");
  if (!el) {
    el = document.createElement("div");
    el.id = "peek";
    document.body.append(el);
  }
  const p = ui.peek;
  if (!p) {
    el.innerHTML = "";
    return;
  }
  const words = p.ids.map((id) => BY_ID.get(id)).filter(Boolean);
  const [first, ...others] = words.slice(0, PEEK_MAX);
  el.innerHTML = `<div class="peek-back" data-act="peek-close"></div>
    <div class="sheet peek" role="dialog" aria-modal="true" aria-label="${esc(t("peek.label"))}" tabindex="-1">
      <div class="peek-top"><span class="peek-t" lang="de">${esc(p.word)}</span><button type="button" class="icon-btn" data-act="peek-close" aria-label="${esc(t("close"))}">${ICONS.close}</button></div>
      ${first ? peekWordHTML(first) : ""}
      ${others.length ? `<p class="peek-sub">${esc(t("peek.others"))}</p>${others.map(peekWordHTML).join("")}` : ""}
    </div>`;
  el.querySelector(".sheet.peek")?.focus({ preventScroll: true });
}

function closePeek() {
  if (!ui.peek) return;
  ui.peek = null;
  renderPeek();
  focusAnswer();
}

/* ---------------- view: words ---------------- */

function wordMatches(w, term, filter) {
  const e = S.learn.progress[w.id];
  if (filter === "new" && e) return false;
  if (filter === "learning" && !(e && e.iv === 0)) return false;
  if (filter === "learned" && !(e && e.iv >= 1)) return false;
  if (!term) return true;
  return X.fold(w.w).includes(X.fold(term)) || w.ru.toLowerCase().includes(term.toLowerCase());
}

function viewWords() {
  if (ui.wordId && BY_ID.has(ui.wordId)) return viewWordCard(BY_ID.get(ui.wordId));
  const f = ui.words.filter;
  return `<div class="list-controls">
      <input id="word-search" class="search" type="search" placeholder="${esc(t("words.search"))}" value="${esc(ui.words.term)}" autocapitalize="off" autocomplete="off" autocorrect="off" spellcheck="false">
      <div class="seg" role="group">${["all", "new", "learning", "learned"]
        .map(
          (k) =>
            `<button type="button" class="seg-btn" data-act="word-filter" data-f="${k}" aria-pressed="${f === k}">${esc(t("words." + k))}</button>`,
        )
        .join("")}</div>
    </div>
    <div id="word-list"></div>`;
}

function renderWordList() {
  const el = $("#word-list");
  if (!el) return;
  swipe.p = swipe.open = null;
  const term = ui.words.term.trim();
  const hits = ORDER.map((id) => BY_ID.get(id)).filter((w) => wordMatches(w, term, ui.words.filter));
  const shown = hits.slice(0, ui.words.limit);
  el.innerHTML = hits.length
    ? `<p class="note">${esc(t("words.count", { n: hits.length, total: ORDER.length }))}</p>
      <ul class="wrows">${shown
        .map(
          (w) => `<li><button type="button" class="wrow" data-act="open-word" data-id="${esc(w.id)}">
        <span class="wmain"><span class="wde-s" lang="de">${esc(X.withArticle(w))}</span><span class="wru">${esc(w.ru)}</span></span>
        <span class="wside">${dotsHTML(S.learn.progress[w.id], trackOf(w.id))}${freqBar(w)}</span>
      </button></li>`,
        )
        .join("")}</ul>
      ${hits.length > shown.length ? `<button type="button" class="btn wide" data-act="words-more">${esc(t("words.more"))}</button>` : ""}`
    : `<p class="empty">${esc(t("words.empty"))}</p>`;
}

/* ---------------- word list: swiping a row (DESIGN 7) ---------------- */

// Swipe left: "Уже знаю" at the right edge; swipe right (a word with progress only): "Учить заново" at the left.
// Past SWIPE_BTN the row stays open (stage one); past half its width the button fills it and letting go acts
// (stage two). A swipe starts only when the pointer moves more sideways than up or down; rows have
// touch-action: pan-y, so the browser keeps scrolling the list.
const SWIPE_BTN = 96; // width of the button of an open row
const SWIPE_START = 10; // sideways move before a swipe starts
const SWIPE_ANIM = 200; // the snap of a row (app.css .wrows li.snap)
const swipe = {
  p: null, // the pointer followed: { id, li, x, y, base, dx, on, w, reset }
  open: null, // a row left open: { li, dx, y }
  quietUntil: 0, // a click on a row until then is the end of a swipe, not a tap (it does not open the word)
};
const reduceMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

function swipeButtons(li, reset) {
  if (li.querySelector(".wact")) return;
  const id = li.querySelector(".wrow").dataset.id;
  const b = (side, act, icon, label) =>
    `<button type="button" class="wact ${side}" data-act="${act}" data-id="${esc(id)}" tabindex="-1"><span class="wact-in">${icon}<span>${esc(label)}</span></span></button>`;
  li.insertAdjacentHTML(
    "afterbegin",
    b("know", "swipe-know", ICONS.check, t("ex.know")) +
      (reset ? b("reset", "swipe-reset", ICONS.again, t("card.reset")) : ""),
  );
}

// Puts a row at offset dx: negative shows "Уже знаю", positive "Учить заново"; `snap` animates it.
function swipeTo(li, dx, snap) {
  const w = li.offsetWidth;
  li.classList.toggle("snap", snap);
  li.classList.toggle("swiped", dx !== 0);
  li.querySelector(".wrow").style.transform = dx ? `translateX(${dx}px)` : "";
  for (const [b, d] of [
    [li.querySelector(".wact.know"), -dx],
    [li.querySelector(".wact.reset"), dx],
  ]) {
    if (!b) continue;
    const shown = Math.max(0, d);
    b.style.width = `${shown}px`;
    b.style.setProperty("--fade", String(Math.min(1, shown / SWIPE_BTN)));
    b.classList.toggle("full", shown > w / 2);
    b.tabIndex = shown >= SWIPE_BTN ? 0 : -1;
  }
}

// A row snaps back closed; its buttons go once they are out of view.
function snapShut(li) {
  if (!li.isConnected) return;
  swipeTo(li, 0, true);
  setTimeout(() => {
    if (swipe.open?.li !== li && swipe.p?.li !== li) li.querySelectorAll(".wact").forEach((b) => b.remove());
  }, SWIPE_ANIM + 50);
}

function closeSwipe() {
  const o = swipe.open;
  swipe.open = null;
  if (o) snapShut(o.li);
}

// The action of a row's button; a full swipe first slides the row out of view.
function swipeAct(li, side, full) {
  if (!li?.isConnected) return;
  const id = li.querySelector(".wrow").dataset.id;
  swipe.open = null;
  const act = () => {
    if (side === "know") markWordLearned(id);
    else if (S.learn.progress[id]) relearnWord(id);
    refreshView();
  };
  if (!full || reduceMotion()) return act();
  swipeTo(li, (side === "know" ? -1 : 1) * li.offsetWidth, true);
  setTimeout(act, SWIPE_ANIM);
}

document.addEventListener("pointerdown", (e) => {
  if (swipe.open && !swipe.open.li.isConnected) swipe.open = null;
  const row = e.target.closest?.(".wrows .wrow");
  const li = row?.parentElement;
  const o = swipe.open;
  // anything but the open row and its button closes it
  if (o && li !== o.li && !(o.li.contains(e.target) && e.target.closest(".wact"))) closeSwipe();
  if (!row || !e.isPrimary || e.button !== 0 || swipe.p?.on) return;
  swipe.p = { id: e.pointerId, li, x: e.clientX, y: e.clientY, base: o?.li === li ? o.dx : 0, dx: 0, on: false };
});

document.addEventListener("pointermove", (e) => {
  const p = swipe.p;
  if (!p || e.pointerId !== p.id) return;
  const dx = e.clientX - p.x,
    dy = e.clientY - p.y;
  if (!p.on) {
    if (Math.abs(dy) > SWIPE_START && Math.abs(dy) >= Math.abs(dx)) {
      swipe.p = null; // a scroll of the list
      return;
    }
    if (Math.abs(dx) <= SWIPE_START || Math.abs(dx) <= Math.abs(dy)) return;
    p.on = true;
    p.w = p.li.offsetWidth;
    p.reset = !!S.learn.progress[p.li.querySelector(".wrow").dataset.id];
    swipeButtons(p.li, p.reset);
    try {
      p.li.querySelector(".wrow").setPointerCapture(e.pointerId);
    } catch {
      /* a pointer the browser does not track (synthetic events) */
    }
  }
  e.preventDefault();
  let off = Math.max(-p.w, Math.min(p.w, p.base + dx));
  if (!p.reset) off = Math.min(0, off); // a new word does not move to the right
  p.dx = off;
  swipeTo(p.li, off, false);
});

function swipeEnd(e) {
  const p = swipe.p;
  if (!p || e.pointerId !== p.id) return;
  swipe.p = null;
  const cancel = e.type === "pointercancel";
  if (!p.on) {
    // a tap on the open row closes it and does not open the word
    if (!cancel && swipe.open?.li === p.li) {
      closeSwipe();
      swipe.quietUntil = performance.now() + 700;
    }
    return;
  }
  if (e.pointerType === "mouse") swipe.quietUntil = performance.now() + 700; // the click that follows the drag
  const a = Math.abs(p.dx);
  if (!cancel && a > p.w / 2) return swipeAct(p.li, p.dx < 0 ? "know" : "reset", true);
  if (a >= SWIPE_BTN) {
    const dx = Math.sign(p.dx) * SWIPE_BTN;
    swipeTo(p.li, dx, true);
    swipe.open = { li: p.li, dx, y: window.scrollY };
  } else {
    if (swipe.open?.li === p.li) swipe.open = null;
    snapShut(p.li);
  }
}
document.addEventListener("pointerup", swipeEnd);
document.addEventListener("pointercancel", swipeEnd);

// The click that ends a swipe, or the tap that closes an open row, does not open the word.
document.addEventListener(
  "click",
  (e) => {
    if (performance.now() > swipe.quietUntil || !e.target.closest?.(".wrows .wrow")) return;
    swipe.quietUntil = 0;
    e.preventDefault();
    e.stopPropagation();
  },
  true,
);

// A scroll of the list closes an open row.
window.addEventListener(
  "scroll",
  () => {
    if (swipe.open && !swipe.p?.on && Math.abs(window.scrollY - swipe.open.y) > 4) closeSwipe();
  },
  { passive: true },
);

// Frequency bar of a word (the built-in sets have a frequency; an added set may not).
const freqBar = (w, wide = false) =>
  w.f == null
    ? ""
    : `<span class="freq${wide ? " wide" : ""}" title="${esc(t("card.freq"))}"><i style="width:${Math.round(w.f * 100)}%"></i></span>`;

function viewWordCard(w) {
  const e = S.learn.progress[w.id];
  const list = EXAMPLES[w.id] || [];
  const group = groupOf(w);
  const debug = DEBUG
    ? `<section class="group debug"><h2>${esc(t("debug.level"))}</h2><div class="row-btns">${E.TRACKS[
        trackOf(w.id)
      ].steps
        .map(
          (s) =>
            `<button type="button" class="btn small" data-act="debug-level" data-id="${esc(w.id)}" data-s="${s}">${esc(E.levelOf(trackOf(w.id), s).label)}</button>`,
        )
        .join("")}</div></section>`
    : "";
  // ?debug: the article exercise of a noun as a one-off run (DESIGN 13)
  const tryArt =
    DEBUG && X.hasArticleExercise(w)
      ? `<section class="group debug"><h2>${esc(t("debug.try"))}</h2><div class="row-btns"><button type="button" class="btn small" data-act="debug-try" data-id="${esc(w.id)}" data-ex="${X.ART}">${esc(t("level.art"))}</button></div></section>`
      : "";
  return `<div class="subhead"><button type="button" class="back" data-act="close-word">${ICONS.left}<span>${esc(t("back"))}</span></button></div>
    <section class="card wcard">${wordHead(w, true, true)}<p class="gloss">${esc(w.ru)}</p>
      ${tableOf(w)}
      <dl class="facts">
        <dt>${esc(t("card.status"))}</dt><dd>${dotsHTML(e, trackOf(w.id))} ${esc(statusText(e, trackOf(w.id)))}</dd>
        <dt>${esc(t("card.set"))}</dt><dd>${esc(setTitle(setById(w.set)))} · ${esc(posText(w.pos))}</dd>
        ${group && setById(w.set).set.groups.length > 1 ? `<dt>${esc(t("card.group"))}</dt><dd>${esc(titleOf(group.title, group.id))} · ${esc(t("sets.order", { n: group.order }))}</dd>` : ""}
        ${w.f == null ? "" : `<dt>${esc(t("card.freq"))}</dt><dd>${freqBar(w, true)}</dd>`}
      </dl>
    </section>
    <div class="stack">
      <button type="button" class="btn" data-act="know" data-id="${esc(w.id)}">${esc(t("ex.know"))}</button>
      <p class="note">${esc(t("card.know.note"))}</p>
      ${e ? `<button type="button" class="btn danger-outline" data-act="relearn" data-id="${esc(w.id)}">${esc(t("card.reset"))}</button>` : ""}
    </div>
    <h2 class="section-h">${esc(t("card.examples"))} <span class="muted">${list.length || ""}</span></h2>
    ${
      list.length
        ? `<ul class="examples">${list
            .map((s, i) => {
              const h = hintParts(w.id, i);
              return `<li><div class="sent-row"><span lang="de">${sentenceHTML(s, w.id)}</span>${speakBtn(X.plainSentence(s), "small")}${h.btn}</div>${h.tr}</li>`;
            })
            .join("")}</ul>`
        : `<p class="empty">${esc(t("card.noExamples"))}</p>`
    }
    ${debug}${tryArt}`;
}

/* ---------------- view: drills (DESIGN 12.5) ---------------- */

// One large button per topic: its name, the words it covers, the items last answered wrong; too few: disabled.
function viewDrills() {
  const topics = drillTopics()
    .map(({ topic, items }) => {
      const s = D.summary(items, S.drills[topic.id]);
      const sub = [tn("words", s.words)].concat(s.missed ? [t("drills.missed", { n: s.missed })] : []).join(" · ");
      return `<button type="button" class="btn big drill-topic" data-act="drill" data-topic="${esc(topic.id)}"${s.open ? "" : " disabled"}><span>${esc(t("drill." + topic.id))}</span><small>${esc(sub)}</small></button>`;
    })
    .join("");
  return `<div class="subhead"><button type="button" class="back" data-act="go" data-tab="learn">${ICONS.left}<span>${esc(t("back"))}</span></button></div>
    <div class="stack drills">${topics}</div>`;
}

/* ---------------- view: statistics ---------------- */

function stackBar(c, legend = true) {
  const w = (n) => `${((n / Math.max(1, c.total)) * 100).toFixed(2)}%`;
  const bar = `<div class="segbar" role="img" aria-label="${esc(`${t("q.mastered")} ${c.mastered}, ${t("q.learned")} ${c.learned}, ${t("q.learning")} ${c.learning}, ${t("q.new")} ${c.fresh}`)}"><span class="s-mastered" style="width:${w(c.mastered)}"></span><span class="s-learned" style="width:${w(c.learned)}"></span><span class="s-learning" style="width:${w(c.learning)}"></span></div>`;
  const legendHTML = `<ul class="legend">
      <li><i class="sw s-mastered"></i>${esc(t("q.mastered"))} <b>${c.mastered}</b></li>
      <li><i class="sw s-learned"></i>${esc(t("q.learned"))} <b>${c.learned}</b></li>
      <li><i class="sw s-learning"></i>${esc(t("q.learning"))} <b>${c.learning}</b></li>
      <li><i class="sw s-new"></i>${esc(t("q.new"))} <b>${c.fresh}</b></li>
    </ul>`;
  return legend ? bar + legendHTML : bar;
}

function viewStats() {
  const td = today();
  const d = S.days[td] || ST.emptyDay();
  const tot = ST.totals(S.days);
  const sk = ST.streaks(S.days, td);
  const acc = d.ex ? `${Math.round((d.ok / d.ex) * 100)}%` : "–";
  const cal = ST.calendar(S.days, td);
  const months = cal
    .map((c, i) => {
      const first = c.days.find((x) => x && x.day.endsWith("-01")) || (i === 0 ? c.days[0] : null);
      return `<span>${first ? esc(fmtDay(first.day, { month: "short" })) : ""}</span>`;
    })
    .join("");
  const squares = cal
    .map((c) =>
      c.days
        .map((x) =>
          x
            ? `<button type="button" class="sq s${x.shade}${x.today ? " today" : ""}${ui.calSel === x.day ? " sel" : ""}" data-act="cal" data-day="${x.day}" aria-label="${esc(fmtDay(x.day))}"></button>`
            : `<span class="sq none"></span>`,
        )
        .join(""),
    )
    .join("");
  let sel = "";
  if (ui.calSel) {
    const sd = S.days[ui.calSel];
    const date = fmtDay(ui.calSel);
    sel = sd
      ? t("stats.calendar.day", {
          date,
          time: fmtDuration(sd.ms),
          ex: sd.ex,
          learned: sd.learned,
          reviewed: sd.reviewed,
        })
      : t("stats.calendar.empty", { date });
  }
  E.wake(S.learn, td, ORDER, trackOf);
  const q = E.queueSummary(S.learn, ORDER, td, trackOf);
  const steps = q.steps;
  const maxLv = Math.max(1, ...steps);
  const bars = steps
    .map(
      (n, i) =>
        `<div class="bar"><b>${n}</b><span class="col"><i style="height:${((n / maxLv) * 100).toFixed(1)}%"></i></span><em>${i === 5 ? "5/5a" : i}</em></div>`,
    )
    .join("");
  const wd = [0, 1, 2, 3, 4, 5, 6].map((i) =>
    i % 2 === 0 ? fmtDay(E.addDays("2024-01-01", i), { weekday: "short" }) : "",
  );
  return `
    <section class="group"><h2>${esc(t("stats.today"))}</h2>
      <div class="kpis inset five">
        <div><b>${esc(fmtDuration(d.ms))}</b><span>${esc(t("kpi.time"))}</span></div>
        <div><b>${d.ex}</b><span>${esc(t("kpi.exercises"))}</span></div>
        <div><b>${acc}</b><span>${esc(t("stats.accuracy"))}</span></div>
        <div><b>${d.new}</b><span>${esc(t("stats.new"))}</span></div>
        <div><b>${d.learned}</b><span>${esc(t("stats.learned"))}</span></div>
      </div>
    </section>
    <section class="group"><h2>${esc(t("stats.totals"))}</h2>
      ${enabledSets()
        .map((set) => {
          const c = setCounts(set);
          return `<p class="label">${esc(setTitle(set))} <span class="muted">${c.total}</span></p>${stackBar(c)}`;
        })
        .join("")}
      <div class="kpis inset">
        <div><b>${sk.current}</b><span>${esc(t("stats.streak"))}</span></div>
        <div><b>${sk.longest}</b><span>${esc(t("stats.longest"))}</span></div>
        <div><b>${esc(fmtDuration(tot.ms, true))}</b><span>${esc(t("stats.totalTime"))}</span></div>
      </div>
    </section>
    <section class="group"><h2>${esc(t("stats.calendar"))}</h2>
      <div class="cal-wrap">
        <div class="cal-days" aria-hidden="true"><span></span>${wd.map((x) => `<span>${esc(x)}</span>`).join("")}</div>
        <div class="cal-scroll" id="cal-scroll">
          <div class="cal-months" style="--weeks:${cal.length}" aria-hidden="true">${months}</div>
          <div class="cal" style="--weeks:${cal.length}">${squares}</div>
        </div>
      </div>
      <div class="cal-legend"><span>${esc(t("less"))}</span>${[0, 1, 2, 3, 4].map((s) => `<i class="sq s${s}"></i>`).join("")}<span>${esc(t("more"))}</span></div>
      <p class="note" id="cal-sel" aria-live="polite">${esc(sel || t("stats.calendar.hint"))}</p>
    </section>
    <section class="group"><h2>${esc(t("stats.levels"))}</h2>
      <div class="bars">${bars}</div>
      <p class="note">${esc(t("stats.levels.note"))}</p>
    </section>`;
}

/* ---------------- view: settings ---------------- */

function viewSettings() {
  const s = { retention: E.TARGET, ...S.settings };
  const seg = (act, key, values, label) =>
    `<div class="seg" role="group">${values
      .map(
        ([v, name]) =>
          `<button type="button" class="seg-btn" data-act="${act}" data-v="${v}" aria-pressed="${s[key] === v}"${label ? ` lang="${v}"` : ""}>${esc(name)}</button>`,
      )
      .join("")}</div>`;
  const debug = DEBUG
    ? `<section class="group debug"><h2>${esc(t("debug.title"))}</h2>
        <p class="note">${esc(t("debug.shift", { n: shiftDays, today: today() }))}</p>
        <div class="row-btns">
          <button type="button" class="btn small" data-act="debug-day">${esc(t("debug.plusDay"))}</button>
          <button type="button" class="btn small" data-act="debug-rest">${esc(t("debug.restAll"))}</button>
          <button type="button" class="btn small" data-act="debug-history">${esc(t("debug.history"))}</button>
        </div></section>`
    : "";
  return `
    <section class="group"><h2>${esc(t("set.sets"))}</h2>
      <ul class="set-summary">${SETS.filter(setOn)
        .map((x) => `<li>${esc(setTitle(x))}</li>`)
        .join("")}</ul>
      <button type="button" class="btn wide" data-act="go" data-tab="sets">${esc(t("sets.open"))}${ICONS.right}</button>
    </section>
    <section class="group"><h2>${esc(t("set.learning"))}</h2>
      ${switchRow("set-articles", t("set.articles"), t("set.articles.note"), s.articles)}
      ${switchRow("set-autoplay", t("set.autoplay"), germanVoice ? t("set.autoplay.note") : t("set.autoplay.none"), s.autoplay && !!germanVoice, !germanVoice)}
      <p class="label">${esc(t("set.retention"))}</p>
      ${seg(
        "set-retention",
        "retention",
        E.TARGETS.map((v) => [v, t("set.retention.v", { n: Math.round(v * 100) })]),
      )}
    </section>
    <section class="group"><h2>${esc(t("set.language"))}</h2>${seg(
      "set-lang",
      "lang",
      Object.entries(LANGS).map(([k, l]) => [k, l.name]),
      true,
    )}</section>
    <section class="group"><h2>${esc(t("set.theme"))}</h2>${seg(
      "set-theme",
      "theme",
      ["system", "light", "dark"].map((k) => [k, t("theme." + k)]),
    )}</section>
    <section class="group"><h2>${esc(t("set.data"))}</h2><p class="note">${esc(t("set.data.note"))}</p>
      <div class="stack">
        <button type="button" class="btn" data-act="export">${esc(t("set.export"))}</button>
        <button type="button" class="btn" data-act="import">${esc(t("set.import"))}</button>
        <input type="file" id="import-file" accept="application/json,.json" hidden>
        <button type="button" class="btn danger-outline" data-act="ask-reset">${esc(t("set.reset"))}</button>
        ${ui.confirm === "reset" ? confirmBox(t("confirm.reset"), "reset-do", t("confirm.yes")) : ""}
      </div>
    </section>
    ${debug}
    <section class="group about"><h2>${esc(t("about.title"))}</h2>
      <p class="note">${esc(t("about.source"))}</p>
      <p class="note">${esc(t("about.licence"))}</p>
      <p class="note">${esc(t("about.schedule"))}</p>
      <p class="note">${esc(t("about.privacy"))}</p>
      <p class="note mono">${esc(t("about.version", { v: VERSION }))}</p>
    </section>`;
}

/* ---------------- view: word sets (DESIGN 10.6) ---------------- */

function sourceText(entry) {
  if (entry.builtin) return t("sets.builtin");
  const src = entry.rec?.source;
  if (src?.kind === "url") return t("sets.fromLink", { host: SE.linkLabel(src.url, location.origin) });
  return t("sets.fromFile", { name: src?.name || "?" });
}

const learnedOf = (c) => t("home.setLearned", { n: c.learned + c.mastered, total: c.total });

function setBlock(entry) {
  const on = setOn(entry);
  const conf = ui.sets.confirm;
  const head = `<label class="switch-row set-head"><span><b>${esc(setTitle(entry))}</b><small>${esc(
    entry.set
      ? `${learnedOf(countWords(WORDS.filter((w) => w.set === entry.id)))} · ${sourceText(entry)}`
      : entry.problems
        ? sourceText(entry)
        : `${tn("words", entry.count || 0)} · ${t("sets.waiting")}`,
  )}</small></span><input type="checkbox" class="switch" data-set="${esc(entry.id)}"${on ? " checked" : ""}${entry.problems ? " disabled" : ""} aria-label="${esc(setTitle(entry))}"></label>`;
  let groups = "";
  if (entry.set) {
    const sorted = entry.set.groups.map((g, i) => [g, i]).sort((a, b) => a[0].order - b[0].order || a[1] - b[1]);
    groups = `<ul class="grows">${sorted
      .map(([g]) => {
        const key = SE.uidOf(entry.id, g.id);
        const c = countWords(WORDS.filter((w) => w.set === entry.id && w.group === g.id));
        return `<li><label class="switch-row group-row${on ? "" : " disabled"}"><span class="gord" title="${esc(t("sets.orderLabel"))}">${esc(String(g.order))}</span><span><b>${esc(titleOf(g.title, g.id))}</b><small>${esc(learnedOf(c))}</small></span><input type="checkbox" class="switch" data-group="${esc(key)}"${groupOn(entry.id, g.id) ? " checked" : ""}${on ? "" : " disabled"} aria-label="${esc(titleOf(g.title, g.id))}"></label></li>`;
      })
      .join("")}</ul>`;
  }
  const problems = entry.problems
    ? `<div class="set-msg bad"><p>${esc(t("sets.bad"))}</p><ul>${entry.problems.map((p) => `<li>${esc(t("setErr." + p.code, p))}</li>`).join("")}</ul></div>`
    : "";
  let actions;
  if (entry.builtin) actions = `<p class="set-src">${esc(builtinUrl(entry))}</p>`;
  else {
    // a preset set is resynced from its preset link, whatever its source was (sets.PRESET_SETS)
    const url = entry.rec?.source?.kind === "url" || !!SE.presetUrl(entry.id);
    actions = `<div class="row-btns set-actions">
      ${url ? `<button type="button" class="btn small" data-act="set-resync" data-set="${esc(entry.id)}"${ui.sets.busy ? " disabled" : ""}>${esc(t("sets.resync"))}</button>` : `<button type="button" class="btn small" data-act="set-update-file" data-set="${esc(entry.id)}"${ui.sets.busy ? " disabled" : ""}>${esc(t("sets.update"))}</button>`}
      <button type="button" class="btn small danger-outline" data-act="set-ask-delete" data-set="${esc(entry.id)}">${esc(t("sets.delete"))}</button>
    </div>`;
    if (conf?.kind === "delete" && conf.id === entry.id)
      actions += `<div class="confirm" role="alert"><p>${esc(t("sets.confirmDelete", { title: setTitle(entry) }))}</p><div class="stack"><button type="button" class="btn danger-outline" data-act="set-delete" data-keep="1">${esc(t("sets.deleteKeep"))}</button><button type="button" class="btn danger" data-act="set-delete" data-keep="0">${esc(t("sets.deleteAll"))}</button><button type="button" class="btn" data-act="sets-cancel">${esc(t("cancel"))}</button></div></div>`;
  }
  return `<section class="card set-block" data-set-block="${esc(entry.id)}">${head}${problems}${groups}${actions}</section>`;
}

// The window of the first start (DESIGN 10.6): the default sets with their size, one button, a close button.
function welcomeHTML() {
  const sets = SETS.filter((e) => e.builtin && e.default);
  return `<section class="card welcome" role="dialog" aria-modal="true" aria-labelledby="welcome-title">
    <button type="button" class="icon-btn welcome-x" data-act="welcome-close" aria-label="${esc(t("close"))}">${ICONS.close}</button>
    <h2 id="welcome-title">${esc(t("app.title"))}</h2>
    ${sets.map((e) => `<p class="welcome-set"><b>${esc(setTitle(e))}</b> · ${esc(tn("words", e.count || 0))}</p>`).join("")}
    <button type="button" class="btn primary" data-act="welcome-on">${esc(t("welcome.on"))}</button>
  </section>`;
}

// The address a built-in set is loaded from: its file in the build, next to the app.
const builtinUrl = (entry) => new URL(`data/sets/${entry.file}`, location.href).href;

// Preset sets (sets.PRESET_SETS) that are not on the device yet: their link and "Add".
function presetBlocks() {
  const can = dbAvailable() && !ui.sets.busy;
  return SE.PRESET_SETS.filter((p) => !setById(p.id))
    .map(
      (p) =>
        `<section class="card set-block" data-preset="${esc(p.id)}"><div class="set-head"><span><b>${esc(p.id)}</b><small class="set-src">${esc(p.url)}</small></span></div><div class="row-btns set-actions"><button type="button" class="btn small primary" data-act="preset-add" data-set="${esc(p.id)}"${can ? "" : " disabled"}>${esc(t("sets.presetAdd"))}</button></div></section>`,
    )
    .join("");
}

function setsMsgHTML() {
  const m = ui.sets.msg;
  if (!m) return "";
  return `<div class="set-msg ${m.ok ? "good" : "bad"}" role="status"><p>${esc(m.text)}</p>${
    m.list?.length ? `<ul>${m.list.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : ""
  }</div>`;
}

function viewSets() {
  const conf = ui.sets.confirm;
  const replace =
    conf?.kind === "replace"
      ? `<div class="confirm" role="alert"><p>${esc(t("sets.confirmReplace", { id: conf.set.id }))}</p><div class="row-btns"><button type="button" class="btn primary" data-act="set-replace">${esc(t("sets.replace"))}</button><button type="button" class="btn" data-act="sets-cancel">${esc(t("cancel"))}</button></div></div>`
      : "";
  const db = dbAvailable();
  return `<div class="subhead"><button type="button" class="back" data-act="go" data-tab="settings">${ICONS.left}<span>${esc(t("back"))}</span></button></div>
    <div id="sets-msg">${setsMsgHTML()}${replace}</div>
    ${SETS.map(setBlock).join("")}
    ${presetBlocks()}
    <section class="group"><h2>${esc(t("sets.add"))}</h2>
      ${db ? "" : `<p class="note warn-note">${esc(t("sets.noDb"))}</p>`}
      <div class="stack">
        <button type="button" class="btn" data-act="set-add-file"${db && !ui.sets.busy ? "" : " disabled"}>${esc(t("sets.addFile"))}</button>
        <input type="file" id="set-file" accept="application/json,.json" hidden>
        <form class="link-form" data-form="set-link" autocomplete="off">
          <label class="label" for="set-link">${esc(t("sets.addLink"))}</label>
          <div class="link-row">
            <input id="set-link" class="search" type="text" inputmode="url" value="${esc(ui.sets.link)}" placeholder="https://github.com/…/kurs.json" aria-label="${esc(t("sets.link"))}" autocapitalize="off" autocomplete="off" autocorrect="off" spellcheck="false"${db ? "" : " disabled"}>
            <button type="submit" class="btn primary"${db && !ui.sets.busy ? "" : " disabled"}>${esc(t("sets.link.add"))}</button>
          </div>
        </form>
        <a class="btn ghost" href="set-format.txt" target="_blank" rel="noopener">${esc(t("sets.format"))}</a>
      </div>
    </section>`;
}

/* ---------------- shell ---------------- */

function applyTheme() {
  const th = S.settings.theme;
  if (th === "light" || th === "dark") document.documentElement.dataset.theme = th;
  else delete document.documentElement.dataset.theme;
}

function applyLang() {
  setLang(S.settings.lang);
  document.documentElement.lang = S.settings.lang;
  document.title = t("app.title");
}

function tabbarHTML() {
  return ["learn", "words", "stats", "settings"]
    .map(
      (k) =>
        `<button type="button" data-act="go" data-tab="${k}"${(ui.tab === k || (k === "settings" && ui.tab === "sets") || (k === "learn" && ui.tab === "drills")) && !ui.run ? ' aria-current="page"' : ""}>${ICONS[k]}<span>${esc(t("tab." + k))}</span></button>`,
    )
    .join("");
}

function render(toTop) {
  if (!SETS.length) return;
  applyLang();
  applyTheme();
  const focus = !!ui.run;
  document.body.classList.toggle("focus", focus);
  $("#topbar").innerHTML = focus
    ? ""
    : `<h1 class="tb-title">${esc(t(ui.tab === "sets" ? "sets.title" : ui.tab === "drills" ? "drills.title" : "tab." + ui.tab))}</h1>`;
  $("#tabbar").innerHTML = focus ? "" : tabbarHTML();
  let view;
  if (ui.run) view = ui.run.done ? viewDone() : viewExercise();
  else if (ui.tab === "words") view = viewWords();
  else if (ui.tab === "stats") view = viewStats();
  else if (ui.tab === "settings") view = viewSettings();
  else if (ui.tab === "sets") view = viewSets();
  else if (ui.tab === "drills") view = viewDrills();
  else view = viewHome();
  $("#view").innerHTML = view;
  const modal = $("#modal");
  const welcome = ui.welcome && !ui.run ? welcomeHTML() : "";
  if (modal.innerHTML !== welcome) modal.innerHTML = welcome;
  modal.hidden = !welcome;
  if (!ui.run && ui.tab === "words" && !ui.wordId) renderWordList();
  if (!ui.run && ui.tab === "stats") {
    const sc = $("#cal-scroll");
    if (sc && !ui.calSel) sc.scrollLeft = sc.scrollWidth;
  }
  focusAnswer();
  if (toTop) window.scrollTo(0, 0);
}

function route() {
  const tab = location.hash.replace("#", "");
  ui.tab = ["learn", "words", "stats", "settings", "sets", "drills"].includes(tab) ? tab : "learn";
  ui.confirm = null;
  ui.sets.confirm = null;
  if (ui.tab !== "sets") ui.sets.msg = null;
  ui.run = null;
  closePeek();
  render(true);
}

function go(tab) {
  if (location.hash === "#" + tab) route();
  else location.hash = tab;
}

let toastTimer = null;
// A short message; with an action ({ label, act }) it has a button and stays a little longer.
function toast(msg, action = null) {
  const el = $("#toast");
  el.innerHTML = `<span>${esc(msg)}</span>${action ? `<button type="button" class="toast-btn" data-act="${action.act}">${esc(action.label)}</button>` : ""}`;
  el.classList.toggle("has-action", !!action);
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(hideToast, action ? 6000 : 2400);
}
function hideToast() {
  clearTimeout(toastTimer);
  $("#toast").classList.remove("show", "has-action");
}

// "I know this" (exercise screens and the word card): learned at once, with an undo in the toast.
function markWordLearned(id) {
  const day = today();
  const res = E.markLearned(S.learn, id, day, trackOf(id), engineCtx());
  if (res.counted) ST.countMarked(S.days, day, 1);
  save("learn", "days");
  ui.undo = { kind: "known", id, day, prev: res.prev, counted: res.counted, added: res.added };
  const days = tn("days", S.learn.progress[id].iv);
  toast(t("known.toast", { word: X.withArticle(BY_ID.get(id)), days }), { label: t("undo"), act: "undo-known" });
}

// "Learn again" (the word card and a swipe in the word list): the word is new, with an undo in the toast.
function relearnWord(id) {
  ui.undo = { kind: "reset", id, saved: E.resetWord(S.learn, id) };
  save("learn");
  toast(t("card.reset.toast", { word: X.withArticle(BY_ID.get(id)) }), { label: t("undo"), act: "undo-reset" });
}

// After a word changed: the word list keeps its scroll position, search, filter and length; another view renders.
function refreshView() {
  if (ui.run || ui.tab !== "words" || ui.wordId || !$("#word-list")) return render();
  const y = window.scrollY;
  renderWordList();
  window.scrollTo(0, y);
}

/* ---------------- word sets: switching, adding, updating, deleting ---------------- */

const errText = (e) => String(e?.message || e || "?");
const problemText = (p) => t("setErr." + p.code, p);

function setsMessage(ok, text, list = []) {
  ui.sets.msg = { ok, text, list };
  ui.sets.confirm = null;
}

// Renders the Sets screen if it is open, with the message in view.
function renderSets() {
  if (ui.run || ui.tab !== "sets") return;
  const y = window.scrollY;
  render();
  if (ui.sets.msg || ui.sets.confirm) window.scrollTo(0, 0);
  else window.scrollTo(0, y);
}

// Switches a set on or off; a built-in set that is not loaded yet is loaded first.
async function switchSet(id, on) {
  S.settings.sets = { ...S.settings.sets, [id]: on };
  save("settings");
  const entry = setById(id);
  if (on && entry && !entry.set && entry.builtin) {
    try {
      await loadBuiltin(entry);
      rebuild();
    } catch {
      toast(t("error.load"));
    }
  }
  computeOrder();
}

function switchGroup(key, on) {
  const off = { ...S.settings.groupsOff };
  if (on) delete off[key];
  else off[key] = true;
  if (Object.keys(off).length) S.settings.groupsOff = off;
  else delete S.settings.groupsOff;
  save("settings");
  computeOrder();
}

// "+100 words, 1 new group"; null when nothing changed.
function changesText(d) {
  if (d.same) return null;
  const parts = [];
  if (d.added) parts.push("+" + tn("words", d.added));
  if (d.removed) parts.push("−" + tn("words", d.removed));
  if (d.changed) parts.push(tn("changedWords", d.changed));
  if (d.groupsAdded) parts.push(tn("newGroups", d.groupsAdded));
  if (d.groupsRemoved) parts.push(tn("goneGroups", d.groupsRemoved));
  if (!parts.length) parts.push(t("sets.change.other"));
  return parts.join(", ");
}

// A set file arrived from a file or a link. `expect`: the id of the set being updated (null: adding).
// Nothing changes unless the file passes the check and is stored.
async function receiveSet(text, source, expect = null) {
  const res = SE.parseSet(text);
  if (!res.set) return setsMessage(false, t("sets.bad"), res.problems.map(problemText));
  const id = res.set.id;
  if (expect && id !== expect) return setsMessage(false, t("sets.otherId", { id, want: expect }));
  const old = setById(id);
  if (old?.builtin) return setsMessage(false, t("sets.builtinId", { id }));
  if (!dbAvailable()) return setsMessage(false, t("sets.noDb"));
  if (old && !expect) {
    ui.sets.msg = null;
    ui.sets.confirm = { kind: "replace", set: res.set, file: res.file, source };
    return;
  }
  await storeSet(res.set, res.file, source);
}

async function storeSet(set, file, source) {
  const old = setById(set.id);
  const now = Date.now();
  const rec = { id: set.id, file, source, added: old?.rec?.added ?? now, updated: now };
  try {
    await putAddedSet(rec);
  } catch (e) {
    return setsMessage(false, t("sets.saveFail", { why: errText(e) }));
  }
  const diff = SE.diffSets(old?.set ?? null, set);
  if (old) Object.assign(old, { set, rec, title: set.title, problems: null });
  else SETS.push({ id: set.id, builtin: false, default: true, title: set.title, set, rec, problems: null });
  rebuild();
  const title = titleOf(set.title, set.id);
  if (!old)
    setsMessage(
      true,
      t("sets.added", { title, words: `${tn("words", set.words.length)}, ${tn("groups", set.groups.length)}` }),
    );
  else {
    const ch = changesText(diff);
    setsMessage(true, ch ? t("sets.updated", { title, changes: ch }) : t("sets.same", { title }));
  }
}

// Adds (expect = null) or resyncs (expect = the set id) a set from a link; never from the browser's or the
// service worker's cache.
async function fetchSet(url, expect = null) {
  ui.sets.busy = true;
  ui.sets.msg = null;
  renderSets();
  try {
    let res;
    try {
      res = await fetch(url, { cache: "no-store" });
    } catch (e) {
      return setsMessage(false, t("sets.fetchFail", { url, why: errText(e) }));
    }
    if (!res.ok) return setsMessage(false, t("sets.fetchFail", { url, why: `HTTP ${res.status}` }));
    await receiveSet(await res.text(), { kind: "url", url }, expect);
  } finally {
    ui.sets.busy = false;
    renderSets();
  }
}

async function readSetFile(file, expect) {
  ui.sets.msg = null;
  try {
    if (file.size > SE.MAX_BYTES) return setsMessage(false, t("sets.bad"), [problemText({ code: "tooBig", mb: 5 })]);
    await receiveSet(await file.text(), { kind: "file", name: file.name }, expect);
  } catch (e) {
    setsMessage(false, t("sets.bad"), [errText(e)]);
  } finally {
    renderSets();
  }
}

// Deletes an added set; its progress too unless `keep`.
async function deleteSet(id, keep) {
  try {
    await deleteAddedSet(id);
  } catch (e) {
    return setsMessage(false, t("sets.saveFail", { why: errText(e) }));
  }
  SETS = SETS.filter((e) => e.id !== id);
  const sets = { ...S.settings.sets };
  delete sets[id];
  S.settings.sets = sets;
  if (S.settings.groupsOff) {
    const off = Object.fromEntries(Object.entries(S.settings.groupsOff).filter(([k]) => !k.startsWith(id + ":")));
    if (Object.keys(off).length) S.settings.groupsOff = off;
    else delete S.settings.groupsOff;
  }
  save("settings");
  if (!keep) {
    for (const k of Object.keys(S.learn.progress)) if (k.startsWith(id + ":")) delete S.learn.progress[k];
    if (S.learn.last?.startsWith(id + ":")) S.learn.last = null;
    save("learn");
  }
  rebuild();
  setsMessage(true, t("sets.deleted"));
}

// Backup import (format 2, with the added sets). Nothing changes unless the whole file passes the check.
async function importBackup(txt) {
  let obj;
  try {
    obj = JSON.parse(txt);
  } catch (err) {
    console.warn("import rejected:", String(err));
    return toast(t("set.import.bad"));
  }
  const problems = checkBackup(
    obj,
    SETS.filter((e) => e.builtin).map((e) => e.id),
  );
  if (problems.length) {
    console.warn("import rejected:", problems);
    return toast(t("set.import.bad"));
  }
  let note = t("set.import.ok");
  const sets = obj.sets;
  if (sets.length && !dbAvailable()) note = t("set.import.noDb");
  else if (sets.length) {
    try {
      for (const r of sets) {
        const old = setById(r.id);
        const rec = { ...r, added: old?.rec?.added ?? Date.now(), updated: Date.now() };
        await putAddedSet(rec);
        const set = SE.checkSet(r.file).set;
        if (old) Object.assign(old, { set, rec, title: set.title, problems: null });
        else SETS.push({ id: r.id, builtin: false, default: true, title: set.title, set, rec, problems: null });
      }
    } catch (e) {
      return toast(t("sets.saveFail", { why: errText(e) }));
    }
    note = t("set.import.sets", { n: sets.length });
  }
  applyBackup(obj);
  ui.welcome = false;
  try {
    await Promise.all(SETS.filter((e) => e.builtin && setOn(e) && !e.set).map(loadBuiltin));
  } catch {
    /* the set loads with the others after the first screen */
  }
  rebuild();
  toast(note);
  render(true);
}

/* ---------------- actions ---------------- */

const A = {
  go: (el) => {
    ui.wordId = el.dataset.tab === "words" && ui.tab === "words" ? null : ui.wordId;
    go(el.dataset.tab);
  },
  start: (el) => {
    startRun(el.dataset.mode);
    autoPlay();
  },
  "close-run": () => {
    ui.run = null;
    save("learn", "days");
    render(true);
  },
  next: () => {
    if (ui.run?.mode === "try") return A["close-run"](); // a one-off run ends after its one exercise
    advance();
    render(true);
    autoPlay();
  },
  "card-next": () => finish(true),
  drill: (el) => startDrill(el.dataset.topic),
  "dont-know": () => {
    const ex = ui.run?.ex;
    if (ex?.sit) sitAnswer(false);
    else if (ex) finish(false, { unknown: true });
  },
  fchoose: (el) => {
    const ex = ui.run?.ex;
    if (!ex?.sit || ui.run.fb || ex.sit.shown) return;
    ex.picked = +el.dataset.i;
    const o = ex.options[ex.picked];
    sitAnswer(o.ok, o.text);
  },
  "sit-next": () => sitNext(),
  // the article exercise (DESIGN 13): the tap is the answer
  "art-answer": (el) => {
    const ex = ui.run?.ex;
    if (!ex || ex.screen !== X.ART || ui.run.fb) return;
    ex.article = el.dataset.a;
    const j = X.judgeArticle(ex.word, ex.article);
    finish(j.ok, { given: j.given });
  },
  tap: (el) => {
    const word = el.dataset.t;
    const ids = F.lookupWord(LOOKUP, word, {
      start: el.dataset.s === "1",
      mark: el.dataset.m === "1",
      own: el.dataset.own || null,
      preferred: (id) => ENABLED.has(id),
    });
    if (!ids.length) return toast(t("peek.none", { word }));
    ui.peek = { word, ids };
    renderPeek();
  },
  "peek-close": () => closePeek(),
  choose: (el) => {
    const ex = ui.run.ex;
    if (ui.run.fb) return;
    ex.picked = +el.dataset.i;
    const o = ex.options[ex.picked];
    finish(o.ok, { given: o.text });
  },
  // level 2: a letter goes into the selected blank, the selection moves on to the next empty one
  vowel: (el) => fillVowel(el.dataset.c),
  // a filled blank is cleared and selected (one tap to change one's mind); an empty one is selected
  vblank: (el) => {
    const v = ui.run?.ex?.vowels;
    if (!v || ui.run.fb) return;
    const bi = +el.dataset.b;
    v.filled[bi] = null;
    v.sel = bi;
    render();
  },
  "check-vowels": () => checkVowels(),
  tile: (el) => {
    const tl = ui.run.ex.tiles;
    const slot = tl.used.findIndex((x, i) => x === null && tl.slots[i] === null);
    if (slot < 0 || ui.run.fb) return;
    tl.used[slot] = +el.dataset.id;
    render();
  },
  slot: (el) => {
    if (ui.run.fb) return;
    ui.run.ex.tiles.used[+el.dataset.i] = null;
    render();
  },
  "check-tiles": () => {
    const ex = ui.run.ex,
      tl = ex.tiles;
    if (ex.askArticle && !ex.article) {
      toast(t("ex.pickArticle"));
      return;
    }
    const slots = tl.chars.map((c, i) =>
      tl.slots[i] !== null ? c : tl.used[i] === null ? null : tl.tiles[tl.used[i]].ch,
    );
    const ok = X.tilesRight(slots, ex.word.w) && (!ex.askArticle || X.articleRight(ex.word, ex.article));
    finish(ok, { given: (ex.askArticle ? ex.article + " " : "") + X.spelled(slots) });
  },
  article: (el) => {
    const ex = ui.run.ex;
    if (ui.run.fb) return;
    ex.article = el.dataset.a;
    if (ex.note === t("ex.pickArticle")) ex.note = null;
    const input = $("#answer");
    if (input) renderKeepInput(input.value);
    else render();
  },
  speak: (el) => speak(el.dataset.text),
  "set-on": async (el) => {
    await switchSet(el.dataset.set, true);
    startRun("learn");
  },
  "open-sets": () => {
    ui.run = null;
    save("learn", "days");
    go("sets");
  },
  "set-add-file": () => {
    ui.sets.updateId = null;
    $("#set-file").click();
  },
  "set-update-file": (el) => {
    ui.sets.updateId = el.dataset.set;
    $("#set-file").click();
  },
  "set-resync": (el) => {
    const url = SE.presetUrl(el.dataset.set) ?? setById(el.dataset.set)?.rec?.source?.url;
    if (url) fetchSet(url, el.dataset.set);
  },
  "preset-add": (el) => {
    const url = SE.presetUrl(el.dataset.set);
    if (url) fetchSet(url, el.dataset.set);
  },
  "welcome-on": async () => {
    ui.welcome = false;
    for (const e of SETS.filter((x) => x.builtin && x.default)) await switchSet(e.id, true);
    render(true);
  },
  "welcome-close": () => {
    ui.welcome = false;
    save("settings");
    render(true);
  },
  "set-ask-delete": (el) => {
    const same = ui.sets.confirm?.kind === "delete" && ui.sets.confirm.id === el.dataset.set;
    ui.sets.confirm = same ? null : { kind: "delete", id: el.dataset.set };
    ui.sets.msg = null;
    render();
  },
  "set-delete": async (el) => {
    const c = ui.sets.confirm;
    if (c?.kind !== "delete") return;
    await deleteSet(c.id, el.dataset.keep === "1");
    renderSets();
  },
  "set-replace": async () => {
    const c = ui.sets.confirm;
    if (c?.kind !== "replace") return;
    ui.sets.confirm = null;
    await storeSet(c.set, c.file, c.source);
    renderSets();
  },
  "sets-cancel": () => {
    ui.sets.confirm = null;
    render();
  },

  "word-filter": (el) => {
    ui.words.filter = el.dataset.f;
    ui.words.limit = LIST_PAGE;
    render();
  },
  "words-more": () => {
    ui.words.limit += LIST_PAGE;
    renderWordList();
  },
  "hint-forms": () => openFormsHint(),
  hint: (el) => {
    const key = el.dataset.key;
    const open = !ui.hints.has(key);
    if (open) ui.hints.add(key);
    else ui.hints.delete(key);
    // no re-render: the typed answer and the keyboard stay as they are
    document.querySelectorAll("[data-key]").forEach((b) => {
      if (b.dataset.key === key) b.setAttribute("aria-pressed", String(open));
    });
    document.querySelectorAll("[data-tr]").forEach((p) => {
      if (p.dataset.tr === key) p.hidden = !open;
    });
  },
  "open-word": (el) => {
    ui.hints = new Set();
    ui.words.scroll = window.scrollY;
    ui.wordId = el.dataset.id;
    render(true);
  },
  "close-word": () => {
    ui.wordId = null;
    render();
    window.scrollTo(0, ui.words.scroll || 0);
  },
  know: (el) => {
    markWordLearned(el.dataset.id);
    render();
  },
  "swipe-know": (el) => swipeAct(el.closest("li"), "know", false),
  "swipe-reset": (el) => swipeAct(el.closest("li"), "reset", false),
  "know-now": () => {
    const r = ui.run;
    if (!r?.ex || r.fb) return;
    markWordLearned(r.ex.id);
    advance();
    render(true);
    autoPlay();
  },
  "undo-known": () => {
    const u = ui.undo;
    if (u?.kind !== "known") return;
    // the word that took its place goes again, unless it is the exercise on the screen
    E.undoWord(S.learn, u.id, u.prev, u.added, ui.run?.ex?.id === u.added);
    if (u.counted) ST.countMarked(S.days, u.day, -1);
    save("learn", "days");
    ui.undo = null;
    hideToast();
    if (ui.run?.done) advance();
    const input = $("#answer");
    if (input) renderKeepInput(input.value);
    else refreshView();
  },
  relearn: (el) => {
    relearnWord(el.dataset.id);
    render();
  },
  "undo-reset": () => {
    const u = ui.undo;
    if (u?.kind !== "reset") return;
    E.restoreWord(S.learn, u.id, u.saved);
    save("learn");
    ui.undo = null;
    hideToast();
    refreshView();
  },
  cal: (el) => {
    ui.calSel = el.dataset.day;
    const sc = $("#cal-scroll");
    const left = sc ? sc.scrollLeft : 0;
    render();
    const sc2 = $("#cal-scroll");
    if (sc2) sc2.scrollLeft = left;
  },

  "set-lang": (el) => {
    S.settings.lang = el.dataset.v;
    save("settings");
    render();
  },
  "set-theme": (el) => {
    S.settings.theme = el.dataset.v;
    save("settings");
    render();
  },
  "set-retention": (el) => {
    S.settings.retention = +el.dataset.v;
    save("settings");
    render();
  },
  "ask-reset": () => {
    ui.confirm = ui.confirm === "reset" ? null : "reset";
    render();
  },
  "confirm-cancel": () => {
    ui.confirm = null;
    render();
  },
  "reset-do": () => {
    resetProgress();
    ui.confirm = null;
    toast(t("reset.toast"));
    render();
  },
  export: async () => {
    const name = `deu-trainer-${today()}.json`;
    const blob = new Blob([JSON.stringify(exportData(addedRecords(), new Date()))], { type: "application/json" });
    const file = new File([blob], name, { type: "application/json" });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title: name });
        return;
      } catch (e) {
        if (e.name === "AbortError") return;
      }
    }
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.append(a);
    a.click();
    setTimeout(() => {
      URL.revokeObjectURL(a.href);
      a.remove();
    }, 1500);
  },
  import: () => $("#import-file").click(),
  "update-reload": () => {
    const w = swReg && swReg.waiting;
    if (w) w.postMessage("skipWaiting");
    else location.reload();
  },

  "debug-level": (el) => {
    E.placeAt(S.learn, el.dataset.id, +el.dataset.s);
    save("learn");
    toast(`${el.dataset.id} → ${t("level.badge", { n: E.levelOf(trackOf(el.dataset.id), +el.dataset.s).label })}`);
    render();
  },
  "debug-try": (el) => startOne(el.dataset.id, el.dataset.ex),
  "debug-day": () => debugApi.shiftDays(1),
  "debug-rest": () => debugApi.restAll(),
  "debug-history": () => debugApi.fakeHistory(),
};

document.addEventListener("click", (e) => {
  const el = e.target.closest("[data-act]");
  if (!el || el.disabled || el.getAttribute("aria-disabled") === "true") return;
  const fn = A[el.dataset.act];
  if (fn) fn(el, e);
});

document.addEventListener("submit", (e) => {
  if (e.target.dataset.form === "typed") {
    e.preventDefault();
    submitTyped();
  } else if (e.target.dataset.form === "slot") {
    e.preventDefault();
    submitSlot();
  } else if (e.target.dataset.form === "gaps") {
    e.preventDefault();
    submitGaps();
  } else if (e.target.dataset.form === "set-link") {
    e.preventDefault();
    const typed = $("#set-link")?.value ?? "";
    ui.sets.link = typed;
    const url = SE.resolveSetUrl(typed, document.baseURI);
    if (!url) {
      setsMessage(false, t("sets.badLink"));
      renderSets();
    } else
      fetchSet(url).then(() => {
        if (ui.sets.msg?.ok) ui.sets.link = "";
        renderSets();
      });
  }
});

document.addEventListener("change", (e) => {
  const el = e.target;
  if (el.dataset.set) {
    switchSet(el.dataset.set, el.checked).then(() => renderSets());
  } else if (el.dataset.group) {
    switchGroup(el.dataset.group, el.checked);
    renderSets();
  } else if (el.id === "set-articles") {
    S.settings.articles = el.checked;
    save("settings");
  } else if (el.id === "set-autoplay") {
    S.settings.autoplay = el.checked;
    save("settings");
  } else if (el.id === "set-file" && el.files[0]) {
    const file = el.files[0];
    el.value = "";
    readSetFile(file, ui.sets.updateId || null);
  } else if (el.id === "import-file" && el.files[0]) {
    const file = el.files[0];
    el.value = "";
    file.text().then(importBackup);
  }
});

// A gap of a sentence grows with what is typed into it (its first width tells nothing about the answer).
function growGap(el) {
  if (el.classList.contains("answer")) return; // the one field of a word without sentences is full width
  el.style.width = el.value.length > 4 ? `calc(${el.value.length + 1.5}ch + 8px)` : "";
}

let searchTimer = null;
document.addEventListener("input", (e) => {
  if (e.target.classList?.contains("gap-in")) growGap(e.target);
  if (e.target.id === "set-link") ui.sets.link = e.target.value;
  if (e.target.id !== "word-search") return;
  ui.words.term = e.target.value;
  ui.words.limit = LIST_PAGE;
  clearTimeout(searchTimer);
  searchTimer = setTimeout(renderWordList, 150);
});

// Keyboard: Enter goes on from the feedback sheet and the card; 1/2 pick an option (1–6 a form); Escape closes
// the card of a tapped word.
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && ui.peek) return closePeek();
  const r = ui.run;
  if (!r || e.metaKey || e.ctrlKey || e.altKey || ui.peek) return;
  if (e.key === "Enter" && r.ex?.sit?.shown && !r.fb && !e.target.matches("button, input")) {
    e.preventDefault();
    sitNext();
  } else if (r.ex?.screen === "2" && !r.fb && !e.target.matches("input")) {
    // level 2: letter keys fill, Backspace clears the blank before, Enter checks
    const key = e.key.toLowerCase();
    if (r.ex.vowels.options.includes(key)) fillVowel(key);
    else if (e.key === "Backspace") clearVowel();
    else if (e.key === "Enter" && !e.target.matches("button")) checkVowels();
    else return;
    e.preventDefault();
  } else if (/^[1-9]$/.test(e.key) && r.ex?.screen === "fc" && !r.fb && !e.target.matches("input")) {
    $(`[data-act="fchoose"][data-i="${+e.key - 1}"]`)?.click();
  } else if (e.key === "Enter" && r.fb && !e.target.matches("button")) {
    e.preventDefault();
    A.next();
  } else if (e.key === "Enter" && r.ex?.screen === "0" && !e.target.matches("button, input")) {
    e.preventDefault();
    finish(true);
  } else if (/^[12]$/.test(e.key) && r.ex?.screen === "1" && !r.fb && !e.target.matches("input")) {
    $(`[data-act="choose"][data-i="${+e.key - 1}"]`)?.click();
  } else if (/^[123]$/.test(e.key) && r.ex?.screen === X.ART && !r.fb && !e.target.matches("input")) {
    $(`[data-act="art-answer"][data-a="${X.ARTICLES[+e.key - 1]}"]`)?.click(); // der / die / das
  }
});

window.addEventListener("hashchange", route);

/* ---------------- debug (?debug) ---------------- */

const debugApi = {
  state: S,
  words: () => WORDS,
  conj: (id) => BY_ID.get(id)?.conj ?? null,
  peek: () => ui.peek,
  lookup: (word, opts = {}) => F.lookupWord(LOOKUP, word, { preferred: (id) => ENABLED.has(id), ...opts }),
  examples: () => EXAMPLES,
  current: () => ui.run && ui.run.ex,
  today: () => today(),
  setLevel(id, s, p = 0) {
    E.placeAt(S.learn, id, s);
    S.learn.progress[id].p = p;
    save("learn");
    if (!ui.run) render();
  },
  // The word comes next, its state otherwise as it is (mistakes, right answers): a sitting or level 5 again. The
  // word shown last is forgotten, so the rule "never the word just shown" does not hold it back.
  again(id) {
    const e = S.learn.progress[id];
    e.at = Math.min(0, ...Object.values(S.learn.progress).map((x) => x.at)) - 1;
    S.learn.last = null;
    save("learn");
    if (!ui.run) render();
  },
  // the update checks made on returning to the foreground; `back` (ms) moves the last one into the past
  updateChecks: (back = 0) => {
    lastUpdateCheck -= back;
    return updateChecks;
  },
  exportData: () => exportData(addedRecords(), new Date()),
  sets: () =>
    SETS.map((e) => ({
      id: e.id,
      builtin: e.builtin,
      loaded: !!e.set,
      on: setOn(e),
      problems: e.problems,
      source: e.rec?.source ?? null,
    })),
  order: () => ORDER,
  allLoaded: () => allLoaded,
  byId: (id) => BY_ID.get(id) ?? null,
  shiftDays(n) {
    shiftDays += n;
    try {
      localStorage.setItem(SHIFT_KEY, String(shiftDays));
    } catch {
      /* ignore */
    }
    render();
  },
  // Every enabled word learned today without a wrong answer and resting until tomorrow, with the memory state of
  // such a word (DESIGN 14.3, engine.learnFirst): the next start is "done".
  restAll() {
    const tomorrow = E.addDays(today(), 1);
    for (const id of ORDER) {
      const e = { ...E.fresh(0), s: E.reviewOf(trackOf(id)), iv: 1, due: tomorrow, n: 7, t: now() };
      S.learn.progress[id] = E.learnFirst(e, today());
    }
    save("learn");
    render();
  },
  // Six months of plausible days for the statistics page.
  translations: () => EXAMPLES_RU,
  setTranslations: (data) => setTranslations(data),
  fakeHistory() {
    const rng = E.seeded(7);
    const td = today();
    for (let i = 1; i < 182; i++) {
      if (rng() < 0.3) continue;
      const ex = E.randInt(rng, 5, 220);
      const learned = Math.floor((ex / 12) * rng());
      S.days[E.addDays(td, -i)] = {
        ms: ex * E.randInt(rng, 5000, 12000),
        ex,
        ok: Math.round(ex * (0.7 + 0.3 * rng())),
        new: Math.floor(ex / 10),
        learned,
        reviewed: rng() < 0.3 ? 0 : E.randInt(rng, 0, 25),
      };
    }
    save("days");
    render();
  },
};
if (DEBUG) window.da1 = debugApi;

// The on-screen keyboard must not hide what is typed into: when it opens (the visual viewport shrinks) or a field
// gets the focus, the field is scrolled up just into the visible part, so as much as possible of the sentence and
// the prompt above it stays in view (the typing screens keep them above the field).
function keepFieldVisible() {
  const el = document.activeElement;
  const vv = window.visualViewport;
  if (!vv || !el?.matches?.("#view input[type=text]")) return;
  const over = el.getBoundingClientRect().bottom - vv.offsetTop - (vv.height - 12);
  if (over > 0) window.scrollBy(0, over);
}
window.visualViewport?.addEventListener("resize", () => setTimeout(keepFieldVisible, 50));
document.addEventListener("focusin", () => setTimeout(keepFieldVisible, 300));

/* ---------------- service worker ---------------- */

function showUpdate() {
  const el = $("#update");
  el.innerHTML = `<span>${esc(t("update.text"))}</span><button type="button" class="btn small primary" data-act="update-reload">${esc(t("update.reload"))}</button>`;
  el.hidden = false;
}

function registerSW() {
  if (!("serviceWorker" in navigator)) return;
  // The first service worker only takes over a page that is already up to date (clients.claim()), so
  // just a change of an existing controller, i.e. an update, possibly accepted in another tab, reloads.
  let hadController = !!navigator.serviceWorker.controller;
  let reloading = false;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (!hadController) hadController = true;
    else if (!reloading) {
      reloading = true;
      location.reload();
    }
  });
  navigator.serviceWorker
    .register("sw.js")
    .then((reg) => {
      swReg = reg;
      if (reg.waiting && navigator.serviceWorker.controller) showUpdate();
      reg.addEventListener("updatefound", () => {
        const w = reg.installing;
        w &&
          w.addEventListener("statechange", () => {
            if (w.state === "installed" && navigator.serviceWorker.controller) showUpdate();
          });
      });
    })
    .catch(() => {});
}

// The browser looks for a new service worker when the page loads; an installed app may stay open for days. So
// the app also asks when it comes back to the foreground, at most once per UPDATE_EVERY; a new version shows the
// banner above. This is also how a new version of the built-in sets arrives (they belong to the build).
const UPDATE_EVERY = 60 * 60 * 1000;
let lastUpdateCheck = Date.now();
let updateChecks = 0;
function checkForUpdate(now = Date.now()) {
  if (!swReg || now - lastUpdateCheck < UPDATE_EVERY) return;
  lastUpdateCheck = now;
  updateChecks++;
  swReg.update().catch(() => {});
}
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") checkForUpdate();
});

/* ---------------- translations of the example sentences (debug) ---------------- */

// Replaces the translations of the example sentences (the e2e test uses made-up ones), keeping what was typed.
function setTranslations(data) {
  EXAMPLES_RU = data;
  if (!((ui.run && ui.run.ex) || (ui.tab === "words" && ui.wordId))) return;
  const input = $("#answer");
  const value = input ? input.value : null,
    focused = input && document.activeElement === input,
    y = window.scrollY;
  render();
  const again = $("#answer");
  if (again && value !== null) {
    again.value = value;
    if (focused) again.focus({ preventScroll: true });
  }
  window.scrollTo(0, y);
}

/* ---------------- boot ---------------- */

async function boot() {
  applyLang();
  applyTheme();
  $("#view").innerHTML = `<p class="loading">${esc(t("loading"))}</p>`;
  const failed = () => ($("#view").innerHTML = `<p class="empty">${esc(t("error.load"))}</p>`);
  let index, added;
  try {
    [index, added] = await Promise.all([loadJSON("data/sets/index.json"), loadAddedSets()]);
  } catch {
    return failed();
  }
  SETS = index.map((e) => ({
    id: e.id,
    builtin: true,
    default: !!e.default,
    title: e.title,
    count: e.count,
    file: e.file,
    set: null,
  }));
  for (const rec of added) {
    if (setById(rec.id)) continue; // a built-in set with the same id wins
    const res = SE.checkSet(rec.file);
    const title = res.set?.title ?? rec.file?.title ?? rec.id;
    SETS.push({
      id: rec.id,
      builtin: false,
      default: true,
      title,
      set: res.set,
      rec,
      problems: res.set ? null : res.problems,
    });
  }
  // First start (DESIGN 10.6): no set is on until the learner switches the default set on in the window. The
  // choice is stored only when the window is answered, so a device that leaves the app first gets it again.
  const defaults = SETS.filter((e) => e.builtin && e.default).map((e) => e.id);
  if (defaults.length && isFirstStart(defaults)) {
    for (const id of defaults) S.settings.sets = { ...S.settings.sets, [id]: false };
    ui.welcome = true;
  }
  // The enabled built-in sets load now, the others after the first screen.
  try {
    await Promise.all(SETS.filter((e) => e.builtin && setOn(e)).map(loadBuiltin));
  } catch {
    return failed();
  }
  rebuild();
  if ("speechSynthesis" in window) {
    findVoice();
    speechSynthesis.addEventListener?.("voiceschanged", () => {
      const had = !!germanVoice;
      findVoice();
      if (had !== !!germanVoice) render();
    });
  }
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  route();
  registerSW();
  if (!allLoaded)
    setTimeout(() => {
      loadAllBuiltins()
        .catch(() => {})
        .finally(() => {
          allLoaded = true;
          rebuild();
          if (!ui.run && ui.tab === "sets") renderSets();
        });
    }, 300);
}

boot();
