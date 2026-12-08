import { useEffect, useState } from "react";

/** Current time, re-rendered on an interval (for live city clocks). */
export function useNow(intervalMs = 30_000): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), intervalMs);
    return () => clearInterval(timer);
  }, [intervalMs]);
  return now;
}

/** HH:MM in an IANA timezone, or null when the timezone is missing/invalid. */
export function timeInTimezone(timezone: string | null | undefined, at: Date): string | null {
  if (!timezone) return null;
  try {
    return new Intl.DateTimeFormat("en-US", { timeZone: timezone, hour: "2-digit", minute: "2-digit", hour12: false }).format(at);
  } catch {
    return null;
  }
}
