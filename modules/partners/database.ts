import "server-only";
import { Pool } from "@neondatabase/serverless";
import type { ApplicationPromotionDatabase as Database } from "@/modules/applications/application-promotion-write";
export async function withPartnerDb<T>(
  run: (db: Database) => Promise<T>,
): Promise<T> {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 1 });
  pool.on("error", () => undefined);
  try {
    const db = await pool.connect();
    try {
      return await run(db);
    } finally {
      db.release();
    }
  } finally {
    await pool.end().catch(() => undefined);
  }
}
