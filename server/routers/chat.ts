import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { conversationMembers } from "../../drizzle/schema";
import { dbProcedure, mediaProcedure, router } from "../_core/trpc";
import { requireConversationMember } from "../authz";
import * as db from "../db";
import {
  assertMediaKey,
  getMediaDownloadUrl,
  issueMediaUploadUrl,
  MAX_CHAT_IMAGE_BYTES,
  putMediaObject,
  verifyUploadedObject,
  withDownloadUrls,
} from "../storage";

const chatListSchema = z.object({
  conversationId: z.string().uuid().optional(),
  limit: z.number().int().min(1).max(200).optional(),
  before: z.object({ createdAt: z.date(), id: z.string().uuid() }).optional(),
}).optional();

export const chatRouter = router({
  list: dbProcedure.input(chatListSchema).query(async ({ ctx, input }) => {
    const rows = await db.listMessages(ctx.user.id, input ?? {});
    return Promise.all(rows.map(async (row) => {
      if (!row.attachment) return row;
      const [withUrl] = await withDownloadUrls([row.attachment]);
      return { ...row, attachment: withUrl };
    }));
  }),

  send: dbProcedure.input(z.object({
    body: z.string().trim().min(1).max(4000),
    conversationId: z.string().uuid().optional(),
  })).mutation(({ ctx, input }) => db.createTextMessage(ctx.user.id, input.body, input.conversationId)),

  sendImage: mediaProcedure.input(z.object({
    body: z.string().trim().max(1000).nullable().optional(),
    base64: z.string().min(1),
    mimeType: z.enum(["image/jpeg", "image/png", "image/webp"]),
    byteSize: z.number().int().positive().max(10_000_000),
    width: z.number().int().positive().max(8000).optional(),
    height: z.number().int().positive().max(8000).optional(),
    conversationId: z.string().uuid().optional(),
  })).mutation(async ({ ctx, input }) => {
    const buffer = Buffer.from(input.base64, "base64");
    const upload = await putMediaObject({
      purpose: "chat",
      bytes: buffer,
      mimeType: input.mimeType,
      maxBytes: MAX_CHAT_IMAGE_BYTES,
    });
    const created = await db.createImageMessage(ctx.user.id, input.body ?? null, {
      storageKey: upload.key,
      mimeType: input.mimeType,
      byteSize: upload.byteSize,
      width: input.width,
      height: input.height,
    }, input.conversationId);
    const url = await getMediaDownloadUrl(upload.key);
    return { ...created, attachment: { ...created.attachment, url } };
  }),

  issueImageUploadUrl: mediaProcedure.input(z.object({
    conversationId: z.string().uuid().optional(),
    mimeType: z.enum(["image/jpeg", "image/png", "image/webp"]),
    byteSize: z.number().int().positive().max(MAX_CHAT_IMAGE_BYTES),
  })).mutation(async ({ ctx, input }) => {
    const handle = await db.requireDb();
    const conversationId = input.conversationId ?? await db.getOrCreatePersonalConversation(ctx.user.id);
    await requireConversationMember(handle, conversationId, ctx.user.id);
    const issued = await issueMediaUploadUrl({
      purpose: "chat",
      mimeType: input.mimeType,
      byteSize: input.byteSize,
      maxBytes: MAX_CHAT_IMAGE_BYTES,
    });
    return { ...issued, conversationId };
  }),

  attachImage: mediaProcedure.input(z.object({
    conversationId: z.string().uuid().optional(),
    storageKey: z.string().min(1).max(500),
    mimeType: z.enum(["image/jpeg", "image/png", "image/webp"]),
    body: z.string().trim().max(1000).nullable().optional(),
    width: z.number().int().positive().max(8000).optional(),
    height: z.number().int().positive().max(8000).optional(),
  })).mutation(async ({ ctx, input }) => {
    const handle = await db.requireDb();
    const conversationId = input.conversationId ?? await db.getOrCreatePersonalConversation(ctx.user.id);
    await requireConversationMember(handle, conversationId, ctx.user.id);
    assertMediaKey(input.storageKey, "chat");
    const verified = await verifyUploadedObject({ key: input.storageKey, mimeType: input.mimeType, maxBytes: MAX_CHAT_IMAGE_BYTES });
    const created = await db.createImageMessage(ctx.user.id, input.body ?? null, {
      storageKey: input.storageKey,
      mimeType: verified.mimeType,
      byteSize: verified.byteSize,
      width: input.width,
      height: input.height,
    }, conversationId);
    const url = await getMediaDownloadUrl(input.storageKey);
    return { ...created, attachment: { ...created.attachment, url } };
  }),

  markRead: dbProcedure.input(z.object({ conversationId: z.string().uuid() })).mutation(async ({ ctx, input }) => {
    const handle = await db.requireDb();
    await requireConversationMember(handle, input.conversationId, ctx.user.id);
    await handle.update(conversationMembers)
      .set({ lastReadAt: new Date() })
      .where(and(
        eq(conversationMembers.conversationId, input.conversationId),
        eq(conversationMembers.userId, ctx.user.id),
      ));
    return { success: true } as const;
  }),
});
