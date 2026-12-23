// The AI layer's pure parts (DESIGN 23.5): the providers as data, the request of a task, the reading of an answer, the
// failures as codes and the usage per provider per day. The HTTP client is src/data/ai.ts.

// A model offered, with its free tier a day: requests and tokens.
export interface Model {
  id: string;
  title: string;
  rpd: number;
  tpd: number;
}

// A provider that speaks OpenAI's chat format (`POST <url>/chat/completions`, `Authorization: Bearer`): a new one is
// one entry. `models` the ones offered (the only ones taken), `model` the default among them.
export interface Provider {
  id: string;
  title: string;
  url: string;
  models: readonly Model[];
  model: string;
}

export const PROVIDERS: readonly Provider[] = [
  {
    id: "groq",
    title: "Groq",
    url: "https://api.groq.com/openai/v1",
    // shortcut: models and limits copied by hand from console.groq.com/docs/rate-limits (2026-12); they may go stale,
    // update this list when Groq changes them
    models: [
      { id: "openai/gpt-oss-120b", title: "GPT-OSS 120B", rpd: 1000, tpd: 200_000 },
      { id: "openai/gpt-oss-20b", title: "GPT-OSS 20B", rpd: 1000, tpd: 200_000 },
    ],
    model: "openai/gpt-oss-120b",
  },
];

export const providerById = (id: string): Provider | undefined => PROVIDERS.find((p) => p.id === id);
// The provider's model `id`; any other is its default.
export const modelOf = (p: Provider, id: string): Model =>
  p.models.find((m) => m.id === id) ?? p.models.find((m) => m.id === p.model)!;

// Told why a check refused an answer ("mistakes[1].why: not a text"), for the request log.
export type Why = (reason: string) => void;

// What the app asks: the system and the user message, and the check of the parsed JSON answer (null: not usable, and
// `why` told the reason); `kind` and the learner's text (`learner`) are for the request log.
export interface AiTask<T> {
  kind: "question" | "ask" | "answer";
  learner?: string;
  system: string;
  user: string;
  check: (v: unknown, why?: Why) => T | null;
}

// Why a call failed, each an interface string: no key stored, the key refused (401/403), the day's limit (429), a
// request the provider refused (another 4xx), no answer (offline, the timeout), the provider's error (5xx), an answer
// that is not the JSON asked for; `ai.aborted` the learner left (never shown).
export type AiCode =
  "ai.noKey" | "ai.key" | "ai.limit" | "ai.bad" | "ai.net" | "ai.server" | "ai.format" | "ai.aborted";

// A failure: its code and, for the limit, the seconds to wait when the provider said so.
export class AiError extends Error {
  readonly code: AiCode;
  readonly retryAfter: number | null;
  constructor(code: AiCode, retryAfter: number | null = null) {
    super(code);
    this.code = code;
    this.retryAfter = retryAfter;
  }
}

// The codes worth another try: no answer, the provider's error, an answer that failed the check.
export const RETRY_CODES: readonly AiCode[] = ["ai.net", "ai.server", "ai.format"];

// The failure of an HTTP status that is not ok.
export const statusCode = (status: number): AiCode =>
  status === 401 || status === 403 ? "ai.key" : status === 429 ? "ai.limit" : status >= 500 ? "ai.server" : "ai.bad";

// A response that is not ok, by its status and body (`{error: {message, type, code}}`, null when unreadable): the code,
// the reason for the log and Groq's `failed_generation`. A 400 `json_validate_failed` is Groq's JSON mode finding no
// JSON in the answer: a format failure, tried again.
export function errorOf(status: number, body: unknown): { code: AiCode; reason: string; content: string | null } {
  const err = isObj(body) && isObj(body.error) ? body.error : {};
  const str = (v: unknown): string | null => (typeof v === "string" ? v : null);
  const kind = str(err.code) ?? str(err.type);
  const msg = str(err.message);
  return {
    code: status === 400 && err.code === "json_validate_failed" ? "ai.format" : statusCode(status),
    reason: `${status}${kind === null ? "" : ` ${kind}`}${msg === null ? "" : `: ${msg}`}`,
    content: str(err.failed_generation),
  };
}

// The seconds of a `retry-after` header given in seconds; null when there is none or it is a date.
export function retryAfter(header: string | null): number | null {
  if (header === null || !/^\s*\d+\s*$/.test(header)) return null;
  return Number(header);
}

// The body of a chat request (DESIGN 23.5): JSON out, a low temperature, low reasoning effort. gpt-oss counts its
// reasoning in `max_tokens`, so the cap leaves room for it (only what is used is spent). `reasoning_effort` goes to
// every model: one that does not take it cannot be offered as it is.
export const requestBody = (model: string, task: AiTask<unknown>) => ({
  model,
  messages: [
    { role: "system", content: task.system },
    { role: "user", content: task.user },
  ],
  response_format: { type: "json_object" },
  temperature: 0.2,
  reasoning_effort: "low",
  max_tokens: 4000,
});

const isObj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);

// The JSON object in a message: from its first "{" to its last "}", so fences (```json) or words around it are left
// out; null when there is none.
export function jsonIn(content: string): string | null {
  const a = content.indexOf("{");
  const b = content.lastIndexOf("}");
  return a >= 0 && b > a ? content.slice(a, b + 1) : null;
}

// A chat response read: the tokens it used (0 when it does not say), its message and finish reason, and the checked
// value of the message's JSON; null with the reason when there is no message, it was cut off (finish_reason
// "length"), has no JSON, or the check refused it.
export interface Answer<T> {
  tokens: number;
  content: string | null;
  finish: string | null;
  value: T | null;
  reason: string | null;
}

export function readAnswer<T>(json: unknown, check: (v: unknown, why?: Why) => T | null): Answer<T> {
  const usage = isObj(json) && isObj(json.usage) ? json.usage.total_tokens : 0;
  const tokens = Number.isInteger(usage) && (usage as number) > 0 ? (usage as number) : 0;
  const choice = isObj(json) && Array.isArray(json.choices) ? (json.choices[0] as unknown) : null;
  const finish = isObj(choice) && typeof choice.finish_reason === "string" ? choice.finish_reason : null;
  const text = isObj(choice) && isObj(choice.message) ? choice.message.content : null;
  const content = typeof text === "string" ? text : null;
  const no = (reason: string): Answer<T> => ({ tokens, content, finish, value: null, reason });
  if (content === null) return no("no message content");
  if (finish === "length") return no("finish_reason=length: the answer was cut off");
  const body = jsonIn(content);
  if (body === null) return no("no JSON object in the message");
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    return no("JSON.parse failed");
  }
  let reason = "the check refused it";
  const value = check(parsed, (r) => (reason = r));
  return value === null ? no(reason) : { tokens, content, finish, value, reason: null };
}

/* ---------------- usage per provider and model per local day ---------------- */

// usageKey(provider, model) -> the day counted and its requests and tokens; another day starts from zero. Groq's limits
// are per model.
export type Usage = Record<string, { day: string; req: number; tok: number }>;

const isCount = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0;

// The stored usage as the app holds it: an entry that is not { day, req, tok } is dropped.
export const usageOf = (v: unknown): Usage =>
  isObj(v)
    ? Object.fromEntries(
        Object.entries(v).filter(
          ([, e]) => isObj(e) && typeof e.day === "string" && isCount(e.req) && isCount(e.tok),
        ) as [string, Usage[string]][],
      )
    : {};

export const usageKey = (provider: string, model: string): string => `${provider} ${model}`;

// The requests and tokens of `key` (usageKey) on `day`.
export function usageOn(u: Usage, key: string, day: string): { req: number; tok: number } {
  const e = u[key];
  return e && e.day === day ? { req: e.req, tok: e.tok } : { req: 0, tok: 0 };
}

// One request more, with its tokens, on `day`: a new day starts the counts again.
export function addUsage(u: Usage, key: string, day: string, tokens: number): Usage {
  const now = usageOn(u, key, day);
  return { ...u, [key]: { day, req: now.req + 1, tok: now.tok + tokens } };
}

// What is left of today's free tier, in whole percent rounded down: the smaller of requests and tokens, 0 to 100.
export function leftPercent(used: { req: number; tok: number }, m: { rpd: number; tpd: number }): number {
  const left = (n: number, of: number): number => (of > 0 ? (1 - n / of) * 100 : 0);
  return Math.max(0, Math.min(100, Math.floor(Math.min(left(used.req, m.rpd), left(used.tok, m.tpd)))));
}

/* ---------------- the request log (da1:ai:log) ---------------- */

export const LOG_MAX = 100; // entries kept, the oldest dropped
export const LOG_CONTENT_FAIL = 4000; // characters of the message kept of a failed attempt
export const LOG_CONTENT_OK = 300; // and of one that worked
export const LOG_REASON = 300; // characters of the reason kept (an error response's message can be long)

// One HTTP attempt (DESIGN 23.5): when (local time), the provider and model, the task (question, ask, answer, key),
// the attempt of how many, the HTTP status or "net", "timeout", "aborted", how long it took, the tokens and
// finish_reason, the result ("ok" or the code), why the answer was refused, the learner's text and the message.
// Never the key.
export interface LogEntry {
  time: string;
  provider: string;
  model: string;
  task: string;
  attempt: number;
  of: number;
  status: string;
  ms: number;
  tokens: number;
  finish: string | null;
  code: "ok" | AiCode;
  reason?: string;
  learner?: string;
  content?: string;
}

const isStr = (v: unknown): v is string => typeof v === "string";
const optStr = (v: unknown): boolean => v === undefined || isStr(v);
const isEntry = (v: unknown): v is LogEntry =>
  isObj(v) &&
  [v.time, v.provider, v.model, v.task, v.status, v.code].every(isStr) &&
  [v.attempt, v.of, v.ms, v.tokens].every(isCount) &&
  (v.finish === null || isStr(v.finish)) &&
  [v.reason, v.learner, v.content].every(optStr);

// The stored log as the app holds it (newest first): an entry of another shape is dropped.
export const logOf = (v: unknown): LogEntry[] => (Array.isArray(v) ? v.filter(isEntry).slice(0, LOG_MAX) : []);

export const addLog = (log: readonly LogEntry[], e: LogEntry): LogEntry[] => [e, ...log].slice(0, LOG_MAX);

// "2026-12-17 01:02:03" of `ms` in local time.
export function localTime(ms: number): string {
  const d = new Date(ms);
  const p = (n: number): string => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

// An entry as plain text: a header line, then the reason, the learner's text and the message indented.
export function logEntryText(e: LogEntry): string {
  const head = [
    e.time,
    e.code === "ok" ? "ok" : `ERROR ${e.code}`,
    `${e.provider} ${e.model}`,
    e.task,
    `${e.attempt}/${e.of}`,
    e.status,
    `${e.ms}ms`,
    `tok ${e.tokens}`,
    ...(e.finish === null ? [] : [`finish=${e.finish}`]),
  ].join("  ");
  const more = (k: string, v: string | undefined): string[] =>
    v === undefined ? [] : [`  ${k}: ${v.replace(/\n/g, "\n    ")}`];
  return [head, ...more("reason", e.reason), ...more("learner", e.learner), ...more("content", e.content)].join("\n");
}

// The entries shown: all, or only the failed ones.
export const logShown = (log: readonly LogEntry[], errorsOnly: boolean): LogEntry[] =>
  errorsOnly ? log.filter((e) => e.code !== "ok") : [...log];

// The log as one text to copy: the entries, a blank line between them.
export const logText = (log: readonly LogEntry[]): string => log.map(logEntryText).join("\n\n");

/* ---------------- the stored AI settings (da1:v2:ai) ---------------- */

// The provider chosen and its model; the key is stored apart (src/data/ai.ts).
export interface AiSettings {
  provider: string;
  model: string;
}

// The stored settings as the app holds them: an unknown provider is the first one, a model not in its list the
// provider's default.
export function aiSettingsOf(v: unknown): AiSettings {
  const p = (isObj(v) && typeof v.provider === "string" && providerById(v.provider)) || PROVIDERS[0]!;
  return { provider: p.id, model: modelOf(p, isObj(v) && typeof v.model === "string" ? v.model : p.model).id };
}
