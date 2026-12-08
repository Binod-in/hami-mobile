// Device-side couple-date engine. All reminder math runs on the phone from
// decrypted dates: the server stores only ciphertext and never computes or
// sees birthdays and anniversaries. Every partner evaluates "today" in
// THEIR OWN timezone, so cards trigger on the correct local day each side.

export type MonthDay = { month: number; day: number };

/** Parses YYYY-MM-DD strictly; null when malformed. */
export function parseDateOnly(value: string | null | undefined): MonthDay & { year: number } | null {
  if (!value) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const probe = new Date(Date.UTC(year, month - 1, day));
  if (probe.getUTCMonth() !== month - 1 || probe.getUTCDate() !== day) return null;
  return { year, month, day };
}

/** Local month/day in an IANA timezone (device timezone when missing/invalid). */
export function monthDayInTimezone(timezone: string | null | undefined, at: Date): MonthDay {
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: timezone || undefined,
      month: "numeric",
      day: "numeric",
    }).formatToParts(at);
    const month = Number(parts.find((part) => part.type === "month")?.value ?? 1);
    const day = Number(parts.find((part) => part.type === "day")?.value ?? 1);
    return { month, day };
  } catch {
    return { month: at.getMonth() + 1, day: at.getDate() };
  }
}

function utcNoon(year: number, month: number, day: number): Date {
  // Noon UTC anchoring avoids DST-edge ambiguity; only calendar-date differences matter.
  return new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
}

/** Days from `at` until the next month/day occurrence in the timezone (0 = today). */
export function daysUntilNext(month: number, day: number, timezone: string | null | undefined, at: Date): number {
  const here = monthDayInTimezone(timezone, at);
  const atYear = (() => {
    try {
      const parts = new Intl.DateTimeFormat("en-US", { timeZone: timezone || undefined, year: "numeric" }).formatToParts(at);
      return Number(parts.find((part) => part.type === "year")?.value ?? at.getFullYear());
    } catch {
      return at.getFullYear();
    }
  })();
  const target = utcNoon(atYear, month, day).getTime();
  const todayNoon = utcNoon(atYear, here.month, here.day).getTime();
  if (target >= todayNoon && !(month === 2 && day === 29 && !isLeapYear(atYear))) {
    return Math.round((target - todayNoon) / 86_400_000);
  }
  let nextYear = atYear + 1;
  if (month === 2 && day === 29) {
    while (!isLeapYear(nextYear)) nextYear += 1;
  }
  return Math.round((utcNoon(nextYear, month, day).getTime() - todayNoon) / 86_400_000);
}

function isLeapYear(year: number): boolean {
  return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
}

/** Full years since a YYYY-MM-DD date as of now in the timezone (anniversary count). */
export function yearsSince(dateStr: string, timezone: string | null | undefined, at: Date): number {
  const parsed = parseDateOnly(dateStr);
  if (!parsed) return 0;
  const here = monthDayInTimezone(timezone, at);
  const atYear = (() => {
    try {
      const parts = new Intl.DateTimeFormat("en-US", { timeZone: timezone || undefined, year: "numeric" }).formatToParts(at);
      return Number(parts.find((part) => part.type === "year")?.value ?? at.getFullYear());
    } catch {
      return at.getFullYear();
    }
  })();
  let years = atYear - parsed.year;
  if (here.month < parsed.month || (here.month === parsed.month && here.day < parsed.day)) years -= 1;
  return Math.max(0, years);
}

/** True when month/day matches the viewer's local today. */
export function isTodayForTimezone(month: number, day: number, timezone: string | null | undefined, at: Date): boolean {
  const here = monthDayInTimezone(timezone, at);
  return here.month === month && here.day === day;
}

/** Warm countdown copy: "Today!", "Tomorrow", "in N days", "M month(s) to go". */
export function countdownText(days: number): string {
  if (days <= 0) return "Today!";
  if (days === 1) return "Tomorrow";
  if (days < 60) return `in ${days} days`;
  const months = Math.floor(days / 30);
  return `${months} month${months === 1 ? "" : "s"} to go`;
}
