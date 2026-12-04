// What data needs from the browser (docs/design/ARCHITECTURE.md, Layers): src/platform/ implements these, the
// tests give stand-ins. An implementation touches the browser only inside each call, so a browser that throws on
// access throws from the call, where data catches it.

// A string store by key: localStorage (src/platform/storage.ts).
export interface KeyValue {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}
