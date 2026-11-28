import "server-only";

import { and, eq, isNull, or } from "drizzle-orm";

import { getDb } from "@/db/client";
import { applications, onlineApplicationForms } from "@/db/schema";
import type { PartnerReadContext } from "@/modules/partner-access/context";
import type { getCurrentAppContext } from "@/lib/app-context";

export type AppContext = Awaited<ReturnType<typeof getCurrentAppContext>>;

export function assertInternalAppContext(appContext: AppContext) {
  if (appContext.kind !== undefined && appContext.kind !== "internal") throw new Error("Internal workspace authority required.");
  if (!appContext.membership || !appContext.user || !appContext.organization) throw new Error("Internal workspace authority required.");
}

export function isAdmin(appContext: AppContext) {
  assertInternalAppContext(appContext);
  return appContext.membership.role === "admin";
}

function getInternalApplicationAuthorityWhere(appContext: AppContext) {
  assertInternalAppContext(appContext);
  const organizationWhere = eq(
    applications.organizationId,
    appContext.organization.id
  );

  if (isAdmin(appContext)) {
    return organizationWhere;
  }

  return and(
    organizationWhere,
    or(
      eq(applications.ownerUserId, appContext.user.id),
      eq(applications.assigneeUserId, appContext.user.id)
    )
  );
}

/** Read authorization can evolve independently of the internal mutation boundary. */
export function getApplicationAccessVisibilityWhere(appContext: AppContext) {
  return getInternalApplicationAuthorityWhere(appContext);
}

export function getApplicationMutationWhere(appContext: AppContext) {
  return getInternalApplicationAuthorityWhere(appContext);
}

/** Caller-scoped inspection foundation only; no partner workspace route is admitted. */
export function getPartnerApplicationReadWhere(context: PartnerReadContext) {
  if (context.kind !== "partner_read" && context.kind !== "platform_inspection") {
    throw new Error("Partner read authority required.");
  }
  return and(eq(applications.organizationId, context.target.organizationId),
    eq(applications.createdByCallerId, context.target.callerId));
}

export function getActiveApplicationMutationWhere(appContext: AppContext) {
  return and(getApplicationMutationWhere(appContext), isNull(applications.archivedAt));
}

export function getActiveApplicationVisibilityWhere(appContext: AppContext) {
  return and(
    getApplicationAccessVisibilityWhere(appContext),
    isNull(applications.archivedAt)
  );
}

export function getApplicationDirectVisibilityWhere(appContext: AppContext) {
  if (isAdmin(appContext)) {
    return getApplicationAccessVisibilityWhere(appContext);
  }

  return getActiveApplicationVisibilityWhere(appContext);
}

export function getApplicationVisibilityWhere(appContext: AppContext) {
  return getActiveApplicationVisibilityWhere(appContext);
}

export async function assertActiveApplicationForMutation({
  appContext,
  applicationId
}: {
  appContext: AppContext;
  applicationId: string;
}) {
  const [application] = await getDb()
    .select({
      id: applications.id,
      organizationId: applications.organizationId,
      status: applications.status,
      statusChangedAt: applications.statusChangedAt,
      updatedAt: applications.updatedAt,
      archivedAt: applications.archivedAt
    })
    .from(applications)
    .where(
      and(
        eq(applications.id, applicationId),
        getApplicationMutationWhere(appContext)
      )
    )
    .limit(1);

  if (!application) {
    return {
      ok: false as const,
      error: "Application not found."
    };
  }

  if (application.archivedAt) {
    return {
      ok: false as const,
      error: "This Application is archived and cannot be changed through active work controls."
    };
  }

  return {
    ok: true as const,
    application
  };
}

export function getOnlineFormVisibilityWhere(appContext: AppContext) {
  assertInternalAppContext(appContext);
  const organizationWhere = eq(
    onlineApplicationForms.organizationId,
    appContext.organization.id
  );

  if (isAdmin(appContext)) {
    return organizationWhere;
  }

  return and(
    organizationWhere,
    or(
      eq(onlineApplicationForms.createdByUserId, appContext.user.id),
      eq(onlineApplicationForms.assignedAgentUserId, appContext.user.id)
    )
  );
}
