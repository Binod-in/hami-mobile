import { z } from "zod";
import { COOKIE_NAME } from "../shared/const.js";
import { getSessionCookieOptions } from "./_core/cookies";
import { systemRouter } from "./_core/systemRouter";
import { dbProcedure, mediaProcedure, publicProcedure, router } from "./_core/trpc";
import * as db from "./db";
import { getMediaDownloadUrl, isStorageConfigured, MAX_CHAT_IMAGE_BYTES, putMediaObject } from "./storage";

const profileSchema = z.object({
  username: z.string().trim().min(2).max(64).regex(/^[a-zA-Z0-9_]+$/),
  displayName: z.string().trim().min(1).max(120),
  connectionMode: z.enum(["Partner", "Family", "Friends", "Private group"]),
  avatarUrl: z.string().url().max(500).nullable().optional(),
});

const chatListSchema = z.object({
  conversationId: z.string().uuid().optional(),
  limit: z.number().int().min(1).max(200).optional(),
  before: z.object({ createdAt: z.date(), id: z.string().uuid() }).optional(),
}).optional();

type ChatRow = Awaited<ReturnType<typeof db.listMessages>>[number];

async function withAttachmentUrls(rows: ChatRow[]) {
  if (!isStorageConfigured()) {
    return rows.map((row) => row.attachment ? { ...row, attachment: { ...row.attachment, url: null as string | null } } : row);
  }
  return Promise.all(rows.map(async (row) => {
    if (!row.attachment) return row;
    const url = await getMediaDownloadUrl(row.attachment.storageKey);
    return { ...row, attachment: { ...row.attachment, url } };
  }));
}

export const appRouter = router({
  system: systemRouter,
  auth: router({
    me: publicProcedure.query((opts) => opts.ctx.user),
    logout: publicProcedure.mutation(({ ctx }) => {
      const cookieOptions = getSessionCookieOptions(ctx.req);
      ctx.res.clearCookie(COOKIE_NAME, { ...cookieOptions, maxAge: -1 });
      return { success: true } as const;
    }),
  }),
  profile: router({
    me: dbProcedure.query(({ ctx }) => db.getProfile(ctx.user.id)),
    save: dbProcedure.input(profileSchema).mutation(({ ctx, input }) => db.upsertProfile({ userId: ctx.user.id, ...input })),
  }),
  chat: router({
    list: dbProcedure.input(chatListSchema).query(async ({ ctx, input }) => {
      const rows = await db.listMessages(ctx.user.id, input ?? {});
      return withAttachmentUrls(rows);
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
  }),
});

export type AppRouter = typeof appRouter;
