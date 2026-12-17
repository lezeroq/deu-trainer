// The AI for the app (DESIGN 23.5, 23.6): `ask`, the one function the app's logic calls, with the provider, model and
// key chosen in Settings; and Settings' AI block: the provider, the model, the key (write-only: only its last four
// characters are ever shown), its check, today's usage of the model and what is left of its free tier.
import * as A from "../domain/ai.ts";
import type { AiCode, AiTask } from "../domain/ai.ts";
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
    const key = c.deps.ai.key(provider.id);
    if (!key) return Promise.reject(new A.AiError("ai.noKey"));
    return c.deps.ai.ask({ provider, model: c.S.ai.model, key }, task, signal);
  };
}

export const hasKey = (c: Ctx): boolean => c.deps.ai.key(providerOf(c).id) !== null;

// `key` the last four characters of the stored key (null: none); `usage` today's of the model with its free tier,
// `left` what is left of it in percent (leftPercent); `test` the key check: running, worked, or why not.
export interface AiView {
  providers: { id: string; title: string }[];
  provider: string;
  providerTitle: string;
  model: string;
  modelTitle: string;
  models: { id: string; title: string }[];
  key: string | null;
  usage: { req: number; tok: number; rpd: number; tpd: number };
  left: number;
  test: "busy" | "ok" | AiCode | null;
}

export interface AiScreen {
  state: Readable<AiView>;
  setProvider(id: string): void;
  setModel(model: string): void; // one of the provider's models
  saveKey(key: string): boolean; // false: not a key, or it could not be stored
  deleteKey(): void;
  testKey(): Promise<void>;
}

export function createAiScreen(c: Ctx): AiScreen {
  const { S, state, hub, deps } = c;
  const shown = (): boolean => !state.run && state.tab === "settings";

  const view = hub.view((): AiView => {
    const p = providerOf(c);
    const m = A.modelOf(p, S.ai.model);
    const key = deps.ai.key(p.id);
    const used = deps.ai.usage(p.id, m.id);
    return {
      providers: A.PROVIDERS.map((x) => ({ id: x.id, title: x.title })),
      provider: p.id,
      providerTitle: p.title,
      model: m.id,
      modelTitle: m.title,
      models: p.models.map((x) => ({ id: x.id, title: x.title })),
      key: key === null ? null : key.slice(-4),
      usage: { ...used, rpd: m.rpd, tpd: m.tpd },
      left: A.leftPercent(used, m),
      test: state.aiTest,
    };
  });

  function store(change: () => void): void {
    if (!shown()) return;
    change();
    state.aiTest = null;
    c.save("ai");
    hub.changed();
  }

  return {
    state: view,
    setProvider(id) {
      const p = A.providerById(id);
      if (p && p.id !== S.ai.provider) store(() => (S.ai = { provider: p.id, model: p.model }));
    },
    setModel(model) {
      const m = providerOf(c).models.find((x) => x.id === model);
      if (m && m.id !== S.ai.model) store(() => (S.ai = { ...S.ai, model: m.id }));
    },
    saveKey(key) {
      if (!shown()) return false;
      const ok = deps.ai.setKey(providerOf(c).id, key);
      if (ok) state.aiTest = null;
      hub.changed();
      return ok;
    },
    deleteKey() {
      if (!shown()) return;
      deps.ai.deleteKey(providerOf(c).id);
      state.aiTest = null;
      hub.changed();
    },
    async testKey() {
      const p = providerOf(c);
      const key = deps.ai.key(p.id);
      if (!shown() || !key || state.aiTest === "busy") return;
      state.aiTest = "busy";
      hub.changed();
      const r = await deps.ai.testKey(p, key);
      if (state.aiTest !== "busy") return; // routed away or the key changed meanwhile
      state.aiTest = r ?? "ok";
      hub.changed();
    },
  };
}
