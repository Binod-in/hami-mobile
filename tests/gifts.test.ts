import { beforeEach, describe, expect, it } from "vitest";

import { serializeEnvelope } from "../shared/crypto";
import { expectCode } from "./helpers/expect";
import { callerForUser, insertTestUser, setupConnectedPair, setupTestDb, teardownTestDb, type TestContext } from "./helpers/pgmem";

let t: TestContext;

beforeEach(async () => {
  t = await setupTestDb();
});

function envelope(): string {
  return serializeEnvelope({ v: 1, nonce: "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA", ct: "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=" });
}

describe("virtual gifts require a connection", () => {
  it("rejects gift sends from a solo account", async () => {
    const solo = await insertTestUser(t.pool, { email: "solo-gift@example.com", verified: true });
    const stranger = await insertTestUser(t.pool, { email: "gift-target@example.com", verified: true });
    const sc = callerForUser({ id: solo.id, openId: `test:${solo.id}`, email: solo.email }).caller;
    await expectCode(
      sc.gifts.send({ recipientId: stranger.id, giftSlug: "rose", quantity: 2 }),
      "FORBIDDEN",
    );
    const rows = await t.pool.query("SELECT COUNT(*)::int AS n FROM gift_transactions");
    expect((rows.rows[0] as unknown as { n: number }).n).toBe(0);
  });

  it("records quantity, chat event, and Today update for connected partners", async () => {
    const { a, b, ac, bc, connection } = await setupConnectedPair(t.pool);
    const sent = await ac.gifts.send({
      recipientId: b.id,
      giftSlug: "rose",
      quantity: 3,
      eventBody: envelope(),
      updateTitle: envelope(),
      updateBody: envelope(),
      updateMood: envelope(),
    });
    expect(sent.count).toBe(3);
    expect(sent.gift.slug).toBe("rose");

    const inbox = await bc.gifts.list({ box: "inbox" });
    expect(inbox.items).toHaveLength(3);
    expect(inbox.items[0]?.peer).toBeTruthy();

    const thread = await bc.chat.list({ conversationId: sent.conversationId });
    const events = thread.filter((message) => message.kind === "event");
    expect(events).toHaveLength(1);

    const today = await bc.updates.list({});
    expect(today.items.some((item) => item.connectionId === connection.id && item.authorId === a.id)).toBe(true);

    const sentBox = await ac.gifts.list({ box: "sent" });
    expect(sentBox.items).toHaveLength(3);
  });

  it("rejects unknown gifts and strangers", async () => {
    const { b, ac, cc } = await setupConnectedPair(t.pool);
    await expectCode(ac.gifts.send({ recipientId: b.id, giftSlug: "dragon" }), "BAD_REQUEST");
    await expectCode(cc.gifts.send({ recipientId: b.id, giftSlug: "rose" }), "FORBIDDEN");
  });
});
