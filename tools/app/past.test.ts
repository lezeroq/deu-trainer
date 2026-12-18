// Past cards in the app (DESIGN 16; src/app/catalog.ts, exercise.ts, run.ts, feedback.ts, words.ts, peek.ts): the
// catalog's fields and track, the path 0 → 7 with and without irregular Präteritum slots, Präteritum and Perfekt
// sentences at step 7, a wrong helper, the sheet, the drill item of a Präteritum slot, the lookup of `kam`, and the
// links between a past card and its present card. The harness serves tools/fixtures/past-set.json alone.
// Usage: node --import ./tools/ts-register.mjs --test tools/app/past.test.ts   (or `make test`)
import assert from "node:assert/strict";
import test from "node:test";
import type { Exercise } from "../../src/app/exercise.ts";
import type { RunView } from "../../src/app/run.ts";
import * as E from "../../src/domain/engine.ts";
import * as F from "../../src/domain/forms.ts";
import type { Word, WordState } from "../../src/domain/types.ts";
import { ago, memory, pastSet, TODAY, word } from "../test-helpers.ts";
import { harness } from "./harness.ts";
import type { H, HarnessOptions } from "./harness.ts";

const SET = "vergangenheit-test";
const KOMMEN = `${SET}:kommen`;
const KAM = `${SET}:kommen-past`; // regular: pastRegular
const FAND = `${SET}:finden-past`; // du fandest for fandst: past, one sitting slot
const HIESS = `${SET}:heissen-past`; // du hießest; hießt accepted too
const BUCH = `${SET}:buchstabieren-past`; // the longest head line
const ON = { "da1:v2:settings": `{"sets":{"${SET}":true},"autoplay":true}` };
type Of<S extends Exercise["screen"]> = Extract<Exercise, { screen: S }>;

const boot = (o: HarnessOptions = {}): Promise<H> =>
  harness({ storage: ON, builtins: [{ file: pastSet(), default: true }], ...o });
const view = (h: H): RunView => h.value(h.app.run.state)!;
const exOf = <S extends Exercise["screen"]>(h: H, screen: S): Of<S> => {
  const ex = view(h).ex!;
  assert.equal(ex.screen, screen);
  return ex as Of<S>;
};
const wordOf = (h: H, id: string): Word => h.app.debug!.byId(id)!;
const learned = (): WordState => word(7, { intervalDays: 3, due: E.addDays(TODAY, 2), answers: 8, ...memory(ago(3)) });

// The right answer to the exercise on the screen, by its own commands.
function answerRight(h: H): void {
  const ex = view(h).ex!;
  if (ex.screen === "0") h.app.run.cardNext();
  else if (ex.screen === "1") h.app.run.choose(ex.options.findIndex((o) => o.ok));
  else if (ex.screen === "5a") assert.equal(h.app.run.submitTyped(ex.target), null);
  else if (ex.screen === "fc") h.app.run.fchoose(ex.options.findIndex((o) => o.ok));
  else if (ex.screen === "ft") assert.equal(h.app.run.submitSlot(ex.target), null);
  else if (ex.screen === "fs") assert.equal(h.app.run.submitGaps(ex.targets, -1), null);
  else assert.fail(`not a past card's screen: ${ex.screen}`);
}

test("the catalog: pos 'past' makes a past card, its present card found, its forms derived, its track", async () => {
  const h = await boot();
  const w = wordOf(h, KAM);
  assert.equal(w.w, "kam");
  assert.deepEqual(w.of, { id: KOMMEN, w: "kommen", ru: "приходить / приезжать" });
  assert.deepEqual(w.pret, { ich: "kam", du: "kamst", er: "kam", wir: "kamen", ihr: "kamt" });
  assert.deepEqual([w.aux, w.pp, w.conj, w.a, w.irr], ["sein", "gekommen", null, [], []]);
  assert.deepEqual(w.wrong, { pret: ["kommte", "kamm"], perf: ["hat gekommen", "ist gekommt"] });
  assert.ok(w.forms.includes("ist gekommen") && w.forms.includes("kamst") && w.forms.includes("gekommen"));
  assert.deepEqual(wordOf(h, FAND).irr, ["du"]);
  // the track: isPast first, "past" with an irregular Präteritum slot (steps 5 and 6), else "pastRegular"
  h.app.shell.route("#words");
  const steps = (id: string) => {
    h.app.words.open(id);
    const out = h
      .value(h.app.words.state)
      .card!.debug!.steps.map((x) => x.label)
      .join(" ");
    h.app.words.close();
    return out;
  };
  assert.equal(steps(KAM), "0 1 2 3 4 5", "pastRegular: levels 0–4 and 5");
  assert.equal(steps(FAND), "0 1 2 3 4 1a 4a 5", "past: 1a and 4a too");
  assert.equal(steps(HIESS), "0 1 2 3 4 5", "hießest: regular");
  // a word that is no past card has its past fields null
  const v = wordOf(h, KOMMEN);
  assert.deepEqual([v.of, v.pret, v.aux, v.pp, v.wrong], [null, null, null, null, null]);
});

test("a past card without irregular slots goes 0 → 1 → 2 → 3 → 4 → 7; one sentence learns it", async () => {
  const h = await boot();
  const want: [number, string, string, string][] = [
    [0, "0", "0", "0"],
    [1, "pc", "1", "1"],
    [2, "pp", "1", "2"],
    [3, "pt", "5a", "3"],
    [4, "pf", "5a", "4"],
    [7, "fs", "fs", "5"],
  ];
  for (const [s, level, screen, label] of want) {
    if (h.value(h.app.run.state)) h.app.run.close();
    h.app.debug!.setLevel(KAM, s);
    h.app.run.start("learn");
    const ex = view(h).ex!;
    assert.deepEqual([ex.id, ex.level, ex.screen, ex.forms], [KAM, level, screen, true], `step ${s}`);
    assert.deepEqual(view(h).badge, { kind: "level", random: false, n: label, name: level });
    if (s === 0) {
      // the card: one sentence of each tense
      assert.equal(view(h).card!.text, "Er [[kam]] gestern spät nach Hause.");
      assert.equal(view(h).cardPerf!.text, "Wir [[sind]] mit dem Zug [[gekommen]].");
      assert.equal(h.spoken.at(-1), "kam, ist gekommen", "autoplay: the card says its head line");
    }
    if (level === "pc") assert.deepEqual(exOf(h, "1").options.find((o) => o.ok)!.text, "kam");
    if (level === "pp") {
      const opts = exOf(h, "1").options;
      assert.equal(opts.length, 2);
      assert.equal(opts.find((o) => o.ok)!.text, "ist gekommen");
      assert.ok(["hat gekommen", "ist gekommt"].includes(opts.find((o) => !o.ok)!.text));
    }
    if (level === "pt") assert.equal(exOf(h, "5a").target, "kam");
    if (level === "pf") assert.equal(exOf(h, "5a").target, "ist gekommen");
    answerRight(h);
    const e = h.S.learn.progress[KAM]!;
    if (s === 0) {
      assert.equal(e.step, 1);
      continue;
    }
    const v = view(h);
    assert.equal(v.fb!.correct, true, `step ${s}`);
    assert.equal(v.sheet!.compare, null);
    if (s < 4) assert.equal(e.step, s + 1);
    if (s === 4) {
      assert.equal(e.step, 7, "no irregular slot: from level 4 straight to the sentences");
      assert.deepEqual(v.sheet!.notes, [{ code: "fb.formsEntered" }]);
    }
    if (s === 7) {
      assert.ok(e.intervalDays >= 1, "learned");
      assert.deepEqual(v.sheet!.notes, [{ code: "fb.completed", days: e.intervalDays }]);
    }
    assert.equal(h.spoken.at(-1), "kam, ist gekommen");
  }
});

test("a past card with an irregular slot: the sittings of 1a and 4a ask it, its forms the options", async () => {
  const h = await boot();
  const steps: [number, string][] = [
    [0, "0"],
    [1, "pc"],
    [2, "pp"],
    [3, "pt"],
    [4, "pf"],
    [5, "fc"],
    [6, "ft"],
    [7, "fs"],
  ];
  for (const [s, level] of steps) {
    if (h.value(h.app.run.state)) h.app.run.close();
    h.app.debug!.setLevel(FAND, s);
    h.app.run.start("learn");
    const ex = view(h).ex!;
    assert.equal(ex.level, level, `step ${s}`);
    if (level === "fc") {
      const fc = exOf(h, "fc");
      assert.deepEqual([fc.slot, fc.target, fc.sit.slots], ["du", "fandest", ["du"]]);
      assert.deepEqual(fc.options.map((o) => o.text).sort(), ["fand", "fanden", "fandest", "fandet"]);
    }
    const lv: Record<string, string> = { fc: "1a", ft: "4a" };
    if (lv[level]) assert.deepEqual(view(h).badge, { kind: "level", random: false, n: lv[level], name: level });
    answerRight(h);
    const e = h.S.learn.progress[FAND]!;
    if (s === 0) continue;
    assert.equal(view(h).fb!.correct, true, `step ${s}`);
    if (s < 7) assert.equal(e.step, s + 1, `step ${s} → ${s + 1}`);
    else assert.ok(e.intervalDays >= 1);
  }
  // the sitting's sheet: the Präteritum table with what was answered
  h.app.run.close();
  h.app.debug!.setLevel(FAND, 6);
  h.app.run.start("learn");
  assert.equal(h.app.run.submitSlot("fandst"), null, "the regular form of an irregular slot is no answer here");
  assert.equal(view(h).fb, null);
  assert.equal(exOf(h, "ft").sit.shown, true);
  h.app.run.sitNext();
  const sh = view(h).sheet!;
  assert.deepEqual(sh.table, { kind: "results", results: { du: { ok: false, given: "fandst" } } });
});

test("step 7 asks Präteritum and Perfekt sentences in turn; a Perfekt has two gaps, a wrong helper is wrong", async () => {
  const h = await boot();
  const seen = new Map<string, Of<"fs">>();
  for (let right = 0; right < 10 && seen.size < 2; right++) {
    if (h.value(h.app.run.state)) h.app.run.close();
    h.app.debug!.setLevel(KAM, 7);
    h.S.learn.progress[KAM] = { ...h.S.learn.progress[KAM]!, answers: right, wrongAnswers: 0 };
    h.app.run.start("learn");
    const ex = exOf(h, "fs");
    seen.set(ex.tense!, ex);
  }
  const pret = seen.get("pret")!;
  const perf = seen.get("perf")!;
  assert.equal(pret.targets.length, 1);
  assert.equal(F.pastSlotOf(pret.targets.join(" "), wordOf(h, KAM))!.tense, "pret");
  assert.equal(perf.targets.length, 2, "the helper and the participle");
  assert.equal(perf.targets[1], "gekommen");

  // a Perfekt sentence: the wrong helper with the right participle is wrong (no "another word" retry)
  for (let right = 0; right < 10; right++) {
    if (h.value(h.app.run.state)) h.app.run.close();
    h.app.debug!.setLevel(KAM, 7);
    h.S.learn.progress[KAM] = { ...h.S.learn.progress[KAM]!, answers: right, wrongAnswers: 0 };
    h.app.run.start("learn");
    if (exOf(h, "fs").tense === "perf") break;
  }
  const ex = exOf(h, "fs");
  const helper = ex.targets[0]!;
  assert.equal(h.app.run.submitGaps(["hat", "gekommen"], -1), null);
  const v = view(h);
  assert.equal(v.fb!.correct, false);
  assert.deepEqual(v.sheet!.compare, { given: "hat … gekommen", right: `${helper} … gekommen`, lang: "de" });
  assert.deepEqual(v.sheet!.table, { kind: "slot", need: ex.slot, perf: true }, "the Perfekt row marked");
  // the infinitive is the bulb's second stage: the present card's
  assert.equal(wordOf(h, KAM).of!.w, "kommen");
});

test("step 7 of hieß: du hießest and hießt both right; a Präteritum sentence's table marks the person", async () => {
  const h = await boot();
  let ex: Of<"fs"> | null = null;
  for (let right = 0; right < 10; right++) {
    if (h.value(h.app.run.state)) h.app.run.close();
    h.app.debug!.setLevel(HIESS, 7);
    h.S.learn.progress[HIESS] = { ...h.S.learn.progress[HIESS]!, answers: right, wrongAnswers: 0 };
    h.app.run.start("learn");
    ex = exOf(h, "fs");
    if (ex.targets[0] === "hießest") break;
  }
  assert.equal(ex!.targets[0], "hießest");
  assert.equal(h.app.run.submitGaps(["hiesst"], -1), null);
  assert.equal(view(h).fb!.correct, true, "hießt for hießest, ß typed as ss");
  h.app.run.close();
  h.app.debug!.setLevel(HIESS, 7);
  h.S.learn.progress[HIESS] = { ...h.S.learn.progress[HIESS]!, answers: 0, wrongAnswers: 0 };
  h.app.run.start("learn");
  const fs = exOf(h, "fs");
  h.app.run.dontKnow();
  assert.deepEqual(view(h).sheet!.table, { kind: "slot", need: fs.slot, perf: fs.tense === "perf" });
});

test("levels 3 and 4 typed: case and spaces free; another form wrong with a note; a wrong helper wrong", async () => {
  const h = await boot();
  h.startOne(KAM, "pf", "learn");
  assert.equal(h.app.run.submitTyped("  "), "  ", "empty: a note, the text kept");
  assert.equal(exOf(h, "5a").note, "ex.empty");
  assert.equal(h.app.run.submitTyped("hat gekommen"), null);
  let v = view(h);
  assert.equal(v.fb!.correct, false);
  assert.equal(v.fb!.wrongForm, false);
  assert.deepEqual(v.sheet!.compare, { given: "hat gekommen", right: "ist gekommen", lang: "de" });
  assert.equal(v.sheet!.table, null);

  h.startOne(KAM, "pf", "learn");
  h.app.run.submitTyped("Ist  Gekommen");
  assert.equal(view(h).fb!.correct, true);

  h.startOne(KAM, "pf", "learn");
  h.app.run.submitTyped("gekommen");
  v = view(h);
  assert.equal(v.fb!.correct, false, "the participle alone lacks the helper");
  assert.deepEqual(v.sheet!.notes[0], { code: "ex.forms.wrongForm" });

  h.startOne(KAM, "pt", "learn");
  h.app.run.submitTyped("kamen");
  v = view(h);
  assert.equal(v.fb!.correct, false);
  assert.equal(v.fb!.wrongForm, true);
  assert.deepEqual(v.sheet!.compare, { given: "kamen", right: "kam", lang: "de" });

  h.startOne(`${SET}:heissen-past`, "pt", "learn");
  h.app.run.submitTyped("hiess");
  assert.equal(view(h).fb!.correct, true, "ß typed as ss");
});

test("the sheet: the head line's word, the right form after a wrong choice, the sentence", async () => {
  const h = await boot();
  h.startOne(KAM, "pp", "learn");
  const ex = exOf(h, "1");
  h.app.run.choose(ex.options.findIndex((o) => !o.ok));
  const v = view(h);
  assert.equal(v.fb!.correct, false);
  assert.deepEqual(v.sheet!.compare, { given: ex.options.find((o) => !o.ok)!.text, right: "ist gekommen", lang: "de" });
  assert.equal(v.sheet!.sentence!.text, "Wir [[sind]] mit dem Zug [[gekommen]].", "a Perfekt sentence for the Perfekt");
  assert.equal(F.headOf(v.ex!.word), "kam · ist gekommen");
  assert.equal(F.headOf(wordOf(h, BUCH)), "buchstabierte · hat buchstabiert");
  // "I know this" names the head line in its toast
  h.app.run.close();
  h.startOne(BUCH, "pc", "learn");
  h.app.run.knowNow();
  assert.equal(h.value(h.app.shell.state).toast!.code, "known.toast");
  assert.equal((h.value(h.app.shell.state).toast as { word: string }).word, "buchstabierte · hat buchstabiert");
});

test("drills: the forms topic asks the Präteritum slots of a learned past card, du ___ (finden, Prät.)", async () => {
  const h = await boot();
  h.S.learn.progress[FAND] = learned();
  h.app.shell.route("#drills");
  h.app.run.startDrill("forms");
  const v = view(h);
  assert.equal(v.mode, "drill");
  const ex = exOf(h, "ft");
  assert.equal(ex.id, FAND);
  assert.deepEqual(ex.sit.slots, [ex.slot]);
  assert.equal(ex.target, wordOf(h, FAND).pret![ex.slot]);
  assert.deepEqual(v.badge, { kind: "drill", topic: "forms" });
  const slot = ex.slot;
  h.app.run.submitSlot("findete");
  assert.equal(view(h).fb!.correct, false);
  assert.deepEqual(view(h).sheet!.table, { kind: "slot", need: slot, perf: false });
  assert.deepEqual(h.S.drills.forms![`${FAND}|${slot}`], { answers: 1, wrongAnswers: 1, lastDay: TODAY, lastWrong: 1 });
  assert.equal(h.S.learn.progress[FAND]?.answers, 8, "a drill leaves learn as it is");
});

test("tapping kam in a sentence leads to the past card; the helper does not", async () => {
  const h = await boot();
  h.app.shell.route("#words");
  h.app.words.open(FAND); // "Ich [[fand]] den Brief, als ich nach Hause kam."
  h.app.peek.open("kam", { start: false, mark: false, own: FAND });
  assert.deepEqual(
    h.value(h.app.peek.state)!.words.map((e) => e.word.id),
    [KAM],
  );
  h.app.peek.close();
  assert.equal(h.app.peek.knows("ist", { start: false, mark: false, own: FAND }), false);
  assert.equal(h.app.peek.knows("gekommen", { start: false, mark: false, own: FAND }), true);
});

test("the word pages link: the past card's infinitive to the present card, the present card's past line back", async () => {
  // the present card's group is off: the past card still shows it, and its page opens
  const h = await boot({
    storage: { "da1:v2:settings": `{"sets":{"${SET}":true},"groupsOff":{"${SET}:verben-1":true}}` },
  });
  h.app.shell.route("#words");
  assert.ok(!h.value(h.app.words.state).rows.some((r) => r.word.id === KOMMEN), "the present card is off");
  h.app.words.open(KAM);
  let card = h.value(h.app.words.state).card!;
  assert.deepEqual(card.word.of, { id: KOMMEN, w: "kommen", ru: "приходить / приезжать" });
  assert.equal(card.past, null);
  h.app.words.openLinked(`${SET}:finden`); // not this card's link: nothing
  assert.equal(h.value(h.app.words.state).card!.word.id, KAM);
  h.app.words.openLinked(KOMMEN);
  card = h.value(h.app.words.state).card!;
  assert.equal(card.word.id, KOMMEN);
  assert.deepEqual(card.past, { id: KAM, head: "kam · ist gekommen" });
  h.app.words.openLinked(KAM);
  assert.equal(h.value(h.app.words.state).card!.word.id, KAM);
  h.app.words.close();
  assert.equal(h.value(h.app.words.state).card, null, "back goes to the list");
  // the search finds a past card by either form
  h.app.words.search("gekommen");
  assert.deepEqual(
    h.value(h.app.words.state).rows.map((r) => r.word.id),
    [KAM],
  );
});

// The present card's step 7 or the past card's: the first one whose sentence asks a single gap of `tense` (a
// present verb: null).
function oneGap(h: H, id: string, tense: "pret" | null): Of<"fs"> {
  for (let right = 0; right < 10; right++) {
    if (h.value(h.app.run.state)) h.app.run.close();
    h.app.debug!.setLevel(id, 7);
    h.S.learn.progress[id] = { ...h.S.learn.progress[id]!, answers: right, wrongAnswers: 0 };
    h.app.run.start("learn");
    const ex = exOf(h, "fs");
    if (ex.sentence && ex.targets.length === 1 && ex.tense === tense) return ex;
  }
  return assert.fail(`no one-gap sentence of ${id}`);
}

test("the other tense of the same verb is the right word in the wrong form: a mistake, no 'another word' retry", async () => {
  const h = await boot();
  // kommen's present sentence, kam typed
  oneGap(h, KOMMEN, null);
  assert.equal(h.app.run.submitGaps(["kam"], -1), null);
  let v = view(h);
  assert.equal(v.ex!.retried, false, "no retry");
  assert.equal(v.fb!.correct, false);
  assert.equal(v.fb!.wrongForm, true);
  assert.deepEqual(v.sheet!.notes[0], { code: "ex.forms.wrongForm" });
  // kommen's past card, its Präteritum gap, kommt typed
  oneGap(h, KAM, "pret");
  assert.equal(h.app.run.submitGaps(["kommt"], -1), null);
  v = view(h);
  assert.equal(v.ex!.retried, false, "no retry");
  assert.equal(v.fb!.correct, false);
  assert.equal(v.fb!.wrongForm, true);
  // the Perfekt typed at the Präteritum's level 3, the present at the Perfekt's level 4: a wrong form
  h.startOne(KAM, "pt", "learn");
  h.app.run.submitTyped("ist gekommen");
  assert.equal(view(h).fb!.wrongForm, true);
  h.startOne(KAM, "pf", "learn");
  h.app.run.submitTyped("kommt");
  assert.equal(view(h).fb!.wrongForm, true);
  // another verb of the sets still gets its retry
  oneGap(h, KAM, "pret");
  h.app.run.submitGaps(["fand"], -1);
  assert.equal(exOf(h, "fs").note, "ex.otherWord");
  assert.equal(view(h).fb, null);
});

test("a past form tapped leads to the past card first, also when its present card lists it", async () => {
  const set = pastSet();
  const kommen = set.words.find((w) => w.id === "kommen")!;
  kommen.forms = ["gekommen", "kam"]; // as the built-in forms of a verb list its participle
  const h = await boot({ builtins: [{ file: set, default: true }] });
  h.app.shell.route("#words");
  h.app.words.open(FAND);
  for (const word of ["gekommen", "kam"]) {
    h.app.peek.open(word, { start: false, mark: false, own: FAND });
    assert.deepEqual(
      h.value(h.app.peek.state)!.words.map((e) => e.word.id),
      [KAM, KOMMEN],
      word,
    );
    h.app.peek.close();
  }
});

test("the sheet after a wrong Perfekt or Präteritum (levels 1–4) shows a sentence of the asked tense", async () => {
  const h = await boot();
  for (const [level, typed, text] of [
    ["pf", "hat gekommen", "Wir [[sind]] mit dem Zug [[gekommen]]."],
    ["pt", "kamen", "Er [[kam]] gestern spät nach Hause."],
  ] as const) {
    h.startOne(KAM, level, "learn");
    h.app.run.submitTyped(typed);
    assert.equal(view(h).sheet!.sentence!.text, text, level);
  }
  h.startOne(KAM, "pp", "learn");
  const ex = exOf(h, "1");
  h.app.run.choose(ex.options.findIndex((o) => !o.ok));
  assert.equal(view(h).sheet!.sentence!.text, "Wir [[sind]] mit dem Zug [[gekommen]].");
});

test("a separable present verb's gaps: the past card's Präteritum is a wrong form, its Perfekt helper is not", async () => {
  const set = pastSet();
  set.words.push(
    {
      id: "ankommen",
      group: "verben-1",
      w: "ankommen",
      ru: "прибывать",
      pos: "verb",
      conj: { ich: "komme an", du: "kommst an", er: "kommt an", wir: "kommen an", ihr: "kommt an" },
      ex: [["Der Zug [[kommt]] um acht [[an]].", "Поезд прибывает в восемь."]],
    },
    {
      id: "ankommen-past",
      group: "vergangenheit-1",
      w: "kam an",
      ru: "прибыл",
      pos: "past",
      of: "ankommen",
      pret: { ich: "kam an", du: "kamst an", er: "kam an", wir: "kamen an", ihr: "kamt an" },
      aux: "sein",
      pp: "angekommen",
      wrong: { pret: ["kommte an"], perf: ["hat angekommen"] },
      ex: [["Der Zug [[kam]] um acht [[an]].", "Поезд прибыл в восемь."]],
    },
  );
  const h = await boot({ builtins: [{ file: set, default: true }] });
  const AN = `${SET}:ankommen`;
  const gaps = (values: string[]) => {
    if (h.value(h.app.run.state)) h.app.run.close();
    h.app.debug!.setLevel(AN, 7);
    h.app.run.start("learn");
    assert.equal(exOf(h, "fs").targets.length, 2);
    assert.equal(h.app.run.submitGaps(values, -1), null);
    return view(h).fb!;
  };
  let fb = gaps(["kam", "an"]);
  assert.deepEqual([fb.correct, fb.wrongForm], [false, true], "the other tense: a wrong form");
  fb = gaps(["ist", "an"]);
  assert.deepEqual([fb.correct, fb.wrongForm], [false, false], "a Perfekt helper is no form of the present verb");
});
