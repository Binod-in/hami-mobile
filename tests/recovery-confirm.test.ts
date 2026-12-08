import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { findConfirmationMismatches, pickConfirmationIndexes } from "../lib/recovery-confirm";
import { generateRecoveryPhrase } from "../shared/crypto";
import { expectCode } from "./helpers/expect";
import { callerForUser, setupTestDb, teardownTestDb, type TestContext } from "./helpers/pgmem";

describe("recovery confirmation", () => {
  const words = ["abandon", "ability", "able", "about", "above", "absent", "absorb", "abstract", "absurd", "abuse", "access", "accident"];

  it("picks three distinct in-range indexes", () => {
    for (let round = 0; round < 50; round += 1) {
      const picks = pickConfirmationIndexes(12, 3);
      expect(picks).toHaveLength(3);
      expect(new Set(picks).size).toBe(3);
      for (const index of picks) {
        expect(index).toBeGreaterThanOrEqual(0);
        expect(index).toBeLessThan(12);
      }
    }
  });

  it("accepts correct words regardless of casing and whitespace", () => {
    const picks = [
      { index: 0, value: "  ABANDON " },
      { index: 5, value: "absent" },
      { index: 11, value: "Accident" },
    ];
    expect(findConfirmationMismatches(words, picks)).toEqual([]);
  });

  it("reports exactly the wrong or empty slots", () => {
    const picks = [
      { index: 0, value: "abandon" },
      { index: 5, value: "wrong" },
      { index: 11, value: "  " },
    ];
    expect(findConfirmationMismatches(words, picks)).toEqual([5, 11]);
  });

  it("works against a real generated 12-word phrase", () => {
    const { phrase } = generateRecoveryPhrase();
    const generated = phrase.split(" ");
    expect(generated).toHaveLength(12);
    const picks = pickConfirmationIndexes(12, 3).map((index) => ({ index, value: generated[index] as string }));
    expect(findConfirmationMismatches(generated, picks)).toEqual([]);
    const tampered = picks.map((pick, slot) => (slot === 0 ? { ...pick, value: "nope" } : pick));
    expect(findConfirmationMismatches(generated, tampered)).toHaveLength(1);
  });
});

describe("account.verifyPassword", () => {
  let t: TestContext;

  beforeEach(async () => {
    t = await setupTestDb();
  });

  afterEach(async () => {
    await teardownTestDb(t.pool);
  });

  it("accepts the correct password and rejects anything else", async () => {
    const anon = callerForUser({ id: "00000000-0000-0000-0000-000000000000", openId: "anon", email: null }).caller;
    const registered = await anon.auth.register({ email: "verify-me@example.com", password: "correct horse battery staple" });
    const authed = callerForUser({ id: registered.user.id, openId: `test:${registered.user.id}`, email: registered.user.email }).caller;
    await expect(authed.account.verifyPassword({ password: "correct horse battery staple" })).resolves.toMatchObject({ verified: true });
    await expectCode(authed.account.verifyPassword({ password: "wrong-password" }), "FORBIDDEN");
  });
});
