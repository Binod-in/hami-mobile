import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
import { daysUntilBirthday as daysUntilBirthdayDate, getDaysUntilNextDate } from "@/lib/hami-context";

/**
 * Combines class names using clsx and tailwind-merge.
 * This ensures Tailwind classes are properly merged without conflicts.
 *
 * Usage:
 * ```tsx
 * cn("px-4 py-2", isActive && "bg-primary", className)
 * ```
 */
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/** Two-letter avatar initials for a display name, with a fallback when empty. */
export function initialsFor(name: string | null | undefined, fallback: string): string {
  const value = name ?? "";
  return value ? value.slice(0, 2).toUpperCase() : fallback;
}

/** Month/day parts of a YYYY-MM-DD date string, using the app's established parsing. */
export function parseMonthDay(dateString: string): { month: number; day: number } {
  return { month: Number(dateString.slice(5, 7)), day: Number(dateString.slice(8, 10)) };
}

/** Days until the next yearly occurrence of a YYYY-MM-DD story start date. */
export function daysUntilAnniversary(dateString: string): number {
  const { month, day } = parseMonthDay(dateString);
  return getDaysUntilNextDate(month, day);
}

/** Days until the next yearly occurrence of a YYYY-MM-DD birthday. */
export function daysUntilBirthday(dateString: string, now = new Date()): number {
  return daysUntilBirthdayDate(dateString, now);
}
