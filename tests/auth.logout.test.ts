import { describe, expect, it } from "vitest";
import { ACCESS_COOKIE, REFRESH_COOKIE } from "../server/auth/session";
import { callerForUser } from "./helpers/pgmem";

describe("auth.logout", () => {
  it("clears both session cookies and reports success without a database", async () => {
    const { caller, cleared } = callerForUser({
      id: "00000000-0000-0000-0000-000000000001",
      openId: "sample-user",
      email: "sample@example.com",
      name: "Sample User",
    });

    const result = await caller.auth.logout({});

    expect(result).toEqual({ success: true });
    expect(cleared).toContain(ACCESS_COOKIE);
    expect(cleared).toContain(REFRESH_COOKIE);
  });
});
