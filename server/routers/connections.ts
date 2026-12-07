import { and, desc, eq, inArray, or } from "drizzle-orm";
import { z } from "zod";
import {
  connectionInvites,
  connections,
  conversations,
  galleryPhotos,
  messageAttachments,
  messages,
  profiles,
} from "../../drizzle/schema";
import { ConflictError, ForbiddenError, NotFoundError } from "../../shared/_core/errors.js";
import { dbProcedure, router } from "../_core/trpc";
import {
  generateInviteCode,
  getPeerSummary,
  inviteExpiresAt,
  normalizeInviteCode,
  requireConnectionMember,
  requireVerifiedEmail,
  type PeerSummary,
} from "../authz";
import { canonicalPair, getConnectionBetween, isUniqueViolation, requireDb } from "../db";
import { deleteMediaKeysBestEffort } from "../storage";

export type ConnectionWithPeer = {
  id: string;
  acceptedAt: Date;
  peer: PeerSummary | null;
};

async function toConnectionWithPeer(
  db: Awaited<ReturnType<typeof requireDb>>,
  connection: { id: string; requesterId: string; recipientId: string; acceptedAt: Date },
  userId: string,
): Promise<ConnectionWithPeer> {
  const peerId = connection.requesterId === userId ? connection.recipientId : connection.requesterId;
  return { id: connection.id, acceptedAt: connection.acceptedAt, peer: await getPeerSummary(db, peerId) };
}

export const connectionsRouter = router({
  createInvite: dbProcedure.mutation(async ({ ctx }) => {
    const db = await requireDb();
    await requireVerifiedEmail(db, ctx.user.id);
    const existing = await db.select({ id: connections.id }).from(connections)
      .where(or(eq(connections.requesterId, ctx.user.id), eq(connections.recipientId, ctx.user.id)))
      .limit(1);
    if (existing[0]) throw ConflictError("You already have a partner connection");
    await db.update(connectionInvites)
      .set({ status: "revoked" })
      .where(and(eq(connectionInvites.createdBy, ctx.user.id), eq(connectionInvites.status, "pending")));
    for (let attempt = 0; attempt < 5; attempt += 1) {
      try {
        const [invite] = await db.insert(connectionInvites)
          .values({ code: generateInviteCode(), createdBy: ctx.user.id, status: "pending", expiresAt: inviteExpiresAt() })
          .returning({ id: connectionInvites.id, code: connectionInvites.code, expiresAt: connectionInvites.expiresAt, createdAt: connectionInvites.createdAt });
        return invite;
      } catch (error) {
        if (!isUniqueViolation(error) || attempt === 4) throw error;
      }
    }
    throw new Error("Could not generate an invite code");
  }),

  myInvites: dbProcedure.query(async ({ ctx }) => {
    const db = await requireDb();
    return db.select({
      id: connectionInvites.id,
      code: connectionInvites.code,
      status: connectionInvites.status,
      expiresAt: connectionInvites.expiresAt,
      respondedAt: connectionInvites.respondedAt,
      createdAt: connectionInvites.createdAt,
    }).from(connectionInvites)
      .where(eq(connectionInvites.createdBy, ctx.user.id))
      .orderBy(desc(connectionInvites.createdAt))
      .limit(20);
  }),

  acceptInvite: dbProcedure.input(z.object({ code: z.string().trim().min(1).max(32) })).mutation(async ({ ctx, input }) => {
    const db = await requireDb();
    await requireVerifiedEmail(db, ctx.user.id);
    const code = normalizeInviteCode(input.code);
    const found = await db.select().from(connectionInvites).where(eq(connectionInvites.code, code)).limit(1);
    const invite = found[0];
    if (!invite) throw NotFoundError("That invite code is not valid");
    if (invite.status !== "pending") throw ConflictError("That invite has already been used");
    if (invite.expiresAt.getTime() < Date.now()) {
      await db.update(connectionInvites).set({ status: "expired" }).where(eq(connectionInvites.id, invite.id));
      throw ConflictError("That invite has expired");
    }
    if (invite.createdBy === ctx.user.id) throw ForbiddenError("You cannot accept your own invite");
    if (await getConnectionBetween(invite.createdBy, ctx.user.id)) throw ConflictError("You are already connected");
    const accepterConnections = await db.select({ id: connections.id }).from(connections)
      .where(or(eq(connections.requesterId, ctx.user.id), eq(connections.recipientId, ctx.user.id)))
      .limit(1);
    if (accepterConnections[0]) throw ConflictError("You already have a partner connection");
    const creatorConnections = await db.select({ id: connections.id }).from(connections)
      .where(or(eq(connections.requesterId, invite.createdBy), eq(connections.recipientId, invite.createdBy)))
      .limit(1);
    if (creatorConnections[0]) throw ConflictError("That invite is no longer valid");
    const [requesterId, recipientId] = canonicalPair(invite.createdBy, ctx.user.id);
    const connection = await db.transaction(async (tx) => {
      await tx.update(connectionInvites)
        .set({ status: "accepted", recipientId: ctx.user.id, respondedAt: new Date() })
        .where(and(eq(connectionInvites.id, invite.id), eq(connectionInvites.status, "pending")));
      const [created] = await tx.insert(connections).values({ requesterId, recipientId }).returning();
      return created;
    });
    return toConnectionWithPeer(db, connection, ctx.user.id);
  }),

  declineInvite: dbProcedure.input(z.object({ code: z.string().trim().min(1).max(32) })).mutation(async ({ ctx, input }) => {
    const db = await requireDb();
    const code = normalizeInviteCode(input.code);
    const found = await db.select().from(connectionInvites).where(eq(connectionInvites.code, code)).limit(1);
    const invite = found[0];
    if (!invite || invite.status !== "pending" || invite.expiresAt.getTime() < Date.now()) {
      throw NotFoundError("That invite code is not valid");
    }
    if (invite.createdBy === ctx.user.id) throw ForbiddenError("You cannot decline your own invite");
    await db.update(connectionInvites)
      .set({ status: "declined", recipientId: ctx.user.id, respondedAt: new Date() })
      .where(and(eq(connectionInvites.id, invite.id), eq(connectionInvites.status, "pending")));
    return { success: true } as const;
  }),

  revokeInvite: dbProcedure.input(z.object({ inviteId: z.string().uuid() })).mutation(async ({ ctx, input }) => {
    const db = await requireDb();
    const found = await db.select().from(connectionInvites)
      .where(and(eq(connectionInvites.id, input.inviteId), eq(connectionInvites.createdBy, ctx.user.id)))
      .limit(1);
    if (!found[0]) throw NotFoundError("Invite not found");
    if (found[0].status !== "pending") throw ConflictError("Only pending invites can be revoked");
    await db.update(connectionInvites).set({ status: "revoked" }).where(eq(connectionInvites.id, input.inviteId));
    return { success: true } as const;
  }),

  list: dbProcedure.query(async ({ ctx }) => {
    const db = await requireDb();
    const rows = await db.select().from(connections)
      .where(or(eq(connections.requesterId, ctx.user.id), eq(connections.recipientId, ctx.user.id)))
      .orderBy(desc(connections.acceptedAt));
    return Promise.all(rows.map((row) => toConnectionWithPeer(db, row, ctx.user.id)));
  }),

  remove: dbProcedure.input(z.object({ connectionId: z.string().uuid() })).mutation(async ({ ctx, input }) => {
    const db = await requireDb();
    const connection = await requireConnectionMember(db, input.connectionId, ctx.user.id);
    const chatKeys = await db.select({ storageKey: messageAttachments.storageKey })
      .from(messageAttachments)
      .innerJoin(messages, eq(messages.id, messageAttachments.messageId))
      .innerJoin(conversations, eq(conversations.id, messages.conversationId))
      .where(eq(conversations.connectionId, input.connectionId));
    const galleryKeys = await db.select({ storageKey: galleryPhotos.storageKey })
      .from(galleryPhotos)
      .where(eq(galleryPhotos.connectionId, input.connectionId));
    await db.transaction(async (tx) => {
      await tx.delete(conversations).where(eq(conversations.connectionId, input.connectionId));
      await tx.delete(galleryPhotos).where(eq(galleryPhotos.connectionId, input.connectionId));
      await tx.delete(connections).where(eq(connections.id, input.connectionId));
      await tx.update(profiles)
        .set({ avatarDekConnection: null })
        .where(inArray(profiles.userId, [connection.requesterId, connection.recipientId]));
    });
    await deleteMediaKeysBestEffort([...chatKeys, ...galleryKeys].map((row) => row.storageKey));
    return { success: true } as const;
  }),
});
