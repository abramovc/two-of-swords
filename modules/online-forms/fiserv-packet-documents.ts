import { signingWriteAuthoritySql } from "@/modules/applications/signing-write-authority";
import "server-only";
import { applicationSubmissionIdSql } from "@/modules/applications/submission-occurrence-sql";

import { and, asc, eq, notExists, sql, type SQLWrapper } from "drizzle-orm";
import { getDb } from "@/db/client";
import {
  applications,
  documentRequestRows,
  individualPacketCompletionLinks,
  publicSubmissionDocuments,
  publicSubmissionSessions,
} from "@/db/schema";
import { getAcceptedFiservExecutionExistsSql } from "@/modules/applications/fiserv-accepted-execution-authority";
import { isApplicationDetailFullStandard } from "./full-standard-public-application-eligibility";
import { individualPacketAuthorityPredicate } from "./individual-packet-lineage";

type PacketDocumentTarget = {
  organizationId: string;
  publicSubmissionSessionId: string;
  applicationId?: string | null;
};
type PacketDocumentDb = Pick<ReturnType<typeof getDb>, "select">;

export function usesFiservPacketDocumentScope(session: {
  sourceType?: string | null;
  setupSnapshot?: unknown;
}) {
  return isApplicationDetailFullStandard({
    sourceType: session.sourceType,
    setupSnapshot: session.setupSnapshot,
  });
}

/** The persisted marker chooses ownership; malformed canonical lineage never falls back. */
function packetDocumentOwner(target: PacketDocumentTarget) {
  return sql`select app.id as application_id,
      coalesce(app.draft_data -> 'documentRequestOwnershipVersion' = '1'::jsonb, false) as application_owned
    from public_submission_sessions session
    left join individual_packet_completion_links link on link.id = session.individual_packet_completion_link_id
    left join applications app on app.id = link.application_id
    where session.id = ${target.publicSubmissionSessionId} and session.organization_id = ${target.organizationId}
      ${target.applicationId ? sql`and app.id = ${target.applicationId}` : sql``}
      and (app.draft_data -> 'documentRequestOwnershipVersion' is null or (
        app.draft_data -> 'documentRequestOwnershipVersion' = '1'::jsonb
        and app.organization_id = ${target.organizationId} and link.organization_id = app.organization_id
        and session.source_type = 'individual_packet' and session.online_application_form_id is null
        and (session.converted_application_id is null or session.converted_application_id = app.id)
        and ${individualPacketAuthorityPredicate(sql`app.id`, sql`session.id`)}
        -- A contradictory claim is not an absent requirement. Inspect every
        -- active package row naming this owner through any persisted edge,
        -- including foreign-tenant rows, before admitting the inventory.
        and not exists (
          select 1 from document_request_rows claimed
          where claimed.source = 'package_default' and claimed.status = 'active'
            and (claimed.scope_id = app.id or claimed.application_id = app.id
              or claimed.public_submission_session_id = session.id)
            and (claimed.organization_id = app.organization_id
              and claimed.scope_type = 'application' and claimed.scope_id = app.id
              and claimed.application_id = app.id
              and claimed.public_submission_session_id is null
              and claimed.online_application_form_id is null) is not true
        )
      ))`;
}

/** Collection purpose is independent of document-only round membership. */
export function fiservPacketDocumentPredicate(
  target: PacketDocumentTarget,
  row: SQLWrapper = documentRequestRows,
) {
  return sql`${row}.organization_id = ${target.organizationId}
    and exists (select 1 from (${packetDocumentOwner(target)}) document_owner where
      case when document_owner.application_owned then
        ${row}.scope_type = 'application' and ${row}.scope_id = document_owner.application_id
        and ${row}.application_id = document_owner.application_id and ${row}.public_submission_session_id is null
      else ${row}.scope_type = 'public_submission_session'
        and ${row}.scope_id = ${target.publicSubmissionSessionId}
        and ${row}.public_submission_session_id = ${target.publicSubmissionSessionId} end)
    and ${row}.source = 'package_default' and ${row}.status = 'active'`;
}

export function fiservPacketReceiptPredicate(
  target: PacketDocumentTarget,
  row: SQLWrapper = documentRequestRows,
  receipt: SQLWrapper = publicSubmissionDocuments,
) {
  return sql`${receipt}.document_request_row_id = ${row}.id
    and ${receipt}.organization_id = ${target.organizationId}
    and exists (select 1 from (${packetDocumentOwner(target)}) document_owner where
      case when document_owner.application_owned then
        ${receipt}.application_id = document_owner.application_id
        and (${receipt}.public_submission_session_id is null or ${receipt}.public_submission_session_id = ${target.publicSubmissionSessionId})
      else ${receipt}.public_submission_session_id = ${target.publicSubmissionSessionId} end)
    and ${receipt}.requirement_key = ${row}.request_key
    ${target.applicationId ? sql`and ${receipt}.application_id = ${target.applicationId}` : sql``}
    and ${receipt}.status = 'uploaded' and ${receipt}.deleted_at is null`;
}

export async function getFiservPacketDocumentRows(
  target: PacketDocumentTarget,
  db: PacketDocumentDb = getDb(),
) {
  return db
    .select()
    .from(documentRequestRows)
    .where(fiservPacketDocumentPredicate(target))
    .orderBy(
      asc(documentRequestRows.displayOrder),
      asc(documentRequestRows.label),
    );
}

export async function getFiservPacketDocumentReceipts(
  target: PacketDocumentTarget,
  db: PacketDocumentDb = getDb(),
) {
  return db
    .select({
      id: publicSubmissionDocuments.id,
      documentRequestRowId: publicSubmissionDocuments.documentRequestRowId,
      requirementKey: publicSubmissionDocuments.requirementKey,
      documentType: publicSubmissionDocuments.documentType,
      safeDisplayFilename: publicSubmissionDocuments.safeDisplayFilename,
      mimeType: publicSubmissionDocuments.mimeType,
      sizeBytes: publicSubmissionDocuments.sizeBytes,
      status: publicSubmissionDocuments.status,
      uploadedAt: publicSubmissionDocuments.uploadedAt,
    })
    .from(documentRequestRows)
    .innerJoin(publicSubmissionDocuments, fiservPacketReceiptPredicate(target))
    .where(fiservPacketDocumentPredicate(target))
    .orderBy(
      asc(publicSubmissionDocuments.uploadedAt),
      asc(publicSubmissionDocuments.documentType),
    );
}

export async function hasRequiredFiservPacketDocuments(
  target: PacketDocumentTarget,
  db: PacketDocumentDb = getDb(),
) {
  const missing = await db
    .select({ id: documentRequestRows.id })
    .from(documentRequestRows)
    .where(
      and(
        fiservPacketDocumentPredicate(target),
        eq(documentRequestRows.requirementLevel, "required"),
        notExists(
          db
            .select({ id: publicSubmissionDocuments.id })
            .from(publicSubmissionDocuments)
            .where(fiservPacketReceiptPredicate(target)),
        ),
      ),
    )
    .limit(1);
  if (missing.length) return false;
  return hasFiservPacketDocumentAuthority(target, db);
}

/** Empty requirements are valid only when the durable document authority is valid. */
export async function hasFiservPacketDocumentAuthority(
  target: PacketDocumentTarget,
  db: PacketDocumentDb = getDb(),
) {
  const owner = await db.select({ id: publicSubmissionSessions.id }).from(publicSubmissionSessions)
    .where(and(eq(publicSubmissionSessions.id, target.publicSubmissionSessionId), sql`exists (${packetDocumentOwner(target)})`));
  return owner.length === 1;
}

/** Internal row edits share Application serialization with submission/signing. */
export async function updateCanonicalFiservPacketDocumentRow({
  database: db = getDb(),
  organizationId,
  rowId,
  values,
}: {
  database?: Pick<ReturnType<typeof getDb>, "select" | "execute" | "update" | "batch">;
  organizationId: string;
  rowId: string;
  values:
    | {
        label: string;
        requirementLevel: "requested" | "required";
        updatedAt: Date;
      }
    | { status: "removed"; updatedAt: Date };
}) {
  const [applicationOwner] = await db.select({ id: applications.id,
    signingAuthority: signingWriteAuthoritySql(applications.id),
    submissionId: applicationSubmissionIdSql(applications.id, applications.organizationId) })
    .from(documentRequestRows).innerJoin(applications, and(
      eq(applications.id, documentRequestRows.applicationId),
      eq(applications.organizationId, documentRequestRows.organizationId),
    )).where(and(eq(documentRequestRows.id, rowId), eq(documentRequestRows.organizationId, organizationId),
      eq(documentRequestRows.source, "package_default"),
      sql`${applications.draftData} -> 'documentRequestOwnershipVersion' is not null`));
  if (applicationOwner) {
    const lock = db.execute(sql`select id from applications where id = ${applicationOwner.id} and organization_id = ${organizationId} for update`);
    const mutation = db.update(documentRequestRows).set(values).where(and(
      eq(documentRequestRows.id, rowId), eq(documentRequestRows.organizationId, organizationId),
      eq(documentRequestRows.applicationId, applicationOwner.id), eq(documentRequestRows.scopeType, "application"),
      eq(documentRequestRows.scopeId, applicationOwner.id), sql`${documentRequestRows.publicSubmissionSessionId} is null`,
      eq(documentRequestRows.source, "package_default"), eq(documentRequestRows.status, "active"),
      sql`exists (select 1 from applications app where app.id = ${applicationOwner.id}
        and app.draft_data -> 'documentRequestOwnershipVersion' = '1'::jsonb
        and app.archived_at is null and app.status in ('draft', 'in_progress')
        and ${signingWriteAuthoritySql(applicationOwner.id)} = ${applicationOwner.signingAuthority}
        and ${applicationSubmissionIdSql(applicationOwner.id, organizationId)} is not distinct from ${applicationOwner.submissionId}::uuid
        and not ${getAcceptedFiservExecutionExistsSql({ organizationId, applicationId: applicationOwner.id })})`,
    )).returning();
    const [, rows] = await db.batch([lock, mutation]);
    return { handled: true, row: rows[0] ?? null } as const;
  }
  const [owner] = await db
    .select({
      applicationId: individualPacketCompletionLinks.applicationId,
      sessionId: publicSubmissionSessions.id,
      sourceType: publicSubmissionSessions.sourceType,
      setupSnapshot: individualPacketCompletionLinks.setupSnapshot,
    })
    .from(documentRequestRows)
    .innerJoin(
      publicSubmissionSessions,
      and(
        eq(
          publicSubmissionSessions.id,
          documentRequestRows.publicSubmissionSessionId,
        ),
        eq(publicSubmissionSessions.id, documentRequestRows.scopeId),
        eq(
          publicSubmissionSessions.organizationId,
          documentRequestRows.organizationId,
        ),
      ),
    )
    .innerJoin(
      individualPacketCompletionLinks,
      and(
        eq(
          individualPacketCompletionLinks.id,
          publicSubmissionSessions.individualPacketCompletionLinkId,
        ),
        eq(
          individualPacketCompletionLinks.organizationId,
          documentRequestRows.organizationId,
        ),
      ),
    )
    .where(
      and(
        eq(documentRequestRows.id, rowId),
        eq(documentRequestRows.organizationId, organizationId),
        eq(documentRequestRows.scopeType, "public_submission_session"),
        eq(documentRequestRows.source, "package_default"),
      ),
    );
  if (!owner || !usesFiservPacketDocumentScope(owner))
    return { handled: false } as const;
  if (!owner.applicationId) return { handled: true, row: null } as const;

  const target = {
    organizationId,
    applicationId: owner.applicationId,
    publicSubmissionSessionId: owner.sessionId,
  };
  // Same two-statement Read Committed pattern as application-signed-input-write:
  // acquire the parent lock first, then inspect fresh durable lifecycle authority.
  // Internal editing does not depend on the public link's expiry or pricing.
  const lock = db.execute(sql`
    select id from applications where id = ${target.applicationId}
      and organization_id = ${organizationId} for update
  `);
  const mutation = db
    .update(documentRequestRows)
    .set(values)
    .where(
      and(
        eq(documentRequestRows.id, rowId),
        fiservPacketDocumentPredicate(target),
        sql`exists (
      select 1 from applications application
      inner join individual_packet_completion_links link
        on link.application_id = application.id and link.organization_id = application.organization_id
      inner join public_submission_sessions session
        on session.individual_packet_completion_link_id = link.id
        and session.organization_id = application.organization_id
      where application.id = ${target.applicationId}
        and application.organization_id = ${organizationId}
        and application.archived_at is null and application.status in ('draft', 'in_progress')
        and session.id = ${target.publicSubmissionSessionId}
        and session.status in ('email_captured', 'in_progress') and session.submitted_at is null
        and ${individualPacketAuthorityPredicate(sql`application.id`, sql`session.id`)}
        and not ${getAcceptedFiservExecutionExistsSql(target)}
    )`,
      ),
    )
    .returning();
  const [, rows] = await db.batch([lock, mutation]);
  return { handled: true, row: rows[0] ?? null } as const;
}

/** Append after the existing eligibility CTEs; retain their parent lock order. */
export function fiservPacketDocumentReadinessCtes(
  target: PacketDocumentTarget & { applicationId: string },
  eligible: SQLWrapper,
) {
  return sql`
    locked_packet_document_rows as materialized (
      select packet_row.* from document_request_rows packet_row
      inner join ${eligible} on true
      where ${fiservPacketDocumentPredicate(target, sql`packet_row`)}
      order by packet_row.id
      for update of packet_row
    ),
    locked_packet_document_receipts as materialized (
      select receipt.* from public_submission_documents receipt
      inner join locked_packet_document_rows packet_row
        on ${fiservPacketReceiptPredicate(target, sql`packet_row`, sql`receipt`)}
      where packet_row.requirement_level = 'required'
      order by receipt.id
      for update of receipt
    ),
    packet_documents_ready as materialized (
      select ${eligible}.public_submission_session_id from ${eligible}
      where exists (${packetDocumentOwner(target)}) and not exists (
        select 1 from locked_packet_document_rows packet_row
        where packet_row.requirement_level = 'required' and not exists (
          select 1 from locked_packet_document_receipts receipt
          where receipt.document_request_row_id = packet_row.id
        )
      )
    )`;
}
