// The browser's localStorage as data's KeyValue (src/data/ports.ts). Each call reads `localStorage` itself, so a
// browser that throws on access (storage disabled, private mode) throws from that call, inside data's try/catch,
// and making this object never throws.
import type { KeyValue } from "../data/ports.ts";

export function browserKeyValue(): KeyValue {
  return {
    getItem: (key) => localStorage.getItem(key),
    setItem: (key, value) => localStorage.setItem(key, value),
    removeItem: (key) => localStorage.removeItem(key),
  };
}

// Asks the browser to keep the app's storage under storage pressure, once the app has started; a refusal changes
// nothing.
export function persistStorage(): void {
  if (navigator.storage && "persist" in navigator.storage) navigator.storage.persist().catch(() => {});
}
