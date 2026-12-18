// The run's answering commands: a choice tapped, "check" of the vowels, the letters and a sentence's word order, an
// article, the typed answers (a word, a sitting's form, a verb's gaps, a sentence card's blanks and sentence), "don't
// know" and the card's "next". The rules that judge an answer are the domain's (exercises.ts, forms.ts); here they
// are applied to the exercise on the screen: a note or one more try keeps it open, an answer goes to the flow
// (flow.record, flow.recordSlot). Each command does nothing where its button or key is not there, and ends with the
// change signal.
import * as X from "../domain/exercises.ts";
import * as F from "../domain/forms.ts";
import { hintKey } from "./catalog.ts";
import type { Ctx } from "./context.ts";
import { PAST_LEVELS } from "./exercise.ts";
import type { Exercise } from "./exercise.ts";
import type { Flow, Of } from "./flow.ts";
import { isSitting } from "./flow.ts";
import { checkable } from "./inputs.ts";
import type { Run } from "./run.ts";

export type Answers = Pick<
  Run,
  | "cardNext"
  | "dontKnow"
  | "choose"
  | "fchoose"
  | "checkVowels"
  | "checkTiles"
  | "checkOrder"
  | "article"
  | "artAnswer"
  | "submitTyped"
  | "submitSlot"
  | "submitGaps"
  | "submitBlanks"
  | "submitSentence"
>;

// Where the fields of a gaps answer go on (Run.submitGaps): the focus, and whether they keep what was typed.
type GapsOut = { keep: boolean; focus: number } | null;

export function createAnswers(c: Ctx, flow: Flow): Answers {
  const { state, S, hub } = c;
  const { asked } = flow;

  // One more try after "another word fits here": the note and, where there is one, the sentence's translation.
  function otherWordRetry(ex: Of<"5" | "fs">): void {
    ex.retried = true;
    const s = ex.sentence;
    const hint = s && c.catalog.translation(ex.id, s.idx);
    if (hint) state.hints.add(hintKey(ex.id, s.idx));
    // a verb's sentence: the bulb starts again, with the translation the note points to open; the switch `tr` stays
    // as it is (the learner did not open it)
    if (ex.screen === "fs") ex.infOpen = false;
    ex.note = hint ? "ex.otherWord" : "ex.otherWordNoHint";
  }

  // A word's answer with the article where one is asked (levels 3 and 4, and 5 and 5a; DESIGN 20). The drills never
  // forgive (20.1). `word` is the word as answered.
  function answerWithArticle(ex: Exercise, wordOk: boolean, word: string): void {
    const a = X.answerWithArticle(ex.word, {
      wordOk,
      given: word,
      askArticle: ex.askArticle,
      article: ex.article,
      forgive: !!S.settings.forgiveArticle && state.run?.mode !== "drill",
    });
    // the picked article is a skill's answer of its own (DESIGN 24); a drill counts its item instead
    const articleOk = ex.askArticle && ex.article ? X.articleRight(ex.word, ex.article) : undefined;
    flow.record(a.ok, { given: a.given, forgiven: a.forgiven, articleOk });
  }

  // The typed word (5a) or the word in the gap (5), judged by X.judgeTyped; a past card's levels 3 and 4 (pt, pf:
  // drawn as 5a) go to pastAnswer. Returns the text the field keeps while the exercise stays open.
  function typedAnswer(ex: Of<"5" | "5a">, typed: string): string | null {
    if (PAST_LEVELS[ex.level]) return pastAnswer(ex, typed);
    const { catalog } = c;
    const { article, result } = X.judgeTyped(typed, {
      target: ex.target,
      word: ex.word,
      forms: catalog.formsOf(ex.word),
      others: catalog.synonymsOf(ex.word),
      askArticle: ex.askArticle,
      article: ex.article,
      retried: ex.retried,
      fitsOther: ex.screen === "5" ? (text) => F.otherWords(catalog.lookup, text, ex.id).length > 0 : null,
    });
    // an article typed in front of the word is the pick (DESIGN 21): the note asking for one goes
    if (article) {
      ex.article = article;
      if (ex.note === "ex.pickArticle") ex.note = null;
    }
    switch (result.kind) {
      case "note":
        ex.note = result.why === "empty" ? "ex.empty" : "ex.pickArticle";
        return typed;
      case "retry":
        if (result.why !== "otherWord") {
          ex.retried = true;
          ex.note = result.why === "form" ? "ex.form" : "ex.synonym";
        } else if (ex.screen === "5") otherWordRetry(ex); // only level 5 asks fitsOther
        return "";
      case "answer":
        ex.typed = typed;
        answerWithArticle(ex, result.ok, result.word);
        return null;
    }
  }

  // A past card's form of er typed (DESIGN 16.2, levels 3 and 4): judged as typed answers are (case, ä/ae, ß/ss);
  // the Perfekt wants the helper and the participle, and a wrong helper is wrong. Another form of the card is wrong,
  // with a note, as in the forms typing; empty gets a note.
  function pastAnswer(ex: Of<"5" | "5a">, typed: string): string | null {
    const v = F.judgeForm(typed, [ex.target], c.catalog.verbForms(ex.word));
    if (v === "empty") {
      ex.note = "ex.empty";
      return typed;
    }
    ex.typed = typed;
    flow.record(v === "ok", { given: typed.trim(), wrongForm: v === "form" });
    return null;
  }

  // A typed form in a sitting (step 6, a drill). Another form of the verb is wrong, with a note (DESIGN 11.2). Enter
  // on a slot whose right form is shown goes on.
  function slotAnswer(ex: Of<"ft">, typed: string): string | null {
    if (ex.sit.shown) {
      flow.nextSlot();
      return null;
    }
    const v = F.judgeSlot(typed, {
      word: ex.word,
      slot: ex.slot,
      target: ex.target,
      forms: c.catalog.verbForms(ex.word),
    });
    if (v === "empty") {
      ex.note = "ex.empty";
      return typed;
    }
    ex.typed = typed;
    ex.verdict = v;
    ex.note = v === "form" ? "ex.forms.wrongForm" : null;
    flow.recordSlot(v === "ok", typed.trim());
    return null;
  }

  // An empty gap or blank before the answer (X.emptyGap): the focus goes to it, with a note where it gets one;
  // null when every one is filled.
  function emptyGap(ex: Of<"fs" | "sg">, values: readonly string[], from: number): GapsOut {
    const empty = X.emptyGap(values, from);
    if (!empty) return null;
    if (empty.note) ex.note = values.length > 1 ? "ex.forms.fill" : "ex.empty";
    return { keep: true, focus: empty.at };
  }

  // Step 7: the gaps of a sentence (two for a separable verb or a Perfekt), judged by F.judgeGaps.
  function gapsAnswer(ex: Of<"fs">, values: readonly string[], from: number): GapsOut {
    const { catalog } = c;
    const empty = emptyGap(ex, values, from);
    if (empty) return empty;
    const v = F.judgeGaps(values, {
      word: ex.word,
      slot: ex.slot,
      targets: ex.targets,
      target: ex.target,
      pret: ex.tense === "pret",
      forms: ex.targets.length > 1 ? catalog.verbParts(ex.word) : catalog.verbForms(ex.word),
    });
    // The gap may fit another verb: what was typed (the pair together) is no form of this verb but a word of the
    // sets. The first time that is no mistake: a note, the translation, one more try (DESIGN 11.2).
    if (!v.ok && !v.ofThisVerb && !ex.retried && ex.sentence && F.otherWords(catalog.lookup, values[0], ex.id).length) {
      otherWordRetry(ex);
      return { keep: false, focus: 0 }; // the fields are drawn empty; the focus goes to the first
    }
    ex.typedGaps = [...values];
    flow.record(v.ok, { given: values.map((x) => x.trim()).join(" … "), wrongForm: v.wrongForm });
    return null;
  }

  // A sentence card's blanks (level 3), judged by X.checkBlanks.
  function blanksAnswer(ex: Of<"sg">, values: readonly string[], from: number): GapsOut {
    const empty = emptyGap(ex, values, from);
    if (empty) return empty;
    const { ok, typos, given } = X.checkBlanks(ex.word.w, ex.blanks, values);
    ex.typedBlanks = [...values];
    flow.record(ok, { given, typos });
    return null;
  }

  // A sentence card's typed sentence (levels 4 and 5): the check of 15.3; empty gets a note.
  function sentenceAnswer(ex: Of<"sh" | "sw">, typed: string): string | null {
    if (!typed.trim()) {
      ex.note = "ex.empty";
      return typed;
    }
    const { ok, typos } = X.checkSentence(typed, ex.word.w);
    ex.typed = typed;
    flow.record(ok, { given: typed.trim(), typos });
    return null;
  }

  // A typed answer's command: on its screens only, with the change signal.
  function typed<S extends Exercise["screen"], A extends unknown[], R>(
    screens: S[],
    answer: (ex: Of<S>, ...args: A) => R,
  ): (...args: A) => R | null {
    return (...args) => {
      const ex = asked(...screens);
      if (!ex) return null;
      const out = answer(ex, ...args);
      hub.changed();
      return out;
    };
  }

  return {
    cardNext() {
      if (state.peek || state.run?.ex?.screen !== "0") return;
      flow.record(true);
      hub.changed();
    },
    dontKnow() {
      const ex = state.run?.ex;
      if (state.peek || !ex || ex.screen === "0") return; // the card has no "don't know"
      if (isSitting(ex)) flow.recordSlot(false);
      else flow.record(false, { unknown: true });
      hub.changed();
    },
    choose(i) {
      const r = state.run,
        ex = r?.ex;
      // the options lock with the sheet
      if (state.peek || (ex?.screen !== "1" && ex?.screen !== "sc") || r!.fb || !ex.options[i]) return;
      ex.picked = i;
      const o = ex.options[i];
      flow.record(o.ok, { given: o.text });
      hub.changed();
    },
    fchoose(i) {
      const r = state.run,
        ex = r?.ex;
      if (state.peek || ex?.screen !== "fc" || r!.fb || ex.sit.shown || !ex.options[i]) return;
      ex.picked = i;
      const o = ex.options[i];
      flow.recordSlot(o.ok, o.text);
      hub.changed();
    },
    // "check": the whole word is judged once; empty blanks are wrong
    checkVowels() {
      const ex = asked("2");
      if (!ex || !checkable(ex)) return;
      const v = ex.vowels;
      const { ok } = X.judgeBlanks(v.filled, v.need);
      flow.record(ok, { given: ok ? null : X.enteredWord(v.chars, v.blanks, v.filled) });
      hub.changed();
    },
    checkTiles() {
      const ex = asked("3", "4");
      if (!ex || !checkable(ex)) return; // "check" waits for every slot
      if (ex.askArticle && !ex.article) {
        c.toast({ code: "ex.pickArticle" });
        return hub.changed();
      }
      const slots = X.placedLetters(ex.tiles, ex.tiles.used);
      answerWithArticle(ex, X.tilesRight(slots, ex.word.w), X.spelled(slots));
      hub.changed();
    },
    checkOrder() {
      const ex = asked("so");
      if (!ex || !checkable(ex)) return; // "check" waits for every tile
      const placed = ex.order.used.map((t) => ex.order.tiles[t!]!);
      flow.record(X.orderRight(placed, ex.word.w), { given: placed.join(" ") + ex.order.end });
      hub.changed();
    },
    article(a) {
      const ex = asked("3", "4", "5", "5a");
      if (!ex?.askArticle) return; // the articles show only where one is asked
      ex.article = a;
      if (ex.note === "ex.pickArticle") ex.note = null;
      hub.changed();
    },
    // the article exercise (DESIGN 13): the tap is the answer
    artAnswer(a) {
      const ex = asked("art");
      if (!ex) return;
      ex.article = a;
      const j = X.judgeArticle(ex.word, ex.article);
      flow.record(j.ok, { given: j.given });
      hub.changed();
    },
    submitTyped: typed(["5", "5a"], typedAnswer),
    submitSlot: typed(["ft"], slotAnswer),
    submitGaps: typed(["fs"], gapsAnswer),
    submitBlanks: typed(["sg"], blanksAnswer),
    submitSentence: typed(["sh", "sw"], sentenceAnswer),
  };
}
