// The Speak tab (src/app/speak.ts, ai.ts; DESIGN 23): a card with its turn, the AI's check stored in the history and
// the day's count, the turns alternating, a failure and its retry, leaving aborts, the history cleared through its
// question; Settings' key block, the keys' vault and its hour. The AI's provider is the harness's stand-in.
// Usage: node --import ./tools/ts-register.mjs --test tools/app/speak.test.ts   (or `make test`)
import assert from "node:assert/strict";
import test from "node:test";
import { localTime } from "../../src/domain/ai.ts";
import { harness, NOON } from "./harness.ts";
import type { H } from "./harness.ts";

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
// An app with the key gsk_secret1234 in its unlocked vault (a passkey with PRF: fast), on Learn.
async function keyed(): Promise<H> {
  const h = await harness({ storage: {}, passkey: "prf" });
  await settle(); // the setup's method
  h.app.shell.go("settings");
  await h.app.ai.saveKey("gsk_secret1234");
  await h.app.ai.setupPasskey();
  assert.equal(h.value(h.app.ai.state).key, "1234");
  h.app.shell.go("learn");
  return h;
}

test("You ask: the check is stored, the day counted, the turn passes to You answer, whose question the AI asks", async () => {
  const h = await keyed();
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
  const h = await keyed();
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

  const h = await keyed();
  h.app.shell.go("speak");
  h.app.speak.open("wohnen", "Wohnung");
  h.ai.answers.push({ status: 401 });
  await h.app.speak.check("Wo wohnst du?");
  assert.equal(view(h).card?.step, "error");
  assert.equal(view(h).card?.error?.code, "ai.key");
  assert.equal(h.S.speak.history.length, 0, "nothing stored");
  h.ai.answers.push({ content: checked(true) });
  await h.app.speak.retry("Wo wohnst du?");
  assert.equal(view(h).card?.step, "done");
});

test("a check that failed: 'Check' and 'Try again' both send what the field holds then (DESIGN 23.3)", async () => {
  const h = await keyed();
  h.app.shell.go("speak");
  const sent = () => JSON.stringify(h.ai.calls.at(-1)!.body);
  for (const [i, button] of (["check", "retry"] as const).entries()) {
    const again = (text: string) => h.app.speak[button](text);
    h.S.speak.turn = 0; // you ask
    h.app.speak.open("wohnen", "Wohnung");
    h.ai.answers.push({ status: 401 });
    await h.app.speak.check("Wo du wohnst?");
    assert.equal(view(h).card?.step, "error");
    const n = h.ai.calls.length;
    await again("   "); // the buttons are disabled with an empty field
    assert.equal(h.ai.calls.length, n);
    assert.equal(view(h).card?.step, "error");
    h.ai.answers.push({ content: checked(true) });
    await again(" Wo wohnst  du? ");
    assert.equal(view(h).card?.step, "done");
    assert.equal(view(h).card?.error, null);
    assert.ok(sent().includes("Wo wohnst du?") && !sent().includes("Wo du wohnst?"), sent());
    assert.equal(h.S.speak.history.length, i + 1);
    assert.equal(h.S.speak.history[0]!.mine, "Wo wohnst du?");
    assert.deepEqual(Object.values(h.S.speak.days), [{ n: i + 1, ok: i + 1 }], "the failed check is not counted");
    await again("Wo wohnst du?"); // checked: neither button is there
    assert.equal(h.ai.calls.length, n + 1);
  }
});

test("a question that failed: 'Try again' asks it again, whatever the field held; there is nothing to check yet", async () => {
  const h = await keyed();
  h.S.speak.turn = 1; // the AI asks
  h.app.shell.go("speak");
  h.ai.answers.push({ status: 401 });
  h.app.speak.open("wohnen", "Wohnung");
  await settle();
  assert.deepEqual([view(h).card?.step, view(h).card?.q], ["error", null]);
  await h.app.speak.check("Ich wohne in Berlin.");
  assert.equal(h.ai.calls.length, 1);
  h.ai.answers.push({ content: { de: "Wo wohnst du?", ru: "Где ты живёшь?" } });
  await h.app.speak.retry("");
  assert.deepEqual([view(h).card?.step, view(h).card?.q?.de], ["write", "Wo wohnst du?"]);
  // the question there, the check fails: the edited answer is sent with it
  h.ai.answers.push({ status: 401 });
  await h.app.speak.check("Ich wohnen in Berlin.");
  h.ai.answers.push({ content: checked(true, false) });
  await h.app.speak.retry("Ich wohne in Berlin.");
  const e = h.S.speak.history[0]!;
  assert.deepEqual([e.mode, e.q?.de, e.mine], ["answer", "Wo wohnst du?", "Ich wohne in Berlin."]);
});

test("leaving the screen aborts the call and stores nothing", async () => {
  const h = await keyed();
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
  const h = await keyed();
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

test("Settings: a key waits for its vault; the passphrase vault stores it, write-only, never in the export", async () => {
  const h = await harness();
  await settle(); // the setup's method: no passkey here
  h.app.shell.go("settings");
  const ai = () => h.value(h.app.ai.state);
  assert.equal(ai().key, null);
  assert.equal(ai().setup, null, "no key: nothing to protect");
  assert.equal(await h.app.ai.saveKey("   "), false);
  assert.equal(await h.app.ai.saveKey("gsk_secret1234"), true);
  assert.equal(ai().pending, "1234");
  assert.equal(ai().key, null, "not usable before the vault");
  assert.equal(ai().setup, "passphrase");
  assert.ok(![...h.kv.values()].some((v) => v.includes("gsk_secret")), "stored nowhere yet");
  assert.equal(await h.app.ai.setupPassphrase("short", "short"), false);
  assert.equal(ai().msg, "keys.short");
  assert.equal(await h.app.ai.setupPassphrase("correct horse battery", "correct horse batterz"), false);
  assert.equal(ai().msg, "keys.differ");
  assert.equal(await h.app.ai.setupPassphrase("correct horse battery", "correct horse battery"), true);
  assert.deepEqual([ai().key, ai().pending, ai().setup, ai().msg], ["1234", null, null, null]);
  assert.deepEqual(ai().vault, { method: "passphrase", names: "Groq", open: true, broken: false });
  assert.ok(h.kv.get("da1:ai:vault"));
  assert.ok(![...h.kv.values()].some((v) => v.includes("gsk_secret")), "only the sealed bundle is stored");
  assert.ok(!JSON.stringify(ai()).includes("gsk_secret"));
  const exported = h.app.settings.exportFile().json;
  assert.ok(!exported.includes("gsk_secret") && !exported.includes("da1:ai:vault"), "not in the export");
  h.ai.answers.push({ status: 200 });
  await h.app.ai.testKey();
  assert.equal(h.ai.calls[0]!.url, "https://api.groq.com/openai/v1/models");
  assert.deepEqual(ai().usage, { req: 0, tok: 0, rpd: 1000, tpd: 200_000 });
  assert.equal(ai().left, 100);
  assert.deepEqual([ai().providerTitle, ai().modelTitle], ["Groq", "GPT-OSS 120B"]);
  h.app.ai.setModel("openai/gpt-oss-20b");
  assert.equal(h.S.ai.model, "openai/gpt-oss-20b");
  assert.equal(ai().modelTitle, "GPT-OSS 20B");
  h.app.ai.setModel("not-a-model");
  assert.equal(h.S.ai.model, "openai/gpt-oss-20b", "only a model of the list");
  assert.equal(await h.app.ai.saveKey("gsk_other5678"), true, "replaced in the open vault");
  assert.equal(ai().key, "5678");
  await h.app.ai.deleteKey();
  assert.equal(ai().key, null);
  assert.equal(h.kv.get("da1:ai:vault"), undefined, "the last key gone: the vault too");
});

test("Settings: Delete does nothing while a setup runs, and works again after it (DESIGN 23.6)", async () => {
  const h = await harness();
  await settle();
  h.app.shell.go("settings");
  const ai = () => h.value(h.app.ai.state);
  await h.app.ai.saveKey("gsk_secret1234");
  const setup = h.app.ai.setupPassphrase("correct horse battery", "correct horse battery");
  const running = ai();
  assert.equal(running.busy, true);
  await h.app.ai.deleteKey();
  assert.deepEqual(ai(), running, "nothing changed: the setup still runs with its key");
  assert.equal(await setup, true);
  assert.deepEqual([ai().key, ai().pending, ai().stored, ai().busy], ["1234", null, true, false]);
  await h.app.ai.deleteKey();
  assert.deepEqual([ai().key, ai().stored], [null, false]);
  assert.equal(h.kv.get("da1:ai:vault"), undefined);
});

test("a stored model that is no longer offered is read as the default, with the default's own usage (DESIGN 23.5)", async () => {
  const day = localTime(NOON).slice(0, 10);
  const h = await harness({
    storage: {
      "da1:v2:ai": '{"provider":"groq","model":"llama-3.3-70b-versatile"}',
      "da1:ai:usage": JSON.stringify({
        "groq llama-3.3-70b-versatile": { day, req: 900, tok: 90_000 },
        "groq openai/gpt-oss-120b": { day, req: 20, tok: 1000 },
      }),
    },
    passkey: "prf",
  });
  await settle();
  h.app.shell.go("settings");
  await h.app.ai.saveKey("gsk_secret1234");
  await h.app.ai.setupPasskey();
  const ai = h.value(h.app.ai.state);
  assert.deepEqual([ai.model, ai.modelTitle, ai.left], ["openai/gpt-oss-120b", "GPT-OSS 120B", 98]);
  assert.ok(ai.models.some((m) => m.id === ai.model) && !ai.models.some((m) => m.id.startsWith("llama")));
  h.app.shell.go("speak");
  h.app.speak.open("wohnen", "Wohnung");
  h.ai.answers.push({ content: checked(true) });
  await h.app.speak.check("Wo wohnst du?");
  assert.equal((h.ai.calls[0]!.body as { model: string }).model, "openai/gpt-oss-120b");
});

test("the hour: unused, the keys are wiped (timer, or the page waking up); the screens unlock them again", async () => {
  const h = await harness();
  await settle();
  h.app.shell.go("settings");
  const ai = () => h.value(h.app.ai.state);
  await h.app.ai.saveKey("gsk_secret1234");
  await h.app.ai.setupPassphrase("correct horse battery", "correct horse battery");
  h.clock.real += 30 * 60_000;
  h.timers.advance(30 * 60_000);
  h.app.time.interacted(); // a tap: the hour starts again
  h.clock.real += 50 * 60_000;
  h.timers.advance(50 * 60_000);
  assert.equal(ai().key, "1234", "used 50 minutes ago");
  h.clock.real += 10 * 60_000;
  h.timers.advance(10 * 60_000);
  assert.equal(ai().key, null);
  assert.equal(ai().unlock, "passphrase");
  assert.equal(await h.app.ai.unlock("wrong passphrase!"), false);
  assert.equal(ai().msg, "keys.wrong");
  assert.equal(await h.app.ai.unlock("correct horse battery"), true);
  assert.deepEqual([ai().key, ai().msg], ["1234", null]);
  // asleep, no timer runs: waking up after the hour wipes them before anything is shown
  h.clock.real += 61 * 60_000;
  h.app.shell.visibility(false);
  h.app.shell.visibility(true);
  assert.equal(ai().key, null);
  await h.app.ai.unlock("correct horse battery");
  h.clock.real += 61 * 60_000;
  h.app.shell.go("speak");
  assert.equal(view(h).hasKey, true, "a read alone wipes nothing");
  h.app.speak.open("wohnen", "Wohnung");
  await h.app.speak.check("Wo wohnst du?"); // a request after the hour: the keys are wiped first
  assert.equal(h.ai.calls.length, 0);
  assert.equal(view(h).locked, "passphrase");
});

test("speak: a locked key unlocks on the screen, then the AI's question comes", async () => {
  const h = await harness({ storage: {} });
  await settle();
  h.S.speak.turn = 1; // the AI asks
  h.app.shell.go("settings");
  await h.app.ai.saveKey("gsk_secret1234");
  assert.equal(await h.app.ai.setupPassphrase("correct horse battery", "correct horse battery"), true);
  h.clock.real += 61 * 60_000;
  h.app.shell.visibility(false);
  h.app.shell.visibility(true);
  h.app.shell.go("speak");
  assert.deepEqual([view(h).hasKey, view(h).locked], [false, "passphrase"]);
  h.app.speak.open("wohnen", "Wohnung");
  await settle();
  assert.equal(view(h).card?.mode, "answer");
  assert.equal(h.ai.calls.length, 0, "no key: no question yet");
  h.ai.answers.push({ content: { de: "Wo wohnst du?", ru: "Где ты живёшь?" } });
  await h.app.speak.unlock("correct horse battery");
  assert.equal(view(h).locked, null);
  assert.deepEqual(view(h).card?.q, { de: "Wo wohnst du?", ru: "Где ты живёшь?" });
});

test("Settings: Face ID where there is a passkey with PRF (a second tap when create has no output); without PRF the passphrase; the reset asks first", async () => {
  for (const mode of ["prf", "late"] as const) {
    const h = await harness({ passkey: mode });
    await settle();
    h.app.shell.go("settings");
    const ai = () => h.value(h.app.ai.state);
    await h.app.ai.saveKey("gsk_secret1234");
    assert.equal(ai().setup, "passkey");
    h.passkey.refuse = true; // Face ID cancelled
    await h.app.ai.setupPasskey();
    assert.deepEqual([ai().msg, ai().vault.method, ai().pending], ["keys.setupFailed", null, "1234"]);
    await h.app.ai.setupPasskey();
    if (mode === "late") {
      // no PRF output at create: a second tap reads it (Safari wants a fresh gesture); no vault until then
      assert.deepEqual([ai().confirmPasskey, ai().vault.method, ai().msg, h.passkey.gets], [true, null, null, 0]);
      h.passkey.refuse = true;
      await h.app.ai.confirmPasskey();
      assert.deepEqual([ai().confirmPasskey, ai().msg, ai().pending], [true, "keys.setupFailed", "1234"]);
      assert.equal(h.kv.get("da1:ai:vault"), undefined, "cancelled: no vault");
      await h.app.ai.confirmPasskey();
      assert.equal(h.passkey.gets, 2);
    }
    assert.deepEqual([ai().key, ai().vault.method, ai().msg, ai().confirmPasskey], ["1234", "passkey", null, false]);
    h.clock.real += 61 * 60_000;
    h.timers.advance(61 * 60_000);
    assert.equal(ai().unlock, "passkey");
    h.passkey.refuse = true;
    assert.equal(await h.app.ai.unlock(), false);
    assert.equal(ai().msg, "keys.failed");
    assert.equal(await h.app.ai.unlock(), true);
    assert.equal(ai().key, "1234");
    h.app.ai.reset();
    assert.ok(h.kv.get("da1:ai:vault"), "not without the question");
    h.app.ai.askReset();
    assert.equal(ai().confirm, true);
    h.app.ai.reset();
    assert.deepEqual([ai().key, ai().vault.method, ai().confirm, ai().setup], [null, null, false, null]);
    assert.equal(h.kv.get("da1:ai:vault"), undefined);
  }
  // the key deleted while its passkey waits for the second tap: the passkey goes too
  const w = await harness({ passkey: "late" });
  await settle();
  w.app.shell.go("settings");
  await w.app.ai.saveKey("gsk_secret1234");
  await w.app.ai.setupPasskey();
  assert.equal(w.value(w.app.ai.state).confirmPasskey, true);
  await w.app.ai.deleteKey();
  assert.deepEqual([w.value(w.app.ai.state).confirmPasskey, w.value(w.app.ai.state).setup], [false, null]);
  await w.app.ai.saveKey("gsk_secret1234");
  await w.app.ai.confirmPasskey();
  assert.equal(w.kv.get("da1:ai:vault"), undefined, "nothing to confirm: a new setup");

  const h = await harness({ passkey: "noPrf" });
  await settle();
  h.app.shell.go("settings");
  const ai = () => h.value(h.app.ai.state);
  await h.app.ai.saveKey("gsk_secret1234");
  await h.app.ai.setupPasskey();
  assert.deepEqual([ai().msg, ai().setup, ai().pending], ["keys.noPrf", "passphrase", "1234"]);
  assert.equal(await h.app.ai.setupPassphrase("correct horse battery", "correct horse battery"), true);
  assert.equal(ai().vault.method, "passphrase");
});

test("the hour: a key typed for the setup and a passkey waiting for its second tap are wiped; testKey checks it first", async () => {
  const typed = async (mode: "prf" | "late") => {
    const h = await harness({ passkey: mode });
    await settle();
    h.app.shell.go("settings");
    await h.app.ai.saveKey("gsk_secret1234");
    return h;
  };
  const ai = (h: H) => h.value(h.app.ai.state);
  // the timer
  const a = await typed("prf");
  a.clock.real += 61 * 60_000;
  a.timers.advance(61 * 60_000);
  assert.deepEqual([ai(a).pending, ai(a).setup], [null, null]);
  assert.equal(await a.app.ai.setupPassphrase("another passphrase", "another passphrase"), false);
  assert.equal(a.kv.get("da1:ai:vault"), undefined);
  // suspended (no timer): waking up, or the setup's own tap, wipes it first
  for (const wake of [true, false]) {
    const b = await typed("prf");
    b.clock.real += 3 * 3_600_000;
    if (wake) {
      b.app.shell.visibility(false);
      b.app.shell.visibility(true);
      assert.equal(ai(b).pending, null);
    }
    assert.equal(await b.app.ai.setupPassphrase("another passphrase", "another passphrase"), false);
    assert.deepEqual([ai(b).pending, b.kv.get("da1:ai:vault")], [null, undefined]);
  }
  // the passkey made, its second tap not given
  const c = await typed("late");
  await c.app.ai.setupPasskey();
  assert.equal(ai(c).confirmPasskey, true);
  c.clock.real += 61 * 60_000;
  c.timers.advance(61 * 60_000);
  assert.deepEqual([ai(c).pending, ai(c).confirmPasskey], [null, false]);
  await c.app.ai.confirmPasskey();
  assert.deepEqual([c.passkey.gets, c.kv.get("da1:ai:vault")], [0, undefined]);
  // the vault open, suspended past the hour: the key check sends nothing
  const d = await typed("prf");
  await d.app.ai.setupPasskey();
  d.clock.real += 61 * 60_000;
  d.ai.answers.push({ status: 200 });
  await d.app.ai.testKey();
  assert.deepEqual([d.ai.calls.length, ai(d).key, ai(d).unlock], [0, null, "passkey"]);
});
