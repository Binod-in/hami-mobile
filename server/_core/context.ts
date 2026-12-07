import type { CreateExpressContextOptions } from "@trpc/server/adapters/express";
import type { User } from "../../drizzle/schema";
import { authenticateHamiRequest, requestOrigin, type AuthMethod } from "../auth/session";

export type TrpcContext = {
  req: CreateExpressContextOptions["req"];
  res: CreateExpressContextOptions["res"];
  user: User | null;
  authMethod: AuthMethod | null;
  origin: string | null;
};

export async function createContext(opts: CreateExpressContextOptions): Promise<TrpcContext> {
  let user: User | null = null;
  let authMethod: AuthMethod | null = null;

  try {
    const result = await authenticateHamiRequest(opts.req);
    user = result.user;
    authMethod = result.authMethod;
  } catch {
    user = null;
    authMethod = null;
  }

  return {
    req: opts.req,
    res: opts.res,
    user,
    authMethod,
    origin: requestOrigin(opts.req),
  };
}
