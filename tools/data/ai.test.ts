// The AI client (src/data/ai.ts, DESIGN 23.5): retries, the timeout, no retry on a refusal, the abort, the day's
// usage, and the key in its own storage key. A stand-in fetch and stand-in timers; the real provider is never called.
// Usage: node --import ./tools/ts-register.mjs --test tools/data/ai.test.ts   (or `make test`)
import assert from "node:assert/strict";
import test from "node:test";
import { createAi, KEY_PREFIX, LOG_KEY, RETRY_MS, TIMEOUT_MS, USAGE_KEY } from "../../src/data/ai.ts";
import type { AiConf } from "../../src/data/ai.ts";
import type { FetchResponse } from "../../src/data/ports.ts";
import {
  addLog,
  AiError,
  aiSettingsOf,
  jsonIn,
  leftPercent,
  localTime,
  LOG_MAX,
  logEntryText,
  logOf,
  logShown,
  logText,
  PROVIDERS,
  readAnswer,
} from "../../src/domain/ai.ts";
import type { AiTask, LogEntry } from "../../src/domain/ai.ts";
import { fakeKv } from "../test-helpers.ts";

type Reply = { status: number; body?: unknown; retryAfter?: string; unreadable?: true };
type Answer = Reply | "net" | "hang";

const answer = (content: unknown, tokens = 100): Answer => ({
  status: 200,
  body: { choices: [{ message: { content: JSON.stringify(content) } }], usage: { total_tokens: tokens } },
});

function response(a: Reply): FetchResponse {
  return {
    ok: a.status >= 200 && a.status < 300,
    status: a.status,
    headers: { get: (n) => (n.toLowerCase() === "retry-after" ? (a.retryAfter ?? null) : null) },
    text: () => Promise.resolve(JSON.stringify(a.body)),
    json: () => (a.unreadable ? Promise.reject(new SyntaxError("bad body")) : Promise.resolve(a.body)),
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
  kind: "answer",
  learner: "Mein Gesundheit ist Wunderbar!",
  system: "s",
  user: "u",
  check: (v, why) => {
    if (v && typeof v === "object" && "de" in v) return v as { de: string };
    why?.("de: missing");
    return null;
  },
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
  assert.equal(body.max_tokens, 4000);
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

test("an error body: Groq's 400 json_validate_failed is ai.format and tried again; its reason and failed_generation logged", async () => {
  const groq = (gen: string): Answer => ({
    status: 400,
    body: {
      error: {
        message: "Failed to generate JSON. Please adjust your prompt. See 'failed_generation' for more details.",
        type: "invalid_request_error",
        code: "json_validate_failed",
        failed_generation: gen,
      },
    },
  });
  const w = world([groq("Sure! gsk_secret1234 " + "y".repeat(5000)), groq("nope"), groq("nope")]);
  const p = codeOf(w.ai.ask(conf, task));
  await w.tick(RETRY_MS[0]! + RETRY_MS[1]!);
  assert.equal(await p, "ai.format");
  assert.equal(w.calls.length, 3, "tried again like a bad format");
  const first = w.ai.log()[2]!;
  assert.deepEqual([first.status, first.code], ["400", "ai.format"]);
  assert.equal(
    first.reason,
    "400 json_validate_failed: Failed to generate JSON. Please adjust your prompt. See 'failed_generation' for more details.",
  );
  assert.ok(first.content!.startsWith("Sure! … yyy"), "the key cut out");
  assert.equal(first.content!.length, 4000);
  assert.ok(!w.mem.get(LOG_KEY)!.includes("gsk_secret1234"), "never the key");
});

test("an error body: another 400 is ai.bad, not tried again, its reason logged; an unreadable body is the status", async () => {
  const w = world([
    { status: 400, body: { error: { message: "gsk_secret1234 " + "z".repeat(500), type: "invalid_request_error" } } },
  ]);
  assert.equal(await codeOf(w.ai.ask(conf, task)), "ai.bad");
  assert.equal(w.calls.length, 1);
  const [e] = w.ai.log();
  assert.ok(e!.reason!.startsWith("400 invalid_request_error: … zzz"), e!.reason);
  assert.ok(e!.reason!.length <= 300);
  assert.equal(e!.content, undefined);
  assert.ok(!w.mem.get(LOG_KEY)!.includes("gsk_secret1234"), "never the key");

  const u = world([{ status: 400, unreadable: true }]);
  assert.equal(await codeOf(u.ai.ask(conf, task)), "ai.bad");
  assert.equal(u.calls.length, 1);
  assert.deepEqual([u.ai.log()[0]!.reason, u.ai.log()[0]!.content], ["400", undefined]);
});

test("the log, switch off: only the failed attempts, each with its status, reason, learner and message", async () => {
  const w = world([
    "hang",
    { status: 200, body: { choices: [{ message: { content: '{"de":' }, finish_reason: "length" }], usage: { total_tokens: 4000 } } },
    answer({ nope: 1 }, 50),
    answer({ de: "ok" }),
  ]);
  const p = codeOf(w.ai.ask(conf, task));
  await w.tick(TIMEOUT_MS + RETRY_MS[0]! + RETRY_MS[1]!);
  assert.equal(await p, "ai.format");
  const log = w.ai.log();
  assert.deepEqual(
    log.map((e) => [e.attempt, e.of, e.status, e.code, e.task, e.tokens, e.finish, e.reason]),
    [
      [3, 3, "200", "ai.format", "answer", 50, null, "de: missing"],
      [2, 3, "200", "ai.format", "answer", 4000, "length", "finish_reason=length: the answer was cut off"],
      [1, 3, "timeout", "ai.net", "answer", 0, null, undefined],
    ],
  );
  assert.equal(log[0]!.learner, "Mein Gesundheit ist Wunderbar!");
  assert.equal(log[0]!.content, '{"nope":1}');
  assert.equal(log[0]!.model, "openai/gpt-oss-120b");

  const ok = world([answer({ de: "ok" })]);
  await ok.ai.ask(conf, task);
  assert.deepEqual(ok.ai.log(), [], "a request that worked adds no entry");
});

test("the log, switch on: every attempt; the message of one that worked cut to 300 characters; the key check", async () => {
  const w = world([answer({ de: "x".repeat(1000) }), { status: 401 }]);
  w.ai.setLogAll(true);
  assert.equal(w.ai.logAll(), true);
  await w.ai.ask(conf, task);
  assert.equal(await w.ai.testKey(PROVIDERS[0]!, "gsk_secret1234"), "ai.key");
  const [key, ok] = w.ai.log();
  assert.deepEqual([key!.task, key!.status, key!.code, key!.attempt, key!.of], ["key", "401", "ai.key", 1, 1]);
  assert.deepEqual([ok!.task, ok!.code, ok!.content!.length], ["answer", "ok", 300]);
  w.ai.setLogAll(false);
  w.ai.clearLog();
  assert.deepEqual(w.ai.log(), []);
});

test("the log keeps the last 100 entries and never the key", async () => {
  const w = world(
    Array.from({ length: LOG_MAX + 5 }, () => ({ status: 200, body: { choices: [{ message: { content: "gsk_secret1234 {x" } }] } })),
  );
  w.ai.setLogAll(true);
  for (let i = 0; i < LOG_MAX + 5; i += 3) {
    const p = w.ai.ask(conf, task).catch(() => null);
    await w.tick(10_000);
    await p;
  }
  assert.equal(w.ai.log().length, LOG_MAX);
  const stored = w.mem.get(LOG_KEY)!;
  assert.ok(stored.includes("{x"), "the message is there");
  assert.ok(!stored.includes("gsk_secret1234"), "never the key");
  w.mem.set(LOG_KEY, "{broken");
  assert.deepEqual(w.ai.log(), []);
});

test("an answer in fences or with words around it is read; one cut off (finish_reason length) is refused", () => {
  const check = (v: unknown) => (v && typeof v === "object" ? (v) : null);
  const of = (content: string, finish = "stop") =>
    readAnswer({ choices: [{ message: { content }, finish_reason: finish }], usage: { total_tokens: 9 } }, check);
  assert.deepEqual(of('```json\n{"de":"a"}\n```').value, { de: "a" });
  assert.deepEqual(of('Here: {"de":{"x":1}} done').value, { de: { x: 1 } });
  assert.equal(of("no json").reason, "no JSON object in the message");
  assert.equal(of("{oops}").reason, "JSON.parse failed");
  const cut = of('{"de":"a"}', "length");
  assert.deepEqual([cut.value, cut.reason, cut.finish, cut.tokens], [null, "finish_reason=length: the answer was cut off", "length", 9]);
  assert.equal(jsonIn("} {"), null);
});

test("the log as text: a header line, the reason, learner and message indented; the filter", () => {
  const e: LogEntry = {
    time: "2026-12-17 01:02:03",
    provider: "groq",
    model: "openai/gpt-oss-120b",
    task: "answer",
    attempt: 2,
    of: 3,
    status: "200",
    ms: 1834,
    tokens: 1520,
    finish: "length",
    code: "ai.format",
    reason: "finish_reason=length: the answer was cut off",
    learner: "Mein Gesundheit ist Wunderbar!",
    content: '{"ok":\n"x',
  };
  const ok: LogEntry = { ...e, attempt: 1, code: "ok", finish: null, status: "200", ms: 900, tokens: 800 };
  delete ok.reason;
  delete ok.content;
  assert.equal(
    logEntryText(e),
    [
      "2026-12-17 01:02:03  ERROR ai.format  groq openai/gpt-oss-120b  answer  2/3  200  1834ms  tok 1520  finish=length",
      "  reason: finish_reason=length: the answer was cut off",
      "  learner: Mein Gesundheit ist Wunderbar!",
      '  content: {"ok":',
      '    "x',
    ].join("\n"),
  );
  assert.equal(
    logEntryText(ok),
    "2026-12-17 01:02:03  ok  groq openai/gpt-oss-120b  answer  1/3  200  900ms  tok 800\n  learner: Mein Gesundheit ist Wunderbar!",
  );
  assert.deepEqual(logShown([e, ok], true), [e]);
  assert.deepEqual(logShown([e, ok], false), [e, ok]);
  assert.equal(logText([e, ok]), `${logEntryText(e)}\n\n${logEntryText(ok)}`);
  assert.deepEqual(logOf([e, { ...e, ms: "slow" }, 1]), [e], "an entry of another shape is dropped");
  assert.equal(addLog(Array<LogEntry>(LOG_MAX).fill(ok), e).length, LOG_MAX);
  assert.equal(addLog([ok], e)[0], e, "newest first");
  assert.match(localTime(Date.now()), /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/);
});
