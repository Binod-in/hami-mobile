// Google/Facebook OAuth (authorization-code flow). Every step is gated on
// provider credentials: without them the routes return an explicit
// "not configured" state instead of pretending to work.

import type { Express, Request, Response } from "express";
import { randomBytes } from "node:crypto";
import { SignJWT, jwtVerify } from "jose";
import { eq } from "drizzle-orm";
import { oauthGrants, users } from "../../drizzle/schema";
import { getDb, getUserByEmail, getUserById, getUserByOpenId, requireDb } from "../db";
import { generateOpenId, generateRefreshToken, hashToken, REFRESH_EXPIRY_MS } from "./tokens";
import { refreshTokens } from "../../drizzle/schema";
import { setAuthCookies } from "./session";
import { issueAccessToken } from "./session";
import { ACCESS_TOKEN_SECONDS } from "./tokens";
import { checkRateLimit, clientIp, rateLimitKey } from "../rateLimit";

export type OAuthProvider = "google" | "facebook";

const PROVIDER_LABEL: Record<OAuthProvider, string> = { google: "Google", facebook: "Facebook" };

function providerEnv(provider: OAuthProvider): { clientId: string; clientSecret: string } {
  const prefix = provider.toUpperCase();
  return {
    clientId: process.env[`${prefix}_CLIENT_ID`] ?? "",
    clientSecret: process.env[`${prefix}_CLIENT_SECRET`] ?? "",
  };
}

export function isOAuthConfigured(provider: OAuthProvider): boolean {
  const { clientId, clientSecret } = providerEnv(provider);
  return Boolean(clientId && clientSecret);
}

export function oauthConfigStatus(): Record<OAuthProvider, boolean> {
  return { google: isOAuthConfigured("google"), facebook: isOAuthConfigured("facebook") };
}

function apiPublicUrl(): string {
  return (process.env.HAMI_API_PUBLIC_URL ?? "http://localhost:3000").replace(/\/+$/, "");
}

function webAppUrl(): string {
  return (process.env.HAMI_WEB_APP_URL ?? "http://localhost:8081").replace(/\/+$/, "");
}

function appScheme(): string {
  return process.env.HAMI_APP_SCHEME ?? "hami";
}

function callbackUrl(provider: OAuthProvider): string {
  return `${apiPublicUrl()}/api/auth/oauth/${provider}/callback`;
}

function stateSecret(): Uint8Array {
  return new TextEncoder().encode(process.env.JWT_SECRET ?? "hami-dev-only-secret-do-not-use-in-production");
}

async function signState(payload: Record<string, string>): Promise<string> {
  return new SignJWT(payload)
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("10m")
    .sign(stateSecret());
}

async function verifyState(state: string): Promise<Record<string, string> | null> {
  try {
    const { payload } = await jwtVerify(state, stateSecret(), { algorithms: ["HS256"] });
    if (typeof payload.provider !== "string" || typeof payload.nonce !== "string") return null;
    return payload as unknown as Record<string, string>;
  } catch {
    return null;
  }
}

export function buildAuthorizeUrl(provider: OAuthProvider, state: string): string {
  const { clientId } = providerEnv(provider);
  if (provider === "google") {
    const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
    url.searchParams.set("client_id", clientId);
    url.searchParams.set("redirect_uri", callbackUrl(provider));
    url.searchParams.set("response_type", "code");
    url.searchParams.set("scope", "openid email profile");
    url.searchParams.set("state", state);
    return url.toString();
  }
  const url = new URL("https://www.facebook.com/v18.0/dialog/oauth");
  url.searchParams.set("client_id", clientId);
  url.searchParams.set("redirect_uri", callbackUrl(provider));
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", "email,public_profile");
  url.searchParams.set("state", state);
  return url.toString();
}

type ProviderProfile = { subject: string; email: string | null; name: string | null };

async function exchangeCode(provider: OAuthProvider, code: string): Promise<string> {
  const { clientId, clientSecret } = providerEnv(provider);
  const endpoint = provider === "google"
    ? "https://oauth2.googleapis.com/token"
    : "https://graph.facebook.com/v18.0/oauth/access_token";
  const body = new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    code,
    redirect_uri: callbackUrl(provider),
    grant_type: "authorization_code",
  });
  const response = await fetch(endpoint, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: body.toString(),
  });
  if (!response.ok) throw new Error(`Token exchange failed (${response.status})`);
  const data = (await response.json()) as { access_token?: string };
  if (!data.access_token) throw new Error("Token exchange returned no access token");
  return data.access_token;
}

async function fetchProviderProfile(provider: OAuthProvider, accessToken: string): Promise<ProviderProfile> {
  const endpoint = provider === "google"
    ? "https://openidconnect.googleapis.com/v1/userinfo"
    : "https://graph.facebook.com/me?fields=id,name,email";
  const response = await fetch(endpoint, { headers: { authorization: `Bearer ${accessToken}` } });
  if (!response.ok) throw new Error(`Provider profile fetch failed (${response.status})`);
  const data = (await response.json()) as { sub?: string; id?: string; email?: string; name?: string };
  const subject = data.sub ?? data.id;
  if (!subject) throw new Error("Provider profile has no subject");
  return { subject, email: data.email ?? null, name: data.name ?? null };
}

async function findOrCreateOAuthUser(provider: OAuthProvider, profile: ProviderProfile) {
  const db = await requireDb();
  const openId = generateOpenId(provider, profile.subject);
  const existing = await getUserByOpenId(openId);
  if (existing) return existing;
  if (profile.email) {
    const byEmail = await getUserByEmail(profile.email);
    if (byEmail) {
      await db.update(users).set({ openId, loginMethod: provider, emailVerifiedAt: new Date() }).where(eq(users.id, byEmail.id));
      const updated = await getUserById(byEmail.id);
      if (updated) return updated;
    }
  }
  const [created] = await db.insert(users)
    .values({
      openId,
      name: profile.name,
      email: profile.email?.toLowerCase() ?? null,
      emailVerifiedAt: profile.email ? new Date() : null,
      loginMethod: provider,
      lastSignedIn: new Date(),
    })
    .returning();
  return created;
}

async function issueGrant(userId: string): Promise<string> {
  const db = await requireDb();
  const grant = randomBytes(32).toString("base64url");
  await db.insert(oauthGrants).values({
    userId,
    tokenHash: hashToken(grant),
    expiresAt: new Date(Date.now() + 5 * 60_000),
  });
  return grant;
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

function parseProvider(value: unknown): OAuthProvider | null {
  return value === "google" || value === "facebook" ? value : null;
}

export function registerOAuthRoutes(app: Express) {
  app.get("/api/auth/oauth/:provider/start", async (req: Request, res: Response) => {
    const provider = parseProvider(req.params.provider);
    if (!provider) {
      res.status(404).json({ error: "Unknown provider" });
      return;
    }
    try {
      await checkRateLimit(rateLimitKey("oauth-start", clientIp(req)), 30, 60_000);
    } catch {
      res.status(429).json({ error: "Too many attempts. Please try again later." });
      return;
    }
    if (!isOAuthConfigured(provider)) {
      res.status(501).json({ error: `${PROVIDER_LABEL[provider]} login is not configured` });
      return;
    }
    const platform = req.query.platform === "native" ? "native" : "web";
    const state = await signState({ provider, platform, nonce: randomBytes(16).toString("hex") });
    res.redirect(302, buildAuthorizeUrl(provider, state));
  });

  app.get("/api/auth/oauth/:provider/callback", async (req: Request, res: Response) => {
    const provider = parseProvider(req.params.provider);
    const code = typeof req.query.code === "string" ? req.query.code : "";
    const state = typeof req.query.state === "string" ? req.query.state : "";
    if (!provider || !code || !state) {
      res.status(400).json({ error: "Invalid OAuth callback" });
      return;
    }
    try {
      await checkRateLimit(rateLimitKey("oauth-callback", clientIp(req)), 30, 60_000);
    } catch {
      res.status(429).json({ error: "Too many attempts. Please try again later." });
      return;
    }
    if (!isOAuthConfigured(provider)) {
      res.status(501).json({ error: `${PROVIDER_LABEL[provider]} login is not configured` });
      return;
    }
    try {
      const statePayload = await verifyState(state);
      if (!statePayload || statePayload.provider !== provider) {
        res.status(400).json({ error: "Invalid OAuth state" });
        return;
      }
      if (!(await getDb())) {
        res.status(503).json({ error: "The HAMI database is not configured yet." });
        return;
      }
      const accessToken = await exchangeCode(provider, code);
      const profile = await fetchProviderProfile(provider, accessToken);
      const user = await findOrCreateOAuthUser(provider, profile);
      if (statePayload.platform === "native") {
        const grant = await issueGrant(user.id);
        res.redirect(302, `${appScheme()}://oauth/finish?grant=${encodeURIComponent(grant)}`);
        return;
      }
      const pair = await issueSessionPair(user.id);
      setAuthCookies(res, req, { ...pair, refreshMaxAgeMs: REFRESH_EXPIRY_MS });
      res.redirect(302, `${webAppUrl()}/`);
    } catch (error) {
      console.error("[OAuth] Callback failed");
      res.status(500).json({ error: "OAuth login failed" });
    }
  });

  app.post("/api/auth/oauth/grant", async (req: Request, res: Response) => {
    try {
      await checkRateLimit(rateLimitKey("oauth-grant", clientIp(req)), 30, 60_000);
    } catch {
      res.status(429).json({ error: "Too many attempts. Please try again later." });
      return;
    }
    const grant = typeof req.body?.grant === "string" ? req.body.grant : "";
    if (!grant) {
      res.status(400).json({ error: "Grant is required" });
      return;
    }
    try {
      const db = await requireDb();
      const rows = await db.select().from(oauthGrants).where(eq(oauthGrants.tokenHash, hashToken(grant))).limit(1);
      const row = rows[0];
      if (!row || row.usedAt || row.expiresAt.getTime() < Date.now()) {
        res.status(400).json({ error: "Invalid or expired grant" });
        return;
      }
      await db.update(oauthGrants).set({ usedAt: new Date() }).where(eq(oauthGrants.id, row.id));
      const pair = await issueSessionPair(row.userId);
      setAuthCookies(res, req, { ...pair, refreshMaxAgeMs: REFRESH_EXPIRY_MS });
      res.json({ accessToken: pair.access, refreshToken: pair.refresh, expiresIn: ACCESS_TOKEN_SECONDS });
    } catch (error) {
      if ((error as { statusCode?: number }).statusCode === 503) {
        res.status(503).json({ error: "The HAMI database is not configured yet." });
        return;
      }
      console.error("[OAuth] Grant exchange failed");
      res.status(500).json({ error: "OAuth login failed" });
    }
  });
}
