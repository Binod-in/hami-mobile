import { and, desc, eq, inArray, or } from "drizzle-orm";
import { z } from "zod";
import { dailyUpdates } from "../../drizzle/schema";
import { ciphertextField, ENVELOPE_CT_LIMITS } from "../../shared/crypto.js";
import { NotFoundError } from "../../shared/_core/errors.js";
import { dbProcedure, router } from "../_core/trpc";
import { cachedPeerSummaries, myConnectionIds, requireConnectionMember } from "../authz";
import { requireDb } from "../db";
import { beforeCursor, clampLimit, cursorSchema, nextCursorOf } from "../listing";

export const updatesRouter = router({
  list: dbProcedure.input(z.object({
    connectionId: z.string().uuid().optional(),
    limit: z.number().int().min(1).max(200).optional(),
    before: cursorSchema.optional(),
  }).optional()).query(async ({ ctx, input }) => {
    const db = await requireDb();
    const limit = clampLimit(input?.limit);
    const cursor = beforeCursor(dailyUpdates.occurredAt, dailyUpdates.id, input?.before);
    if (input?.connectionId) {
      await requireConnectionMember(db, input.connectionId, ctx.user.id);
      const rows = await db.select().from(dailyUpdates)
        .where(cursor
          ? and(eq(dailyUpdates.connectionId, input.connectionId), cursor)
          : eq(dailyUpdates.connectionId, input.connectionId))
        .orderBy(desc(dailyUpdates.occurredAt), desc(dailyUpdates.id))
        .limit(limit);
      return { items: await withAuthors(db, rows), nextCursor: nextCursorOf(rows, limit) };
    }
    const connectionIds = await myConnectionIds(db, ctx.user.id);
    const visibility = connectionIds.length > 0
      ? or(eq(dailyUpdates.authorId, ctx.user.id), inArray(dailyUpdates.connectionId, connectionIds))
      : eq(dailyUpdates.authorId, ctx.user.id);
    const rows = await db.select().from(dailyUpdates)
      .where(cursor ? and(visibility, cursor) : visibility)
      .orderBy(desc(dailyUpdates.occurredAt), desc(dailyUpdates.id))
      .limit(limit);
    return { items: await withAuthors(db, rows), nextCursor: nextCursorOf(rows, limit) };
  }),

  create: dbProcedure.input(z.object({
    title: ciphertextField(ENVELOPE_CT_LIMITS.title),
    body: ciphertextField(ENVELOPE_CT_LIMITS.body).nullable().optional(),
    moodLabel: ciphertextField(ENVELOPE_CT_LIMITS.mood).nullable().optional(),
    occurredAt: z.date().optional(),
    connectionId: z.string().uuid().nullable().optional(),
  })).mutation(async ({ ctx, input }) => {
    const db = await requireDb();
    if (input.connectionId) await requireConnectionMember(db, input.connectionId, ctx.user.id);
    const [created] = await db.insert(dailyUpdates)
      .values({
        authorId: ctx.user.id,
        connectionId: input.connectionId ?? null,
        title: input.title,
        body: input.body ?? null,
        moodLabel: input.moodLabel ?? null,
        occurredAt: input.occurredAt ?? new Date(),
      })
      .returning();
    return created;
  }),

  update: dbProcedure.input(z.object({
    id: z.string().uuid(),
    title: ciphertextField(ENVELOPE_CT_LIMITS.title).optional(),
    body: ciphertextField(ENVELOPE_CT_LIMITS.body).nullable().optional(),
    moodLabel: ciphertextField(ENVELOPE_CT_LIMITS.mood).nullable().optional(),
    connectionId: z.string().uuid().nullable().optional(),
  })).mutation(async ({ ctx, input }) => {
    const db = await requireDb();
    const found = await db.select().from(dailyUpdates)
      .where(and(eq(dailyUpdates.id, input.id), eq(dailyUpdates.authorId, ctx.user.id)))
      .limit(1);
    if (!found[0]) throw NotFoundError("Update not found");
    if (input.connectionId) await requireConnectionMember(db, input.connectionId, ctx.user.id);
    const [updated] = await db.update(dailyUpdates)
      .set({
        ...(input.title !== undefined ? { title: input.title } : {}),
        ...(input.body !== undefined ? { body: input.body ?? null } : {}),
        ...(input.moodLabel !== undefined ? { moodLabel: input.moodLabel ?? null } : {}),
        ...(input.connectionId !== undefined ? { connectionId: input.connectionId } : {}),
      })
      .where(eq(dailyUpdates.id, input.id))
      .returning();
    return updated;
  }),

  remove: dbProcedure.input(z.object({ id: z.string().uuid() })).mutation(async ({ ctx, input }) => {
    const db = await requireDb();
    const deleted = await db.delete(dailyUpdates)
      .where(and(eq(dailyUpdates.id, input.id), eq(dailyUpdates.authorId, ctx.user.id)))
      .returning({ id: dailyUpdates.id });
    if (!deleted[0]) throw NotFoundError("Update not found");
    return { success: true } as const;
  }),
});

async function withAuthors(db: Awaited<ReturnType<typeof requireDb>>, rows: Array<typeof dailyUpdates.$inferSelect>) {
  const peerOf = cachedPeerSummaries(db);
  return Promise.all(rows.map(async (row) => ({ ...row, author: await peerOf(row.authorId) })));
}
