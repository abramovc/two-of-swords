import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";

import type {
  FiservSigningInputSnapshotReference,
  FreezeFiservSigningInputResult,
  SignedReviewProvenance,
} from "@/modules/applications/fiserv-signing-input-snapshots/snapshot";
import { continueFiservSignedReviewToSignCore } from "@/modules/online-forms/fiserv-signed-review-action-core";

const target = {
  organizationId: "11111111-1111-4111-8111-111111111111",
  applicationId: "22222222-2222-4222-8222-222222222222",
  completionLinkId: "33333333-3333-4333-8333-333333333333",
  publicSubmissionSessionId: "44444444-4444-4444-8444-444444444444",
};
const provenance: SignedReviewProvenance = {
  contractVersion: "fiserv_signed_review_v1",
  resources: [
    {
      resourceId: "fiserv-citizens-mpa",
      displayName: "Merchant Processing Application",
      legalTitle: "Merchant Processing Application",
      version: "v2905-2026",
      pageCount: 10,
      checksumSha256: "a".repeat(64),
    },
    {
      resourceId: "fiserv_program_guide",
      displayName: "Program Guide",
      legalTitle: "Merchant Services Program Terms and Conditions",
      version: "GenCP-KB-2907_PG_07.01.26",
      pageCount: 38,
      checksumSha256: "b".repeat(64),
    },
  ],
};
const activeSnapshot = {
  id: "55555555-5555-4555-8555-555555555555",
  revision: 7,
  status: "active" as const,
};

type HarnessOptions = {
  resolveTarget?: () => Promise<typeof target | null>;
  currentPresentationState?: () => Promise<{
    presentationFingerprint: string;
    applicationRevision: number;
  } | null>;
  documentResults?: boolean[];
  freezeResult?: FreezeFiservSigningInputResult;
  strictCurrent?: FiservSigningInputSnapshotReference | null;
};

function harness({
  resolveTarget = async () => target,
  currentPresentationState = async () => ({
    presentationFingerprint: "current-fingerprint",
    applicationRevision: 7,
  }),
  documentResults = [true, true],
  freezeResult = {
    ok: true as const,
    snapshot: activeSnapshot,
    reused: false,
  },
  strictCurrent = activeSnapshot,
}: HarnessOptions = {}) {
  const calls = {
    resolve: 0,
    presentation: 0,
    documents: 0,
    freeze: 0,
    strict: 0,
    frozenProvenance: null as SignedReviewProvenance | null,
    expectedApplicationRevision: null as number | null,
  };
  return {
    calls,
    dependencies: {
      resolveTarget: async (routeToken: string) => {
        calls.resolve += 1;
        assert.equal(routeToken, "opaque-route-token");
        return resolveTarget();
      },
      getCurrentPresentationState: async () => {
        calls.presentation += 1;
        return currentPresentationState();
      },
      hasRequiredDocuments: async () => {
        const result = documentResults[calls.documents] ?? false;
        calls.documents += 1;
        return result;
      },
      freeze: async (
        _target: typeof target,
        signedReview: SignedReviewProvenance,
        expectedApplicationRevision: number,
      ) => {
        calls.freeze += 1;
        calls.frozenProvenance = signedReview;
        calls.expectedApplicationRevision = expectedApplicationRevision;
        return freezeResult;
      },
      getStrictCurrent: async () => {
        calls.strict += 1;
        return strictCurrent;
      },
    },
  };
}

async function run(
  testHarness: ReturnType<typeof harness>,
  overrides: { presented?: string } = {},
) {
  return continueFiservSignedReviewToSignCore({
    routeToken: "opaque-route-token",
    presentedFingerprint: overrides.presented ?? "current-fingerprint",
    signedReviewProvenance: provenance,
    dependencies: testHarness.dependencies,
  });
}

async function main() {
  assert.equal(
    existsSync("modules/online-forms/fiserv-signed-review-activation.ts"),
    false,
  );
  for (const path of [
    "app/forms/packet/[token]/review/page.tsx",
    "modules/online-forms/fiserv-signed-review-actions.ts",
    "modules/online-forms/fiserv-signed-review-action-core.ts",
    "modules/online-forms/fiserv-signed-execution-action-core.ts",
  ]) {
    const source = readFileSync(path, "utf8");
    assert.doesNotMatch(source, /VERCEL_ENV/);
    assert.doesNotMatch(source, /isFiservSignedReviewFreezeEnabled/);
    assert.doesNotMatch(source, /code:\s*"DISABLED"/);
    assert.doesNotMatch(source, /\benabled\s*:/);
  }

  const previousVercelEnvironment = process.env.VERCEL_ENV;
  try {
    for (const vercelEnvironment of [
      "production",
      "preview",
      "development",
    ]) {
      process.env.VERCEL_ENV = vercelEnvironment;
      const environmentHarness = harness({ resolveTarget: async () => null });
      const result = await run(environmentHarness);
      assert.equal(result.ok, false, vercelEnvironment);
      if (!result.ok) assert.equal(result.code, "UNAVAILABLE");
      assert.equal(environmentHarness.calls.resolve, 1, vercelEnvironment);
      assert.equal(environmentHarness.calls.freeze, 0, vercelEnvironment);
    }
  } finally {
    if (previousVercelEnvironment === undefined) {
      delete process.env.VERCEL_ENV;
    } else {
      process.env.VERCEL_ENV = previousVercelEnvironment;
    }
  }

  const stale = harness();
  const staleResult = await run(stale, { presented: "old-fingerprint" });
  assert.equal(staleResult.ok, false);
  if (!staleResult.ok) assert.equal(staleResult.code, "STALE_PRESENTATION");
  assert.equal(stale.calls.resolve, 1);
  assert.equal(stale.calls.presentation, 1);
  assert.equal(stale.calls.freeze, 0);

  const excluded = harness({ resolveTarget: async () => null });
  const excludedResult = await run(excluded);
  assert.equal(excludedResult.ok, false);
  if (!excludedResult.ok) assert.equal(excludedResult.code, "UNAVAILABLE");
  assert.equal(excluded.calls.presentation, 0);
  assert.equal(excluded.calls.freeze, 0);

  const incomplete = harness({
    currentPresentationState: async () => null,
  });
  assert.equal((await run(incomplete)).ok, false);
  assert.equal(incomplete.calls.documents, 0);
  assert.equal(incomplete.calls.freeze, 0);

  const missingDocument = harness({ documentResults: [false] });
  assert.equal((await run(missingDocument)).ok, false);
  assert.equal(missingDocument.calls.freeze, 0);

  const success = harness();
  assert.deepEqual(await run(success), { ok: true });
  assert.equal(success.calls.freeze, 1, "One request invokes the 10N-578 writer once.");
  assert.equal(success.calls.documents, 2, "Documents are checked before and after freeze.");
  assert.equal(success.calls.strict, 1);
  assert.deepEqual(success.calls.frozenProvenance, provenance);
  assert.equal(success.calls.expectedApplicationRevision, 7);

  const documentRace = harness({ documentResults: [true, false] });
  const documentRaceResult = await run(documentRace);
  assert.equal(documentRaceResult.ok, false);
  if (!documentRaceResult.ok) assert.equal(documentRaceResult.code, "UNAVAILABLE");
  assert.equal(documentRace.calls.freeze, 1);
  assert.equal(documentRace.calls.strict, 0);

  const building = harness({
    freezeResult: {
      ok: false as const,
      code: "BUILDING" as const,
      message: "building",
    },
  });
  const buildingResult = await run(building);
  assert.equal(buildingResult.ok, false);
  if (!buildingResult.ok) assert.equal(buildingResult.code, "RETRY");
  assert.equal(building.calls.freeze, 1);

  const mismatch = harness({
    strictCurrent: { ...activeSnapshot, id: "66666666-6666-4666-8666-666666666666" },
  });
  const mismatchResult = await run(mismatch);
  assert.equal(mismatchResult.ok, false);
  if (!mismatchResult.ok) assert.equal(mismatchResult.code, "RETRY");

  const replay = harness({
    freezeResult: { ok: true as const, snapshot: activeSnapshot, reused: true },
  });
  assert.deepEqual(await run(replay), { ok: true });
  assert.equal(replay.calls.freeze, 1);

  console.log(
    "Fiserv signed-Review environment parity, canonical gating, stale presentation, exclusions, document race, exact provenance, single freeze call, strict handoff, and replay checks passed.",
  );
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
