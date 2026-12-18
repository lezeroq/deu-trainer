// WebCrypto (crypto.subtle) as data's Cipher (src/data/ports.ts) for the AI keys' vault: PBKDF2 or HKDF to a
// non-extractable AES-256-GCM key, and AES-GCM with additional data. Bytes travel as base64.
import type { Cipher, SecretKey } from "../data/ports.ts";

const PRF_INFO = "deu-trainer ai keys v1";
const AES = { name: "AES-GCM", length: 256 } as const;
const utf8 = new TextEncoder();

export const toBase64 = (b: Uint8Array): string => btoa(Array.from(b, (x) => String.fromCharCode(x)).join(""));
export const fromBase64 = (s: string): Uint8Array<ArrayBuffer> => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

// the CryptoKey, named through crypto so the tools' Node types (no DOM) read it too
type Key = Awaited<ReturnType<typeof crypto.subtle.deriveKey>>;
const secret = (k: Key): SecretKey => k as unknown as SecretKey;
const crypto_ = (k: SecretKey): Key => k as unknown as Key;

export const webCipher: Cipher = {
  random: (bytes) => toBase64(crypto.getRandomValues(new Uint8Array(bytes))),
  async fromPassphrase(passphrase, salt, iter) {
    const base = await crypto.subtle.importKey("raw", utf8.encode(passphrase.normalize("NFC")), "PBKDF2", false, [
      "deriveKey",
    ]);
    const params = { name: "PBKDF2", hash: "SHA-256", salt: fromBase64(salt), iterations: iter };
    return secret(await crypto.subtle.deriveKey(params, base, AES, false, ["encrypt", "decrypt"]));
  },
  async fromPrf(prf) {
    const raw = new Uint8Array(prf);
    prf.fill(0); // the secret's copies in memory as short as JS allows
    const base = await crypto.subtle.importKey("raw", raw, "HKDF", false, ["deriveKey"]).finally(() => raw.fill(0));
    const params = { name: "HKDF", hash: "SHA-256", salt: new Uint8Array(0), info: utf8.encode(PRF_INFO) };
    return secret(await crypto.subtle.deriveKey(params, base, AES, false, ["encrypt", "decrypt"]));
  },
  async seal(key, iv, aad, text) {
    const params = { name: "AES-GCM", iv: fromBase64(iv), additionalData: utf8.encode(aad) };
    return toBase64(new Uint8Array(await crypto.subtle.encrypt(params, crypto_(key), utf8.encode(text))));
  },
  async open(key, iv, aad, sealed) {
    try {
      const params = { name: "AES-GCM", iv: fromBase64(iv), additionalData: utf8.encode(aad) };
      return new TextDecoder("utf-8", { fatal: true }).decode(
        await crypto.subtle.decrypt(params, crypto_(key), fromBase64(sealed)),
      );
    } catch {
      return null; // the wrong key, or something sealed was changed (GCM's tag), or not base64
    }
  },
};
