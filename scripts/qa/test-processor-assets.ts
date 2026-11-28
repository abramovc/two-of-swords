import assert from "node:assert/strict";
import { mkdtemp, mkdir, copyFile, readFile, writeFile, rm } from "node:fs/promises";
import path from "node:path";
import type { FiservSigningInputExecutionSnapshot } from "../../modules/applications/fiserv-signing-input-snapshots/snapshot";

async function main() {
  const source = process.cwd();
  const files = ["assets/pdf-templates/fiserv/fiserv-citizens-mpa-v2905-2026.pdf", "assets/legal-resources/fiserv/fiserv-program-guide-gencp-kb-2907-pg-07.01.26.pdf"];
  const original = await Promise.all(files.map(file => readFile(path.join(source, file))));
  await mkdir(path.join(source, "tmp"), { recursive: true });
  const sandbox = await mkdtemp(path.join(source, "tmp/processor-assets-"));
  try {
    const inventory = "docs/reference/fiserv/fiserv-citizens-mpa-v2905-2026.inventory.json";
    await mkdir(path.dirname(path.join(sandbox, inventory)), { recursive: true });
    await copyFile(path.join(source, inventory), path.join(sandbox, inventory));
    process.chdir(sandbox);
    const resources = await import("../../modules/online-forms/fiserv-signed-review-resources");
    const { getFiservSignedReviewResourceResponse } = await import("../../modules/online-forms/fiserv-signed-review-resource-response");
    const { generateFiservPdfFromCanonicalValues } = await import("../../modules/applications/fiserv-pdf-generation/fill-fiserv-pdf");
    const { persistFiservSignedExecution, getFiservSignedExecutionReadModel, validateFiservSignedExecutionInput } = await import("../../modules/online-forms/fiserv-signed-execution");
    const { hasRequiredFiservSignedReviewDocuments } = await import("../../modules/online-forms/fiserv-signed-review-readiness");
    const target = { organizationId: "11111111-1111-4111-8111-111111111111", applicationId: "22222222-2222-4222-8222-222222222222", completionLinkId: "33333333-3333-4333-8333-333333333333", publicSubmissionSessionId: "44444444-4444-4444-8444-444444444444" };
    // The early availability boundary requires valid ceremony input; downstream SQL
    // and signature generation are not represented by this synthetic persistence seam.
    const snapshot: FiservSigningInputExecutionSnapshot = {
      id: "55555555-5555-4555-8555-555555555555",
      revision: 3,
      status: "active",
      organizationId: target.organizationId,
      applicationId: target.applicationId,
      ordinaryValues: {
        "business.legalName": "Synthetic Asset Test",
        "owner[].firstName": "Morgan",
        "owner[].lastName": "Example",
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
    const input = { typedLegalName: "Morgan Example", confirmedInitials: "ME", acknowledgmentAccepted: true };
    assert.ok(getFiservSignedExecutionReadModel(snapshot));
    assert.equal(validateFiservSignedExecutionInput({ input, signerName: "Morgan Example" }).ok, true);
    let writes = 0;
    const database = { execute: async () => { writes++; throw new Error("Unexpected persistence"); }, batch: async () => { writes++; throw new Error("Unexpected persistence"); } } as unknown as NonNullable<Parameters<typeof persistFiservSignedExecution>[0]["database"]>;
    const checkBlocked = async () => {
      assert.equal(await resources.hasVerifiedFiservSignedReviewResources(), false);
      let reads = 0;
      const db = { select: () => { reads++; throw new Error("Unexpected document lookup"); } } as unknown as NonNullable<Parameters<typeof hasRequiredFiservSignedReviewDocuments>[0]["db"]>;
      assert.equal(await hasRequiredFiservSignedReviewDocuments({ target, db }), false);
      assert.equal(reads, 0);
      await assert.rejects(persistFiservSignedExecution({ target, snapshot, input, database }), { name: "FiservSignedExecutionUnavailableError", message: "Fiserv signed execution is unavailable." });
      assert.equal(writes, 0);
    };
    await checkBlocked();
    const output = await generateFiservPdfFromCanonicalValues({ templateId: "fiserv-citizens-mpa", templateVersion: "v2905-2026", scenarioId: "missing-asset", generationMode: "application_draft", valuesByCanonicalKey: { "processing.transactionMethod.swiped": 100, "processing.transactionMethod.keyed": 0, "processing.transactionMethod.pos": 100, "processing.transactionMethod.mail": 0, "processing.transactionMethod.phone": 0, "processing.transactionMethod.internet": 0 } });
    assert.equal(output.pdfBytes, null);
    assert.equal(output.report.success, false);
    assert.ok(output.report.rows.some(row => row.error === "Required processor template is not installed."));
    for (let i = 0; i < files.length; i++) {
      await mkdir(path.dirname(path.join(sandbox, files[i])), { recursive: true });
      await writeFile(path.join(sandbox, files[i]), original[i]);
    }
    assert.equal(await resources.hasVerifiedFiservSignedReviewResources(), true);
    for (let i = 0; i < files.length; i++) {
      await rm(path.join(sandbox, files[i]));
      await checkBlocked();
      const id = resources.getFiservSignedReviewProvenance().resources[i].resourceId;
      const denied = await getFiservSignedReviewResourceResponse({ routeToken: "synthetic", resourceId: id, disposition: "inline" }, { canAccess: async () => true, readResource: resources.readVerifiedFiservSignedReviewResource });
      assert.equal(denied.status, 404); assert.equal(await denied.text(), "");
      await writeFile(path.join(sandbox, files[i]), Buffer.from("%PDF-invalid"));
      await checkBlocked();
      assert.equal(await resources.readVerifiedFiservSignedReviewResource(id), null);
      await writeFile(path.join(sandbox, files[i]), original[i]);
      assert.equal(await resources.hasVerifiedFiservSignedReviewResources(), true);
      const restored = await getFiservSignedReviewResourceResponse({ routeToken: "synthetic", resourceId: id, disposition: "inline" }, { canAccess: async () => true, readResource: resources.readVerifiedFiservSignedReviewResource });
      assert.equal(restored.status, 200); assert.equal(restored.headers.get("cache-control"), "private, no-store");
      assert.deepEqual(Buffer.from(await restored.arrayBuffer()), original[i]);
    }
    console.log("Processor assets: missing/individual/corrupt denial, zero writer calls, safe resource response and exact-byte restoration passed (synthetic persistence/auth seams).");
  } finally { process.chdir(source); await rm(sandbox, { recursive: true, force: true }); }
}
void main().catch(error => { console.error(error); process.exitCode = 1; });
