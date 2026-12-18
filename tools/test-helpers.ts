// What the unit tests share: the day they are set on, word states, the fixtures, and a stand-in for storage.
// Not a test file itself (it does not match *.test.ts).
import { createHmac, randomBytes } from "node:crypto";
import fs from "node:fs";
import type { KeyValue, Passkey } from "../src/data/ports.ts";
import { createStore } from "../src/data/store.ts";
import type { Store } from "../src/data/store.ts";
import * as E from "../src/domain/engine.ts";
import type { ProblemCode } from "../src/domain/sets.ts";
import { encodeWord } from "../src/data/stored.ts";
import type { Article, Backup, Conj, StoredWordState, Title, WordState } from "../src/domain/types.ts";

export const TODAY = "2026-03-27";

/** n word ids w0001, w0002, … (from `from` on). */
export const ids = (n: number, from = 1): string[] =>
  Array.from({ length: n }, (_, i) => `w${String(i + from).padStart(4, "0")}`);
/** The day n days before TODAY. */
export const ago = (n: number): string => E.addDays(TODAY, -n);
/** v lies in [base + lo, base + hi]. */
export const between = (v: number, [lo, hi]: readonly [number, number], base: number): boolean =>
  v >= base + lo && v <= base + hi;
export const r4 = (x: number): number => Math.round(x * 1e4) / 1e4; // the engine stores st and df to 4 decimals
/** What engine next() returns when there is a word to ask: the tests that read its id or exercise have one. */
export type Picked = Extract<ReturnType<typeof E.next>, { id: string }>;
/** The codes of a check's problems, in order. */
export const codes = (res: { problems: readonly { code: ProblemCode }[] }): ProblemCode[] =>
  res.problems.map((p) => p.code);

export const word = (step: number, extra: Partial<WordState> = {}): WordState => ({ ...E.fresh(0), step, ...extra });

// Every learned word has a memory state (DESIGN 14.2): here that of a word learned for the first time on `day`.
export const memory = (
  day: string,
  wrongAnswers = 0,
): Pick<WordState, "stability" | "difficulty" | "lastReviewDay"> => {
  const { stability, difficulty, lastReviewDay } = E.learnFirst({ wrongAnswers } as WordState, day);
  return { stability, difficulty, lastReviewDay };
};

// The same two as stored (short keys, src/data/stored.ts): for stored progress and backups.
export const storedWord = (s: number, extra: Partial<StoredWordState> = {}): StoredWordState => ({
  ...encodeWord(E.fresh(0)),
  s,
  ...extra,
});
export const storedMemory = (day: string, w = 0): Pick<StoredWordState, "st" | "df" | "lr"> => {
  const m = memory(day, w);
  return { st: m.stability, df: m.difficulty, lr: m.lastReviewDay };
};

// A set file as written (docs/SET_FORMAT.md), before the check fills in the defaults.
export interface SetFileJson {
  format: number;
  id: string;
  title: Title;
  groups?: { id: string; title: Title; order?: number }[];
  words: {
    id?: string;
    group?: string;
    w: string;
    ru: string;
    pos?: string;
    a?: Article[];
    pl?: string | null;
    fem?: string | null;
    forms?: string[];
    ex?: [string, (string | null)?][];
    f?: number;
    conj?: Conj;
    // a past card's (DESIGN 16.1)
    of?: string;
    pret?: Conj;
    aux?: string;
    pp?: string;
    wrong?: { pret: string[]; perf: string[] };
  }[];
}

// A word of a set file as written.
export type SetWordJson = SetFileJson["words"][number];
// A set of verbs with forms as written (tools/fixtures/forms-set.json): every word has an id, conj and examples.
export type FormsSetJson = Omit<SetFileJson, "words"> & {
  words: (SetWordJson & Required<Pick<SetWordJson, "id" | "conj" | "ex">>)[];
};

// The files of tools/fixtures/ by name, as JSON.
interface Fixtures {
  // progress in the current shape: the stored parts as localStorage holds them, and the same progress exported
  "progress-v2.json": { note: string; localStorage: Record<string, string>; exported: Backup };
  // a learner's backup (synthetic: 60 words of the built-in sets, verbs on their forms path among them)
  "backup-v2.json": Backup;
  // set files as a learner adds them, before the check
  "sample-set.json": SetFileJson;
  "forms-set.json": FormsSetJson;
  "sentence-set.json": SetFileJson;
  "past-set.json": SetFileJson;
}

export const readFixture = <N extends keyof Fixtures>(name: N): Fixtures[N] =>
  JSON.parse(fs.readFileSync(new URL(`fixtures/${name}`, import.meta.url), "utf8")) as Fixtures[N];

export const sample = (): SetFileJson => readFixture("sample-set.json");
// Verbs with forms (tools/fixtures/forms-set.json).
export const formsSet = (): FormsSetJson => readFixture("forms-set.json");
// Sentence cards (tools/fixtures/sentence-set.json): three in its first group, one in its second.
export const sentenceSet = (): SetFileJson => readFixture("sentence-set.json");
// Past cards (tools/fixtures/past-set.json): four verbs in its first group, their past cards in its second; kommen,
// buchstabieren and heißen regular, finden with an irregular du (fandest for fandst).
export const pastSet = (): SetFileJson => readFixture("past-set.json");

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

/**
 * A stand-in authenticator (the platform's passkey): `mode` "prf" gives the PRF output at create, "late" only on a
 * sign-in (get), "noPrf" makes passkeys without PRF, null has no authenticator; `log.refuse` makes the next create or
 * get fail (cancelled). The PRF output is an HMAC of the salt with the credential's own secret, as hmac-secret does.
 */
export function fakePasskey(mode: "prf" | "late" | "noPrf" | null) {
  const secrets = new Map<string, Buffer>();
  const log = { creates: 0, gets: 0, refuse: false };
  const prf = (cred: string, salt: string): Uint8Array | null => {
    const secret = secrets.get(cred);
    return secret ? new Uint8Array(createHmac("sha256", secret).update(salt).digest()) : null;
  };
  const refused = (): boolean => {
    const r = log.refuse;
    log.refuse = false;
    return r;
  };
  const passkey: Passkey = {
    available: () => Promise.resolve(mode !== null),
    create(salt) {
      log.creates++;
      if (mode === null || refused()) return Promise.resolve(null);
      const cred = randomBytes(16).toString("base64url");
      secrets.set(cred, randomBytes(32));
      if (mode === "noPrf") return Promise.resolve("noPrf");
      return Promise.resolve({ cred, prf: mode === "prf" ? prf(cred, salt) : null });
    },
    get(cred, salt) {
      log.gets++;
      return Promise.resolve(refused() ? null : prf(cred, salt));
    },
  };
  return { passkey, log };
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
