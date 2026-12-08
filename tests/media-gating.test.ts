import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { ENV } from "../server/_core/env";
import { serializeEnvelope } from "../shared/crypto";
import { expectCode } from "./helpers/expect";
import { callerForUser, insertTestUser, setupConnectedPair, setupTestDb, teardownTestDb, type TestContext } from "./helpers/pgmem";

let t: TestContext;

const REAL_S3 = {
  endpoint: ENV.s3Endpoint,
  bucket: ENV.s3Bucket,
  accessKeyId: ENV.s3AccessKeyId,
  secretAccessKey: ENV.s3SecretAccessKey,
};

beforeEach(async () => {
  t = await setupTestDb();
  // Fake storage config so mediaProcedure reaches the connection gate. The
  // gate throws before any upload, so no network is ever touched.
  ENV.s3Endpoint = "http://storage.test";
  ENV.s3Bucket = "test-bucket";
  ENV.s3AccessKeyId = "test-key";
  ENV.s3SecretAccessKey = "test-secret";
});

afterEach(async () => {
  ENV.s3Endpoint = REAL_S3.endpoint;
  ENV.s3Bucket = REAL_S3.bucket;
  ENV.s3AccessKeyId = REAL_S3.accessKeyId;
  ENV.s3SecretAccessKey = REAL_S3.secretAccessKey;
  await teardownTestDb(t.pool);
});

function envelope(): string {
  return serializeEnvelope({ v: 1, nonce: "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA", ct: "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=" });
}

const tinyPngBase64 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

describe("media requires an accepted connection", () => {
  it("rejects chat photo sends from a solo account", async () => {
    const solo = await insertTestUser(t.pool, { email: "solo-media@example.com", verified: true });
    const sc = callerForUser({ id: solo.id, openId: `test:${solo.id}`, email: solo.email }).caller;
    const personal = await sc.conversations.ensurePersonal();
    await expectCode(
      sc.chat.sendImage({
        conversationId: personal.conversationId,
        base64: tinyPngBase64,
        mimeType: "image/png",
        byteSize: 70,
        wrappedDek: envelope(),
        width: 1,
        height: 1,
      }),
      "FORBIDDEN",
    );
    await expectCode(sc.chat.issueMediaUploadUrl({ conversationId: personal.conversationId, mimeType: "image/png", byteSize: 70 }), "FORBIDDEN");
    await expectCode(
      sc.chat.attachMedia({ conversationId: personal.conversationId, storageKey: "bogus", mimeType: "image/png", wrappedDek: envelope() }),
      "FORBIDDEN",
    );
    await expectCode(
      sc.chat.attachMedia({ conversationId: personal.conversationId, storageKey: "bogus", mimeType: "video/mp4", wrappedDek: envelope() }),
      "FORBIDDEN",
    );
    await expectCode(
      sc.chat.attachMedia({
        conversationId: personal.conversationId,
        storageKey: "bogus",
        mimeType: "audio/mpeg",
        wrappedDek: envelope(),
        durationMs: 4000,
      }),
      "FORBIDDEN",
    );
    const messages = await t.pool.query("SELECT COUNT(*)::int AS n FROM messages");
    expect((messages.rows[0] as unknown as { n: number }).n).toBe(0);
  });

  it("still allows solo text notes to self", async () => {
    const solo = await insertTestUser(t.pool, { email: "solo-text@example.com", verified: true });
    const sc = callerForUser({ id: solo.id, openId: `test:${solo.id}`, email: solo.email }).caller;
    const personal = await sc.conversations.ensurePersonal();
    const sent = await sc.chat.send({ conversationId: personal.conversationId, body: envelope() });
    expect(sent.conversationId).toBe(personal.conversationId);
  });

  it("rejects gallery writes without a connection", async () => {
    const solo = await insertTestUser(t.pool, { email: "solo-gallery@example.com", verified: true });
    const sc = callerForUser({ id: solo.id, openId: `test:${solo.id}`, email: solo.email }).caller;
    const stranger = await insertTestUser(t.pool, { email: "gallery-stranger@example.com", verified: true });
    const xc = callerForUser({ id: stranger.id, openId: `test:${stranger.id}`, email: stranger.email }).caller;
    const { connection } = await setupConnectedPair(t.pool);
    await expectCode(
      sc.gallery.attach({ connectionId: connection.id, storageKey: "bogus", mimeType: "image/jpeg", wrappedDek: envelope() }),
      "FORBIDDEN",
    );
    await expectCode(sc.gallery.issueUploadUrl({ connectionId: connection.id, mimeType: "image/jpeg", byteSize: 70 }), "FORBIDDEN");
    await expectCode(xc.gallery.list({ connectionId: connection.id }), "FORBIDDEN");
  });

  it("rejects media from strangers on a couple conversation", async () => {
    const { conversationId, cc } = await setupConnectedPair(t.pool);
    await expectCode(
      cc.chat.sendImage({
        conversationId,
        base64: tinyPngBase64,
        mimeType: "image/png",
        byteSize: 70,
        wrappedDek: envelope(),
      }),
      "FORBIDDEN",
    );
  });

  it("rejects oversized uploads per media class before issuing URLs", async () => {
    const { ac, conversationId } = await setupConnectedPair(t.pool);
    await expectCode(
      ac.chat.issueMediaUploadUrl({ conversationId, mimeType: "image/jpeg", byteSize: 10_000_001 }),
      "BAD_REQUEST",
    );
    await expectCode(
      ac.chat.issueMediaUploadUrl({ conversationId, mimeType: "audio/mpeg", byteSize: 25_000_001 }),
      "BAD_REQUEST",
    );
  });

  it("rejects unsupported media types before touching storage", async () => {
    const { ac, conversationId } = await setupConnectedPair(t.pool);
    await expectCode(
      ac.chat.attachMedia({ conversationId, storageKey: "bogus", mimeType: "video/avi" as "video/mp4", wrappedDek: envelope() }),
      "BAD_REQUEST",
    );
    await expectCode(
      ac.gallery.attach({ connectionId: (await ac.connections.list())[0]!.id, storageKey: "bogus", mimeType: "application/pdf" as "image/jpeg", wrappedDek: envelope() }),
      "BAD_REQUEST",
    );
  });
});
