// IndexedDB as data's RecordStore (src/platform/indexeddb.ts) over a stand-in `indexedDB`: one connection for every
// call, a connection the browser closes or another version asks to give up is opened again, and a call that finds
// its connection closed opens it again once.
// Usage: node --import ./tools/ts-register.mjs --test tools/platform/indexeddb.test.ts   (or `make test`)
import assert from "node:assert/strict";
import test from "node:test";
import type { DbSpec, RecordStore } from "../../src/data/ports.ts";

// The module is loaded by a path the type check does not follow: it is typed with the DOM, which tools/ is not
// (tsconfig.tools.json); its signature is data's port.
const MODULE = "../../src/platform/indexeddb.ts";
const { indexedDbStore } = (await import(MODULE)) as { indexedDbStore: <T>(spec: DbSpec) => RecordStore<T> };

const SPEC = { name: "deu-trainer", store: "sets", version: 1, keyPath: "id" };
type Rec = { id: string };

// A connection: `closed` makes transaction() throw as a closed IDBDatabase does; onclose and onversionchange are
// the browser's events.
interface FakeDb {
  closed: boolean;
  onclose: (() => void) | null;
  onversionchange: (() => void) | null;
  close(): void;
  transaction(): unknown;
}

// A stand-in for the browser's indexedDB: every open gives a new connection over the same records.
function fakeIndexedDb() {
  const records = new Map<string, Rec>();
  const opened: FakeDb[] = [];
  function connection(): FakeDb {
    const db: FakeDb = {
      closed: false,
      onclose: null,
      onversionchange: null,
      close() {
        db.closed = true;
      },
      transaction() {
        if (db.closed) throw new Error("InvalidStateError: The database connection is closing.");
        const t = {
          oncomplete: null as (() => void) | null,
          onerror: null,
          onabort: null,
          error: null,
          objectStore: () => ({
            getAll: () => ({ result: [...records.values()] }),
            put: (r: Rec) => (records.set(r.id, r), { result: r.id }),
            delete: (id: string) => (records.delete(id), { result: undefined }),
          }),
        };
        setImmediate(() => t.oncomplete?.());
        return t;
      },
    };
    opened.push(db);
    return db;
  }
  const idb = {
    open() {
      const req = {
        result: null as FakeDb | null,
        onsuccess: null as (() => void) | null,
        onupgradeneeded: null,
        onerror: null,
        onblocked: null,
      };
      setImmediate(() => {
        req.result = connection();
        req.onsuccess?.();
      });
      return req;
    },
  };
  return { records, opened, idb };
}

test("one connection for every call; a closed one, dropped by the browser or another version, is opened again", async () => {
  const fake = fakeIndexedDb();
  (globalThis as { indexedDB?: unknown }).indexedDB = fake.idb;
  try {
    const store = indexedDbStore<Rec>(SPEC);
    await store.put({ id: "a" });
    await store.put({ id: "b" });
    assert.equal(fake.opened.length, 1, "one connection");
    assert.deepEqual(await store.getAll(), [{ id: "a" }, { id: "b" }]);

    // the browser closes the connection (an app left in the background): the next call opens a new one
    fake.opened[0]!.closed = true;
    fake.opened[0]!.onclose!();
    await store.delete("a");
    assert.equal(fake.opened.length, 2);
    assert.deepEqual(await store.getAll(), [{ id: "b" }]);

    // another version asks to give it up: it is closed and the next call opens a new one
    fake.opened[1]!.onversionchange!();
    assert.equal(fake.opened[1]!.closed, true);
    assert.deepEqual(await store.getAll(), [{ id: "b" }]);
    assert.equal(fake.opened.length, 3);

    // closed without an event: the call that finds it so opens it again, once
    fake.opened[2]!.closed = true;
    await store.put({ id: "c" });
    assert.equal(fake.opened.length, 4);
    assert.deepEqual(await store.getAll(), [{ id: "b" }, { id: "c" }]);
  } finally {
    delete (globalThis as { indexedDB?: unknown }).indexedDB;
  }
});
