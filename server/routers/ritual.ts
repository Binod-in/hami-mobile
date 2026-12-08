import { createHash } from "node:crypto";
import { and, count, desc, eq, gte, lt, sql } from "drizzle-orm";
import { z } from "zod";
import {
  connections,
  coupleQuestions,
  coupleVisits,
  dailyUpdates,
  profiles,
  questionAnswers,
  questionBank,
} from "../../drizzle/schema";
import { ciphertextField, ENVELOPE_CT_LIMITS } from "../../shared/crypto.js";
import { ConflictError, ForbiddenError } from "../../shared/_core/errors.js";
import { dbProcedure, router } from "../_core/trpc";
import { myConnectionIds, parseCalendarDate } from "../authz";
import { addDaysToLabel, currentSharedLabel, labelDayStart, localDateLabel } from "../coupleDay";
import { isUniqueViolation, requireDb } from "../db";
import { checkRateLimit, rateLimitKey } from "../rateLimit";

const NO_CONNECTION = "Connect with your partner to unlock the daily ritual";
const STREAK_LOOKBACK_DAYS = 400;

type RitualConnection = { id: string; requesterId: string; recipientId: string };

async function firstConnection(db: Awaited<ReturnType<typeof requireDb>>, userId: string): Promise<RitualConnection | null> {
  const ids = await myConnectionIds(db, userId);
  if (!ids[0]) return null;
  const rows = await db.select().from(connections).where(eq(connections.id, ids[0])).limit(1);
  return rows[0] ?? null;
}

async function memberTimezones(
  db: Awaited<ReturnType<typeof requireDb>>,
  connection: RitualConnection,
): Promise<{ requester: string | null; recipient: string | null }> {
  const rows = await db.select({ userId: profiles.userId, timezone: profiles.timezone }).from(profiles)
    .where(sql`${profiles.userId} IN (${connection.requesterId}, ${connection.recipientId})`);
  const byId = new Map(rows.map((row) => [row.userId, row.timezone]));
  return { requester: byId.get(connection.requesterId) ?? null, recipient: byId.get(connection.recipientId) ?? null };
}

async function todayStartFor(
  db: Awaited<ReturnType<typeof requireDb>>,
  connection: RitualConnection,
  now: Date,
): Promise<Date> {
  const timezones = await memberTimezones(db, connection);
  const label = currentSharedLabel(timezones.requester, timezones.recipient, now);
  return labelDayStart(label);
}

/** Deterministic per-couple bank order: sha256(bankId + connectionId). */
async function orderedBankIds(db: Awaited<ReturnType<typeof requireDb>>, connectionId: string): Promise<string[]> {
  const rows = await db.select({ id: questionBank.id }).from(questionBank).where(eq(questionBank.active, true));
  return rows
    .map((row) => row.id)
    .sort((a, b) => {
      const ha = createHash("sha256").update(`${a}:${connectionId}`).digest("hex");
      const hb = createHash("sha256").update(`${b}:${connectionId}`).digest("hex");
      return ha < hb ? -1 : ha > hb ? 1 : 0;
    });
}

async function findOrCreateAssignment(
  db: Awaited<ReturnType<typeof requireDb>>,
  connectionId: string,
  dayStart: Date,
) {
  const existing = await db.select().from(coupleQuestions)
    .where(and(eq(coupleQuestions.connectionId, connectionId), eq(coupleQuestions.dayStart, dayStart)))
    .limit(1);
  if (existing[0]) return existing[0];
  const bankIds = await orderedBankIds(db, connectionId);
  if (bankIds.length === 0) throw new Error("Question bank is empty");
  const [{ value: assigned }] = await db.select({ value: count() }).from(coupleQuestions)
    .where(eq(coupleQuestions.connectionId, connectionId));
  const bankId = bankIds[Number(assigned) % bankIds.length] as string;
  try {
    const [created] = await db.insert(coupleQuestions).values({ connectionId, dayStart, bankId }).returning();
    return created;
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
    const raced = await db.select().from(coupleQuestions)
      .where(and(eq(coupleQuestions.connectionId, connectionId), eq(coupleQuestions.dayStart, dayStart)))
      .limit(1);
    if (!raced[0]) throw error;
    return raced[0];
  }
}

type GatedDay = {
  dayStart: Date;
  question: { id: string; category: string; textEn: string; textNe: string };
  myAnswer: string | null;
  partnerAnswered: boolean;
  partnerAnswer: string | null;
  revealed: boolean;
};

async function gatedDay(
  db: Awaited<ReturnType<typeof requireDb>>,
  userId: string,
  assignment: { id: string; dayStart: Date; bankId: string },
): Promise<GatedDay> {
  const bank = await db.select().from(questionBank).where(eq(questionBank.id, assignment.bankId)).limit(1);
  const answers = await db.select().from(questionAnswers).where(eq(questionAnswers.coupleQuestionId, assignment.id));
  const mine = answers.find((row) => row.authorId === userId) ?? null;
  const partner = answers.find((row) => row.authorId !== userId) ?? null;
  // Blind reveal, enforced here on the server: the partner's ciphertext is
  // never returned until both partners have answered.
  const revealed = Boolean(mine && partner);
  return {
    dayStart: assignment.dayStart,
    question: { id: bank[0]?.id ?? assignment.bankId, category: bank[0]?.category ?? "fun", textEn: bank[0]?.textEn ?? "", textNe: bank[0]?.textNe ?? "" },
    myAnswer: mine?.answerCipher ?? null,
    partnerAnswered: Boolean(partner),
    partnerAnswer: revealed ? (partner?.answerCipher ?? null) : null,
    revealed,
  };
}

const dateOnly = (value: Date): string => value.toISOString().slice(0, 10);

export const ritualRouter = router({
  today: dbProcedure.query(async ({ ctx }) => {
    const db = await requireDb();
    const connection = await firstConnection(db, ctx.user.id);
    if (!connection) return { connected: false as const };
    const dayStart = await todayStartFor(db, connection, new Date());
    const assignment = await findOrCreateAssignment(db, connection.id, dayStart);
    return { connected: true as const, connectionId: connection.id, ...(await gatedDay(db, ctx.user.id, assignment)) };
  }),

  answer: dbProcedure.input(z.object({ answer: ciphertextField(ENVELOPE_CT_LIMITS.answer) })).mutation(async ({ ctx, input }) => {
    await checkRateLimit(rateLimitKey("ritual-answer", ctx.user.id), 20, 3_600_000);
    const db = await requireDb();
    const connection = await firstConnection(db, ctx.user.id);
    if (!connection) throw ForbiddenError(NO_CONNECTION);
    const dayStart = await todayStartFor(db, connection, new Date());
    const assignment = await findOrCreateAssignment(db, connection.id, dayStart);
    try {
      await db.insert(questionAnswers).values({ coupleQuestionId: assignment.id, authorId: ctx.user.id, answerCipher: input.answer });
    } catch (error) {
      if (isUniqueViolation(error)) throw ConflictError("You already answered today's question");
      throw error;
    }
    const answers = await db.select({ authorId: questionAnswers.authorId }).from(questionAnswers)
      .where(eq(questionAnswers.coupleQuestionId, assignment.id));
    const authors = new Set(answers.map((row) => row.authorId));
    return { revealed: authors.has(connection.requesterId) && authors.has(connection.recipientId) };
  }),

  history: dbProcedure.input(z.object({ limit: z.number().int().min(1).max(60).optional() }).optional()).query(async ({ ctx, input }) => {
    const db = await requireDb();
    const connection = await firstConnection(db, ctx.user.id);
    if (!connection) return { connected: false as const, items: [] };
    const dayStart = await todayStartFor(db, connection, new Date());
    const rows = await db.select().from(coupleQuestions)
      .where(and(eq(coupleQuestions.connectionId, connection.id), lt(coupleQuestions.dayStart, dayStart)))
      .orderBy(desc(coupleQuestions.dayStart))
      .limit(input?.limit ?? 30);
    const items: GatedDay[] = [];
    for (const row of rows) items.push(await gatedDay(db, ctx.user.id, row));
    return { connected: true as const, items };
  }),

  visitGet: dbProcedure.query(async ({ ctx }) => {
    const db = await requireDb();
    const connection = await firstConnection(db, ctx.user.id);
    if (!connection) return { connected: false as const, visit: null, me: null, peer: null };
    const peerId = connection.requesterId === ctx.user.id ? connection.recipientId : connection.requesterId;
    const [visit, me, peer] = await Promise.all([
      db.select().from(coupleVisits).where(eq(coupleVisits.connectionId, connection.id)).limit(1),
      db.select({ city: profiles.city, timezone: profiles.timezone }).from(profiles).where(eq(profiles.userId, ctx.user.id)).limit(1),
      db.select({ displayName: profiles.displayName, city: profiles.city, timezone: profiles.timezone }).from(profiles).where(eq(profiles.userId, peerId)).limit(1),
    ]);
    return {
      connected: true as const,
      visit: visit[0] ? { date: dateOnly(visit[0].visitDate), place: visit[0].placeCipher, updatedAt: visit[0].updatedAt } : null,
      me: { city: me[0]?.city ?? null, timezone: me[0]?.timezone ?? null },
      peer: peer[0] ? { displayName: peer[0].displayName, city: peer[0].city ?? null, timezone: peer[0].timezone ?? null } : null,
    };
  }),

  visitSet: dbProcedure.input(z.object({
    date: z.string().trim().min(1).max(32),
    place: ciphertextField(ENVELOPE_CT_LIMITS.place).nullable().optional(),
  })).mutation(async ({ ctx, input }) => {
    const db = await requireDb();
    const connection = await firstConnection(db, ctx.user.id);
    if (!connection) throw ForbiddenError(NO_CONNECTION);
    const visitDate = parseCalendarDate(input.date);
    const earliest = new Date();
    earliest.setUTCHours(0, 0, 0, 0);
    earliest.setUTCDate(earliest.getUTCDate() - 1);
    if (visitDate.getTime() < earliest.getTime()) throw ConflictError("Choose today or a future date for your next visit");
    await db.insert(coupleVisits)
      .values({ connectionId: connection.id, visitDate, placeCipher: input.place ?? null, updatedBy: ctx.user.id })
      .onConflictDoUpdate({
        target: coupleVisits.connectionId,
        set: { visitDate, placeCipher: input.place ?? null, updatedBy: ctx.user.id, updatedAt: new Date() },
      });
    const [saved] = await db.select().from(coupleVisits).where(eq(coupleVisits.connectionId, connection.id)).limit(1);
    return { date: dateOnly(saved.visitDate), place: saved.placeCipher, updatedAt: saved.updatedAt };
  }),

  streak: dbProcedure.query(async ({ ctx }) => {
    const db = await requireDb();
    const connection = await firstConnection(db, ctx.user.id);
    if (!connection) return { connected: false as const, count: 0, frozen: false, todayComplete: false };
    const members = [connection.requesterId, connection.recipientId];
    const timezones = await memberTimezones(db, connection);
    const tzByMember = new Map([[connection.requesterId, timezones.requester], [connection.recipientId, timezones.recipient]]);
    const now = new Date();
    const currentLabel = currentSharedLabel(timezones.requester, timezones.recipient, now);
    const oldestLabel = addDaysToLabel(currentLabel, -(STREAK_LOOKBACK_DAYS - 1));
    const windowStart = labelDayStart(oldestLabel);
    // Updates carry instants; pad the fetch so actor-local labels near the
    // window edge are never cut off (local midnight lags UTC by up to a day).
    const updateWindowStart = new Date(windowStart.getTime() - 2 * 86_400_000);

    const answerRows = await db.select({ authorId: questionAnswers.authorId, dayStart: coupleQuestions.dayStart })
      .from(questionAnswers)
      .innerJoin(coupleQuestions, eq(coupleQuestions.id, questionAnswers.coupleQuestionId))
      .where(and(eq(coupleQuestions.connectionId, connection.id), gte(coupleQuestions.dayStart, windowStart)));
    const updateRows = await db.select({ authorId: dailyUpdates.authorId, occurredAt: dailyUpdates.occurredAt })
      .from(dailyUpdates)
      .where(and(eq(dailyUpdates.connectionId, connection.id), gte(dailyUpdates.occurredAt, updateWindowStart)));

    // Fair attribution: an answer counts toward its assignment's label; an
    // update counts toward its author's own local date. Only shared updates
    // (connectionId set) count — personal ones are invisible to the partner.
    const actorsByLabel = new Map<string, Set<string>>();
    const mark = (label: string, authorId: string) => {
      let set = actorsByLabel.get(label);
      if (!set) {
        set = new Set();
        actorsByLabel.set(label, set);
      }
      set.add(authorId);
    };
    for (const row of answerRows) mark(row.dayStart.toISOString().slice(0, 10), row.authorId);
    for (const row of updateRows) mark(localDateLabel(tzByMember.get(row.authorId) ?? null, row.occurredAt), row.authorId);
    const complete = (label: string): boolean => {
      const set = actorsByLabel.get(label);
      return Boolean(set) && members.every((member) => (set as Set<string>).has(member));
    };

    const labels: string[] = [];
    for (let back = 0; back < STREAK_LOOKBACK_DAYS; back += 1) labels.push(addDaysToLabel(currentLabel, -back));
    const todayComplete = complete(labels[0] as string);
    // A day still in progress never consumes the freeze: start from the most
    // recent complete label at or before today.
    const startIndex = labels.findIndex((label) => complete(label));
    if (startIndex === -1) return { connected: true as const, count: 0, frozen: false, todayComplete };
    // Walk back: one missed day is forgiven (freeze), a second consecutive
    // miss ends the run. There is no paid repair and no freeze inventory.
    let count = 0;
    let freezeUsed = false;
    let bridged = false;
    for (let index = startIndex; index < labels.length; index += 1) {
      if (complete(labels[index] as string)) {
        count += 1;
        if (freezeUsed) bridged = true;
      } else if (!freezeUsed) {
        freezeUsed = true;
      } else {
        break;
      }
    }
    return { connected: true as const, count, frozen: freezeUsed && bridged, todayComplete };
  }),
});
