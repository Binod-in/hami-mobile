import { and, eq, isNull } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import {
  emailVerificationOtps,
  passwordResetOtps,
  refreshTokens,
  users,
  type User,
} from "../../drizzle/schema";
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  UnauthorizedError,
} from "../../shared/_core/errors.js";
import { hashPassword, verifyAgainstDummy, verifyPassword } from "../auth/passwords";
import {
  ACCESS_TOKEN_SECONDS,
  generateOpenId,
  generateOtpCode,
  generateRefreshToken,
  hashToken,
  OTP_EXPIRY_MS,
  OTP_MAX_ATTEMPTS,
  REFRESH_EXPIRY_MS,
  tokensEqual,
} from "../auth/tokens";
import { sendMail } from "../auth/mailer";
import { oauthConfigStatus } from "../auth/oauth";
import {
  clearAuthCookies,
  getRequestCookie,
  issueAccessToken,
  REFRESH_COOKIE,
  setAuthCookies,
} from "../auth/session";
import { checkRateLimit, clientIp, rateLimitKey } from "../rateLimit";
import { dbProcedure, openProcedure, router } from "../_core/trpc";
import { getDb, getUserByEmail, getUserById, isUniqueViolation, requireDb } from "../db";

const emailSchema = z.email({ error: "Enter a valid email address" }).max(320).transform((value) => value.trim().toLowerCase());
const passwordSchema = z.string().min(10, "Use at least 10 characters").max(256);
const codeSchema = z.string().regex(/^\d{6}$/, "Enter the 6-digit code");

export const INVALID_CREDENTIALS = "Invalid email or password";

type SafeUser = {
  id: string;
  email: string | null;
  name: string | null;
  loginMethod: string | null;
  emailVerified: boolean;
  lastSignedIn: Date;
};

function toSafeUser(user: User): SafeUser {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    loginMethod: user.loginMethod,
    emailVerified: Boolean(user.emailVerifiedAt),
    lastSignedIn: user.lastSignedIn,
  };
}

async function issueSessionPair(userId: string): Promise<{ access: string; refresh: string }> {
  const db = await requireDb();
  const access = await issueAccessToken(userId);
  const refresh = generateRefreshToken();
  await db.insert(refreshTokens).values({
    userId,
    tokenHash: hashToken(refresh),
    expiresAt: new Date(Date.now() + REFRESH_EXPIRY_MS),
  });
  return { access, refresh };
}

async function revokeAllRefreshTokens(userId: string): Promise<void> {
  const db = await requireDb();
  await db.update(refreshTokens)
    .set({ revokedAt: new Date() })
    .where(and(eq(refreshTokens.userId, userId), isNull(refreshTokens.revokedAt)));
}

async function issueVerificationOtp(userId: string, email: string): Promise<{ sent: boolean; reason: string }> {
  const db = await requireDb();
  await db.delete(emailVerificationOtps).where(eq(emailVerificationOtps.userId, userId));
  const code = generateOtpCode();
  await db.insert(emailVerificationOtps).values({
    userId,
    codeHash: hashToken(code),
    expiresAt: new Date(Date.now() + OTP_EXPIRY_MS),
  });
  return sendMail({ to: email, subject: "Your HAMI verification code", text: `Your HAMI verification code is ${code}. It expires in 10 minutes.`, code });
}

async function verifyOtpRow(
  row: { id: string; codeHash: string; expiresAt: Date; attempts: number; usedAt: Date | null },
  code: string,
  revoke: (id: string) => Promise<void>,
  bumpAttempts: (id: string, attempts: number) => Promise<void>,
): Promise<void> {
  if (row.usedAt || row.expiresAt.getTime() < Date.now()) throw BadRequestError("That code has expired. Request a new one.");
  if (row.attempts >= OTP_MAX_ATTEMPTS) throw BadRequestError("Too many attempts. Request a new code.");
  if (!tokensEqual(hashToken(code), row.codeHash)) {
    await bumpAttempts(row.id, row.attempts + 1);
    throw BadRequestError("That code is not correct.");
  }
  await revoke(row.id);
}

export const authRouter = router({
  config: openProcedure.query(() => ({ ...oauthConfigStatus(), emailConfigured: Boolean(process.env.EMAIL_PROVIDER && process.env.EMAIL_PROVIDER !== "none") })),

  me: openProcedure.query(async (opts) => {
    if (!opts.ctx.user) return null;
    return toSafeUser(opts.ctx.user);
  }),

  register: openProcedure
    .input(z.object({ email: emailSchema, password: passwordSchema, name: z.string().trim().max(120).optional() }))
    .mutation(async ({ ctx, input }) => {
      await checkRateLimit(rateLimitKey("auth-register", clientIp(ctx.req)), 10, 3_600_000);
      const db = await requireDb();
      if (await getUserByEmail(input.email)) throw ConflictError("An account with that email already exists");
      const passwordHash = await hashPassword(input.password);
      try {
        const [created] = await db.insert(users)
          .values({
            openId: generateOpenId("local", randomUUID()),
            email: input.email,
            name: input.name?.trim() || null,
            passwordHash,
            loginMethod: "email",
            lastSignedIn: new Date(),
          })
          .returning();
        const pair = await issueSessionPair(created.id);
        setAuthCookies(ctx.res, ctx.req, { ...pair, refreshMaxAgeMs: REFRESH_EXPIRY_MS });
        const mail = await issueVerificationOtp(created.id, input.email);
        return {
          user: toSafeUser(created),
          accessToken: pair.access,
          refreshToken: pair.refresh,
          expiresIn: ACCESS_TOKEN_SECONDS,
          verificationSent: mail.sent,
          verificationReason: mail.reason,
        };
      } catch (error) {
        if (isUniqueViolation(error)) throw ConflictError("An account with that email already exists");
        throw error;
      }
    }),

  login: openProcedure
    .input(z.object({ email: emailSchema, password: z.string().min(1).max(256) }))
    .mutation(async ({ ctx, input }) => {
      await checkRateLimit(rateLimitKey("auth-login-ip", clientIp(ctx.req)), 30, 60_000);
      await checkRateLimit(rateLimitKey("auth-login-email", input.email), 20, 900_000);
      const db = await requireDb();
      const user = await getUserByEmail(input.email);
      if (!user || !user.passwordHash) {
        await verifyAgainstDummy(input.password);
        throw UnauthorizedError(INVALID_CREDENTIALS);
      }
      if (!(await verifyPassword(user.passwordHash, input.password))) throw UnauthorizedError(INVALID_CREDENTIALS);
      await db.update(users).set({ lastSignedIn: new Date() }).where(eq(users.id, user.id));
      const pair = await issueSessionPair(user.id);
      setAuthCookies(ctx.res, ctx.req, { ...pair, refreshMaxAgeMs: REFRESH_EXPIRY_MS });
      const fresh = (await getUserById(user.id)) ?? user;
      return {
        user: toSafeUser(fresh),
        accessToken: pair.access,
        refreshToken: pair.refresh,
        expiresIn: ACCESS_TOKEN_SECONDS,
      };
    }),

  refresh: openProcedure
    .input(z.object({ refreshToken: z.string().min(1).max(512).optional() }).optional())
    .mutation(async ({ ctx, input }) => {
      await checkRateLimit(rateLimitKey("auth-refresh", clientIp(ctx.req)), 60, 60_000);
      const db = await requireDb();
      const presented = input?.refreshToken ?? getRequestCookie(ctx.req, REFRESH_COOKIE);
      if (!presented) throw UnauthorizedError("Session expired. Please sign in again.");
      const rows = await db.select().from(refreshTokens).where(eq(refreshTokens.tokenHash, hashToken(presented))).limit(1);
      const row = rows[0];
      if (!row || row.expiresAt.getTime() < Date.now()) throw UnauthorizedError("Session expired. Please sign in again.");
      if (row.revokedAt) {
        if (row.replacedBy) await revokeAllRefreshTokens(row.userId);
        throw UnauthorizedError("Session expired. Please sign in again.");
      }
      const next = generateRefreshToken();
      const [inserted] = await db.insert(refreshTokens)
        .values({ userId: row.userId, tokenHash: hashToken(next), expiresAt: new Date(Date.now() + REFRESH_EXPIRY_MS) })
        .returning({ id: refreshTokens.id });
      await db.update(refreshTokens)
        .set({ revokedAt: new Date(), replacedBy: inserted.id, lastUsedAt: new Date() })
        .where(eq(refreshTokens.id, row.id));
      const access = await issueAccessToken(row.userId);
      setAuthCookies(ctx.res, ctx.req, { access, refresh: next, refreshMaxAgeMs: REFRESH_EXPIRY_MS });
      return { accessToken: access, refreshToken: next, expiresIn: ACCESS_TOKEN_SECONDS };
    }),

  logout: openProcedure
    .input(z.object({ refreshToken: z.string().min(1).max(512).optional() }).optional())
    .mutation(async ({ ctx, input }) => {
      const db = await getDb();
      const presented = input?.refreshToken ?? getRequestCookie(ctx.req, REFRESH_COOKIE);
      if (db && presented) {
        await db.update(refreshTokens)
          .set({ revokedAt: new Date() })
          .where(and(eq(refreshTokens.tokenHash, hashToken(presented)), isNull(refreshTokens.revokedAt)));
      }
      clearAuthCookies(ctx.res, ctx.req);
      return { success: true } as const;
    }),

  requestVerification: dbProcedure.mutation(async ({ ctx }) => {
    await checkRateLimit(rateLimitKey("auth-verify-req", ctx.user.id), 5, 3_600_000);
    const db = await requireDb();
    const user = await getUserById(ctx.user.id);
    if (!user?.email) throw BadRequestError("Add an email address first");
    if (user.emailVerifiedAt) return { alreadyVerified: true as const, sent: false, reason: "already_verified" };
    const mail = await issueVerificationOtp(user.id, user.email);
    return { alreadyVerified: false as const, sent: mail.sent, reason: mail.reason };
  }),

  verifyEmail: dbProcedure.input(z.object({ code: codeSchema })).mutation(async ({ ctx, input }) => {
    await checkRateLimit(rateLimitKey("auth-verify", ctx.user.id), 10, 3_600_000);
    const db = await requireDb();
    const rows = await db.select().from(emailVerificationOtps)
      .where(and(eq(emailVerificationOtps.userId, ctx.user.id), isNull(emailVerificationOtps.usedAt)));
    const row = rows.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0];
    if (!row) throw BadRequestError("Request a verification code first.");
    await verifyOtpRow(
      row,
      input.code,
      (id) => db.update(emailVerificationOtps).set({ usedAt: new Date() }).where(eq(emailVerificationOtps.id, id)).then(() => undefined),
      (id, attempts) => db.update(emailVerificationOtps).set({ attempts }).where(eq(emailVerificationOtps.id, id)).then(() => undefined),
    );
    await db.update(users).set({ emailVerifiedAt: new Date() }).where(eq(users.id, ctx.user.id));
    return { verified: true as const };
  }),

  requestPasswordReset: openProcedure.input(z.object({ email: emailSchema })).mutation(async ({ ctx, input }) => {
    await checkRateLimit(rateLimitKey("auth-reset-ip", clientIp(ctx.req)), 20, 3_600_000);
    await checkRateLimit(rateLimitKey("auth-reset-email", input.email), 5, 3_600_000);
    const db = await requireDb();
    const user = await getUserByEmail(input.email);
    if (user?.email) {
      await db.delete(passwordResetOtps).where(eq(passwordResetOtps.userId, user.id));
      const code = generateOtpCode();
      await db.insert(passwordResetOtps).values({
        userId: user.id,
        codeHash: hashToken(code),
        expiresAt: new Date(Date.now() + OTP_EXPIRY_MS),
      });
      await sendMail({ to: user.email, subject: "Your HAMI password reset code", text: `Your HAMI password reset code is ${code}. It expires in 10 minutes. Resetting your password does not restore encrypted message history; you still need your recovery phrase for that.`, code });
    }
    return { success: true as const };
  }),

  confirmPasswordReset: openProcedure
    .input(z.object({ email: emailSchema, code: codeSchema, newPassword: passwordSchema }))
    .mutation(async ({ ctx, input }) => {
      await checkRateLimit(rateLimitKey("auth-reset-confirm", clientIp(ctx.req)), 20, 3_600_000);
      const db = await requireDb();
      const user = await getUserByEmail(input.email);
      if (!user) throw BadRequestError("That code is not correct.");
      const rows = await db.select().from(passwordResetOtps)
        .where(and(eq(passwordResetOtps.userId, user.id), isNull(passwordResetOtps.usedAt)));
      const row = rows.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0];
      if (!row) throw BadRequestError("That code is not correct.");
      await verifyOtpRow(
        row,
        input.code,
        (id) => db.update(passwordResetOtps).set({ usedAt: new Date() }).where(eq(passwordResetOtps.id, id)).then(() => undefined),
        (id, attempts) => db.update(passwordResetOtps).set({ attempts }).where(eq(passwordResetOtps.id, id)).then(() => undefined),
      );
      await db.update(users).set({ passwordHash: await hashPassword(input.newPassword) }).where(eq(users.id, user.id));
      await revokeAllRefreshTokens(user.id);
      return { success: true as const };
    }),

  changePassword: dbProcedure
    .input(z.object({ currentPassword: z.string().min(1).max(256).optional(), newPassword: passwordSchema }))
    .mutation(async ({ ctx, input }) => {
      await checkRateLimit(rateLimitKey("auth-change-pw", ctx.user.id), 10, 3_600_000);
      const db = await requireDb();
      const user = await getUserById(ctx.user.id);
      if (!user) throw UnauthorizedError("Not authenticated");
      if (user.passwordHash) {
        if (!input.currentPassword || !(await verifyPassword(user.passwordHash, input.currentPassword))) {
          throw ForbiddenError("Your current password is not correct.");
        }
      }
      await db.update(users).set({ passwordHash: await hashPassword(input.newPassword) }).where(eq(users.id, user.id));
      await revokeAllRefreshTokens(user.id);
      const pair = await issueSessionPair(user.id);
      setAuthCookies(ctx.res, ctx.req, { ...pair, refreshMaxAgeMs: REFRESH_EXPIRY_MS });
      return { accessToken: pair.access, refreshToken: pair.refresh, expiresIn: ACCESS_TOKEN_SECONDS };
    }),
});
