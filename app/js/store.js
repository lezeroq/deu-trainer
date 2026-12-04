// The sets the owner added, in IndexedDB (database "deu-trainer", store "sets"): { id, file, source, added, updated }.
// The rest of what the app remembers (localStorage) and the backup check are in src/data/.

/* ---------------- added sets in IndexedDB ---------------- */

const DB_NAME = "deu-trainer";
const DB_STORE = "sets";
let dbPromise = null;

export const dbAvailable = () => {
  try {
    return typeof indexedDB !== "undefined" && !!indexedDB;
  } catch {
    return false;
  }
};

function openDb() {
  if (!dbPromise)
    dbPromise = new Promise((resolve, reject) => {
      if (!dbAvailable()) return reject(new Error("IndexedDB is not available"));
      let req;
      try {
        req = indexedDB.open(DB_NAME, 1);
      } catch (e) {
        return reject(e);
      }
      req.onupgradeneeded = () => req.result.createObjectStore(DB_STORE, { keyPath: "id" });
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error("IndexedDB cannot be opened"));
      req.onblocked = () => reject(new Error("IndexedDB is blocked"));
    }).catch((e) => {
      dbPromise = null;
      throw e;
    });
  return dbPromise;
}

async function tx(mode, fn) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const t = db.transaction(DB_STORE, mode);
    const req = fn(t.objectStore(DB_STORE));
    t.oncomplete = () => resolve(req ? req.result : undefined);
    t.onerror = () => reject(t.error || new Error("IndexedDB error"));
    t.onabort = () => reject(t.error || new Error("IndexedDB transaction aborted"));
  });
}

// The added sets in the order they were added; [] when IndexedDB is missing or fails.
export async function loadAddedSets() {
  if (!dbAvailable()) return [];
  try {
    const all = await tx("readonly", (st) => st.getAll());
    return (all || []).sort((a, b) => (a.added || 0) - (b.added || 0));
  } catch {
    return [];
  }
}

export const putAddedSet = (rec) => tx("readwrite", (st) => st.put(rec));
export const deleteAddedSet = (id) => tx("readwrite", (st) => st.delete(id));
