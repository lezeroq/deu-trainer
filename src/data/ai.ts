// The AI client (DESIGN 23.5): a chat call to a provider over Fetch, with a timeout per attempt, retries and the
// day's usage; the key check (`GET <url>/models`, no tokens). The keys and the usage are in KeyValue under "da1:ai:",
// outside the progress ("da1:v2:"), so never in a backup or an export. A failure is an AiError with a code: never the
// response's body, never the key.
import * as A from "../domain/ai.ts";
import type { AiTask, Provider } from "../domain/ai.ts";
import { dayKey } from "../domain/engine.ts";
import type { Abort, Delay, Fetch, FetchResponse, KeyValue, Signal } from "./ports.ts";

export const KEY_PREFIX = "da1:ai:key:"; // + provider id
export const USAGE_KEY = "da1:ai:usage";
export const TIMEOUT_MS = 30_000; // per attempt
export const RETRY_MS = [1000, 3000]; // the waits before the second and the third attempt
const KEY_MAX = 300;

// What a call is made with: the provider, the model and the key.
export interface AiConf {
  provider: Provider;
  model: string;
  key: string;
}

export interface Ai {
  // the task's checked value; rejects with an AiError ("ai.aborted" once `signal` aborts)
  ask<T>(conf: AiConf, task: AiTask<T>, signal?: Signal): Promise<T>;
  // null: the key works; else why not
  testKey(provider: Provider, key: string): Promise<A.AiCode | null>;
  key(provider: string): string | null;
  setKey(provider: string, key: string): boolean; // false: not a key (empty, spaces, too long) or storage failed
  deleteKey(provider: string): void;
  usage(provider: string, model: string): { req: number; tok: number }; // today's, local real time
}

export interface AiDeps {
  fetch: Fetch;
  kv: KeyValue;
  timers: Delay;
  abort: Abort;
  now(): number; // real time: the usage's day
}

export function createAi(d: AiDeps): Ai {
  const today = (): string => dayKey(new Date(d.now()));

  function readUsage(): A.Usage {
    try {
      return A.usageOf(JSON.parse(d.kv.getItem(USAGE_KEY) ?? "null"));
    } catch {
      return {};
    }
  }
  function count(conf: AiConf, tokens: number): void {
    try {
      const key = A.usageKey(conf.provider.id, conf.model);
      d.kv.setItem(USAGE_KEY, JSON.stringify(A.addUsage(readUsage(), key, today(), tokens)));
    } catch {
      /* storage full or blocked: the count is lost, the answer is not */
    }
  }

  // One request with its own timeout, aborted with `outer` too; `read` takes the response within the same time. No
  // answer (offline, the timeout) is "ai.net", the learner's abort "ai.aborted".
  async function request<R>(
    url: string,
    init: Parameters<Fetch>[1],
    outer: Signal | undefined,
    read: (res: FetchResponse) => Promise<R>,
  ): Promise<R> {
    if (outer?.aborted) throw new A.AiError("ai.aborted");
    const ctl = d.abort();
    const stop = (): void => ctl.abort();
    outer?.addEventListener("abort", stop);
    const cancel = d.timers.after(TIMEOUT_MS, stop);
    try {
      return await read(await d.fetch(url, { ...init, signal: ctl.signal }));
    } catch (e) {
      if (outer?.aborted) throw new A.AiError("ai.aborted");
      if (e instanceof A.AiError) throw e;
      throw new A.AiError("ai.net");
    } finally {
      cancel();
      outer?.removeEventListener("abort", stop);
    }
  }

  const headers = (key: string): Record<string, string> => ({
    Authorization: `Bearer ${key}`,
    "Content-Type": "application/json",
  });

  // One attempt: the response's status as a code, else the answer counted and checked.
  function attempt<T>(conf: AiConf, task: AiTask<T>, signal?: Signal): Promise<T> {
    const body = JSON.stringify(A.requestBody(conf.model, task));
    return request(
      `${conf.provider.url}/chat/completions`,
      { method: "POST", headers: headers(conf.key), body },
      signal,
      async (res) => {
        if (!res.ok) throw new A.AiError(A.statusCode(res.status), A.retryAfter(res.headers.get("retry-after")));
        let json: unknown;
        try {
          json = await res.json();
        } catch {
          count(conf, 0);
          throw new A.AiError("ai.format");
        }
        const { tokens, value } = A.readAnswer(json, task.check);
        count(conf, tokens);
        if (value === null) throw new A.AiError("ai.format");
        return value;
      },
    );
  }

  // The wait before the next attempt; the learner's abort ends it at once.
  const wait = (ms: number, signal?: Signal): Promise<void> =>
    new Promise((resolve, reject) => {
      const stop = (): void => {
        cancel();
        reject(new A.AiError("ai.aborted"));
      };
      const cancel = d.timers.after(ms, () => {
        signal?.removeEventListener("abort", stop);
        resolve();
      });
      signal?.addEventListener("abort", stop);
    });

  return {
    async ask(conf, task, signal) {
      for (let i = 0; ; i++) {
        try {
          return await attempt(conf, task, signal);
        } catch (e) {
          const err = e instanceof A.AiError ? e : new A.AiError("ai.net");
          const delay = RETRY_MS[i];
          if (delay === undefined || !A.RETRY_CODES.includes(err.code) || signal?.aborted) throw err;
          await wait(delay, signal);
        }
      }
    },
    async testKey(provider, key) {
      try {
        return await request(`${provider.url}/models`, { method: "GET", headers: headers(key) }, undefined, (res) =>
          Promise.resolve(res.ok ? null : A.statusCode(res.status)),
        );
      } catch (e) {
        return e instanceof A.AiError ? e.code : "ai.net";
      }
    },
    key(provider) {
      try {
        return d.kv.getItem(KEY_PREFIX + provider) || null;
      } catch {
        return null;
      }
    },
    setKey(provider, key) {
      const k = key.trim();
      if (!k || k.length > KEY_MAX || /\s/.test(k)) return false;
      try {
        d.kv.setItem(KEY_PREFIX + provider, k);
        return true;
      } catch {
        return false;
      }
    },
    deleteKey(provider) {
      try {
        d.kv.removeItem(KEY_PREFIX + provider);
      } catch {
        /* storage blocked: nothing was stored either */
      }
    },
    usage: (provider, model) => A.usageOn(readUsage(), A.usageKey(provider, model), today()),
  };
}
