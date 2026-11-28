"use server";

import { applicationOwnsDocumentRequests } from "@/modules/applications/document-ownership";
import { revalidatePath } from "next/cache";
import { and, desc, eq, or, sql } from "drizzle-orm";

import { getDb } from "@/db/client";
import {
  applicationPacketSetups,
  applications,
  individualPacketCompletionLinks,
  publicDocumentUploadLinks,
  publicSubmissionSessions
} from "@/db/schema";
import { getCurrentAppContext } from "@/lib/app-context";
import { getActiveApplicationMutationWhere } from "@/lib/visibility";
import {
  createDocumentPublicUploadLink,
  revokeDocumentPublicUploadLink,
  type CreatedDocumentPublicUploadLink,
} from "@/modules/online-forms/document-public-upload-links";
import {
  ensureActiveDocumentRequestRound,
  getDocumentRequestLinkForApplication,
  updateActiveDocumentRequestRoundMessageSnapshot,
} from "@/modules/online-forms/document-request-rounds";

type UpdateDocumentRequestMessageInput = {
  applicationId: string;
  linkId?: string | null;
  message: string;
};

type DocumentRequestMessageMutationResult = {
  error: string | null;
  linkId?: string | null;
  publicPath?: string | null;
};

type DocumentRequestLinkMutationResult = DocumentRequestMessageMutationResult;

const maxRequestMessageLength = 1000;
const inactiveDocumentLinkMessage =
  "Message editing is available when an active document-only link exists.";

type EffectiveDocumentRequestScope = {
  applicationId: string;
  requestScopeType: "application" | "public_submission_session";
  requestScopeId: string;
  publicSubmissionSessionId: string | null;
};

type MutableDocumentRequestLink = {
  id: string;
  organizationId: string;
  applicationId: string;
  status: "active" | "submitted" | "revoked";
  requestMessage: string | null;
  tokenExpiresAt: Date | null;
  revokedAt: Date | null;
  submittedAt: Date | null;
};

function normalizeRequestMessage(value: string) {
  return value
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .trim();
}

function normalizeCreatedDocumentRequestLink(
  createdLink: CreatedDocumentPublicUploadLink["link"],
): MutableDocumentRequestLink {
  return {
    id: createdLink.id,
    organizationId: createdLink.organizationId,
    applicationId: createdLink.applicationId,
    status: createdLink.status,
    requestMessage: createdLink.requestMessage,
    tokenExpiresAt: createdLink.tokenExpiresAt,
    revokedAt: createdLink.revokedAt,
    submittedAt: createdLink.submittedAt,
  };
}

async function getEffectiveDocumentRequestScope({
  applicationId,
  organizationId,
  appVisibilityWhere,
}: {
  applicationId: string;
  organizationId: string;
  appVisibilityWhere: ReturnType<typeof getActiveApplicationMutationWhere>;
}): Promise<EffectiveDocumentRequestScope | null> {
  const hasIndividualPacketCompletionLink = sql<boolean>`exists (
    select 1
    from ${individualPacketCompletionLinks}
    where ${individualPacketCompletionLinks.applicationId} = ${applications.id}
      and ${individualPacketCompletionLinks.organizationId} = ${applications.organizationId}
  )`;

  const [application] = await getDb()
    .select({
      id: applications.id,
      draftData: applications.draftData,
      publicSubmissionSessionId: publicSubmissionSessions.id,
      hasIndividualPacketCompletionLink,
    })
    .from(applications)
    .leftJoin(
      publicSubmissionSessions,
      and(
        eq(publicSubmissionSessions.organizationId, applications.organizationId),
        or(
          eq(publicSubmissionSessions.convertedApplicationId, applications.id),
          sql<boolean>`exists (
            select 1
            from ${individualPacketCompletionLinks}
            where ${individualPacketCompletionLinks.id} = ${publicSubmissionSessions.individualPacketCompletionLinkId}
              and ${individualPacketCompletionLinks.applicationId} = ${applications.id}
              and ${individualPacketCompletionLinks.organizationId} = ${applications.organizationId}
          )`,
        ),
      ),
    )
    .where(
      and(
        appVisibilityWhere,
        eq(applications.organizationId, organizationId),
        eq(applications.id, applicationId),
      ),
    )
    // Keep this aligned with Application detail and the Documents workspace so
    // actions mutate the same public-submission scope the workspace displays.
    .orderBy(
      sql`case when ${publicSubmissionSessions.convertedApplicationId} = ${applications.id} then 0 else 1 end`,
      sql`case when ${publicSubmissionSessions.status} = 'submitted' then 0 else 1 end`,
      desc(publicSubmissionSessions.createdAt),
      desc(applications.updatedAt),
    )
    .limit(1);

  if (!application || (application.draftData?.documentRequestOwnershipVersion !== undefined &&
      !applicationOwnsDocumentRequests(application.draftData))) {
    return null;
  }

  if (application.publicSubmissionSessionId && !applicationOwnsDocumentRequests(application.draftData)) {
    return {
      applicationId: application.id,
      requestScopeType: "public_submission_session",
      requestScopeId: application.publicSubmissionSessionId,
      publicSubmissionSessionId: application.publicSubmissionSessionId,
    };
  }

  return {
    applicationId: application.id,
    requestScopeType: "application",
    requestScopeId: application.id,
    publicSubmissionSessionId: null,
  };
}

async function getOrCreateDocumentRequestLink({
  scope,
  organizationId,
  createdByUserId,
  replaceRevoked = false,
}: {
  replaceRevoked?: boolean;
  scope: EffectiveDocumentRequestScope;
  organizationId: string;
  createdByUserId: string;
}) {
  const existingLink = await getDocumentRequestLinkForApplication({
    organizationId,
    applicationId: scope.applicationId,
    requestScopeType: scope.requestScopeType,
    requestScopeId: scope.requestScopeId,
  });

  if (existingLink && !(replaceRevoked && existingLink.status === "revoked")) {
    return {
      link: existingLink,
      publicPath: existingLink.revokedAt || existingLink.status === "revoked" ? null : existingLink.publicPath,
    };
  }

  const createdLink = await createDocumentPublicUploadLink({
    organizationId,
    applicationId: scope.applicationId,
    createdByUserId,
    replaceRevokedLinkId: replaceRevoked ? existingLink?.id : undefined,
    requestScope: scope.publicSubmissionSessionId
      ? {
          type: "public_submission_session",
          publicSubmissionSessionId: scope.publicSubmissionSessionId,
        }
      : { type: "application" },
  });

  return createdLink
    ? {
        link: normalizeCreatedDocumentRequestLink(createdLink.link),
        publicPath: createdLink.publicPath,
      }
    : null;
}

async function ensureActiveDocumentRequestLinkRound({
  link,
  createdByUserId,
}: {
  link: MutableDocumentRequestLink;
  createdByUserId: string;
}) {
  if (link.revokedAt || link.status === "revoked") {
    return null;
  }

  return ensureActiveDocumentRequestRound({
    link,
    createdByUserId,
  });
}

export async function startDocumentRequestLinkAction({
  applicationId,
}: { applicationId: string }): Promise<DocumentRequestLinkMutationResult> {
  const appContext = await getCurrentAppContext();
  const scope = await getEffectiveDocumentRequestScope({
    applicationId, organizationId: appContext.organization.id,
    appVisibilityWhere: getActiveApplicationMutationWhere(appContext),
  });
  if (!scope) return { error: "Application could not be found." };
  const result = await getOrCreateDocumentRequestLink({
    scope, organizationId: appContext.organization.id,
    createdByUserId: appContext.user.id, replaceRevoked: true,
  });
  if (!result) return { error: "Document request link could not be created." };
  // Initial creation atomically opens the first round. Reuse/replacement never
  // renews a window; existing request/message actions own later rounds.
  revalidatePath("/documents");
  revalidatePath(`/documents/${applicationId}`);
  return { error: null, linkId: result.link.id, publicPath: result.publicPath };
}

export async function revokeDocumentRequestLinkAction({
  applicationId, linkId, expectedUpdatedAt, expectedPublicPath,
}: { applicationId: string; linkId: string; expectedUpdatedAt: string; expectedPublicPath: string | null }): Promise<DocumentRequestLinkMutationResult> {
  const appContext = await getCurrentAppContext();
  const scope = await getEffectiveDocumentRequestScope({
    applicationId, organizationId: appContext.organization.id,
    appVisibilityWhere: getActiveApplicationMutationWhere(appContext),
  });
  if (!scope || !Number.isFinite(Date.parse(expectedUpdatedAt))) return { error: "Document request link could not be found." };
  const link = await revokeDocumentPublicUploadLink({
    organizationId: appContext.organization.id, linkId,
    revokedByUserId: appContext.user.id,
    scope, expectedUpdatedAt: new Date(expectedUpdatedAt), expectedPublicPath,
  });
  revalidatePath(`/documents/${applicationId}`);
  if (!link) return { error: "The link changed. Refresh and try again." };
  revalidatePath("/documents");
  return { error: null, linkId: link.id, publicPath: null };
}

// Fresh authorized read prevents an old browser tab from copying a revoked or
// replaced credential. No resolver, markOpened, issuance or round writes here.
export async function getDocumentRequestLinkForCopyAction({
  applicationId,
}: { applicationId: string }): Promise<DocumentRequestLinkMutationResult> {
  const appContext = await getCurrentAppContext();
  const scope = await getEffectiveDocumentRequestScope({
    applicationId, organizationId: appContext.organization.id,
    appVisibilityWhere: getActiveApplicationMutationWhere(appContext),
  });
  if (!scope) return { error: "Application could not be found." };
  const link = await getDocumentRequestLinkForApplication({
    organizationId: appContext.organization.id, ...scope,
  });
  if (!link || link.revokedAt || link.status === "revoked" || !link.publicPath) {
    return { error: "This link is unavailable to copy. Refresh for its current status." };
  }
  return { error: null, linkId: link.id, publicPath: link.publicPath };
}

export async function updateDocumentRequestMessageAction({
  applicationId,
  linkId,
  message
}: UpdateDocumentRequestMessageInput): Promise<DocumentRequestMessageMutationResult> {
  const appContext = await getCurrentAppContext();
  const cleanMessage = normalizeRequestMessage(message);

  if (cleanMessage.length > maxRequestMessageLength) {
    return {
      error: `Request message must be ${maxRequestMessageLength} characters or fewer.`
    };
  }

  const db = getDb();
  const visibilityWhere = getActiveApplicationMutationWhere(appContext);
  const scope = await getEffectiveDocumentRequestScope({
    applicationId,
    organizationId: appContext.organization.id,
    appVisibilityWhere: visibilityWhere,
  });

  if (!scope) {
    return { error: "Application could not be found." };
  }

  const [providedLink] = linkId
    ? await db
        .select({
          id: publicDocumentUploadLinks.id,
          organizationId: publicDocumentUploadLinks.organizationId,
          applicationId: publicDocumentUploadLinks.applicationId,
          status: publicDocumentUploadLinks.status,
          requestMessage: publicDocumentUploadLinks.requestMessage,
          publicPath: publicDocumentUploadLinks.publicPath,
          tokenExpiresAt: publicDocumentUploadLinks.tokenExpiresAt,
          revokedAt: publicDocumentUploadLinks.revokedAt,
          submittedAt: publicDocumentUploadLinks.submittedAt,
        })
        .from(publicDocumentUploadLinks)
        .innerJoin(
          applications,
          and(
            eq(publicDocumentUploadLinks.applicationId, applications.id),
            eq(publicDocumentUploadLinks.organizationId, applications.organizationId),
          ),
        )
        .leftJoin(
          applicationPacketSetups,
          and(
            eq(applicationPacketSetups.applicationId, applications.id),
            eq(applicationPacketSetups.organizationId, applications.organizationId),
          ),
        )
        .where(
          and(
            visibilityWhere,
            eq(publicDocumentUploadLinks.id, linkId),
            eq(publicDocumentUploadLinks.applicationId, scope.applicationId),
            eq(publicDocumentUploadLinks.organizationId, appContext.organization.id),
            eq(publicDocumentUploadLinks.requestScopeType, scope.requestScopeType),
            eq(publicDocumentUploadLinks.requestScopeId, scope.requestScopeId),
          ),
        )
        .limit(1)
    : [];
  const linkResult = providedLink
    ? {
        link: providedLink,
        publicPath: providedLink.revokedAt || providedLink.status === "revoked" ? null : providedLink.publicPath,
      }
    : await getOrCreateDocumentRequestLink({
      scope,
      organizationId: appContext.organization.id,
      createdByUserId: appContext.user.id,
    });

  if (!linkResult) {
    return { error: "Document request link could not be found." };
  }

  const { link, publicPath } = linkResult;

  if (
    (link.status !== "active" && link.status !== "submitted") ||
    link.revokedAt
  ) {
    return { error: inactiveDocumentLinkMessage };
  }

  const round = await ensureActiveDocumentRequestLinkRound({
    link,
    createdByUserId: appContext.user.id,
  });

  if (!round) {
    return { error: inactiveDocumentLinkMessage };
  }

  await db
    .update(publicDocumentUploadLinks)
    .set({
      requestMessage: cleanMessage.length > 0 ? cleanMessage : null,
      updatedAt: new Date()
    })
    .where(
      and(
        eq(publicDocumentUploadLinks.id, link.id),
        eq(publicDocumentUploadLinks.organizationId, appContext.organization.id)
      )
    );

  await updateActiveDocumentRequestRoundMessageSnapshot({
    organizationId: appContext.organization.id,
    linkId: link.id,
    requestMessageSnapshot: cleanMessage.length > 0 ? cleanMessage : null,
  });

  revalidatePath("/documents");
  revalidatePath(`/documents/${applicationId}`);

  return {
    error: null,
    linkId: link.id,
    publicPath,
  };
}
