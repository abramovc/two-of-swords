import "server-only";

import { and, asc, eq, ne, sql } from "drizzle-orm";

import { getDb } from "@/db/client";
import {
  documentRequestRows,
  publicSubmissionDocuments
} from "@/db/schema";
import { getSafeRouteLink } from "@/modules/assistant/route-links";
import type { AppContext } from "@/lib/visibility";

type AssistantApplicationDocumentScope = {
  id: string;
  publicSubmission?: {
    id: string | null;
  } | null;
};

type DocumentScope = {
  scopeType: "application" | "public_submission_session";
  scopeId: string;
};

function getDocumentScope(application: AssistantApplicationDocumentScope): DocumentScope {
  if (application.publicSubmission?.id) {
    return {
      scopeType: "public_submission_session",
      scopeId: application.publicSubmission.id
    };
  }

  return {
    scopeType: "application",
    scopeId: application.id
  };
}

export async function getApplicationDocumentSummary({
  appContext,
  application
}: {
  appContext: AppContext;
  application: AssistantApplicationDocumentScope;
}) {
  const db = getDb();
  const scope = getDocumentScope(application);
  const rows = await db
    .select({
      id: documentRequestRows.id,
      label: documentRequestRows.label,
      requirementLevel: documentRequestRows.requirementLevel,
      uploadedCount: sql<number>`(
        select count(*)::int
        from ${publicSubmissionDocuments}
        where ${publicSubmissionDocuments.documentRequestRowId} = ${documentRequestRows.id}
          and ${publicSubmissionDocuments.organizationId} = ${documentRequestRows.organizationId}
          and ${publicSubmissionDocuments.status} = 'uploaded'
          and ${publicSubmissionDocuments.deletedAt} is null
      )`
    })
    .from(documentRequestRows)
    .where(
      and(
        eq(documentRequestRows.organizationId, appContext.organization.id),
        eq(documentRequestRows.scopeType, scope.scopeType),
        eq(documentRequestRows.scopeId, scope.scopeId),
        eq(documentRequestRows.status, "active"),
        ne(documentRequestRows.source, "supporting_other")
      )
    )
    .orderBy(asc(documentRequestRows.displayOrder), asc(documentRequestRows.label));

  const requestedRows = rows.filter(
    (row) =>
      row.requirementLevel === "requested" || row.requirementLevel === "required"
  );
  const missingRows = requestedRows.filter((row) => Number(row.uploadedCount) === 0);

  return {
    requestedCount: requestedRows.length,
    receivedCount: requestedRows.length - missingRows.length,
    missingCount: missingRows.length,
    missing: missingRows.slice(0, 5).map((row) => ({
      id: row.id,
      label: row.label,
      requirementLevel: row.requirementLevel
    })),
    action: getSafeRouteLink({ kind: "application", id: application.id })
  };
}
