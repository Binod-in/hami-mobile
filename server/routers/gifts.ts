import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { giftCatalog, giftTransactions } from "../../drizzle/schema";
import { ciphertextField, ENVELOPE_CT_LIMITS } from "../../shared/crypto.js";
import { BadRequestError } from "../../shared/_core/errors.js";
import { dbProcedure, router } from "../_core/trpc";
import { cachedPeerSummaries, requirePeer } from "../authz";
import { requireDb } from "../db";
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
  })).mutation(async ({ ctx, input }) => {
    const db = await requireDb();
    await requirePeer(db, ctx.user.id, input.recipientId);
    const gift = await db.select().from(giftCatalog)
      .where(and(eq(giftCatalog.slug, input.giftSlug.trim()), eq(giftCatalog.isActive, true)))
      .limit(1);
    if (!gift[0]) throw BadRequestError("That gift is not available");
    const [created] = await db.insert(giftTransactions)
      .values({
        senderId: ctx.user.id,
        recipientId: input.recipientId,
        giftSlug: gift[0].slug,
        message: input.message ?? null,
      })
      .returning();
    return { ...created, gift: gift[0] };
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
