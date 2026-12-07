import type { IncomingMessage } from "node:http";
import type { User } from "../../drizzle/schema";
import { authenticateHamiRequest, requestOrigin, type AnyRequest, type AuthMethod } from "../auth/session";
import type { TrpcContext } from "./context";

type WsConnectionOptions = {
  req: IncomingMessage;
  info: {
    connectionParams?: unknown;
  };
};

/**
 * tRPC context for WebSocket operations. Mutations and queries travel over
 * HTTP; subscriptions use this context. Authentication accepts a Bearer
 * token from connection params (native) or the session cookie carried by
 * the upgrade request (web). Cookie writes are unavailable over sockets,
 * so the response is a stub that fails loudly if ever touched.
 */
export async function createWSContext(opts: WsConnectionOptions): Promise<TrpcContext> {
  const params = (opts.info?.connectionParams ?? null) as Record<string, unknown> | null;
  const token = params && typeof params.token === "string" ? params.token : null;
  const headers = { ...opts.req.headers };
  if (token) headers.authorization = `Bearer ${token}`;
  const req: AnyRequest = {
    headers,
    protocol: (opts.req.socket as { encrypted?: boolean }).encrypted ? "https" : "http",
    ip: opts.req.socket.remoteAddress,
    socket: opts.req.socket,
  };

  let user: User | null = null;
  let authMethod: AuthMethod | null = null;
  try {
    const result = await authenticateHamiRequest(req);
    user = result.user;
    authMethod = result.authMethod;
  } catch {
    user = null;
    authMethod = null;
  }

  const socketResponse = {
    cookie: () => {
      throw new Error("Cookies cannot be set over a WebSocket connection");
    },
    clearCookie: () => {
      throw new Error("Cookies cannot be cleared over a WebSocket connection");
    },
  } as unknown as TrpcContext["res"];

  return { req: req as TrpcContext["req"], res: socketResponse, user, authMethod, origin: requestOrigin(req) };
}
