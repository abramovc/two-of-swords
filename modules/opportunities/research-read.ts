import "server-only";
import { sql, type SQL } from "drizzle-orm";

/** Reads never execute or repair work. 0063 is required before these writers run. */
export function readWithOpportunityResearch<T>(subject: SQL, read: (projection: SQL) => Promise<T>): Promise<T> {
  return read(sql`public.opportunity_research_state(${subject})`);
}
