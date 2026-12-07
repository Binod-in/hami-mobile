import type { CookieOptions, Request, Response } from "express";
import { SignJWT, jwtVerify } from "jose";
import type { IncomingHttpHeaders } from "node:http";
import { getUserById } from "../db";
import { UnauthorizedError } from "../../shared/_core/errors.js";
import { ENV } from "../_core/env";
import { ACCESS_TOKEN_SECONDS } from "./tokens";

export const ACCESS_COOKIE = "hami_access";
export const REFRESH_COOKIE = "hami_refresh";

const DEV_JWT_SECRET = "hami-dev-only-secret-do-not-use-in-production";

function getJwtSecret(): Uint8Array {
  const configured = ENV.cookieSecret;
  if (!configured || configured === DEV_JWT_SECRET) {
    if (ENV.isProduction) {
      throw new Error("JWT_SECRET must be set to a unique value in production");
    }
    if (!configured) {
      console.warn("[Auth] JWT_SECRET is not set; using an ephemeral dev-only signing secret.");
    }
  }
  return new TextEncoder().encode(configured || DEV_JWT_SECRET);
}

export async function issueAccessToken(userId: string): Promise<string> {
  return new SignJWT({ sub: userId, type: "access" })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setIssuer("hami")
    .setAudience("hami-app")
    .setIssuedAt()
    .setExpirationTime(`${ACCESS_TOKEN_SECONDS}s`)
    .sign(getJwtSecret());
}

export async function verifyAccessToken(token: string): Promise<string | null> {
  try {
    const { payload } = await jwtVerify(token, getJwtSecret(), {
      algorithms: ["HS256"],
      issuer: "hami",
      audience: "hami-app",
    });
    if (payload.type !== "access" || typeof payload.sub !== "string") return null;
    return payload.sub;
  } catch {
    return null;
  }
}

function parseCookies(header: string | undefined): Map<string, string> {
  const map = new Map<string, string>();
  if (!header) return map;
  for (const part of header.split(";")) {
    const index = part.indexOf("=");
    if (index <= 0) continue;
    map.set(part.slice(0, index).trim(), decodeURIComponent(part.slice(index + 1).trim()));
  }
  return map;
}

/** Minimal request shape shared by Express requests and WebSocket upgrade requests. */
export type AnyRequest = {
  headers: IncomingHttpHeaders;
  protocol?: string;
  ip?: string;
  socket?: { remoteAddress?: string };
};

export function getRequestCookie(req: AnyRequest, name: string): string | undefined {
  const header = req.headers.cookie;
  return parseCookies(typeof header === "string" ? header : undefined).get(name);
}

export type AuthMethod = "bearer" | "cookie";

export async function authenticateHamiRequest(req: AnyRequest): Promise<{
  user: NonNullable<Awaited<ReturnType<typeof getUserById>>>;
  authMethod: AuthMethod;
}> {
  const header = req.headers.authorization || req.headers.Authorization;
  let token: string | undefined;
  let authMethod: AuthMethod = "cookie";
  if (typeof header === "string" && header.startsWith("Bearer ")) {
    token = header.slice("Bearer ".length).trim();
    authMethod = "bearer";
  } else {
    token = parseCookies(req.headers.cookie).get(ACCESS_COOKIE);
  }
  if (!token) throw UnauthorizedError("Not authenticated");
  const userId = await verifyAccessToken(token);
  if (!userId) throw UnauthorizedError("Session expired. Please sign in again.");
  const user = await getUserById(userId);
  if (!user) throw UnauthorizedError("Not authenticated");
  return { user, authMethod };
}

function isSecureRequest(req: Request): boolean {
  if (ENV.isProduction) return true;
  if (req.protocol === "https") return true;
  const forwarded = req.headers["x-forwarded-proto"];
  const values = Array.isArray(forwarded) ? forwarded : String(forwarded ?? "").split(",");
  return values.some((value) => value.trim().toLowerCase() === "https");
}

export function accessCookieOptions(req: Request): CookieOptions {
  return {
    httpOnly: true,
    secure: isSecureRequest(req),
    sameSite: "lax",
    path: "/",
    maxAge: ACCESS_TOKEN_SECONDS * 1000,
  };
}

export function refreshCookieOptions(req: Request, maxAgeMs: number): CookieOptions {
  return {
    httpOnly: true,
    secure: isSecureRequest(req),
    sameSite: "lax",
    path: "/api/auth",
    maxAge: maxAgeMs,
  };
}

export function setAuthCookies(res: Response, req: Request, tokens: { access: string; refresh: string; refreshMaxAgeMs: number }): void {
  res.cookie(ACCESS_COOKIE, tokens.access, accessCookieOptions(req));
  res.cookie(REFRESH_COOKIE, tokens.refresh, refreshCookieOptions(req, tokens.refreshMaxAgeMs));
}

export function clearAuthCookies(res: Response, req: Request): void {
  res.clearCookie(ACCESS_COOKIE, { ...accessCookieOptions(req), maxAge: 0 });
  res.clearCookie(REFRESH_COOKIE, { ...refreshCookieOptions(req, 0), maxAge: 0 });
}

export function requestOrigin(req: AnyRequest): string | null {
  const origin = req.headers.origin;
  if (typeof origin === "string" && origin.length > 0) return origin;
  const referer = req.headers.referer;
  if (typeof referer === "string" && referer.length > 0) {
    try {
      const url = new URL(referer);
      return `${url.protocol}//${url.host}`;
    } catch {
      return null;
    }
  }
  return null;
}
