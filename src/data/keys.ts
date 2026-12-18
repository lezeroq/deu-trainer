// The AI keys (DESIGN 23.6): one bundle of every provider's key, sealed with AES-256-GCM in KeyValue "da1:ai:vault"
// (outside "da1:v2:", so never in a backup or an export). A passphrase (PBKDF2) or a passkey's PRF secret (HKDF)
// unlocks it; then the keys and the AES key live in memory only, here, until an hour passes without use (no
// pointer, key or AI request), the page is reloaded or the keys are reset. The provider ids are stored in plain text
// and bound to the sealed bundle (its additional data), so changing them in storage fails the unlock.
import { PROVIDERS } from "../domain/ai.ts";
import type { Cipher, Delay, KeyValue, Passkey, SecretKey } from "./ports.ts";

export const VAULT_KEY = "da1:ai:vault";
export const OLD_PREFIX = "da1:ai:key:"; // + provider id: where keys were kept in plain text before the vault
export const ITER = 600_000; // PBKDF2-HMAC-SHA-256 rounds (OWASP 2023)
export const IDLE_MS = 3_600_000; // without use this long, the keys in memory are wiped
export const MIN_PASSPHRASE = 12; // characters
const KEY_MAX = 300;

export type Method = "passphrase" | "passkey";

// As stored: `salt` (16 bytes) is PBKDF2's salt or the PRF's input, `iv` (12 bytes) new on every save, `ct` the
// sealed JSON { <provider>: <key> }; `iter` only with a passphrase, `cred` (base64url) only with a passkey.
export interface Vault {
  v: 1;
  method: Method;
  names: string[];
  salt: string;
  iter?: number;
  cred?: string;
  iv: string;
  ct: string;
}

// What Settings shows: the vault's method (null: none), the providers in it, whether it is unlocked, whether a stored
// vault cannot be read (only a reset helps), and whether a passkey was made whose PRF output is still to be read
// (`confirm`, on a tap of its own).
export interface KeysState {
  method: Method | null;
  names: string[];
  open: boolean;
  broken: boolean;
  confirm: boolean;
}

// "confirm": the passkey was made without a PRF output; `confirm` reads it (Safari wants a fresh tap for that).
export type SetupResult = "ok" | "noPrf" | "confirm" | "failed";

export interface Keys {
  state(): KeysState;
  key(provider: string): string | null; // usable now: the unlocked vault's
  touch(): void; // a use: the hour starts again (unless it has passed: then the keys are wiped first)
  check(): void; // the hour has passed (a suspended page runs no timer): the keys are wiped
  onLock(fn: () => void): void; // the keys in memory (a held key and a waiting passkey too) were wiped by the hour
  // a key typed before the vault waits here for the setup, under the hour; null drops it and a passkey waiting for it
  hold(key: string | null): void;
  held(): string | null;
  canPasskey(): Promise<boolean>;
  // a new vault holding `add`
  setup(how: { passphrase: string } | "passkey", add: { provider: string; key: string }): Promise<SetupResult>;
  // after "confirm": the passkey's PRF output read (Face ID again), then the vault made with `add`
  confirm(add: { provider: string; key: string }): Promise<SetupResult>;
  unlock(passphrase?: string): Promise<boolean>; // false: a wrong passphrase, or the passkey failed
  set(provider: string, key: string): Promise<boolean>; // needs the vault unlocked; false: not a key, or not stored
  remove(provider: string): Promise<boolean>; // the last key out deletes the vault
  reset(): void; // the vault, the keys in memory and a passkey waiting for its PRF are gone
}

export interface KeysDeps {
  kv: KeyValue;
  cipher: Cipher;
  passkey: Passkey;
  timers: Delay;
  now(): number; // real time
}

// A key as typed: trimmed; null when empty, too long or with spaces inside.
export function cleanKey(key: string): string | null {
  const k = key.trim();
  return !k || k.length > KEY_MAX || /\s/.test(k) ? null : k;
}

// Storage that throws (blocked) changes nothing here.
function tryStorage(fn: () => void): void {
  try {
    fn();
  } catch {
    /* storage blocked */
  }
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const B64 = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;
const NAME = /^[a-z0-9-]{1,40}$/;

// The stored item, checked (it is untrusted input): exactly the fields of its method, each of its form. Null: not a
// vault.
export function vaultOf(v: unknown): Vault | null {
  if (!isObj(v) || v.v !== 1 || (v.method !== "passphrase" && v.method !== "passkey")) return null;
  const own = v.method === "passphrase" ? "iter" : "cred";
  const fields = ["v", "method", "names", "salt", own, "iv", "ct"];
  if (Object.keys(v).length !== fields.length || !fields.every((f) => Object.hasOwn(v, f))) return null;
  const { names, salt, iv, ct } = v;
  if (!Array.isArray(names) || !names.length || names.length > 20) return null;
  if (!names.every((n) => typeof n === "string" && NAME.test(n)) || new Set(names).size !== names.length) return null;
  if (typeof salt !== "string" || salt.length !== 24 || !B64.test(salt)) return null;
  if (typeof iv !== "string" || iv.length !== 16 || !B64.test(iv)) return null;
  if (typeof ct !== "string" || ct.length < 24 || ct.length > 20_000 || !B64.test(ct)) return null;
  if (v.method === "passphrase" ? v.iter !== ITER : typeof v.cred !== "string" || !/^[A-Za-z0-9_-]{16,1400}$/.test(v.cred))
    return null;
  return v as unknown as Vault;
}

// The additional data sealed with the bundle: everything stored in plain text but the salt and the IV, which the key
// and GCM already bind.
export const aadOf = (v: Omit<Vault, "iv" | "ct">): string =>
  JSON.stringify([v.v, v.method, v.names, v.iter ?? null, v.cred ?? null]);

export function createKeys(d: KeysDeps): Keys {
  // the unlocked vault: its AES key, its salt (which vault it is), the keys
  let open: { key: SecretKey; salt: string; keys: Record<string, string> } | null = null;
  let lastUse = 0;
  let cancel: (() => void) | null = null;
  const listeners: (() => void)[] = [];
  let made: { salt: string; cred: string } | null = null; // a passkey made without a PRF output (setup's "confirm")
  let waiting: string | null = null; // a key typed before the vault, for the setup
  const live = (): boolean => open !== null || waiting !== null || made !== null;

  // shortcut: remove after 2027-01-31, only cleans the old plain keys
  for (const p of PROVIDERS)
    tryStorage(() => d.kv.getItem(OLD_PREFIX + p.id) !== null && d.kv.removeItem(OLD_PREFIX + p.id));

  function stored(): Vault | "broken" | null {
    let raw: string | null;
    try {
      raw = d.kv.getItem(VAULT_KEY);
    } catch {
      return null;
    }
    if (raw === null) return null;
    try {
      return vaultOf(JSON.parse(raw)) ?? "broken";
    } catch {
      return "broken";
    }
  }
  // the memory of this vault, when it is the one unlocked (another copy of the app may have made a new one)
  const unlocked = (v: Vault | "broken" | null) => (open && v && v !== "broken" && open.salt === v.salt ? open : null);

  function wipe(notify: boolean): void {
    cancel?.();
    cancel = null;
    const was = live();
    open = null;
    waiting = null;
    made = null;
    if (was && notify) for (const fn of listeners) fn();
  }
  const idle = (): boolean => live() && d.now() - lastUse >= IDLE_MS;
  // a timer for the rest of the hour; when it fires early (a use since), another for what is left then
  function arm(): void {
    cancel?.();
    cancel = d.timers.after(Math.max(0, lastUse + IDLE_MS - d.now()), () => {
      cancel = null;
      if (idle()) wipe(true);
      else if (live()) arm();
    });
  }
  function used(): void {
    lastUse = d.now();
    arm();
  }
  function opened(key: SecretKey, salt: string, keys: Record<string, string>): void {
    open = { key, salt, keys };
    waiting = null;
    used();
  }

  // The bundle of `v` opened with `key`: exactly the names' keys; null when the key is wrong or anything changed.
  async function read(v: Vault, key: SecretKey): Promise<Record<string, string> | null> {
    const text = await d.cipher.open(key, v.iv, aadOf(v), v.ct);
    if (text === null) return null;
    let keys: unknown;
    try {
      keys = JSON.parse(text);
    } catch {
      return null;
    }
    if (!isObj(keys) || Object.keys(keys).length !== v.names.length) return null;
    if (!v.names.every((n) => typeof keys[n] === "string" && cleanKey(keys[n]) === keys[n])) return null;
    return keys as Record<string, string>;
  }
  // `keys` sealed under `base` with a new IV and stored, if `still` holds after the sealing (no reset or other vault
  // meanwhile); false when it does not or storage refuses it.
  async function write(
    base: Omit<Vault, "names" | "iv" | "ct">,
    key: SecretKey,
    keys: Record<string, string>,
    still: () => boolean,
  ): Promise<boolean> {
    const head = { ...base, names: Object.keys(keys) };
    const iv = d.cipher.random(12);
    const v: Vault = { ...head, iv, ct: await d.cipher.seal(key, iv, aadOf(head), JSON.stringify(keys)) };
    if (!still()) return false;
    try {
      d.kv.setItem(VAULT_KEY, JSON.stringify(v));
      return true;
    } catch {
      return false;
    }
  }
  const baseOf = (v: Vault): Omit<Vault, "names" | "iv" | "ct"> =>
    v.method === "passphrase"
      ? { v: 1, method: v.method, salt: v.salt, iter: ITER }
      : { v: 1, method: v.method, salt: v.salt, cred: v.cred! };

  // The unlocked vault's bundle as stored now (another copy of the app may have changed it), changed by `change`
  // and stored again.
  async function change(edit: (keys: Record<string, string>) => void): Promise<boolean> {
    const v = stored();
    const o = unlocked(v);
    if (!o || !v || v === "broken") return false;
    try {
      const keys = await read(v, o.key);
      if (!keys) return false;
      edit(keys);
      if (!Object.keys(keys).length) {
        reset();
        return true;
      }
      if (!(await write(baseOf(v), o.key, keys, () => open === o && unlocked(stored()) === o))) return false;
      o.keys = keys;
      lastUse = d.now();
      return true;
    } catch {
      return false;
    }
  }

  function reset(): void {
    tryStorage(() => d.kv.removeItem(VAULT_KEY));
    made = null;
    wipe(false);
  }

  // The new vault of `base` and `key` with `add` stored and opened.
  async function make(
    base: Omit<Vault, "names" | "iv" | "ct">,
    key: SecretKey,
    add: { provider: string; key: string },
  ): Promise<SetupResult> {
    const k = cleanKey(add.key);
    if (!k || !NAME.test(add.provider)) return "failed";
    const keys = { [add.provider]: k };
    if (!(await write(base, key, keys, () => stored() === null))) return "failed"; // another copy made one meanwhile
    made = null;
    opened(key, base.salt, keys);
    return "ok";
  }

  return {
    state() {
      const v = stored();
      const vault = v === "broken" ? null : v;
      return {
        method: vault?.method ?? null,
        names: vault?.names ?? [],
        open: unlocked(v) !== null,
        broken: v === "broken",
        confirm: made !== null && v === null,
      };
    },
    key: (provider) => unlocked(stored())?.keys[provider] ?? null,
    touch() {
      if (idle()) return wipe(true);
      if (live()) lastUse = d.now();
    },
    check() {
      if (idle()) wipe(true);
    },
    onLock(fn) {
      listeners.push(fn);
    },
    hold(key) {
      waiting = key;
      if (key === null) made = null;
      else used();
    },
    held: () => waiting,
    canPasskey: () => d.passkey.available().catch(() => false),
    async setup(how, add) {
      if (stored() !== null || !cleanKey(add.key)) return "failed";
      made = null;
      try {
        const salt = d.cipher.random(16);
        if (how !== "passkey") {
          if ([...how.passphrase].length < MIN_PASSPHRASE) return "failed";
          const key = await d.cipher.fromPassphrase(how.passphrase, salt, ITER);
          return await make({ v: 1, method: "passphrase", salt, iter: ITER }, key, add);
        }
        const c = await d.passkey.create(salt);
        if (c === null || c === "noPrf") return c ?? "failed";
        if (!c.prf) {
          made = { salt, cred: c.cred };
          used();
          return "confirm";
        }
        return await make({ v: 1, method: "passkey", salt, cred: c.cred }, await d.cipher.fromPrf(c.prf), add);
      } catch {
        return "failed"; // no WebCrypto (an insecure origin), or it failed
      }
    },
    async confirm(add) {
      const m = made;
      if (!m || stored() !== null) return "failed";
      try {
        const prf = await d.passkey.get(m.cred, m.salt);
        if (!prf) return "failed"; // cancelled: the passkey still waits, no vault
        return await make({ v: 1, method: "passkey", salt: m.salt, cred: m.cred }, await d.cipher.fromPrf(prf), add);
      } catch {
        return "failed";
      }
    },
    async unlock(passphrase) {
      const v = stored();
      if (!v || v === "broken") return false;
      try {
        let key: SecretKey;
        if (v.method === "passphrase") {
          if (!passphrase) return false;
          key = await d.cipher.fromPassphrase(passphrase, v.salt, v.iter!);
        } else {
          const prf = await d.passkey.get(v.cred!, v.salt);
          if (!prf) return false;
          key = await d.cipher.fromPrf(prf);
        }
        const keys = await read(v, key);
        if (!keys) return false;
        opened(key, v.salt, keys);
        return true;
      } catch {
        return false;
      }
    },
    async set(provider, key) {
      const k = cleanKey(key);
      return !!k && change((keys) => (keys[provider] = k));
    },
    remove: (provider) => change((keys) => delete keys[provider]),
    reset,
  };
}
