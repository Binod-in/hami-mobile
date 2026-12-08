import { and, desc, eq, gt, or } from "drizzle-orm";
import { z } from "zod";
import {
  connectionInvites,
  connections,
  conversationMembers,
  conversations,
  dailyUpdates,
  galleryPhotos,
  giftTransactions,
  importantDates,
  letters,
  memories,
  memoryAttachments,
  messageAttachments,
  messages,
  profiles,
  relationships,
  users,
} from "../../drizzle/schema";
import { ForbiddenError, UnauthorizedError } from "../../shared/_core/errors.js";
import { verifyPassword } from "../auth/passwords";
import { clearAuthCookies } from "../auth/session";
import { dbProcedure, router } from "../_core/trpc";
import { getPeerSummary } from "../authz";
import { getUserById, requireDb } from "../db";
import { checkRateLimit, rateLimitKey } from "../rateLimit";
import { deleteMediaKeysBestEffort } from "../storage";

export const accountRouter = router({
  verifyPassword: dbProcedure
    .input(z.object({ password: z.string().min(1).max(256) }))
    .mutation(async ({ ctx, input }) => {
      await checkRateLimit(rateLimitKey("account-verify", ctx.user.id), 10, 3_600_000);
      const db = await requireDb();
      const user = await getUserById(ctx.user.id);
      if (!user) throw UnauthorizedError("Not authenticated");
      if (!user.passwordHash) {
        throw ForbiddenError("Set an account password first.");
      }
      if (!(await verifyPassword(user.passwordHash, input.password))) {
        throw ForbiddenError("Your password is not correct.");
      }
      return { verified: true } as const;
    }),

  deleteAccount: dbProcedure
    .input(z.object({ password: z.string().min(1).max(256) }))
    .mutation(async ({ ctx, input }) => {
      await checkRateLimit(rateLimitKey("account-delete", ctx.user.id), 3, 3_600_000);
      const db = await requireDb();
      const user = await getUserById(ctx.user.id);
      if (!user) throw UnauthorizedError("Not authenticated");
      if (!user.passwordHash) {
        throw ForbiddenError("Set an account password first, then confirm deletion with it.");
      }
      if (!(await verifyPassword(user.passwordHash, input.password))) {
        throw ForbiddenError("Your password is not correct.");
      }

      const storageKeys: string[] = [];
      const ownChatKeys = await db.select({ storageKey: messageAttachments.storageKey })
        .from(messageAttachments)
        .innerJoin(messages, eq(messages.id, messageAttachments.messageId))
        .where(eq(messages.senderId, user.id));
      const ownMemoryKeys = await db.select({ storageKey: memoryAttachments.storageKey })
        .from(memoryAttachments)
        .innerJoin(memories, eq(memories.id, memoryAttachments.memoryId))
        .where(eq(memories.authorId, user.id));
      const ownGalleryKeys = await db.select({ storageKey: galleryPhotos.storageKey })
        .from(galleryPhotos)
        .where(eq(galleryPhotos.uploadedBy, user.id));
      storageKeys.push(...ownChatKeys.map((row) => row.storageKey));
      storageKeys.push(...ownMemoryKeys.map((row) => row.storageKey));
      storageKeys.push(...ownGalleryKeys.map((row) => row.storageKey));

      const myConnections = await db.select({ id: connections.id }).from(connections)
        .where(or(eq(connections.requesterId, user.id), eq(connections.recipientId, user.id)));
      for (const connection of myConnections) {
        const sharedChatKeys = await db.select({ storageKey: messageAttachments.storageKey })
          .from(messageAttachments)
          .innerJoin(messages, eq(messages.id, messageAttachments.messageId))
          .innerJoin(conversations, eq(conversations.id, messages.conversationId))
          .where(eq(conversations.connectionId, connection.id));
        const sharedGalleryKeys = await db.select({ storageKey: galleryPhotos.storageKey })
          .from(galleryPhotos)
          .where(eq(galleryPhotos.connectionId, connection.id));
        storageKeys.push(...sharedChatKeys.map((row) => row.storageKey));
        storageKeys.push(...sharedGalleryKeys.map((row) => row.storageKey));
        await db.delete(conversations).where(eq(conversations.connectionId, connection.id));
        await db.delete(galleryPhotos).where(eq(galleryPhotos.connectionId, connection.id));
        await db.delete(connections).where(eq(connections.id, connection.id));
      }

      const profile = await db.select().from(profiles).where(eq(profiles.userId, user.id)).limit(1);
      if (profile[0]?.avatarStorageKey) storageKeys.push(profile[0].avatarStorageKey);

      await db.delete(letters).where(and(eq(letters.authorId, user.id), gt(letters.deliverAt, new Date())));
      await db.delete(users).where(eq(users.id, user.id));
      await deleteMediaKeysBestEffort(storageKeys);
      clearAuthCookies(ctx.res, ctx.req);
      return { success: true } as const;
    }),

  exportData: dbProcedure.query(async ({ ctx }) => {
    await checkRateLimit(rateLimitKey("account-export", ctx.user.id), 3, 3_600_000);
    const db = await requireDb();
    const user = await getUserById(ctx.user.id);
    if (!user) throw UnauthorizedError("Not authenticated");
    const profile = await db.select().from(profiles).where(eq(profiles.userId, user.id)).limit(1);
    const myConnections = await db.select().from(connections)
      .where(or(eq(connections.requesterId, user.id), eq(connections.recipientId, user.id)));
    const connectionDetails = await Promise.all(myConnections.map(async (connection) => {
      const peerId = connection.requesterId === user.id ? connection.recipientId : connection.requesterId;
      const relationship = await db.select().from(relationships).where(eq(relationships.connectionId, connection.id)).limit(1);
      const dates = relationship[0]
        ? await db.select().from(importantDates).where(eq(importantDates.relationshipId, relationship[0].id))
        : [];
      const photos = await db.select().from(galleryPhotos).where(eq(galleryPhotos.connectionId, connection.id));
      return { connection, peer: await getPeerSummary(db, peerId), relationship: relationship[0] ?? null, importantDates: dates, galleryPhotos: photos };
    }));
    const memberships = await db.select({ conversationId: conversationMembers.conversationId })
      .from(conversationMembers)
      .where(eq(conversationMembers.userId, user.id));
    const conversationDetails = await Promise.all(memberships.map(async (membership) => {
      const conversation = await db.select().from(conversations).where(eq(conversations.id, membership.conversationId)).limit(1);
      const conversationMessages = await db.select({ message: messages, attachment: messageAttachments })
        .from(messages)
        .leftJoin(messageAttachments, eq(messageAttachments.messageId, messages.id))
        .where(eq(messages.conversationId, membership.conversationId))
        .orderBy(desc(messages.createdAt))
        .limit(1000);
      return { conversation: conversation[0] ?? null, messages: conversationMessages };
    }));
    const ownMemories = await db.select().from(memories).where(eq(memories.authorId, user.id));
    const memoryDetails = await Promise.all(ownMemories.map(async (memory) => ({
      memory,
      attachments: await db.select().from(memoryAttachments).where(eq(memoryAttachments.memoryId, memory.id)),
    })));
    return {
      exportedAt: new Date().toISOString(),
      user: { id: user.id, email: user.email, name: user.name, loginMethod: user.loginMethod, createdAt: user.createdAt },
      profile: profile[0] ?? null,
      connections: connectionDetails,
      conversations: conversationDetails,
      memories: memoryDetails,
      dailyUpdates: await db.select().from(dailyUpdates).where(eq(dailyUpdates.authorId, user.id)),
      importantDates: await db.select().from(importantDates).where(eq(importantDates.ownerId, user.id)),
      lettersInbox: await db.select().from(letters).where(eq(letters.recipientId, user.id)),
      lettersSent: await db.select().from(letters).where(eq(letters.authorId, user.id)),
      giftsInbox: await db.select().from(giftTransactions).where(eq(giftTransactions.recipientId, user.id)),
      giftsSent: await db.select().from(giftTransactions).where(eq(giftTransactions.senderId, user.id)),
      note: "Text fields are end-to-end encrypted envelopes; decrypt them on a device holding your recovery phrase. Media blobs are referenced by storage key and can be fetched while signed URLs are available to you.",
    };
  }),
});
