import { and, count, desc, eq, gt, ne } from "drizzle-orm";
import { z } from "zod";
import { conversationMembers, conversations, messages } from "../../drizzle/schema";
import { dbProcedure, router } from "../_core/trpc";
import { cachedPeerSummaries, requireConnectionMember, type PeerSummary } from "../authz";
import { getOrCreatePersonalConversation, requireDb } from "../db";

export type ConversationSummary = {
  id: string;
  kind: "personal" | "private";
  connectionId: string | null;
  title: string | null;
  updatedAt: Date;
  peers: Array<PeerSummary | null>;
  lastMessage: { id: string; senderId: string; body: string | null; kind: "text" | "image" | "video" | "voice" | "event"; createdAt: Date } | null;
  unreadCount: number;
  readStates: Array<{ userId: string; lastReadAt: Date | null }>;
};

export const conversationsRouter = router({
  list: dbProcedure.query(async ({ ctx }) => {
    const db = await requireDb();
    const memberships = await db.select({
      conversationId: conversationMembers.conversationId,
      lastReadAt: conversationMembers.lastReadAt,
      conversation: conversations,
    }).from(conversationMembers)
      .innerJoin(conversations, eq(conversations.id, conversationMembers.conversationId))
      .where(eq(conversationMembers.userId, ctx.user.id))
      .orderBy(desc(conversations.updatedAt));
    const peerOf = cachedPeerSummaries(db);
    return Promise.all(memberships.map(async (row): Promise<ConversationSummary> => {
      const members = await db.select({ userId: conversationMembers.userId, lastReadAt: conversationMembers.lastReadAt })
        .from(conversationMembers)
        .where(eq(conversationMembers.conversationId, row.conversationId));
      const peers = await Promise.all(
        members.filter((member) => member.userId !== ctx.user.id).map((member) => peerOf(member.userId)),
      );
      const last = await db.select({
        id: messages.id,
        senderId: messages.senderId,
        body: messages.body,
        kind: messages.kind,
        createdAt: messages.createdAt,
      }).from(messages)
        .where(eq(messages.conversationId, row.conversationId))
        .orderBy(desc(messages.createdAt), desc(messages.id))
        .limit(1);
      const unreadConditions = [
        eq(messages.conversationId, row.conversationId),
        ne(messages.senderId, ctx.user.id),
        ...(row.lastReadAt ? [gt(messages.createdAt, row.lastReadAt)] : []),
      ];
      const unread = await db.select({ value: count() }).from(messages).where(and(...unreadConditions));
      return {
        id: row.conversation.id,
        kind: row.conversation.kind,
        connectionId: row.conversation.connectionId,
        title: row.conversation.title,
        updatedAt: row.conversation.updatedAt,
        peers,
        lastMessage: last[0] ?? null,
        unreadCount: unread[0]?.value ?? 0,
        readStates: members.map((member) => ({ userId: member.userId, lastReadAt: member.lastReadAt })),
      };
    }));
  }),

  ensurePersonal: dbProcedure.mutation(async ({ ctx }) => {
    return { conversationId: await getOrCreatePersonalConversation(ctx.user.id) };
  }),

  ensurePrivate: dbProcedure.input(z.object({ connectionId: z.string().uuid() })).mutation(async ({ ctx, input }) => {
    const db = await requireDb();
    const connection = await requireConnectionMember(db, input.connectionId, ctx.user.id);
    const find = () => db.select({ id: conversations.id })
      .from(conversations)
      .where(eq(conversations.connectionId, connection.id))
      .limit(1);
    let existing = await find();
    if (!existing[0]) {
      await db.insert(conversations)
        .values({ connectionId: connection.id, kind: "private", createdBy: ctx.user.id })
        .onConflictDoNothing({ target: conversations.connectionId });
      existing = await find();
    }
    const conversationId = existing[0]?.id;
    if (!conversationId) throw new Error("Conversation could not be created");
    for (const userId of [connection.requesterId, connection.recipientId]) {
      await db.insert(conversationMembers).values({ conversationId, userId }).onConflictDoNothing();
    }
    return { conversationId };
  }),
});
