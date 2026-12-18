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

// A non-extractable AES-256-GCM key (the browser's CryptoKey), which data only passes back to the Cipher.
export interface SecretKey {
  readonly secretKey: true;
}

// WebCrypto for the AI keys' vault (src/platform/cipher.ts). Bytes travel as base64 (standard, with padding).
// `fromPassphrase`: PBKDF2-HMAC-SHA-256 with `salt` and `iter` rounds; `fromPrf`: HKDF-SHA-256 of a passkey's PRF
// output. `seal`/`open`: AES-GCM with `iv` and the additional data `aad`; `open` gives null when the key is wrong or
// anything sealed was changed.
export interface Cipher {
  random(bytes: number): string;
  fromPassphrase(passphrase: string, salt: string, iter: number): Promise<SecretKey>;
  fromPrf(prf: Uint8Array): Promise<SecretKey>;
  seal(key: SecretKey, iv: string, aad: string, text: string): Promise<string>;
  open(key: SecretKey, iv: string, aad: string, sealed: string): Promise<string | null>;
}

// A passkey of this host whose PRF secret unlocks the vault (src/platform/passkey.ts); `salt` is the PRF's input,
// `cred` the credential id in base64url. `available`: a platform authenticator with user verification, and PRF not
// known to be missing. `create`: the new credential and its PRF output (null when the browser gives it only on a
// sign-in), "noPrf" when the passkey has no PRF, null when cancelled or failed. `get`: the PRF output, or null.
export interface Passkey {
  available(): Promise<boolean>;
  create(salt: string): Promise<{ cred: string; prf: Uint8Array | null } | "noPrf" | null>;
  get(cred: string, salt: string): Promise<Uint8Array | null>;
}
