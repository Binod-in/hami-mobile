import * as ReactNative from "react-native";

export const PRODUCTION_API_BASE_URL = "https://hami-api.fly.dev";

/**
 * Get the API base URL.
 * - EXPO_PUBLIC_API_BASE_URL always wins (local dev override: point it at
 *   your dev machine, e.g. http://192.168.1.10:3000).
 * - Production builds default to the live Fly.io API.
 * - Otherwise (web dev), derive from the current hostname; Metro runs on
 *   8081, API server runs on 3000.
 * URL pattern: https://PORT-sandboxid.region.domain
 */
export function getApiBaseUrl(): string {
  const configured = process.env.EXPO_PUBLIC_API_BASE_URL ?? "";
  if (configured) {
    return configured.replace(/\/$/, "");
  }

  if (!__DEV__) {
    return PRODUCTION_API_BASE_URL;
  }

  // On web, derive from current hostname by replacing port 8081 with 3000
  if (ReactNative.Platform.OS === "web" && typeof window !== "undefined" && window.location) {
    const { protocol, hostname } = window.location;
    // Pattern: 8081-sandboxid.region.domain -> 3000-sandboxid.region.domain
    const apiHostname = hostname.replace(/^8081-/, "3000-");
    if (apiHostname !== hostname) {
      return `${protocol}//${apiHostname}`;
    }
    // Web has no same-origin API (Metro serves no /api/*), so an empty base
    // can only fail: default web builds to the live API. Native dev keeps the
    // empty default and must set EXPO_PUBLIC_API_BASE_URL explicitly.
    return PRODUCTION_API_BASE_URL;
  }

  // Fallback to empty (will use relative URL)
  return "";
}
