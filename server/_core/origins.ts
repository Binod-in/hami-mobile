// Single source of truth for which web origins may call this API with
// credentials. Used by the CORS middleware and the cookie CSRF check.

const DEV_ORIGINS = ["http://localhost:8081", "http://localhost:19006", "http://localhost:3000"];

export function allowedOrigins(): string[] {
  const configured = (process.env.HAMI_WEB_ORIGINS ?? "")
    .split(",")
    .map((origin: string) => origin.trim())
    .filter((origin: string) => origin.length > 0);
  if (configured.length > 0) return configured;
  if (process.env.NODE_ENV === "production") return [];
  return DEV_ORIGINS;
}

export function isAllowedOrigin(origin: string): boolean {
  return allowedOrigins().includes(origin);
}
