// The styles of the new interface (Decision 7 of the phase-5 plan): every rule of app/app.css moves once, to
// src/styles/tokens.css, src/styles/base.css or the <style> of the component that draws its element, with its
// declarations as they are (a token of TOKENS where its value was written). app/app.css itself does not change.
// Usage: node --import ./tools/ts-register.mjs --test tools/ui/css.test.ts   (or `make test`)
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

// The lines of app/app.css whose rules have moved so far: each task adds the sections it names.
const MOVED: [number, number][] = [
  [4, 592], // tokens; reset, page and typography; the shell; the generic pieces with the toast and the banner
  [594, 617], // home: .kpis (Home and Statistics); .kpis.five and .kpis.inset (Statistics)
  [618, 778], // .pc-top … .done-mark, the done screen's .summary-card
  [780, 1100], // the exercise screen: the run's top, the badge, levels 0–4, the letter boxes, the articles
  [1101, 1337], // the article exercise; the typed answer, the bar, the notes; an example sentence with its light
  // bulb (a verb's too), the translation, the sheet, @keyframes up
  [1338, 1490], // words: the list, its rows and their swipe buttons, the dots, the frequency bar
  [1491, 1507], // .subhead and .back (Drills first; a word's page and Sets too)
  [1508, 1543], // the word's card: its facts and examples
  [1544, 1672], // statistics: the calendar and its legend, the levels
  [1673, 1675], // .debug (the word card's debug buttons first; Settings' debug section too)
  [1677, 1689], // the title's media block, reduced motion
  [1690, 1703], // settings: the sets that are on, the button to Sets
  [1704, 1816], // sets: a set's card, its groups, the message, the link form, the note without IndexedDB
  [1817, 2068], // .done-card .btn.small (home); the table of forms; the sittings and the verb's gaps; a tappable word
  [2069, 2123], // the card of a tapped word (the peek)
  [2124, 2159], // the first-start window
  [2160, 2168], // sets: the address a set comes from
  [2169, 2188], // drills: the right answer in place, the tap layer over the screen
];

// The tokens Decision 7 adds: each stands for its value in a border-radius, font-size or gap declaration.
const TOKENS: Record<string, string> = {
  "--radius-s": "12px",
  "--radius-m": "14px",
  "--radius-l": "16px",
  "--radius-pill": "999px",
  "--text-xs": "12.5px",
  "--text-s": "14px",
  "--text-m": "15px",
  "--text-body": "17px",
  "--text-l": "18px",
  "--gap-xs": "4px",
  "--gap-s": "6px",
  "--gap-m": "8px",
  "--gap-l": "10px",
  "--gap-xl": "12px",
};
const TOKEN_PROPS = { "border-radius": "--radius-", "font-size": "--text-", gap: "--gap-" };

const ROOT = path.resolve(import.meta.dirname, "../..");
const read = (f: string): string => fs.readFileSync(path.join(ROOT, f), "utf8");

// A rule block: the line of its selector, the at-rules around it, its selector and its declarations, each as
// "property: value" with the white space collapsed, joined by "; ".
interface Block {
  line: number;
  at: string;
  selector: string;
  decls: string[];
}

const squeeze = (s: string): string => s.replace(/\s+/g, " ").trim();

function parse(css: string): Block[] {
  // comments become spaces, so the lines stay where they are
  const src = css.replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, " "));
  const out: Block[] = [];
  const stack: ({ kind: "at"; prelude: string } | { kind: "rule"; selector: string; line: number; body: number })[] =
    [];
  let from = 0; // where the next prelude starts
  const lineAt = (i: number): number => src.slice(0, i).split("\n").length;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (ch === "{") {
      const raw = src.slice(from, i);
      const start = from + raw.length - raw.trimStart().length;
      const prelude = squeeze(raw);
      if (prelude.startsWith("@")) stack.push({ kind: "at", prelude });
      else stack.push({ kind: "rule", selector: prelude, line: lineAt(start), body: i + 1 });
      from = i + 1;
    } else if (ch === "}") {
      const top = stack.pop();
      assert.ok(top, `an unmatched } at line ${lineAt(i)}`);
      if (top.kind === "rule") {
        const decls = src
          .slice(top.body, i)
          .split(";")
          .map(squeeze)
          .filter(Boolean)
          .map((d) => d.replace(/^([\w-]+)\s*:\s*/, "$1: "));
        const at = stack.flatMap((s) => (s.kind === "at" ? [s.prelude] : [])).join(" / ");
        out.push({ line: top.line, at, selector: top.selector, decls });
      }
      from = i + 1;
    } else if (ch === ";" && stack.at(-1)?.kind !== "rule") from = i + 1;
  }
  assert.equal(stack.length, 0, "every { is closed");
  return out;
}

function files(dir: string, ext: string): string[] {
  return (fs.readdirSync(path.join(ROOT, dir), { recursive: true }) as string[])
    .filter((f) => f.endsWith(ext))
    .sort()
    .map((f) => path.join(dir, f));
}

// The CSS of src/: the style sheets and the <style> of every component.
function srcBlocks(): { file: string; blocks: Block[] }[] {
  const sheets = files("src/styles", ".css").map((file) => ({ file, blocks: parse(read(file)) }));
  const components = files("src/ui", ".svelte").map((file) => ({
    file,
    blocks: [...read(file).matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].flatMap((m) => parse(m[1]!)),
  }));
  return [...sheets, ...components];
}

const untoken = (d: string): string => d.replace(/var\((--[\w-]+)\)/g, (m: string, name: string) => TOKENS[name] ?? m);
const keyOf = (b: Block, decls = b.decls): string => `${b.at} { ${decls.join("; ")} }`;

test("every moved rule of app/app.css is in src/", () => {
  const moved = parse(read("app/app.css")).filter((b) => MOVED.some(([a, z]) => b.line >= a && b.line <= z));
  assert.ok(moved.length > 100, `the moved rules are found (${moved.length})`);
  const have = new Map<string, number>();
  for (const { blocks } of srcBlocks())
    for (const b of blocks) {
      const k = keyOf(b, b.decls.map(untoken));
      have.set(k, (have.get(k) ?? 0) + 1);
    }
  const missing: string[] = [];
  for (const b of moved) {
    const k = keyOf(b);
    const n = have.get(k) ?? 0;
    if (n) have.set(k, n - 1);
    else missing.push(`app.css:${b.line} ${b.at ? b.at + " " : ""}${b.selector}`);
  }
  assert.deepEqual(missing, [], "rules of app.css not found in src/ with the same declarations");
});

test("the radius, text and gap tokens stand where their value was written", () => {
  // defined once, in a plain :root block of tokens.css (not again for dark: only colours change)
  const defs = srcBlocks().flatMap(({ file, blocks }) =>
    blocks.flatMap((b) =>
      b.decls
        .map((d) => d.split(": ") as [string, string])
        .filter(([name]) => name in TOKENS)
        .map(([name, value]) => ({ file, where: `${b.at} ${b.selector}`.trim(), name, value })),
    ),
  );
  assert.deepEqual(
    defs.map((d) => [d.file, d.where]).filter(([f, w]) => f !== "src/styles/tokens.css" || w !== ":root"),
    [],
    "the tokens are defined only in tokens.css's :root",
  );
  assert.deepEqual(Object.fromEntries(defs.map((d) => [d.name, d.value])), TOKENS, "each token with its value");
  assert.equal(defs.length, Object.keys(TOKENS).length, "each token once");
  const literal: string[] = [];
  for (const { file, blocks } of srcBlocks())
    for (const b of blocks)
      for (const d of b.decls) {
        const [prop, value] = d.split(": ") as [string, string];
        const prefix = TOKEN_PROPS[prop as keyof typeof TOKEN_PROPS];
        if (!prefix) continue;
        const token = Object.keys(TOKENS).find((n) => n.startsWith(prefix) && TOKENS[n] === value);
        if (token) literal.push(`${file} ${b.selector} { ${d} } → var(${token})`);
      }
  assert.deepEqual(literal, [], "a literal where a token stands for it");
});
