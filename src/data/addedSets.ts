// The sets the owner added, kept in a record store (IndexedDB through src/platform/indexeddb.ts):
// { id, file, source, added, updated }. The rest of what the app remembers and the backup check are in store.ts
// and backup.ts.
import type { AddedSet } from "../domain/types.ts";
import type { DbSpec, RecordStore } from "./ports.ts";

// The database of the added sets; a change here loses every set the learners added.
export const SETS_DB: DbSpec = { name: "deu-trainer", store: "sets", version: 1, keyPath: "id" };

export interface AddedSets {
  dbAvailable(): boolean;
  loadAddedSets(): Promise<AddedSet[]>;
  putAddedSet(rec: AddedSet): Promise<unknown>;
  deleteAddedSet(id: string): Promise<unknown>;
}

export function createAddedSets(db: RecordStore<AddedSet>): AddedSets {
  return {
    dbAvailable: () => db.available(),

    // The added sets in the order they were added; [] when IndexedDB is missing or fails.
    async loadAddedSets() {
      if (!db.available()) return [];
      try {
        const all = await db.getAll();
        return (all || []).sort((a, b) => (a.added || 0) - (b.added || 0));
      } catch {
        return [];
      }
    },

    putAddedSet: (rec) => db.put(rec),
    deleteAddedSet: (id) => db.delete(id),
  };
}
