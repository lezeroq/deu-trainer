// Commands against a state that changed under them (DESIGN 21): an undo lives only while its toast shows and
// nothing else changed the progress, and never acts on the word on the screen; an async command checks its
// conditions again after it awaited.
// Usage: node --import ./tools/ts-register.mjs --test tools/app/stale.test.ts   (or `make test`)
import assert from "node:assert/strict";
import test from "node:test";
import type { AppState } from "../../src/app/context.ts";
import * as M from "../../src/app/marks.ts";
import type { RunState } from "../../src/app/run.ts";
import type { Backup } from "../../src/domain/types.ts";
import { ago, formsSet, storedWord, TODAY, word } from "../test-helpers.ts";
import type { SetFileJson, SetWordJson } from "../test-helpers.ts";
import { harness, settle } from "./harness.ts";
import type { H } from "./harness.ts";

const WOHNUNG = "kurs-herbst:wohnung";
const toast = (h: H) => h.value(h.app.shell.state).toast;
const learned = () =>
  word(5, { intervalDays: 3, due: "2099-01-01", answers: 6, stability: 5, difficulty: 3, lastReviewDay: ago(3) });
const eigene = (words: SetFileJson["words"]): SetFileJson => ({ format: 1, id: "eigene", title: "Eigene", words });
const BUDE: SetFileJson["words"][number] = { id: "bude", w: "Bude", ru: "квартира", pos: "noun", a: ["die"] };
const TISCH: SetFileJson["words"][number] = { id: "tisch", w: "Tisch", ru: "стол", pos: "noun", a: ["der"] };
const LINK = "https://example.org/eigene.json";

// "Learn again" on the word's card: its undo is on offer
async function relearned(h: H, id = WOHNUNG): Promise<void> {
  h.S.learn.progress[id] = learned();
  h.app.shell.route("#words");
  h.app.words.open(id);
  h.app.words.relearn(id);
  assert.equal(toast(h)?.undo, "reset");
  await Promise.resolve();
}

test("a run that starts ends the undo on offer: the word under the card is never put back (DESIGN 21)", async () => {
  const h = await harness();
  await relearned(h);
  h.app.shell.route("#learn");
  h.app.run.start("learn");
  assert.equal(toast(h), null);
  h.app.words.undoReset();
  assert.equal(h.S.learn.progress[WOHNUNG]?.intervalDays ?? 0, 0, "still new");
  // a one-off exercise and a drill too (drills.test.ts)
  h.app.run.close();
  await relearned(h);
  h.startOne(WOHNUNG, "1", "learn");
  assert.equal(toast(h), null);
});

test("the undo is refused while its word is the exercise on the screen (undoOffered)", () => {
  const state = {
    undo: { kind: "reset", id: WOHNUNG, saved: { prev: null, last: false } },
    toastUndo: "reset",
    run: null as RunState | null,
  } as Partial<AppState> as AppState;
  assert.equal(M.undoOffered({ state }, "reset"), state.undo);
  assert.equal(M.undoOffered({ state }, "known"), null, "another kind");
  state.run = { mode: "learn", ex: { id: WOHNUNG }, fb: null, done: false, relearned: 0 } as RunState;
  assert.equal(M.undoOffered({ state }, "reset"), null, "its word on the screen");
  state.run.ex = { id: "kurs-herbst:mieten" } as RunState["ex"];
  assert.equal(M.undoOffered({ state }, "reset"), state.undo);
  state.toastUndo = null;
  assert.equal(M.undoOffered({ state }, "reset"), null, "the toast has gone");
});

test("a set stored or deleted, a reset and an import end the undo on offer (DESIGN 21)", async () => {
  const h = await harness({ links: { [LINK]: { kind: "text", text: JSON.stringify(eigene([BUDE])) } } });
  // a set added
  await relearned(h);
  h.app.shell.route("#sets");
  await h.app.sets.addLink(LINK);
  assert.equal(toast(h), null);
  h.app.words.undoReset();
  assert.equal(h.S.learn.progress[WOHNUNG], undefined);
  // a set deleted
  await relearned(h);
  h.app.shell.route("#sets");
  h.app.sets.askDelete("eigene");
  await h.app.sets.delete(true);
  assert.equal(toast(h), null);
  h.app.words.undoReset();
  assert.equal(h.S.learn.progress[WOHNUNG], undefined);
  // the progress reset
  await relearned(h);
  h.app.shell.route("#settings");
  h.app.settings.askReset();
  h.app.settings.reset();
  assert.deepEqual(toast(h), { code: "reset.toast" });
  h.app.words.undoReset();
  assert.equal(h.S.learn.progress[WOHNUNG], undefined);
  // a backup imported
  await relearned(h);
  h.app.shell.route("#settings");
  await h.app.settings.importBackup(JSON.stringify(backup()));
  assert.deepEqual(toast(h), { code: "set.import.ok" });
  h.app.words.undoReset();
  assert.deepEqual(h.S.learn.progress[WOHNUNG], word(2), "the backup's");
});

// A backup without sets: Wohnung at level 2.
function backup(): Backup {
  return {
    app: "deu-trainer",
    format: 2,
    exported: "2026-03-20T08:00:00.000Z",
    settings: { sets: { "kurs-herbst": true } },
    learn: { tick: 4, last: null, progress: { [WOHNUNG]: storedWord(2) } },
    days: {},
    drills: {},
    sets: [],
  } as unknown as Backup;
}

test("the done screen's set-on: no run when the learner left the done screen before the set loaded (DESIGN 21)", async () => {
  const h = await harness();
  h.timers.advance(300); // the other built-in sets are loaded: the done screen offers the forms set
  await settle();
  for (const id of h.app.debug!.order()) h.S.learn.progress[id] = learned();
  h.S.learn.progress[WOHNUNG] = word(1);
  h.app.run.start("learn");
  h.app.run.knowNow();
  assert.equal(h.value(h.app.run.state)!.doneView!.more?.id, "verben-test");
  const on = h.app.run.setOn("verben-test");
  h.app.shell.route("#stats"); // the back gesture
  await on;
  assert.equal(h.value(h.app.run.state), null);
  assert.deepEqual([h.value(h.app.shell.state).tab, h.value(h.app.shell.state).focus], ["stats", false]);
  assert.equal(h.S.settings.sets["verben-test"], true, "the set is on");
});

test("an import only from Settings; a run opened while it stored the sets ends before the progress is taken (DESIGN 21)", async () => {
  const h = await harness();
  const b = { ...backup(), sets: [{ id: "eigene", file: eigene([BUDE]), source: { kind: "url", url: LINK } }] };
  // not from another screen, nor during a run
  const before = JSON.stringify(h.S);
  await h.app.settings.importBackup(JSON.stringify(b));
  assert.equal(JSON.stringify(h.S), before);
  assert.equal(toast(h), null);
  h.app.shell.route("#settings");
  // the learner goes and starts learning while the set is stored
  const importing = h.app.settings.importBackup(JSON.stringify(b));
  h.app.shell.route("#learn");
  h.app.run.start("learn");
  assert.ok(h.value(h.app.run.state));
  await importing;
  assert.equal(h.value(h.app.run.state), null, "the run over the old progress has ended");
  assert.deepEqual(h.S.learn.progress, { [WOHNUNG]: word(2) });
  assert.deepEqual(toast(h), { code: "set.import.sets", n: 1 });
});

test("a Resync that drops the word of an open run ends that run; one that keeps it leaves it (DESIGN 21)", async () => {
  const h = await harness({
    added: [{ id: "eigene", file: eigene([BUDE, TISCH]), source: { kind: "url", url: LINK }, added: 1, updated: 1 }],
    links: { [LINK]: { kind: "text", text: JSON.stringify(eigene([TISCH])) } },
  });
  h.app.shell.route("#sets");
  const sync = h.app.sets.resync("eigene");
  h.app.shell.route("#learn");
  h.startOne("eigene:bude", "1", "learn");
  await sync;
  assert.equal(h.value(h.app.run.state), null, "Bude is gone");
  h.app.shell.route("#sets");
  const again = h.app.sets.resync("eigene");
  h.app.shell.route("#learn");
  h.startOne("eigene:tisch", "1", "learn");
  await again;
  assert.equal(h.value(h.app.run.state)!.ex!.id, "eigene:tisch");
});

// Eight nouns of the added set, each with its article.
const DINGE: SetWordJson[] = ["Tisch", "Stuhl", "Schrank", "Löffel", "Teller", "Garten", "Keller", "Balkon"].map(
  (w, i) => ({ id: `n${i}`, w, ru: `вещь ${i}`, pos: "noun", a: ["der"] }),
);
// The app with the added set of `words`, all learned, on the Drills screen.
async function withSet(words: SetWordJson[]): Promise<H> {
  const file = eigene(words);
  const h = await harness({
    added: [{ id: "eigene", file, source: { kind: "url", url: LINK }, added: 1, updated: 1 }],
  });
  for (const w of words) h.S.learn.progress[`eigene:${w.id}`] = learned();
  h.app.shell.route("#drills");
  return h;
}
// The set updated to `words` while the run is open (the file picker closes late, as a Resync's download ends late).
const update = (h: H, words: SetWordJson[]): Promise<void> =>
  h.app.sets.readFile(
    { name: "eigene.json", size: 1, text: () => Promise.resolve(JSON.stringify(eigene(words))) },
    "eigene",
  );
const run = (h: H) => h.value(h.app.run.state);
// The exercise on the screen answered right (an article, a verb's form) and the next one taken; its word's id.
function right(h: H): string {
  const ex = run(h)!.ex!;
  if (ex.screen === "art") h.app.run.artAnswer(ex.art!.right[0]!);
  else if (ex.screen === "ft") h.app.run.submitSlot(ex.target);
  assert.ok(run(h)!.fb!.correct);
  h.app.run.next();
  return ex.id;
}

test("a set updated under a drill: it goes on without a word that is gone or has lost its article (DESIGN 21)", async () => {
  const h = await withSet(DINGE);
  h.app.run.startDrill("articles");
  const shown = run(h)!.ex!.id;
  const [gone, bare, ...rest] = DINGE.filter((w) => `eigene:${w.id}` !== shown);
  await update(h, [...rest, { ...bare!, a: undefined }, DINGE.find((w) => `eigene:${w.id}` === shown)!]);
  assert.equal(run(h)!.ex!.id, shown, "the exercise on the screen stays");
  const asked = new Set(Array.from({ length: 60 }, () => right(h)));
  assert.deepEqual([...asked].sort(), [shown, ...rest.map((w) => `eigene:${w.id}`)].sort());
  assert.ok(!asked.has(`eigene:${gone!.id}`));
});

test("a set updated under a drill of forms: a verb that has lost its conj is not asked again (DESIGN 21)", async () => {
  const verbs = formsSet().words.slice(0, 3);
  const h = await withSet(verbs);
  h.app.run.startDrill("forms");
  const shown = run(h)!.ex!.id;
  const bare = verbs.find((w) => `eigene:${w.id}` !== shown)!;
  await update(
    h,
    verbs.map((w) => (w === bare ? { ...w, conj: undefined } : w)),
  );
  const asked = new Set(Array.from({ length: 60 }, () => right(h)));
  assert.equal(asked.size, 2);
  assert.ok(!asked.has(`eigene:${bare.id}`));
});

test("a set changed under a drill ends it when the item on the screen is gone, its word too or not (DESIGN 21)", async () => {
  const h = await withSet(DINGE);
  h.app.run.startDrill("articles");
  const shown = run(h)!.ex!.id;
  await update(
    h,
    DINGE.map((w) => (`eigene:${w.id}` === shown ? { ...w, a: undefined } : w)),
  );
  assert.equal(run(h), null, "the word has no article to ask any more");
  assert.equal(toast(h), null);
  // the whole set deleted while the drill is open
  const k = await withSet(DINGE);
  k.app.shell.route("#sets");
  k.app.sets.askDelete("eigene");
  const deleting = k.app.sets.delete(true);
  k.app.shell.route("#drills");
  k.app.run.startDrill("articles");
  assert.ok(run(k));
  await deleting;
  assert.equal(run(k), null);
});

test("a set updated under a practice: the rest is asked, the summary counts what was answered and stays (DESIGN 21)", async () => {
  const h = await withSet(DINGE);
  const last = Object.fromEntries(DINGE.map((w, i) => [`eigene:${w.id}`, { d: TODAY, t: i + 1, x: i < 4 ? 1 : 0 }]));
  h.S.skills = { articles: { days: { [TODAY]: { n: 20, ok: 10 } }, last: last as never } };
  h.sync();
  h.app.shell.route("#learn");
  h.app.run.practice();
  const missed = run(h)!.ex!.id;
  h.app.run.artAnswer("das"); // wrong: it waits to come back
  h.app.run.next();
  right(h);
  assert.notEqual(run(h)!.ex!.id, missed);
  const kept = DINGE.filter((w) => `eigene:${w.id}` !== missed);
  await update(h, kept);
  while (!run(h)!.done) right(h);
  const summary = { topic: "articles", first: 3, fixed: 0 };
  assert.deepEqual(run(h)!.practice, summary);
  await update(h, kept.slice(3));
  assert.deepEqual(run(h)!.practice, summary, "a finished practice stays");
});
