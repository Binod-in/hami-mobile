import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { galleryPhotos } from "../../drizzle/schema";
import { ciphertextField, ENVELOPE_CT_LIMITS } from "../../shared/crypto.js";
import { ConflictError, NotFoundError } from "../../shared/_core/errors.js";
import { dbProcedure, mediaProcedure, router } from "../_core/trpc";
import { cachedPeerSummaries, requireConnectionMember } from "../authz";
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

export const galleryRouter = router({
  list: dbProcedure.input(z.object({
    connectionId: z.string().uuid(),
    limit: z.number().int().min(1).max(200).optional(),
    before: cursorSchema.optional(),
  })).query(async ({ ctx, input }) => {
    const db = await requireDb();
    await requireConnectionMember(db, input.connectionId, ctx.user.id);
    const limit = clampLimit(input.limit);
    const cursor = beforeCursor(galleryPhotos.createdAt, galleryPhotos.id, input.before);
    const rows = await db.select().from(galleryPhotos)
      .where(cursor ? and(eq(galleryPhotos.connectionId, input.connectionId), cursor) : eq(galleryPhotos.connectionId, input.connectionId))
      .orderBy(desc(galleryPhotos.createdAt), desc(galleryPhotos.id))
      .limit(limit);
    const peerOf = cachedPeerSummaries(db);
    const items = await Promise.all(rows.map(async (row) => ({
      ...row,
      uploader: await peerOf(row.uploadedBy),
    })));
    const withUrls = await withDownloadUrls(items);
    return { items: withUrls, nextCursor: nextCursorOf(rows, limit) };
  }),

  issueUploadUrl: mediaProcedure.input(z.object({
    connectionId: z.string().uuid(),
    mimeType: z.enum([...ALLOWED_IMAGE_MIME_TYPES, ...ALLOWED_VIDEO_MIME_TYPES]),
    byteSize: z.number().int().positive().max(MAX_VIDEO_BYTES),
  })).mutation(async ({ ctx, input }) => {
    const db = await requireDb();
    await requireConnectionMember(db, input.connectionId, ctx.user.id);
    const maxBytes = input.mimeType.startsWith("video/") ? MAX_VIDEO_BYTES : MAX_CHAT_IMAGE_BYTES;
    return issueMediaUploadUrl({
      purpose: "gallery",
      mimeType: input.mimeType,
      byteSize: input.byteSize,
      maxBytes,
      allowed: [...ALLOWED_IMAGE_MIME_TYPES, ...ALLOWED_VIDEO_MIME_TYPES],
    });
  }),

  attach: mediaProcedure.input(z.object({
    connectionId: z.string().uuid(),
    storageKey: z.string().min(1).max(500),
    caption: ciphertextField(ENVELOPE_CT_LIMITS.caption).nullable().optional(),
    mimeType: z.enum([...ALLOWED_IMAGE_MIME_TYPES, ...ALLOWED_VIDEO_MIME_TYPES]),
    wrappedDek: ciphertextField(ENVELOPE_CT_LIMITS.wrappedDek),
    width: z.number().int().positive().max(8000).optional(),
    height: z.number().int().positive().max(8000).optional(),
    durationMs: z.number().int().positive().max(3_600_000).optional(),
  })).mutation(async ({ ctx, input }) => {
    const db = await requireDb();
    await requireConnectionMember(db, input.connectionId, ctx.user.id);
    assertMediaKey(input.storageKey, "gallery");
    const maxBytes = input.mimeType.startsWith("video/") ? MAX_VIDEO_BYTES : MAX_CHAT_IMAGE_BYTES;
    const verified = await verifyUploadedObject({ key: input.storageKey, maxBytes });
    try {
      const [attached] = await db.insert(galleryPhotos)
        .values({
          connectionId: input.connectionId,
          uploadedBy: ctx.user.id,
          storageKey: input.storageKey,
          caption: input.caption ?? null,
          mimeType: input.mimeType,
          byteSize: verified.byteSize,
          wrappedDek: input.wrappedDek,
          width: input.width,
          height: input.height,
          durationMs: input.durationMs,
        })
        .returning();
      const [withUrl] = await withDownloadUrls([attached]);
      return withUrl;
    } catch (error) {
      if (isUniqueViolation(error)) throw ConflictError("That photo is already in the gallery");
      throw error;
    }
  }),

  remove: dbProcedure.input(z.object({ id: z.string().uuid() })).mutation(async ({ ctx, input }) => {
    const db = await requireDb();
    const found = await db.select().from(galleryPhotos).where(eq(galleryPhotos.id, input.id)).limit(1);
    if (!found[0]) throw NotFoundError("Photo not found");
    await requireConnectionMember(db, found[0].connectionId, ctx.user.id);
    await db.delete(galleryPhotos).where(eq(galleryPhotos.id, input.id));
    await deleteMediaKeysBestEffort([found[0].storageKey]);
    return { success: true } as const;
  }),
});
