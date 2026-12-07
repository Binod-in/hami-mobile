import { readdirSync, readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Pool as PgPool } from "pg";
import { DataType, newDb } from "pg-mem";
import { drizzle } from "drizzle-orm/node-postgres";
import { bytesToBase64Url, deriveIdentityKeypair, derivePersonalKey, generateRecoveryPhrase, seedFromPhrase } from "../../shared/crypto";
import { appRouter } from "../../server/routers";
import { setDbOverride } from "../../server/db";
import * as schema from "../../drizzle/schema";
import * as relations from "../../drizzle/relations";
import { __clearRateLimits } from "../../server/rateLimit";
import { __clearMailbox } from "../../server/auth/mailer";
import { wrapPoolForDrizzle } from "./drizzle-pgmem";

const here = dirname(fileURLToPath(import.meta.url));
const drizzleDir = join(here, "..", "..", "drizzle");

export type TestContext = {
  pool: { query: (text: string, values?: unknown[]) => Promise<{ rows: Array<Record<string, never>> }>; end: () => Promise<void> | void };
  callerFor: (userId: string) => ReturnType<typeof appRouter.createCaller>;
};

function mockReqRes() {
  const cookies: Array<{ name: string; value: string }> = [];
  const cleared: string[] = [];
  return {
    req: { protocol: "https", headers: {}, ip: "127.0.0.1", socket: {} },
    res: {
      cookie: (name: string, value: string) => void cookies.push({ name, value }),
      clearCookie: (name: string) => void cleared.push(name),
    },
    cookies,
    cleared,
  };
}

export function callerForUser(user: {
  id: string;
  openId: string;
  email: string | null;
  name?: string | null;
  loginMethod?: string | null;
  emailVerified?: boolean;
}): { caller: ReturnType<typeof appRouter.createCaller>; cookies: Array<{ name: string; value: string }>; cleared: string[] } {
  const { req, res, cookies, cleared } = mockReqRes();
  const caller = appRouter.createCaller({
    user: {
      id: user.id,
      openId: user.openId,
      email: user.email,
      name: user.name ?? null,
      loginMethod: user.loginMethod ?? "email",
      role: "user",
      passwordHash: null,
      emailVerifiedAt: user.emailVerified ? new Date() : null,
      createdAt: new Date(),
      updatedAt: new Date(),
      lastSignedIn: new Date(),
    },
    req,
    res,
    authMethod: "bearer",
    origin: null,
  } as never);
  return { caller, cookies, cleared };
}

export async function setupTestDb(): Promise<TestContext> {
  const mem = newDb();
  mem.public.registerFunction({
    name: "gen_random_uuid",
    returns: DataType.uuid,
    implementation: () => randomUUID(),
    impure: true,
  });
  const { Pool } = mem.adapters.createPg();
  const pool = new Pool();
  const files = readdirSync(drizzleDir).filter((file) => file.endsWith(".sql")).sort();
  for (const file of files) {
    const sql = readFileSync(join(drizzleDir, file), "utf8");
    for (const statement of sql.split("--> statement-breakpoint").map((part) => part.trim()).filter(Boolean)) {
      await pool.query(statement);
    }
  }
  const wrapped = wrapPoolForDrizzle(pool as never);
  const db = drizzle(wrapped as unknown as PgPool, { schema: { ...schema, ...relations } });
  setDbOverride(db);
  await __clearRateLimits();
  __clearMailbox();
  return {
    pool: pool as never,
    callerFor: (userId: string) =>
      callerForUser({ id: userId, openId: `test:${userId}`, email: null }).caller,
  };
}

export async function teardownTestDb(pool: { end: () => Promise<void> | void }): Promise<void> {
  setDbOverride(null);
  await pool.end();
}

export type TestRing = { seed: Uint8Array; publicKey: string; secretKey: Uint8Array; personal: Uint8Array };

/** Creates verified users A+B (connected, keys published) and C (stranger) plus their private conversation. */
export async function setupConnectedPair(pool: TestContext["pool"]) {
  const makeRing = (): TestRing => {
    const { phrase } = generateRecoveryPhrase();
    const seed = seedFromPhrase(phrase);
    const pair = deriveIdentityKeypair(seed);
    return { seed, publicKey: bytesToBase64Url(pair.publicKey), secretKey: pair.secretKey, personal: derivePersonalKey(seed) };
  };
  const a = await insertTestUser(pool, { email: "a-pair@example.com", verified: true });
  const b = await insertTestUser(pool, { email: "b-pair@example.com", verified: true });
  const c = await insertTestUser(pool, { email: "c-stranger@example.com", verified: true });
  const ac = callerForUser({ id: a.id, openId: `test:${a.id}`, email: a.email }).caller;
  const bc = callerForUser({ id: b.id, openId: `test:${b.id}`, email: b.email }).caller;
  const cc = callerForUser({ id: c.id, openId: `test:${c.id}`, email: c.email }).caller;
  const ringA = makeRing();
  const ringB = makeRing();
  await ac.keys.publish({ publicKey: ringA.publicKey });
  await bc.keys.publish({ publicKey: ringB.publicKey });
  const invite = await ac.connections.createInvite();
  const connection = await bc.connections.acceptInvite({ code: invite.code });
  const conv = await ac.conversations.ensurePrivate({ connectionId: connection.id });
  return { a, b, c, ac, bc, cc, ringA, ringB, connection, conversationId: conv.conversationId };
}

/** Inserts a user row directly (fast path for tests that don't exercise registration). */
export async function insertTestUser(
  pool: TestContext["pool"],
  input: { id?: string; email?: string; verified?: boolean; name?: string },
): Promise<{ id: string; email: string }> {
  const id = input.id ?? randomUUID();
  const email = (input.email ?? `user-${id.slice(0, 8)}@example.com`).toLowerCase();
  await pool.query(
    "INSERT INTO users (id, open_id, name, email, email_verified_at, login_method) VALUES ($1, $2, $3, $4, $5, 'email')",
    [id, `test:${id}`, input.name ?? "Test User", email, input.verified ? new Date() : null],
  );
  return { id, email };
}

