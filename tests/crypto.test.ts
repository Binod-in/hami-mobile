import { describe, expect, it } from "vitest";
import {
  base64ToBytes,
  base64UrlToBytes,
  bytesToBase64,
  bytesToBase64Url,
  ciphertextField,
  decryptBytes,
  decryptJson,
  deriveConnectionKey,
  deriveIdentityKeypair,
  derivePersonalKey,
  derivePurposeKey,
  encryptBytes,
  encryptJson,
  entropyHexFromPhrase,
  ENVELOPE_CT_LIMITS,
  envelopeSchema,
  generateMediaKey,
  generateRecoveryPhrase,
  HamiCryptoError,
  parseEnvelope,
  seedFromEntropyHex,
  seedFromPhrase,
  serializeEnvelope,
  unwrapMediaKey,
  wrapMediaKey,
} from "../shared/crypto";

function testSeed(byte: number): Uint8Array {
  return new Uint8Array(32).fill(byte);
}

describe("recovery phrases", () => {
  it("generates 12-word valid phrases with round-tripping seeds", () => {
    const { phrase, entropyHex } = generateRecoveryPhrase();
    expect(phrase.split(" ")).toHaveLength(12);
    expect(entropyHex).toMatch(/^[0-9a-f]{32}$/);
    expect(Buffer.from(seedFromPhrase(phrase)).equals(Buffer.from(seedFromEntropyHex(entropyHex)))).toBe(true);
    expect(entropyHexFromPhrase(phrase)).toBe(entropyHex);
  });

  it("rejects invalid phrases", () => {
    expect(() => seedFromPhrase("abandon ".repeat(23).trim())).toThrow(HamiCryptoError);
    expect(() => seedFromPhrase("not a real phrase at all")).toThrow(HamiCryptoError);
    // Fixed BIP39 vector: 11x "abandon" + "about" is valid; 12x "abandon" breaks
    // the checksum. (Tampering a random phrase with another valid word is only
    // probabilistically invalid — 1/16 valid for 12 words — so it flaked.)
    const valid = `${"abandon ".repeat(11)}about`;
    expect(() => seedFromPhrase(valid)).not.toThrow();
    expect(() => seedFromPhrase("abandon ".repeat(12).trim())).toThrow(HamiCryptoError);
    const { phrase } = generateRecoveryPhrase();
    const words = phrase.split(" ");
    words[0] = "zzzznotaword";
    expect(() => seedFromPhrase(words.join(" "))).toThrow(HamiCryptoError);
  });

  it("accepts phrases with extra whitespace and casing", () => {
    const { phrase } = generateRecoveryPhrase();
    const messy = `  ${phrase.split(" ").join("   ").toUpperCase()}  `;
    expect(Buffer.from(seedFromPhrase(messy)).equals(Buffer.from(seedFromPhrase(phrase)))).toBe(true);
  });
});

describe("key derivation", () => {
  it("derives deterministic identity keypairs from a seed", () => {
    const seed = testSeed(9);
    const first = deriveIdentityKeypair(seed);
    const second = deriveIdentityKeypair(seed);
    expect(Buffer.from(first.publicKey).equals(Buffer.from(second.publicKey))).toBe(true);
    expect(first.secretKey[0]! & 7).toBe(0);
    expect(first.secretKey[31]! & 128).toBe(0);
    expect(first.secretKey[31]! & 64).toBe(64);
  });

  it("derives the same connection key on both sides, scoped per connection", () => {
    const alice = deriveIdentityKeypair(testSeed(1));
    const bob = deriveIdentityKeypair(testSeed(2));
    const fromAlice = deriveConnectionKey(alice.secretKey, bob.publicKey, "conn-1");
    const fromBob = deriveConnectionKey(bob.secretKey, alice.publicKey, "conn-1");
    expect(Buffer.from(fromAlice).equals(Buffer.from(fromBob))).toBe(true);
    const other = deriveConnectionKey(alice.secretKey, bob.publicKey, "conn-2");
    expect(Buffer.from(fromAlice).equals(Buffer.from(other))).toBe(false);
  });

  it("separates purpose and personal keys", () => {
    const connection = deriveConnectionKey(
      deriveIdentityKeypair(testSeed(1)).secretKey,
      deriveIdentityKeypair(testSeed(2)).publicKey,
      "conn-1",
    );
    const chat = derivePurposeKey(connection, "chat");
    const letter = derivePurposeKey(connection, "letter");
    const personal = derivePersonalKey(testSeed(1));
    expect(Buffer.from(chat).equals(Buffer.from(letter))).toBe(false);
    expect(Buffer.from(chat).equals(Buffer.from(personal))).toBe(false);
  });
});

describe("envelopes", () => {
  it("round-trips JSON through encrypt/decrypt", () => {
    const key = derivePersonalKey(testSeed(3));
    const envelope = encryptJson(key, "hello you two ♥");
    expect(envelope.v).toBe(1);
    expect(decryptJson<string>(key, envelope)).toBe("hello you two ♥");
    const objEnvelope = encryptJson(key, { text: "hello you two ♥" });
    expect(decryptJson<{ text: string }>(key, objEnvelope)).toEqual({ text: "hello you two ♥" });
  });

  it("rejects tampered ciphertext, wrong keys, and bad versions", () => {
    const key = derivePersonalKey(testSeed(4));
    const other = derivePersonalKey(testSeed(5));
    const envelope = encryptJson(key, "secret");
    const tampered = { ...envelope, ct: `${envelope.ct.slice(0, 8)}${envelope.ct[8] === "A" ? "B" : "A"}${envelope.ct.slice(9)}` };
    expect(() => decryptJson(key, tampered)).toThrow(HamiCryptoError);
    expect(() => decryptJson(other, envelope)).toThrow(HamiCryptoError);
    expect(() => decryptJson(key, { ...envelope, v: 2 } as never)).toThrow(HamiCryptoError);
    expect(() => decryptJson(key, { ...envelope, nonce: "!!!" })).toThrow(HamiCryptoError);
  });

  it("serializes and parses envelopes strictly", () => {
    const key = derivePersonalKey(testSeed(6));
    const serialized = serializeEnvelope(encryptJson(key, "x"));
    expect(decryptJson<string>(key, parseEnvelope(serialized))).toBe("x");
    expect(() => parseEnvelope("not json")).toThrow(HamiCryptoError);
    expect(() => parseEnvelope(JSON.stringify({ v: 1, nonce: "e30=", ct: 42 }))).toThrow(HamiCryptoError);
  });
});

describe("media keys", () => {
  it("encrypts bytes under a wrapped DEK and decrypts with the wrap", () => {
    const wrapping = derivePersonalKey(testSeed(7));
    const dek = generateMediaKey();
    const plaintext = new Uint8Array([1, 2, 3, 4, 5]);
    const envelope = encryptBytes(dek, plaintext);
    const wrapped = wrapMediaKey(wrapping, dek);
    const restored = unwrapMediaKey(wrapping, wrapped);
    expect(Buffer.from(decryptBytes(restored, envelope)).equals(Buffer.from(plaintext))).toBe(true);
  });

  it("rewraps a DEK from one viewing key to another", () => {
    const personal = derivePersonalKey(testSeed(10));
    const connection = derivePersonalKey(testSeed(11));
    const dek = generateMediaKey();
    const plaintext = new Uint8Array([9, 8, 7, 6]);
    const fileEnvelope = encryptBytes(dek, plaintext);
    const personalWrap = wrapMediaKey(personal, dek);
    const restored = unwrapMediaKey(personal, personalWrap);
    const connectionWrap = wrapMediaKey(connection, restored);
    const restoredAgain = unwrapMediaKey(connection, connectionWrap);
    expect(Buffer.from(decryptBytes(restoredAgain, fileEnvelope))).toEqual(Buffer.from(plaintext));
    expect(() => unwrapMediaKey(personal, connectionWrap)).toThrow(HamiCryptoError);
  });
});

describe("envelope schemas", () => {
  it("accepts valid envelopes and rejects plaintext or oversize content", () => {
    const key = derivePersonalKey(testSeed(12));
    const serialized = serializeEnvelope(encryptJson(key, "ok"));
    expect(envelopeSchema(ENVELOPE_CT_LIMITS.chatBody).safeParse(JSON.parse(serialized)).success).toBe(true);
    expect(ciphertextField(ENVELOPE_CT_LIMITS.chatBody).safeParse(serialized).success).toBe(true);
    expect(ciphertextField(ENVELOPE_CT_LIMITS.chatBody).safeParse("hello plaintext").success).toBe(false);
    expect(ciphertextField(8).safeParse(serialized).success).toBe(false);
    expect(ciphertextField(ENVELOPE_CT_LIMITS.chatBody).safeParse(JSON.stringify({ v: 2, nonce: "e30=", ct: "e30=" })).success).toBe(false);
  });
});

describe("base64 helpers", () => {
  it("round-trips bytes including padding cases", () => {
    for (const bytes of [new Uint8Array([]), new Uint8Array([1]), new Uint8Array([1, 2]), new Uint8Array([1, 2, 3]), new Uint8Array([255, 0, 254, 1])]) {
      expect(bytesToBase64(bytes)).toBe(Buffer.from(bytes).toString("base64"));
      expect(Buffer.from(base64ToBytes(bytesToBase64(bytes))).equals(Buffer.from(bytes))).toBe(true);
    }
    expect(() => base64ToBytes("!!!")).toThrow(HamiCryptoError);
    const url = bytesToBase64Url(new Uint8Array([255, 255, 255]));
    expect(url).not.toContain("+");
    expect(url).not.toContain("/");
    expect(Buffer.from(base64UrlToBytes(url)).equals(Buffer.from([255, 255, 255]))).toBe(true);
  });
});
