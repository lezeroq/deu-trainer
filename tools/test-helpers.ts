// What the unit tests share: the day they are set on, word states, the fixtures, and a stand-in for storage.
// Not a test file itself (it does not match *.test.ts).
import fs from "node:fs";
import type { KeyValue } from "../src/data/ports.ts";
import { createStore } from "../src/data/store.ts";
import type { Store } from "../src/data/store.ts";
import * as E from "../src/domain/engine.ts";
import type { Backup, WordState } from "../src/domain/types.ts";

export const TODAY = "2026-03-27";

export const word = (s: number, extra: Partial<WordState> = {}): WordState => ({ ...E.fresh(0), s, ...extra });

// Every learned word has a memory state (DESIGN 14.2): here that of a word learned for the first time on `day`.
export const memory = (day: string, w = 0): Pick<WordState, "st" | "df" | "lr"> => {
  const { st, df, lr } = E.learnFirst({ w } as WordState, day);
  return { st, df, lr };
};

// The files of tools/fixtures/ by name, as JSON.
interface Fixtures {
  // progress in the current shape: the stored parts as localStorage holds them, and the same progress exported
  "progress-v2.json": { note: string; localStorage: Record<string, string>; exported: Backup };
  // a learner's backup (synthetic: 60 words of the built-in sets, verbs on their forms path among them)
  "backup-v2.json": Backup;
  // set files as a learner adds them, before the check
  "sample-set.json": Record<string, unknown>;
  "forms-set.json": Record<string, unknown>;
}

export const readFixture = <N extends keyof Fixtures>(name: N): Fixtures[N] =>
  JSON.parse(fs.readFileSync(new URL(`fixtures/${name}`, import.meta.url), "utf8")) as Fixtures[N];

export const sample = (): Fixtures["sample-set.json"] => readFixture("sample-set.json");

// A learner's backup (tools/fixtures/backup-v2.json) that imports with every state unchanged.
export const learnerBackup = (): Backup => readFixture("backup-v2.json");

/** A KeyValue over a Map holding `entries`, recording the keys written and removed. */
export function fakeKv(entries: Record<string, string>): { kv: KeyValue; mem: Map<string, string>; writes: string[] } {
  const mem = new Map(Object.entries(entries));
  const writes: string[] = [];
  const kv: KeyValue = {
    getItem: (k) => mem.get(k) ?? null,
    setItem: (k, v) => {
      writes.push(k);
      mem.set(k, String(v));
    },
    removeItem: (k) => {
      writes.push(k);
      mem.delete(k);
    },
  };
  return { kv, mem, writes };
}

// The storage the next loadStore() reads: set by fakeStorage().
let nextKv: KeyValue = fakeKv({}).kv;

/** A storage holding `entries` for the next loadStore(); its Map and the keys written. */
export function fakeStorage(entries: Record<string, string>): { mem: Map<string, string>; writes: string[] } {
  const { kv, mem, writes } = fakeKv(entries);
  nextKv = kv;
  return { mem, writes };
}

/** A store over the storage of the last fakeStorage(), read now as the app reads it at its start. */
export const loadStore = (): Promise<Store> => Promise.resolve(createStore(nextKv));
