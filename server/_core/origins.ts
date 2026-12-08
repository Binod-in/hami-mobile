// Single source of truth for which web origins may call this API with
// credentials. Used by the CORS middleware and the cookie CSRF check.
//
// Localhost origins are ALWAYS allowed, including in production: browsers
// guarantee an Origin header of http://localhost:* only comes from a page
// actually served on that machine, so a remote attacker's page can never
// borrow it. This keeps Expo web testing working against the live API.

const DEV_ORIGINS = [
  "http://localhost:8081",
  "http://localhost:19006",
  "http://localhost:3000",
  "http://127.0.0.1:8081",
  "http://127.0.0.1:19006",
  "http://127.0.0.1:3000",
];

export function allowedOrigins(): string[] {
  const configured = (process.env.HAMI_WEB_ORIGINS ?? "")
    .split(",")
    .map((origin: string) => origin.trim())
    .filter((origin: string) => origin.length > 0);
  const origins = [...configured];
  for (const dev of DEV_ORIGINS) {
    if (!origins.includes(dev)) origins.push(dev);
  }
  return origins;
}

export function isAllowedOrigin(origin: string): boolean {
  return allowedOrigins().includes(origin);
}
