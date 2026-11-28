import { config } from "dotenv";
import { neon } from "@neondatabase/serverless";

import {
  describeFullStandardSetupIntegrationTarget,
  verifyFullStandardSetupIntegrationTarget
} from "@/scripts/qa/full-standard-setup-integration-target";

config({ path: ".env.local" });

type PreflightRow = {
  applicationId: string;
  organizationId: string;
  createdAt: Date;
  createdByUserId: string;
  ownerUserId: string | null;
  assigneeUserId: string | null;
  packetAgentUserId: string | null;
  hasPacketSetup: boolean;
  creatorMembershipStatus: "active" | "disabled" | "invited" | null;
  ownerMembershipStatus: "active" | "disabled" | "invited" | null;
  assigneeMembershipStatus: "active" | "disabled" | "invited" | null;
};

type PreMigrationPreflightRow = {
  applicationId: string;
  organizationId: string;
  createdAt: Date;
  createdByUserId: string;
  packetAgentUserId: string | null;
  hasPacketSetup: boolean;
  creatorMembershipStatus: "active" | "disabled" | "invited" | null;
};

function getPreMigrationReasons(row: PreMigrationPreflightRow) {
  const reasons: string[] = [];

  if (!row.hasPacketSetup) reasons.push("packetless_application");
  if (row.packetAgentUserId && row.packetAgentUserId !== row.createdByUserId) {
    reasons.push("creator_packet_agent_mismatch");
  }
  if (row.creatorMembershipStatus !== "active") {
    reasons.push("creator_membership_not_active_or_missing");
  }

  return reasons;
}

function getReasons(row: PreflightRow) {
  const reasons: string[] = [];

  if (!row.hasPacketSetup) reasons.push("packetless_application");
  if (row.packetAgentUserId && row.packetAgentUserId !== row.createdByUserId) {
    reasons.push("creator_packet_agent_mismatch");
  }
  if (row.creatorMembershipStatus !== "active") {
    reasons.push("creator_membership_not_active_or_missing");
  }
  if (!row.ownerUserId || row.ownerMembershipStatus !== "active") {
    reasons.push("owner_missing_or_membership_not_active");
  }
  if (!row.assigneeUserId || row.assigneeMembershipStatus !== "active") {
    reasons.push("assignee_missing_or_membership_not_active");
  }

  return reasons;
}

async function main() {
  const verifiedTarget = await verifyFullStandardSetupIntegrationTarget();
  const sql = neon(verifiedTarget.databaseUrl);
  // This query intentionally uses only the schema that exists before 0029.
  // It is mirrored in the production runbook as an authorized read-only SQL
  // procedure; this executable remains development-target-only.
  const preMigrationRows = (await sql`
    select
      application.id as "applicationId",
      application.organization_id as "organizationId",
      application.created_at as "createdAt",
      application.created_by_user_id as "createdByUserId",
      packet_setup.assigned_agent_user_id as "packetAgentUserId",
      (packet_setup.id is not null) as "hasPacketSetup",
      creator_membership.status as "creatorMembershipStatus"
    from applications as application
    left join application_packet_setups as packet_setup
      on packet_setup.application_id = application.id
     and packet_setup.organization_id = application.organization_id
    left join organization_memberships as creator_membership
      on creator_membership.organization_id = application.organization_id
     and creator_membership.user_id = application.created_by_user_id
    order by application.created_at asc, application.id asc
  `) as PreMigrationPreflightRow[];
  const preMigrationFindings = preMigrationRows.map((row) => ({
    applicationId: row.applicationId,
    organizationId: row.organizationId,
    createdAt: row.createdAt,
    createdByUserId: row.createdByUserId,
    packetAgentUserId: row.packetAgentUserId,
    creatorMembershipStatus: row.creatorMembershipStatus,
    reasons: getPreMigrationReasons(row)
  }));

  const postMigrationRows = (await sql`
    select
      application.id as "applicationId",
      application.organization_id as "organizationId",
      application.created_at as "createdAt",
      application.created_by_user_id as "createdByUserId",
      application.owner_user_id as "ownerUserId",
      application.assignee_user_id as "assigneeUserId",
      packet_setup.assigned_agent_user_id as "packetAgentUserId",
      (packet_setup.id is not null) as "hasPacketSetup",
      creator_membership.status as "creatorMembershipStatus",
      owner_membership.status as "ownerMembershipStatus",
      assignee_membership.status as "assigneeMembershipStatus"
    from applications as application
    left join application_packet_setups as packet_setup
      on packet_setup.application_id = application.id
     and packet_setup.organization_id = application.organization_id
    left join organization_memberships as creator_membership
      on creator_membership.organization_id = application.organization_id
     and creator_membership.user_id = application.created_by_user_id
    left join organization_memberships as owner_membership
      on owner_membership.organization_id = application.organization_id
     and owner_membership.user_id = application.owner_user_id
    left join organization_memberships as assignee_membership
      on assignee_membership.organization_id = application.organization_id
     and assignee_membership.user_id = application.assignee_user_id
    order by application.created_at asc, application.id asc
  `) as PreflightRow[];
  const postMigrationFindings = postMigrationRows.map((row) => ({
    applicationId: row.applicationId,
    organizationId: row.organizationId,
    createdAt: row.createdAt,
    createdByUserId: row.createdByUserId,
    ownerUserId: row.ownerUserId,
    assigneeUserId: row.assigneeUserId,
    packetAgentUserId: row.packetAgentUserId,
    creatorMembershipStatus: row.creatorMembershipStatus,
    ownerMembershipStatus: row.ownerMembershipStatus,
    assigneeMembershipStatus: row.assigneeMembershipStatus,
    reasons: getReasons(row)
  }));

  console.log(
    JSON.stringify(
      {
        target: describeFullStandardSetupIntegrationTarget(verifiedTarget.target),
        preMigration: {
          totalApplications: preMigrationFindings.length,
          anomalies: preMigrationFindings.filter((finding) => finding.reasons.length > 0)
        },
        postMigration: {
          totalApplications: postMigrationFindings.length,
          anomalies: postMigrationFindings.filter((finding) => finding.reasons.length > 0)
        }
      },
      null,
      2
    )
  );
}

main().catch((error: unknown) => {
  console.error(
    error instanceof Error
      ? `Application responsibility preflight failed: ${error.message}`
      : "Application responsibility preflight failed."
  );
  process.exitCode = 1;
});
