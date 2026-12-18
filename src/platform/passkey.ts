// WebAuthn as data's Passkey (src/data/ports.ts): a passkey of this host (no rp.id: the browser takes the page's own
// host, never a parent domain) whose PRF output unlocks the AI keys' vault. No server: the challenge is random and no
// assertion is checked; the security is the PRF secret, which only the authenticator can produce after Face ID.
import type { Passkey } from "../data/ports.ts";
import { fromBase64 } from "./cipher.ts";

const random = (n: number): Uint8Array<ArrayBuffer> => crypto.getRandomValues(new Uint8Array(n));
const toBase64url = (b: ArrayBuffer): string =>
  btoa(Array.from(new Uint8Array(b), (x) => String.fromCharCode(x)).join(""))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
const fromBase64url = (s: string): Uint8Array<ArrayBuffer> => {
  const b = s.replaceAll("-", "+").replaceAll("_", "/");
  return fromBase64(b + "=".repeat((4 - (b.length % 4)) % 4));
};
const first = (c: Credential | null): Uint8Array | null => {
  const out = (c as PublicKeyCredential | null)?.getClientExtensionResults().prf?.results?.first;
  if (!out) return null;
  return ArrayBuffer.isView(out)
    ? new Uint8Array(out.buffer, out.byteOffset, out.byteLength).slice()
    : new Uint8Array(out);
};

export const browserPasskey: Passkey = {
  async available() {
    try {
      if (typeof PublicKeyCredential === "undefined") return false;
      if (!(await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable())) return false;
      // older browsers have no getClientCapabilities: PRF is then only found out at create
      const caps = await PublicKeyCredential.getClientCapabilities?.();
      return caps?.["extension:prf"] !== false;
    } catch {
      return false;
    }
  },
  async create(salt) {
    try {
      const c = await navigator.credentials.create({
        publicKey: {
          rp: { name: "Deutsch Trainer" },
          user: { id: random(16), name: "AI keys", displayName: "AI keys" },
          challenge: random(32),
          pubKeyCredParams: [
            { type: "public-key", alg: -7 }, // ES256
            { type: "public-key", alg: -257 }, // RS256
          ],
          authenticatorSelection: { residentKey: "required", userVerification: "required" },
          extensions: { prf: { eval: { first: fromBase64(salt) } } },
        },
      });
      if (!(c instanceof PublicKeyCredential)) return null;
      if (!c.getClientExtensionResults().prf?.enabled) return "noPrf";
      return { cred: toBase64url(c.rawId), prf: first(c) };
    } catch {
      return null;
    }
  },
  async get(cred, salt) {
    try {
      return first(
        await navigator.credentials.get({
          publicKey: {
            challenge: random(32),
            allowCredentials: [{ type: "public-key", id: fromBase64url(cred) }],
            userVerification: "required",
            extensions: { prf: { eval: { first: fromBase64(salt) } } },
          },
        }),
      );
    } catch {
      return null;
    }
  },
};
