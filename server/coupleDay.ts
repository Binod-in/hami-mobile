// Couple-day arithmetic for the daily ritual and the fair streak.
//
// FAIRNESS RULE (read carefully): a couple day is a plain calendar-date LABEL
// ("2026-06-01"), and every ritual activity is attributed as follows:
// - a daily-question answer counts toward the label of the ASSIGNMENT it
//   answers (both partners answer the same shared question);
// - a daily update counts toward the AUTHOR's local calendar date at the
//   moment it was posted (in the author's own profile timezone).
// A label is complete when EACH partner completed it via either path.
//
// Why labels instead of one shared midnight: any single UTC boundary splits
// some same-local-day pairs (e.g. Tokyo noon + Kathmandu late evening fall on
// different UTC days), which would break streaks purely because of where the
// partners live. With labels, two partners who both do the ritual on their own
// "June 1st" always complete June 1st together — including dateline couples.
// The shared "current" label is the BEHIND partner's today, so the partner
// ahead never runs out of shared ritual while waiting.
//
// Unknown/invalid timezones fall back to UTC for that partner (documented).
// DST is handled naturally: a 23/25-hour local day is still one label.

/** Local calendar-date label YYYY-MM-DD for an IANA timezone at `at`. */
export function localDateLabel(timezone: string | null | undefined, at: Date): string {
  if (!timezone) return at.toISOString().slice(0, 10);
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }).format(at);
  } catch {
    return at.toISOString().slice(0, 10);
  }
}

/** UTC-midnight instant for a label (storage form of the couple-day key). */
export function labelDayStart(label: string): Date {
  return new Date(`${label}T00:00:00.000Z`);
}

/** Label N days before `label` (N >= 0). */
export function addDaysToLabel(label: string, days: number): string {
  const ms = Date.parse(`${label}T00:00:00.000Z`) + days * 86_400_000;
  return new Date(ms).toISOString().slice(0, 10);
}

/**
 * The couple's shared current label: the behind partner's today. ISO labels
 * compare chronologically, so this is simply the minimum.
 */
export function currentSharedLabel(timezoneA: string | null | undefined, timezoneB: string | null | undefined, now: Date): string {
  const a = localDateLabel(timezoneA, now);
  const b = localDateLabel(timezoneB, now);
  return a < b ? a : b;
}
