import { eq } from "drizzle-orm";
import { z } from "zod";
import { relationships } from "../../drizzle/schema";
import { ciphertextField, ENVELOPE_CT_LIMITS } from "../../shared/crypto.js";
import { dbProcedure, router } from "../_core/trpc";
import { parseCalendarDate, requireConnectionMember } from "../authz";
import { requireDb } from "../db";

export const relationshipsRouter = router({
  get: dbProcedure.input(z.object({ connectionId: z.string().uuid() })).query(async ({ ctx, input }) => {
    const db = await requireDb();
    await requireConnectionMember(db, input.connectionId, ctx.user.id);
    const rows = await db.select().from(relationships).where(eq(relationships.connectionId, input.connectionId)).limit(1);
    return rows[0] ?? null;
  }),

  save: dbProcedure.input(z.object({
    connectionId: z.string().uuid(),
    name: ciphertextField(ENVELOPE_CT_LIMITS.name).nullable().optional(),
    startDate: z.string().trim().min(1).max(32).optional(),
    anniversary: ciphertextField(ENVELOPE_CT_LIMITS.message).nullable().optional(),
    mode: z.enum(["Partner", "Family", "Friends", "Private group"]).optional(),
  })).mutation(async ({ ctx, input }) => {
    const db = await requireDb();
    await requireConnectionMember(db, input.connectionId, ctx.user.id);
    const startDate = input.startDate ? parseCalendarDate(input.startDate) : null;
    await db.insert(relationships)
      .values({
        connectionId: input.connectionId,
        name: input.name ?? null,
        startDate,
        anniversaryCipher: input.anniversary ?? null,
        mode: input.mode ?? "Partner",
      })
      .onConflictDoUpdate({
        target: relationships.connectionId,
        set: {
          name: input.name ?? null,
          startDate,
          anniversaryCipher: input.anniversary ?? null,
          ...(input.mode ? { mode: input.mode } : {}),
        },
      });
    const saved = await db.select().from(relationships).where(eq(relationships.connectionId, input.connectionId)).limit(1);
    if (!saved[0]) throw new Error("Relationship could not be saved");
    return saved[0];
  }),
});
