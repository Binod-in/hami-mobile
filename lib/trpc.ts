import { createTRPCReact } from "@trpc/react-query";
import { createWSClient, httpBatchLink, splitLink, wsLink, type TRPCWebSocketClient } from "@trpc/client";
import superjson from "superjson";
import type { AppRouter } from "@/server/routers";
import { getApiBaseUrl } from "@/constants/oauth";
import * as Auth from "@/lib/_core/auth";

/**
 * tRPC React client for type-safe API calls.
 *
 * IMPORTANT (tRPC v11): The `transformer` must be inside `httpBatchLink`,
 * NOT at the root createClient level. This ensures client and server
 * use the same serialization format (superjson).
 */
export const trpc = createTRPCReact<AppRouter>();

/** WebSocket base URL, or null when the API base is unknown (HTTP-only fallback with polling). */
export function getWsBaseUrl(): string | null {
  const base = getApiBaseUrl();
  if (!base) return null;
  if (base.startsWith("https://")) return `wss://${base.slice("https://".length)}`;
  if (base.startsWith("http://")) return `ws://${base.slice("http://".length)}`;
  return null;
}

/** True when live subscriptions can connect; otherwise screens fall back to polling. */
export function isRealtimeAvailable(): boolean {
  return getWsBaseUrl() !== null;
}

let wsClient: TRPCWebSocketClient | null = null;

function getWsClient(): TRPCWebSocketClient | null {
  const url = getWsBaseUrl();
  if (!url) return null;
  if (!wsClient) {
    wsClient = createWSClient({
      url,
      connectionParams: async () => {
        const token = Auth.getAccessToken();
        return token ? { token } : {};
      },
      retryDelayMs: (attempt) => Math.min(1000 * 2 ** attempt, 30_000),
    });
  }
  return wsClient;
}

function httpLinks() {
  return httpBatchLink({
    url: `${getApiBaseUrl()}/api/trpc`,
    // tRPC v11: transformer MUST be inside httpBatchLink, not at root
    transformer: superjson,
    async headers() {
      const token = Auth.getAccessToken();
      return token ? { Authorization: `Bearer ${token}` } : {};
    },
    // Custom fetch to include credentials for cookie-based auth
    fetch(url, options) {
      return fetch(url, {
        ...options,
        credentials: "include",
      });
    },
  });
}

/**
 * Creates the tRPC client with proper configuration.
 * Call this once in your app's root layout.
 */
export function createTRPCClient() {
  const ws = getWsClient();
  return trpc.createClient({
    links: ws
      ? [
          splitLink({
            condition: (op) => op.type === "subscription",
            true: wsLink<AppRouter>({ client: ws, transformer: superjson }),
            false: httpLinks(),
          }),
        ]
      : [httpLinks()],
  });
}
