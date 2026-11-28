import { sql } from "drizzle-orm";
import { getDb } from "@/db/client";
import { sandboxReadiness } from "@/modules/partner-access/sandbox-readiness";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 15;

export async function POST(request: Request) {
  return sandboxReadiness(request, process.env, {
    readIdentity: async () => {
      const result = await getDb().execute(sql`
        select current_database() as database, current_user as role,
          current_setting('neon.project_id', true) as project,
          current_setting('neon.branch_id', true) as branch,
          current_setting('neon.endpoint_id', true) as endpoint
      `);
      return result.rows[0] ?? {};
    },
  });
}
