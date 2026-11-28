import { handleUpload, type HandleUploadBody } from "@vercel/blob/client";

import { getCurrentAppContext } from "@/lib/app-context";
import { assertActiveApplicationForMutation } from "@/lib/visibility";
import { applicationOwnsDocumentRequests } from "@/modules/applications/document-ownership";
import { getApplicationForOrganization } from "@/modules/applications/queries";
import { getDocumentRequestRowById } from "@/modules/online-forms/document-request-rows";
import {
  getBlobReadWriteToken,
  getExpectedDocumentMimeTypeForFilename,
  getPublicFormDocumentMaxUploadBytes,
  isAcceptedDocumentMimeType,
  sanitizeDocumentFilename,
} from "@/modules/online-forms/document-storage";

import { getOwnedDocumentUploadAttempt } from "@/modules/online-forms/document-upload-attempts";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type ApplicationDocumentUploadRouteContext = {
  params: Promise<{
    id: string;
  }>;
};

type UploadClientPayload = {
  attemptId?: unknown;
  applicationId?: unknown;
  kind?: unknown;
  rowId?: unknown;
  label?: unknown;
  filename?: unknown;
  sizeBytes?: unknown;
  contentType?: unknown;
};

const acceptedUploadKinds = new Set(["requested", "supporting"]);

function jsonError(message: string, status: number) {
  return Response.json({ error: message }, { status });
}

function parseClientPayload(clientPayload: string | null) {
  if (!clientPayload) {
    return null;
  }

  try {
    const parsed = JSON.parse(clientPayload) as UploadClientPayload;

    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

function normalizeLabel(value: unknown) {
  return typeof value === "string"
    ? value.replace(/\s+/g, " ").trim().slice(0, 120)
    : "";
}

async function getExpectedScope({
  applicationId,
}: {
  applicationId: string;
}) {
  const appContext = await getCurrentAppContext();
  const activeApplication = await assertActiveApplicationForMutation({
    appContext,
    applicationId,
  });

  if (!activeApplication.ok) {
    return { error: activeApplication.error };
  }

  const application = await getApplicationForOrganization({
    appContext,
    applicationId,
  });

  if (!application) {
    return { error: "Application could not be found." as const };
  }

  const applicationOwned = applicationOwnsDocumentRequests(application.draftData);
  if (
    application.draftData?.documentRequestOwnershipVersion !== undefined &&
    !applicationOwned
  ) {
    return { error: "Document ownership is unavailable." };
  }

  // Historical session lineage does not override explicit Application ownership.
  const publicSubmission = applicationOwned ? null : application.publicSubmission;

  return {
    appContext,
    application,
    scope: publicSubmission
      ? {
          scopeType: "public_submission_session" as const,
          scopeId: publicSubmission.id,
        }
      : {
          scopeType: "application" as const,
          scopeId: application.id,
        },
  };
}

export async function POST(
  request: Request,
  { params }: ApplicationDocumentUploadRouteContext,
) {
  const { id } = await params;
  let body: HandleUploadBody;

  try {
    body = (await request.json()) as HandleUploadBody;
  } catch {
    return jsonError("Upload token request is not valid.", 400);
  }

  try {
    const response = await handleUpload({
      body,
      request,
      token: getBlobReadWriteToken(),
      onBeforeGenerateToken: async (pathname, clientPayload, multipart) => {
        if (multipart) {
          throw new Error("Multipart uploads are not enabled for documents.");
        }

        const payload = parseClientPayload(clientPayload);

        if (!payload) {
          throw new Error("Upload context is required.");
        }

        if (payload.applicationId !== id) {
          throw new Error("Upload application does not match the route.");
        }

        if (
          typeof payload.kind !== "string" ||
          !acceptedUploadKinds.has(payload.kind)
        ) {
          throw new Error("Upload kind is not valid.");
        }

        const filename =
          typeof payload.filename === "string" ? payload.filename : "";
        const safeFilename = sanitizeDocumentFilename(filename || "document");
        const expectedMimeType =
          getExpectedDocumentMimeTypeForFilename(safeFilename);

        if (!expectedMimeType) {
          throw new Error("Upload a PDF, PNG, JPG, JPEG, HEIC, or HEIF document.");
        }

        const sizeBytes =
          typeof payload.sizeBytes === "number" ? payload.sizeBytes : 0;
        const maxUploadBytes = getPublicFormDocumentMaxUploadBytes();

        if (sizeBytes <= 0) {
          throw new Error("Choose a non-empty document file.");
        }

        if (sizeBytes > maxUploadBytes) {
          throw new Error("Document is larger than the upload limit.");
        }

        const contentType =
          typeof payload.contentType === "string"
            ? payload.contentType.toLowerCase()
            : "";

        if (contentType && isAcceptedDocumentMimeType(contentType)) {
          if (contentType !== expectedMimeType) {
            throw new Error("The file type does not match the filename.");
          }
        }

        const context = await getExpectedScope({ applicationId: id });

        if ("error" in context) {
          throw new Error(context.error);
        }

        const attempt = await getOwnedDocumentUploadAttempt(payload.attemptId, {
          organizationId: context.appContext.organization.id, applicationId: id,
          actorKey: `internal_user:${context.appContext.user.id}`,
        });
        if (!attempt || attempt.status !== "pending" || pathname !== attempt.storageKey ||
            attempt.safeDisplayFilename !== safeFilename || attempt.sizeBytes !== sizeBytes ||
            attempt.mimeType !== expectedMimeType ||
            (payload.kind === "requested" ? attempt.documentRequestRowId !== payload.rowId || Boolean(attempt.supportingRowId)
              : !attempt.supportingRowId || attempt.documentType !== normalizeLabel(payload.label))) {
          throw new Error("Upload identity is unavailable.");
        }

        if (payload.kind === "requested") {
          const rowId = typeof payload.rowId === "string" ? payload.rowId : "";

          if (!rowId) {
            throw new Error("Document row is required.");
          }

          const row = await getDocumentRequestRowById({
            organizationId: context.appContext.organization.id,
            rowId,
          });

          if (
            !row ||
            row.status !== "active" ||
            row.scopeType !== context.scope.scopeType ||
            row.scopeId !== context.scope.scopeId
          ) {
            throw new Error("Document row could not be found.");
          }
        }

        if (payload.kind === "supporting" && !normalizeLabel(payload.label)) {
          throw new Error("Document name is required.");
        }

        return {
          allowedContentTypes: [expectedMimeType],
          maximumSizeInBytes: maxUploadBytes,
          validUntil: Date.now() + 15 * 60 * 1000,
          addRandomSuffix: false,
          allowOverwrite: false,
        };
      },
    });

    return Response.json(response);
  } catch {
    return jsonError("Upload could not be authorized.", 400);
  }
}
