import { verifyFullStandardSetupIntegrationTarget } from "./full-standard-setup-integration-target";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { config } from "dotenv";
import { Pool, neonConfig } from "@neondatabase/serverless";

// Read-only actual driver proof: execute the production SELECT projections over
// typed CTE values. No fixtures, DDL, history or provider operations are written.
config({ path: ".env.local", quiet: true });
neonConfig.webSocketConstructor = WebSocket;
const connectionString = process.env.DATABASE_URL;
assert.ok(connectionString, "Development database connection required");

const credentialSource = readFileSync("modules/partner-access/credentials.ts", "utf8");
const columns = credentialSource.match(/const operationColumns = `([^`]+)`;/)?.[1];
assert.ok(columns, "Actual credential SELECT projection must be inspected if its declaration changes");
const authoritySource = readFileSync("modules/partner-access/authority.ts", "utf8");
const capabilities = authoritySource.match(/c\.capabilities::text\[\] as capabilities/)?.[0];
assert.ok(capabilities, "Actual caller projection must decode the custom enum array");
async function main() {
  await verifyFullStandardSetupIntegrationTarget({ ...process.env, FULL_STANDARD_SETUP_INTEGRATION_DATABASE_URL: connectionString });
  const pool = new Pool({ connectionString, max: 1 });
  try {
    const db = await pool.connect();
    try {
      await db.query("begin read only");
      const identity = await db.query("select current_database() as database, current_user as role");
      assert.equal(identity.rows[0].database, process.env.QA_DATABASE_NAME);
      const capabilityResult = await db.query(`select c.capabilities as raw, ${capabilities}
        from (select ARRAY['applications:read','applications:create']::partner_capability[] as capabilities) c`);
      assert.equal(typeof capabilityResult.rows[0].raw, "string", "Revisit this regression if the driver's custom enum decoding changes");
      assert.deepEqual(capabilityResult.rows[0].capabilities, ["applications:read", "applications:create"]);
      const result = await db.query(`with fixture as (select null::varchar(100) as name,
        '11111111-1111-4111-8111-111111111111'::uuid as id,
        '22222222-2222-4222-8222-222222222222'::uuid as caller_id,
        '33333333-3333-4333-8333-333333333333'::uuid as actor_user_id,
        null::uuid as actor_principal_id, 'user_fixture'::text as clerk_actor_id, 'sandbox'::partner_environment as environment,
        'https://fixture.example'::text as clerk_issuer, 'org_fixture'::text as subject,
        ARRAY['applications:read','applications:create']::partner_capability[] as scopes,
        null::text as predecessor_key_id, null::text as provider_key_id, 'reserved'::text as state,
        now() as created_at, null::timestamptz as delivered_at)
        select ${columns} from fixture`);
      assert.deepEqual(result.rows[0].scopes, ["applications:read", "applications:create"]);
      assert.ok(result.rows[0].created_at instanceof Date);
      assert.ok(Array.isArray(JSON.parse(JSON.stringify(result.rows[0])).scopes));
      await db.query("rollback");
      console.log("906 read-only canonical Development driver proof passed: actual caller/operation projections decode enum arrays; no mutations.");
    } finally { db.release(); }
  } finally { await pool.end(); }
}
main().catch(() => { console.error("906 read-only driver proof failed; inspect assertions/connection without exposing credentials."); process.exitCode = 1; });
