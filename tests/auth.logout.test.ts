import { describe, expect, it } from "vitest";
import { appRouter } from "../server/routers";
import { ACCESS_COOKIE, REFRESH_COOKIE } from "../server/auth/session";
import type { TrpcContext } from "../server/_core/context";

function createLogoutContext(): { ctx: TrpcContext; clearedCookies: string[] } {
  const clearedCookies: string[] = [];

  const ctx = {
    user: {
      id: "00000000-0000-0000-0000-000000000001",
      openId: "sample-user",
      email: "sample@example.com",
      name: "Sample User",
      passwordHash: null,
      emailVerifiedAt: null,
      loginMethod: "email",
      role: "user",
      createdAt: new Date(),
      updatedAt: new Date(),
      lastSignedIn: new Date(),
    },
    req: {
      protocol: "https",
      headers: {},
    },
    res: {
      clearCookie: (name: string) => {
        clearedCookies.push(name);
      },
    },
    authMethod: "cookie",
    origin: null,
  } as unknown as TrpcContext;

  return { ctx, clearedCookies };
}

describe("auth.logout", () => {
  it("clears both session cookies and reports success without a database", async () => {
    const { ctx, clearedCookies } = createLogoutContext();
    const caller = appRouter.createCaller(ctx);

    const result = await caller.auth.logout({});

    expect(result).toEqual({ success: true });
    expect(clearedCookies).toContain(ACCESS_COOKIE);
    expect(clearedCookies).toContain(REFRESH_COOKIE);
  });
});
