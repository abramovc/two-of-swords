"use server";

import { createFullStandardDraftAction, addApplicationSignatureAction } from "./actions";
import { createApplicationEntryCore } from "./new-application-entry-core";
import type { ApplicationStartIntent } from "./new-application-entry";
import { ensureFullStandardCompletionLinkActionCore } from "./full-standard-completion-link-action-core";
import { getCurrentAppContext } from "@/lib/app-context";

export async function createApplicationEntryAction(input: Pick<ApplicationStartIntent, "operationId" | "name" | "signature">) {
  return createApplicationEntryCore(input, {
    create: createFullStandardDraftAction,
    addSignature: addApplicationSignatureAction,
    ensureLink: (applicationId) => ensureFullStandardCompletionLinkActionCore({ applicationId }, { getCurrentAppContext }),
  });
}

export async function getApplicationEntryRecoveryAction(input: Pick<ApplicationStartIntent, "operationId" | "signature">) {
  const { getReadOnlyCurrentAppContext } = await import("@/lib/read-only-app-context");
  const { getApplicationEntryRecoveryForContext } = await import("./application-entry-recovery");
  const context = await getReadOnlyCurrentAppContext();
  if (!context || context.membership.status !== "active") return null;
  return getApplicationEntryRecoveryForContext(input, { organizationId: context.organization.id, userId: context.user.id });
}
