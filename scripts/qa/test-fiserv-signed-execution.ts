import assert from "node:assert/strict";

import type { SendApplicationSubmittedNotificationResult } from "@/lib/email/application-submitted";
import {
  isCurrentFiservSigningInputSnapshotProvenance,
  type FiservSigningInputExecutionSnapshot,
} from "@/modules/applications/fiserv-signing-input-snapshots/snapshot";
import { submitFiservSignedExecutionCore } from "@/modules/online-forms/fiserv-signed-execution-action-core";
import {
  FISERV_FULL_STANDARD_CEREMONY_VERSION,
  FISERV_FULL_STANDARD_DISCLOSURE_VERSION,
  FISERV_FULL_STANDARD_EXECUTION_CONTRACT_VERSION,
  FISERV_FULL_STANDARD_SIGNING_ACKNOWLEDGMENT,
  FISERV_FULL_STANDARD_SIGNING_TIMEZONE,
  FISERV_SIGNER_NAME_MISMATCH_MESSAGE,
  deriveFiservSignerInitials,
  normalizeFiservSignerName,
} from "@/modules/online-forms/fiserv-signed-execution-contract";
import {
  getFiservSignedExecutionReadModel,
  validateFiservSignedExecutionInput,
} from "@/modules/online-forms/fiserv-signed-execution";

const target = {
  organizationId: "11111111-1111-4111-8111-111111111111",
  applicationId: "22222222-2222-4222-8222-222222222222",
  completionLinkId: "33333333-3333-4333-8333-333333333333",
  publicSubmissionSessionId: "44444444-4444-4444-8444-444444444444",
};

const snapshot: FiservSigningInputExecutionSnapshot = {
  id: "55555555-5555-4555-8555-555555555555",
  revision: 3,
  status: "active",
  organizationId: target.organizationId,
  applicationId: target.applicationId,
  ordinaryValues: {
    "business.legalName": "Copper State Coffee LLC",
    "owner[].firstName": "María",
    "owner[].lastName": "O’Neill",
    "owner[].email": "owner@example.test",
    "owner[].title": "Managing Member",
  },
  provenance: {
    source: "full_standard_review",
    fiservApplicationFieldContractVersion: 3,
    applicationId: target.applicationId,
    organizationId: target.organizationId,
    applicationSigningInputRevision: 9,
    completionLinkId: target.completionLinkId,
    publicSubmissionSessionId: target.publicSubmissionSessionId,
    packetSetupId: "66666666-6666-4666-8666-666666666666",
    primarySignerRecipientId: "77777777-7777-4777-8777-777777777777",
    signingContract: {
      signatureRequired: true,
      signerIsOwner: true,
      configuredOwnerCount: 1,
    },
    pricingId: "88888888-8888-4888-8888-888888888888",
    pricingFingerprint: "d".repeat(64),
    template: {
      id: "fiserv-citizens-mpa",
      version: "v2905-2026",
      checksumSha256: "e".repeat(64),
      pageCount: 10,
      inventoryFingerprint: "f".repeat(64),
    },
    mapping: {
      id: "fiserv-citizens-mpa-mapping",
      version: "v1",
      checksumSha256: "1".repeat(64),
    },
    signedReview: {
      contractVersion: "fiserv_signed_review_v1",
      resources: [],
    },
    capturedAt: "2026-08-06T12:00:00.000Z",
  },
  logicalFingerprint: "a".repeat(64),
  protectedMaterialFingerprint: "b".repeat(64),
  signablePdfChecksumSha256: "c".repeat(64),
  signablePdfSizeBytes: 1234,
  activatedAt: new Date("2026-08-06T12:00:00.000Z"),
};

assert.equal(
  isCurrentFiservSigningInputSnapshotProvenance(snapshot.provenance),
  true,
);
assert.equal(
  isCurrentFiservSigningInputSnapshotProvenance({
    ...snapshot.provenance,
    fiservApplicationFieldContractVersion: 2,
  }),
  false,
);
const markerlessProvenance = { ...snapshot.provenance } as Record<string, unknown>;
delete markerlessProvenance.fiservApplicationFieldContractVersion;
assert.equal(
  isCurrentFiservSigningInputSnapshotProvenance(markerlessProvenance),
  false,
);

const accepted = {
  applicationId: target.applicationId,
  submittedAt: new Date("2026-08-06T12:30:00.000Z"),
};

type HarnessOptions = {
  targetResult?: typeof target | null;
  acceptedInitially?: typeof accepted | null;
  strictSnapshot?: FiservSigningInputExecutionSnapshot | null;
  persistError?: Error;
  notificationError?: Error;
  finalizationError?: Error;
  finalizationResult?: unknown;
  loseResponseAfterCommit?: boolean;
};

function harness(options: HarnessOptions = {}) {
  let acceptedState = options.acceptedInitially ?? null;
  const calls = {
    resolve: 0,
    accepted: 0,
    strict: 0,
    persist: 0,
    finalize: 0,
    notify: 0,
  };
  const order: string[] = [];
  const notifications: Array<{
    applicationId: string;
    organizationId: string;
    submittedAt: Date;
    source: "public_submit";
  }> = [];

  return {
    calls,
    order,
    notifications,
    run: (
      overrides: {
        presentedSnapshot?: { id: string; revision: number };
        typedLegalName?: string;
        confirmedInitials?: string;
        acknowledgmentAccepted?: boolean;
      } = {},
    ) =>
      submitFiservSignedExecutionCore({
        routeToken: "opaque-route-token",
        presentedSnapshot: overrides.presentedSnapshot ?? {
          id: snapshot.id,
          revision: snapshot.revision,
        },
        ceremonyInput: {
          typedLegalName: overrides.typedLegalName ?? "  MARÍA   O’NEILL ",
          confirmedInitials: overrides.confirmedInitials ?? "MO",
          acknowledgmentAccepted: overrides.acknowledgmentAccepted ?? true,
        },
        dependencies: {
          resolveTarget: async (routeToken) => {
            calls.resolve += 1;
            assert.equal(routeToken, "opaque-route-token");
            return options.targetResult === undefined
              ? target
              : options.targetResult;
          },
          getAccepted: async () => {
            calls.accepted += 1;
            return acceptedState;
          },
          getStrictSnapshot: async () => {
            calls.strict += 1;
            return options.strictSnapshot === undefined
              ? snapshot
              : options.strictSnapshot;
          },
          persist: async ({ ceremonyInput }) => {
            calls.persist += 1;
            order.push("persist");
            assert.deepEqual(ceremonyInput, {
              typedLegalName: "MARÍA O’NEILL",
              confirmedInitials: "MO",
              acknowledgmentAccepted: true,
            });
            if (options.persistError) throw options.persistError;
            acceptedState = accepted;
            return { ...accepted, submittedTransitionOccurred: true };
          },
          notify: async (input) => {
            calls.notify += 1;
            order.push("notify");
            notifications.push(input);
            if (options.notificationError) throw options.notificationError;
            return {
              status: "sent",
              markerId: "99999999-9999-4999-8999-999999999999",
              providerMessageId: "provider-message-id",
            } satisfies SendApplicationSubmittedNotificationResult;
          },
          finalizeAccepted: async () => {
            calls.finalize += 1;
            order.push("finalize");
            if (options.finalizationError) throw options.finalizationError;
            return options.finalizationResult;
          },
          afterPersist: options.loseResponseAfterCommit
            ? () => {
                order.push("afterPersist");
                throw new Error("simulated response loss after commit");
              }
            : undefined,
        },
      }),
  };
}

async function main() {
  assert.equal(
    FISERV_FULL_STANDARD_SIGNING_ACKNOWLEDGMENT,
    "I am authorized to sign for this business and agree to use the name and initials above as my electronic signature.",
  );
  assert.equal(
    FISERV_FULL_STANDARD_DISCLOSURE_VERSION,
    "fiserv_full_standard_authority_esign_v1",
  );
  assert.equal(
    FISERV_FULL_STANDARD_CEREMONY_VERSION,
    "fiserv_full_standard_ceremony_v1",
  );
  assert.equal(
    FISERV_FULL_STANDARD_EXECUTION_CONTRACT_VERSION,
    "fiserv_full_standard_accepted_execution_v1",
  );
  assert.equal(FISERV_FULL_STANDARD_SIGNING_TIMEZONE, "UTC");
  assert.equal(
    normalizeFiservSignerName("  María   O’Neill "),
    "maría o’neill",
  );
  assert.equal(deriveFiservSignerInitials("María Elena O’Neill"), "MEO");

  const readModel = getFiservSignedExecutionReadModel(snapshot);
  assert.ok(readModel);
  assert.deepEqual(readModel.signer, {
    name: "María O’Neill",
    email: "owner@example.test",
    title: "Managing Member",
  });
  assert.equal(readModel.suggestedInitials, "MO");
  const serializedReadModel = JSON.stringify(readModel);
  for (const forbidden of [
    "ssn",
    "dateOfBirth",
    "routingNumber",
    "accountNumber",
    "signablePdfStorageKey",
    "protectedMaterialFingerprint",
  ]) {
    assert.equal(serializedReadModel.includes(forbidden), false);
  }

  const mismatch = validateFiservSignedExecutionInput({
    input: {
      typedLegalName: "Someone Else",
      confirmedInitials: "SE",
      acknowledgmentAccepted: true,
    },
    signerName: "María O’Neill",
  });
  assert.equal(mismatch.ok, false);
  assert.equal(
    mismatch.fieldErrors.typedLegalName,
    FISERV_SIGNER_NAME_MISMATCH_MESSAGE,
  );
  assert.equal(
    validateFiservSignedExecutionInput({
      input: {
        typedLegalName: "María O’Neill",
        confirmedInitials: "",
        acknowledgmentAccepted: true,
      },
      signerName: "María O’Neill",
    }).ok,
    false,
  );
  assert.equal(
    validateFiservSignedExecutionInput({
      input: {
        typedLegalName: "María O’Neill",
        confirmedInitials: "MO",
        acknowledgmentAccepted: false,
      },
      signerName: "María O’Neill",
    }).ok,
    false,
  );

  const previousVercelEnvironment = process.env.VERCEL_ENV;
  try {
    for (const vercelEnvironment of [
      "production",
      "preview",
      "development",
    ]) {
      process.env.VERCEL_ENV = vercelEnvironment;
      const environmentHarness = harness({ targetResult: null });
      const result = await environmentHarness.run();
      assert.equal(result.ok, false, vercelEnvironment);
      if (!result.ok) assert.equal(result.code, "UNAVAILABLE");
      assert.equal(environmentHarness.calls.resolve, 1, vercelEnvironment);
      assert.equal(environmentHarness.calls.strict, 0, vercelEnvironment);
      assert.equal(environmentHarness.calls.persist, 0, vercelEnvironment);
    }
  } finally {
    if (previousVercelEnvironment === undefined) {
      delete process.env.VERCEL_ENV;
    } else {
      process.env.VERCEL_ENV = previousVercelEnvironment;
    }
  }

  const excluded = harness({ targetResult: null });
  const excludedResult = await excluded.run();
  assert.equal(excludedResult.ok, false);
  if (!excludedResult.ok) assert.equal(excludedResult.code, "UNAVAILABLE");

  const stale = harness();
  const staleResult = await stale.run({
    presentedSnapshot: { id: snapshot.id, revision: snapshot.revision - 1 },
  });
  assert.equal(staleResult.ok, false);
  if (!staleResult.ok) assert.equal(staleResult.code, "STALE");
  assert.equal(stale.calls.persist, 0);

  const invalid = harness();
  const invalidResult = await invalid.run({ typedLegalName: "Someone Else" });
  assert.equal(invalidResult.ok, false);
  if (!invalidResult.ok) {
    assert.equal(invalidResult.code, "VALIDATION");
    assert.equal(
      invalidResult.fieldErrors?.typedLegalName,
      FISERV_SIGNER_NAME_MISMATCH_MESSAGE,
    );
  }
  assert.equal(invalid.calls.persist, 0);

  const success = harness();
  assert.deepEqual(await success.run(), { ok: true, replayed: false });
  assert.equal(success.calls.persist, 1);
  assert.equal(success.calls.finalize, 1);
  assert.equal(success.calls.notify, 1);
  assert.deepEqual(success.order, ["persist", "finalize", "notify"]);
  assert.equal(success.notifications[0]?.applicationId, target.applicationId);

  const replay = harness({ acceptedInitially: accepted });
  assert.deepEqual(await replay.run(), { ok: true, replayed: true });
  assert.equal(replay.calls.strict, 0);
  assert.equal(replay.calls.persist, 0);
  assert.equal(replay.calls.finalize, 1);
  assert.equal(replay.calls.notify, 1);
  assert.deepEqual(replay.order, ["finalize", "notify"]);

  const resolvedFinalizationFailure = harness({
    finalizationResult: {
      ok: false,
      status: 502,
      code: "finalization_failed",
    },
  });
  assert.deepEqual(await resolvedFinalizationFailure.run(), {
    ok: true,
    replayed: false,
  });
  assert.deepEqual(resolvedFinalizationFailure.order, [
    "persist",
    "finalize",
    "notify",
  ]);

  const thrownFinalizationFailure = harness({
    finalizationError: new Error("simulated finalization exception"),
  });
  assert.deepEqual(await thrownFinalizationFailure.run(), {
    ok: true,
    replayed: false,
  });
  assert.deepEqual(thrownFinalizationFailure.order, [
    "persist",
    "finalize",
    "notify",
  ]);

  const persistedButThrown = harness({
    persistError: new Error("simulated post-commit transport error"),
  });
  const originalPersist = persistedButThrown.run;
  const retryResult = await originalPersist();
  assert.equal(retryResult.ok, false);
  if (!retryResult.ok) {
    assert.equal(retryResult.code, "RETRY");
    assert.equal(
      retryResult.message,
      "Your signature wasn't accepted. Your details are saved — please try again.",
    );
  }

  const lostResponse = harness({ loseResponseAfterCommit: true });
  await assert.rejects(lostResponse.run(), /simulated response loss/);
  assert.equal(lostResponse.calls.persist, 1);
  assert.equal(lostResponse.calls.finalize, 1);
  assert.equal(lostResponse.calls.notify, 0);
  assert.deepEqual(lostResponse.order, ["persist", "finalize", "afterPersist"]);
  assert.deepEqual(await lostResponse.run(), { ok: true, replayed: true });
  assert.equal(lostResponse.calls.persist, 1);
  assert.equal(lostResponse.calls.finalize, 2);
  assert.equal(lostResponse.calls.notify, 1);
  assert.deepEqual(lostResponse.order, [
    "persist",
    "finalize",
    "afterPersist",
    "finalize",
    "notify",
  ]);

  const notificationFailure = harness({
    notificationError: new Error("provider unavailable"),
  });
  assert.deepEqual(await notificationFailure.run(), {
    ok: true,
    replayed: false,
  });

  console.log(
    "Fiserv signed execution copy/version, safe read model, validation, environment parity, canonical strict entry, stale input, accepted finalization success/failure/exception/replay ordering, response-loss reconciliation, and notification isolation checks passed.",
  );
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
