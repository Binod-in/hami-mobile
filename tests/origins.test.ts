import { afterEach, describe, expect, it } from "vitest";

import { allowedOrigins, isAllowedOrigin } from "../server/_core/origins";

const env = process.env as Record<string, string | undefined>;
const REAL_ENV = env.HAMI_WEB_ORIGINS;
const REAL_NODE_ENV = env.NODE_ENV;

afterEach(() => {
  if (REAL_ENV === undefined) delete env.HAMI_WEB_ORIGINS;
  else env.HAMI_WEB_ORIGINS = REAL_ENV;
  if (REAL_NODE_ENV === undefined) delete env.NODE_ENV;
  else env.NODE_ENV = REAL_NODE_ENV;
});

describe("CORS origins", () => {
  it("always allows localhost web origins, even in production", () => {
    env.NODE_ENV = "production";
    delete env.HAMI_WEB_ORIGINS;
    expect(isAllowedOrigin("http://localhost:8081")).toBe(true);
    expect(isAllowedOrigin("http://127.0.0.1:8081")).toBe(true);
    expect(isAllowedOrigin("http://localhost:3000")).toBe(true);
  });

  it("still rejects arbitrary remote origins", () => {
    env.NODE_ENV = "production";
    delete env.HAMI_WEB_ORIGINS;
    expect(isAllowedOrigin("https://evil.example.com")).toBe(false);
    expect(isAllowedOrigin("http://localhost.evil.example.com")).toBe(false);
  });

  it("merges configured origins with localhost", () => {
    env.HAMI_WEB_ORIGINS = "https://app.hami.example, https://staging.hami.example ";
    expect(allowedOrigins()).toContain("https://app.hami.example");
    expect(allowedOrigins()).toContain("https://staging.hami.example");
    expect(isAllowedOrigin("http://localhost:8081")).toBe(true);
  });
});
