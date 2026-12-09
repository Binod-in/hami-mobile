import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { ENV } from "../server/_core/env";
import { serializeEnvelope } from "../shared/crypto";
import { expectCode } from "./helpers/expect";
import { callerForUser, insertTestUser, setupTestDb, teardownTestDb, type TestContext } from "./helpers/pgmem";

let t: TestContext;

const REAL_S3 = {
  endpoint: ENV.s3Endpoint,
  bucket: ENV.s3Bucket,
  accessKeyId: ENV.s3AccessKeyId,
  secretAccessKey: ENV.s3SecretAccessKey,
};

beforeEach(async () => {
  t = await setupTestDb();
  // Fake storage config so presigning stays offline (no network touched).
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

describe("memory media attachments", () => {
  it("issues upload urls for photos and videos on a personal memory", async () => {
    const user = await insertTestUser(t.pool, { email: "memory-media@example.com", verified: true });
    const c = callerForUser({ id: user.id, openId: `test:${user.id}`, email: user.email }).caller;
    const created = await c.memories.create({ title: envelope(), memoryDate: "2026-05-17" });
    const photo = await c.memories.issuePhotoUploadUrl({ memoryId: created.id, mimeType: "image/jpeg", byteSize: 5000 });
    expect(photo.key).toContain("hami/memory/");
    const video = await c.memories.issuePhotoUploadUrl({ memoryId: created.id, mimeType: "video/mp4", byteSize: 5_000_000 });
    expect(video.key).toContain("hami/memory/");
  });

  it("rejects oversized videos and unsupported types before issuing urls", async () => {
    const user = await insertTestUser(t.pool, { email: "memory-limits@example.com", verified: true });
    const c = callerForUser({ id: user.id, openId: `test:${user.id}`, email: user.email }).caller;
    const created = await c.memories.create({ title: envelope() });
    await expectCode(
      c.memories.issuePhotoUploadUrl({ memoryId: created.id, mimeType: "video/mp4", byteSize: 100_000_001 }),
      "BAD_REQUEST",
    );
    await expectCode(
      c.memories.issuePhotoUploadUrl({ memoryId: created.id, mimeType: "video/avi" as "video/mp4", byteSize: 100 }),
      "BAD_REQUEST",
    );
  });

  it("refuses upload urls for memories owned by someone else", async () => {
    const owner = await insertTestUser(t.pool, { email: "memory-owner@example.com", verified: true });
    const stranger = await insertTestUser(t.pool, { email: "memory-stranger@example.com", verified: true });
    const oc = callerForUser({ id: owner.id, openId: `test:${owner.id}`, email: owner.email }).caller;
    const sc = callerForUser({ id: stranger.id, openId: `test:${stranger.id}`, email: stranger.email }).caller;
    const created = await oc.memories.create({ title: envelope() });
    await expectCode(
      sc.memories.issuePhotoUploadUrl({ memoryId: created.id, mimeType: "image/jpeg", byteSize: 100 }),
      "NOT_FOUND",
    );
  });
});
