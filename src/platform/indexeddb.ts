// An IndexedDB object store as data's RecordStore (src/data/ports.ts). Each call reads `indexedDB` itself, so a
// browser without it, or one that throws on access, rejects from that call, and making this object never throws.
// The database opens on the first call; a failed or blocked open is not kept, so the next call tries again.
import type { DbSpec, RecordStore } from "../data/ports.ts";

export function indexedDbStore<T>(spec: DbSpec): RecordStore<T> {
  let dbPromise: Promise<IDBDatabase> | null = null;

  const available = (): boolean => {
    try {
      return typeof indexedDB !== "undefined" && !!indexedDB;
    } catch {
      return false;
    }
  };

  function openDb(): Promise<IDBDatabase> {
    if (!dbPromise)
      dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
        if (!available()) return reject(new Error("IndexedDB is not available"));
        let req: IDBOpenDBRequest;
        try {
          req = indexedDB.open(spec.name, spec.version);
        } catch (e) {
          // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- what open threw, as it was
          return reject(e);
        }
        req.onupgradeneeded = () => req.result.createObjectStore(spec.store, { keyPath: spec.keyPath });
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error || new Error("IndexedDB cannot be opened"));
        req.onblocked = () => reject(new Error("IndexedDB is blocked"));
      }).catch((e: unknown) => {
        dbPromise = null;
        throw e;
      });
    return dbPromise;
  }

  // `fn` always returns a request; the guard on it is kept from the old app.
  async function tx<R>(mode: IDBTransactionMode, fn: (st: IDBObjectStore) => IDBRequest<R>): Promise<R> {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const t = db.transaction(spec.store, mode);
      const req = fn(t.objectStore(spec.store));
      t.oncomplete = () => resolve(req ? req.result : (undefined as R));
      t.onerror = () => reject(t.error || new Error("IndexedDB error"));
      t.onabort = () => reject(t.error || new Error("IndexedDB transaction aborted"));
    });
  }

  return {
    available,
    getAll: () => tx("readonly", (st) => st.getAll() as IDBRequest<T[]>),
    put: (record) => tx("readwrite", (st) => st.put(record)),
    delete: (id) => tx("readwrite", (st) => st.delete(id)),
  };
}
