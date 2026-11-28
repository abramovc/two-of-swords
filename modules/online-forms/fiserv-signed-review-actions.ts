"use server";

import { publicFormCountry } from "./country-observation";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";

import { sendApplicationSubmittedNotification } from "@/lib/email/application-submitted";
import { finalizeAcceptedFiservApplicationArtifacts } from "@/modules/applications/fiserv-final-artifacts";
import { freezeFiservSigningInputs } from "@/modules/applications/fiserv-signing-input-snapshots/snapshot";
import { resolveTrustedFullStandardSignedReviewTarget } from "@/modules/online-forms/full-standard-signed-review-target";

import {
  getFiservCompletedCopyBrowserHandoff,
  issueFiservCompletedCopyCredential,
} from "./fiserv-completed-copy-access";
import {
  continueFiservSignedReviewToSignCore,
  type ContinueFiservSignedReviewResult,
} from "./fiserv-signed-review-action-core";
import {
  submitFiservSignedExecutionCore,
  type SubmitFiservSignedExecutionResult,
} from "./fiserv-signed-execution-action-core";
import {
  getAcceptedFiservSignedExecutionState,
  persistFiservSignedExecution,
} from "./fiserv-signed-execution";
import { getFiservSignedReviewAcceptanceState } from "./fiserv-signed-review";
import { hasRequiredFiservSignedReviewDocuments } from "./fiserv-signed-review-readiness";
import { getFiservSignedReviewProvenance } from "./fiserv-signed-review-resources";
import { getStrictCurrentFiservSignedReviewSnapshot } from "./fiserv-signed-review-snapshot";
import { resolveStrictCurrentFiservSignedExecutionSnapshot } from "./fiserv-signed-review-snapshot";
import { getPacketCompletionContextKey } from "./public-paths";
import { getPublicSessionCookieName } from "./session-tokens";

export async function continueFiservSignedReviewToSign({
  routeToken,
  presentedFingerprint,
}: {
  routeToken: string;
  presentedFingerprint: string;
}): Promise<ContinueFiservSignedReviewResult> {
  const result = await continueFiservSignedReviewToSignCore({
    routeToken,
    presentedFingerprint,
    signedReviewProvenance: getFiservSignedReviewProvenance(),
    dependencies: {
      resolveTarget: resolveTrustedFullStandardSignedReviewTarget,
      getCurrentPresentationState: getFiservSignedReviewAcceptanceState,
      hasRequiredDocuments: (target) =>
        hasRequiredFiservSignedReviewDocuments({ target }),
      freeze: (target, signedReviewProvenance, expectedApplicationRevision) =>
        freezeFiservSigningInputs({
          target,
          signedReviewProvenance,
          expectedApplicationRevision,
        }),
      getStrictCurrent: getStrictCurrentFiservSignedReviewSnapshot,
    },
  });

  if (!result.ok) return result;

  revalidatePath(`/forms/packet/${encodeURIComponent(routeToken)}/review`);

  return result;
}

export async function submitFiservSignedExecution({
  routeToken,
  presentedSnapshot,
  typedLegalName,
  confirmedInitials,
  acknowledgmentAccepted,
}: {
  routeToken: string;
  presentedSnapshot: { id: string; revision: number };
  typedLegalName: string;
  confirmedInitials: string;
  acknowledgmentAccepted: boolean;
}): Promise<SubmitFiservSignedExecutionResult> {
  const countryObservation = await publicFormCountry();
  const result = await submitFiservSignedExecutionCore({
    routeToken,
    presentedSnapshot,
    ceremonyInput: {
      typedLegalName,
      confirmedInitials,
      acknowledgmentAccepted,
    },
    dependencies: {
      resolveTarget: resolveTrustedFullStandardSignedReviewTarget,
      getAccepted: (target) =>
        getAcceptedFiservSignedExecutionState({ target }),
      getStrictSnapshot: resolveStrictCurrentFiservSignedExecutionSnapshot,
      persist: ({ target, snapshot, ceremonyInput }) =>
        persistFiservSignedExecution({
          target,
          snapshot,
          input: ceremonyInput,
          countryObservation,
        }),
      finalizeAccepted: ({ state, target }) =>
        finalizeAcceptedFiservApplicationArtifacts({
          organizationId: target.organizationId,
          applicationId: state.applicationId,
        }),
      notify: sendApplicationSubmittedNotification,
    },
  });

  if (!result.ok) return result;

  revalidatePath(`/forms/packet/${encodeURIComponent(routeToken)}/review`);
  revalidatePath(`/forms/packet/${encodeURIComponent(routeToken)}`);

  return result;
}

export type FiservCompletedCopyDownloadResult =
  | { ok: true; downloadPath: string }
  | { ok: false; message: string };

export async function issueAndDownloadFiservCompletedCopy(
  routeToken: string,
): Promise<FiservCompletedCopyDownloadResult> {
  const cookieStore = await cookies();
  const rawSessionToken = cookieStore.get(
    getPublicSessionCookieName(getPacketCompletionContextKey(routeToken)),
  )?.value;

  const issued = await issueFiservCompletedCopyCredential({
    routeToken,
    rawSessionToken,
  }).catch(() => null);

  if (!issued) {
    return {
      ok: false,
      message:
        "Your signed copy is unavailable. Reload this page and try again. If it is still unavailable, contact Two of Swords.",
    };
  }

  const handoff = getFiservCompletedCopyBrowserHandoff({
    routeToken,
    rawToken: issued.rawToken,
    expiresAt: issued.expiresAt,
    secure: process.env.NODE_ENV === "production",
  });
  cookieStore.set(handoff.cookie);

  // Attachment responses must not become the App Router's action destination.
  return { ok: true, downloadPath: handoff.downloadPath };
}
