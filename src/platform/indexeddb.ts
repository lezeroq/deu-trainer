// An IndexedDB object store as data's RecordStore (src/data/ports.ts). Each call reads `indexedDB` itself, so a
// browser without it, or one that throws on access, rejects from that call, and making this object never throws.
// The database opens on the first call; a failed or blocked open is not kept, so the next call tries again. A
// connection the browser closes (iOS does so with an app left in the background) or that another version asks to
// give up is dropped, and a call that finds its connection closed opens it again once.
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
    if (dbPromise) return dbPromise;
    const opened: Promise<IDBDatabase> = (dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
      if (!available()) return reject(new Error("IndexedDB is not available"));
      let req: IDBOpenDBRequest;
      try {
        req = indexedDB.open(spec.name, spec.version);
      } catch (e) {
        // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- what open threw, as it was
        return reject(e);
      }
      req.onupgradeneeded = () => req.result.createObjectStore(spec.store, { keyPath: spec.keyPath });
      req.onsuccess = () => {
        const db = req.result;
        const drop = (): void => {
          if (dbPromise === opened) dbPromise = null;
        };
        db.onclose = drop;
        db.onversionchange = () => {
          drop();
          db.close();
        };
        resolve(db);
      };
      req.onerror = () => reject(req.error || new Error("IndexedDB cannot be opened"));
      req.onblocked = () => reject(new Error("IndexedDB is blocked"));
    }).catch((e: unknown) => {
      if (dbPromise === opened) dbPromise = null;
      throw e;
    }));
    return opened;
  }

  // `fn` always returns a request; the guard on it is kept from the old app. A connection that cannot start a
  // transaction any more (closed) is dropped and opened again, once.
  async function tx<R>(mode: IDBTransactionMode, fn: (st: IDBObjectStore) => IDBRequest<R>, again = true): Promise<R> {
    const opened = openDb();
    const db = await opened;
    let t: IDBTransaction;
    try {
      t = db.transaction(spec.store, mode);
    } catch (e) {
      if (dbPromise === opened) dbPromise = null;
      if (again) return tx(mode, fn, false);
      throw e;
    }
    return new Promise((resolve, reject) => {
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
