// The AI keys' vault (src/data/keys.ts, platform/cipher.ts; DESIGN 23.6) with the real WebCrypto of Node: the round
// trip, a wrong passphrase, tampered plain-text fields, a new IV on every save, malformed items, the hour without
// use (timer, and a page waking up), the old plain-text keys deleted, a passkey with PRF at create, on a second tap
// or not at all. Synthetic keys only.
// Usage: node --import ./tools/ts-register.mjs --test tools/data/keys.test.ts   (or `make test`)
import assert from "node:assert/strict";
import test from "node:test";
import { aadOf, createKeys, IDLE_MS, ITER, OLD_PREFIX, VAULT_KEY, vaultOf } from "../../src/data/keys.ts";
import type { Vault } from "../../src/data/keys.ts";
import { webCipher } from "../../src/platform/cipher.ts";
import { queueTimers } from "../app/harness.ts";
import { fakeKv, fakePasskey } from "../test-helpers.ts";

const PASS = "correct horse battery staple";

function world(entries: Record<string, string> = {}, mode: Parameters<typeof fakePasskey>[0] = null) {
  const { kv, mem } = fakeKv(entries);
  const timers = queueTimers();
  const clock = { now: 1_000_000 };
  const auth = fakePasskey(mode);
  const make = () => createKeys({ kv, cipher: webCipher, passkey: auth.passkey, timers, now: () => clock.now });
  return { keys: make(), make, mem, timers, clock, auth };
}
const ADD = { provider: "groq", key: "gsk_test_aaaa1111" };
const stored = (mem: Map<string, string>): Vault => JSON.parse(mem.get(VAULT_KEY)!) as Vault;

test("passphrase: sealed, unlocked after a reload, a wrong passphrase fails, a new IV on every save", async () => {
  const w = world();
  assert.equal(await w.keys.setup({ passphrase: PASS }, { provider: "groq", key: " gsk_test_aaaa1111 " }), "ok");
  assert.equal(w.keys.key("groq"), "gsk_test_aaaa1111");
  const v = stored(w.mem);
  assert.deepEqual([v.v, v.method, v.names, v.iter, v.cred], [1, "passphrase", ["groq"], ITER, undefined]);
  assert.ok(vaultOf(v));
  assert.ok(!w.mem.get(VAULT_KEY)!.includes("gsk_test"), "only sealed");
  assert.equal(await w.keys.setup({ passphrase: PASS }, { provider: "groq", key: "gsk_x" }), "failed", "one vault");

  const again = w.make(); // a reload: memory is empty
  assert.deepEqual(again.state(), { method: "passphrase", names: ["groq"], open: false, broken: false, confirm: false });
  assert.equal(again.key("groq"), null);
  assert.equal(await again.unlock("correct horse battery stapler"), false);
  assert.equal(await again.unlock(), false);
  assert.equal(again.key("groq"), null);
  assert.equal(await again.unlock(PASS), true);
  assert.equal(again.key("groq"), "gsk_test_aaaa1111");

  assert.equal(await again.set("groq", "gsk_test_bbbb2222"), true);
  const v2 = stored(w.mem);
  assert.notEqual(v2.iv, v.iv);
  assert.equal(v2.salt, v.salt);
  assert.equal(await again.set("groq", "gsk_test_bbbb2222"), true);
  assert.notEqual(stored(w.mem).iv, v2.iv, "the same bundle again: still a new IV");
  assert.equal(await again.set("other", "not a key"), false);
  assert.equal(await again.set("other", "sk_test_cccc3333"), true);
  assert.deepEqual(stored(w.mem).names, ["groq", "other"]);
  // the first copy has the same vault open: its change starts from the stored bundle, so "other" stays
  assert.equal(await w.keys.set("groq", "gsk_test_dddd4444"), true);
  const third = w.make();
  assert.equal(await third.set("groq", "gsk_z"), false, "locked: nothing changes");
  assert.equal(await third.unlock(PASS), true);
  assert.deepEqual([third.key("groq"), third.key("other")], ["gsk_test_dddd4444", "sk_test_cccc3333"]);
  assert.equal(await third.remove("groq"), true);
  assert.equal(await third.remove("other"), true);
  assert.equal(w.mem.get(VAULT_KEY), undefined, "the last key out: no vault");
  assert.deepEqual(third.state(), { method: null, names: [], open: false, broken: false, confirm: false });
});

test("tampered plain-text fields fail the unlock (the additional data); the codec checks the AAD and the tag", async () => {
  const w = world();
  await w.keys.setup({ passphrase: PASS }, { provider: "groq", key: "gsk_test_aaaa1111" });
  const v = stored(w.mem);
  const unlockWith = async (changed: Vault): Promise<boolean> => {
    w.mem.set(VAULT_KEY, JSON.stringify(changed));
    return w.make().unlock(PASS);
  };
  assert.equal(await unlockWith({ ...v, names: ["openai"] }), false, "another provider's name");
  assert.equal(await unlockWith({ ...v, names: ["groq", "openai"] }), false, "a name added");
  const ct = Buffer.from(v.ct, "base64");
  ct[0]! ^= 1;
  assert.equal(await unlockWith({ ...v, ct: ct.toString("base64") }), false, "the sealed bytes");
  assert.equal(await unlockWith({ ...v, iv: Buffer.alloc(12).toString("base64") }), false, "the IV");
  assert.equal(await unlockWith(v), true, "as made");

  const key = await webCipher.fromPassphrase(PASS, v.salt, 1000);
  const head = { v: 1 as const, method: "passkey" as const, names: ["groq"], salt: v.salt, cred: "A".repeat(22) };
  const iv = webCipher.random(12);
  const sealed = await webCipher.seal(key, iv, aadOf(head), "{}");
  assert.equal(await webCipher.open(key, iv, aadOf(head), sealed), "{}");
  assert.equal(await webCipher.open(key, iv, aadOf({ ...head, cred: "B".repeat(22) }), sealed), null, "another cred");
  assert.equal(await webCipher.open(key, iv, aadOf({ ...head, method: "passphrase", iter: ITER }), sealed), null);
});

test("a malformed item is no vault: broken, nothing crashes, the reset clears it", async () => {
  const good: Vault = {
    v: 1,
    method: "passphrase",
    names: ["groq"],
    salt: Buffer.alloc(16).toString("base64"),
    iter: ITER,
    iv: Buffer.alloc(12).toString("base64"),
    ct: Buffer.alloc(40).toString("base64"),
  };
  assert.ok(vaultOf(good));
  const bad: unknown[] = [
    null,
    [],
    "x",
    { ...good, v: 2 },
    { ...good, method: "pin" },
    { ...good, extra: 1 },
    { ...good, cred: "A".repeat(22) },
    { ...good, iter: 1000 },
    { ...good, names: [] },
    { ...good, names: ["groq", "groq"] },
    { ...good, names: ["Groq"] },
    { ...good, names: [1] },
    { ...good, salt: "short" },
    { ...good, iv: Buffer.alloc(16).toString("base64") },
    { ...good, ct: "!!!!" + good.ct.slice(4) },
    { ...good, ct: "" },
    { v: 1, method: "passkey", names: ["groq"], salt: good.salt, cred: "bad cred", iv: good.iv, ct: good.ct },
    { v: 1, method: "passkey", names: ["groq"], salt: good.salt, iv: good.iv, ct: good.ct },
  ];
  for (const b of bad) assert.equal(vaultOf(b), null, JSON.stringify(b));
  for (const raw of ["{not json", JSON.stringify({ ...good, iter: 1 }), "null", JSON.stringify(good).slice(0, 30)]) {
    const w = world({ [VAULT_KEY]: raw });
    assert.deepEqual(w.keys.state(), { method: null, names: [], open: false, broken: true, confirm: false }, raw);
    assert.equal(w.keys.key("groq"), null);
    assert.equal(await w.keys.unlock(PASS), false);
    assert.equal(await w.keys.setup({ passphrase: PASS }, ADD), "failed", "not over it");
    w.keys.reset();
    assert.equal(w.mem.get(VAULT_KEY), undefined);
    assert.equal(w.keys.state().broken, false);
  }
  const w = world({ [VAULT_KEY]: JSON.stringify(good) }); // well-formed, but not sealed with this passphrase
  assert.equal(await w.keys.unlock(PASS), false);
});

test("the hour: the timer wipes unused keys; a use moves it; a page waking up after it wipes them at once", async () => {
  const w = world();
  let locks = 0;
  w.keys.onLock(() => locks++);
  await w.keys.setup({ passphrase: PASS }, { provider: "groq", key: "gsk_test_aaaa1111" });
  const pass = (ms: number) => {
    w.clock.now += ms;
    w.timers.advance(ms);
  };
  pass(IDLE_MS - 1);
  w.keys.touch();
  pass(IDLE_MS - 1);
  assert.equal(w.keys.key("groq"), "gsk_test_aaaa1111", "used just under an hour ago");
  assert.equal(locks, 0);
  pass(1);
  assert.equal(w.keys.key("groq"), null);
  assert.equal(locks, 1);
  assert.equal(w.keys.state().open, false);

  // suspended: the clock runs on, no timer fires
  assert.equal(await w.keys.unlock(PASS), true);
  w.clock.now += IDLE_MS + 5;
  assert.equal(w.keys.key("groq"), "gsk_test_aaaa1111", "a read is no use and wipes nothing");
  w.keys.check();
  assert.equal(w.keys.key("groq"), null);
  assert.equal(locks, 2);
  assert.equal(await w.keys.unlock(PASS), true);
  w.clock.now += IDLE_MS;
  w.keys.touch(); // a tap or a request after the hour: wiped first, not renewed
  assert.equal(w.keys.key("groq"), null);
  assert.equal(locks, 3);
  w.timers.advance(IDLE_MS * 2);
  assert.equal(locks, 3, "no timer left behind");
});

test("old plain-text keys are deleted at the start and never used", async () => {
  const w = world({ [`${OLD_PREFIX}groq`]: "gsk_test_aaaa1111", [`${OLD_PREFIX}nope`]: "x" });
  assert.equal(w.mem.get(`${OLD_PREFIX}groq`), undefined);
  assert.equal(w.mem.get(`${OLD_PREFIX}nope`), "x", "only the providers' ids");
  assert.equal(w.keys.key("groq"), null);
  assert.equal(await w.keys.setup({ passphrase: "too short" }, ADD), "failed");
  assert.equal(await w.keys.setup({ passphrase: PASS }, { provider: "groq", key: " " }), "failed", "nothing to seal");
  assert.equal(w.mem.get(VAULT_KEY), undefined);
});

test("passkey: PRF at create or on a second tap after it; without PRF no vault; a cancel fails; storage refusing fails", async () => {
  for (const mode of ["prf", "late"] as const) {
    const w = world({}, mode);
    assert.equal(await w.keys.canPasskey(), true);
    assert.equal(await w.keys.confirm(ADD), "failed", "nothing to confirm");
    if (mode === "late") {
      assert.equal(await w.keys.setup("passkey", ADD), "confirm");
      assert.deepEqual([w.auth.log.gets, w.keys.state().confirm, w.mem.get(VAULT_KEY)], [0, true, undefined], "no get in the same tap");
      w.auth.log.refuse = true;
      assert.equal(await w.keys.confirm(ADD), "failed", "cancelled");
      assert.deepEqual([w.keys.state().confirm, w.mem.get(VAULT_KEY)], [true, undefined], "no vault, still waiting");
      assert.equal(await w.keys.confirm(ADD), "ok");
      assert.deepEqual([w.auth.log.gets, w.keys.state().confirm], [2, false]);
    } else assert.equal(await w.keys.setup("passkey", ADD), "ok");
    const v = stored(w.mem);
    assert.deepEqual([v.method, v.iter, typeof v.cred], ["passkey", undefined, "string"]);
    const again = w.make();
    w.auth.log.refuse = true;
    assert.equal(await again.unlock(), false, "Face ID cancelled");
    assert.equal(await again.unlock(), true);
    assert.equal(again.key("groq"), "gsk_test_aaaa1111");
    w.mem.set(VAULT_KEY, JSON.stringify({ ...v, cred: "A".repeat(22) }));
    assert.equal(await w.make().unlock(), false, "another credential");
  }
  const late = world({}, "late");
  assert.equal(await late.keys.setup("passkey", ADD), "confirm");
  late.keys.reset();
  assert.equal(await late.keys.confirm(ADD), "failed", "the reset drops the waiting passkey");
  const no = world({}, "noPrf");
  assert.equal(await no.keys.setup("passkey", ADD), "noPrf");
  assert.equal(no.mem.get(VAULT_KEY), undefined);
  const none = world({ [`${OLD_PREFIX}groq`]: "gsk_test_aaaa1111" }, null);
  assert.equal(await none.keys.canPasskey(), false);
  assert.equal(await none.keys.setup("passkey", ADD), "failed");

  // storage full: the setup fails, nothing is open
  const mem = new Map<string, string>();
  const kv = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: () => {
      throw new Error("QuotaExceededError");
    },
    removeItem: (k: string) => void mem.delete(k),
  };
  const keys = createKeys({ kv, cipher: webCipher, passkey: none.auth.passkey, timers: none.timers, now: () => 0 });
  assert.equal(await keys.setup({ passphrase: PASS }, ADD), "failed");
  assert.equal(keys.state().open, false);
});

test("the hour covers a key held for the setup and a passkey waiting for its PRF; null drops both", async () => {
  const w = world({}, "late");
  let locks = 0;
  w.keys.onLock(() => locks++);
  w.keys.hold("gsk_test_aaaa1111");
  w.clock.now += IDLE_MS;
  w.timers.advance(IDLE_MS);
  assert.deepEqual([w.keys.held(), locks], [null, 1], "the timer wipes the held key");
  w.keys.hold("gsk_test_aaaa1111");
  w.clock.now += IDLE_MS + 5; // suspended: no timer
  w.keys.check();
  assert.deepEqual([w.keys.held(), locks], [null, 2], "a page waking up wipes it");
  w.keys.hold("gsk_test_aaaa1111");
  assert.equal(await w.keys.setup("passkey", ADD), "confirm");
  w.clock.now += IDLE_MS;
  w.timers.advance(IDLE_MS);
  assert.deepEqual([w.keys.held(), w.keys.state().confirm, locks], [null, false, 3], "the waiting passkey goes too");
  assert.equal(await w.keys.confirm(ADD), "failed");
  assert.equal(w.mem.get(VAULT_KEY), undefined);
  w.keys.hold("gsk_test_aaaa1111");
  assert.equal(await w.keys.setup("passkey", ADD), "confirm");
  w.keys.hold(null);
  assert.deepEqual([w.keys.held(), w.keys.state().confirm], [null, false], "the key deleted: its passkey too");
  w.keys.hold("gsk_test_aaaa1111");
  assert.equal(await w.keys.setup({ passphrase: PASS }, ADD), "ok");
  assert.equal(w.keys.held(), null, "in the vault now");
});

test("a reset while a save seals: the vault is not written back; the PRF output is zeroed after its import", async () => {
  const w = world();
  assert.equal(await w.keys.setup({ passphrase: PASS }, ADD), "ok");
  const saving = w.keys.set("groq", "gsk_test_bbbb2222");
  w.keys.reset();
  assert.equal(await saving, false);
  assert.deepEqual([w.mem.get(VAULT_KEY), w.keys.state().open], [undefined, false]);
  const prf = new Uint8Array(32).fill(7);
  await webCipher.fromPrf(prf);
  assert.ok(prf.every((b) => b === 0));
});
