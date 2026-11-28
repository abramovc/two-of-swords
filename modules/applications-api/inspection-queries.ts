import "server-only";
import type { PoolClient } from "@neondatabase/serverless";
import type { PartnerTarget } from "@/modules/partner-access/authority";
import { getAcceptedFiservExecutionExistsSql } from "@/modules/applications/fiserv-accepted-execution-authority";
import { sql } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import type { InspectionSummary, InspectionDocument } from "./inspection-model";
import { UUID, ApiError } from "./input";

/** Allowlisted ordinary fields, never draft JSON, Notes, URLs or a directory. */
export async function listInspectionApplications(db: PoolClient, target: PartnerTarget, id?: string) {
  if (id !== undefined && !UUID.test(id)) throw new ApiError(404,"not_found");
  const accepted = new PgDialect().sqlToQuery(getAcceptedFiservExecutionExistsSql({ applicationId: sql`a.id`, organizationId: sql`a.organization_id` }));
  const { rows } = await db.query<InspectionSummary>(`select a.id, a.status, a.status_changed_at as "statusChangedAt",
    a.archived_at as "archivedAt", a.created_at as "createdAt", a.updated_at as "updatedAt",
    a.draft_data #>> '{business,legalName}' as "legalName", a.draft_data #>> '{business,dba}' as "dbaName",
    a.draft_data #>> '{business,email}' as email,
    a.owner_user_id as "ownerUserId", o.name as "ownerName", a.assignee_user_id as "assigneeUserId", u.name as "assigneeName",
    a.waiting_on as "waitingOn", a.created_by_caller_id as "callerId", (${accepted.sql.replace(/\$(\d+)/g, (_, n) => `$${Number(n) + 3}`)}) as "signatureAccepted"
    from applications a
    left join users o on o.id=a.owner_user_id
    left join users u on u.id=a.assignee_user_id
    where a.organization_id=$1 and a.created_by_caller_id=$2 and ($3::uuid is null or a.id=$3)
    order by a.updated_at desc, a.id desc`, [target.organizationId,target.callerId,id ?? null,...accepted.params]);
  if (id && rows.length !== 1) throw new ApiError(404,"not_found");
  return rows;
}

/** Canonical API Applications own their document requests. Metadata only. */
export async function inspectionDocuments(db: PoolClient, target: PartnerTarget, applicationId: string) {
  const { rows } = await db.query<InspectionDocument>(`select d.id, d.safe_display_filename as name,
    d.uploaded_at as "uploadedAt", d.size_bytes as "sizeBytes", d.uploaded_by_type as "uploadedByType"
    from applications a join document_request_rows r on r.organization_id=a.organization_id
      and r.application_id=a.id and r.scope_type='application' and r.scope_id=a.id and r.status='active'
    join public_submission_documents d on d.document_request_row_id=r.id and d.organization_id=r.organization_id
    where a.id=$1 and a.organization_id=$2 and a.created_by_caller_id=$3
      and d.status='uploaded' and d.deleted_at is null order by d.uploaded_at, d.id`, [applicationId,target.organizationId,target.callerId]);
  return rows;
}
