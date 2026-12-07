import { and, desc, eq, gt, isNull, lte } from "drizzle-orm";
import { z } from "zod";
import { letters } from "../../drizzle/schema";
import { ciphertextField, ENVELOPE_CT_LIMITS } from "../../shared/crypto.js";
import { BadRequestError, ForbiddenError, NotFoundError } from "../../shared/_core/errors.js";
import { dbProcedure, router } from "../_core/trpc";
import { cachedPeerSummaries, requirePeer } from "../authz";
import { requireDb } from "../db";
import { beforeCursor, clampLimit, cursorSchema, nextCursorOf } from "../listing";

export const lettersRouter = router({
  inbox: dbProcedure.input(z.object({
    limit: z.number().int().min(1).max(200).optional(),
    before: cursorSchema.optional(),
  }).optional()).query(async ({ ctx, input }) => {
    const db = await requireDb();
    const limit = clampLimit(input?.limit);
    const now = new Date();
    const cursor = beforeCursor(letters.deliverAt, letters.id, input?.before);
    const delivered = and(eq(letters.recipientId, ctx.user.id), lte(letters.deliverAt, now));
    const rows = await db.select().from(letters)
      .where(cursor ? and(delivered, cursor) : delivered)
      .orderBy(desc(letters.deliverAt), desc(letters.id))
      .limit(limit);
    const locked = await db.select({ id: letters.id }).from(letters)
      .where(and(eq(letters.recipientId, ctx.user.id), gt(letters.deliverAt, now)));
    const peerOf = cachedPeerSummaries(db);
    return {
      items: await Promise.all(rows.map(async (row) => ({ ...row, author: row.authorId ? await peerOf(row.authorId) : null }))),
      nextCursor: nextCursorOf(rows, limit),
      lockedCount: locked.length,
    };
  }),

  sent: dbProcedure.input(z.object({
    limit: z.number().int().min(1).max(200).optional(),
    before: cursorSchema.optional(),
  }).optional()).query(async ({ ctx, input }) => {
    const db = await requireDb();
    const limit = clampLimit(input?.limit);
    const cursor = beforeCursor(letters.createdAt, letters.id, input?.before);
    const mine = eq(letters.authorId, ctx.user.id);
    const rows = await db.select().from(letters)
      .where(cursor ? and(mine, cursor) : mine)
      .orderBy(desc(letters.createdAt), desc(letters.id))
      .limit(limit);
    const peerOf = cachedPeerSummaries(db);
    return {
      items: await Promise.all(rows.map(async (row) => ({ ...row, recipient: await peerOf(row.recipientId) }))),
      nextCursor: nextCursorOf(rows, limit),
    };
  }),

  send: dbProcedure.input(z.object({
    recipientId: z.string().uuid(),
    title: ciphertextField(ENVELOPE_CT_LIMITS.title),
    body: ciphertextField(ENVELOPE_CT_LIMITS.letterBody),
    deliverAt: z.date().optional(),
  })).mutation(async ({ ctx, input }) => {
    const db = await requireDb();
    await requirePeer(db, ctx.user.id, input.recipientId);
    const deliverAt = input.deliverAt ?? new Date();
    if (deliverAt.getTime() < Date.now() - 60_000) throw BadRequestError("Delivery time must be in the future");
    const [created] = await db.insert(letters)
      .values({ authorId: ctx.user.id, recipientId: input.recipientId, title: input.title, body: input.body, deliverAt })
      .returning();
    return created;
  }),

  markOpened: dbProcedure.input(z.object({ id: z.string().uuid() })).mutation(async ({ ctx, input }) => {
    const db = await requireDb();
    const found = await db.select().from(letters)
      .where(and(eq(letters.id, input.id), eq(letters.recipientId, ctx.user.id)))
      .limit(1);
    if (!found[0]) throw NotFoundError("Letter not found");
    if (found[0].deliverAt.getTime() > Date.now()) throw ForbiddenError("That letter has not been delivered yet");
    if (found[0].openedAt) return found[0];
    const [updated] = await db.update(letters)
      .set({ openedAt: new Date() })
      .where(and(eq(letters.id, input.id), isNull(letters.openedAt)))
      .returning();
    return updated ?? found[0];
  }),
});
