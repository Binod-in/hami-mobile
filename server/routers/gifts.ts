import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { conversationMembers, conversations, dailyUpdates, giftCatalog, giftTransactions } from "../../drizzle/schema";
import { ciphertextField, ENVELOPE_CT_LIMITS } from "../../shared/crypto.js";
import { BadRequestError } from "../../shared/_core/errors.js";
import { dbProcedure, router } from "../_core/trpc";
import { cachedPeerSummaries, requirePeer } from "../authz";
import { createTextMessage, requireDb } from "../db";
import { publishMessage } from "../realtime";
import { beforeCursor, clampLimit, cursorSchema, nextCursorOf } from "../listing";

export const giftsRouter = router({
  catalog: dbProcedure.query(async () => {
    const db = await requireDb();
    return db.select().from(giftCatalog).where(eq(giftCatalog.isActive, true)).orderBy(giftCatalog.name);
  }),

  send: dbProcedure.input(z.object({
    recipientId: z.string().uuid(),
    giftSlug: z.string().trim().min(1).max(64),
    message: ciphertextField(ENVELOPE_CT_LIMITS.message).nullable().optional(),
    quantity: z.number().int().min(1).max(10).optional(),
    eventBody: ciphertextField(ENVELOPE_CT_LIMITS.chatBody).nullable().optional(),
    updateTitle: ciphertextField(ENVELOPE_CT_LIMITS.title).nullable().optional(),
    updateBody: ciphertextField(ENVELOPE_CT_LIMITS.body).nullable().optional(),
    updateMood: ciphertextField(ENVELOPE_CT_LIMITS.mood).nullable().optional(),
  })).mutation(async ({ ctx, input }) => {
    const db = await requireDb();
    const { connection } = await requirePeer(db, ctx.user.id, input.recipientId);
    const gift = await db.select().from(giftCatalog)
      .where(and(eq(giftCatalog.slug, input.giftSlug.trim()), eq(giftCatalog.isActive, true)))
      .limit(1);
    if (!gift[0]) throw BadRequestError("That gift is not available");
    const count = input.quantity ?? 1;
    const rows = await db.insert(giftTransactions)
      .values(Array.from({ length: count }, () => ({
        senderId: ctx.user.id,
        recipientId: input.recipientId,
        giftSlug: gift[0].slug,
        message: input.message ?? null,
      })))
      .returning();
    // Visible record for both partners: a chat-thread event plus a shared
    // Today update. Bodies arrive as client-encrypted ciphertext (E2EE).
    const findConversation = () => db.select({ id: conversations.id })
      .from(conversations)
      .where(eq(conversations.connectionId, connection.id))
      .limit(1);
    let existing = await findConversation();
    if (!existing[0]) {
      await db.insert(conversations)
        .values({ connectionId: connection.id, kind: "private", createdBy: ctx.user.id })
        .onConflictDoNothing({ target: conversations.connectionId });
      existing = await findConversation();
    }
    const conversationId = existing[0]?.id;
    if (!conversationId) throw new Error("Conversation could not be created");
    for (const userId of [connection.requesterId, connection.recipientId]) {
      await db.insert(conversationMembers).values({ conversationId, userId }).onConflictDoNothing();
    }
    if (input.eventBody) {
      const event = await createTextMessage(ctx.user.id, input.eventBody, conversationId, "event");
      publishMessage(conversationId, { ...event, attachment: null });
    }
    if (input.updateTitle) {
      await db.insert(dailyUpdates).values({
        authorId: ctx.user.id,
        connectionId: connection.id,
        title: input.updateTitle,
        body: input.updateBody ?? null,
        moodLabel: input.updateMood ?? null,
      });
    }
    return { count: rows.length, gift: gift[0], conversationId, transactions: rows };
  }),

  list: dbProcedure.input(z.object({
    box: z.enum(["inbox", "sent"]),
    limit: z.number().int().min(1).max(200).optional(),
    before: cursorSchema.optional(),
  })).query(async ({ ctx, input }) => {
    const db = await requireDb();
    const limit = clampLimit(input.limit);
    const cursor = beforeCursor(giftTransactions.createdAt, giftTransactions.id, input.before);
    const owner = input.box === "inbox"
      ? eq(giftTransactions.recipientId, ctx.user.id)
      : eq(giftTransactions.senderId, ctx.user.id);
    const rows = await db.select({
      transaction: giftTransactions,
      gift: giftCatalog,
    }).from(giftTransactions)
      .innerJoin(giftCatalog, eq(giftCatalog.slug, giftTransactions.giftSlug))
      .where(cursor ? and(owner, cursor) : owner)
      .orderBy(desc(giftTransactions.createdAt), desc(giftTransactions.id))
      .limit(limit);
    const peerOf = cachedPeerSummaries(db);
    return {
      items: await Promise.all(rows.map(async (row) => {
        const peerId = input.box === "inbox" ? row.transaction.senderId : row.transaction.recipientId;
        return {
          ...row.transaction,
          gift: row.gift,
          peer: peerId ? await peerOf(peerId) : null,
        };
      })),
      nextCursor: nextCursorOf(rows.map((row) => row.transaction), limit),
    };
  }),
});
