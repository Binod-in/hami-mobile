import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { conversationMembers, type MessageAttachment } from "../../drizzle/schema";
import { ciphertextField, ENVELOPE_CT_LIMITS } from "../../shared/crypto.js";
import { dbProcedure, mediaProcedure, router, toTRPCErrorFromUnknown } from "../_core/trpc";
import { requireConversationMember } from "../authz";
import * as db from "../db";
import { checkRateLimit, rateLimitKey } from "../rateLimit";
import { publishMessage, publishRead, subscribeMessages, subscribeReads } from "../realtime";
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

export type ChatListItem = Omit<Awaited<ReturnType<typeof db.listMessages>>[number], "attachment"> & {
  attachment: (MessageAttachment & { url: string | null }) | null;
};

export const chatRouter = router({
  list: dbProcedure.input(chatListSchema).query(async ({ ctx, input }): Promise<ChatListItem[]> => {
    const rows = await db.listMessages(ctx.user.id, input ?? {});
    const items: ChatListItem[] = [];
    for (const row of rows) {
      if (!row.attachment) {
        items.push({ ...row, attachment: null });
        continue;
      }
      const [withUrl] = await withDownloadUrls([row.attachment]);
      items.push({ ...row, attachment: withUrl ?? { ...row.attachment, url: null } });
    }
    return items;
  }),

  send: dbProcedure.input(z.object({
    body: ciphertextField(ENVELOPE_CT_LIMITS.chatBody),
    conversationId: z.string().uuid().optional(),
  })).mutation(async ({ ctx, input }) => {
    checkRateLimit(rateLimitKey("chat-send", ctx.user.id), 60, 60_000);
    const created = await db.createTextMessage(ctx.user.id, input.body, input.conversationId);
    publishMessage(created.conversationId, { ...created, attachment: null });
    return created;
  }),

  sendImage: mediaProcedure.input(z.object({
    body: ciphertextField(ENVELOPE_CT_LIMITS.chatBody).nullable().optional(),
    base64: z.string().min(1),
    mimeType: z.enum(["image/jpeg", "image/png", "image/webp"]),
    byteSize: z.number().int().positive().max(10_000_000),
    wrappedDek: ciphertextField(ENVELOPE_CT_LIMITS.wrappedDek),
    width: z.number().int().positive().max(8000).optional(),
    height: z.number().int().positive().max(8000).optional(),
    conversationId: z.string().uuid().optional(),
  })).mutation(async ({ ctx, input }) => {
    checkRateLimit(rateLimitKey("chat-image", ctx.user.id), 20, 60_000);
    const buffer = Buffer.from(input.base64, "base64");
    const upload = await putMediaObject({
      purpose: "chat",
      bytes: buffer,
      mimeType: input.mimeType,
      maxBytes: MAX_CHAT_IMAGE_BYTES,
      encrypted: true,
    });
    const created = await db.createImageMessage(ctx.user.id, input.body ?? null, {
      storageKey: upload.key,
      mimeType: input.mimeType,
      byteSize: upload.byteSize,
      wrappedDek: input.wrappedDek,
      width: input.width,
      height: input.height,
    }, input.conversationId);
    const url = await getMediaDownloadUrl(upload.key);
    const outgoing = { ...created, attachment: { ...created.attachment, url } };
    publishMessage(created.conversationId, outgoing);
    return outgoing;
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
    body: ciphertextField(ENVELOPE_CT_LIMITS.chatBody).nullable().optional(),
    wrappedDek: ciphertextField(ENVELOPE_CT_LIMITS.wrappedDek),
    width: z.number().int().positive().max(8000).optional(),
    height: z.number().int().positive().max(8000).optional(),
  })).mutation(async ({ ctx, input }) => {
    const handle = await db.requireDb();
    const conversationId = input.conversationId ?? await db.getOrCreatePersonalConversation(ctx.user.id);
    await requireConversationMember(handle, conversationId, ctx.user.id);
    assertMediaKey(input.storageKey, "chat");
    const verified = await verifyUploadedObject({ key: input.storageKey, maxBytes: MAX_CHAT_IMAGE_BYTES });
    const created = await db.createImageMessage(ctx.user.id, input.body ?? null, {
      storageKey: input.storageKey,
      mimeType: input.mimeType,
      byteSize: verified.byteSize,
      wrappedDek: input.wrappedDek,
      width: input.width,
      height: input.height,
    }, conversationId);
    const url = await getMediaDownloadUrl(input.storageKey);
    const outgoing = { ...created, attachment: { ...created.attachment, url } };
    publishMessage(conversationId, outgoing);
    return outgoing;
  }),

  markRead: dbProcedure.input(z.object({ conversationId: z.string().uuid() })).mutation(async ({ ctx, input }) => {
    const handle = await db.requireDb();
    await requireConversationMember(handle, input.conversationId, ctx.user.id);
    const lastReadAt = new Date();
    await handle.update(conversationMembers)
      .set({ lastReadAt })
      .where(and(
        eq(conversationMembers.conversationId, input.conversationId),
        eq(conversationMembers.userId, ctx.user.id),
      ));
    publishRead(input.conversationId, { userId: ctx.user.id, lastReadAt });
    return { success: true } as const;
  }),

  onMessage: dbProcedure.input(z.object({ conversationId: z.string().uuid() })).subscription(async function* ({ ctx, input, signal }) {
    try {
      const handle = await db.requireDb();
      await requireConversationMember(handle, input.conversationId, ctx.user.id);
    } catch (error) {
      throw toTRPCErrorFromUnknown(error);
    }
    const queue: unknown[] = [];
    let notify: (() => void) | null = null;
    const unsubscribe = subscribeMessages(input.conversationId, (message) => {
      queue.push(message);
      notify?.();
    });
    signal?.addEventListener("abort", unsubscribe, { once: true });
    try {
      while (!signal?.aborted) {
        while (queue.length > 0) yield queue.shift();
        await new Promise<void>((resolve) => {
          notify = resolve;
          if (signal?.aborted) resolve();
        });
        notify = null;
      }
    } finally {
      unsubscribe();
    }
  }),

  onRead: dbProcedure.input(z.object({ conversationId: z.string().uuid() })).subscription(async function* ({ ctx, input, signal }) {
    try {
      const handle = await db.requireDb();
      await requireConversationMember(handle, input.conversationId, ctx.user.id);
    } catch (error) {
      throw toTRPCErrorFromUnknown(error);
    }
    const queue: Array<{ userId: string; lastReadAt: Date }> = [];
    let notify: (() => void) | null = null;
    const unsubscribe = subscribeReads(input.conversationId, (event) => {
      queue.push(event);
      notify?.();
    });
    signal?.addEventListener("abort", unsubscribe, { once: true });
    try {
      while (!signal?.aborted) {
        let next: { userId: string; lastReadAt: Date } | undefined;
        while ((next = queue.shift()) !== undefined) yield next;
        await new Promise<void>((resolve) => {
          notify = resolve;
          if (signal?.aborted) resolve();
        });
        notify = null;
      }
    } finally {
      unsubscribe();
    }
  }),
});
