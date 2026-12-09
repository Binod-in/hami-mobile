import { and, desc, eq, inArray, or } from "drizzle-orm";
import { z } from "zod";
import { memories, memoryAttachments } from "../../drizzle/schema";
import { ciphertextField, ENVELOPE_CT_LIMITS } from "../../shared/crypto.js";
import { ConflictError, NotFoundError } from "../../shared/_core/errors.js";
import { dbProcedure, mediaProcedure, router } from "../_core/trpc";
import { cachedPeerSummaries, myConnectionIds, parseCalendarDate, requireConnectionMember } from "../authz";
import { isUniqueViolation, requireDb } from "../db";
import { beforeCursor, clampLimit, cursorSchema, nextCursorOf } from "../listing";
import {
  ALLOWED_IMAGE_MIME_TYPES,
  ALLOWED_VIDEO_MIME_TYPES,
  assertMediaKey,
  deleteMediaKeysBestEffort,
  issueMediaUploadUrl,
  MAX_CHAT_IMAGE_BYTES,
  MAX_VIDEO_BYTES,
  verifyUploadedObject,
  withDownloadUrls,
} from "../storage";

const MEMORY_MEDIA_MIME_TYPES = [...ALLOWED_IMAGE_MIME_TYPES, ...ALLOWED_VIDEO_MIME_TYPES] as const;

const memoryDateInput = z.string().trim().min(1).max(32).nullable().optional();

export const memoriesRouter = router({
  list: dbProcedure.input(z.object({
    connectionId: z.string().uuid().optional(),
    limit: z.number().int().min(1).max(200).optional(),
    before: cursorSchema.optional(),
  }).optional()).query(async ({ ctx, input }) => {
    const db = await requireDb();
    const limit = clampLimit(input?.limit);
    const cursor = beforeCursor(memories.createdAt, memories.id, input?.before);
    if (input?.connectionId) {
      await requireConnectionMember(db, input.connectionId, ctx.user.id);
      const rows = await db.select().from(memories)
        .where(cursor
          ? and(eq(memories.connectionId, input.connectionId), cursor)
          : eq(memories.connectionId, input.connectionId))
        .orderBy(desc(memories.createdAt), desc(memories.id))
        .limit(limit);
      return { items: await withAuthorsAndPhotos(db, rows), nextCursor: nextCursorOf(rows, limit) };
    }
    const connectionIds = await myConnectionIds(db, ctx.user.id);
    const visibility = connectionIds.length > 0
      ? or(eq(memories.authorId, ctx.user.id), inArray(memories.connectionId, connectionIds))
      : eq(memories.authorId, ctx.user.id);
    const rows = await db.select().from(memories)
      .where(cursor ? and(visibility, cursor) : visibility)
      .orderBy(desc(memories.createdAt), desc(memories.id))
      .limit(limit);
    return { items: await withAuthorsAndPhotos(db, rows), nextCursor: nextCursorOf(rows, limit) };
  }),

  create: dbProcedure.input(z.object({
    title: ciphertextField(ENVELOPE_CT_LIMITS.title),
    memoryDate: memoryDateInput,
    location: ciphertextField(ENVELOPE_CT_LIMITS.location).nullable().optional(),
    description: ciphertextField(ENVELOPE_CT_LIMITS.description).nullable().optional(),
    connectionId: z.string().uuid().nullable().optional(),
  })).mutation(async ({ ctx, input }) => {
    const db = await requireDb();
    if (input.connectionId) await requireConnectionMember(db, input.connectionId, ctx.user.id);
    const [created] = await db.insert(memories)
      .values({
        authorId: ctx.user.id,
        connectionId: input.connectionId ?? null,
        title: input.title,
        memoryDate: input.memoryDate ? parseCalendarDate(input.memoryDate) : null,
        location: input.location ?? null,
        description: input.description ?? null,
      })
      .returning();
    return created;
  }),

  update: dbProcedure.input(z.object({
    id: z.string().uuid(),
    title: ciphertextField(ENVELOPE_CT_LIMITS.title).optional(),
    memoryDate: memoryDateInput,
    location: ciphertextField(ENVELOPE_CT_LIMITS.location).nullable().optional(),
    description: ciphertextField(ENVELOPE_CT_LIMITS.description).nullable().optional(),
    connectionId: z.string().uuid().nullable().optional(),
  })).mutation(async ({ ctx, input }) => {
    const db = await requireDb();
    const found = await db.select().from(memories)
      .where(and(eq(memories.id, input.id), eq(memories.authorId, ctx.user.id)))
      .limit(1);
    if (!found[0]) throw NotFoundError("Memory not found");
    if (input.connectionId) await requireConnectionMember(db, input.connectionId, ctx.user.id);
    const [updated] = await db.update(memories)
      .set({
        ...(input.title !== undefined ? { title: input.title } : {}),
        ...(input.memoryDate !== undefined ? { memoryDate: input.memoryDate ? parseCalendarDate(input.memoryDate) : null } : {}),
        ...(input.location !== undefined ? { location: input.location ?? null } : {}),
        ...(input.description !== undefined ? { description: input.description ?? null } : {}),
        ...(input.connectionId !== undefined ? { connectionId: input.connectionId } : {}),
      })
      .where(eq(memories.id, input.id))
      .returning();
    return updated;
  }),

  remove: dbProcedure.input(z.object({ id: z.string().uuid() })).mutation(async ({ ctx, input }) => {
    const db = await requireDb();
    const found = await db.select().from(memories)
      .where(and(eq(memories.id, input.id), eq(memories.authorId, ctx.user.id)))
      .limit(1);
    if (!found[0]) throw NotFoundError("Memory not found");
    const keys = await db.select({ storageKey: memoryAttachments.storageKey })
      .from(memoryAttachments)
      .where(eq(memoryAttachments.memoryId, input.id));
    await db.delete(memories).where(eq(memories.id, input.id));
    await deleteMediaKeysBestEffort(keys.map((row) => row.storageKey));
    return { success: true } as const;
  }),

  issuePhotoUploadUrl: mediaProcedure.input(z.object({
    memoryId: z.string().uuid(),
    mimeType: z.enum(MEMORY_MEDIA_MIME_TYPES),
    byteSize: z.number().int().positive().max(MAX_VIDEO_BYTES),
  })).mutation(async ({ ctx, input }) => {
    const db = await requireDb();
    await requireMemoryAuthor(db, input.memoryId, ctx.user.id);
    const maxBytes = input.mimeType.startsWith("video/") ? MAX_VIDEO_BYTES : MAX_CHAT_IMAGE_BYTES;
    return issueMediaUploadUrl({ purpose: "memory", mimeType: input.mimeType, byteSize: input.byteSize, maxBytes, allowed: MEMORY_MEDIA_MIME_TYPES });
  }),

  attachPhoto: mediaProcedure.input(z.object({
    memoryId: z.string().uuid(),
    storageKey: z.string().min(1).max(500),
    mimeType: z.enum(MEMORY_MEDIA_MIME_TYPES),
    wrappedDek: ciphertextField(ENVELOPE_CT_LIMITS.wrappedDek),
    width: z.number().int().positive().max(8000).optional(),
    height: z.number().int().positive().max(8000).optional(),
  })).mutation(async ({ ctx, input }) => {
    const db = await requireDb();
    await requireMemoryAuthor(db, input.memoryId, ctx.user.id);
    assertMediaKey(input.storageKey, "memory");
    const maxBytes = input.mimeType.startsWith("video/") ? MAX_VIDEO_BYTES : MAX_CHAT_IMAGE_BYTES;
    const verified = await verifyUploadedObject({ key: input.storageKey, maxBytes });
    try {
      const [attached] = await db.insert(memoryAttachments)
        .values({
          memoryId: input.memoryId,
          storageKey: input.storageKey,
          mimeType: input.mimeType,
          byteSize: verified.byteSize,
          wrappedDek: input.wrappedDek,
          width: input.width,
          height: input.height,
        })
        .returning();
      const [withUrl] = await withDownloadUrls([attached]);
      return withUrl;
    } catch (error) {
      if (isUniqueViolation(error)) throw ConflictError("That photo is already attached");
      throw error;
    }
  }),
});

async function requireMemoryAuthor(db: Awaited<ReturnType<typeof requireDb>>, memoryId: string, userId: string) {
  const found = await db.select({ id: memories.id }).from(memories)
    .where(and(eq(memories.id, memoryId), eq(memories.authorId, userId)))
    .limit(1);
  if (!found[0]) throw NotFoundError("Memory not found");
  return found[0];
}

async function withAuthorsAndPhotos(
  db: Awaited<ReturnType<typeof requireDb>>,
  rows: Array<typeof memories.$inferSelect>,
) {
  const peerOf = cachedPeerSummaries(db);
  return Promise.all(rows.map(async (row) => {
    const photos = await db.select().from(memoryAttachments).where(eq(memoryAttachments.memoryId, row.id));
    return {
      ...row,
      author: await peerOf(row.authorId),
      photos: await withDownloadUrls(photos),
    };
  }));
}
