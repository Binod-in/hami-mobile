import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { serializeEnvelope } from "../shared/crypto";
import { expectCode } from "./helpers/expect";
import { setupConnectedPair, setupTestDb, teardownTestDb, type TestContext } from "./helpers/pgmem";

let t: TestContext;

beforeEach(async () => {
  t = await setupTestDb();
});

afterEach(async () => {
  await teardownTestDb(t.pool);
});

function envelope(): string {
  return serializeEnvelope({ v: 1, nonce: "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA", ct: "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=" });
}

describe("message reactions", () => {
  it("stores one encrypted reaction per user and returns it on list", async () => {
    const { ac, bc, conversationId } = await setupConnectedPair(t.pool);
    const sent = await ac.chat.send({ conversationId, body: envelope() });
    await ac.chat.react({ messageId: sent.id, emoji: envelope() });
    await bc.chat.react({ messageId: sent.id, emoji: envelope() });
    const items = await ac.chat.list({ conversationId });
    const found = items.find((item) => item.id === sent.id);
    expect(found?.reactions).toHaveLength(2);
    const stored = await t.pool.query("SELECT emoji_cipher FROM message_reactions WHERE message_id = $1", [sent.id]);
    expect(stored.rows).toHaveLength(2);
    expect((stored.rows[0] as unknown as { emoji_cipher: string }).emoji_cipher).toContain("\"ct\"");
  });

  it("replaces and removes the caller's own reaction", async () => {
    const { ac, conversationId } = await setupConnectedPair(t.pool);
    const sent = await ac.chat.send({ conversationId, body: envelope() });
    await ac.chat.react({ messageId: sent.id, emoji: envelope() });
    await ac.chat.react({ messageId: sent.id, emoji: envelope() });
    const items = await ac.chat.list({ conversationId });
    expect(items.find((item) => item.id === sent.id)?.reactions).toHaveLength(1);
    await ac.chat.unreact({ messageId: sent.id });
    const after = await ac.chat.list({ conversationId });
    expect(after.find((item) => item.id === sent.id)?.reactions).toHaveLength(0);
  });

  it("rejects reactions from strangers", async () => {
    const { ac, cc, conversationId } = await setupConnectedPair(t.pool);
    const sent = await ac.chat.send({ conversationId, body: envelope() });
    await expectCode(cc.chat.react({ messageId: sent.id, emoji: envelope() }), "FORBIDDEN");
    await expectCode(cc.chat.unreact({ messageId: sent.id }), "FORBIDDEN");
  });
});
