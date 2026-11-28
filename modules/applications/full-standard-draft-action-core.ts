import "server-only";

import type { AppContext } from "@/lib/visibility";
import {
  getFullStandardDraftPilotPreflight,
} from "@/modules/applications/full-standard-draft-pilot";
import {
  createFullStandardDraftForContext,
  type FullStandardDraftWriteResult,
} from "@/modules/applications/full-standard-draft-write";
import type { ReadOnlyCurrentAppContext } from "@/lib/read-only-app-context";

type FullStandardDraftActionDependencies = {
  getPilotPreflight: () => Promise<ReadOnlyCurrentAppContext | null>;
  getMutableAppContext: () => Promise<AppContext>;
  createDraft: typeof createFullStandardDraftForContext;
};

const unableToCreateResult: FullStandardDraftWriteResult = {
  applicationId: null,
  error: "Unable to create a Full Standard draft.",
};

/**
 * Shares the preflight-to-write boundary used by the server action. The
 * optional dependencies exist only to exercise that exact ordering in QA.
 */
export async function createFullStandardDraftActionCore(
  {
    signatureRequired,
    startOperationId,
    legalBusinessName,
  }: {
    signatureRequired: boolean;
    startOperationId?: string;
    legalBusinessName?: string;
  },
  dependencies: Partial<FullStandardDraftActionDependencies> = {},
): Promise<FullStandardDraftWriteResult> {
  const getPilotPreflight =
    dependencies.getPilotPreflight ?? getFullStandardDraftPilotPreflight;
  const getMutableAppContext = dependencies.getMutableAppContext ?? (async () => {
    const { getCurrentAppContext } = await import("@/lib/app-context");
    return getCurrentAppContext();
  });
  const createDraft = dependencies.createDraft ?? createFullStandardDraftForContext;

  const pilotPreflight = await getPilotPreflight();

  if (!pilotPreflight) {
    return unableToCreateResult;
  }

  const appContext = await getMutableAppContext();

  if (
    appContext.user.id !== pilotPreflight.user.id ||
    appContext.organization.id !== pilotPreflight.organization.id
  ) {
    return unableToCreateResult;
  }

  return createDraft({
    organizationId: appContext.organization.id,
    userId: appContext.user.id,
    signatureRequired,
    startOperationId,
    legalBusinessName,
  });
}
