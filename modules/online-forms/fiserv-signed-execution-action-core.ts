import { FiservSignatureNotRenderableError } from "@/modules/applications/fiserv-final-artifacts/signature-preflight";
import type { FiservSigningInputExecutionSnapshot } from "@/modules/applications/fiserv-signing-input-snapshots/snapshot";
import type { SendApplicationSubmittedNotificationResult } from "@/lib/email/application-submitted";
import type { FullStandardPublicApplicationEligibilityTarget } from "@/modules/online-forms/full-standard-public-application-eligibility";

import {
  getFiservSignedExecutionReadModel,
  validateFiservSignedExecutionInput,
  type FiservSignedExecutionFieldErrors,
  type FiservSignedExecutionInput,
} from "./fiserv-signed-execution";

export type SubmitFiservSignedExecutionResult =
  | { ok: true; replayed: boolean }
  | {
      ok: false;
      code: "UNAVAILABLE" | "STALE" | "VALIDATION" | "RETRY";
      message: string;
      fieldErrors?: FiservSignedExecutionFieldErrors;
    };

type AcceptedState = {
  applicationId: string;
  submittedAt: Date;
  submittedTransitionOccurred?: boolean;
};

type Dependencies = {
  resolveTarget: (
    routeToken: string,
  ) => Promise<FullStandardPublicApplicationEligibilityTarget | null>;
  getAccepted: (
    target: FullStandardPublicApplicationEligibilityTarget,
  ) => Promise<AcceptedState | null>;
  getStrictSnapshot: (
    target: FullStandardPublicApplicationEligibilityTarget,
  ) => Promise<FiservSigningInputExecutionSnapshot | null>;
  persist: (input: {
    target: FullStandardPublicApplicationEligibilityTarget;
    snapshot: FiservSigningInputExecutionSnapshot;
    ceremonyInput: FiservSignedExecutionInput;
  }) => Promise<AcceptedState & { submittedTransitionOccurred: boolean }>;
  notify: (input: {
    applicationId: string;
    organizationId: string;
    submittedAt: Date;
    source: "public_submit";
  }) => Promise<SendApplicationSubmittedNotificationResult>;
  afterPersist?: (input: {
    state: AcceptedState;
    target: FullStandardPublicApplicationEligibilityTarget;
  }) => void | Promise<void>;
  finalizeAccepted?: (input: {
    state: AcceptedState;
    target: FullStandardPublicApplicationEligibilityTarget;
  }) => unknown | Promise<unknown>;
};

async function notifySubmittedApplication({
  state,
  target,
  notify,
}: {
  state: AcceptedState;
  target: FullStandardPublicApplicationEligibilityTarget;
  notify: Dependencies["notify"];
}) {
  await notify({
    applicationId: state.applicationId,
    organizationId: target.organizationId,
    submittedAt: state.submittedAt,
    source: "public_submit",
  }).catch(() => undefined);
}

export async function submitFiservSignedExecutionCore({
  routeToken,
  presentedSnapshot,
  ceremonyInput,
  dependencies,
}: {
  routeToken: string;
  presentedSnapshot: { id: string; revision: number };
  ceremonyInput: FiservSignedExecutionInput;
  dependencies: Dependencies;
}): Promise<SubmitFiservSignedExecutionResult> {
  const target = await dependencies.resolveTarget(routeToken);

  if (!target) {
    return {
      ok: false,
      code: "UNAVAILABLE",
      message: "This signing session is no longer available.",
    };
  }

  const alreadyAccepted = await dependencies.getAccepted(target);

  if (alreadyAccepted) {
    await Promise.resolve(
      dependencies.finalizeAccepted?.({ state: alreadyAccepted, target }),
    ).catch(() => undefined);
    await notifySubmittedApplication({
      state: alreadyAccepted,
      target,
      notify: dependencies.notify,
    });
    return { ok: true, replayed: true };
  }

  const snapshot = await dependencies.getStrictSnapshot(target);
  const readModel = snapshot
    ? getFiservSignedExecutionReadModel(snapshot)
    : null;

  if (!snapshot || !readModel) {
    return {
      ok: false,
      code: "UNAVAILABLE",
      message: "The signing packet is no longer ready. Refresh and try again.",
    };
  }

  if (
    presentedSnapshot.id !== snapshot.id ||
    presentedSnapshot.revision !== snapshot.revision
  ) {
    return {
      ok: false,
      code: "STALE",
      message: "The signing packet changed. Refresh before signing.",
    };
  }

  const validation = validateFiservSignedExecutionInput({
    input: ceremonyInput,
    signerName: readModel.signer.name,
  });

  if (!validation.ok) {
    return {
      ok: false,
      code: "VALIDATION",
      message: "Complete the required signing details.",
      fieldErrors: validation.fieldErrors,
    };
  }

  let persisted: AcceptedState & { submittedTransitionOccurred: boolean };

  try {
    persisted = await dependencies.persist({
      target,
      snapshot,
      ceremonyInput: {
        typedLegalName: validation.typedLegalName,
        confirmedInitials: validation.confirmedInitials,
        acknowledgmentAccepted: true,
      },
    });
  } catch (error) {
    const reconciled = await dependencies.getAccepted(target).catch(() => null);

    if (!reconciled) {
      if (error instanceof FiservSignatureNotRenderableError) {
        return {
          ok: false, code: "VALIDATION",
          message: "Your signature was not accepted. Contact your representative for help with this name.",
          fieldErrors: { typedLegalName: "The complete name cannot fit legibly in the signature area. Do not shorten or change your legal name." },
        };
      }
      return {
        ok: false,
        code: "RETRY",
        message:
          "Your signature wasn't accepted. Your details are saved — please try again.",
      };
    }

    persisted = { ...reconciled, submittedTransitionOccurred: false };
  }

  await Promise.resolve(
    dependencies.finalizeAccepted?.({ state: persisted, target }),
  ).catch(() => undefined);
  await dependencies.afterPersist?.({ state: persisted, target });
  await notifySubmittedApplication({
    state: persisted,
    target,
    notify: dependencies.notify,
  });

  return { ok: true, replayed: !persisted.submittedTransitionOccurred };
}
