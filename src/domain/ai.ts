// The AI layer's pure parts (DESIGN 23.5): the providers as data, the request of a task, the reading of an answer, the
// failures as codes and the usage per provider per day. The HTTP client is src/data/ai.ts.

// A provider that speaks OpenAI's chat format (`POST <url>/chat/completions`, `Authorization: Bearer`): a new one is
// one entry. `model` the default, `models` the ones offered in the field's list; `limits` its free tier a day.
export interface Provider {
  id: string;
  title: string;
  url: string;
  models: readonly string[];
  model: string;
  limits: { rpd: number; tpd: number };
}

export const PROVIDERS: readonly Provider[] = [
  {
    id: "groq",
    title: "Groq",
    url: "https://api.groq.com/openai/v1",
    models: ["openai/gpt-oss-120b", "openai/gpt-oss-20b"],
    model: "openai/gpt-oss-120b",
    limits: { rpd: 1000, tpd: 200_000 },
  },
];

export const providerById = (id: string): Provider | undefined => PROVIDERS.find((p) => p.id === id);

// What the app asks: the system and the user message, and the check of the parsed JSON answer (null: not usable).
export interface AiTask<T> {
  system: string;
  user: string;
  check: (v: unknown) => T | null;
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

// The seconds of a `retry-after` header given in seconds; null when there is none or it is a date.
export function retryAfter(header: string | null): number | null {
  if (header === null || !/^\s*\d+\s*$/.test(header)) return null;
  return Number(header);
}

// The body of a chat request (DESIGN 23.5): JSON out, a low temperature, low reasoning effort.
export const requestBody = (model: string, task: AiTask<unknown>) => ({
  model,
  messages: [
    { role: "system", content: task.system },
    { role: "user", content: task.user },
  ],
  response_format: { type: "json_object" },
  temperature: 0.2,
  reasoning_effort: "low",
  max_tokens: 1500,
});

const isObj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);

// A chat response: the tokens it used (0 when it does not say) and the checked value of its message's JSON (null:
// no message, not JSON, or the check refused it).
export function readAnswer<T>(json: unknown, check: (v: unknown) => T | null): { tokens: number; value: T | null } {
  const usage = isObj(json) && isObj(json.usage) ? json.usage.total_tokens : 0;
  const tokens = Number.isInteger(usage) && (usage as number) > 0 ? (usage as number) : 0;
  const choice = isObj(json) && Array.isArray(json.choices) ? (json.choices[0] as unknown) : null;
  const content = isObj(choice) && isObj(choice.message) ? choice.message.content : null;
  if (typeof content !== "string") return { tokens, value: null };
  try {
    return { tokens, value: check(JSON.parse(content)) };
  } catch {
    return { tokens, value: null };
  }
}

/* ---------------- usage per provider per local day ---------------- */

// provider id -> the day counted and its requests and tokens; another day starts from zero.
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

// The requests and tokens of `provider` on `day`.
export function usageOn(u: Usage, provider: string, day: string): { req: number; tok: number } {
  const e = u[provider];
  return e && e.day === day ? { req: e.req, tok: e.tok } : { req: 0, tok: 0 };
}

// One request more, with its tokens, on `day`: a new day starts the counts again.
export function addUsage(u: Usage, provider: string, day: string, tokens: number): Usage {
  const now = usageOn(u, provider, day);
  return { ...u, [provider]: { day, req: now.req + 1, tok: now.tok + tokens } };
}

/* ---------------- the stored AI settings (da1:v2:ai) ---------------- */

// The provider chosen and its model; the key is stored apart (src/data/ai.ts).
export interface AiSettings {
  provider: string;
  model: string;
}

export const MODEL_MAX = 100;
export const modelOk = (v: unknown): v is string =>
  typeof v === "string" && v.trim() === v && v !== "" && v.length <= MODEL_MAX && !/\s/.test(v);

// The stored settings as the app holds them: an unknown provider is the first one, a bad model the provider's default.
export function aiSettingsOf(v: unknown): AiSettings {
  const p = (isObj(v) && typeof v.provider === "string" && providerById(v.provider)) || PROVIDERS[0]!;
  return { provider: p.id, model: isObj(v) && modelOk(v.model) ? v.model : p.model };
}
