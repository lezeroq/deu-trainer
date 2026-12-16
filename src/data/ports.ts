// What data needs from the browser (docs/design/ARCHITECTURE.md, Layers): src/platform/ implements these, the
// tests give stand-ins. An implementation touches the browser only inside each call, so a browser that throws on
// access throws from the call, where data catches it.

// A string store by key: localStorage (src/platform/storage.ts).
export interface KeyValue {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

// Where a record store lives: an IndexedDB database, its one object store and the key path of the records.
export interface DbSpec {
  name: string;
  store: string;
  version: number;
  keyPath: string;
}

// Records keyed by id: an IndexedDB object store (src/platform/indexeddb.ts). `available` says whether the browser
// has one; `getAll`, `put` and `delete` reject when it is missing, fails to open or is blocked.
export interface RecordStore<T> {
  available(): boolean;
  getAll(): Promise<T[]>;
  put(record: T): Promise<unknown>;
  delete(id: string): Promise<unknown>;
}

// A response as data reads it: the browser's Response (`headers.get("Content-Length")`: the size, when the server
// says it).
export interface FetchResponse {
  ok: boolean;
  status: number;
  headers: { get(name: string): string | null };
  text(): Promise<string>;
  json(): Promise<unknown>;
}

// The abort signal of a request (the browser's AbortSignal): aborted, it ends the request.
export interface Signal {
  readonly aborted: boolean;
  addEventListener(type: "abort", fn: () => void): void;
  removeEventListener(type: "abort", fn: () => void): void;
}

// A new abort controller (the browser's AbortController): its signal and the abort.
export type Abort = () => { signal: Signal; abort(): void };

// A request of a URL: the browser's fetch (src/platform/fetch.ts). It rejects when the request fails (offline, a
// blocked origin, aborted); `cache: "no-store"` asks past the browser's cache and the service worker's. A GET without
// `method`; the AI's calls (DESIGN 23.5) send a method, headers, a body and a signal.
export type Fetch = (
  url: string,
  init?: {
    cache?: "no-store";
    method?: "GET" | "POST";
    headers?: Record<string, string>;
    body?: string;
    signal?: Signal;
  },
) => Promise<FetchResponse>;

// A timer: `fn` runs once after `ms`; the result cancels it (setTimeout / clearTimeout, as the app's Timers).
export interface Delay {
  after(ms: number, fn: () => void): () => void;
}
