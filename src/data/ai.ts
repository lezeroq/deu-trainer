// The AI client (DESIGN 23.5): a chat call to a provider over Fetch, with a timeout per attempt, retries and the
// day's usage; the key check (`GET <url>/models`, no tokens); the request log of the attempts. The keys, the usage and
// the log are in KeyValue under "da1:ai:", outside the progress ("da1:v2:"), so never in a backup or an export. A
// failure is an AiError with a code: never the response's body (an error body goes only to the log's reason and
// message), never the key (nor in the log).
import * as A from "../domain/ai.ts";
import type { AiTask, Provider } from "../domain/ai.ts";
import { dayKey } from "../domain/engine.ts";
import type { Abort, Delay, Fetch, FetchResponse, KeyValue, Signal } from "./ports.ts";

export const KEY_PREFIX = "da1:ai:key:"; // + provider id
export const USAGE_KEY = "da1:ai:usage";
export const LOG_KEY = "da1:ai:log";
export const LOG_ALL_KEY = "da1:ai:logAll"; // "1": every attempt is logged, else only the failed ones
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
  log(): A.LogEntry[]; // newest first
  clearLog(): void;
  logAll(): boolean;
  setLogAll(on: boolean): void;
}

export interface AiDeps {
  fetch: Fetch;
  kv: KeyValue;
  timers: Delay;
  abort: Abort;
  now(): number; // real time: the usage's day, the log's times
}

// What one attempt found out, for the log: the HTTP status or why there was none, the answer's tokens, finish reason,
// message and why it was refused.
interface Trace {
  status: string;
  tokens: number;
  finish: string | null;
  content: string | null;
  reason: string | null;
}
const trace = (): Trace => ({ status: "net", tokens: 0, finish: null, content: null, reason: null });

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

  function readLog(): A.LogEntry[] {
    try {
      return A.logOf(JSON.parse(d.kv.getItem(LOG_KEY) ?? "null"));
    } catch {
      return [];
    }
  }
  function logAll(): boolean {
    try {
      return d.kv.getItem(LOG_ALL_KEY) === "1";
    } catch {
      return false;
    }
  }
  // One attempt into the log (only a failed one unless every attempt is logged); the key is cut out of the message
  // in case an answer ever repeats it.
  function log(
    conf: { provider: Provider; model: string; key: string },
    task: string,
    attempt: number,
    of: number,
    start: number,
    t: Trace,
    code: "ok" | A.AiCode,
    learner?: string,
  ): void {
    if (code === "ok" && !logAll()) return;
    const cut = (s: string | null): string | null => (conf.key && s ? s.split(conf.key).join("…") : s);
    const content = cut(t.content)?.slice(0, code === "ok" ? A.LOG_CONTENT_OK : A.LOG_CONTENT_FAIL);
    const reason = cut(t.reason)?.slice(0, A.LOG_REASON) ?? null;
    const e: A.LogEntry = {
      time: A.localTime(start),
      provider: conf.provider.id,
      model: conf.model,
      task,
      attempt,
      of,
      status: t.status,
      ms: Math.max(0, d.now() - start),
      tokens: t.tokens,
      finish: t.finish,
      code,
      ...(reason === null ? {} : { reason }),
      ...(learner === undefined ? {} : { learner }),
      ...(content === undefined ? {} : { content }),
    };
    try {
      d.kv.setItem(LOG_KEY, JSON.stringify(A.addLog(readLog(), e)));
    } catch {
      /* storage full or blocked: the entry is lost, the answer is not */
    }
  }

  // One request with its own timeout, aborted with `outer` too; `read` takes the response within the same time. No
  // answer (offline, the timeout) is "ai.net", the learner's abort "ai.aborted"; `t` gets the status.
  async function request<R>(
    url: string,
    init: Parameters<Fetch>[1],
    outer: Signal | undefined,
    t: Trace,
    read: (res: FetchResponse) => Promise<R>,
  ): Promise<R> {
    if (outer?.aborted) {
      t.status = "aborted";
      throw new A.AiError("ai.aborted");
    }
    const ctl = d.abort();
    let late = false;
    const stop = (): void => ctl.abort();
    outer?.addEventListener("abort", stop);
    const cancel = d.timers.after(TIMEOUT_MS, () => {
      late = true;
      stop();
    });
    try {
      const res = await d.fetch(url, { ...init, signal: ctl.signal });
      t.status = String(res.status);
      return await read(res);
    } catch (e) {
      if (outer?.aborted) {
        t.status = "aborted";
        throw new A.AiError("ai.aborted");
      }
      if (e instanceof A.AiError) throw e;
      t.status = late ? "timeout" : "net";
      throw new A.AiError("ai.net");
    } finally {
      cancel();
      outer?.removeEventListener("abort", stop);
    }
  }

  // A response that is not ok: its code; `t` gets the reason and the failed answer from the body, when it can be read
  // (within the request's time). Never the headers.
  async function failure(res: FetchResponse, t: Trace): Promise<A.AiCode> {
    let body: unknown = null;
    try {
      body = await res.json();
    } catch {
      /* no body, or not JSON: the status alone */
    }
    const e = A.errorOf(res.status, body);
    t.reason = e.reason;
    t.content = e.content;
    return e.code;
  }

  const headers = (key: string): Record<string, string> => ({
    Authorization: `Bearer ${key}`,
    "Content-Type": "application/json",
  });

  // One attempt: the response's status as a code, else the answer counted and checked; `t` gets what it found.
  function attempt<T>(conf: AiConf, task: AiTask<T>, t: Trace, signal?: Signal): Promise<T> {
    const body = JSON.stringify(A.requestBody(conf.model, task));
    return request(
      `${conf.provider.url}/chat/completions`,
      { method: "POST", headers: headers(conf.key), body },
      signal,
      t,
      async (res) => {
        if (!res.ok) throw new A.AiError(await failure(res, t), A.retryAfter(res.headers.get("retry-after")));
        let json: unknown;
        try {
          json = await res.json();
        } catch {
          count(conf, 0);
          t.reason = "the response is not JSON";
          throw new A.AiError("ai.format");
        }
        const a = A.readAnswer(json, task.check);
        Object.assign(t, { tokens: a.tokens, finish: a.finish, content: a.content, reason: a.reason });
        count(conf, a.tokens);
        if (a.value === null) throw new A.AiError("ai.format");
        return a.value;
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
        const t = trace();
        const start = d.now();
        const note = (code: "ok" | A.AiCode): void =>
          log(conf, task.kind, i + 1, RETRY_MS.length + 1, start, t, code, task.learner);
        try {
          const v = await attempt(conf, task, t, signal);
          note("ok");
          return v;
        } catch (e) {
          const err = e instanceof A.AiError ? e : new A.AiError("ai.net");
          note(err.code);
          const delay = RETRY_MS[i];
          if (delay === undefined || !A.RETRY_CODES.includes(err.code) || signal?.aborted) throw err;
          await wait(delay, signal);
        }
      }
    },
    async testKey(provider, key) {
      const t = trace();
      const start = d.now();
      let code: A.AiCode | null;
      try {
        code = await request(`${provider.url}/models`, { method: "GET", headers: headers(key) }, undefined, t, (res) =>
          res.ok ? Promise.resolve(null) : failure(res, t),
        );
      } catch (e) {
        code = e instanceof A.AiError ? e.code : "ai.net";
      }
      log({ provider, model: "-", key }, "key", 1, 1, start, t, code ?? "ok");
      return code;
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
    log: readLog,
    clearLog() {
      try {
        d.kv.removeItem(LOG_KEY);
      } catch {
        /* storage blocked */
      }
    },
    logAll,
    setLogAll(on) {
      try {
        if (on) d.kv.setItem(LOG_ALL_KEY, "1");
        else d.kv.removeItem(LOG_ALL_KEY);
      } catch {
        /* storage blocked: the switch stays as it was */
      }
    },
  };
}
