// The ?debug helpers (src/app/debug.ts, Decision 16 of the phase-4 plan): `da1` with app.js's names, arguments and
// results, and the debug buttons of the word card. Each test names the app.js function it mirrors in brackets; the
// expected values come from app.js's debugApi and its debug-* actions.
// Usage: node --import ./tools/ts-register.mjs --test tools/app/debug.test.ts   (or `make test`)
import assert from "node:assert/strict";
import test from "node:test";
import type { Readable } from "../../src/app/observable.ts";
import type { Run } from "../../src/app/run.ts";
import type { WordsView } from "../../src/app/words.ts";
import * as E from "../../src/domain/engine.ts";
import type { Track } from "../../src/domain/engine.ts";
import * as F from "../../src/domain/forms.ts";
import type { Word } from "../../src/domain/types.ts";
import { TODAY, word } from "../test-helpers.ts";
import { harness, NOON } from "./harness.ts";
import type { H } from "./harness.ts";

const WOHNUNG = "kurs-herbst:wohnung"; // a noun
const MIETEN = "kurs-herbst:mieten"; // a verb without forms
const SEIN = "verben-test:sein"; // a verb with every person irregular
const ARBEITEN = "verben-test:arbeiten"; // a verb whose every form is regular
const BOTH = { "da1:v2:settings": '{"sets":{"kurs-herbst":true,"verben-test":true}}' };
const DAY = 864e5;

const words = (h: H): WordsView => h.value(h.app.words.state);
// How many times a store tells its subscriber of a change after `fn` (the first call, at subscribing, not counted).
function notified<T>(s: Readable<T>, fn: () => void): number {
  let n = -1;
  const stop = s.subscribe(() => n++);
  fn();
  stop();
  return n;
}
// What a command must leave as it is when its button is not there (Decision 10).
const same = (h: H, fn: () => unknown): void => {
  const look = (): string =>
    JSON.stringify([h.S, h.writes, words(h), h.value(h.app.shell.state), h.value(h.app.run.state)]);
  const before = look();
  void fn();
  assert.equal(look(), before);
};
// The path a word follows in the engine (DESIGN 11.2).
const trackOf = (w: Word): Track => (!F.isFormsWord(w) ? "word" : w.irr.length ? "forms" : "formsRegular");

test("da1 gives what the old helpers give (debugApi)", async () => {
  const h = await harness({ storage: BOTH });
  const da1 = h.app.debug!;
  assert.equal(da1.state, h.S);
  for (const s of da1.sets())
    assert.deepEqual(Object.keys(s), ["id", "builtin", "loaded", "on", "problems", "source"], s.id);
  assert.equal(da1.byId("x:y"), null);
  assert.equal(da1.byId(WOHNUNG)!.id, WOHNUNG);
  assert.deepEqual(da1.conj(SEIN), da1.byId(SEIN)!.conj);
  assert.ok(da1.conj(SEIN));
  assert.equal(da1.conj(WOHNUNG), null);
  assert.equal(da1.conj("x:y"), null);
  // current: the exercise on the screen; null without a run
  assert.equal(da1.current(), null);
  h.app.run.start("learn");
  assert.ok(da1.current());
  assert.equal(da1.current(), h.value(h.app.run.state)!.ex);
});

test("setLevel and again put a word where the browser test needs it (setLevel, again)", async () => {
  const h = await harness({ storage: BOTH });
  const da1 = h.app.debug!;
  h.S.learn.progress[WOHNUNG] = word(1, { at: -4 });
  h.S.learn.progress[MIETEN] = word(2, { at: 3 });
  h.S.learn.last = MIETEN;

  // a level, the word next (placeAt), a forms word's position in its form table
  h.writes.length = 0;
  da1.setLevel(SEIN, 5, 2);
  assert.deepEqual(h.S.learn.progress[SEIN], { ...E.fresh(h.S.learn.tick), s: 5, p: 2, at: -5 });
  assert.equal(h.S.learn.last, null);
  assert.deepEqual(h.writes, ["da1:v2:learn"]);
  da1.setLevel(SEIN, 3);
  assert.deepEqual([h.S.learn.progress[SEIN].s, h.S.learn.progress[SEIN].p], [3, 0]);

  // again: the smallest `at` minus one, the word shown last forgotten, the rest of its state kept
  h.S.learn.last = SEIN;
  const before = { ...h.S.learn.progress[MIETEN] };
  da1.again(MIETEN);
  assert.deepEqual(h.S.learn.progress[MIETEN], { ...before, at: -7 });
  assert.equal(h.S.learn.last, null);
  assert.equal(h.kv.get("da1:v2:learn"), JSON.stringify(h.S.learn));
  // the next exercise is that word
  h.app.run.start("learn");
  assert.equal(da1.current()!.id, MIETEN);

  // without a run they draw again (app.js's render); during one they don't (the run's screen stays as it is)
  assert.equal(
    notified(h.app.run.state, () => da1.setLevel(WOHNUNG, 2)),
    0,
  );
  assert.equal(
    notified(h.app.run.state, () => da1.again(WOHNUNG)),
    0,
  );
  h.app.run.close();
  assert.equal(
    notified(h.app.home.state, () => da1.setLevel(WOHNUNG, 2)),
    1,
  );
  assert.equal(
    notified(h.app.home.state, () => da1.again(WOHNUNG)),
    1,
  );
});

test("restAll rests every enabled word until tomorrow with a first memory; the next start is done (restAll)", async () => {
  const h = await harness({ storage: BOTH });
  const da1 = h.app.debug!;
  da1.shiftDays(1); // the day and the time of the shifted clock
  const today = E.addDays(TODAY, 1);
  h.writes.length = 0;
  da1.restAll();
  const order = da1.order();
  assert.deepEqual(Object.keys(h.S.learn.progress), order);
  const tracks = new Set<Track>();
  for (const id of order) {
    const track = trackOf(da1.byId(id)!);
    tracks.add(track);
    const e = { ...E.fresh(0), s: E.reviewOf(track), iv: 1, due: E.addDays(today, 1), n: 7, t: NOON + DAY };
    assert.deepEqual(h.S.learn.progress[id], E.learnFirst(e, today), id);
  }
  assert.deepEqual([...tracks].sort(), ["forms", "formsRegular", "word"]); // each path's review stage
  assert.deepEqual(h.writes, ["da1:v2:learn"]);
  const home = h.value(h.app.home.state);
  assert.equal(home.done, true);
  assert.deepEqual([home.queue.active, home.queue.fresh], [0, 0]);
  h.app.run.start("learn");
  assert.equal(h.value(h.app.run.state), null); // home offers no learning
});

test("fakeHistory: 181 days before today from seed 7 (fakeHistory)", async () => {
  const h = await harness();
  const da1 = h.app.debug!;
  da1.shiftDays(2);
  const today = E.addDays(TODAY, 2);
  h.S.days[today] = { ms: 1, ex: 1, ok: 1, new: 0, learned: 0, reviewed: 0 };
  h.S.days[E.addDays(TODAY, -300)] = { ms: 2, ex: 2, ok: 2, new: 0, learned: 0, reviewed: 0 };
  // app.js's loop
  const want = { ...h.S.days };
  const rng = E.seeded(7);
  for (let i = 1; i < 182; i++) {
    if (rng() < 0.3) continue;
    const ex = E.randInt(rng, 5, 220);
    const learned = Math.floor((ex / 12) * rng());
    want[E.addDays(today, -i)] = {
      ms: ex * E.randInt(rng, 5000, 12000),
      ex,
      ok: Math.round(ex * (0.7 + 0.3 * rng())),
      new: Math.floor(ex / 10),
      learned,
      reviewed: rng() < 0.3 ? 0 : E.randInt(rng, 0, 25),
    };
  }
  h.writes.length = 0;
  assert.equal(
    notified(h.app.stats.state, () => da1.fakeHistory()),
    1,
  );
  assert.deepEqual(h.S.days, want);
  assert.ok(Object.keys(want).length > 100);
  assert.deepEqual(h.writes, ["da1:v2:days"]);
  assert.equal(h.kv.get("da1:v2:days"), JSON.stringify(want));
});

test("setTranslations replaces them all; it draws again while a sentence is on the screen (setTranslations)", async () => {
  const h = await harness();
  const da1 = h.app.debug!;
  const data = { [WOHNUNG]: [null, "Ищу квартиру."] };
  assert.equal(
    notified(h.app.words.state, () => da1.setTranslations(data)),
    0,
  ); // home: no sentence
  assert.equal(da1.translations(), data);
  h.app.shell.route("#words");
  h.app.words.open(WOHNUNG);
  assert.deepEqual(
    words(h).card!.examples.map((x) => x.ru),
    [null, "Ищу квартиру."],
  );
  const other = { [WOHNUNG]: ["Квартира большая.", null] };
  assert.equal(
    notified(h.app.words.state, () => da1.setTranslations(other)),
    1,
  );
  assert.deepEqual(
    words(h).card!.examples.map((x) => x.ru),
    ["Квартира большая.", null],
  );
  // an exercise on the screen
  h.startOne(WOHNUNG, "5");
  assert.equal(
    notified(h.app.run.state, () => da1.setTranslations(data)),
    1,
  );
});

test("the debug buttons: a level placed with its label in a toast, the article exercise tried (debug-level, debug-try)", async () => {
  const h = await harness({ storage: BOTH });
  const da1 = h.app.debug!;
  h.app.shell.route("#words");

  // no card: no buttons
  same(h, () => da1.level(WOHNUNG, 3));
  same(h, () => da1.tryArt(WOHNUNG));

  h.app.words.open(SEIN);
  h.writes.length = 0;
  da1.level(SEIN, 5); // a forms word's step 5 is its level "1a"
  assert.deepEqual(h.S.learn.progress[SEIN], { ...E.fresh(h.S.learn.tick), s: 5, at: -1 });
  assert.deepEqual(h.writes, ["da1:v2:learn"]);
  assert.deepEqual(h.value(h.app.shell.state).toast, { code: "level.badge", id: SEIN, label: "1a" });
  assert.deepEqual(words(h).card!.status, { kind: "learning", level: "1a", learned: false });
  same(h, () => da1.level(SEIN, 8)); // no such button
  same(h, () => da1.level(WOHNUNG, 2)); // another word's card
  same(h, () => da1.tryArt(SEIN)); // a verb has no article exercise
  h.app.words.close();
  h.app.words.open(ARBEITEN);
  same(h, () => da1.level(ARBEITEN, 5)); // a regular verb's steps skip 5 and 6
  da1.level(ARBEITEN, 7);
  assert.deepEqual(h.value(h.app.shell.state).toast, { code: "level.badge", id: ARBEITEN, label: "5" });

  // a noun: its article exercise as a one-off run over the card
  h.app.words.close();
  h.app.words.open(WOHNUNG);
  const stored = JSON.stringify(h.S);
  da1.tryArt(WOHNUNG);
  const r = h.value(h.app.run.state)!;
  assert.deepEqual([r.mode, r.ex!.screen, r.ex!.id], ["try", "art", WOHNUNG]);
  assert.equal(JSON.stringify(h.S), stored);
  same(h, () => da1.level(WOHNUNG, 2)); // the run covers the card
  same(h, () => da1.tryArt(WOHNUNG));
  h.app.run.close();

  // the peek's backdrop covers them
  h.app.peek.open("Wohnung", { start: false, mark: false, own: WOHNUNG });
  same(h, () => da1.level(WOHNUNG, 2));
  same(h, () => da1.tryArt(WOHNUNG));
});

// A type that is `true` exactly when T has the key K.
type HasKey<T, K extends PropertyKey> = K extends keyof T ? true : false;

test("one exercise of one word is only the debug button's try: ui's run commands have no startOne (startOne, debug-try)", async () => {
  // checked by the type check: app.run (ui's commands) cannot start one exercise of a word, in any mode
  const publicStartOne: HasKey<Run, "startOne"> = false;
  assert.equal(publicStartOne, false);
  // the one way in is the word card's debug button, a one-off run that stores nothing
  const h = await harness();
  h.app.shell.route("#words");
  h.app.words.open(WOHNUNG);
  const stored = JSON.stringify(h.S);
  h.writes.length = 0;
  h.app.debug!.tryArt(WOHNUNG);
  assert.equal(h.value(h.app.run.state)!.mode, "try");
  h.app.run.artAnswer("der"); // wrong: it is "die Wohnung"
  h.app.run.next();
  assert.equal(h.value(h.app.run.state), null);
  assert.equal(JSON.stringify(h.S), stored);
});

test("without ?debug there is no da1 and no debug section (DEBUG)", async () => {
  const h = await harness({ debug: false });
  assert.equal(h.app.debug, null);
  h.app.shell.route("#settings");
  assert.equal(h.value(h.app.settings.state).debug, null);
  h.app.shell.route("#words");
  h.app.words.open(WOHNUNG);
  assert.equal(words(h).card!.debug, null);
});
