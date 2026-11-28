import type { PoolClient } from "@neondatabase/serverless";

export async function verifySetupTarget(client: Pick<PoolClient,"query">, env: NodeJS.ProcessEnv = process.env) {
  const expected = { database: env.SETUP_DATABASE_NAME, project: env.SETUP_NEON_PROJECT_ID, branch: env.SETUP_NEON_BRANCH_ID };
  if (env.SETUP_ALLOW !== "1" || env.VERCEL_ENV === "production" ||
      Object.values(expected).some(value => !value?.trim())) {
    throw new Error("Set SETUP_ALLOW=1 and the explicit isolated database, Neon project and branch identity.");
  }
  const result = await client.query(
    `select current_database() as database, current_setting('neon.project_id',true) as project,
     current_setting('neon.branch_id',true) as branch`);
  if (!result.rows[0] || Object.entries(expected).some(([key,value]) => result.rows[0][key] !== value)) {
    throw new Error("Setup database identity mismatch.");
  }
}
