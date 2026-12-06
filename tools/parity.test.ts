// The comparison of a run of the browser test against main's build with a run against the new app (tools/parity.ts,
// Decisions 3 and 4 of the phase-6 plan): the shots' keys, the layout of the boxes, the method per shot, the text
// masks, how the differences are sorted and who accepted them.
// Usage: node --import ./tools/ts-register.mjs --test tools/parity.test.ts   (or `make test`)
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  ACCEPTED,
  ACCEPTED_BY,
  type Accepted,
  type Box,
  citationFound,
  type Difference,
  judge,
  layoutDiff,
  maskText,
  maskVersion,
  method,
  pairShots,
  shotKeys,
} from "./parity.ts";

const box = (key: string, text: string, x: number, y: number, w: number, h: number): Box => ({ key, text, x, y, w, h });
const APP = box("div.app", "Haus дом", 0, 0, 390, 844);
const TITLE = box("h1.tb-title", "Haus", 16, 12, 120, 24);
const GO = box('button.btn[data-act="go"]', "Дальше", 16, 700, 358, 48);
const PAGE: Box[] = [APP, TITLE, GO];
/** PAGE with the box at `i` changed by `change`. */
const moved = (i: number, change: Partial<Box>): Box[] => PAGE.map((b, j) => (j === i ? { ...b, ...change } : b));
/** The one line of `lines`. */
function one(lines: string[]): string {
  assert.equal(lines.length, 1, lines.join("\n"));
  return lines[0] ?? "";
}

test("shotKeys numbers each name's shots in file order", () => {
  const keys = shotKeys(["01-home.png", "02-level1.png", "03-home.png"]);
  assert.deepEqual(
    [...keys],
    [
      ["01-home.png", "home#1"],
      ["02-level1.png", "level1#1"],
      ["03-home.png", "home#2"],
    ],
  );
  assert.equal(shotKeys(["10-level0-know-toast.png"]).get("10-level0-know-toast.png"), "level0-know-toast#1");
  // from 100 on the number has three digits: the order is the number's, not the string's
  assert.deepEqual(
    [...shotKeys(["100-home.png", "99-home.png", "zz-failure.png"])],
    [
      ["99-home.png", "home#1"],
      ["100-home.png", "home#2"],
    ],
  );
});

test("pairShots pairs the shots by key: one shot more in a run moves no other pair", () => {
  const main = ["01-home.png", "02-level1.png", "03-home.png", "04-stats.png"];
  const next = ["01-home.png", "02-extra.png", "03-level1.png", "04-home.png", "05-stats.png"];
  assert.deepEqual(pairShots(main, next), [
    { key: "home#1", main: "01-home.png", next: "01-home.png" },
    { key: "level1#1", main: "02-level1.png", next: "03-level1.png" },
    { key: "home#2", main: "03-home.png", next: "04-home.png" },
    { key: "stats#1", main: "04-stats.png", next: "05-stats.png" },
    { key: "extra#1", main: undefined, next: "02-extra.png" },
  ]);
  assert.deepEqual(pairShots(["01-home.png", "zz-failure.png"], []), [
    { key: "home#1", main: "01-home.png", next: undefined },
  ]);
  assert.deepEqual(pairShots([], []), []);
});

test("the same boxes are the same layout (layoutDiff)", () => {
  assert.deepEqual(
    layoutDiff(
      PAGE,
      PAGE.map((b) => ({ ...b })),
    ),
    [],
  );
  const scoped = PAGE.map((b, i) => (i === 1 ? { ...b, key: "h1.svelte-1abc2de.tb-title" } : b));
  assert.deepEqual(layoutDiff(PAGE, scoped), []);
  assert.deepEqual(
    layoutDiff(
      [box('button.btn.svelte-1abc2de[data-act="go"]', "", 0, 0, 9, 9)],
      [box('button.btn[data-act="go"]', "", 0, 0, 9, 9)],
    ),
    [],
  );
});

test("a box 2 px lower or taller is a difference, 1 px is not (layoutDiff)", () => {
  assert.deepEqual(layoutDiff(PAGE, moved(2, { y: 701 })), []);
  assert.deepEqual(layoutDiff(PAGE, moved(2, { h: 49 })), []);
  const lower = one(layoutDiff(PAGE, moved(2, { y: 702 })));
  assert.match(lower, /button\.btn\[data-act="go"\]/);
  assert.match(lower, /y 700 → 702/);
  const taller = one(layoutDiff(PAGE, moved(2, { h: 50 })));
  assert.match(taller, /h 48 → 50/);
});

test("a different text may move a box sideways, never up or down (layoutDiff)", () => {
  const sideways = one(layoutDiff(PAGE, moved(1, { x: 21 })));
  assert.match(sideways, /h1\.tb-title/);
  assert.match(sideways, /x 16 → 21/);
  assert.deepEqual(layoutDiff(PAGE, moved(1, { text: "Sehenswürdigkeit", x: 21, w: 140 })), []);
  const wrapped = one(layoutDiff(PAGE, moved(1, { text: "Sehenswürdigkeit", h: 42 })));
  assert.match(wrapped, /h 24 → 42/);
});

test("a missing or an extra element is a difference (layoutDiff)", () => {
  const missing = one(layoutDiff(PAGE, [APP, GO]));
  assert.match(missing, /h1\.tb-title/);
  const extra = one(layoutDiff(PAGE, [...PAGE, box("div.sheet", "", 0, 600, 390, 244)]));
  assert.match(extra, /div\.sheet/);
  const other = one(layoutDiff(PAGE, moved(1, { key: "h2.tb-title" })));
  assert.match(other, /h1\.tb-title/);
  assert.match(other, /h2\.tb-title/);
});

test("pixels unless a draw changed the text (method)", () => {
  assert.equal(method("home#1", "Haus", "Haus"), "pixels");
  assert.equal(method("level2#1", "Haus", "Haus"), "pixels");
  assert.equal(method("drills-disabled#1", undefined, undefined), "pixels");
  assert.equal(method("level2#1", "Haus", undefined), "pixels");
  assert.equal(method("level2#1", "Haus", "Garten"), "layout");
  assert.equal(method("home#1", "Haus", "Garten"), "pixels");
  assert.equal(
    method("level0-know-toast#1", "Haus\nСлово вернётся через 2 дня", "Haus\nСлово вернётся через 4 дня"),
    "layout",
  );
  assert.equal(method("level0-know-toast#1", "Haus\nвернётся через 2 дня", "Garten\nвернётся через 2 дня"), "pixels");
});

test("judge sorts the differences", () => {
  const settings: Difference = { kind: "pixels", key: "settings#1", detail: "12 pixels" };
  const home: Difference = { kind: "text", key: "home#1", detail: "line 1" };
  const banner: Difference = { kind: "layout", key: "banner#1", detail: "div.banner" };
  const acceptSettings: Accepted = {
    kind: "pixels",
    key: /^settings#1$/,
    why: "a font",
    by: 'IMPLEMENTATION: The screens, "The font"',
  };
  const wrongKind: Accepted = { kind: "pixels", key: /^home#/, why: "not text", by: "owner: 2026-12-05" };
  const pending: Accepted = { kind: "layout", key: /^banner#/, why: "the banner", by: "owner: pending" };
  const unused: Accepted = { kind: "check", key: /never/, why: "nothing", by: "owner: 2026-12-05" };
  const sorted = judge([settings, home, banner], [acceptSettings, wrongKind, pending, unused]);
  assert.deepEqual(sorted.open, [home]);
  assert.deepEqual(sorted.accepted, [[settings, acceptSettings]]);
  assert.deepEqual(sorted.owner, [[banner, pending]]);
  assert.deepEqual(sorted.stale, [wrongKind, unused]);
  assert.deepEqual(judge([], []), { open: [], owner: [], accepted: [], stale: [] });
});

test("maskText masks what MASKS name", () => {
  assert.equal(maskText("level0-know-toast#1", "Слово вернётся через 3 дня"), "Слово вернётся через …");
  assert.equal(maskText("dark-level0-know-toast#2", "вернётся через 4 дня"), "вернётся через …");
  assert.equal(maskText("home#1", "вернётся через 3 дня"), "вернётся через 3 дня");
  assert.equal(
    maskText("drills-both#1", "Артикли\nс ошибкой: 3\nФормы\nс ошибкой: 12"),
    "Артикли\nс ошибкой: …\nФормы\nс ошибкой: …",
  );
  assert.equal(maskText("drills#1", "с ошибкой: 3"), "с ошибкой: 3");
});

test("the run's own version is masked in a text where the run masks its glyphs (maskVersion)", () => {
  const mask = [{ x: 89, y: 1641, w: 83, h: 17 }];
  const v = "747034c019";
  assert.equal(maskVersion("Тема\nВерсия 747034c019", mask, v), "Тема\nВерсия <version>");
  assert.equal(maskVersion("Version a7c3fc1699-2", mask, "a7c3fc1699"), "Version <version>-2");
  assert.equal(maskVersion("Версия 747034c019", [], v), "Версия 747034c019");
  assert.equal(maskVersion("Версия 747034c019", mask, ""), "Версия 747034c019");
  // only that string: another word of 10 hex characters stays, and so does another version
  assert.equal(maskVersion("abcdef1234\nВерсия 747034c019", mask, v), "abcdef1234\nВерсия <version>");
  assert.equal(maskVersion("Версия a7c3fc1699", mask, v), "Версия a7c3fc1699");
});

test("every entry of ACCEPTED says who accepted it (ACCEPTED_BY)", () => {
  for (const e of ACCEPTED) assert.match(e.by, ACCEPTED_BY, `${e.kind} ${String(e.key)}`);
  for (const by of [
    'IMPLEMENTATION: The screens, "A tappable word"',
    'IMPLEMENTATION: The app layer, "?debug\'s da1 has"',
    "owner: pending",
    "owner: 2026-12-05",
  ])
    assert.match(by, ACCEPTED_BY);
  for (const by of [
    "",
    "owner: pendng",
    "owner pending",
    "owner: 5.12.2026",
    "owner: 2026-12-05 ok",
    "IMPLEMENTATION: The screens",
    'IMPLEMENTATION: "A tappable word"',
    "lead",
  ])
    assert.doesNotMatch(by, ACCEPTED_BY);
});

test("each IMPLEMENTATION citation of ACCEPTED is in IMPLEMENTATION.md under its section", () => {
  const doc = readFileSync(new URL("../docs/design/IMPLEMENTATION.md", import.meta.url), "utf8");
  for (const e of ACCEPTED) assert.ok(citationFound(doc, e.by), `${e.kind} ${String(e.key)}: ${e.by}`);
  const md =
    "# Title\n\n## The app layer\n\n- A word card has buttons.\n\n## The screens\n\n- A tappable word opens.\n";
  assert.equal(citationFound(md, 'IMPLEMENTATION: The screens, "A tappable word"'), true);
  assert.equal(citationFound(md, 'IMPLEMENTATION: The app layer, "A word card"'), true);
  // the words under another section, a section that is none, a heading that only begins the same
  assert.equal(citationFound(md, 'IMPLEMENTATION: The app layer, "A tappable word"'), false);
  assert.equal(citationFound(md, 'IMPLEMENTATION: The screens, "A word card"'), false);
  assert.equal(citationFound(md, 'IMPLEMENTATION: The queue, "A tappable word"'), false);
  assert.equal(citationFound(md, 'IMPLEMENTATION: The app, "A word card"'), false);
  // the words before the section's heading are not under it
  assert.equal(citationFound(md, 'IMPLEMENTATION: The screens, "Title"'), false);
  // an owner's entry cites no section
  assert.equal(citationFound(md, "owner: 2026-12-06"), true);
  assert.equal(citationFound(md, "owner: pending"), true);
});
