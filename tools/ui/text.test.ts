// Text made from the app's codes and values (src/ui/text.ts, Decision 6 of the phase-5 plan): each helper writes
// the string app.js writes at the same call site, in Russian, and in English after a change of language.
// Usage: node --import ./tools/ts-register.mjs --test tools/ui/text.test.ts   (or `make test`)
import assert from "node:assert/strict";
import test, { afterEach } from "node:test";
import { CODES } from "../../src/app/codes.ts";
import type { NoteCode, SheetHead, SheetNote } from "../../src/app/codes.ts";
import type { Word } from "../../src/domain/types.ts";
import { setLang, t } from "../../src/i18n/i18n.ts";
import { harness } from "../app/harness.ts";
import {
  badgeText,
  drillName,
  learnedOf,
  noteText,
  sheetHeadText,
  sheetNoteText,
  titleOf,
  toastText,
  verbTag,
} from "../../src/ui/text.ts";

// a test that switches the language leaves Russian for the next, also when it fails
afterEach(() => setLang("ru"));

test("toast texts as app.js writes them (toast)", () => {
  assert.equal(
    toastText({ code: "known.toast", word: "der Tag", days: 3, undo: "known" }),
    "der Tag: выучено, вернётся через 3 дня",
  );
  assert.equal(toastText({ code: "card.reset.toast", word: "der Tag", undo: "reset" }), "der Tag: снова новое");
  assert.equal(toastText({ code: "peek.none", word: "ging" }), t("peek.none", { word: "ging" }));
  assert.equal(toastText({ code: "set.import.sets", n: 2 }), t("set.import.sets", { n: 2 }));
  assert.equal(
    toastText({ code: "sets.saveFail", why: "QuotaExceededError" }),
    t("sets.saveFail", { why: "QuotaExceededError" }),
  );
  assert.equal(toastText({ code: "reset.toast" }), t("reset.toast"));
  assert.equal(toastText({ code: "level.badge", id: "a1-core:w0001", label: "5a" }), "a1-core:w0001 → Уровень 5a");
  setLang("en");
  assert.equal(
    toastText({ code: "known.toast", word: "der Tag", days: 1, undo: "known" }),
    "der Tag: learned, back in 1 day",
  );
});

test("a set's title in the interface language, else the fallback (titleOf)", () => {
  assert.equal(titleOf({ ru: "Р", en: "E" }, "x"), "Р");
  assert.equal(titleOf("", "x"), "x");
  setLang("en");
  assert.equal(titleOf({ ru: "Р", en: "E" }, "x"), "E");
});

test("a set's learned words: learned and mastered of all (learnedOf)", () => {
  const c = { fresh: 5, learning: 3, learned: 2, mastered: 4, total: 14 };
  assert.equal(learnedOf(c), "выучено 6 из 14");
  setLang("en");
  assert.equal(learnedOf(c), t("home.setLearned", { n: 6, total: 14 }));
});

test("a drill topic's name, or its key when it has none (drillName)", () => {
  assert.equal(drillName("articles"), "Артикли");
  assert.equal(drillName("nope"), "drill.nope");
  setLang("en");
  assert.equal(drillName("forms"), "Verb forms");
});

test("the badge, the notes and the sheet as app.js writes them (badge, feedbackHTML)", () => {
  assert.equal(badgeText({ kind: "level", random: false, n: "5a", name: "5a" }), "Уровень 5a · Вспомнить");
  assert.equal(badgeText({ kind: "level", random: false, n: "0", name: "0" }), "Уровень 0 · Карточка");
  // a forms word's level of its step under the name of its exercise
  assert.equal(badgeText({ kind: "level", random: false, n: "1a", name: "fc" }), "Уровень 1a · Формы");
  assert.equal(badgeText({ kind: "level", random: true, n: "5", name: "5" }), "RANDOM · Уровень 5");
  assert.equal(badgeText({ kind: "art" }), "Артикль");
  assert.equal(badgeText({ kind: "drill", topic: "forms" }), "Формы глаголов");
  assert.equal(badgeText({ kind: "drill", topic: "articles" }), drillName("articles"));

  const notes: SheetNote[] = [
    { code: "fb.completed", days: 1 },
    { code: "ex.forms.wrongForm" },
    { code: "fb.entered" },
    { code: "fb.formsEntered" },
    { code: "fb.dropped" },
    { code: "fb.relearn" },
    { code: "sit.passed" },
    { code: "sit.again" },
  ];
  assert.equal(sheetNoteText(notes[0]!), "Слово выучено: вернётся через 1 день.");
  assert.equal(sheetNoteText({ code: "fb.completed", days: 5 }), "Слово выучено: вернётся через 5 дней.");
  for (const n of notes.slice(1)) assert.equal(sheetNoteText(n), t(n.code));
  const heads: SheetHead[] = ["fb.right", "fb.wrong", "fb.unknown", "sit.right", "sit.wrong"];
  for (const h of heads) assert.equal(sheetHeadText(h), t(h));
  assert.equal(sheetHeadText("fb.right"), "Верно!");
  const noteCodes = CODES.filter((c): c is NoteCode => c.startsWith("ex."));
  assert.equal(noteCodes.length, 8);
  for (const c of noteCodes) assert.equal(noteText(c), t(c));
  assert.equal(noteText("ex.pickArticle"), "Сначала выберите артикль");

  setLang("en");
  assert.equal(badgeText({ kind: "level", random: false, n: "5a", name: "5a" }), "Level 5a · Recall");
  assert.equal(sheetNoteText({ code: "fb.completed", days: 1 }), "Word learned: it comes back in 1 day.");
  assert.equal(noteText("ex.empty"), t("ex.empty"));
});

test("the marker of a regular or a vowel-change verb after its infinitive (wordHead)", async () => {
  const h = await harness({ storage: { "da1:v2:settings": '{"sets":{"kurs-herbst":true,"verben-test":true}}' } });
  const word = (w: string): Word => h.app.debug!.words().find((x) => x.w === w)!;
  assert.equal(verbTag(word("arbeiten")), "(прав.)");
  assert.equal(verbTag(word("fahren")), `(${word("fahren").vc!.pattern})`);
  assert.equal(verbTag(word("sein")), "");
  assert.equal(verbTag(word("Wohnung")), "");
  setLang("en");
  assert.equal(verbTag(word("arbeiten")), t("forms.reg"));
});
