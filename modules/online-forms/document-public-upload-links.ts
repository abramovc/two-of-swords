import "server-only";
import { applicationOwnsDocumentRequests } from "@/modules/applications/document-ownership";

import { formatOperationalTimestamp } from "@/lib/datetime";

import { and, eq, isNull, ne, or, sql } from "drizzle-orm";

import { getDb } from "@/db/client";
import {
  applications,
  individualPacketCompletionLinks,
  merchants,
  publicDocumentUploadLinks,
  publicSubmissionSessions,
  users,
  type PublicDocumentUploadLink,
} from "@/db/schema";
import {
  type DocumentRequestFileSummary,
} from "@/modules/online-forms/document-request-rows";
import {
  getCurrentActiveDocumentRequestRound,
  getLatestSubmittedDocumentRequestRound,
  listDocumentRequestRoundRowsWithFiles,
} from "@/modules/online-forms/document-request-rounds";
import { getDocumentPublicUploadPath } from "@/modules/online-forms/public-paths";
import {
  generateDocumentPublicUploadToken,
  getDocumentPublicUploadLinkExpiry,
  hashDocumentPublicUploadToken,
} from "@/modules/online-forms/session-tokens";
import {
  getPublicFormContact,
  type PublicFormContact,
} from "@/modules/online-forms/public-contact";
import type {
  PublicDocumentRequestStatus,
  PublicDocumentUploadRequest,
  PublicDocumentUploadState,
} from "@/components/online-forms/public-document-upload-view";

export type DocumentPublicUploadRequestScopeType =
  | "application"
  | "public_submission_session";

export type DocumentPublicUploadLinkStatus =
  | "active"
  | "submitted"
  | "revoked";

export const DEFAULT_DOCUMENT_PUBLIC_UPLOAD_REQUEST_MESSAGE =
  "Please upload the requested documents below so we can continue reviewing your application.";

export type CreateDocumentPublicUploadLinkInput = {
  organizationId: string;
  applicationId: string;
  createdByUserId: string;
  requestScope?:
    | {
        type: "application";
      }
    | {
        type: "public_submission_session";
        publicSubmissionSessionId: string;
      };
  tokenExpiresAt?: Date;
  // Only the explicit Create action may replace a revoked credential.
  replaceRevokedLinkId?: string;
  now?: Date;
};

export type CreatedDocumentPublicUploadLink = {
  rawToken: string;
  publicPath: string;
  link: {
    id: string;
    organizationId: string;
    applicationId: string;
    publicSubmissionSessionId: string | null;
    requestScopeType: DocumentPublicUploadRequestScopeType;
    requestScopeId: string;
    requestMessage: string | null;
    status: DocumentPublicUploadLinkStatus;
    tokenExpiresAt: Date | null;
    revokedAt: Date | null;
    submittedAt: Date | null;
    lastOpenedAt: Date | null;
    createdAt: Date;
    updatedAt: Date;
  };
};

export type ResolvedDocumentPublicUploadLink =
  | {
      state: "invalid";
    }
  | {
      state: "expired";
      public: {
        state: "expired";
        requestTitle: string;
        expiredTitle: string;
        expiredMessage: string;
      };
    }
  | {
      state: Exclude<PublicDocumentUploadState, "expired" | "invalid">;
      public: {
        state: Exclude<PublicDocumentUploadState, "expired" | "invalid">;
        businessName: string | null;
        contactName: string | null;
        requestTitle: string;
        requestMessage: string;
        dueLabel: string | null;
        documents: PublicDocumentUploadRequest[];
        requestedCount: number;
        receivedCount: number;
        publicContact: PublicFormContact | null;
      };
      serverAccess: {
        linkId: string;
        organizationId: string;
        applicationId: string;
        requestScopeType: DocumentPublicUploadRequestScopeType;
        requestScopeId: string;
        publicSubmissionSessionId: string | null;
        documentRows: Array<{
          viewKey: string;
          documentRequestRowId: string;
          documentRequestRoundId: string;
          documentRequestRoundItemId: string;
          requestKey: string;
          label: string;
        }>;
      };
    };

type ClassifiableDocumentPublicUploadLink = Pick<
  PublicDocumentUploadLink,
  "status" | "tokenExpiresAt" | "revokedAt" | "submittedAt"
>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function getRecordObject(value: unknown, fieldName: string) {
  if (!isRecord(value)) {
    return {};
  }

  const fieldValue = value[fieldName];

  return isRecord(fieldValue) ? fieldValue : {};
}

function getRecordString(value: Record<string, unknown>, fieldName: string) {
  const fieldValue = value[fieldName];

  return typeof fieldValue === "string" ? fieldValue.trim() : "";
}

function getBusinessName(application: {
  draftData: Record<string, unknown>;
  merchantDisplayName?: string | null;
  merchantLegalName: string | null;
  merchantDbaName: string | null;
}) {
  const businessDraft = getRecordObject(application.draftData, "business");
  const name =
    application.merchantDisplayName?.trim() ||
    application.merchantDbaName?.trim() ||
    application.merchantLegalName?.trim() ||
    getRecordString(businessDraft, "dbaName") ||
    getRecordString(businessDraft, "legalName");

  return name || null;
}

function getDueLabel(tokenExpiresAt: Date | null) {
  if (!tokenExpiresAt) {
    return null;
  }

  return `Available until ${formatOperationalTimestamp(tokenExpiresAt, {
    month: "short",
    day: "numeric",
    year: "numeric",
  })}`;
}

function getDocumentStatus(
  files: DocumentRequestFileSummary[],
): PublicDocumentRequestStatus {
  return files.length > 0 ? "uploaded" : "needed";
}

function getSafeReceiptLabel(files: DocumentRequestFileSummary[]) {
  if (files.length === 0) {
    return null;
  }

  if (files.length === 1) {
    return files[0]?.safeDisplayFilename ?? null;
  }

  return `${files.length} files uploaded`;
}

function getRequestScope(input: CreateDocumentPublicUploadLinkInput) {
  if (input.requestScope?.type === "public_submission_session") {
    return {
      requestScopeType: "public_submission_session" as const,
      requestScopeId: input.requestScope.publicSubmissionSessionId,
      publicSubmissionSessionId: input.requestScope.publicSubmissionSessionId,
    };
  }

  return {
    requestScopeType: "application" as const,
    requestScopeId: input.applicationId,
    publicSubmissionSessionId: null,
  };
}

export function classifyDocumentPublicUploadLinkState(
  link: ClassifiableDocumentPublicUploadLink | null | undefined,
  now = new Date(),
): PublicDocumentUploadState {
  if (!link || link.revokedAt || link.status === "revoked") {
    return "invalid";
  }

  // Submitted is terminal/read-only for public upload: it remains submitted
  // even after the original upload window has passed.
  if (link.submittedAt || link.status === "submitted") {
    return "submitted";
  }

  if (link.status !== "active") {
    return "invalid";
  }

  if (link.tokenExpiresAt && link.tokenExpiresAt <= now) {
    return "expired";
  }

  return "active";
}

export async function createDocumentPublicUploadLink(
  input: CreateDocumentPublicUploadLinkInput,
): Promise<CreatedDocumentPublicUploadLink | null> {
  const db = getDb();
  const now = input.now ?? new Date();
  const requestScope = getRequestScope(input);
  const [application] = await db
    .select({
      id: applications.id,
      organizationId: applications.organizationId,
      archivedAt: applications.archivedAt,
      draftData: applications.draftData,
    })
    .from(applications)
    .where(
      and(
        eq(applications.id, input.applicationId),
        eq(applications.organizationId, input.organizationId),
      ),
    );

  if (!application || application.archivedAt ||
      (application.draftData?.documentRequestOwnershipVersion !== undefined &&
       !applicationOwnsDocumentRequests(application.draftData))) {
    return null;
  }

  if (requestScope.publicSubmissionSessionId && applicationOwnsDocumentRequests(application.draftData)) return null;

  if (requestScope.publicSubmissionSessionId) {
    const [session] = await db
      .select({
        id: publicSubmissionSessions.id,
        organizationId: publicSubmissionSessions.organizationId,
        convertedApplicationId: publicSubmissionSessions.convertedApplicationId,
      })
      .from(publicSubmissionSessions)
      .leftJoin(
        individualPacketCompletionLinks,
        and(
          eq(
            individualPacketCompletionLinks.id,
            publicSubmissionSessions.individualPacketCompletionLinkId,
          ),
          eq(
            individualPacketCompletionLinks.organizationId,
            publicSubmissionSessions.organizationId,
          ),
        ),
      )
      .where(
        and(
          eq(publicSubmissionSessions.id, requestScope.publicSubmissionSessionId),
          eq(publicSubmissionSessions.organizationId, input.organizationId),
          or(
            eq(publicSubmissionSessions.convertedApplicationId, input.applicationId),
            eq(individualPacketCompletionLinks.applicationId, input.applicationId),
          ),
        ),
      );

    if (!session) {
      return null;
    }
  }

  const rawToken = generateDocumentPublicUploadToken();
  const tokenHash = hashDocumentPublicUploadToken(rawToken);
  const publicPath = getDocumentPublicUploadPath(rawToken);
  const scopeWhere = and(
    eq(publicDocumentUploadLinks.organizationId, input.organizationId),
    eq(publicDocumentUploadLinks.applicationId, input.applicationId),
    eq(publicDocumentUploadLinks.requestScopeType, requestScope.requestScopeType),
    eq(publicDocumentUploadLinks.requestScopeId, requestScope.requestScopeId),
  );
  // As with Application completion links, serialize creation and then read the
  // committed credential. A concurrent/retried call must never rotate it.
  const authority = sql`applications.id = ${input.applicationId}
    and applications.organization_id = ${input.organizationId}
    and applications.archived_at is null
    and exists (select 1 from organization_memberships actor
      where actor.organization_id = applications.organization_id
        and actor.user_id = ${input.createdByUserId} and actor.status = 'active'
        and (actor.role = 'admin' or applications.owner_user_id = actor.user_id
          or applications.assignee_user_id = actor.user_id))
    and (not (applications.draft_data ? 'documentRequestOwnershipVersion')
      or applications.draft_data -> 'documentRequestOwnershipVersion' = '1'::jsonb)
    and (${requestScope.publicSubmissionSessionId}::uuid is null or (
      coalesce(applications.draft_data -> 'documentRequestOwnershipVersion', 'null'::jsonb) <> '1'::jsonb
      and exists (select 1 from public_submission_sessions session
        left join individual_packet_completion_links completion
          on completion.id = session.individual_packet_completion_link_id
          and completion.organization_id = session.organization_id
        where session.id = ${requestScope.publicSubmissionSessionId}::uuid
          and session.organization_id = applications.organization_id
          and (session.converted_application_id = applications.id
            or completion.application_id = applications.id))))`;
  const [, , , links] = await db.batch([
    db.execute(sql`select id from applications where ${authority} for update`),
    db.execute(sql`with created_link as (insert into public_document_upload_links
      (organization_id, application_id, created_by_user_id,
       public_submission_session_id, request_scope_type, request_scope_id,
       token_hash, public_path, status, token_expires_at, created_at, updated_at)
      select ${input.organizationId}, ${input.applicationId}, ${input.createdByUserId},
        ${requestScope.publicSubmissionSessionId}::uuid, ${requestScope.requestScopeType},
        ${requestScope.requestScopeId}, ${tokenHash}, ${publicPath}, 'active',
        ${(input.tokenExpiresAt ?? getDocumentPublicUploadLinkExpiry(now)).toISOString()}::timestamptz,
        ${now.toISOString()}::timestamptz, ${now.toISOString()}::timestamptz
      from applications where ${authority}
        and not exists (select 1 from public_document_upload_links where ${scopeWhere})
      returning id, organization_id, application_id
    ) insert into document_request_rounds
      (organization_id, application_id, public_document_upload_link_id, status,
       request_message_snapshot, created_by_user_id, activated_at, expires_at, created_at, updated_at)
      select organization_id, application_id, id, 'active',
        ${DEFAULT_DOCUMENT_PUBLIC_UPLOAD_REQUEST_MESSAGE}, ${input.createdByUserId},
        ${now.toISOString()}::timestamptz,
        ${getDocumentPublicUploadLinkExpiry(now).toISOString()}::timestamptz,
        ${now.toISOString()}::timestamptz, ${now.toISOString()}::timestamptz
      from created_link`),
    db.update(publicDocumentUploadLinks).set({
      tokenHash, publicPath, status: "active",
      tokenExpiresAt: input.tokenExpiresAt ?? getDocumentPublicUploadLinkExpiry(now),
      revokedAt: null, revokedByUserId: null, submittedAt: null,
      lastOpenedAt: null, updatedAt: now,
    }).where(and(
      scopeWhere,
      eq(publicDocumentUploadLinks.id, input.replaceRevokedLinkId ?? "00000000-0000-0000-0000-000000000000"),
      eq(publicDocumentUploadLinks.status, "revoked"),
      sql`exists (select 1 from applications where ${authority})`,
      sql`(select count(*) from public_document_upload_links candidate
        where candidate.organization_id = ${input.organizationId}
          and candidate.application_id = ${input.applicationId}
          and candidate.request_scope_type = ${requestScope.requestScopeType}
          and candidate.request_scope_id = ${requestScope.requestScopeId}) = 1`,
    )),
    db.select().from(publicDocumentUploadLinks).where(and(
      scopeWhere, sql`exists (select 1 from applications where ${authority})`,
    )).limit(2),
  ]);
  const link = links.length === 1 ? links[0] : null;
  if (!link || link.revokedAt || link.status === "revoked" || !link.publicPath) return null;
  return {
    rawToken: link.publicPath.slice("/forms/documents/".length),
    publicPath: link.publicPath,
    link: { ...link, requestScopeType: link.requestScopeType as DocumentPublicUploadRequestScopeType },
  };
}

export async function resolveDocumentPublicUploadLinkByToken({
  token,
  markOpened = false,
  forMutation = false,
  now = new Date(),
}: {
  token: string;
  markOpened?: boolean;
  forMutation?: boolean;
  now?: Date;
}): Promise<ResolvedDocumentPublicUploadLink> {
  const trimmedToken = token.trim();

  if (!trimmedToken) {
    return { state: "invalid" };
  }

  const db = getDb();
  const tokenHash = hashDocumentPublicUploadToken(trimmedToken);
  const [link] = await db
    .select({
      id: publicDocumentUploadLinks.id,
      organizationId: publicDocumentUploadLinks.organizationId,
      applicationId: publicDocumentUploadLinks.applicationId,
      publicSubmissionSessionId:
        publicDocumentUploadLinks.publicSubmissionSessionId,
      requestScopeType: publicDocumentUploadLinks.requestScopeType,
      requestScopeId: publicDocumentUploadLinks.requestScopeId,
      status: publicDocumentUploadLinks.status,
      requestMessage: publicDocumentUploadLinks.requestMessage,
      tokenExpiresAt: publicDocumentUploadLinks.tokenExpiresAt,
      revokedAt: publicDocumentUploadLinks.revokedAt,
      submittedAt: publicDocumentUploadLinks.submittedAt,
    })
    .from(publicDocumentUploadLinks)
    .where(eq(publicDocumentUploadLinks.tokenHash, tokenHash));

  if (!link || link.revokedAt || link.status === "revoked") {
    return { state: "invalid" };
  }

  if (link.status !== "active" && link.status !== "submitted") {
    return { state: "invalid" };
  }

  const [linkDisplay] = await db
    .select({
      applicationDraftData: applications.draftData,
      applicationArchivedAt: applications.archivedAt,
      merchantDisplayName: merchants.displayName,
      merchantLegalName: merchants.legalName,
      merchantDbaName: merchants.dbaName,
      createdByUserName: users.name,
      createdByUserEmail: users.email,
    })
    .from(publicDocumentUploadLinks)
    .innerJoin(
      applications,
      and(
        eq(publicDocumentUploadLinks.applicationId, applications.id),
        eq(publicDocumentUploadLinks.organizationId, applications.organizationId),
      ),
    )
    .leftJoin(merchants, eq(applications.merchantId, merchants.id))
    .leftJoin(users, eq(publicDocumentUploadLinks.createdByUserId, users.id))
    .where(eq(publicDocumentUploadLinks.id, link.id));

  if (!linkDisplay) {
    return { state: "invalid" };
  }

  if (linkDisplay.applicationArchivedAt) {
    return { state: "invalid" };
  }

  const activeRound = await getCurrentActiveDocumentRequestRound({
    organizationId: link.organizationId,
    linkId: link.id,
    requireUnambiguous: forMutation,
  }).catch(() => undefined);
  if (activeRound === undefined) return { state: "invalid" };
  const roundIsExpired =
    activeRound?.status === "active" &&
    activeRound.expiresAt &&
    activeRound.expiresAt <= now;

  if (roundIsExpired) {
    return {
      state: "expired",
      public: {
        state: "expired",
        requestTitle: "Upload requested documents",
        expiredTitle: "This document request window has expired",
        expiredMessage:
          "Contact the person who requested these documents if another upload window is needed.",
      },
    };
  }

  const latestSubmittedRound = activeRound
    ? null
    : await getLatestSubmittedDocumentRequestRound({
        organizationId: link.organizationId,
        linkId: link.id,
      });
  const resolvedRound = activeRound ?? latestSubmittedRound;
  const rows = resolvedRound
    ? await listDocumentRequestRoundRowsWithFiles({
        organizationId: link.organizationId,
        roundId: resolvedRound.id,
      })
    : [];
  if (applicationOwnsDocumentRequests(linkDisplay.applicationDraftData) && (
    link.requestScopeType !== "application" || link.requestScopeId !== link.applicationId ||
    link.publicSubmissionSessionId !== null || rows.some(row =>
      row.scopeType !== "application" || row.scopeId !== link.applicationId ||
      row.applicationId !== link.applicationId || row.publicSubmissionSessionId !== null)
  )) return { state: "invalid" };
  // This is a public projection of existing membership identity, not a new
  // bearer credential. Admission still requires this link's active membership.
  const documentRows = rows.map((row) => ({
    viewKey: hashDocumentPublicUploadToken(
      JSON.stringify(["document-round-item-v1", tokenHash, row.roundItemId]),
    ),
    documentRequestRowId: row.id,
    documentRequestRoundId: row.roundId,
    documentRequestRoundItemId: row.roundItemId,
    requestKey: row.requestKey,
    label: row.label,
  }));
  const documents = rows.map((row, index): PublicDocumentUploadRequest => ({
    viewKey: documentRows[index].viewKey,
    label: row.label,
    required: row.requirementLevel === "required",
    status: getDocumentStatus(row.files),
    safeReceiptLabel: getSafeReceiptLabel(row.files),
  }));
  const receivedCount = rows.filter((row) => row.files.length > 0).length;
  const publicState: Exclude<PublicDocumentUploadState, "expired" | "invalid"> =
    activeRound ? "active" : "submitted";
  const publicContact = getPublicFormContact({
    name: linkDisplay.createdByUserName,
    email: linkDisplay.createdByUserEmail,
  });

  if (markOpened) {
    await db
      .update(publicDocumentUploadLinks)
      .set({
        lastOpenedAt: now,
        updatedAt: now,
      })
      .where(eq(publicDocumentUploadLinks.id, link.id));
  }

  const requestScopeType =
    link.requestScopeType as DocumentPublicUploadRequestScopeType;

  return {
    state: publicState,
    public: {
      state: publicState,
      businessName: getBusinessName({
        draftData: linkDisplay.applicationDraftData,
        merchantDisplayName: linkDisplay.merchantDisplayName,
        merchantLegalName: linkDisplay.merchantLegalName,
        merchantDbaName: linkDisplay.merchantDbaName,
      }),
      contactName: publicContact?.contactName ?? null,
      requestTitle: "Upload requested documents",
      requestMessage:
        resolvedRound?.requestMessageSnapshot?.trim() ||
        link.requestMessage?.trim() ||
        DEFAULT_DOCUMENT_PUBLIC_UPLOAD_REQUEST_MESSAGE,
      dueLabel: getDueLabel(activeRound?.expiresAt ?? null),
      documents,
      requestedCount: documents.length,
      receivedCount,
      publicContact,
    },
    serverAccess: {
      linkId: link.id,
      organizationId: link.organizationId,
      applicationId: link.applicationId,
      requestScopeType,
      requestScopeId: link.requestScopeId,
      publicSubmissionSessionId: link.publicSubmissionSessionId,
      documentRows,
    },
  };
}

export async function markDocumentPublicUploadLinkSubmitted({
  access,
  tokenHash,
}: {
  access: Extract<ResolvedDocumentPublicUploadLink, { serverAccess: unknown }>["serverAccess"];
  tokenHash: string;
}) {
  const roundId = access.documentRows[0]?.documentRequestRoundId;
  if (!roundId || access.documentRows.some(row => row.documentRequestRoundId !== roundId)) return null;
  const expectedItems = access.documentRows.map(row => ({ itemId: row.documentRequestRoundItemId, rowId: row.documentRequestRowId }));
  if (new Set(expectedItems.map(item => item.itemId)).size !== expectedItems.length) return null;
  const db = getDb();
  // Same Application-first durable boundary as document upload. Separate batch
  // statements inspect fresh state after waiting for each lock. Parent locks
  // also block new FK memberships/rounds until the final authority check.
  const results = await db.batch([
    db.execute(sql`select id from applications where id = ${access.applicationId}
      and organization_id = ${access.organizationId} for update`),
    db.execute(sql`select id from public_document_upload_links where id = ${access.linkId}
      and application_id = ${access.applicationId} and organization_id = ${access.organizationId} for update`),
    db.execute(sql`select id from document_request_rounds where id = ${roundId}
      and public_document_upload_link_id = ${access.linkId} and organization_id = ${access.organizationId} for update`),
    db.execute(sql`select i.id from document_request_round_items i
      join document_request_rows d on d.id = i.document_request_row_id
      where i.document_request_round_id = ${roundId} and i.organization_id = ${access.organizationId}
      order by i.id for update of i, d`),
    db.execute(sql`select d.id from public_submission_documents d
      join document_request_round_items i on i.document_request_row_id = d.document_request_row_id
      where i.document_request_round_id = ${roundId} and i.organization_id = ${access.organizationId}
      order by d.id for update of d`),
    db.execute<{ id: string; status: string; submittedAt: Date | string }>(sql`
      with expected as materialized (
        select * from jsonb_to_recordset(${JSON.stringify(expectedItems)}::jsonb) as e("itemId" uuid, "rowId" uuid)
      ), current_items as materialized (
        select i.id, d.id as row_id, d.requirement_level, d.scope_type, d.scope_id,
          d.application_id, d.public_submission_session_id, d.online_application_form_id
        from document_request_round_items i join document_request_rows d
          on d.id = i.document_request_row_id and d.organization_id = i.organization_id
        where i.document_request_round_id = ${roundId} and i.organization_id = ${access.organizationId}
          and i.status = 'active' and d.status = 'active' and d.source <> 'supporting_other'
      ), eligible as materialized (
        select r.id from applications a
        join public_document_upload_links l on l.application_id = a.id and l.organization_id = a.organization_id
        join document_request_rounds r on r.public_document_upload_link_id = l.id
          and r.application_id = a.id and r.organization_id = a.organization_id
        where a.id = ${access.applicationId} and a.organization_id = ${access.organizationId} and a.archived_at is null
          and l.id = ${access.linkId} and l.token_hash = ${tokenHash} and l.revoked_at is null
          and l.status in ('active', 'submitted') and l.request_scope_type = ${access.requestScopeType}
          and l.request_scope_id = ${access.requestScopeId}
          and l.public_submission_session_id is not distinct from ${access.publicSubmissionSessionId}::uuid
          and r.id = ${roundId} and r.status = 'active' and (r.expires_at is null or r.expires_at > clock_timestamp())
          and (select count(*) from document_request_rounds other where other.public_document_upload_link_id = l.id
            and other.status = 'active') = 1
          and (select count(*) from current_items) = ${expectedItems.length}
          and not exists (select 1 from expected e where not exists (
            select 1 from current_items i where i.id = e."itemId" and i.row_id = e."rowId"))
          and not exists (select 1 from current_items i where i.scope_type <> l.request_scope_type or i.scope_id <> l.request_scope_id)
          and (a.draft_data -> 'documentRequestOwnershipVersion' is null or (
            a.draft_data -> 'documentRequestOwnershipVersion' = '1'::jsonb
            and l.request_scope_type = 'application' and l.request_scope_id = a.id and l.public_submission_session_id is null
            and not exists (select 1 from current_items i where
              (i.application_id = a.id and i.public_submission_session_id is null and i.online_application_form_id is null) is not true)
          ))
          and not exists (select 1 from current_items i where i.requirement_level = 'required' and not exists (
            select 1 from public_submission_documents d where d.document_request_row_id = i.row_id
              and d.organization_id = a.organization_id and d.application_id = a.id
              and d.status = 'uploaded' and d.deleted_at is null))
      ), submitted as (
        update document_request_rounds r set status = 'submitted', submitted_at = clock_timestamp(), updated_at = clock_timestamp()
        from eligible e where r.id = e.id returning r.id, r.status, r.submitted_at as "submittedAt"
      ), touched_link as (
        update public_document_upload_links set updated_at = clock_timestamp()
        where id = ${access.linkId} and exists (select 1 from submitted) returning id
      ) select submitted.* from submitted, touched_link
    `),
  ]);
  return results[5].rows[0] ?? null;
}

export async function revokeDocumentPublicUploadLink({
  linkId,
  organizationId,
  revokedByUserId,
  scope,
  expectedUpdatedAt,
  expectedPublicPath,
  now = new Date(),
}: {
  linkId: string;
  organizationId: string;
  revokedByUserId?: string | null;
  scope?: { applicationId: string; requestScopeType: string; requestScopeId: string };
  expectedUpdatedAt?: Date;
  expectedPublicPath?: string | null;
  now?: Date;
}) {
  const [link] = await getDb()
    .update(publicDocumentUploadLinks)
    .set({
      status: "revoked",
      revokedAt: now,
      revokedByUserId: revokedByUserId ?? null,
      updatedAt: now,
    })
    .where(
      and(
        eq(publicDocumentUploadLinks.id, linkId),
        eq(publicDocumentUploadLinks.organizationId, organizationId),
        ne(publicDocumentUploadLinks.status, "revoked"),
        isNull(publicDocumentUploadLinks.revokedAt),
        expectedUpdatedAt ? sql`date_trunc('milliseconds', ${publicDocumentUploadLinks.updatedAt}) = ${expectedUpdatedAt.toISOString()}::timestamptz` : undefined,
        scope ? sql`${publicDocumentUploadLinks.publicPath} is not distinct from ${expectedPublicPath ?? null}` : undefined,
        scope ? and(
          eq(publicDocumentUploadLinks.applicationId, scope.applicationId),
          eq(publicDocumentUploadLinks.requestScopeType, scope.requestScopeType),
          eq(publicDocumentUploadLinks.requestScopeId, scope.requestScopeId),
          sql`exists (select 1 from applications application
            join organization_memberships actor on actor.organization_id = application.organization_id
            where application.id = ${scope.applicationId} and application.organization_id = ${organizationId}
              and application.archived_at is null and actor.user_id = ${revokedByUserId ?? null}
              and actor.status = 'active' and (actor.role = 'admin'
                or application.owner_user_id = actor.user_id or application.assignee_user_id = actor.user_id))`,
        ) : undefined,
      ),
    )
    .returning({
      id: publicDocumentUploadLinks.id,
      status: publicDocumentUploadLinks.status,
      revokedAt: publicDocumentUploadLinks.revokedAt,
    });

  return link ?? null;
}
