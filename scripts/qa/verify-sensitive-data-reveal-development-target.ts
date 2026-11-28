import { neon } from "@neondatabase/serverless";
import { config } from "dotenv";

import {
  describeFullStandardSetupIntegrationTarget,
  verifyFullStandardSetupIntegrationTarget,
} from "@/scripts/qa/full-standard-setup-integration-target";

config({ path: ".env.local" });

async function main() {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error("Development DATABASE_URL is unavailable.");
  }

  const verified = await verifyFullStandardSetupIntegrationTarget({
    ...process.env,
    FULL_STANDARD_SETUP_INTEGRATION_ALLOW: "1",
    FULL_STANDARD_SETUP_INTEGRATION_DATABASE_URL: databaseUrl,
  });
  const sql = neon(databaseUrl);
  const historyRows = await sql`
    select
      count(*)::integer as "migrationCount",
      max(created_at)::text as "latestCreatedAt"
    from drizzle.__drizzle_migrations
  `;
  const history = historyRows[0] as
    | { migrationCount: number; latestCreatedAt: string | null }
    | undefined;
  const schemaRows = await sql`
    select
      to_regclass('public.application_sensitive_data_access_events')::text as "auditTable",
      exists (
        select 1
        from information_schema.columns
        where table_schema = 'public'
          and table_name = 'organization_memberships'
          and column_name = 'can_reveal_sensitive_data'
      ) as "capabilityColumn",
      exists (
        select 1
        from information_schema.columns
        where table_schema = 'public'
          and table_name = 'organization_memberships'
          and column_name = 'can_reveal_sensitive_data'
          and is_nullable = 'NO'
      ) as "capabilityNotNull",
      exists (
        select 1
        from information_schema.columns
        where table_schema = 'public'
          and table_name = 'organization_memberships'
          and column_name = 'can_reveal_sensitive_data'
          and column_default = 'false'
      ) as "capabilityDefaultFalse",
      (
        select count(*)::integer
        from pg_constraint
        where conname in (
          'application_sensitive_data_access_events_application_scope_fk',
          'application_sensitive_data_access_events_actor_membership_scope_fk',
          'application_sensitive_data_access_events_auth_assurance_check',
          'application_sensitive_data_access_events_auth_policy_check',
          'application_sensitive_data_access_events_result_release_check'
        )
      ) as "expectedConstraintCount",
      (
        select count(*)::integer
        from pg_indexes
        where schemaname = 'public'
          and indexname in (
            'application_sensitive_data_access_events_application_occurred_at_idx',
            'application_sensitive_data_access_events_actor_occurred_at_idx'
          )
      ) as "expectedIndexCount",
      (
        select count(*)::integer
        from pg_enum
        inner join pg_type on pg_type.oid = pg_enum.enumtypid
        where pg_type.typname = 'application_sensitive_data_access_result'
          and pg_enum.enumlabel in (
            'revealed',
            'partially_revealed',
            'unavailable'
          )
      ) as "resultEnumCount"
  `;
  const schema = schemaRows[0] as
    | {
    auditTable: string | null;
    capabilityColumn: boolean;
    capabilityNotNull: boolean;
    capabilityDefaultFalse: boolean;
    expectedConstraintCount: number;
    expectedIndexCount: number;
    resultEnumCount: number;
      }
    | undefined;

  console.log(describeFullStandardSetupIntegrationTarget(verified.target));
  console.log(
    `Migration count ${history?.migrationCount ?? 0}; latest created_at ${history?.latestCreatedAt ?? "none"}.`,
  );
  console.log(
    `Reveal schema: audit table ${schema?.auditTable ? "present" : "absent"}; capability column ${schema?.capabilityColumn ? "present" : "absent"}.`,
  );
  console.log(
    `Capability shape: NOT NULL ${schema?.capabilityNotNull === true ? "verified" : "missing"}; default false ${schema?.capabilityDefaultFalse === true ? "verified" : "missing"}.`,
  );
  console.log(
    `Reveal integrity: ${schema?.expectedConstraintCount ?? 0}/5 named constraints; ${schema?.expectedIndexCount ?? 0}/2 named indexes; ${schema?.resultEnumCount ?? 0}/3 enum labels.`,
  );

  if (
    history?.latestCreatedAt !== "1786916941763" ||
    !schema?.auditTable ||
    !schema.capabilityColumn ||
    !schema.capabilityNotNull ||
    !schema.capabilityDefaultFalse ||
    schema.expectedConstraintCount !== 5 ||
    schema.expectedIndexCount !== 2 ||
    schema.resultEnumCount !== 3
  ) {
    throw new Error("Sensitive Data Reveal Development schema verification failed.");
  }
}

void main().catch(() => {
  console.error("Sensitive Data Reveal Development target verification failed.");
  process.exitCode = 1;
});
