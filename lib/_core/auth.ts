import { createTRPCProxyClient, httpBatchLink } from "@trpc/client";
import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";
import superjson from "superjson";
import type { AppRouter } from "@/server/routers";
import { getApiBaseUrl } from "@/constants/oauth";

export type SafeUser = {
  id: string;
  email: string | null;
  name: string | null;
  loginMethod: string | null;
  emailVerified: boolean;
  lastSignedIn: Date;
};

const REFRESH_TOKEN_KEY = "hami_refresh_token";
const E2EE_ENTROPY_KEY = "hami_e2ee_entropy";

let accessToken: string | null = null;
let memoryRefreshToken: string | null = null;
let onExpired: (() => void) | null = null;
let queryInvalidator: (() => void) | null = null;

export function getAccessToken(): string | null {
  return accessToken;
}

export function setAccessToken(token: string | null): void {
  accessToken = token;
}

export async function getRefreshToken(): Promise<string | null> {
  if (Platform.OS === "web") return memoryRefreshToken;
  try {
    return await SecureStore.getItemAsync(REFRESH_TOKEN_KEY);
  } catch {
    return null;
  }
}

export async function setRefreshToken(token: string | null): Promise<void> {
  if (Platform.OS === "web") {
    memoryRefreshToken = token;
    return;
  }
  try {
    if (token) await SecureStore.setItemAsync(REFRESH_TOKEN_KEY, token);
    else await SecureStore.deleteItemAsync(REFRESH_TOKEN_KEY);
  } catch {
    // Storage failures leave auth state unchanged; callers surface errors.
  }
}

export async function setSession(tokens: { accessToken: string; refreshToken: string }): Promise<void> {
  setAccessToken(tokens.accessToken);
  await setRefreshToken(tokens.refreshToken);
}

export async function clearSessionTokens(): Promise<void> {
  setAccessToken(null);
  await setRefreshToken(null);
}

export async function getStoredEntropy(): Promise<string | null> {
  if (Platform.OS === "web") return null;
  try {
    return await SecureStore.getItemAsync(E2EE_ENTROPY_KEY);
  } catch {
    return null;
  }
}

export async function setStoredEntropy(entropyHex: string | null): Promise<void> {
  if (Platform.OS === "web") return;
  try {
    if (entropyHex) await SecureStore.setItemAsync(E2EE_ENTROPY_KEY, entropyHex);
    else await SecureStore.deleteItemAsync(E2EE_ENTROPY_KEY);
  } catch {
    // Callers verify persistence by reading back.
  }
}

export async function clearAllSecureItems(): Promise<void> {
  await clearSessionTokens();
  if (Platform.OS !== "web") {
    try {
      await SecureStore.deleteItemAsync(E2EE_ENTROPY_KEY);
    } catch {
      // Already gone.
    }
  }
}

/** Wired by the root layout: global query invalidation after a silent refresh. */
export function setQueryInvalidator(fn: (() => void) | null): void {
  queryInvalidator = fn;
}

/** Wired by the account provider: hard sign-out when refresh is impossible. */
export function setSessionExpiredHandler(fn: (() => void) | null): void {
  onExpired = fn;
}

function createVanillaClient() {
  return createTRPCProxyClient<AppRouter>({
    links: [
      httpBatchLink({
        url: `${getApiBaseUrl()}/api/trpc`,
        transformer: superjson,
        fetch(url, options) {
          return fetch(url, { ...options, credentials: "include" });
        },
      }),
    ],
  });
}

let refreshing: Promise<boolean> | null = null;

/** Silent refresh using the stored refresh token. Returns true when the session was renewed. */
export function refreshSession(): Promise<boolean> {
  refreshing ??= (async () => {
    try {
      const refreshToken = await getRefreshToken();
      if (!refreshToken) return false;
      const client = createVanillaClient();
      const renewed = await client.auth.refresh.mutate({ refreshToken });
      await setSession({ accessToken: renewed.accessToken, refreshToken: renewed.refreshToken });
      queryInvalidator?.();
      return true;
    } catch {
      return false;
    } finally {
      refreshing = null;
    }
  })();
  return refreshing;
}

/** Global query error hook: single silent-refresh attempt on 401, else hard sign-out. */
export function handleQueryError(error: unknown): void {
  const code = (error as { data?: { code?: string } })?.data?.code;
  if (code !== "UNAUTHORIZED") return;
  void refreshSession().then((ok) => {
    if (!ok) onExpired?.();
  });
}
