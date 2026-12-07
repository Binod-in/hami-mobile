import { eq } from "drizzle-orm";
import { z } from "zod";
import { userKeys } from "../../drizzle/schema";
import { dbProcedure, router } from "../_core/trpc";
import { requirePeer } from "../authz";
import { requireDb } from "../db";

const publicKeySchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/, "Invalid public key");

export const keysRouter = router({
  publish: dbProcedure.input(z.object({ publicKey: publicKeySchema })).mutation(async ({ ctx, input }) => {
    const db = await requireDb();
    await db.insert(userKeys)
      .values({ userId: ctx.user.id, identityPublicKey: input.publicKey })
      .onConflictDoUpdate({ target: userKeys.userId, set: { identityPublicKey: input.publicKey } });
    return { success: true } as const;
  }),

  get: dbProcedure.input(z.object({ userId: z.string().uuid() })).query(async ({ ctx, input }) => {
    const db = await requireDb();
    if (input.userId !== ctx.user.id) await requirePeer(db, ctx.user.id, input.userId);
    const rows = await db.select().from(userKeys).where(eq(userKeys.userId, input.userId)).limit(1);
    return rows[0] ? { identityPublicKey: rows[0].identityPublicKey } : null;
  }),
});
