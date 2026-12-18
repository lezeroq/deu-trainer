// Text made from the app's codes and values (src/ui/text.ts, Decision 6 of the phase-5 plan): each helper's string,
// in Russian, and in English after a change of language.
// Usage: node --import ./tools/ts-register.mjs --test tools/ui/text.test.ts   (or `make test`)
import assert from "node:assert/strict";
import test, { afterEach } from "node:test";
import { CODES } from "../../src/app/codes.ts";
import type { NoteCode, SheetHead, SheetNote } from "../../src/app/codes.ts";
import type { SetDiff } from "../../src/domain/sets.ts";
import type { Word } from "../../src/domain/types.ts";
import { setLang, t } from "../../src/i18n/i18n.ts";
import { harness } from "../app/harness.ts";
import {
  accuracyText,
  badgeText,
  calendarNoteText,
  changesText,
  drillName,
  drillsLine,
  drillTopicText,
  formsBulb,
  gapLabel,
  infinitiveText,
  learnedOf,
  levelBarText,
  noteText,
  posText,
  problemText,
  setLineText,
  setsMessageText,
  sheetHeadText,
  sheetNoteText,
  slotLabel,
  sourceText,
  statusText,
  textAround,
  titleOf,
  toastText,
  verbTag,
} from "../../src/ui/text.ts";

// a test that switches the language leaves Russian for the next, also when it fails
afterEach(() => setLang("ru"));

test("toast texts (toast)", () => {
  assert.equal(
    toastText({ code: "known.toast", word: "der Tag", days: 3, undo: "known" }),
    "der Tag: выучено, вернётся через 3 дня",
  );
  assert.equal(toastText({ code: "card.reset.toast", word: "der Tag", undo: "reset" }), "der Tag: снова новое");
  // a sentence card is quoted
  assert.equal(
    toastText({ code: "known.toast", word: "Ich habe es eilig.", days: 3, undo: "known", sentence: true }),
    "«Ich habe es eilig.»: выучено, вернётся через 3 дня",
  );
  assert.equal(
    toastText({ code: "card.reset.toast", word: "Kommst Du mit?", undo: "reset", sentence: true }),
    "«Kommst Du mit?»: снова новое",
  );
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
  assert.equal(
    toastText({ code: "known.toast", word: "Kommst Du mit?", days: 1, undo: "known", sentence: true }),
    "“Kommst Du mit?”: learned, back in 1 day",
  );
});

test("the German of a note in its own element: the text around the placeholder (textAround, fb.article)", () => {
  assert.deepEqual(textAround("fb.article", "word"), ["Артикль: ", ""]);
  assert.deepEqual(textAround("known.toast", "word", { days: "1 день" }), ["", ": выучено, вернётся через 1 день"]);
  setLang("en");
  assert.deepEqual(textAround("fb.article", "word"), ["Article: ", ""]);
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

test("the Drills button's line: the open topics, then speaking practice, also alone (drillsLine)", () => {
  assert.equal(drillsLine(["articles", "forms"]), "Артикли · Формы глаголов · Разговорная практика A1");
  assert.equal(drillsLine([]), "Разговорная практика A1");
});

test("a drill topic's words and the items answered wrong (viewDrills)", () => {
  assert.equal(drillTopicText({ words: 1, missed: 0 }), "1 слово");
  assert.equal(drillTopicText({ words: 23, missed: 2 }), "23 слова · с ошибкой: 2");
  assert.equal(drillTopicText({ words: 125, missed: 0 }), "125 слов");
  setLang("en");
  assert.equal(drillTopicText({ words: 5, missed: 1 }), `5 words · ${t("drills.missed", { n: 1 })}`);
});

test("the badge, the notes and the sheet (badge, sheet)", () => {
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

test("the sitting's sheet and the slot prompt (sheet, slotPrompt)", async () => {
  // the heads and notes of a sitting's sheet
  assert.equal(sheetHeadText("sit.right"), "Все формы верно!");
  assert.equal(sheetHeadText("sit.wrong"), "Не все формы верно");
  assert.equal(sheetHeadText("fb.wrong"), "Неверно"); // the third mistake of the step
  assert.equal(sheetNoteText({ code: "sit.passed" }), "Уровень пройден.");
  assert.equal(sheetNoteText({ code: "fb.formsEntered" }), "Дальше — формы в предложениях.");
  assert.equal(sheetNoteText({ code: "sit.again" }), "Слово вернётся, и эти формы нужно будет пройти ещё раз.");
  assert.equal(sheetNoteText({ code: "fb.dropped" }), "Слово вернулось на уровень ниже.");

  // a sitting of sein answered all right: the sheet's head and notes as the old page shows them
  const h = await harness({ storage: { "da1:v2:settings": '{"sets":{"kurs-herbst":true,"verben-test":true}}' } });
  const sein = h.app.debug!.words().find((x) => x.w === "sein")!;
  h.app.debug!.setLevel(sein.id, 5);
  h.app.run.start("learn");
  for (let ex = h.value(h.app.run.state)!.ex; ex?.screen === "fc"; ex = h.value(h.app.run.state)!.ex) {
    if (h.value(h.app.run.state)!.fb) break;
    h.app.run.fchoose(ex.options.findIndex((o) => o.ok));
  }
  const sheet = h.value(h.app.run.state)!.sheet!;
  assert.equal(sheetHeadText(sheet.head), "Все формы верно!");
  assert.deepEqual(sheet.notes.map(sheetNoteText), ["Уровень пройден."]);

  // "du ___ (sein)": the person, the gap, the infinitive; the chips name the persons alike
  assert.deepEqual((["ich", "du", "er", "wir", "ihr"] as const).map(slotLabel), [
    "ich",
    "du",
    "er/sie/es",
    "wir / sie / Sie",
    "ihr",
  ]);
  assert.equal(infinitiveText(sein), "(sein)");
  // the fields of a verb's sentence: two gaps by number, one as the form of the verb
  assert.equal(gapLabel(0, 2), "Пропуск 1");
  assert.equal(gapLabel(1, 2), "Пропуск 2");
  assert.equal(gapLabel(0, 1), "Форма глагола");
  // the verb's bulb (DESIGN 11.2, 18): the translation, then the verb, then a switch of the translation; without a
  // translation the verb at once, then used up
  assert.deepEqual(formsBulb(true, false, false), { pressed: false, used: false, label: "Перевод предложения" });
  assert.deepEqual(formsBulb(true, true, false), { pressed: true, used: false, label: "Какой глагол" });
  assert.deepEqual(formsBulb(true, true, true), { pressed: true, used: false, label: "Перевод предложения" });
  assert.deepEqual(formsBulb(true, false, true), { pressed: false, used: false, label: "Перевод предложения" });
  assert.deepEqual(formsBulb(false, false, false), { pressed: false, used: false, label: "Какой глагол" });
  assert.deepEqual(formsBulb(false, false, true), { pressed: true, used: true, label: "Подсказки открыты" });

  setLang("en");
  assert.equal(sheetHeadText("sit.right"), "Every form right!");
  assert.equal(sheetNoteText({ code: "sit.again" }), t("sit.again"));
  assert.equal(gapLabel(1, 2), "Gap 2");
  assert.equal(formsBulb(true, false, false).label, "Translation of the sentence");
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

test("a word's status (statusText)", () => {
  assert.equal(statusText({ kind: "new" }), "новое");
  assert.equal(statusText({ kind: "resting", mastered: true, due: "2026-12-24" }), "освоено · отдыхает до 24 декабря");
  assert.equal(statusText({ kind: "resting", mastered: false, due: "2027-01-03" }), "выучено · отдыхает до 3 января");
  assert.equal(statusText({ kind: "learning", level: "1a", learned: false }), "учу, уровень 1a");
  assert.equal(statusText({ kind: "learning", level: "5", learned: true }), "выучено · учу, уровень 5");
  setLang("en");
  assert.equal(
    statusText({ kind: "resting", mastered: false, due: "2026-12-24" }),
    "learned · resting until 24 December",
  );
});

test("a part of speech by its name, else as it is (posText)", () => {
  assert.equal(posText("noun"), "существительное");
  assert.equal(posText("xyz"), "xyz");
  setLang("en");
  assert.equal(posText("noun"), "noun");
});

// what diffSets counts when nothing changed
const NONE: SetDiff = { added: 0, removed: 0, changed: 0, groupsAdded: 0, groupsRemoved: 0, other: false, same: true };

test("what changed in a set (changesText)", () => {
  assert.equal(changesText(NONE), null);
  assert.equal(changesText({ ...NONE, same: false, added: 2, removed: 1 }), "+2 слова, −1 слово");
  assert.equal(
    changesText({ ...NONE, same: false, added: 5, changed: 1, groupsAdded: 1, groupsRemoved: 2 }),
    "+5 слов, 1 слово изменено, 1 новая группа, 2 группы удалены",
  );
  assert.equal(changesText({ ...NONE, same: false, other: true }), t("sets.change.other"));
  assert.equal(changesText({ ...NONE, same: false, other: true }), "названия или порядок");
  setLang("en");
  assert.equal(changesText({ ...NONE, same: false, added: 1, groupsAdded: 2 }), "+1 word, 2 new groups");
});

test("where a set comes from (sourceText)", () => {
  assert.equal(sourceText({ kind: "builtin" }), "встроенный");
  assert.equal(sourceText({ kind: "link", host: "raw.githubusercontent.com" }), "ссылка raw.githubusercontent.com");
  assert.equal(sourceText({ kind: "link", host: "x.org" }), t("sets.fromLink", { host: "x.org" }));
  assert.equal(sourceText({ kind: "file", name: "kurs.json" }), "файл kurs.json");
  setLang("en");
  assert.equal(sourceText({ kind: "file", name: "?" }), "file ?");
});

test("today's accuracy on the statistics, a dash without an exercise (viewStats)", () => {
  assert.equal(accuracyText(93), "93%");
  assert.equal(accuracyText(0), "0%");
  assert.equal(accuracyText(null), "–");
});

test("the note under the calendar: the picked day, a day without practice, the hint (viewStats)", () => {
  const stats = { timeMs: 754000, exercises: 40, ok: 37, new: 5, learned: 3, reviewed: 12 };
  assert.equal(
    calendarNoteText({ day: "2026-11-03", stats }),
    "3 ноября 2026 г.: 12 мин, упражнений: 40, выучено: 3, повторено: 12",
  );
  assert.equal(calendarNoteText({ day: "2026-11-03", stats: null }), "3 ноября 2026 г.: занятий не было");
  assert.equal(calendarNoteText(null), "Цвет — сколько слов выучено и повторено за день.");
  setLang("en");
  assert.equal(
    calendarNoteText({ day: "2026-11-03", stats }),
    "3 November 2026: 12 min, exercises: 40, learned: 3, reviewed: 12",
  );
  assert.equal(calendarNoteText({ day: "2026-11-03", stats: null }), "3 November 2026: no practice");
});

test("the labels under the levels' bars, the last one 5/5a (viewStats)", () => {
  assert.deepEqual([0, 1, 2, 3, 4, 5].map(levelBarText), ["0", "1", "2", "3", "4", "5/5a"]);
});

test("a problem of a set file (problemText)", () => {
  assert.equal(problemText({ code: "wordMissing", n: 2, word: "c", field: "ru" }), "Слово 2 (c): нет поля «ru»");
  assert.equal(problemText({ code: "tooBig", mb: 5 }), "Файл больше 5 МБ");
  assert.equal(problemText({ code: "title" }), "Нет «title»");
  setLang("en");
  assert.equal(problemText({ code: "wordMissing", n: 2, word: "c", field: "ru" }), "Word 2 (c): no “ru”");
});

test("the line under a set's title (setBlock)", () => {
  const counts = { fresh: 5, learning: 3, learned: 2, mastered: 4, total: 14 };
  assert.equal(setLineText({ kind: "loaded", counts, source: { kind: "builtin" } }), "выучено 6 из 14 · встроенный");
  assert.equal(setLineText({ kind: "problems", source: { kind: "file", name: "a.json" } }), "файл a.json");
  assert.equal(setLineText({ kind: "waiting", count: 1201 }), "1\u00a0201 слово · загружается…");
  setLang("en");
  assert.equal(setLineText({ kind: "waiting", count: 1 }), "1 word · loading…");
});

test("the Sets messages (setsMessage)", () => {
  const set = { id: "kurs-herbst", title: { ru: "Курс: осень", en: "Course: autumn" } };
  const bad = { text: "Набор не загружен, ничего не изменено:" };
  assert.deepEqual(
    setsMessageText({
      ok: false,
      code: "sets.bad",
      problems: [
        { code: "wordMissing", n: 2, word: "c", field: "ru" },
        { code: "more", count: 3 },
      ],
      errors: [],
    }),
    { ...bad, list: ["Слово 2 (c): нет поля «ru»", "…и ещё 3"] },
  );
  assert.deepEqual(setsMessageText({ ok: false, code: "sets.bad", problems: [], errors: ["NotReadableError"] }), {
    ...bad,
    list: ["NotReadableError"],
  });
  const only = (text: string) => ({ text, list: [] });
  assert.deepEqual(
    setsMessageText({ ok: false, code: "sets.otherId", id: "a", want: "b" }),
    only("В файле набор «a», а обновляется «b». Ничего не изменено."),
  );
  assert.deepEqual(
    setsMessageText({ ok: false, code: "sets.builtinId", id: "a1-core" }),
    only("«a1-core» — встроенный набор, его нельзя заменить."),
  );
  assert.deepEqual(setsMessageText({ ok: false, code: "sets.noDb" }), only(t("sets.noDb")));
  assert.deepEqual(setsMessageText({ ok: false, code: "sets.badLink" }), only("Это не адрес файла в интернете."));
  assert.deepEqual(
    setsMessageText({ ok: false, code: "sets.saveFail", why: "QuotaExceededError" }),
    only("Не удалось сохранить набор (QuotaExceededError). Ничего не изменено."),
  );
  assert.deepEqual(
    setsMessageText({ ok: false, code: "sets.fetchFail", url: "http://x.org/k.json", why: "HTTP 404" }),
    only("Не удалось загрузить http://x.org/k.json (HTTP 404). Ничего не изменено."),
  );
  assert.deepEqual(
    setsMessageText({ ok: true, code: "sets.added", set, words: 7, groups: 2 }),
    only("Набор «Курс: осень» добавлен: 7 слов, 2 группы"),
  );
  assert.deepEqual(
    setsMessageText({
      ok: true,
      code: "sets.updated",
      set,
      changes: { ...NONE, same: false, added: 2, groupsAdded: 1 },
    }),
    only("Набор «Курс: осень» обновлён: +2 слова, 1 новая группа"),
  );
  assert.deepEqual(setsMessageText({ ok: true, code: "sets.same", set }), only("Набор «Курс: осень»: без изменений"));
  assert.deepEqual(setsMessageText({ ok: true, code: "sets.deleted" }), only("Набор удалён"));
  setLang("en");
  assert.deepEqual(
    setsMessageText({ ok: true, code: "sets.added", set, words: 1, groups: 1 }),
    only("Set “Course: autumn” added: 1 word, 1 group"),
  );
});
