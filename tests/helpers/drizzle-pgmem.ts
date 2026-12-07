// Test-only shim: translates the node-postgres driver protocol used by
// drizzle (config objects, rowMode: "array") to pg-mem's query(text, values)
// and back. pg-mem omits field metadata, so array rows follow the row
// object's key order (pg-mem builds rows in SELECT column order).

async function runQuery(
  target: { query: (text: string, values?: unknown[]) => Promise<{ rows?: unknown[]; fields?: Array<{ name: string }>; rowCount?: number | null } & Record<string, unknown>> },
  configOrText: unknown,
  values?: unknown[],
): Promise<{ rows: unknown[]; rowCount: number } & Record<string, unknown>> {
  const isConfig = typeof configOrText === "object" && configOrText !== null;
  const text = (isConfig ? (configOrText as { text: string }).text : configOrText) as string;
  const vals = (isConfig ? ((configOrText as { values?: unknown[] }).values ?? values) : values) as unknown[];
  const rowMode = isConfig ? (configOrText as { rowMode?: string }).rowMode : undefined;
  const res = await target.query(text, vals);
  const fields = res.fields ?? [];
  let rows: unknown[] = res.rows ?? [];
  if (rowMode === "array") {
    rows = (rows as Array<Record<string, unknown> | unknown[]>).map((row) => {
      if (Array.isArray(row)) return row;
      if (fields.length > 0) return fields.map((field) => row[field.name]);
      return Object.values(row);
    });
  }
  return { ...res, rows, rowCount: res.rowCount ?? rows.length };
}

export function wrapPoolForDrizzle(pgMemPool: {
  query: (text: string, values?: unknown[]) => Promise<never>;
  connect: () => Promise<{ query: (text: string, values?: unknown[]) => Promise<never>; release?: () => void }>;
  end?: () => unknown;
}): {
  query: (textOrConfig: unknown, values?: unknown[]) => Promise<{ rows: unknown[]; rowCount: number } & Record<string, unknown>>;
  connect: () => Promise<{ query: (textOrConfig: unknown, values?: unknown[]) => Promise<{ rows: unknown[]; rowCount: number } & Record<string, unknown>>; release: () => void }>;
  end: () => unknown;
} {
  const pool = pgMemPool as unknown as Parameters<typeof runQuery>[0] & {
    connect: () => Promise<{ query: Parameters<typeof runQuery>[0]["query"]; release?: () => void }>;
    end?: () => unknown;
  };
  return {
    query: (textOrConfig, values) => runQuery(pool, textOrConfig, values),
    connect: async () => {
      const client = await pool.connect();
      return {
        query: (textOrConfig, values) => runQuery(client, textOrConfig, values),
        release: () => client.release?.(),
      };
    },
    end: () => pool.end?.(),
  };
}
