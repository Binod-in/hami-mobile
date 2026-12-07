import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  bytesToBase64Url,
  decryptJson,
  deriveConnectionKey,
  deriveIdentityKeypair,
  derivePersonalKey,
  derivePurposeKey,
  encryptJson,
  parseEnvelope,
  seedFromPhrase,
  generateRecoveryPhrase,
  serializeEnvelope,
} from "../shared/crypto";
import { callerForUser, insertTestUser, setupTestDb, teardownTestDb, type TestContext } from "./helpers/pgmem";

let t: TestContext;

beforeEach(async () => {
  t = await setupTestDb();
});

afterEach(async () => {
  await teardownTestDb(t.pool);
});

async function expectCode(promise: Promise<unknown>, code: string): Promise<string> {
  try {
    await promise;
  } catch (error) {
    const actual = (error as { code?: string }).code;
    expect(actual).toBe(code);
    return (error as Error).message;
  }
  throw new Error(`expected ${code} but the call succeeded`);
}

type Keyring = { seed: Uint8Array; publicKey: string; secretKey: Uint8Array };

function makeKeyring(): Keyring {
  const { phrase } = generateRecoveryPhrase();
  const seed = seedFromPhrase(phrase);
  const pair = deriveIdentityKeypair(seed);
  return { seed, publicKey: bytesToBase64Url(pair.publicKey), secretKey: pair.secretKey };
}

function enc(key: Uint8Array, purpose: "chat" | "letter" | "memory" | "update" | "gallery" | "media", text: string): string {
  return serializeEnvelope(encryptJson(key, text));
}

function dec(key: Uint8Array, stored: string): string {
  return decryptJson<string>(key, parseEnvelope(stored));
}

async function setupConnectedPair() {
  const a = await insertTestUser(t.pool, { email: "a-pair@example.com", verified: true });
  const b = await insertTestUser(t.pool, { email: "b-pair@example.com", verified: true });
  const c = await insertTestUser(t.pool, { email: "c-stranger@example.com", verified: true });
  const ac = callerForUser({ id: a.id, openId: `test:${a.id}`, email: a.email }).caller;
  const bc = callerForUser({ id: b.id, openId: `test:${b.id}`, email: b.email }).caller;
  const cc = callerForUser({ id: c.id, openId: `test:${c.id}`, email: c.email }).caller;
  const ringA = makeKeyring();
  const ringB = makeKeyring();
  await ac.keys.publish({ publicKey: ringA.publicKey });
  await bc.keys.publish({ publicKey: ringB.publicKey });
  const invite = await ac.connections.createInvite();
  const connection = await bc.connections.acceptInvite({ code: invite.code });
  const keyA = derivePurposeKey(
    deriveConnectionKey(ringA.secretKey, Buffer.from(ringB.publicKey.replace(/-/g, "+").replace(/_/g, "/"), "base64"), connection.id),
    "chat",
  );
  void keyA;
  return { a, b, c, ac, bc, cc, ringA, ringB, connection };
}

function connectionPurposeKey(ring: Keyring, peerPublicB64Url: string, connectionId: string, purpose: "chat" | "letter" | "memory" | "update" | "gallery" | "media"): Uint8Array {
  const padded = peerPublicB64Url.replace(/-/g, "+").replace(/_/g, "/");
  const peerPublic = Buffer.from(padded, "base64");
  return derivePurposeKey(deriveConnectionKey(ring.secretKey, new Uint8Array(peerPublic), connectionId), purpose);
}

describe("messages", () => {
  it("user A cannot let user C read or write the A-B conversation", async () => {
    const { ac, bc, cc, ringA, ringB, connection } = await setupConnectedPair();
    const chatA = connectionPurposeKey(ringA, ringB.publicKey, connection.id, "chat");
    const chatB = connectionPurposeKey(ringB, ringA.publicKey, connection.id, "chat");
    const conv = await ac.conversations.ensurePrivate({ connectionId: connection.id });
    await ac.chat.send({ conversationId: conv.conversationId, body: enc(chatA, "chat", "our secret") });
    const bobList = await bc.chat.list({ conversationId: conv.conversationId });
    expect(bobList).toHaveLength(1);
    expect(dec(chatB, bobList[0]!.body as string)).toBe("our secret");
    await expectCode(cc.chat.list({ conversationId: conv.conversationId }), "FORBIDDEN");
    await expectCode(cc.chat.send({ conversationId: conv.conversationId, body: enc(chatA, "chat", "hi") }), "FORBIDDEN");
    const stored = await t.pool.query("SELECT body FROM messages WHERE conversation_id = $1", [conv.conversationId]);
    const body = stored.rows[0]!.body as string;
    expect(body).not.toContain("our secret");
    expect(JSON.parse(body).v).toBe(1);
  });

  it("rejects plaintext message bodies", async () => {
    const { ac, connection } = await setupConnectedPair();
    const conv = await ac.conversations.ensurePrivate({ connectionId: connection.id });
    await expectCode(ac.chat.send({ conversationId: conv.conversationId, body: "plaintext" }), "BAD_REQUEST");
  });
});

describe("memories", () => {
  it("keeps private memories author-only and shared ones peer-visible", async () => {
    const { ac, bc, cc, ringA, ringB, connection } = await setupConnectedPair();
    const personalA = derivePersonalKey(ringA.seed);
    const memoryShared = connectionPurposeKey(ringA, ringB.publicKey, connection.id, "memory");
    const memorySharedB = connectionPurposeKey(ringB, ringA.publicKey, connection.id, "memory");
    const priv = await ac.memories.create({ title: enc(personalA, "memory", "Private") });
    const shared = await ac.memories.create({ title: enc(memoryShared, "memory", "Shared"), connectionId: connection.id });
    const bobList = await bc.memories.list();
    expect(bobList.items.map((item) => item.id)).toEqual([shared.id]);
    expect(dec(memorySharedB, bobList.items[0]!.title)).toBe("Shared");
    expect((await cc.memories.list()).items).toHaveLength(0);
    await expectCode(bc.memories.update({ id: priv.id, title: enc(memoryShared, "memory", "x") }), "NOT_FOUND");
    await expectCode(cc.memories.remove({ id: shared.id }), "NOT_FOUND");
  });

  it("rejects plaintext memory fields", async () => {
    const { ac } = await setupConnectedPair();
    await expectCode(ac.memories.create({ title: "plaintext" }), "BAD_REQUEST");
  });
});

describe("letters", () => {
  it("delivers letters to the recipient only, as ciphertext", async () => {
    const { a, b, ac, bc, cc, ringA, ringB, connection } = await setupConnectedPair();
    void a;
    const letterA = connectionPurposeKey(ringA, ringB.publicKey, connection.id, "letter");
    const letterB = connectionPurposeKey(ringB, ringA.publicKey, connection.id, "letter");
    await ac.letters.send({ recipientId: b.id, title: enc(letterA, "letter", "Hi"), body: enc(letterA, "letter", "sealed with love") });
    const inbox = await bc.letters.inbox();
    expect(inbox.items).toHaveLength(1);
    expect(dec(letterB, inbox.items[0]!.body)).toBe("sealed with love");
    await expectCode(cc.letters.markOpened({ id: inbox.items[0]!.id }), "NOT_FOUND");
    await expectCode(cc.letters.send({ recipientId: b.id, title: enc(letterA, "letter", "x"), body: enc(letterA, "letter", "y") }), "FORBIDDEN");
    const stored = await t.pool.query("SELECT body FROM letters");
    expect(stored.rows[0]!.body as string).not.toContain("sealed with love");
  });

  it("rejects plaintext letter fields", async () => {
    const { ac, bc } = await setupConnectedPair();
    const peerId = (await ac.connections.list())[0]!.peer!.userId;
    void bc;
    await expectCode(ac.letters.send({ recipientId: peerId, title: "plaintext", body: "plaintext" }), "BAD_REQUEST");
  });
});

describe("gallery", () => {
  it("restricts the shared gallery to connection members", async () => {
    const { a, bc, cc, ringA, ringB, connection } = await setupConnectedPair();
    const galleryKey = connectionPurposeKey(ringA, ringB.publicKey, connection.id, "gallery");
    const caption = enc(galleryKey, "gallery", "sunset");
    const photoId = randomUUID();
    await t.pool.query(
      "INSERT INTO gallery_photos (id, connection_id, uploaded_by, storage_key, caption, mime_type, byte_size, wrapped_dek) VALUES ($1, $2, $3, $4, $5, 'image/jpeg', 11, $6)",
      [photoId, connection.id, a.id, `hami/gallery/${randomUUID()}.jpg`, caption, enc(galleryKey, "gallery", "dek")],
    );
    const bobList = await bc.gallery.list({ connectionId: connection.id });
    expect(bobList.items).toHaveLength(1);
    expect(dec(connectionPurposeKey(ringB, ringA.publicKey, connection.id, "gallery"), bobList.items[0]!.caption as string)).toBe("sunset");
    await expectCode(cc.gallery.list({ connectionId: connection.id }), "FORBIDDEN");
    await expectCode(cc.gallery.remove({ id: photoId }), "FORBIDDEN");
  });
});

describe("invites meant for someone else", () => {
  it("rejects acceptance by already-connected users and stale invites", async () => {
    const d = await insertTestUser(t.pool, { email: "d-invite@example.com", verified: true });
    const e = await insertTestUser(t.pool, { email: "e-invite@example.com", verified: true });
    const f = await insertTestUser(t.pool, { email: "f-invite@example.com", verified: true });
    const dc = callerForUser({ id: d.id, openId: `test:${d.id}`, email: d.email }).caller;
    const ec = callerForUser({ id: e.id, openId: `test:${e.id}`, email: e.email }).caller;
    const fc = callerForUser({ id: f.id, openId: `test:${f.id}`, email: f.email }).caller;
    const stale = await dc.connections.createInvite();
    const erinInvite = await ec.connections.createInvite();
    await dc.connections.acceptInvite({ code: erinInvite.code });
    await expectCode(fc.connections.acceptInvite({ code: stale.code }), "CONFLICT");
  });

  it("rejects used and expired invites", async () => {
    const d = await insertTestUser(t.pool, { email: "d-used@example.com", verified: true });
    const e = await insertTestUser(t.pool, { email: "e-used@example.com", verified: true });
    const dc = callerForUser({ id: d.id, openId: `test:${d.id}`, email: d.email }).caller;
    const ec = callerForUser({ id: e.id, openId: `test:${e.id}`, email: e.email }).caller;
    const fresh = await dc.connections.createInvite();
    await ec.connections.acceptInvite({ code: fresh.code });
    await expectCode(ec.connections.acceptInvite({ code: fresh.code }), "CONFLICT");
    const g = await insertTestUser(t.pool, { email: "g-expire@example.com", verified: true });
    const h = await insertTestUser(t.pool, { email: "h-expire@example.com", verified: true });
    const gc = callerForUser({ id: g.id, openId: `test:${g.id}`, email: g.email }).caller;
    const hc = callerForUser({ id: h.id, openId: `test:${h.id}`, email: h.email }).caller;
    const expiring = await gc.connections.createInvite();
    await t.pool.query("UPDATE connection_invites SET expires_at = now() - interval '1 day' WHERE code = $1", [expiring.code]);
    await expectCode(hc.connections.acceptInvite({ code: expiring.code }), "CONFLICT");
  });
});

describe("profiles, keys, and verification gating", () => {
  it("hides strangers' profiles and public keys", async () => {
    const { a, b, ac, bc, cc, ringA } = await setupConnectedPair();
    void b;
    const peer = await bc.profile.get({ userId: a.id });
    expect(peer?.identityPublicKey).toBe(ringA.publicKey);
    await expectCode(cc.profile.get({ userId: a.id }), "FORBIDDEN");
    await expectCode(cc.keys.get({ userId: a.id }), "FORBIDDEN");
    const self = await ac.keys.get({ userId: a.id });
    expect(self?.identityPublicKey).toBe(ringA.publicKey);
  });

  it("requires a verified email before connecting", async () => {
    const u = await insertTestUser(t.pool, { email: "unverified-gate@example.com", verified: false });
    const uc = callerForUser({ id: u.id, openId: `test:${u.id}`, email: u.email }).caller;
    await expectCode(uc.connections.createInvite(), "FORBIDDEN");
  });

  it("revokes shared access when the connection is removed", async () => {
    const { ac, bc, ringA, ringB, connection } = await setupConnectedPair();
    const chatA = connectionPurposeKey(ringA, ringB.publicKey, connection.id, "chat");
    const conv = await ac.conversations.ensurePrivate({ connectionId: connection.id });
    await ac.chat.send({ conversationId: conv.conversationId, body: enc(chatA, "chat", "hi") });
    await ac.connections.remove({ connectionId: connection.id });
    await expectCode(bc.chat.list({ conversationId: conv.conversationId }), "FORBIDDEN");
    await expectCode(bc.gallery.list({ connectionId: connection.id }), "FORBIDDEN");
  });
});
