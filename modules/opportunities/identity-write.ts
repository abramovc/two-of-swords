import "server-only";
import { sql, type SQL } from "drizzle-orm";

/** Parsing Working Values can normalize optional arrays. Keep the exact stored
 * Legal Business Name subtree on every human write, including absence.
 * The settlement guard still rejects stale callers attempting settled name changes. */
export function preserveLegalIdentityState(next: SQL, stored: SQL): SQL {
  return sql`jsonb_set(${next}, '{fields}',
    ((${next}->'fields') - array['business_legal_name']) ||
    (select coalesce(jsonb_object_agg(key, value), '{}'::jsonb)
      from jsonb_each(${stored}->'fields')
      where key in ('business_legal_name')))`;
}
