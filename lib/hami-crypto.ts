import * as ExpoCrypto from "expo-crypto";
import {
  base64ToBytes,
  base64UrlToBytes,
  bytesToBase64,
  bytesToBase64Url,
  decryptBytes,
  decryptJson,
  deriveConnectionKey,
  deriveIdentityKeypair,
  derivePersonalKey,
  derivePurposeKey,
  encryptBytes,
  encryptJson,
  entropyHexFromPhrase,
  generateMediaKey,
  generateRecoveryPhrase,
  HamiCryptoError,
  parseEnvelope,
  seedFromEntropyHex,
  seedFromPhrase,
  serializeEnvelope,
  setRandomSource,
  unwrapMediaKey,
  wrapMediaKey,
  type ContentPurpose,
  type Envelope,
} from "@/shared/crypto";

setRandomSource((bytes: number) => ExpoCrypto.getRandomBytes(bytes));

export { HamiCryptoError, parseEnvelope, serializeEnvelope };
export type { ContentPurpose, Envelope };

type KeyState = {
  seed: Uint8Array | null;
  identitySecret: Uint8Array | null;
  identityPublic: Uint8Array | null;
  personalKey: Uint8Array | null;
  entropyHex: string | null;
};

const state: KeyState = { seed: null, identitySecret: null, identityPublic: null, personalKey: null, entropyHex: null };
const connectionKeys = new Map<string, Uint8Array>();

function zeroize(value: Uint8Array | null): void {
  if (value) value.fill(0);
}

export function isUnlocked(): boolean {
  return state.seed !== null && state.identitySecret !== null;
}

export function currentEntropyHex(): string | null {
  return state.entropyHex;
}

function unlockWithSeed(seed: Uint8Array, entropyHex: string): void {
  lock();
  const { publicKey, secretKey } = deriveIdentityKeypair(seed);
  state.seed = seed;
  state.identitySecret = secretKey;
  state.identityPublic = publicKey;
  state.personalKey = derivePersonalKey(seed);
  state.entropyHex = entropyHex;
}

/** First-run provisioning: returns the recovery phrase to display ONCE plus entropy to persist. */
export function provisionIdentity(): { phrase: string; entropyHex: string } {
  const { phrase, entropyHex } = generateRecoveryPhrase();
  unlockWithSeed(seedFromEntropyHex(entropyHex), entropyHex);
  return { phrase, entropyHex };
}

export function unlockWithEntropy(entropyHex: string): void {
  unlockWithSeed(seedFromEntropyHex(entropyHex), entropyHex);
}

/** Returns entropy to persist after a successful phrase restore. */
export function unlockWithPhrase(phrase: string): { entropyHex: string } {
  const entropyHex = entropyHexFromPhrase(phrase);
  unlockWithSeed(seedFromPhrase(phrase), entropyHex);
  return { entropyHex };
}

export function lock(): void {
  zeroize(state.seed);
  zeroize(state.identitySecret);
  zeroize(state.personalKey);
  state.seed = null;
  state.identitySecret = null;
  state.identityPublic = null;
  state.personalKey = null;
  state.entropyHex = null;
  for (const key of connectionKeys.values()) key.fill(0);
  connectionKeys.clear();
}

function requireIdentity(): { secret: Uint8Array; personal: Uint8Array } {
  if (!state.identitySecret || !state.personalKey) throw new HamiCryptoError("Keys are locked");
  return { secret: state.identitySecret, personal: state.personalKey };
}

export function getIdentityPublicKeyB64Url(): string {
  if (!state.identityPublic) throw new HamiCryptoError("Keys are locked");
  return bytesToBase64Url(state.identityPublic);
}

export function getConnectionKey(connectionId: string, peerPublicB64Url: string): Uint8Array {
  const cacheKey = `${connectionId}:${peerPublicB64Url}`;
  const cached = connectionKeys.get(cacheKey);
  if (cached) return cached;
  const { secret } = requireIdentity();
  const key = deriveConnectionKey(secret, base64UrlToBytes(peerPublicB64Url), connectionId);
  connectionKeys.set(cacheKey, key);
  return key;
}

function purposeKeyFor(connectionId: string | null, peerPublicB64Url: string | null, purpose: ContentPurpose): Uint8Array {
  if (connectionId && peerPublicB64Url) {
    return derivePurposeKey(getConnectionKey(connectionId, peerPublicB64Url), purpose);
  }
  return requireIdentity().personal;
}

/** Encrypts free text for storage; pass connection details for shared content, nulls for personal. */
export function encryptText(
  connectionId: string | null,
  peerPublicB64Url: string | null,
  purpose: ContentPurpose,
  text: string,
): string {
  return serializeEnvelope(encryptJson(purposeKeyFor(connectionId, peerPublicB64Url, purpose), text));
}

/** Decrypts stored text; throws HamiCryptoError when keys are missing or content is tampered. */
export function decryptText(
  connectionId: string | null,
  peerPublicB64Url: string | null,
  purpose: ContentPurpose,
  stored: string,
): string {
  const envelope = parseEnvelope(stored);
  return decryptJson<string>(purposeKeyFor(connectionId, peerPublicB64Url, purpose), envelope);
}

export type EncryptedMedia = { ciphertext: Uint8Array; wrappedDek: string };

export function newMediaDek(): Uint8Array {
  return generateMediaKey();
}

export function encryptMediaWithDek(dek: Uint8Array, plaintext: Uint8Array): Uint8Array {
  return concatEnvelope(encryptBytes(dek, plaintext));
}

export function wrapDek(
  connectionId: string | null,
  peerPublicB64Url: string | null,
  dek: Uint8Array,
): string {
  return serializeEnvelope(wrapMediaKey(purposeKeyFor(connectionId, peerPublicB64Url, "media"), dek));
}

/** Encrypts file bytes under a fresh DEK; the DEK is wrapped for whoever may view it. */
export function encryptMedia(
  connectionId: string | null,
  peerPublicB64Url: string | null,
  plaintext: Uint8Array,
): EncryptedMedia {
  const dek = generateMediaKey();
  try {
    return { ciphertext: encryptMediaWithDek(dek, plaintext), wrappedDek: wrapDek(connectionId, peerPublicB64Url, dek) };
  } finally {
    dek.fill(0);
  }
}

function concatEnvelope(envelope: Envelope): Uint8Array {
  const nonce = base64ToBytes(envelope.nonce);
  const ct = base64ToBytes(envelope.ct);
  const out = new Uint8Array(nonce.length + ct.length);
  out.set(nonce, 0);
  out.set(ct, nonce.length);
  return out;
}

function splitEnvelope(ciphertext: Uint8Array): Envelope {
  if (ciphertext.length < 24) throw new HamiCryptoError("Content cannot be decrypted");
  return {
    v: 1,
    nonce: bytesToBase64(ciphertext.slice(0, 24)),
    ct: bytesToBase64(ciphertext.slice(24)),
  };
}

export function decryptMedia(
  connectionId: string | null,
  peerPublicB64Url: string | null,
  ciphertext: Uint8Array,
  wrappedDek: string,
): Uint8Array {
  const dek = unwrapMediaKey(purposeKeyFor(connectionId, peerPublicB64Url, "media"), parseEnvelope(wrappedDek));
  try {
    return decryptBytes(dek, splitEnvelope(ciphertext));
  } finally {
    dek.fill(0);
  }
}

/** Re-wraps an existing media DEK under a (possibly different) viewing key, e.g. after connecting. */
export function rewrapMediaKey(
  fromConnectionId: string | null,
  fromPeerPublicB64Url: string | null,
  toConnectionId: string | null,
  toPeerPublicB64Url: string | null,
  wrappedDek: string,
): string {
  const dek = unwrapMediaKey(purposeKeyFor(fromConnectionId, fromPeerPublicB64Url, "media"), parseEnvelope(wrappedDek));
  try {
    return serializeEnvelope(wrapMediaKey(purposeKeyFor(toConnectionId, toPeerPublicB64Url, "media"), dek));
  } finally {
    dek.fill(0);
  }
}

/** Client-side upload validation: magic bytes before encryption (the server only sees ciphertext). */
export function sniffImageMimeType(bytes: Uint8Array): "image/jpeg" | "image/png" | "image/webp" | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 &&
    bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a
  ) return "image/png";
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
    bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50
  ) return "image/webp";
  return null;
}
