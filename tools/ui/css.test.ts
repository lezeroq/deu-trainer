// The styles of the app (Decision 7 of the phase-5 plan): the radius, text and gap tokens of TOKENS, defined once in
// src/styles/tokens.css, stand wherever their value is written. Phase 5 moved every rule of the old page's app.css
// into src/, and a test held each one to it; phase 6's pixel comparison with main proved the result, and the switch
// (phase 7) deleted app.css, so that test is gone: a frozen copy would pin the styles against the redesign to come.
// Usage: node --import ./tools/ts-register.mjs --test tools/ui/css.test.ts   (or `make test`)
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

// The tokens Decision 7 adds: each stands for its value in a border-radius, font-size or gap declaration.
const TOKENS: Record<string, string> = {
  "--radius-s": "12px",
  "--radius-m": "14px",
  "--radius-l": "16px",
  "--radius-pill": "999px",
  "--radius-card": "26px",
  "--radius-tab": "18px",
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
  "--gap-2xl": "16px",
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

test("the static theme colour is the header colour, light and dark (DESIGN 22.7)", () => {
  // iOS's installed app keeps the theme colour it starts with; topColour.ts writes the same value while a band is on top
  const tokens = parse(read("src/styles/tokens.css"));
  const header = (at: string, selector: string): string | undefined =>
    tokens
      .find((b) => b.at === at && b.selector === selector)
      ?.decls.find((d) => d.startsWith("--header: "))
      ?.slice("--header: ".length);
  const light = header("", ":root");
  const dark = header("@media (prefers-color-scheme: dark)", ':root:not([data-theme="light"])');
  assert.ok(light && dark, "tokens.css defines --header for light and dark");
  assert.equal(header("", ':root[data-theme="dark"]'), dark, "the forced dark theme has the same header colour");
  const metas: Record<string, string> = {};
  for (const m of read("index.html").matchAll(
    /<meta name="theme-color" content="([^"]+)" media="\(prefers-color-scheme: (\w+)\)"/g,
  ))
    metas[m[2]!] = m[1]!;
  assert.deepEqual(metas, { light, dark }, "index.html's theme-color metas");
  const manifest = JSON.parse(read("public/manifest.webmanifest")) as Record<string, string>;
  assert.equal(manifest.theme_color, light, "the manifest's theme_color");
});
