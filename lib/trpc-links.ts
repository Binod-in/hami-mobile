import { httpBatchLink } from "@trpc/client";
import superjson from "superjson";
import { getApiBaseUrl } from "@/lib/api-url";

/**
 * Shared HTTP batch link for every tRPC client (React and vanilla).
 * tRPC v11 requires the transformer inside httpBatchLink, not at root.
 */
export function apiHttpBatchLink(getToken: () => string | null | Promise<string | null>) {
  return httpBatchLink({
    url: `${getApiBaseUrl()}/api/trpc`,
    transformer: superjson,
    async headers() {
      const token = await getToken();
      return token ? { Authorization: `Bearer ${token}` } : {};
    },
    fetch(url, options) {
      return fetch(url, {
        ...options,
        credentials: "include",
      });
    },
  });
}
