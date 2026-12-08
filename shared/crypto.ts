// HAMI end-to-end encryption core. Shared by the Expo app and the server
// test harness (never by request paths: the server must not decrypt).
//
// Design (couples-only v1):
// - Recovery phrase (BIP39, 12 words, 128-bit entropy) is the root secret.
//   Identity keypair = HKDF(seed, "hami-identity-v1"), X25519.
//   Personal key (unshared content) = HKDF(seed, "hami-personal-v1").
// - Connection key = HKDF(X25519(ownSecret, peerPublic), salt=connectionId).
//   Both partners derive the identical key; the server never sees it.
// - Purpose keys = HKDF(connectionKey, "hami-purpose-v1/<purpose>").
// - Content = XChaCha20-Poly1305 with a random 24-byte nonce per item,
//   stored as JSON envelopes {v, nonce, ct} (base64).
// - Media: random 32-byte DEK per file; bytes encrypted with the DEK;
//   the DEK is wrapped (XChaCha) under the media purpose key and the wrap
//   travels with the attachment metadata. Signed URLs deliver ciphertext.

import { x25519 } from "@noble/curves/ed25519.js";
import { xchacha20poly1305 } from "@noble/ciphers/chacha.js";
import { hkdf } from "@noble/hashes/hkdf.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, hexToBytes } from "@noble/hashes/utils.js";
import { entropyToMnemonic, mnemonicToEntropy, mnemonicToSeedSync, validateMnemonic } from "bip39";

export { entropyToMnemonic };
import { z } from "zod";

export class HamiCryptoError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "HamiCryptoError";
  }
}

type RandomSource = (bytes: number) => Uint8Array;

function defaultRandom(bytes: number): Uint8Array {
  const cryptoObject = (globalThis as { crypto?: { getRandomValues?: (array: Uint8Array) => Uint8Array } }).crypto;
  if (!cryptoObject?.getRandomValues) {
    throw new HamiCryptoError("No secure random source available");
  }
  return cryptoObject.getRandomValues(new Uint8Array(bytes));
}

let randomSource: RandomSource = defaultRandom;

/** Override the entropy source (the Expo app wires this to expo-crypto at startup). */
export function setRandomSource(source: RandomSource): void {
  randomSource = source;
}

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

export function bytesToBase64(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i];
    const b = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const c = i + 2 < bytes.length ? bytes[i + 2] : 0;
    const triple = (a << 16) | (b << 8) | c;
    out += B64[(triple >> 18) & 63] + B64[(triple >> 12) & 63];
    out += i + 1 < bytes.length ? B64[(triple >> 6) & 63] : "=";
    out += i + 2 < bytes.length ? B64[triple & 63] : "=";
  }
  return out;
}

export function base64ToBytes(input: string): Uint8Array {
  if (input.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(input)) {
    throw new HamiCryptoError("Invalid base64 encoding");
  }
  const rev: Record<string, number> = {};
  for (let i = 0; i < B64.length; i += 1) rev[B64[i]] = i;
  const pad = input.endsWith("==") ? 2 : input.endsWith("=") ? 1 : 0;
  const out = new Uint8Array((input.length / 4) * 3 - pad);
  let o = 0;
  for (let i = 0; i < input.length; i += 4) {
    const n = (rev[input[i]] << 18) | (rev[input[i + 1]] << 12) | ((rev[input[i + 2]] ?? 0) << 6) | (rev[input[i + 3]] ?? 0);
    out[o++] = (n >> 16) & 255;
    if (o < out.length) out[o++] = (n >> 8) & 255;
    if (o < out.length) out[o++] = n & 255;
  }
  return out;
}

export function bytesToBase64Url(bytes: Uint8Array): string {
  return bytesToBase64(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function base64UrlToBytes(input: string): Uint8Array {
  let padded = input.replace(/-/g, "+").replace(/_/g, "/");
  while (padded.length % 4 !== 0) padded += "=";
  return base64ToBytes(padded);
}

const utf8Encode = (value: string): Uint8Array => new TextEncoder().encode(value);
const utf8Decode = (bytes: Uint8Array): string => new TextDecoder().decode(bytes);

export const RECOVERY_ENTROPY_BYTES = 16;
export const RECOVERY_WORD_COUNT = 12;

export function generateRecoveryPhrase(): { phrase: string; entropyHex: string } {
  const entropy = randomSource(RECOVERY_ENTROPY_BYTES);
  const entropyHex = bytesToHex(entropy);
  return { phrase: entropyToMnemonic(entropyHex), entropyHex };
}

export function normalizePhrase(phrase: string): string {
  return phrase.normalize("NFKD").trim().toLowerCase().split(/\s+/).join(" ");
}

export function seedFromPhrase(phrase: string): Uint8Array {
  const clean = normalizePhrase(phrase);
  if (!validateMnemonic(clean)) throw new HamiCryptoError("That recovery phrase is not valid");
  return mnemonicToSeedSync(clean);
}

export function entropyHexFromPhrase(phrase: string): string {
  const clean = normalizePhrase(phrase);
  if (!validateMnemonic(clean)) throw new HamiCryptoError("That recovery phrase is not valid");
  return mnemonicToEntropy(clean);
}

export function seedFromEntropyHex(entropyHex: string): Uint8Array {
  if (!/^([0-9a-f]{32}|[0-9a-f]{64})$/i.test(entropyHex.trim())) throw new HamiCryptoError("Stored key material is corrupt");
  return mnemonicToSeedSync(entropyToMnemonic(entropyHex.trim().toLowerCase()));
}

export function hexToBytesChecked(hex: string): Uint8Array {
  return hexToBytes(hex);
}

function clampX25519(secret: Uint8Array): Uint8Array {
  const clamped = new Uint8Array(secret);
  clamped[0] &= 248;
  clamped[31] &= 127;
  clamped[31] |= 64;
  return clamped;
}

export function deriveIdentityKeypair(seed: Uint8Array): { publicKey: Uint8Array; secretKey: Uint8Array } {
  if (seed.length < 32) throw new HamiCryptoError("Seed is too short");
  const secretKey = clampX25519(hkdf(sha256, seed, undefined, utf8Encode("hami-identity-v1"), 32));
  return { publicKey: x25519.getPublicKey(secretKey), secretKey };
}

export function derivePersonalKey(seed: Uint8Array): Uint8Array {
  if (seed.length < 32) throw new HamiCryptoError("Seed is too short");
  return hkdf(sha256, seed, undefined, utf8Encode("hami-personal-v1"), 32);
}

export function deriveConnectionKey(ownSecret: Uint8Array, peerPublic: Uint8Array, connectionId: string): Uint8Array {
  if (ownSecret.length !== 32 || peerPublic.length !== 32) throw new HamiCryptoError("Invalid key length");
  const shared = x25519.getSharedSecret(ownSecret, peerPublic);
  const key = hkdf(sha256, shared, utf8Encode(connectionId), utf8Encode("hami-connection-v1"), 32);
  shared.fill(0);
  return key;
}

export type ContentPurpose = "chat" | "letter" | "memory" | "update" | "gallery" | "media" | "question" | "visit" | "dates";

export function derivePurposeKey(connectionKey: Uint8Array, purpose: ContentPurpose): Uint8Array {
  if (connectionKey.length !== 32) throw new HamiCryptoError("Invalid key length");
  return hkdf(sha256, connectionKey, undefined, utf8Encode(`hami-purpose-v1/${purpose}`), 32);
}

export const ENVELOPE_VERSION = 1;
export const NONCE_BYTES = 24;

/** Base64 ciphertext budgets per field (plaintext limit + XChaCha tag, base64-inflated, rounded up). */
export const ENVELOPE_CT_LIMITS = {
  chatBody: 24576,
  letterBody: 114688,
  title: 2048,
  location: 2048,
  description: 57344,
  body: 57344,
  mood: 512,
  caption: 2048,
  name: 2048,
  message: 2048,
  wrappedDek: 128,
  answer: 8192,
  place: 2048,
  reaction: 512,
} as const;

export type Envelope = { v: 1; nonce: string; ct: string };

const base64Field = (max: number) => z.string().regex(/^[A-Za-z0-9+/]+={0,2}$/).max(max);

export const envelopeSchema = (maxCtChars: number) => z.object({
  v: z.literal(ENVELOPE_VERSION),
  nonce: base64Field(64),
  ct: base64Field(maxCtChars),
});

/** Server-side shape check for a stored ciphertext column (validates envelope JSON, never decrypts). */
export const ciphertextField = (maxCtChars: number) =>
  z.string().max(maxCtChars + 128).refine((value) => {
    try {
      return envelopeSchema(maxCtChars).safeParse(JSON.parse(value)).success;
    } catch {
      return false;
    }
  }, "Content must be an encrypted envelope");

export function encryptBytes(key: Uint8Array, plaintext: Uint8Array): Envelope {
  if (key.length !== 32) throw new HamiCryptoError("Invalid key length");
  const nonce = randomSource(NONCE_BYTES);
  const ct = xchacha20poly1305(key, nonce).encrypt(plaintext);
  const envelope = { v: ENVELOPE_VERSION as 1, nonce: bytesToBase64(nonce), ct: bytesToBase64(ct) };
  nonce.fill(0);
  return envelope;
}

export function decryptBytes(key: Uint8Array, envelope: Envelope): Uint8Array {
  if (key.length !== 32) throw new HamiCryptoError("Invalid key length");
  if (!envelope || envelope.v !== ENVELOPE_VERSION || typeof envelope.nonce !== "string" || typeof envelope.ct !== "string") {
    throw new HamiCryptoError("Content cannot be decrypted");
  }
  try {
    return xchacha20poly1305(key, base64ToBytes(envelope.nonce)).decrypt(base64ToBytes(envelope.ct));
  } catch {
    throw new HamiCryptoError("Content cannot be decrypted");
  }
}

export function encryptJson(key: Uint8Array, value: unknown): Envelope {
  return encryptBytes(key, utf8Encode(JSON.stringify(value)));
}

export function decryptJson<T>(key: Uint8Array, envelope: Envelope): T {
  return JSON.parse(utf8Decode(decryptBytes(key, envelope))) as T;
}

export function serializeEnvelope(envelope: Envelope): string {
  return JSON.stringify(envelope);
}

export function parseEnvelope(value: string): Envelope {
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    throw new HamiCryptoError("Content cannot be decrypted");
  }
  const envelope = parsed as Partial<Envelope>;
  if (!envelope || envelope.v !== ENVELOPE_VERSION || typeof envelope.nonce !== "string" || typeof envelope.ct !== "string") {
    throw new HamiCryptoError("Content cannot be decrypted");
  }
  return envelope as Envelope;
}

export function generateMediaKey(): Uint8Array {
  return randomSource(32);
}

export function wrapMediaKey(wrappingKey: Uint8Array, dek: Uint8Array): Envelope {
  if (dek.length !== 32) throw new HamiCryptoError("Invalid media key length");
  return encryptBytes(wrappingKey, dek);
}

export function unwrapMediaKey(wrappingKey: Uint8Array, envelope: Envelope): Uint8Array {
  const dek = decryptBytes(wrappingKey, envelope);
  if (dek.length !== 32) throw new HamiCryptoError("Content cannot be decrypted");
  return dek;
}
