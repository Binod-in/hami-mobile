import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  countdownText,
  daysUntilNext,
  isTodayForTimezone,
  monthDayInTimezone,
  parseDateOnly,
  yearsSince,
} from "../lib/couple-dates";
import { serializeEnvelope } from "../shared/crypto";
import { expectCode } from "./helpers/expect";
import { setupConnectedPair, setupTestDb, teardownTestDb, type TestContext } from "./helpers/pgmem";

describe("couple date math", () => {
  it("parses strict YYYY-MM-DD dates", () => {
    expect(parseDateOnly("2023-02-14")).toEqual({ year: 2023, month: 2, day: 14 });
    expect(parseDateOnly("2023-2-4")).toBeNull();
    expect(parseDateOnly("2023-02-30")).toBeNull();
    expect(parseDateOnly("not-a-date")).toBeNull();
    expect(parseDateOnly(null)).toBeNull();
  });

  it("reads the local day per timezone", () => {
    // 2026-06-01 18:00 UTC = Jun 1 in Kathmandu, Jun 2 in Tokyo past 03:00? No:
    // JST is +9 (Jun 2 03:00), NPT is +5:45 (Jun 1 23:45).
    const at = new Date("2026-06-01T18:00:00.000Z");
    expect(monthDayInTimezone("Asia/Tokyo", at)).toEqual({ month: 6, day: 2 });
    expect(monthDayInTimezone("Asia/Kathmandu", at)).toEqual({ month: 6, day: 1 });
  });

  it("counts down across Tokyo and Kathmandu midnights", () => {
    // Tokyo already Jun 2 03:00, Kathmandu still Jun 1 23:45: a Jun 5 date is
    // 3 days away for Tokyo, 4 for Kathmandu.
    const at = new Date("2026-06-01T18:00:00.000Z");
    expect(daysUntilNext(6, 5, "Asia/Tokyo", at)).toBe(3);
    expect(daysUntilNext(6, 5, "Asia/Kathmandu", at)).toBe(4);
    expect(daysUntilNext(6, 2, "Asia/Tokyo", at)).toBe(0);
    expect(daysUntilNext(6, 1, "Asia/Kathmandu", at)).toBe(0);
    // Year wrap: Dec 30 -> Jan 2 is 3 days.
    expect(daysUntilNext(1, 2, "Asia/Tokyo", new Date("2026-12-30T00:00:00.000Z"))).toBe(3);
    // Feb 29 skips non-leap years (2026-02-27 -> 2028-02-29 is 732 days).
    expect(daysUntilNext(2, 29, "UTC", new Date("2026-02-27T12:00:00.000Z"))).toBe(732);
  });

  it("counts anniversary years per local day", () => {
    const at = new Date("2026-06-01T18:00:00.000Z");
    expect(yearsSince("2023-06-01", "Asia/Kathmandu", at)).toBe(3);
    expect(yearsSince("2023-06-02", "Asia/Kathmandu", at)).toBe(2);
    expect(yearsSince("2023-06-02", "Asia/Tokyo", at)).toBe(3);
    expect(yearsSince("bogus", "Asia/Tokyo", at)).toBe(0);
  });

  it("triggers cards on each partner's own local day", () => {
    const at = new Date("2026-06-01T18:00:00.000Z");
    expect(isTodayForTimezone(6, 2, "Asia/Tokyo", at)).toBe(true);
    expect(isTodayForTimezone(6, 1, "Asia/Tokyo", at)).toBe(false);
    expect(isTodayForTimezone(6, 1, "Asia/Kathmandu", at)).toBe(true);
    expect(isTodayForTimezone(6, 2, "Asia/Kathmandu", at)).toBe(false);
  });

  it("writes warm countdown copy", () => {
    expect(countdownText(0)).toBe("Today!");
    expect(countdownText(1)).toBe("Tomorrow");
    expect(countdownText(12)).toBe("in 12 days");
    expect(countdownText(59)).toBe("in 59 days");
    expect(countdownText(60)).toBe("2 months to go");
    expect(countdownText(95)).toBe("3 months to go");
  });
});

describe("date of birth privacy", () => {
  let t: TestContext;

  beforeEach(async () => {
    t = await setupTestDb();
  });

  afterEach(async () => {
    await teardownTestDb(t.pool);
  });

  function envelope(): string {
    return serializeEnvelope({ v: 1, nonce: "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA", ct: "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=" });
  }

  it("shares the birthday envelope only with the connected partner", async () => {
    const { a, ac, bc, cc } = await setupConnectedPair(t.pool);
    await ac.profile.save({
      username: "birthdaya",
      displayName: "Birthday A",
      connectionMode: "Partner",
      dateOfBirthPersonal: envelope(),
      dateOfBirthConnection: envelope(),
    });
    const peerView = await bc.profile.get({ userId: a.id });
    expect(peerView?.dateOfBirth).toBe(envelope());
    await expectCode(cc.profile.get({ userId: a.id }), "FORBIDDEN");
    const stored = await t.pool.query("SELECT dob_personal, dob_connection FROM profiles WHERE user_id = $1", [a.id]);
    const row = stored.rows[0] as unknown as { dob_personal: string; dob_connection: string };
    expect(row.dob_personal).toContain("\"ct\"");
    expect(row.dob_connection).toContain("\"ct\"");
    expect(JSON.stringify(row)).not.toContain("1990");
  });

  it("lets chat.send mark event wishes but not media kinds", async () => {
    const { ac, conversationId } = await setupConnectedPair(t.pool);
    const event = await ac.chat.send({ conversationId, body: envelope(), kind: "event" });
    expect(event.kind).toBe("event");
    const text = await ac.chat.send({ conversationId, body: envelope() });
    expect(text.kind).toBe("text");
    await expectCode(ac.chat.send({ conversationId, body: envelope(), kind: "image" as "text" }), "BAD_REQUEST");
  });
});
