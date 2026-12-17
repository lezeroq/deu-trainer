// The Speak tab (src/app/speak.ts, ai.ts; DESIGN 23): a card with its turn, the AI's check stored in the history and
// the day's count, the turns alternating, a failure and its retry, leaving aborts, the history cleared through its
// question; Settings' key block. The AI's provider is the harness's stand-in.
// Usage: node --import ./tools/ts-register.mjs --test tools/app/speak.test.ts   (or `make test`)
import assert from "node:assert/strict";
import test from "node:test";
import { harness } from "./harness.ts";
import type { H } from "./harness.ts";

const KEY = { "da1:ai:key:groq": "gsk_secret1234" };
const checked = (ok: boolean, reply = true) => ({
  ok,
  fixed: "Wo wohnst du?",
  ru: "Где ты живёшь?",
  mistakes: ok ? [] : [{ was: "Wo du wohnst?", fix: "Wo wohnst du?", why: "Порядок слов." }],
  tips: [],
  ...(reply ? { reply: { de: "In Berlin.", ru: "В Берлине." } } : {}),
});
const view = (h: H) => h.value(h.app.speak.state);
const settle = (): Promise<void> => new Promise((r) => setImmediate(r));

test("You ask: the check is stored, the day counted, the turn passes to You answer, whose question the AI asks", async () => {
  const h = await harness({ storage: KEY });
  h.app.shell.go("speak");
  assert.equal(view(h).hasKey, true);
  h.app.speak.open("wohnen", "Wohnung");
  assert.equal(view(h).card?.mode, "ask");
  h.ai.answers.push({ content: checked(false) });
  await h.app.speak.check("  Wo du   wohnst? ");
  const card = view(h).card!;
  assert.equal(card.step, "done");
  assert.equal(card.mine, "Wo du wohnst?");
  assert.equal(card.result?.ok, false);
  const at = { start: false, mark: false, own: null };
  h.app.peek.open("Wohnung", at); // a German word of the result: the sheet, or "not in your sets"
  assert.ok(h.value(h.app.peek.state) || h.value(h.app.shell.state).toast?.code === "peek.none");
  h.app.peek.close();
  assert.equal(h.ai.calls.length, 1);
  assert.match(JSON.stringify(h.ai.calls[0]!.body), /Wo du wohnst\?/);
  assert.equal(h.S.speak.history.length, 1);
  assert.equal(h.S.speak.turn, 1);
  assert.deepEqual(Object.values(h.S.speak.days), [{ n: 1, ok: 0 }]);
  assert.ok(h.kv.get("da1:v2:speak")?.includes("Wo du wohnst?"), "stored");
  assert.ok(!h.kv.get("da1:v2:learn")?.includes("wohnen"), "learning untouched");

  h.ai.answers.push({ content: { de: "Wo wohnst du?", ru: "Где ты живёшь?" } });
  h.app.speak.next();
  await settle();
  assert.equal(view(h).card?.mode, "answer");
  assert.deepEqual(view(h).card?.q, { de: "Wo wohnst du?", ru: "Где ты живёшь?" });
  h.ai.answers.push({ content: checked(true, false) });
  await h.app.speak.check("Ich wohne in Berlin.");
  assert.equal(view(h).card?.result?.ok, true);
  assert.equal(view(h).card?.result?.fixed, "Ich wohne in Berlin.", "a right sentence is the learner's own");
  assert.equal(h.S.speak.history[0]!.q?.de, "Wo wohnst du?");
  assert.equal(h.S.speak.turn, 2);
});

test("the AI's gloss: a word of its question in no loaded set opens the sheet with its meaning; neither is the toast", async () => {
  const h = await harness({ storage: KEY });
  h.timers.advance(300); // all built-in sets loaded: "Wohnung" is a word of them
  await settle();
  h.S.speak.turn = 1; // the AI asks
  h.app.shell.go("speak");
  const gl = { Wie: "как", fühlt: "чувствует", Wohnung: "квартира", zzglosszz: "проба" };
  h.ai.answers.push({ content: { de: "Wie fühlt sich Ihr Körper heute?", ru: "Как вы себя чувствуете?", gl } });
  h.app.speak.open("wohnen", "Wohnung");
  await settle();
  const q = view(h).card!.q!;
  assert.deepEqual(q.gl, gl);
  const at = { start: false, mark: false, own: null, gl: q.gl };
  const peek = () => h.value(h.app.peek.state);
  assert.equal(h.app.peek.knows("zzglosszz", at), true, "a word with only a gloss looks tappable");
  h.app.peek.open("zzglosszz", at);
  assert.deepEqual(peek(), { word: "zzglosszz", words: [], gloss: "проба" });
  h.app.peek.close();
  h.app.peek.open("ZZGLOSSZZ", at); // as tapped, else in lower case
  assert.equal(peek()?.gloss, "проба");
  h.app.peek.close();
  assert.equal(h.app.peek.knows("zzunknownzz", at), false);
  h.app.peek.open("zzunknownzz", at);
  assert.equal(peek(), null);
  assert.deepEqual(h.value(h.app.shell.state).toast, { code: "peek.none", word: "zzunknownzz" });
  h.app.peek.open("Wohnung", at); // a word of the sets: its card, not the gloss
  assert.ok(peek()!.words.length > 0 && !("gloss" in peek()!));
  h.app.peek.close();
  h.ai.answers.push({ content: checked(true, false) });
  await h.app.speak.check("Gut, danke.");
  assert.deepEqual(h.S.speak.history[0]!.q?.gl, gl, "stored with the entry for the history's taps");
});

test("without a key: no call, the card says so; a refused key is an error with a retry", async () => {
  const none = await harness();
  none.app.shell.go("speak");
  assert.equal(view(none).hasKey, false);
  none.app.speak.open("wohnen", "Wohnung");
  await none.app.speak.check("Wo wohnst du?");
  assert.equal(none.ai.calls.length, 0);
  assert.equal(view(none).card?.step, "write");

  const h = await harness({ storage: KEY });
  h.app.shell.go("speak");
  h.app.speak.open("wohnen", "Wohnung");
  h.ai.answers.push({ status: 401 });
  await h.app.speak.check("Wo wohnst du?");
  assert.equal(view(h).card?.step, "error");
  assert.equal(view(h).card?.error?.code, "ai.key");
  assert.equal(h.S.speak.history.length, 0, "nothing stored");
  h.ai.answers.push({ content: checked(true) });
  await h.app.speak.retry();
  assert.equal(view(h).card?.step, "done");
});

test("leaving the screen aborts the call and stores nothing", async () => {
  const h = await harness({ storage: KEY });
  h.app.shell.go("speak");
  h.app.speak.open("wohnen", "Wohnung");
  h.ai.answers.push("net");
  const p = h.app.speak.check("Wo wohnst du?");
  await settle();
  h.app.shell.go("learn");
  await p;
  h.timers.advance(10_000);
  await settle();
  assert.equal(h.ai.calls.length, 1, "no retry after leaving");
  assert.equal(h.S.speak.history.length, 0);
  h.app.shell.go("speak");
  assert.equal(view(h).page, "topics");
});

test("history: newest first, delete one, clear all through the question, with or without the day counts", async () => {
  const h = await harness({ storage: KEY });
  h.app.shell.go("speak");
  for (const ok of [true, false, true]) {
    h.app.speak.random();
    const mode = view(h).card!.mode;
    if (mode === "answer") {
      h.ai.answers.push({ content: { de: "Was machst du?", ru: "Что ты делаешь?" } });
      h.app.speak.open(view(h).card!.topic.id, view(h).card!.word.w);
      await settle();
    }
    h.ai.answers.push({ content: checked(ok, mode === "ask") });
    await h.app.speak.check("Ich arbeite.");
    assert.equal(view(h).card?.step, "done");
  }
  h.app.speak.openHistory();
  const hist = view(h).history!;
  assert.equal(hist.length, 3);
  assert.ok(hist[0]!.at >= hist[2]!.at);
  h.app.speak.deleteEntry(hist[1]!.id);
  assert.equal(view(h).history!.length, 2);
  h.app.speak.clear(false);
  assert.equal(view(h).history!.length, 2, "no clearing without the question");
  h.app.speak.askClear();
  assert.equal(view(h).confirm, true);
  h.app.speak.clear(false);
  assert.equal(view(h).history!.length, 0);
  assert.equal(Object.values(h.S.speak.days)[0]?.n, 3, "the day counts stay");
  h.app.speak.askClear();
  h.app.speak.clear(true);
  assert.deepEqual(h.S.speak.days, {});
});

test("Settings: the key is write-only (its last four shown), never in the export; usage shows", async () => {
  const h = await harness();
  h.app.shell.go("settings");
  const ai = () => h.value(h.app.ai.state);
  assert.equal(ai().key, null);
  assert.equal(h.app.ai.saveKey("   "), false);
  assert.equal(h.app.ai.saveKey("gsk_secret1234"), true);
  assert.equal(ai().key, "1234");
  assert.ok(!JSON.stringify(ai()).includes("gsk_secret"));
  assert.ok(!h.app.settings.exportFile().json.includes("gsk_secret"), "not in the export");
  h.ai.answers.push({ status: 200 });
  await h.app.ai.testKey();
  assert.equal(h.ai.calls[0]!.url, "https://api.groq.com/openai/v1/models");
  assert.deepEqual(ai().usage, { req: 0, tok: 0, rpd: 1000, tpd: 200_000 });
  assert.equal(ai().left, 100);
  assert.deepEqual([ai().providerTitle, ai().modelTitle], ["Groq", "GPT-OSS 120B"]);
  h.app.ai.setModel("llama-3.3-70b-versatile");
  assert.equal(h.S.ai.model, "llama-3.3-70b-versatile");
  assert.deepEqual(ai().usage, { req: 0, tok: 0, rpd: 1000, tpd: 100_000 }, "the model's own limits");
  h.app.ai.setModel("not-a-model");
  assert.equal(h.S.ai.model, "llama-3.3-70b-versatile", "only a model of the list");
  h.app.ai.deleteKey();
  assert.equal(ai().key, null);
});
