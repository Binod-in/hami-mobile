// Seeds the daily-ritual question bank. Idempotent: inserts only English
// texts not already present, so re-runs are safe after additive additions.
// Usage: npx tsx scripts/seed-questions.ts (needs DATABASE_URL).
import "dotenv/config";
import { Pool } from "pg";
import { QUESTION_BANK } from "../server/seed/questionBank";

async function main(): Promise<void> {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required");
  const pool = new Pool({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 10_000 });
  try {
    const existing = await pool.query<{ text_en: string }>("SELECT text_en FROM question_bank");
    const have = new Set(existing.rows.map((row) => row.text_en));
    let added = 0;
    for (const q of QUESTION_BANK) {
      if (have.has(q.en)) continue;
      await pool.query("INSERT INTO question_bank (category, text_en, text_ne) VALUES ($1, $2, $3)", [q.category, q.en, q.ne]);
      added += 1;
    }
    console.log(`question_bank: ${have.size} existing, ${added} added, total ${have.size + added}`);
  } finally {
    await pool.end();
  }
}

void main().catch((error: unknown) => {
  console.error("seeding failed:", error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
