import { selectFiservSignatureAppearance, FiservSignatureNotRenderableError } from "@/modules/applications/fiserv-final-artifacts/signature-preflight";
import { persistFiservSignedExecution } from "@/modules/online-forms/fiserv-signed-execution";
import { submitFiservSignedExecutionCore } from "@/modules/online-forms/fiserv-signed-execution-action-core";
import type { FiservSigningInputExecutionSnapshot } from "@/modules/applications/fiserv-signing-input-snapshots/snapshot";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ALLURA_SIGNATURE_APPEARANCE_VERSION, FALLBACK_SIGNATURE_APPEARANCE_VERSION, LEGACY_ALLURA_SIGNATURE_APPEARANCE_VERSION, PRIOR_ALLURA_SIGNATURE_APPEARANCE_VERSION, PRIOR_FALLBACK_SIGNATURE_APPEARANCE_VERSION, signatureAppearanceProfile } from "@/modules/applications/fiserv-final-artifacts/appearance-profile";
import { createFiservSignatureAppearancePlan } from "@/modules/applications/fiserv-final-artifacts/signature-renderer";
import { buildAcceptedFiservFinalizationFingerprint } from "@/modules/applications/fiserv-final-artifacts/accepted-finalization-service";
import type { AcceptedFiservFinalizationAuthority } from "@/modules/applications/fiserv-final-artifacts/accepted-finalization";
import { composeFiservFinalSignedPdf } from "@/modules/applications/fiserv-final-artifacts/pdf-composition";
import { buildFiservCertificatePayload, renderFiservCertificatePdf } from "@/modules/applications/fiserv-final-artifacts/certificate";
import { fingerprint } from "@/modules/applications/fiserv-final-artifacts/crypto";
import type { CompletedSigningEvidence } from "@/modules/applications/fiserv-final-artifacts/types";

async function main() {
  const evidence: CompletedSigningEvidence = {
    id: "synthetic-execution", applicationId: "synthetic-application", organizationId: "synthetic-org",
    signerTypedLegalName: "José Ángel Muñoz", confirmedInitials: "JÁM", signerEmail: "qa@example.test",
    signerTitle: "Owner", signerAuthority: "owner", signerAuthorityOtherExplanation: null,
    authorityAffirmedAt: new Date("2026-10-13T12:00:00Z"), esignConsentAcceptedAt: new Date("2026-10-13T12:00:00Z"),
    completedAt: new Date("2026-10-13T12:00:00Z"), timezone: "UTC", evidenceFingerprint: "synthetic-evidence",
    ceremonyVersion: "fiserv_full_standard_ceremony_v1", disclosureVersion: "fiserv_full_standard_authority_esign_v1", isSyntheticFixture: false,
  };
  const provenance = { template: { id: "template", version: "v1", checksumSha256: "a".repeat(64) },
    mapping: { id: "mapping", version: "v1", checksumSha256: "b".repeat(64) }, signedReview: { version: "v1" } };
  // Focused pure-composition/fingerprint fixture, not database or browser proof.
  const authority = { target: { organizationId: evidence.organizationId, applicationId: evidence.applicationId,
    completionLinkId: "link", publicSubmissionSessionId: "session" }, evidence,
    acceptedExecutionContractVersion: "fiserv_full_standard_accepted_execution_v1",
    snapshot: { id: "snapshot", revision: 1, provenance, signablePdfChecksumSha256: "c".repeat(64), signablePdfSizeBytes: 100,
      logicalFingerprint: "logical", protectedMaterialFingerprint: "protected" } } as unknown as AcceptedFiservFinalizationAuthority;
  const legacy = createFiservSignatureAppearancePlan({ confirmedTypedLegalName: evidence.signerTypedLegalName });
  // Exact old shape and values: no new property is injected into legacy hashes.
  assert.equal(legacy.appearanceFingerprint, fingerprint({
    rendererVersion: "typed-times-italic-section8:v2", fontIdentity: "reportlab-times-italic-standard-font", signatures: legacy.signatures,
  }));
  const oldFingerprint = fingerprint({
    organizationId: authority.target.organizationId, applicationId: authority.target.applicationId,
    signingCeremonyId: evidence.id, signerEvidenceFingerprint: evidence.evidenceFingerprint,
    acceptedExecutionContractVersion: authority.acceptedExecutionContractVersion,
    snapshot: { id: "snapshot", revision: 1, checksumSha256: "c".repeat(64), sizeBytes: 100,
      logicalFingerprint: "logical", protectedMaterialFingerprint: "protected" },
    ...provenance, disclosureVersion: evidence.disclosureVersion, ceremonyVersion: evidence.ceremonyVersion,
    signatureRendererVersion: "typed-times-italic-section8:v2", signedDateFormatterVersion: "fiserv-visible-signed-date:iana-or-utc-v1",
    finalCompositionVersion: "fiserv-final-composition:v5", certificateFormatVersion: "fiserv-esignature-certificate:v4",
    signatureAppearanceFingerprint: legacy.appearanceFingerprint,
  });
  assert.equal(buildAcceptedFiservFinalizationFingerprint(authority), oldFingerprint);
  const newEvidence = { ...evidence, signatureAppearanceVersion: ALLURA_SIGNATURE_APPEARANCE_VERSION };
  const newAuthority = { ...authority, evidence: newEvidence };
  const newFingerprint = buildAcceptedFiservFinalizationFingerprint(newAuthority);
  assert.notEqual(newFingerprint, oldFingerprint);
  for (const date of ["2000-01-01", "2026-10-25", "2099-12-31"]) {
    assert.equal(buildAcceptedFiservFinalizationFingerprint({ ...authority, evidence: { ...evidence, completedAt: new Date(date) } }), oldFingerprint);
    assert.equal(buildAcceptedFiservFinalizationFingerprint({ ...newAuthority, evidence: { ...newEvidence, completedAt: new Date(date) } }), newFingerprint);
  }
  assert.throws(() => signatureAppearanceProfile("unknown"));
  assert.throws(() => signatureAppearanceProfile(null as unknown as string));
  const source = readFileSync("assets/pdf-templates/fiserv/fiserv-citizens-mpa-v2905-2026.pdf");
  const baseline = JSON.stringify(evidence);
  for (const execution of [evidence, newEvidence,
    { ...evidence, signatureAppearanceVersion: LEGACY_ALLURA_SIGNATURE_APPEARANCE_VERSION },
    { ...evidence, signatureAppearanceVersion: PRIOR_ALLURA_SIGNATURE_APPEARANCE_VERSION },
    { ...evidence, signerTypedLegalName: "Иван Петров", signatureAppearanceVersion: PRIOR_FALLBACK_SIGNATURE_APPEARANCE_VERSION },
    { ...newEvidence, signerTypedLegalName: "José Ángel Muñoz".normalize("NFD") },
    { ...evidence, signerTypedLegalName: "Иван Петров", signatureAppearanceVersion: FALLBACK_SIGNATURE_APPEARANCE_VERSION }]) {
    const frozenExecution = JSON.stringify(execution);
    const profile = signatureAppearanceProfile(execution.signatureAppearanceVersion);
    const pdf = await composeFiservFinalSignedPdf({ draftPdfBytes: source, evidence: execution });
    assert.ok(pdf.ok, pdf.ok ? "" : pdf.error);
    assert.equal(pdf.rendererVersion, profile.rendererVersion);
    assert.equal(pdf.finalCompositionVersion, profile.finalCompositionVersion);
    const retry = await composeFiservFinalSignedPdf({ draftPdfBytes: source, evidence: execution });
    assert.ok(retry.ok); assert.deepEqual(pdf.pdfBytes, retry.pdfBytes);
    const payload = buildFiservCertificatePayload({ evidence: execution, finalPdfChecksumSha256: "a".repeat(64),
      mappingFingerprint: "mapping", signatureRendererVersion: pdf.rendererVersion, finalCompositionVersion: pdf.finalCompositionVersion });
    assert.equal(payload.certificateFormatVersion, profile.certificateFormatVersion);
    assert.equal(payload.signatureFontIdentity, execution.signatureAppearanceVersion ? profile.fontIdentity : undefined);
    const certificate = await renderFiservCertificatePdf(payload); assert.ok(certificate.ok);
    assert.equal(JSON.stringify(execution), frozenExecution);
  }
  for (const [name, expected] of [
    ["Alexandria Catherine Elizabeth Montgomery-Smith", ALLURA_SIGNATURE_APPEARANCE_VERSION],
    ["ALEXANDRIA CATHERINE MONTGOMERY-SMITH", FALLBACK_SIGNATURE_APPEARANCE_VERSION],
    ["Иван Петров", FALLBACK_SIGNATURE_APPEARANCE_VERSION],
    ["Ḥasan Saʿīd", FALLBACK_SIGNATURE_APPEARANCE_VERSION],
    ["José Ángel Muñoz".normalize("NFD"), ALLURA_SIGNATURE_APPEARANCE_VERSION],
    ["Ḥasan Saʿīd".normalize("NFD"), FALLBACK_SIGNATURE_APPEARANCE_VERSION],
  ]) assert.equal(await selectFiservSignatureAppearance(name), expected);
  for (const name of ["张 伟", "W".repeat(200) + " Longname", "Alex\u0338 Name"]) {
    await assert.rejects(selectFiservSignatureAppearance(name), FiservSignatureNotRenderableError);
    const [firstName, ...rest] = name.split(" ");
    const snapshot = { id: "snapshot", revision: 1, ordinaryValues: {
      "owner[].firstName": firstName, "owner[].lastName": rest.join(" "),
      "owner[].email": "synthetic@example.test", "owner[].title": "Owner", "business.legalName": "Synthetic LLC",
    } } as unknown as FiservSigningInputExecutionSnapshot;
    let writes = 0;
    const database = { execute() { writes++; throw new Error("Unexpected write"); }, batch() { writes++; throw new Error("Unexpected batch"); } };
    const result = await submitFiservSignedExecutionCore({
      routeToken: "synthetic", presentedSnapshot: { id: snapshot.id, revision: snapshot.revision },
      ceremonyInput: { typedLegalName: name, confirmedInitials: "QA", acknowledgmentAccepted: true },
      dependencies: {
        resolveTarget: async () => authority.target, getAccepted: async () => null,
        getStrictSnapshot: async () => snapshot,
        persist: ({ target, snapshot, ceremonyInput }) => persistFiservSignedExecution({ target, snapshot, input: ceremonyInput, database }),
        notify: async () => { throw new Error("Must not notify"); },
        finalizeAccepted: async () => { throw new Error("Must not finalize"); },
      },
    });
    assert.equal(result.ok, false);
    assert.equal(!result.ok && result.code, "VALIDATION");
    assert.equal(writes, 0, "unrenderable input reached the database boundary");
  }
  assert.equal(JSON.stringify(evidence), baseline);
  console.log("Allura and legacy composition, fingerprint identity, date independence and certificate checks passed.");
}
main().catch(error => { console.error(error); process.exitCode = 1; });
