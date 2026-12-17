// The AI client (src/data/ai.ts, DESIGN 23.5): retries, the timeout, no retry on a refusal, the abort, the day's
// usage, and the key in its own storage key. A stand-in fetch and stand-in timers; the real provider is never called.
// Usage: node --import ./tools/ts-register.mjs --test tools/data/ai.test.ts   (or `make test`)
import assert from "node:assert/strict";
import test from "node:test";
import { createAi, KEY_PREFIX, RETRY_MS, TIMEOUT_MS, USAGE_KEY } from "../../src/data/ai.ts";
import type { AiConf } from "../../src/data/ai.ts";
import type { FetchResponse } from "../../src/data/ports.ts";
import { AiError, aiSettingsOf, leftPercent, PROVIDERS } from "../../src/domain/ai.ts";
import type { AiTask } from "../../src/domain/ai.ts";
import { fakeKv } from "../test-helpers.ts";

type Answer = { status: number; body?: unknown; retryAfter?: string } | "net" | "hang";

const answer = (content: unknown, tokens = 100): Answer => ({
  status: 200,
  body: { choices: [{ message: { content: JSON.stringify(content) } }], usage: { total_tokens: tokens } },
});

function response(a: { status: number; body?: unknown; retryAfter?: string }): FetchResponse {
  return {
    ok: a.status >= 200 && a.status < 300,
    status: a.status,
    headers: { get: (n) => (n.toLowerCase() === "retry-after" ? (a.retryAfter ?? null) : null) },
    text: () => Promise.resolve(JSON.stringify(a.body)),
    json: () => Promise.resolve(a.body),
  };
}

// A world: stand-in timers you move by hand, a fetch that gives the answers queued, the day's real time.
function world(answers: Answer[], now = Date.UTC(2026, 11, 16, 12)) {
  let time = 0;
  const timers: { at: number; fn: () => void }[] = [];
  const calls: { url: string; init: unknown }[] = [];
  const { kv, mem } = fakeKv({});
  const clock = { now };
  const ai = createAi({
    kv,
    now: () => clock.now,
    abort: () => new AbortController(),
    timers: {
      after(ms, fn) {
        const t = { at: time + ms, fn };
        timers.push(t);
        return () => {
          const i = timers.indexOf(t);
          if (i >= 0) timers.splice(i, 1);
        };
      },
    },
    fetch(url, init) {
      calls.push({ url, init });
      const a = answers.shift() ?? "net";
      if (a === "net") return Promise.reject(new TypeError("Failed to fetch"));
      if (a === "hang")
        return new Promise((_, reject) => init?.signal?.addEventListener("abort", () => reject(new Error("aborted"))));
      return Promise.resolve(response(a));
    },
  });
  const flush = (): Promise<void> => new Promise((r) => setImmediate(r));
  // time moves on by `ms`: each timer due runs, in order, with the promises after it settled
  async function tick(ms: number): Promise<void> {
    await flush();
    const end = time + ms;
    for (;;) {
      const due = timers.filter((t) => t.at <= end).sort((a, b) => a.at - b.at)[0];
      if (!due) break;
      timers.splice(timers.indexOf(due), 1);
      time = due.at;
      due.fn();
      await flush();
    }
    time = end;
    await flush();
  }
  return { ai, calls, mem, kv, clock, tick, timers };
}

const conf: AiConf = { provider: PROVIDERS[0]!, model: "openai/gpt-oss-120b", key: "gsk_secret1234" };
const task: AiTask<{ de: string }> = {
  system: "s",
  user: "u",
  check: (v) => (v && typeof v === "object" && "de" in v ? (v as { de: string }) : null),
};

async function codeOf(p: Promise<unknown>): Promise<string> {
  try {
    await p;
    return "resolved";
  } catch (e) {
    assert.ok(e instanceof AiError, String(e));
    assert.ok(!e.message.includes("gsk_"), "never the key");
    return e.code;
  }
}

test("a good answer: one call in the chat format, the key as a bearer, usage counted", async () => {
  const w = world([answer({ de: "Hallo" }, 321)]);
  assert.deepEqual(await w.ai.ask(conf, task), { de: "Hallo" });
  assert.equal(w.calls.length, 1);
  assert.equal(w.calls[0]!.url, "https://api.groq.com/openai/v1/chat/completions");
  const init = w.calls[0]!.init as { method: string; headers: Record<string, string>; body: string };
  assert.equal(init.method, "POST");
  assert.equal(init.headers.Authorization, "Bearer gsk_secret1234");
  const body = JSON.parse(init.body) as Record<string, unknown>;
  assert.equal(body.model, "openai/gpt-oss-120b");
  assert.deepEqual(body.response_format, { type: "json_object" });
  assert.equal(body.temperature, 0.2);
  assert.equal(body.reasoning_effort, "low");
  assert.equal(body.max_tokens, 1500);
  assert.deepEqual(w.ai.usage("groq", "openai/gpt-oss-120b"), { req: 1, tok: 321 });
  assert.equal(w.timers.length, 0, "the timeout is cancelled");
});

test("network error, 5xx and a bad format are tried again after 1 s and 3 s; the third failure is the code", async () => {
  const w = world(["net", { status: 503 }, answer({ nope: 1 })]);
  const p = codeOf(w.ai.ask(conf, task));
  await w.tick(RETRY_MS[0]! - 1);
  assert.equal(w.calls.length, 1, "not before 1 s");
  await w.tick(1);
  assert.equal(w.calls.length, 2);
  await w.tick(RETRY_MS[1]!);
  assert.equal(w.calls.length, 3);
  assert.equal(await p, "ai.format");
  assert.deepEqual(w.ai.usage("groq", "openai/gpt-oss-120b"), { req: 1, tok: 100 }, "only the answered call is counted");

  const w2 = world([{ status: 500 }, answer({ de: "ok" })]);
  const p2 = w2.ai.ask(conf, task);
  await w2.tick(RETRY_MS[0]!);
  assert.deepEqual(await p2, { de: "ok" });
});

test("a call with no answer ends after 30 s as ai.net, and is tried again", async () => {
  const w = world(["hang", answer({ de: "da" })]);
  const p = w.ai.ask(conf, task);
  await w.tick(TIMEOUT_MS - 1);
  assert.equal(w.calls.length, 1);
  await w.tick(1 + RETRY_MS[0]!);
  assert.equal(w.calls.length, 2);
  assert.deepEqual(await p, { de: "da" });
});

test("no retry on 400, 401, 403 or 429; 429 gives retry-after", async () => {
  for (const [status, code] of [
    [400, "ai.bad"],
    [401, "ai.key"],
    [403, "ai.key"],
    [429, "ai.limit"],
  ] as const) {
    const w = world([{ status, retryAfter: "120", body: { error: "gsk_secret1234 leaked" } }]);
    const p = w.ai.ask(conf, task).catch((e: unknown) => e);
    await w.tick(10_000);
    const e = (await p) as AiError;
    assert.equal(e.code, code, String(status));
    assert.equal(w.calls.length, 1, `${status}: one call`);
    if (status === 429) assert.equal(e.retryAfter, 120);
    assert.ok(!e.message.includes("leaked"), "never the body");
  }
});

test("leaving the card aborts the call, and the wait before a retry", async () => {
  const w = world(["hang"]);
  const ctl = new AbortController();
  const p = codeOf(w.ai.ask(conf, task, ctl.signal));
  await w.tick(0);
  ctl.abort();
  assert.equal(await p, "ai.aborted");

  const w2 = world(["net"]);
  const ctl2 = new AbortController();
  const p2 = codeOf(w2.ai.ask(conf, task, ctl2.signal));
  await w2.tick(500);
  ctl2.abort();
  assert.equal(await p2, "ai.aborted");
  assert.equal(w2.calls.length, 1);
});

test("usage counts per provider and model per local day; a new day starts at zero", async () => {
  const w = world([answer({ de: "a" }, 1000), answer({ de: "b" }, 500), answer({ de: "c" }, 7)]);
  await w.ai.ask(conf, task);
  await w.ai.ask(conf, task);
  assert.deepEqual(w.ai.usage("groq", "openai/gpt-oss-120b"), { req: 2, tok: 1500 });
  assert.deepEqual(w.ai.usage("other", "openai/gpt-oss-120b"), { req: 0, tok: 0 });
  w.clock.now += 24 * 3600 * 1000;
  assert.deepEqual(w.ai.usage("groq", "openai/gpt-oss-120b"), { req: 0, tok: 0 }, "the next day");
  await w.ai.ask(conf, task);
  assert.deepEqual(w.ai.usage("groq", "openai/gpt-oss-120b"), { req: 1, tok: 7 });
  assert.deepEqual(w.ai.usage("groq", "openai/gpt-oss-20b"), { req: 0, tok: 0 }, "another model: its own count");
  assert.ok(w.mem.get(USAGE_KEY));
  w.mem.set(USAGE_KEY, "{broken");
  assert.deepEqual(w.ai.usage("groq", "openai/gpt-oss-120b"), { req: 0, tok: 0 });
});

test("the key: its own storage key, trimmed, never empty or with spaces; testKey asks /models", async () => {
  const w = world([{ status: 200, body: { data: [] } }, { status: 401 }, "net"]);
  assert.equal(w.ai.key("groq"), null);
  assert.equal(w.ai.setKey("groq", "   "), false);
  assert.equal(w.ai.setKey("groq", "a b"), false);
  assert.equal(w.ai.setKey("groq", " gsk_secret1234 "), true);
  assert.equal(w.mem.get(`${KEY_PREFIX}groq`), "gsk_secret1234");
  assert.equal(w.ai.key("groq"), "gsk_secret1234");
  assert.equal(await w.ai.testKey(PROVIDERS[0]!, "gsk_secret1234"), null);
  assert.equal(w.calls[0]!.url, "https://api.groq.com/openai/v1/models");
  assert.equal(await w.ai.testKey(PROVIDERS[0]!, "gsk_secret1234"), "ai.key");
  assert.equal(await w.ai.testKey(PROVIDERS[0]!, "gsk_secret1234"), "ai.net");
  assert.deepEqual(w.ai.usage("groq", "openai/gpt-oss-120b"), { req: 0, tok: 0 }, "a key check costs nothing");
  w.ai.deleteKey("groq");
  assert.equal(w.ai.key("groq"), null);
});

test("what is left of the free tier: the smaller of requests and tokens, rounded down, 0 to 100", () => {
  const m = { rpd: 1000, tpd: 200_000 };
  assert.equal(leftPercent({ req: 0, tok: 0 }, m), 100);
  assert.equal(leftPercent({ req: 20, tok: 15_000 }, m), 92, "tokens: 92.5 left, rounded down");
  assert.equal(leftPercent({ req: 999, tok: 0 }, m), 0, "0.1 left of the requests");
  assert.equal(leftPercent({ req: 1200, tok: 0 }, m), 0, "over the limit");
  assert.equal(leftPercent({ req: 1, tok: 1 }, { rpd: 0, tpd: 0 }), 0);
});

test("the AI settings: the model one of the provider's, else its default", () => {
  assert.deepEqual(aiSettingsOf({ provider: "groq", model: "llama-3.3-70b-versatile" }), {
    provider: "groq",
    model: "llama-3.3-70b-versatile",
  });
  assert.deepEqual(aiSettingsOf({ provider: "x", model: "my-model" }), { provider: "groq", model: "openai/gpt-oss-120b" });
  assert.deepEqual(
    PROVIDERS[0]!.models.map((x) => [x.id, x.rpd, x.tpd]),
    [
      ["openai/gpt-oss-120b", 1000, 200_000],
      ["openai/gpt-oss-20b", 1000, 200_000],
      ["llama-3.3-70b-versatile", 1000, 100_000],
    ],
  );
});
