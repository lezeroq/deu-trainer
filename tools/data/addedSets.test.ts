// The added sets (src/data/addedSets.ts) over a stand-in record store: the order they were added, none without
// IndexedDB or when it fails, the database they live in, and records put and deleted as they are.
// Usage: node --import ./tools/ts-register.mjs --test tools/data/addedSets.test.ts   (or `make test`)
import assert from "node:assert/strict";
import test from "node:test";
import { createAddedSets, SETS_DB } from "../../src/data/addedSets.ts";
import type { RecordStore } from "../../src/data/ports.ts";
import type { AddedSet } from "../../src/domain/types.ts";

// A record store on a Map, keyed by id; `on` switches IndexedDB off, `fail` makes getAll reject.
function fakeDb() {
  const mem = new Map<string, AddedSet>();
  const sw = { on: true, fail: false, getAllCalls: 0 };
  const db: RecordStore<AddedSet> = {
    available: () => sw.on,
    getAll: () => {
      sw.getAllCalls++;
      return sw.fail ? Promise.reject(new Error("IndexedDB error")) : Promise.resolve([...mem.values()]);
    },
    put: (rec) => (mem.set(rec.id, rec), Promise.resolve(rec.id)),
    delete: (id) => (mem.delete(id), Promise.resolve(undefined)),
  };
  return { mem, sw, db };
}

const rec = (id: string, added: number): AddedSet => ({
  id,
  file: { id, title: id, words: [] },
  source: { kind: "file", name: `${id}.json` },
  added,
  updated: added,
});

test("the added sets come in the order they were added; none without IndexedDB or when it fails", async () => {
  const { mem, sw, db } = fakeDb();
  for (const r of [rec("c", 3), rec("a", 1), rec("b", 2)]) mem.set(r.id, r);
  const sets = createAddedSets(db);
  assert.deepEqual(
    (await sets.loadAddedSets()).map((r) => r.added),
    [1, 2, 3],
  );
  sw.on = false;
  const calls = sw.getAllCalls;
  assert.deepEqual(await sets.loadAddedSets(), []);
  assert.equal(sw.getAllCalls, calls, "getAll is not called without IndexedDB");
  sw.on = true;
  sw.fail = true;
  assert.deepEqual(await sets.loadAddedSets(), []);
});

test("the added sets live in IndexedDB deu-trainer, store sets, key id, version 1", () => {
  assert.deepEqual(SETS_DB, { name: "deu-trainer", store: "sets", version: 1, keyPath: "id" });
});

test("putting and deleting a set go to the store as they are", async () => {
  const { mem, sw, db } = fakeDb();
  const sets = createAddedSets(db);
  const r = rec("x", 5);
  await sets.putAddedSet(r);
  assert.equal(mem.get("x"), r, "the record itself is stored");
  await sets.deleteAddedSet("x");
  assert.equal(mem.has("x"), false);
  assert.equal(sets.dbAvailable(), true);
  sw.on = false;
  assert.equal(sets.dbAvailable(), false);
});
