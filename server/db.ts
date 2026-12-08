import { and, desc, eq, lt, or } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import {
  connections,
  conversationMembers,
  conversations,
  galleryPhotos,
  InsertProfile,
  InsertUser,
  memories,
  memoryAttachments,
  messageAttachments,
  messages,
  profiles,
  users,
} from "../drizzle/schema";
import * as schema from "../drizzle/schema";
import * as relations from "../drizzle/relations";
import { DatabaseNotConfiguredError, ForbiddenError } from "../shared/_core/errors.js";
import { ENV } from "./_core/env";

const fullSchema = { ...schema, ...relations };
export type Database = ReturnType<typeof drizzle<typeof fullSchema>>;
export type DbTransaction = Parameters<Parameters<Database["transaction"]>[0]>[0];
export type DbExecutor = Database | DbTransaction;

let _pool: Pool | null = null;
let _db: Database | null = null;
let _override: Database | null = null;
let _warnedMissingUrl = false;

/** Test seam: replaces the pooled handle (e.g. with an in-memory database). Pass null to restore. */
export function setDbOverride(db: Database | null): void {
  _override = db;
}

/** True when the error is a PostgreSQL unique-violation (SQLSTATE 23505), possibly wrapped by Drizzle. */
export function isUniqueViolation(error: unknown): boolean {
  const direct = (error as { code?: string })?.code;
  if (direct === "23505") return true;
  const cause = (error as { cause?: { code?: string } })?.cause;
  return cause?.code === "23505";
}

export async function getDb(): Promise<Database | null> {
  if (_override) return _override;
  if (_db) return _db;
  if (!process.env.DATABASE_URL) {
    if (!_warnedMissingUrl) {
      _warnedMissingUrl = true;
      console.warn("[Database] DATABASE_URL is not set; database-backed features are disabled.");
    }
    return null;
  }
  try {
    const requestedMax = Number(process.env.PG_POOL_MAX ?? 10);
    const max = Number.isFinite(requestedMax) ? Math.min(Math.max(Math.floor(requestedMax), 1), 50) : 10;
    const idleTimeoutMillis = Number(process.env.PG_POOL_IDLE_MS ?? 30_000) || 30_000;
    _pool = new Pool({
      connectionString: process.env.DATABASE_URL,
      max,
      idleTimeoutMillis,
      connectionTimeoutMillis: 5_000,
    });
    _pool.on("error", (error) => console.error("[Database] pool error:", error));
    console.info(`[Database] pool ready (max ${max} connections)`);
    _db = drizzle(_pool, { schema: fullSchema });
  } catch (error) {
    console.warn("[Database] Failed to connect:", error);
    _db = null;
  }
  return _db;
}

/** Returns the database or throws an explicit "not configured" error. */
export async function requireDb(): Promise<Database> {
  const db = await getDb();
  if (!db) throw DatabaseNotConfiguredError();
  return db;
}

export async function upsertUser(user: InsertUser): Promise<void> {
  if (!user.openId) throw new Error("User openId is required for upsert");
  const db = await getDb();
  if (!db) return;
  const values: InsertUser = { openId: user.openId };
  const updateSet: Record<string, unknown> = {};
  const textFields = ["name", "email", "loginMethod"] as const;
  for (const field of textFields) {
    if (user[field] !== undefined) {
      values[field] = user[field] ?? null;
      updateSet[field] = user[field] ?? null;
    }
  }
  if (user.lastSignedIn !== undefined) { values.lastSignedIn = user.lastSignedIn; updateSet.lastSignedIn = user.lastSignedIn; }
  if (user.role !== undefined) { values.role = user.role; updateSet.role = user.role; }
  else if (user.openId === ENV.ownerOpenId) { values.role = "admin"; updateSet.role = "admin"; }
  values.lastSignedIn ??= new Date();
  updateSet.lastSignedIn ??= new Date();
  await db.insert(users).values(values).onConflictDoUpdate({ target: users.openId, set: updateSet });
}

export async function getUserByOpenId(openId: string) {
  const db = await getDb();
  if (!db) return undefined;
  const result = await db.select().from(users).where(eq(users.openId, openId)).limit(1);
  return result[0];
}

export async function getUserById(id: string) {
  const db = await getDb();
  if (!db) return undefined;
  const result = await db.select().from(users).where(eq(users.id, id)).limit(1);
  return result[0];
}

export async function getUserByEmail(email: string) {
  const db = await getDb();
  if (!db) return undefined;
  const result = await db.select().from(users).where(eq(users.email, email.toLowerCase())).limit(1);
  return result[0];
}

export async function getProfile(userId: string) {
  const db = await getDb();
  if (!db) return undefined;
  const result = await db.select().from(profiles).where(eq(profiles.userId, userId)).limit(1);
  return result[0];
}

export async function upsertProfile(profile: InsertProfile) {
  const db = await requireDb();
  await db.insert(profiles).values(profile).onConflictDoUpdate({
    target: profiles.userId,
    set: {
      username: profile.username,
      displayName: profile.displayName,
      connectionMode: profile.connectionMode,
      avatarUrl: profile.avatarUrl ?? null,
      bio: profile.bio ?? null,
      city: profile.city ?? null,
      timezone: profile.timezone ?? null,
      dobPersonal: profile.dobPersonal ?? null,
      dobConnection: profile.dobConnection ?? null,
    },
  });
  return getProfile(profile.userId);
}

/** Canonical ordering for a connection pair so (A,B) and (B,A) map to one row. */
export function canonicalPair(a: string, b: string): [requesterId: string, recipientId: string] {
  return a < b ? [a, b] : [b, a];
}

export async function getConnectionBetween(a: string, b: string) {
  const db = await requireDb();
  const [requesterId, recipientId] = canonicalPair(a, b);
  const result = await db.select().from(connections)
    .where(and(eq(connections.requesterId, requesterId), eq(connections.recipientId, recipientId)))
    .limit(1);
  return result[0];
}

export async function isConnectionMember(connectionId: string, userId: string): Promise<boolean> {
  const db = await requireDb();
  const result = await db.select({ id: connections.id }).from(connections)
    .where(and(
      eq(connections.id, connectionId),
      or(eq(connections.requesterId, userId), eq(connections.recipientId, userId)),
    ))
    .limit(1);
  return Boolean(result[0]);
}

export async function getOrCreatePersonalConversation(userId: string): Promise<string> {
  const db = await requireDb();
  const find = () => db.select({ id: conversations.id })
    .from(conversations)
    .where(eq(conversations.personalOwnerId, userId))
    .limit(1);
  let existing = await find();
  if (!existing[0]) {
    await db.insert(conversations)
      .values({ kind: "personal", personalOwnerId: userId, title: "Private home", createdBy: userId })
      .onConflictDoNothing({ target: conversations.personalOwnerId });
    existing = await find();
  }
  if (!existing[0]) throw new Error("Personal conversation could not be created");
  await db.insert(conversationMembers).values({ conversationId: existing[0].id, userId }).onConflictDoNothing();
  return existing[0].id;
}

export async function isConversationMember(userId: string, conversationId: string): Promise<boolean> {
  const db = await requireDb();
  const result = await db.select({ id: conversationMembers.id })
    .from(conversationMembers)
    .where(and(eq(conversationMembers.userId, userId), eq(conversationMembers.conversationId, conversationId)))
    .limit(1);
  return Boolean(result[0]);
}

export type MessageCursor = { createdAt: Date; id: string };

export async function listMessages(
  userId: string,
  options: { conversationId?: string; limit?: number; before?: MessageCursor } = {},
) {
  const db = await requireDb();
  const conversationId = options.conversationId ?? await getOrCreatePersonalConversation(userId);
  if (options.conversationId && !(await isConversationMember(userId, conversationId))) {
    throw ForbiddenError("Not a member of this conversation");
  }
  const limit = Math.min(Math.max(options.limit ?? 200, 1), 200);
  const conditions = [eq(messages.conversationId, conversationId)];
  if (options.before) {
    conditions.push(or(
      lt(messages.createdAt, options.before.createdAt),
      and(eq(messages.createdAt, options.before.createdAt), lt(messages.id, options.before.id)),
    )!);
  }
  const rows = await db.select({ message: messages, attachment: messageAttachments })
    .from(messages)
    .leftJoin(messageAttachments, eq(messageAttachments.messageId, messages.id))
    .where(and(...conditions))
    .orderBy(desc(messages.createdAt), desc(messages.id))
    .limit(limit);
  return rows.reverse().map((row) => ({ ...row.message, attachment: row.attachment }));
}

export async function createTextMessage(userId: string, body: string, conversationId?: string, kind: "text" | "event" = "text") {
  const db = await requireDb();
  const targetId = conversationId ?? await getOrCreatePersonalConversation(userId);
  if (conversationId && !(await isConversationMember(userId, conversationId))) {
    throw ForbiddenError("Not a member of this conversation");
  }
  const [created] = await db.insert(messages)
    .values({ conversationId: targetId, senderId: userId, body, kind })
    .returning();
  return { ...created, attachment: null };
}

export async function createImageMessage(
  userId: string,
  body: string | null,
  attachment: { storageKey: string; mimeType: string; byteSize: number; wrappedDek: string; width?: number; height?: number; durationMs?: number },
  conversationId?: string,
) {
  const db = await requireDb();
  const targetId = conversationId ?? await getOrCreatePersonalConversation(userId);
  if (conversationId && !(await isConversationMember(userId, conversationId))) {
    throw ForbiddenError("Not a member of this conversation");
  }
  const kind = attachment.mimeType.startsWith("video/") ? "video" as const : attachment.mimeType.startsWith("audio/") ? "voice" as const : "image" as const;
  const [created] = await db.insert(messages)
    .values({ conversationId: targetId, senderId: userId, body, kind })
    .returning();
  const [stored] = await db.insert(messageAttachments).values({ messageId: created.id, ...attachment }).returning();
  return { ...created, attachment: stored };
}

export type MediaAccess = { scope: "chat" | "memory" | "gallery" | "avatar" } | null;

/**
 * Authorization lookup for a media object key. Returns the scope when
 * `userId` may view the object, otherwise null. Never throws for
 * unauthorized viewers so routes can map null to 404 (no key oracle).
 */
export async function getMediaViewerAccess(userId: string, storageKey: string): Promise<MediaAccess> {
  const db = await requireDb();
  const chatRows = await db.select({
    conversationId: messages.conversationId,
  })
    .from(messageAttachments)
    .innerJoin(messages, eq(messages.id, messageAttachments.messageId))
    .where(eq(messageAttachments.storageKey, storageKey))
    .limit(1);
  if (chatRows[0] && await isConversationMember(userId, chatRows[0].conversationId)) return { scope: "chat" };

  const memoryRows = await db.select({
    authorId: memories.authorId,
    connectionId: memories.connectionId,
  })
    .from(memoryAttachments)
    .innerJoin(memories, eq(memories.id, memoryAttachments.memoryId))
    .where(eq(memoryAttachments.storageKey, storageKey))
    .limit(1);
  if (memoryRows[0]) {
    const memory = memoryRows[0];
    if (memory.authorId === userId) return { scope: "memory" };
    if (memory.connectionId && await isConnectionMember(memory.connectionId, userId)) return { scope: "memory" };
    return null;
  }

  const galleryRows = await db.select({ connectionId: galleryPhotos.connectionId })
    .from(galleryPhotos)
    .where(eq(galleryPhotos.storageKey, storageKey))
    .limit(1);
  if (galleryRows[0]) {
    return (await isConnectionMember(galleryRows[0].connectionId, userId)) ? { scope: "gallery" } : null;
  }

  const avatarRows = await db.select({ userId: profiles.userId })
    .from(profiles)
    .where(eq(profiles.avatarStorageKey, storageKey))
    .limit(1);
  if (avatarRows[0]) {
    if (avatarRows[0].userId === userId) return { scope: "avatar" };
    return (await getConnectionBetween(avatarRows[0].userId, userId)) ? { scope: "avatar" } : null;
  }

  return null;
}
