import { createTRPCReact } from "@trpc/react-query";
import { createWSClient, splitLink, wsLink, type TRPCWebSocketClient } from "@trpc/client";
import superjson from "superjson";
import type { AppRouter } from "@/server/routers";
import { getApiBaseUrl } from "@/lib/api-url";
import { apiHttpBatchLink } from "@/lib/trpc-links";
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
  return apiHttpBatchLink(() => Auth.getAccessToken());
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
