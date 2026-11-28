import { sql } from "drizzle-orm";
import { getDb } from "@/db/client";
import { signingWriteAuthoritySql } from "@/modules/applications/signing-write-authority";

/** Capture before invoking a Product writer, just as its action/page does. */
export async function readSigningWriteAuthority(applicationId: string) {
  const result = await getDb().execute<{ authority: string }>(
    sql`select ${signingWriteAuthoritySql(applicationId)} as authority`,
  );
  return result.rows[0].authority;
}
