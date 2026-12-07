import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { __clearRealtime } from "../server/realtime";
import { serializeEnvelope } from "../shared/crypto";
import { setupConnectedPair, setupTestDb, teardownTestDb, type TestContext } from "./helpers/pgmem";

let t: TestContext;

beforeEach(async () => {
  t = await setupTestDb();
});

afterEach(async () => {
  __clearRealtime();
  await teardownTestDb(t.pool);
});

function envelope(text: string): string {
  void text;
  return serializeEnvelope({ v: 1, nonce: "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA", ct: "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=" });
}

function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(message)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

async function firstEvent<T>(subscribe: () => Promise<AsyncIterable<T>>): Promise<T> {
  const iterable = await subscribe();
  for await (const data of iterable) {
    return data;
  }
  throw new Error("Subscription ended without data");
}

describe("chat.onMessage", () => {
  it("delivers new messages to conversation members in real time", async () => {
    const { ac, bc, conversationId } = await setupConnectedPair(t.pool);
    const received = firstEvent(() => bc.chat.onMessage({ conversationId }));
    await ac.chat.send({ conversationId, body: envelope("hello live") });
    const message = (await withTimeout(received, 3000, "no live message arrived")) as { id: string; body: string };
    expect(message.body).toBe(envelope("hello live"));
    const listed = await bc.chat.list({ conversationId });
    expect(listed.map((row) => row.id)).toContain(message.id);
  });

  it("rejects subscriptions from non-members", async () => {
    const { cc, conversationId } = await setupConnectedPair(t.pool);
    try {
      await withTimeout(firstEvent(() => cc.chat.onMessage({ conversationId })), 3000, "expected FORBIDDEN");
    } catch (error) {
      expect((error as { code?: string }).code).toBe("FORBIDDEN");
      return;
    }
    throw new Error("expected FORBIDDEN but the subscription delivered");
  });

  it("isolates conversations from each other", async () => {
    const { ac, bc, conversationId } = await setupConnectedPair(t.pool);
    const personal = await ac.conversations.ensurePersonal();
    const received: unknown[] = [];
    const iterable = await bc.chat.onMessage({ conversationId });
    const consumer = (async () => {
      for await (const data of iterable) {
        received.push(data);
      }
    })();
    await ac.chat.send({ body: envelope("personal note") });
    await new Promise((resolve) => setTimeout(resolve, 250));
    expect(received).toHaveLength(0);
    expect(personal.conversationId).not.toBe(conversationId);
    void consumer;
  });
});

describe("chat.onRead", () => {
  it("delivers read receipts to members", async () => {
    const { ac, b, bc, conversationId } = await setupConnectedPair(t.pool);
    const received = firstEvent(() => ac.chat.onRead({ conversationId }));
    await bc.chat.markRead({ conversationId });
    const event = (await withTimeout(received, 3000, "no read receipt arrived")) as { userId: string; lastReadAt: Date };
    expect(event.userId).toBe(b.id);
    expect(event.lastReadAt).toBeInstanceOf(Date);
  });

  it("rejects subscriptions from non-members", async () => {
    const { cc, conversationId } = await setupConnectedPair(t.pool);
    try {
      await withTimeout(firstEvent(() => cc.chat.onRead({ conversationId })), 3000, "expected FORBIDDEN");
    } catch (error) {
      expect((error as { code?: string }).code).toBe("FORBIDDEN");
      return;
    }
    throw new Error("expected FORBIDDEN but the subscription delivered");
  });
});
