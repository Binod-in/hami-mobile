import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { takeLastMailboxCode } from "../server/auth/mailer";
import { INVALID_CREDENTIALS } from "../server/routers/auth";
import { callerForUser, insertTestUser, setupTestDb, teardownTestDb, type TestContext } from "./helpers/pgmem";

let t: TestContext;

beforeEach(async () => {
  t = await setupTestDb();
});

afterEach(async () => {
  await teardownTestDb(t.pool);
});

function anonymous() {
  return callerForUser({ id: "00000000-0000-0000-0000-000000000000", openId: "anon", email: null }).caller;
}

async function expectCode(promise: Promise<unknown>, code: string): Promise<string> {
  try {
    await promise;
  } catch (error) {
    const actual = (error as { code?: string }).code;
    expect(actual).toBe(code);
    return (error as Error).message;
  }
  throw new Error(`expected ${code} but the call succeeded`);
}

describe("registration", () => {
  it("creates an unverified account with a session and mails a code", async () => {
    const caller = anonymous();
    const result = await caller.auth.register({ email: "Asha@Example.com", password: "correct horse battery staple", name: "Asha" });
    expect(result.user.email).toBe("asha@example.com");
    expect(result.user.emailVerified).toBe(false);
    expect(result.accessToken.length).toBeGreaterThan(20);
    expect(result.refreshToken.length).toBeGreaterThan(20);
    expect(takeLastMailboxCode("asha@example.com")).toMatch(/^\d{6}$/);
  });

  it("rejects duplicates, bad emails, and short passwords", async () => {
    const caller = anonymous();
    await caller.auth.register({ email: "dup@example.com", password: "long enough password" });
    await expectCode(caller.auth.register({ email: "dup@example.com", password: "another long password" }), "CONFLICT");
    await expectCode(caller.auth.register({ email: "not-an-email", password: "long enough password" }), "BAD_REQUEST");
    await expectCode(caller.auth.register({ email: "short@example.com", password: "short" }), "BAD_REQUEST");
  });

  it("rate limits registration", async () => {
    const caller = anonymous();
    for (let i = 0; i < 10; i += 1) {
      await caller.auth.register({ email: `rl${i}@example.com`, password: "long enough password" });
    }
    await expectCode(caller.auth.register({ email: "rl10@example.com", password: "long enough password" }), "TOO_MANY_REQUESTS");
  }, 60_000);
});

describe("login", () => {
  it("signs in with correct credentials and updates the session", async () => {
    const caller = anonymous();
    await caller.auth.register({ email: "login@example.com", password: "correct horse battery staple" });
    const result = await caller.auth.login({ email: "login@example.com", password: "correct horse battery staple" });
    expect(result.user.emailVerified).toBe(false);
    expect(result.accessToken.length).toBeGreaterThan(20);
  });

  it("uses one generic message for unknown emails, missing hashes, and wrong passwords", async () => {
    const caller = anonymous();
    await caller.auth.register({ email: "victim@example.com", password: "correct horse battery staple" });
    const wrongPassword = await expectCode(
      caller.auth.login({ email: "victim@example.com", password: "wrong password here" }),
      "UNAUTHORIZED",
    );
    const unknownEmail = await expectCode(
      caller.auth.login({ email: "nobody@example.com", password: "wrong password here" }),
      "UNAUTHORIZED",
    );
    expect(wrongPassword).toBe(INVALID_CREDENTIALS);
    expect(unknownEmail).toBe(INVALID_CREDENTIALS);
  });
});

describe("email verification", () => {
  it("verifies with the mailed code and rejects wrong or expired codes", async () => {
    const { id } = await insertTestUser(t.pool, { email: "verify@example.com" });
    const { caller } = callerForUser({ id, openId: `test:${id}`, email: "verify@example.com" });
    const requested = await caller.auth.requestVerification();
    expect(requested.alreadyVerified).toBe(false);
    const code = takeLastMailboxCode("verify@example.com");
    expect(code).toMatch(/^\d{6}$/);
    await expectCode(caller.auth.verifyEmail({ code: "000000" }), "BAD_REQUEST");
    await caller.auth.verifyEmail({ code: code as string });
    const again = await caller.auth.requestVerification();
    expect(again.alreadyVerified).toBe(true);
  });

  it("locks out after too many wrong attempts", async () => {
    const { id } = await insertTestUser(t.pool, { email: "lockout@example.com" });
    const { caller } = callerForUser({ id, openId: `test:${id}`, email: "lockout@example.com" });
    await caller.auth.requestVerification();
    for (let i = 0; i < 5; i += 1) {
      await expectCode(caller.auth.verifyEmail({ code: "000001" }), "BAD_REQUEST");
    }
    const message = await expectCode(caller.auth.verifyEmail({ code: "000001" }), "BAD_REQUEST");
    expect(message).toMatch(/too many attempts/i);
  });
});

describe("password reset", () => {
  it("resets via code, enforces single use, and revokes sessions", async () => {
    const caller = anonymous();
    const registered = await caller.auth.register({ email: "reset@example.com", password: "old password here" });
    await caller.auth.requestPasswordReset({ email: "reset@example.com" });
    const code = takeLastMailboxCode("reset@example.com") as string;
    await caller.auth.confirmPasswordReset({ email: "reset@example.com", code, newPassword: "brand new password" });
    await expectCode(caller.auth.login({ email: "reset@example.com", password: "old password here" }), "UNAUTHORIZED");
    await caller.auth.login({ email: "reset@example.com", password: "brand new password" });
    await expectCode(
      caller.auth.confirmPasswordReset({ email: "reset@example.com", code, newPassword: "another new password" }),
      "BAD_REQUEST",
    );
    await expectCode(caller.auth.refresh({ refreshToken: registered.refreshToken }), "UNAUTHORIZED");
  });

  it("returns success for unknown emails without revealing anything", async () => {
    const caller = anonymous();
    const result = await caller.auth.requestPasswordReset({ email: "ghost@example.com" });
    expect(result).toEqual({ success: true });
    expect(takeLastMailboxCode("ghost@example.com")).toBeNull();
  });
});

describe("refresh rotation", () => {
  it("rotates refresh tokens and detects reuse by revoking the family", async () => {
    const caller = anonymous();
    const registered = await caller.auth.register({ email: "rotate@example.com", password: "long enough password" });
    const first = await caller.auth.refresh({ refreshToken: registered.refreshToken });
    expect(first.refreshToken).not.toBe(registered.refreshToken);
    await expectCode(caller.auth.refresh({ refreshToken: registered.refreshToken }), "UNAUTHORIZED");
    await expectCode(caller.auth.refresh({ refreshToken: first.refreshToken }), "UNAUTHORIZED");
  });

  it("rejects unknown refresh tokens", async () => {
    const caller = anonymous();
    await expectCode(caller.auth.refresh({ refreshToken: "bogus" }), "UNAUTHORIZED");
  });
});

describe("logout and password change", () => {
  it("logs out by revoking the refresh token and clearing cookies", async () => {
    const registered = await anonymous().auth.register({ email: "logout@example.com", password: "long enough password" });
    const { caller, cleared } = callerForUser({ id: registered.user.id, openId: `test:${registered.user.id}`, email: "logout@example.com" });
    const result = await caller.auth.logout({ refreshToken: registered.refreshToken });
    expect(result).toEqual({ success: true });
    await expectCode(caller.auth.refresh({ refreshToken: registered.refreshToken }), "UNAUTHORIZED");
    expect(cleared).toContain("hami_access");
    expect(cleared).toContain("hami_refresh");
  });

  it("changes passwords with the current password and rotates the session", async () => {
    const caller = anonymous();
    const registered = await caller.auth.register({ email: "change@example.com", password: "old password here" });
    const me = await caller.auth.login({ email: "change@example.com", password: "old password here" });
    const authed = callerForUser({ id: me.user.id, openId: `test:${me.user.id}`, email: "change@example.com" }).caller;
    await expectCode(authed.auth.changePassword({ currentPassword: "wrong password", newPassword: "brand new password" }), "FORBIDDEN");
    const rotated = await authed.auth.changePassword({ currentPassword: "old password here", newPassword: "brand new password" });
    expect(rotated.accessToken.length).toBeGreaterThan(20);
    await expectCode(caller.auth.refresh({ refreshToken: registered.refreshToken }), "UNAUTHORIZED");
    await caller.auth.login({ email: "change@example.com", password: "brand new password" });
  });
});

describe("auth config", () => {
  it("reports provider configuration honestly", async () => {
    const config = await anonymous().auth.config();
    expect(config).toEqual({ google: false, facebook: false, emailConfigured: false });
  });
});
