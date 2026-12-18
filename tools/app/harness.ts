// A booted app over stand-ins for every data object and port (Decision 17 of the phase-4 plan): the store on a
// Map, the added sets on a Map (or no IndexedDB) whose puts and deletes can be made to fail, the set files through
// the real check over a fetch that serves the built-in sets from fixtures and answers links as told, both clocks,
// timers on a queue the test advances, speech that records, and the service worker's calls. Not a test file itself
// (it does not match *.test.ts).
import { createApp } from "../../src/app/app.ts";
import type { App } from "../../src/app/app.ts";
import type { Readable } from "../../src/app/observable.ts";
import type { Timers } from "../../src/app/ports.ts";
import type { RunInternal } from "../../src/app/run.ts";
import fs from "node:fs";
import { createAi } from "../../src/data/ai.ts";
import { createAddedSets } from "../../src/data/addedSets.ts";
import { createKeys } from "../../src/data/keys.ts";
import type { Fetch, FetchResponse, RecordStore } from "../../src/data/ports.ts";
import { createSetFiles } from "../../src/data/setFiles.ts";
import type { FetchedSet, SetIndexEntry } from "../../src/data/setFiles.ts";
import { createStore } from "../../src/data/store.ts";
import type { Stored } from "../../src/data/store.ts";
import * as E from "../../src/domain/engine.ts";
import { webCipher } from "../../src/platform/cipher.ts";
import type { Cards } from "../../src/domain/speak.ts";
import type { AddedSet } from "../../src/domain/types.ts";
import { fakeKv, fakePasskey, formsSet, sample, TODAY } from "../test-helpers.ts";
import type { SetFileJson } from "../test-helpers.ts";

export interface HarnessOptions {
  storage?: Record<string, string>; // localStorage entries (default: the sample set switched on)
  builtins?: { file: SetFileJson; default: boolean }[]; // the built-in sets, served as data/sets/<id>.json
  added?: AddedSet[]; // the records in IndexedDB
  db?: boolean; // IndexedDB is there (default true)
  dbRead?: boolean; // reading IndexedDB works (default true); false: getAll rejects
  seed?: number; // rng = E.seeded(seed) (default 1)
  debug?: boolean; // ?debug (default true)
  voice?: boolean; // a German voice (default true)
  links?: Record<string, FetchedSet>; // what a fetch of a URL or path answers, before the built-in files
  hash?: string; // the address's hash the app starts on (default "": learn)
  server?: string | null; // the text of the server's js/version.js from the start (default null: no answer)
  passkey?: "prf" | "late" | "noPrf" | null; // the device's authenticator (fakePasskey; default null: none)
}

// A request to the AI's provider as the harness saw it.
export interface AiCall {
  url: string;
  method: string;
  body: unknown;
}

export interface H {
  app: App;
  S: Stored;
  kv: Map<string, string>; // localStorage
  // `fail` makes every write throw (storage full or blocked); `other(key, value)` is another copy of the app storing
  // `value` (null: removing it) and the storage event this copy gets for it
  storage: { fail: boolean; other(key: string, value: string | null): void };
  writes: string[]; // the keys written or removed, in order
  db: Map<string, AddedSet> | null; // IndexedDB's records by id; null without IndexedDB
  dbErrors: Map<string, unknown>; // a put or delete of a record with this id rejects with this error
  fetched: string[]; // every URL fetched, in order
  spoken: string[]; // every text spoken
  // the AI's provider: every request, and the answers it gives in order (a chat answer's message content as a
  // value, an HTTP status, or "net" for no answer); without one queued it gives no answer
  ai: { calls: AiCall[]; answers: ({ content: unknown; tokens?: number } | { status: number } | "net")[] };
  clock: { shifted: number; real: number }; // deps.clock and deps.realClock read these at every call
  passkey: ReturnType<typeof fakePasskey>["log"]; // the authenticator's creates and gets; `refuse` fails the next

  timers: { advance(ms: number): void }; // runs the timers due within `ms`, in time order
  // the service worker's and the full update's calls ("update", "apply", "reachable", "reinstall"); `registered`
  // and `waiting` what the port says; `installing` what `installed()` answers (null: no worker installs, false at
  // once); `server` the server: the text of its js/version.js (null: no answer), how
  // often it was asked, and `hold`, which (while set) the answer waits for; `up` whether it answers the page "./"
  updates: {
    calls: string[];
    registered: boolean;
    waiting: boolean;
    installing: Promise<boolean> | null;
    server: { text: string | null; asked: number; hold: Promise<void> | null; up: boolean };
  };
  voices(on: boolean): void; // the browser's voices change: a German one is there or not (voiceschanged)
  // One exercise of one word, "try" (the debug button's one-off run) unless told; ui has no such
  // command (app.run is a Run), so the tests open an exercise at a level through the run's internal startOne
  startOne: RunInternal["startOne"];
  // A store's value now; it throws when the store did not push it: a command changed it without the change signal.
  value<T>(s: Readable<T>): T;
  // The test changed the state behind the app's back (h.S, the clock): what the stores show now is taken as pushed.
  sync(): void;
}

// the speaking cards of the build (data/speaking/cards.json)
export const CARDS = JSON.parse(
  fs.readFileSync(new URL("../../data/speaking/cards.json", import.meta.url), "utf8"),
) as Cards;
export const NOON = new Date(`${TODAY}T12:00:00`).getTime(); // TODAY 12:00 local
export const OWN_VERSION = "0a1b2c3d4e"; // the app's own version (js/version.js of its build)
// js/version.js as tools/build_app.py writes it
export const versionJs = (v: string): string => `export const VERSION = "${v}";\n`;
const DAY = 864e5;

// A response with `text`, or with a status that is not ok; `length` its Content-Length, when the server says it.
const response = (status: number, text = "", length: number | null = null): FetchResponse => ({
  ok: status >= 200 && status < 300,
  status,
  headers: { get: (name) => (name.toLowerCase() === "content-length" && length !== null ? String(length) : null) },
  text: () => Promise.resolve(text),
  json: () => Promise.resolve(JSON.parse(text) as unknown),
});

// A request that fails with `error` as it is (offline, a blocked origin).
const fail = async (error: unknown): Promise<never> => {
  await Promise.resolve();
  throw error;
};

// Timers on a queue: `advance` runs what falls due, also what a timer starts within the time advanced.
export function queueTimers(): Timers & { advance(ms: number): void } {
  let now = 0;
  let seq = 0;
  const queue: { at: number; seq: number; fn: () => void }[] = [];
  return {
    after(ms, fn) {
      const t = { at: now + ms, seq: seq++, fn };
      queue.push(t);
      return () => {
        const i = queue.indexOf(t);
        if (i >= 0) queue.splice(i, 1);
      };
    },
    advance(ms) {
      const end = now + ms;
      for (;;) {
        const due = queue.filter((t) => t.at <= end).sort((a, b) => a.at - b.at || a.seq - b.seq)[0];
        if (!due) break;
        queue.splice(queue.indexOf(due), 1);
        now = due.at;
        due.fn();
      }
      now = end;
    },
  };
}

export async function harness(o: HarnessOptions = {}): Promise<H> {
  const { kv: memKv, mem, writes } = fakeKv(o.storage ?? { "da1:v2:settings": '{"sets":{"kurs-herbst":true}}' });
  const storage = { fail: false };
  const kv: typeof memKv = {
    getItem: (k) => memKv.getItem(k),
    setItem: (k, v) => {
      if (storage.fail) throw new Error("QuotaExceededError");
      memKv.setItem(k, v);
    },
    removeItem: (k) => memKv.removeItem(k),
  };
  const builtins = o.builtins ?? [
    { file: sample(), default: true },
    { file: formsSet(), default: false },
  ];
  const index: SetIndexEntry[] = builtins.map(({ file, default: def }) => ({
    id: file.id,
    default: def,
    title: file.title,
    count: file.words.length,
    file: `${file.id}.json`,
  }));
  const files = new Map<string, string>([["data/sets/index.json", JSON.stringify(index)]]);
  for (const { file } of builtins) files.set(`data/sets/${file.id}.json`, JSON.stringify(file));
  const links = o.links ?? {};
  const fetched: string[] = [];
  const ai: H["ai"] = { calls: [], answers: [] };
  const fetch: Fetch = (url, init) => {
    fetched.push(url);
    if (url.startsWith("https://api.groq.com/")) {
      ai.calls.push({ url, method: init?.method ?? "GET", body: init?.body ? JSON.parse(init.body) : null });
      const a = ai.answers.shift() ?? "net";
      if (a === "net") return fail(new TypeError("Failed to fetch"));
      if ("status" in a) return Promise.resolve(response(a.status));
      const json = {
        choices: [{ message: { content: JSON.stringify(a.content) } }],
        usage: { total_tokens: a.tokens ?? 100 },
      };
      return Promise.resolve(response(200, JSON.stringify(json)));
    }
    const link = links[url];
    if (link?.kind === "network") return fail(link.error);
    if (link?.kind === "http") return Promise.resolve(response(link.status));
    if (link?.kind === "text") return Promise.resolve(response(200, link.text));
    if (link?.kind === "tooBig") return Promise.resolve(response(200, "{}", 6 * 1024 * 1024));
    const text = files.get(url);
    return Promise.resolve(text === undefined ? response(404) : response(200, text));
  };

  const db = o.db === false ? null : new Map((o.added ?? []).map((rec) => [rec.id, rec]));
  const dbErrors = new Map<string, unknown>();
  const records: RecordStore<AddedSet> = {
    available: () => !!db,
    getAll: () =>
      db && o.dbRead !== false ? Promise.resolve([...db.values()]) : Promise.reject(new Error("no IndexedDB")),
    put: (rec) =>
      !db
        ? Promise.reject(new Error("no IndexedDB"))
        : dbErrors.has(rec.id)
          ? fail(dbErrors.get(rec.id))
          : Promise.resolve(void db.set(rec.id, rec)),
    delete: (id) =>
      !db
        ? Promise.reject(new Error("no IndexedDB"))
        : dbErrors.has(id)
          ? fail(dbErrors.get(id))
          : Promise.resolve(void db.delete(id)),
  };

  const clock = { shifted: NOON, real: NOON };
  let shiftDays = 0;
  const timers = queueTimers();
  const auth = fakePasskey(o.passkey ?? null);
  const spoken: string[] = [];
  let voice = o.voice ?? true;
  const voiceListeners: (() => void)[] = [];
  const updates: H["updates"] = {
    calls: [],
    registered: false,
    waiting: false,
    installing: null,
    server: { text: o.server ?? null, asked: 0, hold: null, up: true },
  };

  const store = createStore(kv);
  const app = createApp({
    store,
    addedSets: createAddedSets(records),
    setFiles: createSetFiles(fetch),
    clock: { now: () => clock.shifted },
    realClock: { now: () => clock.real },
    rng: E.seeded(o.seed ?? 1),
    timers,
    speech: {
      hasVoice: () => voice,
      speak: (text) => void (voice && text && spoken.push(text)),
      onVoicesChanged: (fn) => void voiceListeners.push(fn),
    },
    updates: {
      registered: () => updates.registered,
      update: () => void updates.calls.push("update"),
      waiting: () => updates.waiting,
      installed: () => updates.installing ?? Promise.resolve(false),
      apply: () => void updates.calls.push("apply"),
      async versionFile() {
        const { server } = updates;
        server.asked++;
        if (server.hold) await server.hold;
        return server.text;
      },
      reachable() {
        updates.calls.push("reachable");
        return Promise.resolve(updates.server.up);
      },
      reinstall: () => void updates.calls.push("reinstall"),
    },
    version: OWN_VERSION,
    page: { href: "http://127.0.0.1:8789/", baseURI: "http://127.0.0.1:8789/" },
    ai: createAi({ fetch, kv, timers, abort: () => new AbortController(), now: () => clock.real }),
    keys: createKeys({ kv, cipher: webCipher, passkey: auth.passkey, timers, now: () => clock.real }),
    abort: () => new AbortController(),
    cards: CARDS,
    debug:
      o.debug === false
        ? null
        : {
            shiftDays: () => shiftDays,
            shift(n) {
              shiftDays += n;
              clock.shifted += n * DAY;
            },
          },
  });
  await app.boot(o.hash ?? "");

  // Every store of the app, subscribed once from the start as ui is: `value` checks that the value a store pushed
  // last is what it computes now, so a command that changes what a screen shows without the change signal
  // (hub.changed()) fails the test that reads that screen.
  const pushed = new Map<Readable<unknown>, string>();
  const stores: Readable<unknown>[] = [
    app.shell.state,
    app.run.state,
    app.home.state,
    app.home.drills,
    app.words.state,
    app.peek.state,
    app.stats.state,
    app.settings.state,
    app.sets.state,
    app.speak.state,
    app.ai.state,
    app.ai.log,
  ];
  for (const s of stores) s.subscribe((v) => pushed.set(s, snap(v)));

  return {
    app,
    S: store.S,
    kv: mem,
    storage: {
      get fail() {
        return storage.fail;
      },
      set fail(on: boolean) {
        storage.fail = on;
      },
      other(key, value) {
        if (value === null) mem.delete(key);
        else mem.set(key, value);
        app.shell.storageChanged(key);
      },
    },
    writes,
    db,
    dbErrors,
    fetched,
    ai,
    spoken,
    clock,
    passkey: auth.log,
    timers: { advance: (ms) => timers.advance(ms) },
    updates,
    startOne: (id, level, mode) => (app.run as RunInternal).startOne(id, level, mode),
    voices(on) {
      voice = on;
      for (const fn of voiceListeners) fn();
    },
    value<T>(s: Readable<T>): T {
      let v!: T;
      s.subscribe((x) => (v = x))();
      const last = pushed.get(s);
      const now = snap(v);
      if (last !== undefined && last !== now) {
        let i = 0;
        while (last[i] === now[i]) i++;
        const at = (t: string): string => t.slice(Math.max(0, i - 60), i + 60);
        throw new Error(`a view changed without the change signal:\n  shown: …${at(last)}…\n  now:   …${at(now)}…`);
      }
      return v;
    },
    sync() {
      for (const s of stores) pushed.set(s, snap(current(s)));
    },
  };
}

// A view as text, to compare what a store pushed with what it computes now: sets and maps as their entries.
const snap = (v: unknown): string =>
  JSON.stringify(v, (_, x: unknown) => (x instanceof Set ? [...x] : x instanceof Map ? [...x] : x)) ?? "undefined";
// A store's value now, without the check.
function current<T>(s: Readable<T>): T {
  let v!: T;
  s.subscribe((x) => (v = x))();
  return v;
}

// Lets the promises that are ready run (a load the timer started, a fetch answered at once).
export const settle = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));
