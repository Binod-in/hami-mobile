// Shared ownership and authorization checks for every domain router.
//
// Every helper takes the session user id as the authority. Client-supplied
// ids are only ever resource selectors: they choose WHICH row, never WHO
// is asking. Helpers throw ForbiddenError / NotFoundError / BadRequestError
// (mapped to tRPC codes by the procedure middleware).

import { and, eq, or } from "drizzle-orm";
import { randomBytes } from "node:crypto";
import {
  connections,
  conversationMembers,
  conversations,
  profiles,
  relationships,
  userKeys,
  users,
  type Connection,
} from "../drizzle/schema";
import { BadRequestError, ForbiddenError, NotFoundError } from "../shared/_core/errors.js";
import { canonicalPair, type DbExecutor } from "./db";

export type PeerSummary = {
  userId: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  avatarStorageKey: string | null;
  avatarDekConnection: string | null;
  identityPublicKey: string | null;
  dateOfBirth: string | null;
};

export async function requireConnectionMember(
  db: DbExecutor,
  connectionId: string,
  userId: string,
): Promise<Connection> {
  const rows = await db.select().from(connections)
    .where(and(
      eq(connections.id, connectionId),
      or(eq(connections.requesterId, userId), eq(connections.recipientId, userId)),
    ))
    .limit(1);
  if (!rows[0]) throw ForbiddenError("You do not have access to this connection");
  return rows[0];
}

/** Requires an accepted connection between the session user and `peerId`. */
export async function requirePeer(
  db: DbExecutor,
  userId: string,
  peerId: string,
): Promise<{ connection: Connection }> {
  if (peerId === userId) throw BadRequestError("Choose someone other than yourself");
  const [requesterId, recipientId] = canonicalPair(userId, peerId);
  const rows = await db.select().from(connections)
    .where(and(eq(connections.requesterId, requesterId), eq(connections.recipientId, recipientId)))
    .limit(1);
  if (!rows[0]) throw ForbiddenError("You are not connected with this person");
  return { connection: rows[0] };
}

export async function requireConversationMember(db: DbExecutor, conversationId: string, userId: string) {
  const rows = await db.select({ id: conversationMembers.id }).from(conversationMembers)
    .where(and(eq(conversationMembers.conversationId, conversationId), eq(conversationMembers.userId, userId)))
    .limit(1);
  if (!rows[0]) throw ForbiddenError("You are not a member of this conversation");
  return rows[0];
}

/**
 * Media gate: membership plus an accepted partner connection. Personal
 * (solo) conversations have no connectionId, so every media surface that
 * calls this — chat photos/videos/voice, gallery uploads — rejects solo
 * accounts before touching storage.
 */
export async function requireCoupleConversation(db: DbExecutor, conversationId: string, userId: string) {
  await requireConversationMember(db, conversationId, userId);
  const rows = await db.select({ connectionId: conversations.connectionId }).from(conversations)
    .where(eq(conversations.id, conversationId))
    .limit(1);
  if (!rows[0]?.connectionId) throw ForbiddenError("Connect with your partner to share media");
  return rows[0];
}

export async function myConnectionIds(db: DbExecutor, userId: string): Promise<string[]> {
  const rows = await db.select({ id: connections.id }).from(connections)
    .where(or(eq(connections.requesterId, userId), eq(connections.recipientId, userId)));
  return rows.map((row) => row.id);
}

/**
 * Per-request peer-summary cache: list endpoints resolve the same few
 * authors repeatedly, so memoize within one call instead of querying N+1.
 */
export function cachedPeerSummaries(db: DbExecutor): (peerUserId: string) => Promise<PeerSummary | null> {
  const cache = new Map<string, Promise<PeerSummary | null>>();
  return (peerUserId: string) => {
    let pending = cache.get(peerUserId);
    if (!pending) {
      pending = getPeerSummary(db, peerUserId);
      cache.set(peerUserId, pending);
    }
    return pending;
  };
}

export async function getPeerSummary(db: DbExecutor, peerUserId: string): Promise<PeerSummary | null> {
  const rows = await db.select({
    userId: profiles.userId,
    username: profiles.username,
    displayName: profiles.displayName,
    avatarUrl: profiles.avatarUrl,
    avatarStorageKey: profiles.avatarStorageKey,
    avatarDekConnection: profiles.avatarDekConnection,
    identityPublicKey: userKeys.identityPublicKey,
    dateOfBirth: profiles.dobConnection,
  }).from(profiles)
    .leftJoin(userKeys, eq(userKeys.userId, profiles.userId))
    .where(eq(profiles.userId, peerUserId))
    .limit(1);
  if (rows[0]) return rows[0];
  const fallback = await db.select({ id: users.id, name: users.name }).from(users).where(eq(users.id, peerUserId)).limit(1);
  if (!fallback[0]) return null;
  const key = await db.select({ identityPublicKey: userKeys.identityPublicKey }).from(userKeys).where(eq(userKeys.userId, peerUserId)).limit(1);
  return {
    userId: peerUserId,
    username: "",
    displayName: fallback[0].name ?? "Someone",
    avatarUrl: null,
    avatarStorageKey: null,
    avatarDekConnection: null,
    identityPublicKey: key[0]?.identityPublicKey ?? null,
    dateOfBirth: null,
  };
}

export async function requireVerifiedEmail(db: DbExecutor, userId: string): Promise<void> {
  const rows = await db.select({ emailVerifiedAt: users.emailVerifiedAt }).from(users).where(eq(users.id, userId)).limit(1);
  if (!rows[0]?.emailVerifiedAt) throw ForbiddenError("Verify your email address to connect with your partner");
}

export async function requireRelationshipOfMember(db: DbExecutor, relationshipId: string, userId: string) {
  const rows = await db.select().from(relationships).where(eq(relationships.id, relationshipId)).limit(1);
  if (!rows[0]) throw NotFoundError("Relationship not found");
  await requireConnectionMember(db, rows[0].connectionId, userId);
  return rows[0];
}

const INVITE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const INVITE_CODE_PREFIX = "HAMI-";
export const INVITE_TTL_DAYS = 7;

export function generateInviteCode(): string {
  const bytes = randomBytes(6);
  let suffix = "";
  for (const byte of bytes) suffix += INVITE_ALPHABET[byte % INVITE_ALPHABET.length];
  return `${INVITE_CODE_PREFIX}${suffix}`;
}

export function normalizeInviteCode(raw: string): string {
  const compact = raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (compact.length === 6) return `${INVITE_CODE_PREFIX}${compact}`;
  if (compact.length === 10 && compact.startsWith("HAMI")) return `HAMI-${compact.slice(4)}`;
  throw BadRequestError("That invite code is not valid");
}

export function inviteExpiresAt(from = new Date()): Date {
  return new Date(from.getTime() + INVITE_TTL_DAYS * 86_400_000);
}

/** Strict YYYY-MM-DD calendar-date parsing shared by relationships and important dates. */
export function parseCalendarDate(raw: string): Date {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw.trim());
  if (!match) throw BadRequestError("Use a date in YYYY-MM-DD format");
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
    throw BadRequestError("Use a real calendar date");
  }
  return date;
}
