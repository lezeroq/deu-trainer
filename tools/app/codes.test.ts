// The codes the app returns (src/app/codes.ts, Decision 6 of the phase-4 plan): each is a key of the interface
// strings, which ui turns into text.
// Usage: node --import ./tools/ts-register.mjs --test tools/app/codes.test.ts   (or `make test`)
import assert from "node:assert/strict";
import test from "node:test";
import { CODES } from "../../src/app/codes.ts";
import type { Badge } from "../../src/app/feedback.ts";
import { hasKey } from "../../src/i18n/i18n.ts";
import type { Key } from "../../src/i18n/i18n.ts";

test("every code the app returns is an interface string", () => {
  assert.ok(CODES.length > 0);
  assert.ok(CODES.every(hasKey), CODES.filter((c) => !hasKey(c)).join(", "));
});

// The type check holds every code to the keys of src/i18n/ (make typecheck).
export const codesAreKeys: readonly Key[] = CODES;

// The badge's level name makes a key: `level.<name>` for every exercise (phase 5 builds it without a cast; make
// typecheck).
type LevelBadge = Extract<Badge, { kind: "level" }>;
export const badgeNamesAreKeys = (b: LevelBadge): Key => `level.${b.name}`;

test("every exercise's badge name is an interface string (badge)", () => {
  const names: LevelBadge["name"][] = ["0", "1", "2", "3", "4", "5", "5a", "fc", "ft", "fs", "art"];
  assert.ok(names.every((n) => hasKey(`level.${n}`)));
});
