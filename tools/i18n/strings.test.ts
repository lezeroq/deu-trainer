// The interface strings (src/i18n/): every language has the keys, placeholders and plural forms of Russian, every key
// is used, every problem code of the set check has a text, the fallbacks of t, and the numbers, days and durations
// as shown.
// Usage: node --import ./tools/ts-register.mjs --test tools/i18n/strings.test.ts   (or `make test`)
import assert from "node:assert/strict";
import fs from "node:fs";
import test, { afterEach } from "node:test";
import * as SE from "../../src/domain/sets.ts";
import { LANG_IDS } from "../../src/domain/types.ts";
import type { Lang } from "../../src/domain/types.ts";
import { fmtDay, fmtDuration, getLang, LANGS, setLang, t, tn } from "../../src/i18n/i18n.ts";
import * as I18N from "../../src/i18n/i18n.ts";
import type { Key, Plural } from "../../src/i18n/i18n.ts";

// a test that switches the language leaves Russian for the next, also when it fails
afterEach(() => setLang("ru"));

// The tests read every language's table by any key, as the checks of the JavaScript did.
const STR: Record<Lang, Record<Key, string | Plural>> = I18N.STR;

test("every problem code of the check has a text in every language", () => {
  const all = [
    "json",
    "tooBig",
    "notObject",
    "format",
    "setId",
    "title",
    "groups",
    "groupNotObject",
    "groupId",
    "groupDup",
    "groupTitle",
    "groupOrder",
    "words",
    "tooMany",
    "wordNotObject",
    "wordMissing",
    "wordField",
    "wordId",
    "wordDup",
    "wordGroup",
    "wordArticle",
    "wordExample",
    "wordConj",
    "wordConjSlot",
    "wordOf",
    "wordPret",
    "wordAux",
    "wordWrong",
    "wordWrongRight",
    "more",
  ];
  const src = fs.readFileSync(new URL("../../src/domain/sets.ts", import.meta.url), "utf8");
  const used = [...src.matchAll(/code: "(\w+)"/g)]
    .map((m) => m[1]!)
    .filter((c) => !(SE.WARNING_CODES as string[]).includes(c));
  assert.deepEqual([...new Set(used)].sort(), [...all].sort(), "the list above is complete");
  for (const lang of Object.keys(LANGS) as Lang[])
    for (const c of all) assert.ok(`setErr.${c}` in STR[lang], `${lang} ${c}`);
});

test("every interface language has the keys and placeholders of Russian, and plural forms", () => {
  const vars = (v: string | Plural) =>
    (typeof v === "string" ? [v] : Object.values(v))
      .flatMap((s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]))
      .sort()
      .filter((x, i, a) => a.indexOf(x) === i)
      .join(",");
  assert.deepEqual(Object.keys(STR).sort(), Object.keys(LANGS).sort());
  for (const lang of Object.keys(LANGS) as Lang[]) {
    assert.deepEqual(Object.keys(STR[lang]).sort(), Object.keys(STR.ru).sort(), lang);
    for (const [k, v] of Object.entries(STR.ru) as [Key, string | Plural][]) {
      assert.equal(typeof STR[lang][k], typeof v, `${lang} ${k}`);
      assert.equal(vars(STR[lang][k]), vars(v), `${lang} ${k} placeholders`);
      if (typeof v !== "string") {
        const cats = new Intl.PluralRules(LANGS[lang].locale).resolvedOptions().pluralCategories;
        assert.ok(
          cats.every((c) => c in (STR[lang][k] as Plural)),
          `${lang} ${k} has every plural form`,
        );
      }
    }
  }
  setLang("ru");
  assert.equal(tn("words", 1), "1 слово");
  assert.equal(tn("words", 3), "3 слова");
  assert.equal(tn("words", 11), "11 слов");
  assert.equal(tn("days", 21), "21 день");
  setLang("en");
  assert.equal(tn("days", 1), "1 day");
  assert.equal(t("done.set.on", { title: "A2" }), "Turn on “A2”");
  setLang("ru");
});

// The keys of a family whose key is built from a value (`tab.${tab}`, `level.${name}`, `pos.${pos}`,
// `setErr.${code}`, `drill.${id}` …): src/ names its prefix only, so they count as used.
const BUILT = ["tab.", "level.", "words.", "pos.", "theme.", "setErr.", "drill.", "ai.", "today.practice."];

test("every key is used: named in src/ outside src/i18n/, or of a family built from a value", () => {
  const code: string[] = [];
  const walk = (dir: URL): void => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true }))
      if (e.isDirectory()) walk(new URL(e.name + "/", dir));
      else if (/\.(ts|svelte)$/.test(e.name)) code.push(fs.readFileSync(new URL(e.name, dir), "utf8"));
  };
  for (const d of ["app/", "data/", "domain/", "platform/", "ui/"]) walk(new URL("../../src/" + d, import.meta.url));
  code.push(fs.readFileSync(new URL("../../src/i18n/i18n.ts", import.meta.url), "utf8"));
  const all = code.join("\n");
  const unused = Object.keys(STR.ru).filter(
    (k) => !BUILT.some((p) => k.startsWith(p)) && !['"', "'", "`"].some((q) => all.includes(q + k + q)),
  );
  assert.deepEqual(unused, []);
});

test("the interface languages are the domain's LANG_IDS, in picker order", () => {
  assert.deepEqual(Object.keys(LANGS), [...LANG_IDS]);
});

test("an unknown language falls back to Russian, an unknown key shows as itself", () => {
  setLang("xx");
  assert.equal(getLang(), "ru");
  assert.equal(t("nope.key" as Key), "nope.key");
  setLang("en");
  assert.equal(t("tab.learn"), "Learn");
  setLang("ru");
});

test("the forgiven article's note: the hint shows after the answer (DESIGN 20)", () => {
  assert.equal(
    t("set.forgiveArticle.note"),
    "Если слово написано верно, а артикль нет, ответ засчитывается, а после ответа появится подсказка с правильным артиклем.",
  );
  setLang("en");
  assert.match(t("set.forgiveArticle.note"), /after the answer/);
});

test("hasKey knows only the strings' own keys", () => {
  assert.equal(I18N.hasKey("tab.learn"), true);
  assert.equal(I18N.hasKey("toString"), false);
  assert.equal(I18N.hasKey("constructor"), false);
  assert.equal(I18N.hasKey("__proto__"), false);
});

test("fmtDuration: zero, minutes, hours and minutes, hours as a decimal where space is tight", () => {
  setLang("ru");
  assert.equal(fmtDuration(0), "0 мин");
  assert.equal(fmtDuration(59 * 60000), "59 мин");
  assert.equal(fmtDuration(61 * 60000), "1 ч 1 мин");
  assert.equal(fmtDuration(90 * 60000, true), "1,5 ч");
  setLang("en");
  assert.equal(fmtDuration(90 * 60000, true), "1.5 h");
  setLang("ru");
});

test("fmtDay: the local day in the language's words", () => {
  setLang("en");
  assert.equal(fmtDay("2026-03-29"), "29 March 2026");
  setLang("ru");
  assert.ok(fmtDay("2026-03-29").startsWith("29 марта 2026"));
});

// The keys are a type: tsc fails if one of these stops being an error.
export function keysAreChecked(): void {
  // @ts-expect-error a misspelt key
  t("tab.lern");
  // @ts-expect-error a plain text has no plural forms
  tn("tab.learn", 2);
}
