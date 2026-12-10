// The word list, the word's card and the swipe's action (src/app/words.ts), the card of a word tapped in an example
// (src/app/peek.ts), and "Learn again" with its undo (marks.ts). Each test names the app.js function it mirrors in
// brackets; the expected values come from those functions and DESIGN (7 "Слова" and "Swiping a word", 11.4).
// Usage: node --import ./tools/ts-register.mjs --test tools/app/words.test.ts   (or `make test`)
import assert from "node:assert/strict";
import test from "node:test";
import type { PeekView } from "../../src/app/peek.ts";
import { PEEK_MAX } from "../../src/app/peek.ts";
import { LIST_PAGE } from "../../src/app/words.ts";
import type { WordCard, WordsView } from "../../src/app/words.ts";
import * as E from "../../src/domain/engine.ts";
import type { Word, WordState } from "../../src/domain/types.ts";
import { ago, formsSet, memory, sample, TODAY, word } from "../test-helpers.ts";
import type { SetFileJson } from "../test-helpers.ts";
import { TOAST_ACTION_MS } from "../../src/app/shell.ts";
import { harness, settle } from "./harness.ts";
import type { H } from "./harness.ts";

const WOHNUNG = "kurs-herbst:wohnung"; // a noun of the first of two groups, two sentences, the first translated
const VERMIETER = "kurs-herbst:Vermieter";
const MIETEN = "kurs-herbst:mieten";
const SEIN = "verben-test:sein"; // a verb with every person irregular, in a set of one group
const ARBEITEN = "verben-test:arbeiten"; // a verb whose every form is regular
const BOTH = { "da1:v2:settings": '{"sets":{"kurs-herbst":true,"verben-test":true}}' };

const view = (h: H): WordsView => h.value(h.app.words.state);
const card = (h: H): WordCard => view(h).card!;
const rowIds = (h: H): string[] => view(h).rows.map((r) => r.word.id);
const toast = (h: H): unknown => h.value(h.app.shell.state).toast;
const peek = (h: H): PeekView | null => h.value(h.app.peek.state);
const learned = (due = E.addDays(TODAY, 2)): WordState => word(5, { iv: 3, due, ...memory(ago(3)) });
const mastered = (): WordState => word(5, { iv: 30, due: E.addDays(TODAY, 20), ...memory(ago(30)) });
// What a command must leave as it is when its button is not there (Decision 10).
const same = (h: H, fn: () => unknown): void => {
  const before = JSON.stringify([h.S, h.writes, view(h), h.value(h.app.shell.state), peek(h)]);
  void fn();
  assert.equal(JSON.stringify([h.S, h.writes, view(h), h.value(h.app.shell.state), peek(h)]), before);
};

// A set of 650 numbered words and two with an umlaut, in that order.
function big(): SetFileJson {
  const words: SetFileJson["words"] = Array.from({ length: 650 }, (_, i) => ({
    id: `w${i}`,
    w: `Wort${i}`,
    ru: `слово ${i}`,
    pos: "noun",
    a: ["das"],
  }));
  words.push({ id: "maedchen", w: "Mädchen", ru: "девочка", pos: "noun", a: ["das"] });
  words.push({ id: "baer", w: "Bär", ru: "медведь", pos: "noun", a: ["der"] });
  return { format: 1, id: "gross", title: "Groß", words };
}

test("the list: the enabled words in order, by state, searched in German without umlauts or in the gloss, 300 at a time (renderWordList, wordMatches)", async () => {
  assert.equal(LIST_PAGE, 300);
  const h = await harness({ storage: BOTH });
  h.app.shell.route("#words");
  const order = h.app.debug!.order();
  const v = view(h);
  assert.deepEqual(
    { filter: v.filter, term: v.term, hits: v.hits, total: v.total, more: v.more, card: v.card },
    { filter: "all", term: "", hits: 19, total: 19, more: false, card: null },
  );
  assert.deepEqual(rowIds(h), order);

  // German, folded and in any case; the gloss in any case; the term trimmed
  for (const term of ["wohnung", "WOHNUNG", " Wohn ", "квартира", "КВАРТИРА"]) {
    h.app.words.search(term);
    assert.deepEqual(rowIds(h), [WOHNUNG], term);
    assert.equal(view(h).term, term);
    assert.equal(view(h).hits, 1);
    assert.equal(view(h).total, 19);
  }
  h.app.words.search("kuendigen"); // ü spelled out
  assert.deepEqual(rowIds(h), ["kurs-herbst:kündigen"]);
  h.app.words.search("zurückfahren");
  assert.deepEqual(rowIds(h), ["verben-test:zurückfahren"]);
  h.app.words.search("nichts davon");
  assert.deepEqual([view(h).hits, view(h).rows, view(h).total], [0, [], 19]);

  // by state: learning is a word in the queue never learned (iv 0) with progress; learned is iv >= 1, also a
  // learned word back in learning
  h.S.learn.progress[WOHNUNG] = word(2);
  h.S.learn.progress[VERMIETER] = learned();
  h.S.learn.progress[MIETEN] = word(3, { iv: 2, due: null, ...memory(ago(5)) });
  h.app.words.search("");
  h.app.words.filter("learning");
  assert.deepEqual(rowIds(h), [WOHNUNG]);
  h.app.words.filter("learned");
  assert.deepEqual(
    rowIds(h),
    order.filter((id) => id === VERMIETER || id === MIETEN),
  );
  h.app.words.filter("new");
  assert.deepEqual(
    rowIds(h),
    order.filter((id) => ![WOHNUNG, VERMIETER, MIETEN].includes(id)),
  );
  assert.equal(view(h).filter, "new");
  h.app.words.search("miet"); // the search within the filter
  assert.deepEqual(rowIds(h), []);
  h.app.words.filter("learned");
  assert.deepEqual(
    rowIds(h),
    order.filter((id) => id === VERMIETER || id === MIETEN),
  );
  // a row: the word, its dots, and whether it has progress (the swipe to the right)
  assert.deepEqual(
    view(h).rows,
    rowIds(h).map((id) => ({ word: h.app.debug!.byId(id), dots: { filled: 6, done: true }, reset: true })),
  );
  h.app.words.filter("all");
  h.app.words.search("");
  assert.equal(view(h).rows.find((r) => r.word.id === "kurs-herbst:arbeit")!.reset, false);

  // the total is the order's length: words of a set that is off are not listed
  const k = await harness();
  k.timers.advance(300);
  await settle();
  assert.ok(k.app.debug!.allLoaded());
  k.app.shell.route("#words");
  assert.deepEqual([view(k).hits, view(k).total], [7, 7]);
  assert.deepEqual(rowIds(k), k.app.debug!.order());

  // 300 at a time; a search or a filter starts again at 300
  const g = await harness({
    storage: { "da1:v2:settings": '{"sets":{"gross":true}}' },
    builtins: [{ file: big(), default: true }],
  });
  g.app.shell.route("#words");
  assert.deepEqual([view(g).total, view(g).hits, view(g).rows.length, view(g).more], [652, 652, 300, true]);
  assert.deepEqual(rowIds(g), g.app.debug!.order().slice(0, 300));
  g.app.words.more();
  assert.deepEqual([view(g).rows.length, view(g).more], [600, true]);
  g.app.words.more();
  assert.deepEqual([view(g).rows.length, view(g).more], [652, false]);
  same(g, () => g.app.words.more()); // no "more" button
  g.app.words.search("ae"); // a fold: "ae" is ä
  assert.deepEqual(rowIds(g), ["gross:maedchen", "gross:baer"]);
  g.app.words.search("bär");
  assert.deepEqual(rowIds(g), ["gross:baer"]);
  g.app.words.search("");
  assert.deepEqual([view(g).rows.length, view(g).more], [300, true]);
  g.app.words.more();
  g.app.words.filter("all");
  assert.equal(view(g).rows.length, 300);
  g.app.words.more();
  g.app.words.filter("new");
  assert.equal(view(g).rows.length, 300);

  // the controls are on the list only: another tab, or the word's card
  g.app.shell.route("#learn");
  same(g, () => g.app.words.search("Wort1"));
  same(g, () => g.app.words.filter("learned"));
  same(g, () => g.app.words.more());
  g.app.shell.route("#words");
  g.app.words.open("gross:w0");
  same(g, () => g.app.words.search("Wort1"));
  same(g, () => g.app.words.filter("learned"));
  same(g, () => g.app.words.more());
});

test("a word's card: dots, status, set and group, examples with their translations; ?debug: the level buttons and the article try for a noun (viewWordCard)", async () => {
  const h = await harness({ storage: BOTH });
  h.app.shell.route("#words");
  h.app.run.hint("kurs-herbst:arbeit:0"); // a translation left open elsewhere
  h.app.words.open(WOHNUNG);
  const w = h.app.debug!.byId(WOHNUNG)!;
  assert.deepEqual(card(h), {
    word: w,
    past: null,
    dots: { filled: 0, done: false },
    status: { kind: "new" },
    set: { id: "kurs-herbst", title: sample().title },
    group: { id: "woche-01", title: "Woche 1: Wohnen", order: 1 }, // the set has two groups
    examples: [
      { text: "Die [[Wohnung]] ist groß.", idx: 0, ru: "Квартира большая." },
      { text: "Ich suche eine [[Wohnung]].", idx: 1, ru: null },
    ],
    relearn: false,
    debug: { steps: ["0", "1", "2", "3", "4", "5"].map((label, s) => ({ s, label })), tryArt: true },
    hints: new Set(), // open closes the hints
  });
  // a translation opened on the card
  h.app.run.hint(`${WOHNUNG}:0`);
  assert.deepEqual(card(h).hints, new Set([`${WOHNUNG}:0`]));
  // the list stays as it was under the card
  assert.equal(view(h).rows.length, 19);

  // a verb of a set with one group: no group; its levels with the optional ones; no article try
  h.app.words.close();
  assert.equal(view(h).card, null);
  h.S.learn.progress[SEIN] = word(2);
  h.app.words.open(SEIN);
  const c = card(h);
  assert.equal(c.word.id, SEIN);
  assert.deepEqual(c.set, { id: "verben-test", title: formsSet().title });
  assert.equal(c.group, null);
  assert.equal(c.relearn, true);
  assert.equal(c.examples.length, 7);
  assert.deepEqual(c.examples[1], { text: "[[Bist]] du zu Hause?", idx: 1, ru: "Ты дома?" });
  assert.deepEqual(c.debug, {
    steps: ["0", "1", "2", "3", "4", "1a", "4a", "5"].map((label, s) => ({ s, label })),
    tryArt: false,
  });
  h.app.words.close();
  h.app.words.open(ARBEITEN);
  assert.deepEqual(
    card(h).debug!.steps,
    [0, 1, 2, 3, 4, 7].map((s) => ({ s, label: s === 7 ? "5" : String(s) })),
  );
  h.app.words.close();
  h.app.words.open("kurs-herbst:kündigen"); // a word without examples
  assert.deepEqual(card(h).examples, []);

  // without ?debug: no debug sections
  const n = await harness({ debug: false });
  n.app.shell.route("#words");
  n.app.words.open(WOHNUNG);
  assert.equal(card(n).debug, null);

  // open is a row of the list shown; close is the card's back button
  const k = await harness();
  k.app.shell.route("#words");
  k.app.words.search("arbeit");
  same(k, () => k.app.words.open(WOHNUNG)); // filtered out
  same(k, () => k.app.words.open("kurs-herbst:nope"));
  same(k, () => k.app.words.close());
  k.app.shell.route("#learn");
  same(k, () => k.app.words.open("kurs-herbst:arbeit"));
  k.app.shell.route("#words");
  k.app.words.open("kurs-herbst:arbeit");
  assert.equal(card(k).word.id, "kurs-herbst:arbeit");
  same(k, () => k.app.words.open("kurs-herbst:arbeit")); // the card is open: no list
  k.startOne("kurs-herbst:arbeit", "art"); // ?debug: the article try over the card
  same(k, () => k.app.words.close());
  k.app.run.close();
  k.app.words.close();
  assert.equal(view(k).card, null);
  assert.equal(view(k).term, "arbeit"); // the list keeps its search
});

test("the status: new, resting with its day (mastered or learned), learning at a level, learned and back in learning (statusText)", async () => {
  const h = await harness({ storage: BOTH });
  h.app.shell.route("#words");
  const status = (id: string, e: WordState | undefined): WordCard["status"] => {
    if (e) h.S.learn.progress[id] = e;
    else delete h.S.learn.progress[id];
    h.app.words.open(id);
    const s = card(h).status;
    h.app.words.close();
    return s;
  };
  assert.deepEqual(status(WOHNUNG, undefined), { kind: "new" });
  assert.deepEqual(status(WOHNUNG, mastered()), { kind: "resting", mastered: true, due: E.addDays(TODAY, 20) });
  assert.deepEqual(status(WOHNUNG, learned()), { kind: "resting", mastered: false, due: E.addDays(TODAY, 2) });
  assert.deepEqual(status(WOHNUNG, word(0)), { kind: "learning", level: "0", learned: false });
  assert.deepEqual(status(WOHNUNG, word(4)), { kind: "learning", level: "4", learned: false });
  assert.deepEqual(status(WOHNUNG, word(5)), { kind: "learning", level: "5", learned: false });
  // its day has come (due today): no longer resting
  assert.deepEqual(status(WOHNUNG, learned(TODAY)), { kind: "learning", level: "5", learned: true });
  // learned, back in the queue at the review stage; dropped below it: learning again
  assert.deepEqual(status(WOHNUNG, word(5, { iv: 3, due: null, ...memory(ago(3)) })), {
    kind: "learning",
    level: "5",
    learned: true,
  });
  assert.deepEqual(status(WOHNUNG, word(4, { iv: 3, due: null, ...memory(ago(3)) })), {
    kind: "learning",
    level: "4",
    learned: false,
  });
  // a verb: its optional levels, its review stage at step 7
  assert.deepEqual(status(SEIN, word(5)), { kind: "learning", level: "1a", learned: false });
  assert.deepEqual(status(SEIN, word(6)), { kind: "learning", level: "4a", learned: false });
  assert.deepEqual(status(SEIN, word(7, { iv: 3, due: null, ...memory(ago(3)) })), {
    kind: "learning",
    level: "5",
    learned: true,
  });
  assert.deepEqual(status(SEIN, word(6, { iv: 3, due: null, ...memory(ago(3)) })), {
    kind: "learning",
    level: "4a",
    learned: false,
  });
  assert.deepEqual(status(ARBEITEN, word(7)), { kind: "learning", level: "5", learned: false });
});

test("the dots: none for a new word, all for a learned one, else the level's bucket (dotsHTML)", async () => {
  const h = await harness({ storage: BOTH });
  h.app.shell.route("#words");
  const dots = (id: string, e: WordState | undefined): unknown => {
    if (e) h.S.learn.progress[id] = e;
    else delete h.S.learn.progress[id];
    const row = view(h).rows.find((r) => r.word.id === id)!.dots;
    h.app.words.open(id);
    assert.deepEqual(card(h).dots, row); // the card shows the row's dots
    h.app.words.close();
    return row;
  };
  assert.deepEqual(dots(WOHNUNG, undefined), { filled: 0, done: false });
  assert.deepEqual(dots(WOHNUNG, word(0)), { filled: 0, done: false });
  assert.deepEqual(dots(WOHNUNG, word(3)), { filled: 3, done: false });
  assert.deepEqual(dots(WOHNUNG, word(5)), { filled: 5, done: false });
  assert.deepEqual(dots(WOHNUNG, learned()), { filled: 6, done: true });
  // learned and back in learning low down: still all
  assert.deepEqual(dots(WOHNUNG, word(2, { iv: 3, due: null, ...memory(ago(3)) })), { filled: 6, done: true });
  // a verb at 1a or 4a counts as 4; at its review stage 5
  assert.deepEqual(dots(SEIN, word(5)), { filled: 4, done: false });
  assert.deepEqual(dots(SEIN, word(6)), { filled: 4, done: false });
  assert.deepEqual(dots(SEIN, word(7)), { filled: 5, done: false });
  assert.deepEqual(dots(ARBEITEN, word(7)), { filled: 5, done: false });
});

test('"I know this" and "Learn again" on the card, each with an undo (know, relearn, undo-known, undo-reset)', async () => {
  const h = await harness();
  h.app.shell.route("#words");
  h.app.words.open(WOHNUNG);
  // "Learn again" is there only with progress
  same(h, () => h.app.words.relearn(WOHNUNG));
  // the card's buttons act on the card's word only
  same(h, () => h.app.words.markKnown(VERMIETER));

  // "I know this" (markWordLearned): learned at once, counted, saved; the toast with its undo
  const before = structuredClone(h.S.learn);
  h.writes.length = 0;
  h.app.words.markKnown(WOHNUNG);
  const e = h.S.learn.progress[WOHNUNG]!;
  assert.ok(e.iv >= 1 && e.due! > TODAY);
  assert.equal(h.S.days[TODAY]!.learned, 1);
  assert.equal(h.S.days[TODAY]!.new, 1, "never answered: a new word today (DESIGN 21)");
  assert.deepEqual(h.writes, ["da1:v2:learn", "da1:v2:days"]);
  assert.equal(h.kv.get("da1:v2:learn"), JSON.stringify(h.S.learn));
  assert.deepEqual(toast(h), { code: "known.toast", word: "die Wohnung", days: e.iv, undo: "known" });
  assert.deepEqual(card(h).status, { kind: "resting", mastered: false, due: e.due });
  assert.deepEqual(card(h).dots, { filled: 6, done: true });
  assert.equal(card(h).relearn, true);
  // undo-known: the word as it was, the count back, saved, the toast gone
  same(h, () => h.app.words.undoReset()); // not the undo on offer
  h.writes.length = 0;
  h.app.words.undoKnown();
  assert.deepEqual(h.S.learn, before);
  assert.deepEqual([h.S.days[TODAY]!.learned, h.S.days[TODAY]!.new], [0, 0]);
  assert.deepEqual(h.writes, ["da1:v2:learn", "da1:v2:days"]);
  assert.equal(h.kv.get("da1:v2:learn"), JSON.stringify(h.S.learn));
  assert.equal(toast(h), null);
  assert.equal(card(h).relearn, false);
  same(h, () => h.app.words.undoKnown()); // once

  // "Learn again" (relearnWord): the word is new; only learn is saved; the toast with its undo
  const prev = word(3, { n: 6, w: 1 });
  h.S.learn.progress[WOHNUNG] = prev;
  h.S.learn.last = WOHNUNG;
  h.writes.length = 0;
  h.app.words.relearn(WOHNUNG);
  assert.equal(h.S.learn.progress[WOHNUNG], undefined);
  assert.equal(h.S.learn.last, null);
  assert.deepEqual(h.writes, ["da1:v2:learn"]);
  assert.equal(h.kv.get("da1:v2:learn"), JSON.stringify(h.S.learn));
  assert.deepEqual(toast(h), { code: "card.reset.toast", word: "die Wohnung", undo: "reset" });
  assert.deepEqual(card(h).status, { kind: "new" });
  assert.equal(card(h).relearn, false);
  // undo-reset (restoreWord): the state exactly as it was, and the word shown last again
  same(h, () => h.app.words.undoKnown()); // not the undo on offer
  h.writes.length = 0;
  h.app.words.undoReset();
  assert.deepEqual(h.S.learn.progress[WOHNUNG], prev);
  assert.equal(h.S.learn.last, WOHNUNG);
  assert.deepEqual(h.writes, ["da1:v2:learn"]);
  assert.equal(h.kv.get("da1:v2:learn"), JSON.stringify(h.S.learn));
  assert.equal(toast(h), null);
  assert.equal(card(h).relearn, true);
  same(h, () => h.app.words.undoReset()); // once

  // another word shown since the reset stays the word shown last
  h.app.words.relearn(WOHNUNG);
  h.S.learn.last = VERMIETER;
  h.app.words.undoReset();
  assert.deepEqual(h.S.learn.progress[WOHNUNG], prev);
  assert.equal(h.S.learn.last, VERMIETER);

  // the undo's button stays in the toast when it hides after TOAST_ACTION_MS (hideToast keeps the toast's markup),
  // where the keyboard still reaches it: it acts after the toast's end, also on another screen, until another toast
  // replaces it
  h.app.words.markKnown(WOHNUNG);
  h.timers.advance(TOAST_ACTION_MS);
  assert.equal(toast(h), null);
  same(h, () => h.app.words.undoReset()); // not the undo on offer
  h.app.words.undoKnown();
  assert.deepEqual(h.S.learn.progress[WOHNUNG], prev);
  same(h, () => h.app.words.undoKnown()); // once
  h.app.words.markKnown(WOHNUNG);
  h.timers.advance(TOAST_ACTION_MS);
  h.app.shell.route("#stats");
  h.app.run.undoKnown();
  assert.deepEqual(h.S.learn.progress[WOHNUNG], prev);
  h.app.shell.route("#words"); // the card is still open
  h.app.words.relearn(WOHNUNG);
  h.timers.advance(TOAST_ACTION_MS);
  assert.equal(toast(h), null);
  h.app.shell.route("#settings");
  h.app.words.undoReset();
  assert.deepEqual(h.S.learn.progress[WOHNUNG], prev);
  h.app.shell.route("#words");
  h.app.words.markKnown(WOHNUNG);
  h.app.words.relearn(WOHNUNG); // the "reset" toast replaces the "known" one
  same(h, () => h.app.words.undoKnown());
  h.app.words.undoReset();
  assert.ok(E.isLearned(h.S.learn.progress[WOHNUNG])); // the undo of "I know this" did not act
  h.app.words.markKnown(WOHNUNG);
  h.app.peek.open("Nichts", { start: false, mark: false, own: null }); // a toast without a button replaces it
  same(h, () => h.app.words.undoKnown());

  // no card on the screen: no buttons
  h.app.words.close();
  same(h, () => h.app.words.markKnown(WOHNUNG));
  same(h, () => h.app.words.relearn(WOHNUNG));
});

test("a swipe: left marks learned, right relearns only a word with progress (swipeAct)", async () => {
  const h = await harness();
  h.app.shell.route("#words");
  h.app.words.filter("new");
  h.app.words.search("n"); // the list keeps its search and filter
  assert.ok(rowIds(h).includes(WOHNUNG));
  // left: "I know this"; the row leaves the list of new words
  h.app.words.swipe(WOHNUNG, "know");
  const e = h.S.learn.progress[WOHNUNG]!;
  assert.ok(e.iv >= 1);
  assert.equal(h.S.days[TODAY]!.learned, 1);
  assert.deepEqual(toast(h), { code: "known.toast", word: "die Wohnung", days: e.iv, undo: "known" });
  assert.ok(!rowIds(h).includes(WOHNUNG));
  assert.deepEqual([view(h).filter, view(h).term], ["new", "n"]);
  h.app.words.undoKnown();
  assert.equal(h.S.learn.progress[WOHNUNG], undefined);
  assert.ok(rowIds(h).includes(WOHNUNG));

  // right on a new word: no "Learn again" (the row does not move to the right)
  same(h, () => h.app.words.swipe(WOHNUNG, "reset"));

  // right on a word with progress: new again, with its undo; the row shows its new dots
  h.app.words.filter("all");
  h.app.words.search("");
  const prev = word(4, { n: 9 });
  h.S.learn.progress[VERMIETER] = prev;
  h.writes.length = 0;
  h.app.words.swipe(VERMIETER, "reset");
  assert.equal(h.S.learn.progress[VERMIETER], undefined);
  assert.deepEqual(h.writes, ["da1:v2:learn"]);
  assert.deepEqual(toast(h), { code: "card.reset.toast", word: "der Vermieter", undo: "reset" });
  assert.deepEqual(view(h).rows.find((r) => r.word.id === VERMIETER)!.dots, { filled: 0, done: false });
  h.app.words.undoReset();
  assert.deepEqual(h.S.learn.progress[VERMIETER], prev);
  assert.deepEqual(view(h).rows.find((r) => r.word.id === VERMIETER)!.dots, { filled: 4, done: false });

  // a row that is not on the screen: filtered out, another tab, the card open
  h.app.words.search("arbeit");
  same(h, () => h.app.words.swipe(WOHNUNG, "know"));
  h.app.words.search("");
  h.app.shell.route("#stats");
  same(h, () => h.app.words.swipe(WOHNUNG, "know"));
  h.app.shell.route("#words");
  h.app.words.open(VERMIETER);
  same(h, () => h.app.words.swipe(VERMIETER, "reset"));
});

test("Words tapped on Words closes the open word; another tab keeps it (A.go)", async () => {
  const h = await harness();
  h.app.shell.go("words");
  h.app.words.open(WOHNUNG);
  h.app.shell.go("learn");
  assert.equal(h.value(h.app.shell.state).tab, "learn");
  h.app.shell.go("words");
  assert.equal(card(h).word.id, WOHNUNG);
  h.app.shell.route("#stats");
  h.app.shell.route("#words"); // the address bar (hashchange) keeps it too
  assert.equal(card(h).word.id, WOHNUNG);
  h.app.shell.go("words");
  assert.equal(view(h).card, null);
  assert.equal(h.value(h.app.shell.state).tab, "words");
});

// Two sets with the same written form "Bank" seven times: "eins" (on; two groups, the first switched off) and
// "zwei" (off; one group). In learning order (group order, then place): a1, b1, b2, b3, b4, a2, a3.
const BANK_STORAGE = { "da1:v2:settings": '{"sets":{"eins":true},"groupsOff":{"eins:g1":true}}' };
function banks(): { file: SetFileJson; default: boolean }[] {
  const bank = (id: string, ru: string, group: string): SetFileJson["words"][number] => ({
    id,
    group,
    w: "Bank",
    ru,
    pos: "noun",
    a: ["die"],
  });
  return [
    {
      file: {
        format: 1,
        id: "eins",
        title: "Eins",
        groups: [
          { id: "g1", title: "Gruppe 1", order: 1 },
          { id: "g2", title: { ru: "Группа 2", en: "Group 2" }, order: 2 },
        ],
        words: [bank("a1", "банк", "g1"), bank("a2", "скамейка", "g2"), bank("a3", "отмель", "g2")],
      },
      default: true,
    },
    {
      file: {
        format: 1,
        id: "zwei",
        title: { ru: "Два", en: "Two" },
        groups: [{ id: "z", title: "Z", order: 1 }],
        words: [bank("b1", "банк 2", "z"), bank("b2", "скамья", "z"), bank("b3", "берег", "z"), bank("b4", "ряд", "z")],
      },
      default: false,
    },
  ];
}

test("a tapped word: its own word first, enabled ones preferred, up to six; none is a toast (tap, peekWordHTML)", async () => {
  assert.equal(PEEK_MAX, 6);
  const h = await harness({ storage: BANK_STORAGE, builtins: banks() });
  h.timers.advance(300); // the set that is off loads after the first screen
  await settle();
  assert.ok(h.app.debug!.allLoaded());
  const at = { start: false, mark: false, own: null };
  assert.equal(peek(h), null);
  // a word of a sentence on the screen: none on home
  same(h, () => h.app.peek.open("Bank", at));
  h.app.shell.route("#words");
  h.app.words.open("eins:a2"); // the card's sentences

  // the enabled word first, then the others in the words' order
  assert.equal(h.app.peek.knows("Bank", at), true);
  h.app.peek.open("Bank", at);
  const ids = (p: PeekView | null): string[] => p!.words.map((x) => x.word.id);
  assert.equal(peek(h)!.word, "Bank");
  assert.deepEqual(
    h.app.debug!.words().map((w) => w.id),
    ["eins:a1", "zwei:b1", "zwei:b2", "zwei:b3", "zwei:b4", "eins:a2", "eins:a3"],
  );
  assert.deepEqual(ids(peek(h)), ["eins:a2", "eins:a3", "eins:a1", "zwei:b1", "zwei:b2", "zwei:b3"]);
  h.app.peek.close();
  assert.equal(peek(h), null);
  // its own word first (the word the sentence belongs to)
  h.app.peek.open("Bank", { ...at, own: "zwei:b4" });
  assert.deepEqual(ids(peek(h)), ["zwei:b4", "eins:a2", "eins:a3", "eins:a1", "zwei:b1", "zwei:b2"]);
  h.app.peek.close();
  // a marked token is its own word even when its form is no word of the sets
  assert.equal(h.app.peek.knows("Banken", { ...at, mark: true, own: "eins:a2" }), true);
  assert.equal(h.app.peek.knows("Banken", { ...at, own: "eins:a2" }), false);
  h.app.peek.open("Banken", { ...at, mark: true, own: "eins:a2" });
  assert.deepEqual(ids(peek(h)), ["eins:a2"]);
  // while the card is open, the words under it cannot be tapped
  same(h, () => h.app.peek.open("Bank", at));
  h.app.peek.close();

  // no match: a toast with the word, no card; it replaces a toast with an undo, whose button is gone with it
  h.app.words.markKnown("eins:a2");
  assert.equal(h.app.peek.knows("Haus", at), false);
  h.app.peek.open("Haus", at);
  assert.deepEqual(toast(h), { code: "peek.none", word: "Haus" });
  assert.equal(peek(h), null);
  same(h, () => h.app.words.undoKnown());
  same(h, () => h.app.run.undoKnown());
  assert.ok(h.S.learn.progress["eins:a2"]!.iv >= 1);
});

test("a tapped word's card: set, group when the set has several, off when not enabled (peekWordHTML)", async () => {
  const h = await harness({ storage: BANK_STORAGE, builtins: banks() });
  h.timers.advance(300);
  await settle();
  h.app.shell.route("#words");
  h.app.words.open("eins:a2");
  h.app.peek.open("Bank", { start: false, mark: false, own: null });
  const byId = (id: string): Word => h.app.debug!.byId(id)!;
  const eins = { id: "eins", title: "Eins" };
  const zwei = { id: "zwei", title: { ru: "Два", en: "Two" } };
  assert.deepEqual(peek(h), {
    word: "Bank",
    words: [
      { word: byId("eins:a2"), set: eins, group: { id: "g2", title: { ru: "Группа 2", en: "Group 2" } }, off: false },
      { word: byId("eins:a3"), set: eins, group: { id: "g2", title: { ru: "Группа 2", en: "Group 2" } }, off: false },
      { word: byId("eins:a1"), set: eins, group: { id: "g1", title: "Gruppe 1" }, off: true },
      { word: byId("zwei:b1"), set: zwei, group: null, off: true },
      { word: byId("zwei:b2"), set: zwei, group: null, off: true },
      { word: byId("zwei:b3"), set: zwei, group: null, off: true },
    ],
  });

  // the harness's sets: a word of the verbs set, which is off
  const k = await harness();
  k.timers.advance(300);
  await settle();
  k.app.shell.route("#words");
  k.app.words.open(WOHNUNG);
  k.app.peek.open("ist", { start: false, mark: false, own: WOHNUNG });
  assert.deepEqual(peek(k), {
    word: "ist",
    words: [
      { word: k.app.debug!.byId(SEIN), set: { id: "verben-test", title: formsSet().title }, group: null, off: true },
    ],
  });
  assert.deepEqual(k.app.debug!.peek(), { word: "ist", ids: [SEIN] }); // da1.peek
});

test("route and close end the peek (route, closePeek)", async () => {
  const h = await harness();
  const at = { start: false, mark: false, own: null };
  assert.equal(h.app.debug!.peek(), null);
  same(h, () => h.app.peek.close());
  h.app.shell.route("#words");
  h.app.words.open(WOHNUNG);
  h.app.peek.open("Wohnung", at);
  assert.deepEqual(h.app.debug!.peek(), { word: "Wohnung", ids: [WOHNUNG] });
  h.app.shell.route("#stats");
  assert.equal(peek(h), null);
  assert.equal(h.app.debug!.peek(), null);
  same(h, () => h.app.peek.open("Wohnung", at)); // no sentence on the statistics
  h.startOne(WOHNUNG, "5"); // a sentence of an exercise
  h.app.peek.open("Wohnung", at);
  assert.deepEqual(h.app.debug!.peek(), { word: "Wohnung", ids: [WOHNUNG] });
  h.app.shell.go("learn");
  assert.equal(peek(h), null);
  h.app.shell.route("#words"); // the card stays open across routes
  h.app.peek.open("Wohnung", at);
  h.app.peek.close();
  assert.equal(peek(h), null);
  assert.equal(h.app.debug!.peek(), null);
});

test("the peek's backdrop covers the card: its buttons and bulbs do nothing while a tapped word's card is open (renderPeek, peek-back)", async () => {
  const h = await harness();
  const at = { start: false, mark: false, own: WOHNUNG };
  h.app.shell.route("#words");
  h.app.words.open(WOHNUNG);
  h.app.words.relearn(WOHNUNG); // the word has progress: "Learn again" shows
  h.app.words.markKnown(WOHNUNG);
  h.app.peek.open("Wohnung", at);
  assert.ok(peek(h));
  same(h, () => h.app.words.close());
  same(h, () => h.app.words.markKnown(WOHNUNG));
  same(h, () => h.app.words.relearn(WOHNUNG));
  same(h, () => h.app.run.hint(`${WOHNUNG}:0`));
  h.app.peek.close();
  h.app.run.hint(`${WOHNUNG}:0`);
  assert.deepEqual([...card(h).hints], [`${WOHNUNG}:0`]);

  // in an exercise: the bulb under the sheet does nothing
  h.startOne(WOHNUNG, "5");
  h.app.peek.open("Wohnung", at);
  const before = JSON.stringify(h.value(h.app.run.state));
  h.app.run.hint(`${WOHNUNG}:1`);
  assert.equal(JSON.stringify(h.value(h.app.run.state)), before);
});

test("the peek's backdrop covers the run: no button or key of an exercise acts until it is closed (renderPeek, peek-back, keydown)", async () => {
  const h = await harness({ storage: BOTH });
  const r = h.app.run;
  const look = (): string => JSON.stringify([h.S, h.writes, h.value(r.state), h.value(h.app.shell.state), peek(h)]);
  const covered = (id: string, level: Parameters<H["startOne"]>[1], cmds: (() => unknown)[]): void => {
    h.startOne(id, level, "learn");
    h.app.peek.open("Wohnung", { start: false, mark: false, own: id });
    assert.ok(peek(h), `${id} ${level}: the peek is open`);
    for (const fn of cmds) {
      const before = look();
      void fn();
      assert.equal(look(), before, `${id} ${level}: ${String(fn)}`);
    }
    h.app.peek.close();
  };

  covered(WOHNUNG, "0", [() => r.cardNext(), () => r.close()]);
  covered(WOHNUNG, "1", [() => r.choose(0), () => r.choose(1), () => r.dontKnow(), () => r.knowNow(), () => r.close()]);
  covered(WOHNUNG, "2", [() => r.vowel("o"), () => r.vblank(0), () => r.clearVowel(), () => r.checkVowels()]);
  covered(WOHNUNG, "3", [() => r.tile(0), () => r.slot(0), () => r.checkTiles(), () => r.article("die")]);
  covered(WOHNUNG, "5", [
    () => r.submitTyped("Wohnung"),
    () => r.article("die"),
    () => r.dontKnow(),
    () => r.gapHint(),
  ]);
  covered(WOHNUNG, "art", [() => r.artAnswer("die")]);
  covered(SEIN, "fc", [() => r.fchoose(0), () => r.dontKnow()]);
  covered(SEIN, "ft", [() => r.submitSlot("bin")]);
  covered(SEIN, "fs", [() => r.submitGaps(["bin"], 0), () => r.formsHint(), () => r.hint(`${SEIN}:0`)]);

  // the sheet's "next" (a sentence shows on the sheet)
  h.startOne(WOHNUNG, "1", "learn");
  r.dontKnow();
  assert.ok(h.value(r.state)!.fb);
  h.app.peek.open("Wohnung", { start: false, mark: false, own: WOHNUNG });
  const before = look();
  r.next();
  r.close();
  assert.equal(look(), before);
  h.app.peek.close();
  r.next(); // closed: "next" acts
  assert.equal(h.value(r.state)!.fb, null);
});
