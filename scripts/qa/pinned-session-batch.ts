import type { PoolClient } from "@neondatabase/serverless";

/** Run the HTTP writer's batch on an independently observable QA connection.
 * Preserve a caller-owned transaction; otherwise own exactly this batch.
 */
export function addPinnedSessionBatch<T extends object>(
  database: T,
  client: PoolClient,
  inTransaction: () => boolean,
): T {
  return Object.assign(database, {
    async batch(queries: PromiseLike<unknown>[]) {
      const ownsTransaction = !inTransaction();
      if (ownsTransaction) await client.query("begin");
      try {
        const results: unknown[] = [];
        for (const query of queries) results.push(await query);
        if (ownsTransaction) await client.query("commit");
        return results;
      } catch (error) {
        if (ownsTransaction) await client.query("rollback");
        throw error;
      }
    },
  });
}
