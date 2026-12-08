import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { appRouter } from "../server/routers";
import { addDaysToLabel, currentSharedLabel, labelDayStart } from "../server/coupleDay";
import { QUESTION_BANK } from "../server/seed/questionBank";
import { serializeEnvelope } from "../shared/crypto";
import {
  callerForUser,
  insertTestUser,
  setupConnectedPair,
  setupTestDb,
  teardownTestDb,
  type TestContext,
} from "./helpers/pgmem";

let t: TestContext;

beforeEach(async () => {
  t = await setupTestDb();
});

afterEach(async () => {
  await teardownTestDb(t.pool);
});

type Caller = ReturnType<typeof appRouter.createCaller>;

function envelope(): string {
  return serializeEnvelope({ v: 1, nonce: "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA", ct: "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=" });
}

async function seedBank(rows: Array<{ category: string; en: string; ne: string }>): Promise<string[]> {
  const ids: string[] = [];
  for (const row of rows) {
    const inserted = await t.pool.query("INSERT INTO question_bank (category, text_en, text_ne) VALUES ($1, $2, $3) RETURNING id", [
      row.category,
      row.en,
      row.ne,
    ]);
    ids.push((inserted.rows[0] as unknown as { id: string }).id);
  }
  return ids;
}

/** Expected per-couple bank order, mirroring the server's deterministic shuffle. */
function expectedOrder(bankIds: string[], connectionId: string): string[] {
  return [...bankIds].sort((a, b) => {
    const ha = createHash("sha256").update(`${a}:${connectionId}`).digest("hex");
    const hb = createHash("sha256").update(`${b}:${connectionId}`).digest("hex");
    return ha < hb ? -1 : ha > hb ? 1 : 0;
  });
}

async function makePair(tag: string): Promise<{ ac: Caller; bc: Caller; aId: string; bId: string; connectionId: string }> {
  const a = await insertTestUser(t.pool, { email: `${tag}-a@example.com`, verified: true });
  const b = await insertTestUser(t.pool, { email: `${tag}-b@example.com`, verified: true });
  const ac = callerForUser({ id: a.id, openId: `test:${a.id}`, email: a.email }).caller;
  const bc = callerForUser({ id: b.id, openId: `test:${b.id}`, email: b.email }).caller;
  const invite = await ac.connections.createInvite();
  const connection = await bc.connections.acceptInvite({ code: invite.code });
  return { ac, bc, aId: a.id, bId: b.id, connectionId: connection.id };
}

async function setTimezone(userId: string, timezone: string): Promise<void> {
  await t.pool.query("INSERT INTO profiles (user_id, username, display_name, timezone) VALUES ($1, $2, $3, $4)", [
    userId,
    `user-${userId.slice(0, 8)}`,
    "Test User",
    timezone,
  ]);
}

async function insertAssignment(connectionId: string, label: string, bankId: string): Promise<string> {
  const inserted = await t.pool.query("INSERT INTO couple_questions (connection_id, day_start, bank_id) VALUES ($1, $2, $3) RETURNING id", [
    connectionId,
    labelDayStart(label),
    bankId,
  ]);
  return (inserted.rows[0] as unknown as { id: string }).id;
}

async function insertAnswer(questionId: string, authorId: string): Promise<void> {
  await t.pool.query("INSERT INTO question_answers (couple_question_id, author_id, answer_cipher) VALUES ($1, $2, $3)", [
    questionId,
    authorId,
    envelope(),
  ]);
}

async function insertUpdate(authorId: string, connectionId: string, occurredAt: Date): Promise<void> {
  await t.pool.query("INSERT INTO daily_updates (author_id, connection_id, title, occurred_at) VALUES ($1, $2, $3, $4)", [
    authorId,
    connectionId,
    envelope(),
    occurredAt,
  ]);
}

describe("question bank seed", () => {
  it("holds at least 200 bilingual questions across all six categories", () => {
    expect(QUESTION_BANK.length).toBeGreaterThanOrEqual(200);
    const byCategory = new Map<string, number>();
    for (const q of QUESTION_BANK) {
      expect(q.en.trim().length).toBeGreaterThan(10);
      expect(q.ne.trim().length).toBeGreaterThan(5);
      byCategory.set(q.category, (byCategory.get(q.category) ?? 0) + 1);
    }
    for (const category of ["fun", "deep", "future", "memories", "gratitude", "distance"]) {
      expect(byCategory.get(category) ?? 0).toBeGreaterThan(0);
    }
    const unique = new Set(QUESTION_BANK.map((q) => q.en));
    expect(unique.size).toBe(QUESTION_BANK.length);
  });
});

describe("ritual.today", () => {
  it("assigns one bilingual question per day, idempotently", async () => {
    await seedBank([
      { category: "fun", en: "Bank Q1?", ne: "बैंक प्रश्न १?" },
      { category: "deep", en: "Bank Q2?", ne: "बैंक प्रश्न २?" },
    ]);
    const { ac } = await makePair("today");
    const first = await ac.ritual.today();
    const second = await ac.ritual.today();
    if (!first.connected || !second.connected) throw new Error("expected a connected ritual state");
    expect(first.question.textEn.length).toBeGreaterThan(0);
    expect(first.question.textNe.length).toBeGreaterThan(0);
    expect(second.dayStart).toEqual(first.dayStart);
    expect(second.question.id).toBe(first.question.id);
  });

  it("never repeats a question until the bank is exhausted, then wraps around", async () => {
    const bankIds = await seedBank([
      { category: "fun", en: "Wrap Q1?", ne: "र्‍याप प्रश्न १?" },
      { category: "fun", en: "Wrap Q2?", ne: "र्‍याप प्रश्न २?" },
      { category: "fun", en: "Wrap Q3?", ne: "र्‍याप प्रश्न ३?" },
    ]);
    // Pair 1: two historical assignments -> today must be the third distinct question.
    const p1 = await makePair("wrap1");
    const order1 = expectedOrder(bankIds, p1.connectionId);
    const label1 = currentSharedLabel(null, null, new Date());
    await insertAssignment(p1.connectionId, addDaysToLabel(label1, -2), order1[0] as string);
    await insertAssignment(p1.connectionId, addDaysToLabel(label1, -1), order1[1] as string);
    const t1 = await p1.ac.ritual.today();
    if (!t1.connected) throw new Error("expected connected");
    expect(t1.question.id).toBe(order1[2]);
    // Pair 2: bank exhausted (3 used) -> today wraps to the first question.
    const p2 = await makePair("wrap2");
    const order2 = expectedOrder(bankIds, p2.connectionId);
    const label2 = currentSharedLabel(null, null, new Date());
    await insertAssignment(p2.connectionId, addDaysToLabel(label2, -3), order2[0] as string);
    await insertAssignment(p2.connectionId, addDaysToLabel(label2, -2), order2[1] as string);
    await insertAssignment(p2.connectionId, addDaysToLabel(label2, -1), order2[2] as string);
    const t2 = await p2.ac.ritual.today();
    if (!t2.connected) throw new Error("expected connected");
    expect(t2.question.id).toBe(order2[0]);
  });
});

describe("blind reveal", () => {
  it("withholds the partner ciphertext until both partners answer", async () => {
    await seedBank([{ category: "fun", en: "Reveal Q?", ne: "खुलासा प्रश्न?" }]);
    const { ac, bc } = await setupConnectedPair(t.pool);
    const mine = envelope();
    const first = await ac.ritual.today();
    if (!first.connected) throw new Error("expected connected");
    await ac.ritual.answer({ answer: mine });

    const bBefore = await bc.ritual.today();
    if (!bBefore.connected) throw new Error("expected connected");
    expect(bBefore.partnerAnswered).toBe(true);
    expect(bBefore.myAnswer).toBeNull();
    expect(bBefore.partnerAnswer).toBeNull();
    expect(bBefore.revealed).toBe(false);
    expect(JSON.stringify(bBefore)).not.toContain(mine);

    const aBefore = await ac.ritual.today();
    if (!aBefore.connected) throw new Error("expected connected");
    expect(aBefore.myAnswer).toBe(mine);
    expect(aBefore.partnerAnswer).toBeNull();
    expect(aBefore.revealed).toBe(false);

    const theirs = envelope();
    const result = await bc.ritual.answer({ answer: theirs });
    expect(result.revealed).toBe(true);

    const aAfter = await ac.ritual.today();
    const bAfter = await bc.ritual.today();
    if (!aAfter.connected || !bAfter.connected) throw new Error("expected connected");
    expect(aAfter.revealed).toBe(true);
    expect(aAfter.myAnswer).toBe(mine);
    expect(aAfter.partnerAnswer).toBe(theirs);
    expect(bAfter.revealed).toBe(true);
    expect(bAfter.myAnswer).toBe(theirs);
    expect(bAfter.partnerAnswer).toBe(mine);
  });

  it("rejects a second answer to the same question", async () => {
    await seedBank([{ category: "fun", en: "Dup Q?", ne: "दोहोरो प्रश्न?" }]);
    const { ac } = await setupConnectedPair(t.pool);
    await ac.ritual.today();
    await ac.ritual.answer({ answer: envelope() });
    try {
      await ac.ritual.answer({ answer: envelope() });
    } catch (error) {
      expect((error as { code?: string }).code).toBe("CONFLICT");
      return;
    }
    throw new Error("expected CONFLICT for a duplicate answer");
  });
});

describe("fair streak", () => {
  it("counts consecutive days where both partners completed the ritual", async () => {
    await seedBank([{ category: "fun", en: "Streak Q?", ne: "श्रृंखला प्रश्न?" }]);
    const { ac, aId, bId, connectionId } = await (async () => {
      const pair = await makePair("streak");
      return { ac: pair.ac, aId: pair.aId, bId: pair.bId, connectionId: pair.connectionId };
    })();
    await setTimezone(aId, "Asia/Tokyo");
    await setTimezone(bId, "Asia/Kathmandu");
    const current = currentSharedLabel("Asia/Tokyo", "Asia/Kathmandu", new Date());
    const bankRows = await t.pool.query("SELECT id FROM question_bank LIMIT 1");
    const bankId = (bankRows.rows[0] as unknown as { id: string }).id;
    for (const back of [0, 1]) {
      const qid = await insertAssignment(connectionId, addDaysToLabel(current, -back), bankId);
      await insertAnswer(qid, aId);
      await insertAnswer(qid, bId);
    }
    const streak = await ac.ritual.streak();
    if (!streak.connected) throw new Error("expected connected");
    expect(streak.todayComplete).toBe(true);
    expect(streak.count).toBe(2);
    expect(streak.frozen).toBe(false);
  });

  it("never splits same-local-day Tokyo/Kathmandu activity across UTC midnight", async () => {
    await seedBank([{ category: "fun", en: "TZ Q?", ne: "समय प्रश्न?" }]);
    const { ac, aId, bId, connectionId } = await (async () => {
      const pair = await makePair("tzfair");
      return { ac: pair.ac, aId: pair.aId, bId: pair.bId, connectionId: pair.connectionId };
    })();
    await setTimezone(aId, "Asia/Tokyo");
    await setTimezone(bId, "Asia/Kathmandu");
    const current = currentSharedLabel("Asia/Tokyo", "Asia/Kathmandu", new Date());
    // A posts at 08:00 JST (previous UTC date); B posts at 06:00 NPT (this UTC
    // date). A UTC-bucketed streak would split them; local labels keep both on
    // the same couple day.
    const aAt = new Date(`${current}T08:00:00+09:00`);
    const bAt = new Date(`${current}T06:00:00+05:45`);
    expect(aAt.toISOString().slice(0, 10)).not.toBe(bAt.toISOString().slice(0, 10));
    await insertUpdate(aId, connectionId, aAt);
    await insertUpdate(bId, connectionId, bAt);
    const streak = await ac.ritual.streak();
    if (!streak.connected) throw new Error("expected connected");
    expect(streak.todayComplete).toBe(true);
    expect(streak.count).toBe(1);
  });

  it("freezes on a single missed day and resets after two", async () => {
    await seedBank([{ category: "fun", en: "Freeze Q?", ne: "फ्रिज प्रश्न?" }]);
    const bankRows = await t.pool.query("SELECT id FROM question_bank LIMIT 1");
    const bankId = (bankRows.rows[0] as unknown as { id: string }).id;
    const completeDay = async (connectionId: string, aId: string, bId: string, label: string) => {
      const qid = await insertAssignment(connectionId, label, bankId);
      await insertAnswer(qid, aId);
      await insertAnswer(qid, bId);
    };
    // Single gap: L, L-2, L-3 complete -> count bridges the miss, frozen.
    const frozen = await makePair("frozen");
    const frozenCurrent = currentSharedLabel(null, null, new Date());
    await completeDay(frozen.connectionId, frozen.aId, frozen.bId, frozenCurrent);
    await completeDay(frozen.connectionId, frozen.aId, frozen.bId, addDaysToLabel(frozenCurrent, -2));
    await completeDay(frozen.connectionId, frozen.aId, frozen.bId, addDaysToLabel(frozenCurrent, -3));
    const frozenStreak = await frozen.ac.ritual.streak();
    if (!frozenStreak.connected) throw new Error("expected connected");
    expect(frozenStreak.count).toBe(3);
    expect(frozenStreak.frozen).toBe(true);
    // Double gap: L complete, L-1 and L-2 missed -> reset to the current run.
    const reset = await makePair("reset");
    const resetCurrent = currentSharedLabel(null, null, new Date());
    await completeDay(reset.connectionId, reset.aId, reset.bId, resetCurrent);
    await completeDay(reset.connectionId, reset.aId, reset.bId, addDaysToLabel(resetCurrent, -3));
    const resetStreak = await reset.ac.ritual.streak();
    if (!resetStreak.connected) throw new Error("expected connected");
    expect(resetStreak.count).toBe(1);
    expect(resetStreak.frozen).toBe(false);
  });

  it("lets either path (answer or update) complete a partner's day", async () => {
    await seedBank([{ category: "fun", en: "Mix Q?", ne: "मिश्रित प्रश्न?" }]);
    const pair = await makePair("mixed");
    const current = currentSharedLabel(null, null, new Date());
    const bankRows = await t.pool.query("SELECT id FROM question_bank LIMIT 1");
    const bankId = (bankRows.rows[0] as unknown as { id: string }).id;
    const qid = await insertAssignment(pair.connectionId, current, bankId);
    await insertAnswer(qid, pair.aId);
    await insertUpdate(pair.bId, pair.connectionId, new Date());
    const streak = await pair.ac.ritual.streak();
    if (!streak.connected) throw new Error("expected connected");
    expect(streak.todayComplete).toBe(true);
    expect(streak.count).toBe(1);
  });
});

describe("next-visit countdown", () => {
  it("lets either partner set and edit the shared visit", async () => {
    const { ac, bc } = await setupConnectedPair(t.pool);
    const empty = await ac.ritual.visitGet();
    expect(empty.visit).toBeNull();
    const future = new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10);
    const place = envelope();
    const created = await ac.ritual.visitSet({ date: future, place });
    expect(created.date).toBe(future);
    expect(created.place).toBe(place);
    const seenByB = await bc.ritual.visitGet();
    expect(seenByB.visit?.date).toBe(future);
    const later = new Date(Date.now() + 60 * 86_400_000).toISOString().slice(0, 10);
    await bc.ritual.visitSet({ date: later });
    const seenByA = await ac.ritual.visitGet();
    expect(seenByA.visit?.date).toBe(later);
    expect(seenByA.visit?.place).toBeNull();
  });

  it("rejects long-past visit dates", async () => {
    const { ac } = await setupConnectedPair(t.pool);
    try {
      await ac.ritual.visitSet({ date: "2001-01-01" });
    } catch (error) {
      expect((error as { code?: string }).code).toBe("CONFLICT");
      return;
    }
    throw new Error("expected CONFLICT for a long-past visit date");
  });
});

describe("ritual stranger isolation", () => {
  it("hides ritual state from strangers", async () => {
    await seedBank([{ category: "fun", en: "Iso Q?", ne: "पृथक प्रश्न?" }]);
    const { ac, cc } = await setupConnectedPair(t.pool);
    await ac.ritual.today();
    await ac.ritual.answer({ answer: envelope() });
    expect(await cc.ritual.today()).toMatchObject({ connected: false });
    expect(await cc.ritual.streak()).toMatchObject({ connected: false, count: 0 });
    expect(await cc.ritual.history()).toMatchObject({ connected: false });
    expect(await cc.ritual.visitGet()).toMatchObject({ connected: false, visit: null });
    for (const call of [
      () => cc.ritual.answer({ answer: envelope() }),
      () => cc.ritual.visitSet({ date: "2030-01-01" }),
    ]) {
      try {
        await call();
      } catch (error) {
        expect((error as { code?: string }).code).toBe("FORBIDDEN");
        continue;
      }
      throw new Error("expected FORBIDDEN for a stranger ritual write");
    }
  });
});
