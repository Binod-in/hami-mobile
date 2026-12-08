import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { conversationMembers, messageReactions, messages } from "../../drizzle/schema";
import type { MessageAttachment } from "../../drizzle/schema";
import { ciphertextField, ENVELOPE_CT_LIMITS } from "../../shared/crypto.js";
import { BadRequestError, NotFoundError } from "../../shared/_core/errors.js";
import { dbProcedure, mediaProcedure, router, toTRPCErrorFromUnknown } from "../_core/trpc";
import { requireConversationMember, requireCoupleConversation } from "../authz";
import * as db from "../db";
import { checkRateLimit, rateLimitKey } from "../rateLimit";
import { channel, publishMessage, publishRead, publishReaction, subscribeMessages, subscribeReads, subscribeReactions } from "../realtime";
import {
  ALLOWED_AUDIO_MIME_TYPES,
  ALLOWED_IMAGE_MIME_TYPES,
  ALLOWED_VIDEO_MIME_TYPES,
  assertMediaKey,
  getMediaDownloadUrl,
  issueMediaUploadUrl,
  MAX_CHAT_IMAGE_BYTES,
  MAX_VIDEO_BYTES,
  MAX_VOICE_BYTES,
  putMediaObject,
  verifyUploadedObject,
  withDownloadUrls,
} from "../storage";

const CHAT_MEDIA_MIMES = [...ALLOWED_IMAGE_MIME_TYPES, ...ALLOWED_VIDEO_MIME_TYPES, ...ALLOWED_AUDIO_MIME_TYPES] as const;

function maxBytesForMime(mimeType: string): number {
  if (mimeType.startsWith("video/")) return MAX_VIDEO_BYTES;
  if (mimeType.startsWith("audio/")) return MAX_VOICE_BYTES;
  return MAX_CHAT_IMAGE_BYTES;
}

const chatListSchema = z.object({
  conversationId: z.string().uuid().optional(),
  limit: z.number().int().min(1).max(200).optional(),
  before: z.object({ createdAt: z.date(), id: z.string().uuid() }).optional(),
}).optional();

export type ChatReactionItem = { userId: string; emojiCipher: string };

export type ChatListItem = Omit<Awaited<ReturnType<typeof db.listMessages>>[number], "attachment"> & {
  attachment: (MessageAttachment & { url: string | null }) | null;
  reactions: ChatReactionItem[];
};

export const chatRouter = router({
  list: dbProcedure.input(chatListSchema).query(async ({ ctx, input }): Promise<ChatListItem[]> => {
    const rows = await db.listMessages(ctx.user.id, input ?? {});
    const handle = await db.requireDb();
    const reactionRows = rows.length > 0
      ? await handle.select({ messageId: messageReactions.messageId, userId: messageReactions.userId, emojiCipher: messageReactions.emojiCipher })
        .from(messageReactions)
        .where(inArray(messageReactions.messageId, rows.map((row) => row.id)))
      : [];
    const byMessage = new Map<string, ChatReactionItem[]>();
    for (const reaction of reactionRows) {
      const list = byMessage.get(reaction.messageId) ?? [];
      list.push({ userId: reaction.userId, emojiCipher: reaction.emojiCipher });
      byMessage.set(reaction.messageId, list);
    }
    const items: ChatListItem[] = [];
    for (const row of rows) {
      const reactions = byMessage.get(row.id) ?? [];
      if (!row.attachment) {
        items.push({ ...row, attachment: null, reactions });
        continue;
      }
      const [withUrl] = await withDownloadUrls([row.attachment]);
      items.push({ ...row, attachment: withUrl ?? { ...row.attachment, url: null }, reactions });
    }
    return items;
  }),

  send: dbProcedure.input(z.object({
    body: ciphertextField(ENVELOPE_CT_LIMITS.chatBody),
    conversationId: z.string().uuid().optional(),
    kind: z.enum(["text", "event"]).optional(),
  })).mutation(async ({ ctx, input }) => {
    await checkRateLimit(rateLimitKey("chat-send", ctx.user.id), 60, 60_000);
    const created = await db.createTextMessage(ctx.user.id, input.body, input.conversationId, input.kind ?? "text");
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
    await checkRateLimit(rateLimitKey("chat-image", ctx.user.id), 20, 60_000);
    const gate = await db.requireDb();
    const targetConversationId = input.conversationId ?? await db.getOrCreatePersonalConversation(ctx.user.id);
    await requireCoupleConversation(gate, targetConversationId, ctx.user.id);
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
    }, targetConversationId);
    const url = await getMediaDownloadUrl(upload.key);
    const outgoing = { ...created, attachment: { ...created.attachment, url } };
    publishMessage(created.conversationId, outgoing);
    return outgoing;
  }),

  issueMediaUploadUrl: mediaProcedure.input(z.object({
    conversationId: z.string().uuid().optional(),
    mimeType: z.enum(CHAT_MEDIA_MIMES),
    byteSize: z.number().int().positive().max(MAX_VIDEO_BYTES),
  })).mutation(async ({ ctx, input }) => {
    const handle = await db.requireDb();
    const conversationId = input.conversationId ?? await db.getOrCreatePersonalConversation(ctx.user.id);
    await requireCoupleConversation(handle, conversationId, ctx.user.id);
    const maxBytes = maxBytesForMime(input.mimeType);
    if (input.byteSize > maxBytes) {
      throw BadRequestError(
        input.mimeType.startsWith("video/")
          ? "Videos must be 100 MB or smaller."
          : input.mimeType.startsWith("audio/")
            ? "Voice messages must be 25 MB or smaller."
            : "Images must be 10 MB or smaller.",
      );
    }
    const issued = await issueMediaUploadUrl({
      purpose: "chat",
      mimeType: input.mimeType,
      byteSize: input.byteSize,
      maxBytes,
      allowed: [...CHAT_MEDIA_MIMES],
    });
    return { ...issued, conversationId };
  }),

  attachMedia: mediaProcedure.input(z.object({
    conversationId: z.string().uuid().optional(),
    storageKey: z.string().min(1).max(500),
    mimeType: z.enum(CHAT_MEDIA_MIMES),
    body: ciphertextField(ENVELOPE_CT_LIMITS.chatBody).nullable().optional(),
    wrappedDek: ciphertextField(ENVELOPE_CT_LIMITS.wrappedDek),
    width: z.number().int().positive().max(8000).optional(),
    height: z.number().int().positive().max(8000).optional(),
    durationMs: z.number().int().positive().max(3_600_000).optional(),
  })).mutation(async ({ ctx, input }) => {
    const handle = await db.requireDb();
    const conversationId = input.conversationId ?? await db.getOrCreatePersonalConversation(ctx.user.id);
    await requireCoupleConversation(handle, conversationId, ctx.user.id);
    assertMediaKey(input.storageKey, "chat");
    const verified = await verifyUploadedObject({ key: input.storageKey, maxBytes: maxBytesForMime(input.mimeType) });
    const created = await db.createImageMessage(ctx.user.id, input.body ?? null, {
      storageKey: input.storageKey,
      mimeType: input.mimeType,
      byteSize: verified.byteSize,
      wrappedDek: input.wrappedDek,
      width: input.width,
      height: input.height,
      durationMs: input.durationMs,
    }, conversationId);
    const url = await getMediaDownloadUrl(input.storageKey);
    const outgoing = { ...created, attachment: { ...created.attachment, url } };
    publishMessage(conversationId, outgoing);
    return outgoing;
  }),

  react: dbProcedure.input(z.object({
    messageId: z.string().uuid(),
    emoji: ciphertextField(ENVELOPE_CT_LIMITS.reaction),
  })).mutation(async ({ ctx, input }) => {
    await checkRateLimit(rateLimitKey("chat-react", ctx.user.id), 120, 60_000);
    const handle = await db.requireDb();
    const found = await handle.select().from(messages).where(eq(messages.id, input.messageId)).limit(1);
    if (!found[0]) throw NotFoundError("Message not found");
    await requireConversationMember(handle, found[0].conversationId, ctx.user.id);
    await handle.insert(messageReactions)
      .values({ messageId: input.messageId, userId: ctx.user.id, emojiCipher: input.emoji })
      .onConflictDoUpdate({
        target: [messageReactions.messageId, messageReactions.userId],
        set: { emojiCipher: input.emoji },
      });
    publishReaction(found[0].conversationId, { messageId: input.messageId, userId: ctx.user.id, emojiCipher: input.emoji });
    return { success: true } as const;
  }),

  unreact: dbProcedure.input(z.object({ messageId: z.string().uuid() })).mutation(async ({ ctx, input }) => {
    await checkRateLimit(rateLimitKey("chat-react", ctx.user.id), 120, 60_000);
    const handle = await db.requireDb();
    const found = await handle.select().from(messages).where(eq(messages.id, input.messageId)).limit(1);
    if (!found[0]) throw NotFoundError("Message not found");
    await requireConversationMember(handle, found[0].conversationId, ctx.user.id);
    await handle.delete(messageReactions)
      .where(and(eq(messageReactions.messageId, input.messageId), eq(messageReactions.userId, ctx.user.id)));
    publishReaction(found[0].conversationId, { messageId: input.messageId, userId: ctx.user.id, emojiCipher: null });
    return { success: true } as const;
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
    yield* channel<unknown>((listener) => subscribeMessages(input.conversationId, listener), signal);
  }),

  onRead: dbProcedure.input(z.object({ conversationId: z.string().uuid() })).subscription(async function* ({ ctx, input, signal }) {
    try {
      const handle = await db.requireDb();
      await requireConversationMember(handle, input.conversationId, ctx.user.id);
    } catch (error) {
      throw toTRPCErrorFromUnknown(error);
    }
    yield* channel<{ userId: string; lastReadAt: Date }>(
      (listener) => subscribeReads(input.conversationId, listener),
      signal,
    );
  }),

  onReaction: dbProcedure.input(z.object({ conversationId: z.string().uuid() })).subscription(async function* ({ ctx, input, signal }) {
    try {
      const handle = await db.requireDb();
      await requireConversationMember(handle, input.conversationId, ctx.user.id);
    } catch (error) {
      throw toTRPCErrorFromUnknown(error);
    }
    yield* channel<{ messageId: string; userId: string; emojiCipher: string | null }>(
      (listener) => subscribeReactions(input.conversationId, listener),
      signal,
    );
  }),
});
