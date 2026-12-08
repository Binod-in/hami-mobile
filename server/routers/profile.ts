import { eq, or } from "drizzle-orm";
import { z } from "zod";
import { connections, profiles } from "../../drizzle/schema";
import { BadRequestError, ConflictError, NotFoundError } from "../../shared/_core/errors.js";
import { ciphertextField, ENVELOPE_CT_LIMITS } from "../../shared/crypto.js";
import { dbProcedure, mediaProcedure, router } from "../_core/trpc";
import { getPeerSummary, requirePeer } from "../authz";
import { getProfile, isUniqueViolation, requireDb, upsertProfile } from "../db";
import {
  assertMediaKey,
  deleteMediaKeysBestEffort,
  issueMediaUploadUrl,
  MAX_AVATAR_BYTES,
  resolveAvatarUrl,
  verifyUploadedObject,
} from "../storage";

const profileSchema = z.object({
  username: z.string().trim().min(2).max(64).regex(/^[a-zA-Z0-9_]+$/),
  displayName: z.string().trim().min(1).max(120),
  connectionMode: z.enum(["Partner", "Family", "Friends", "Private group"]),
  avatarUrl: z.string().url().max(500).nullable().optional(),
  bio: z.string().trim().max(280).nullable().optional(),
  city: z.string().trim().max(120).nullable().optional(),
  timezone: z.string().trim().max(64).nullable().optional(),
  dateOfBirthPersonal: ciphertextField(ENVELOPE_CT_LIMITS.message).nullable().optional(),
  dateOfBirthConnection: ciphertextField(ENVELOPE_CT_LIMITS.message).nullable().optional(),
});

// IANA timezone shape check only: gating on the server's ICU zone list would
// wrongly reject valid zones the server's ICU version predates (clients
// format with the zone and fall back gracefully when unknown).
const TIMEZONE_PATTERN = /^[A-Za-z_][A-Za-z0-9_+\-]*(\/[A-Za-z0-9_+\-.]+)+$/;

function assertTimezone(timezone: string) {
  if (!TIMEZONE_PATTERN.test(timezone)) throw BadRequestError("Unknown timezone");
}

async function withResolvedAvatar<T extends { avatarUrl: string | null; avatarStorageKey: string | null }>(profile: T) {
  return { ...profile, avatarUrl: await resolveAvatarUrl(profile) };
}

export const profileRouter = router({
  me: dbProcedure.query(async ({ ctx }) => {
    const profile = await getProfile(ctx.user.id);
    return profile ? withResolvedAvatar(profile) : undefined;
  }),

  save: dbProcedure.input(profileSchema).mutation(async ({ ctx, input }) => {
    const timezone = input.timezone?.trim() || null;
    if (timezone) assertTimezone(timezone);
    try {
      const { dateOfBirthPersonal, dateOfBirthConnection, ...rest } = input;
      const saved = await upsertProfile({
        userId: ctx.user.id,
        ...rest,
        bio: input.bio?.trim() || null,
        city: input.city?.trim() || null,
        timezone,
        dobPersonal: dateOfBirthPersonal ?? null,
        dobConnection: dateOfBirthConnection ?? null,
      });
      return saved ? withResolvedAvatar(saved) : saved;
    } catch (error) {
      if (isUniqueViolation(error)) throw ConflictError("That username is already taken");
      throw error;
    }
  }),

  get: dbProcedure.input(z.object({ userId: z.string().uuid() })).query(async ({ ctx, input }) => {
    const db = await requireDb();
    if (input.userId !== ctx.user.id) await requirePeer(db, ctx.user.id, input.userId);
    const peer = await getPeerSummary(db, input.userId);
    if (!peer) return null;
    return { ...peer, avatarUrl: await resolveAvatarUrl(peer) };
  }),

  issueAvatarUploadUrl: mediaProcedure.input(z.object({
    mimeType: z.enum(["image/jpeg", "image/png", "image/webp"]),
    byteSize: z.number().int().positive().max(MAX_AVATAR_BYTES),
  })).mutation(({ input }) => issueMediaUploadUrl({
    purpose: "avatar",
    mimeType: input.mimeType,
    byteSize: input.byteSize,
    maxBytes: MAX_AVATAR_BYTES,
  })),

  setAvatar: mediaProcedure.input(z.object({
    storageKey: z.string().min(1).max(500),
    mimeType: z.enum(["image/jpeg", "image/png", "image/webp"]),
    wrappedDekPersonal: ciphertextField(ENVELOPE_CT_LIMITS.wrappedDek),
    wrappedDekConnection: ciphertextField(ENVELOPE_CT_LIMITS.wrappedDek).nullable().optional(),
  })).mutation(async ({ ctx, input }) => {
    const db = await requireDb();
    const profile = await getProfile(ctx.user.id);
    if (!profile) throw NotFoundError("Create your profile first");
    assertMediaKey(input.storageKey, "avatar");
    await verifyUploadedObject({ key: input.storageKey, maxBytes: MAX_AVATAR_BYTES });
    const previousKey = profile.avatarStorageKey;
    const [updated] = await db.update(profiles)
      .set({
        avatarStorageKey: input.storageKey,
        avatarDekPersonal: input.wrappedDekPersonal,
        avatarDekConnection: input.wrappedDekConnection ?? null,
      })
      .where(eq(profiles.userId, ctx.user.id))
      .returning();
    if (previousKey && previousKey !== input.storageKey) await deleteMediaKeysBestEffort([previousKey]);
    return withResolvedAvatar(updated);
  }),

  rewrapAvatar: dbProcedure.input(z.object({
    wrappedDekConnection: ciphertextField(ENVELOPE_CT_LIMITS.wrappedDek).nullable(),
  })).mutation(async ({ ctx, input }) => {
    const db = await requireDb();
    const profile = await getProfile(ctx.user.id);
    if (!profile?.avatarStorageKey) throw NotFoundError("No avatar to rewrap");
    const myConnections = await db.select({ id: connections.id }).from(connections)
      .where(or(eq(connections.requesterId, ctx.user.id), eq(connections.recipientId, ctx.user.id)))
      .limit(1);
    if (myConnections[0] && !input.wrappedDekConnection) throw BadRequestError("A connection wrap is required while connected");
    if (!myConnections[0] && input.wrappedDekConnection) throw BadRequestError("Clear the connection wrap while solo");
    const [updated] = await db.update(profiles)
      .set({ avatarDekConnection: input.wrappedDekConnection })
      .where(eq(profiles.userId, ctx.user.id))
      .returning();
    return withResolvedAvatar(updated);
  }),
});
