// Shared keyset-pagination helpers for list procedures.
// Every paginated list orders by (created_at DESC, id DESC) and accepts an
// opaque `before` cursor of the last seen row.

import { and, eq, lt, or, type SQL } from "drizzle-orm";
import { z } from "zod";

export const cursorSchema = z.object({ createdAt: z.date(), id: z.string().uuid() });
export type Cursor = z.infer<typeof cursorSchema>;

export function clampLimit(limit: number | undefined, def = 100, max = 200): number {
  if (limit === undefined) return def;
  return Math.min(Math.max(limit, 1), max);
}

type Column = Parameters<typeof eq>[0];

export function beforeCursor(
  createdAt: Column,
  id: Column,
  cursor: Cursor | undefined,
): SQL | undefined {
  if (!cursor) return undefined;
  return or(
    lt(createdAt, cursor.createdAt),
    and(eq(createdAt, cursor.createdAt), lt(id, cursor.id)),
  );
}

export function nextCursorOf<T extends { createdAt: Date; id: string }>(
  items: T[],
  limit: number,
): Cursor | null {
  if (items.length < limit) return null;
  const last = items[items.length - 1];
  return { createdAt: last.createdAt, id: last.id };
}
