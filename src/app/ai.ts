// The AI for the app (DESIGN 23.5, 23.6): `ask`, the one function the app's logic calls, with the provider, model and
// key chosen in Settings; and Settings' AI block: the provider, the model, the key (write-only: only its last four
// characters are ever shown), its vault (set up with a passkey or a passphrase, unlocked, reset), its check, today's
// usage of the model and what is left of its free tier; the AI request log's screen (tab "ailog").
import * as A from "../domain/ai.ts";
import type { AiCode, AiTask } from "../domain/ai.ts";
import { cleanKey, MIN_PASSPHRASE } from "../data/keys.ts";
import type { Method } from "../data/keys.ts";
import type { Signal } from "../data/ports.ts";
import type { Ctx } from "./context.ts";
import type { Readable } from "./observable.ts";

export type Ask = <T>(task: AiTask<T>, signal?: Signal) => Promise<T>;

// The provider chosen (the stored one is always known: aiSettingsOf).
const providerOf = (c: Ctx): A.Provider => A.providerById(c.S.ai.provider) ?? A.PROVIDERS[0]!;

// The task's checked value from the provider chosen; rejects with an AiError, "ai.noKey" without a key.
export function askerOf(c: Ctx): Ask {
  return (task, signal) => {
    const provider = providerOf(c);
    c.deps.keys.touch(); // a request is a use (after an hour without one the keys are gone first)
    const key = c.deps.keys.key(provider.id);
    if (!key) return Promise.reject(new A.AiError("ai.noKey"));
    return c.deps.ai.ask({ provider, model: c.S.ai.model, key }, task, signal);
  };
}

// The chosen provider's key is usable now (in the unlocked vault).
export const hasKey = (c: Ctx): boolean => c.deps.keys.key(providerOf(c).id) !== null;
// How the chosen provider's key, in the locked vault, opens; null when it is not locked away.
export function lockedBy(c: Ctx): Method | null {
  const k = c.deps.keys.state();
  return k.method && !k.open && k.names.includes(providerOf(c).id) ? k.method : null;
}

// The vault's setup and unlock as the screens show them: `method` the setup's (found at the start: a passkey where
// the device has one, else a passphrase; a passphrase after a passkey without PRF), `busy` a setup or unlock runs,
// `msg` the last one's failure, `confirm` the reset's question is open. A key typed before there was a vault waits
// in `keys.held()`, under the vault's hour.
export type KeysMsg = "keys.short" | "keys.differ" | "keys.wrong" | "keys.failed" | "keys.setupFailed" | "keys.noPrf";
export interface KeysUi {
  method: Method | null;
  busy: boolean;
  msg: KeysMsg | null;
  confirm: boolean;
}
export const keysStart = (): KeysUi => ({ method: null, busy: false, msg: null, confirm: false });

// The vault unlocked with the passphrase, or the passkey without one; the failure in `aiKeys.msg`. Whether it worked.
export async function unlockKeys(c: Ctx, passphrase?: string): Promise<boolean> {
  const ui = c.state.aiKeys;
  const by = c.deps.keys.state().method;
  if (ui.busy || !by || c.deps.keys.state().open) return false;
  ui.busy = true;
  ui.msg = null;
  c.hub.changed();
  const ok = await c.deps.keys.unlock(passphrase);
  ui.busy = false;
  if (!ok) ui.msg = by === "passphrase" ? "keys.wrong" : "keys.failed";
  c.hub.changed();
  return ok;
}

// `key` the last four characters of the usable key (null: none, or locked); `stored` a key of the provider is in the
// vault; `vault` the vault: its method (null: none), the titles of its providers, unlocked, not readable; `setup` the
// setup to show (a key typed waits for a vault) by its method; `confirmPasskey` the setup's second tap (the passkey
// was made without its PRF output); `pending` the last four of a key typed before the vault, which waits for it;
// `unlock` the unlock to show (the vault is locked); `busy`, `msg`, `confirm` as in KeysUi; `usage` today's of the
// model with its free tier, `left` what is left of it in percent (leftPercent); `test` the key check: running,
// worked, or why not.
export interface AiView {
  providers: { id: string; title: string }[];
  provider: string;
  providerTitle: string;
  model: string;
  modelTitle: string;
  models: { id: string; title: string }[];
  key: string | null;
  stored: boolean;
  vault: { method: Method | null; names: string; open: boolean; broken: boolean };
  confirmPasskey: boolean;
  pending: string | null;
  setup: Method | null;
  unlock: Method | null;
  busy: boolean;
  msg: KeysMsg | null;
  confirm: boolean;
  usage: { req: number; tok: number; rpd: number; tpd: number };
  left: number;
  test: "busy" | "ok" | AiCode | null;
}

// The request log shown: every attempt logged or only the failed ones (`all`), the filter (`errors`), the entries as
// text, newest first, and all of them as the one text that Copy copies.
export interface AiLogView {
  all: boolean;
  errors: boolean;
  entries: { text: string; error: boolean }[];
  text: string;
}

export interface AiScreen {
  state: Readable<AiView>;
  log: Readable<AiLogView>;
  setLogAll(on: boolean): void; // log every attempt, or only the failed ones
  setLogErrors(on: boolean): void; // the filter: only the failed attempts, or all
  clearLog(): void;
  setProvider(id: string): void;
  setModel(model: string): void; // one of the provider's models
  saveKey(key: string): Promise<boolean>; // false: not a key, or it could not be stored; no vault: it waits for one
  deleteKey(): Promise<void>;
  testKey(): Promise<void>;
  setupPasskey(): Promise<void>;
  confirmPasskey(): Promise<void>; // the setup's second tap: Face ID again, for the passkey's PRF output
  setupPassphrase(passphrase: string, again: string): Promise<boolean>; // whether the vault was made
  unlock(passphrase?: string): Promise<boolean>;
  askReset(): void; // the reset's question, or closes it
  reset(): void; // the vault, every key and the keys in memory are gone
}

export function createAiScreen(c: Ctx): AiScreen {
  const { S, state, hub, deps } = c;
  const shown = (): boolean => !state.run && state.tab === "settings";

  const view = hub.view((): AiView => {
    const p = providerOf(c);
    const m = A.modelOf(p, S.ai.model);
    const key = deps.keys.key(p.id);
    const k = deps.keys.state();
    const ui = state.aiKeys;
    const held = deps.keys.held();
    const used = deps.ai.usage(p.id, m.id);
    return {
      providers: A.PROVIDERS.map((x) => ({ id: x.id, title: x.title })),
      provider: p.id,
      providerTitle: p.title,
      model: m.id,
      modelTitle: m.title,
      models: p.models.map((x) => ({ id: x.id, title: x.title })),
      key: key === null ? null : key.slice(-4),
      stored: k.names.includes(p.id),
      vault: {
        method: k.method,
        names: k.names.map((id) => A.providerById(id)?.title ?? id).join(", "),
        open: k.open,
        broken: k.broken,
      },
      pending: held === null ? null : held.slice(-4),
      setup: !k.method && !k.broken && held !== null ? ui.method : null,
      confirmPasskey: k.confirm && held !== null,
      unlock: k.method && !k.open ? k.method : null,
      busy: ui.busy,
      msg: ui.msg,
      confirm: ui.confirm,
      usage: { ...used, rpd: m.rpd, tpd: m.tpd },
      left: A.leftPercent(used, m),
      test: state.aiTest,
    };
  });

  const logView = hub.view((): AiLogView => {
    if (state.tab !== "ailog") return { all: false, errors: false, entries: [], text: "" };
    const shownLog = A.logShown(deps.ai.log(), state.aiLogErrors);
    return {
      all: deps.ai.logAll(),
      errors: state.aiLogErrors,
      entries: shownLog.map((e) => ({ text: A.logEntryText(e), error: e.code !== "ok" })),
      text: A.logText(shownLog),
    };
  });
  const onLog = (change: () => void): void => {
    if (state.run || state.tab !== "ailog") return;
    change();
    hub.changed();
  };

  function store(change: () => void): void {
    if (!shown()) return;
    change();
    state.aiTest = null;
    c.save("ai");
    hub.changed();
  }

  // The vault made with the key typed (`confirm`: the passkey's second tap); a passkey without PRF turns the setup to
  // a passphrase.
  async function setup(how: "passkey" | { passphrase: string } | "confirm"): Promise<boolean> {
    const ui = state.aiKeys;
    deps.keys.touch(); // the hour first: an expired held key is gone (sync: WebAuthn below keeps the tap)
    const held = deps.keys.held();
    if (held === null) return false;
    ui.busy = true;
    ui.msg = null;
    hub.changed();
    const add = { provider: providerOf(c).id, key: held };
    const r = await (how === "confirm" ? deps.keys.confirm(add) : deps.keys.setup(how, add));
    ui.busy = false;
    if (r === "noPrf") ui.method = "passphrase";
    ui.msg = r === "ok" || r === "confirm" ? null : r === "noPrf" ? "keys.noPrf" : "keys.setupFailed";
    state.aiTest = null;
    hub.changed();
    return r === "ok";
  }

  return {
    state: view,
    log: logView,
    setLogAll: (on) => onLog(() => deps.ai.setLogAll(on)),
    setLogErrors: (on) => onLog(() => (state.aiLogErrors = on)),
    clearLog: () => onLog(() => deps.ai.clearLog()),
    setProvider(id) {
      const p = A.providerById(id);
      if (p && p.id !== S.ai.provider) store(() => (S.ai = { provider: p.id, model: p.model }));
    },
    setModel(model) {
      const m = providerOf(c).models.find((x) => x.id === model);
      if (m && m.id !== S.ai.model) store(() => (S.ai = { ...S.ai, model: m.id }));
    },
    async saveKey(text) {
      const key = cleanKey(text);
      if (!shown() || !key || state.aiKeys.busy) return false;
      const k = deps.keys.state();
      if (k.broken || (k.method && !k.open)) return false;
      state.aiTest = null;
      state.aiKeys.msg = null;
      if (!k.method) deps.keys.hold(key); // the setup stores it
      const ok = !k.method || (await deps.keys.set(providerOf(c).id, key));
      hub.changed();
      return ok;
    },
    async deleteKey() {
      if (!shown() || state.aiKeys.busy) return; // a setup that runs would store its key all the same
      if (deps.keys.held() === null) await deps.keys.remove(providerOf(c).id);
      else deps.keys.hold(null); // the passkey waiting for its PRF goes with it
      state.aiTest = null;
      hub.changed();
    },
    async testKey() {
      if (!shown() || state.aiTest === "busy") return;
      deps.keys.touch(); // a request is a use; after the hour the key is wiped first
      const p = providerOf(c);
      const key = deps.keys.key(p.id);
      if (!key) return;
      state.aiTest = "busy";
      hub.changed();
      const r = await deps.ai.testKey(p, key);
      if (state.aiTest !== "busy") return; // routed away or the key changed meanwhile
      state.aiTest = r ?? "ok";
      hub.changed();
    },
    async setupPasskey() {
      if (!shown() || state.aiKeys.busy) return;
      await setup("passkey");
    },
    async confirmPasskey() {
      if (!shown() || state.aiKeys.busy || !deps.keys.state().confirm) return;
      await setup("confirm");
    },
    async setupPassphrase(passphrase, again) {
      if (!shown() || state.aiKeys.busy) return false;
      const msg = [...passphrase].length < MIN_PASSPHRASE ? "keys.short" : passphrase !== again ? "keys.differ" : null;
      if (msg) {
        state.aiKeys.msg = msg;
        hub.changed();
        return false;
      }
      return setup({ passphrase });
    },
    unlock: (passphrase) => (shown() ? unlockKeys(c, passphrase) : Promise.resolve(false)),
    askReset() {
      if (!shown()) return;
      state.aiKeys.confirm = !state.aiKeys.confirm;
      hub.changed();
    },
    reset() {
      if (!shown() || !state.aiKeys.confirm || state.aiKeys.busy) return;
      deps.keys.reset();
      state.aiKeys = { ...keysStart(), method: state.aiKeys.method };
      state.aiTest = null;
      hub.changed();
    },
  };
}
