// The sets the owner added, kept in a record store (IndexedDB through src/platform/indexeddb.ts):
// { id, file, source, added, updated }. The rest of what the app remembers and the backup check are in store.ts
// and backup.ts.
import { ID_RE } from "../domain/sets.ts";
import type { AddedSet } from "../domain/types.ts";
import { isObj, sourceOk } from "./backup.ts";
import type { DbSpec, RecordStore } from "./ports.ts";

// The database of the added sets; a change here loses every set the learners added.
export const SETS_DB: DbSpec = { name: "deu-trainer", store: "sets", version: 1, keyPath: "id" };

// What the start reads: the records, and whether some could not be read (the store failed, or a record is not the
// record of an added set; its file is checked apart, as the set's).
export interface LoadedSets {
  sets: AddedSet[];
  failed: boolean;
}

// A record as storeSet writes it: a set id, a file, a source and the two stamps.
const recordOk = (r: unknown): r is AddedSet =>
  isObj(r) &&
  typeof r.id === "string" &&
  ID_RE.test(r.id) &&
  "file" in r &&
  sourceOk(r.source) &&
  Number.isFinite(r.added) &&
  Number.isFinite(r.updated);

export interface AddedSets {
  dbAvailable(): boolean;
  loadAddedSets(): Promise<LoadedSets>;
  putAddedSet(rec: AddedSet): Promise<unknown>;
  deleteAddedSet(id: string): Promise<unknown>;
}

export function createAddedSets(db: RecordStore<AddedSet>): AddedSets {
  return {
    dbAvailable: () => db.available(),

    // The added sets in the order they were added: none when IndexedDB is missing; none and `failed` when it fails,
    // the good ones and `failed` when a record is not one.
    async loadAddedSets() {
      if (!db.available()) return { sets: [], failed: false };
      let all: unknown;
      try {
        all = await db.getAll();
      } catch {
        return { sets: [], failed: true };
      }
      const sets = (Array.isArray(all) ? all : []).filter(recordOk).sort((a, b) => a.added - b.added);
      return { sets, failed: !Array.isArray(all) || sets.length < all.length };
    },

    putAddedSet: (rec) => db.put(rec),
    deleteAddedSet: (id) => db.delete(id),
  };
}
