import { and, asc, eq, inArray, ne } from "drizzle-orm";
import { z } from "zod";
import { importantDates, relationships } from "../../drizzle/schema";
import { ciphertextField, ENVELOPE_CT_LIMITS } from "../../shared/crypto.js";
import { NotFoundError } from "../../shared/_core/errors.js";
import { dbProcedure, router } from "../_core/trpc";
import { myConnectionIds, parseCalendarDate, requireRelationshipOfMember } from "../authz";
import { requireDb } from "../db";

const dateKind = z.enum(["anniversary", "birthday", "custom"]);

export const datesRouter = router({
  list: dbProcedure.input(z.object({ relationshipId: z.string().uuid().optional() }).optional()).query(async ({ ctx, input }) => {
    const db = await requireDb();
    if (input?.relationshipId) {
      await requireRelationshipOfMember(db, input.relationshipId, ctx.user.id);
      return db.select().from(importantDates)
        .where(and(eq(importantDates.ownerId, ctx.user.id), eq(importantDates.relationshipId, input.relationshipId)))
        .orderBy(asc(importantDates.eventDate));
    }
    const mine = await db.select().from(importantDates)
      .where(eq(importantDates.ownerId, ctx.user.id))
      .orderBy(asc(importantDates.eventDate));
    const connectionIds = await myConnectionIds(db, ctx.user.id);
    if (connectionIds.length === 0) return mine;
    const shared = await db.select({
      id: importantDates.id,
      ownerId: importantDates.ownerId,
      relationshipId: importantDates.relationshipId,
      title: importantDates.title,
      eventDate: importantDates.eventDate,
      kind: importantDates.kind,
      recurring: importantDates.recurring,
      createdAt: importantDates.createdAt,
    }).from(importantDates)
      .innerJoin(relationships, eq(relationships.id, importantDates.relationshipId))
      .where(and(inArray(relationships.connectionId, connectionIds), ne(importantDates.ownerId, ctx.user.id)))
      .orderBy(asc(importantDates.eventDate));
    return [...mine, ...shared].sort((a, b) => a.eventDate.getTime() - b.eventDate.getTime());
  }),

  create: dbProcedure.input(z.object({
    title: ciphertextField(ENVELOPE_CT_LIMITS.title),
    eventDate: z.string().trim().min(1).max(32),
    kind: dateKind.optional(),
    recurring: z.boolean().optional(),
    relationshipId: z.string().uuid().nullable().optional(),
  })).mutation(async ({ ctx, input }) => {
    const db = await requireDb();
    if (input.relationshipId) await requireRelationshipOfMember(db, input.relationshipId, ctx.user.id);
    const [created] = await db.insert(importantDates)
      .values({
        ownerId: ctx.user.id,
        relationshipId: input.relationshipId ?? null,
        title: input.title,
        eventDate: parseCalendarDate(input.eventDate),
        kind: input.kind ?? "custom",
        recurring: input.recurring ?? true,
      })
      .returning();
    return created;
  }),

  update: dbProcedure.input(z.object({
    id: z.string().uuid(),
    title: ciphertextField(ENVELOPE_CT_LIMITS.title).optional(),
    eventDate: z.string().trim().min(1).max(32).optional(),
    kind: dateKind.optional(),
    recurring: z.boolean().optional(),
  })).mutation(async ({ ctx, input }) => {
    const db = await requireDb();
    const found = await db.select().from(importantDates)
      .where(and(eq(importantDates.id, input.id), eq(importantDates.ownerId, ctx.user.id)))
      .limit(1);
    if (!found[0]) throw NotFoundError("Important date not found");
    const [updated] = await db.update(importantDates)
      .set({
        ...(input.title !== undefined ? { title: input.title } : {}),
        ...(input.eventDate !== undefined ? { eventDate: parseCalendarDate(input.eventDate) } : {}),
        ...(input.kind !== undefined ? { kind: input.kind } : {}),
        ...(input.recurring !== undefined ? { recurring: input.recurring } : {}),
      })
      .where(eq(importantDates.id, input.id))
      .returning();
    return updated;
  }),

  remove: dbProcedure.input(z.object({ id: z.string().uuid() })).mutation(async ({ ctx, input }) => {
    const db = await requireDb();
    const deleted = await db.delete(importantDates)
      .where(and(eq(importantDates.id, input.id), eq(importantDates.ownerId, ctx.user.id)))
      .returning({ id: importantDates.id });
    if (!deleted[0]) throw NotFoundError("Important date not found");
    return { success: true } as const;
  }),
});
