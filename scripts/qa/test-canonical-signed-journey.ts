import "./canonical-unsigned-journey-request";
import { ALLURA_SIGNATURE_APPEARANCE_VERSION, signatureAppearanceProfile } from "@/modules/applications/fiserv-final-artifacts/appearance-profile";
import assert from "node:assert/strict";
import { eq } from "drizzle-orm";
import { getDb } from "@/db/client";
import * as schema from "@/db/schema";
import { runCanonicalJourney, type SignedJourneyInput } from "./test-canonical-unsigned-journey";
import { journeyRequest } from "./canonical-unsigned-journey-request";
import { acquireApplicationSignature } from "@/modules/applications/signature-acquisition";
import { getApplicationForOrganization } from "@/modules/applications/queries";
import { getApplicationActivity } from "@/modules/applications/activity";
import { getApplicationCurrentAnswers } from "@/modules/applications/fiserv-current-answers";
import { getFiservDraftData } from "@/modules/applications/fiserv-draft";
import { buildFiservCanonicalValues } from "@/modules/applications/fiserv-pdf-generation/application-draft";
import { fingerprint, sha256Hex } from "@/modules/applications/fiserv-final-artifacts/crypto";
import { freezeFiservSigningInputs, getFiservOrdinarySigningValues } from "@/modules/applications/fiserv-signing-input-snapshots/snapshot";
import { readVerifiedSignableFiservSnapshotPdf } from "@/modules/applications/fiserv-signing-input-snapshots/storage";
import { getActivePublicSubmissionSessionForSlug } from "@/modules/online-forms/queries";
import { submitPublicSubmissionSession } from "@/modules/online-forms/actions";
import { resolveTrustedFullStandardSignedReviewTarget } from "@/modules/online-forms/full-standard-signed-review-target";
import { getFiservSignedReviewPageState } from "@/modules/online-forms/fiserv-signed-review";
import { continueFiservSignedReviewToSign } from "@/modules/online-forms/fiserv-signed-review-actions";
import { getFiservSignedReviewProvenance } from "@/modules/online-forms/fiserv-signed-review-resources";
import { hasRequiredFiservSignedReviewDocuments } from "@/modules/online-forms/fiserv-signed-review-readiness";
import { resolveStrictCurrentFiservSignedExecutionSnapshot } from "@/modules/online-forms/fiserv-signed-review-snapshot";
import { getAcceptedFiservSignedExecutionState, persistFiservSignedExecution } from "@/modules/online-forms/fiserv-signed-execution";
import { submitFiservSignedExecutionCore } from "@/modules/online-forms/fiserv-signed-execution-action-core";
import { FISERV_FULL_STANDARD_CEREMONY_VERSION, FISERV_FULL_STANDARD_DISCLOSURE_VERSION } from "@/modules/online-forms/fiserv-signed-execution-contract";
import { sendApplicationSubmittedNotification } from "@/lib/email/application-submitted";
import { resolveAcceptedFiservFinalizationAuthority } from "@/modules/applications/fiserv-final-artifacts/accepted-finalization";
import { finalizeAcceptedFiservApplicationArtifacts, buildAcceptedFiservFinalizationFingerprint, buildAcceptedFiservSourceSnapshotFingerprint } from "@/modules/applications/fiserv-final-artifacts/accepted-finalization-service";
import { getFiservFinalArtifactDownload } from "@/modules/applications/fiserv-final-artifacts";
import { getFiservFinalArtifactObject, readStreamToBuffer, uploadFiservFinalArtifactAttemptObject } from "@/modules/applications/fiserv-final-artifacts/storage";
import { getFiservCompletedCopyArtifactState } from "@/modules/applications/fiserv-final-artifacts/completed-copy";
import { issueFiservCompletedCopyCredential, downloadFiservCompletedCopy } from "@/modules/online-forms/fiserv-completed-copy-access";
import { hashCompletedCopyToken, getPublicSessionCookieName } from "@/modules/online-forms/session-tokens";
import { isRedirectError } from "next/dist/client/components/redirect-error";

async function signedJourney(input: SignedJourneyInput) {
  const { context, applicationId, sessionId, linkId, slug, originalCookie, initiallyRequired } = input;
  const db = getDb();
  const organizationId = context.organization.id;
  const routeToken = slug.slice("packet/".length);
  const target = { organizationId, applicationId, completionLinkId: linkId, publicSubmissionSessionId: sessionId };
  // Acquired canonical access must work without the original cookie. The original
  // signed cohort retains its cookie requirement for completed-copy issuance.
  const request = <T>(work: () => Promise<T>) => journeyRequest(`/forms/${slug}/review`, work, initiallyRequired ? originalCookie : "");
  const phase = (name: string) => console.log(`744 ${initiallyRequired ? "initially-required" : "acquired"} ${applicationId}: ${name}`);
  const sessionRow = async () => (await db.select().from(schema.publicSubmissionSessions).where(eq(schema.publicSubmissionSessions.id, sessionId)))[0];
  const setupRow = async () => (await db.select().from(schema.applicationPacketSetups).where(eq(schema.applicationPacketSetups.applicationId, applicationId)))[0];
  const detail = () => getApplicationForOrganization({ applicationId, appContext: context });
  const history = async () => {
    const row = await sessionRow();
    const application = await detail(); assert.ok(application);
    return { id: row.id, applicationId: row.convertedApplicationId, submittedAt: row.submittedAt,
      firstName: row.firstName, lastName: row.lastName, email: row.email, review: row.autosaveData.review,
      notifications: await db.select().from(schema.operationalEmailNotifications).where(eq(schema.operationalEmailNotifications.applicationId, applicationId)),
      activity: getApplicationActivity(application).filter(event => event.id === `submission:${sessionId}`) };
  };
  const identity = async () => {
    const [app] = await db.select().from(schema.applications).where(eq(schema.applications.id, applicationId));
    const setup = await setupRow();
    return { applicationId: app.id, organizationId: app.organizationId, setupId: setup.id,
      recipientId: setup.primarySignerRecipientId, answers: getApplicationCurrentAnswers(app.draftData), entry: app.draftData.applicationEntry,
      recipientIds: (await db.select().from(schema.applicationRecipients).where(eq(schema.applicationRecipients.applicationId, applicationId))).map(row => row.id).sort(),
      pricing: await db.select().from(schema.applicationPricing).where(eq(schema.applicationPricing.applicationId, applicationId)),
      link: await db.select().from(schema.individualPacketCompletionLinks).where(eq(schema.individualPacketCompletionLinks.id, linkId)),
      requests: await db.select().from(schema.documentRequestRows).where(eq(schema.documentRequestRows.applicationId, applicationId)).orderBy(schema.documentRequestRows.id),
      receipts: await db.select().from(schema.publicSubmissionDocuments).where(eq(schema.publicSubmissionDocuments.applicationId, applicationId)).orderBy(schema.publicSubmissionDocuments.id),
      owners: await db.select().from(schema.publicSubmissionOwnerIdentityRecords).where(eq(schema.publicSubmissionOwnerIdentityRecords.publicSubmissionSessionId, sessionId)).orderBy(schema.publicSubmissionOwnerIdentityRecords.id),
      bank: await db.select().from(schema.publicSubmissionBankAccounts).where(eq(schema.publicSubmissionBankAccounts.publicSubmissionSessionId, sessionId)) };
  };
  const original = await history();
  const originalIdentity = await identity();
  const setup = await setupRow();
  const assertPreserved = async () => {
    assert.deepEqual(await identity(), originalIdentity, "Application/input/document/access identities changed");
    if (!initiallyRequired) assert.deepEqual(await history(), original, "original unsigned history changed");
    const current = await detail(); assert.ok(current);
    const acquisition = getApplicationActivity(current).filter(event => event.id === `signature-added:${setup.id}`);
    assert.equal(acquisition.length, initiallyRequired ? 0 : 1, "acquisition Activity count");
  };
  phase("acquisition and immutable unsigned baseline");
  if (initiallyRequired) {
    assert.equal(setup.signatureRequired, true);
    assert.equal(setup.signatureAddedAt, null); assert.equal(setup.signatureAddedByUserId, null);
    assert.equal(original.submittedAt, null); assert.equal(original.applicationId, null);
    assert.equal(original.activity.length, 0); assert.equal(original.notifications.length, 0);
  } else {
    assert.ok(original.submittedAt); assert.equal(original.applicationId, applicationId);
    assert.equal(original.activity.length, 1); assert.equal(original.notifications.length, 1);
    const args = { organizationId, applicationId, actorUserId: context.user.id, actorIsAdmin: true };
    const acquired = await acquireApplicationSignature(db, args); assert.ok(acquired);
    assert.equal(acquired.id, setup.id); assert.equal(acquired.addedByUserId, context.user.id);
    assert.deepEqual(await acquireApplicationSignature(db, args), acquired, "acquisition replay changed receipt");
    const current = await detail(); assert.equal(current?.status, "in_progress");
    assert.equal((await freezeFiservSigningInputs({ target, signedReviewProvenance: getFiservSignedReviewProvenance() })).ok, false,
      "unsigned acknowledgement cannot authorize signing freeze");
  }
  await assertPreserved();
  phase("same-link Resume and fresh signed Review");
  const resumed = await request(() => getActivePublicSubmissionSessionForSlug(slug)); assert.ok(resumed);
  assert.equal(resumed.id, sessionId); assert.equal(resumed.sourceApplicationId, applicationId);
  assert.equal(resumed.individualPacketCompletionLinkId, linkId); assert.equal(resumed.formSnapshot.signatureRequired, true);
  assert.equal(resumed.status, "in_progress");
  await request(async () => {
    const data = new FormData(); data.set("slug", slug); data.set("reviewAcknowledged", "true");
    data.set("expectedAutosaveData", JSON.stringify(resumed.autosaveData));
    try { await submitPublicSubmissionSession(undefined, data); assert.fail("signed Review must redirect after acceptance"); }
    catch (error) { if (!isRedirectError(error)) throw error; }
  });
  await assertPreserved();
  const reviewedSession = await sessionRow();
  const acknowledgment = initiallyRequired ? reviewedSession.autosaveData.review : reviewedSession.autosaveData.signedReview;
  assert.ok(acknowledgment && typeof acknowledgment === "object" && "acknowledged" in acknowledgment && acknowledgment.acknowledged);
  const page = await request(() => getFiservSignedReviewPageState(routeToken));
  assert.ok(page?.kind === "review", "fresh signed Review must be presented before freeze");
  assert.deepEqual(await request(() => resolveTrustedFullStandardSignedReviewTarget(routeToken)).then(value => value && ({
    organizationId: value.organizationId, applicationId: value.applicationId, completionLinkId: value.completionLinkId,
    publicSubmissionSessionId: value.publicSubmissionSessionId })), target);
  assert.equal(await hasRequiredFiservSignedReviewDocuments({ target }), true);
  assert.deepEqual(await request(() => continueFiservSignedReviewToSign({ routeToken, presentedFingerprint: page.readModel.presentationFingerprint })), { ok: true });
  const snapshot = await resolveStrictCurrentFiservSignedExecutionSnapshot(target); assert.ok(snapshot);
  assert.equal((await db.select().from(schema.applicationSigningInputSnapshots).where(eq(schema.applicationSigningInputSnapshots.applicationId, applicationId)))
    .filter(row => row.status === "active").length, 1);
  const [storedSnapshot] = await db.select().from(schema.applicationSigningInputSnapshots).where(eq(schema.applicationSigningInputSnapshots.id, snapshot.id));
  const [app] = await db.select().from(schema.applications).where(eq(schema.applications.id, applicationId));
  const [recipient] = await db.select().from(schema.applicationRecipients).where(eq(schema.applicationRecipients.id, setup.primarySignerRecipientId!));
  assert.ok(recipient.signerTitle);
  const pricing = originalIdentity.pricing[0];
  assert.equal(snapshot.revision, app.signingInputRevision);
  assert.equal(storedSnapshot.applicationId, applicationId); assert.equal(storedSnapshot.organizationId, organizationId);
  assert.equal(snapshot.provenance.applicationId, applicationId); assert.equal(snapshot.provenance.organizationId, organizationId);
  assert.equal(snapshot.provenance.packetSetupId, setup.id); assert.equal(snapshot.provenance.primarySignerRecipientId, recipient.id);
  assert.equal(snapshot.provenance.completionLinkId, linkId); assert.equal(snapshot.provenance.publicSubmissionSessionId, sessionId);
  assert.equal(snapshot.provenance.pricingId, pricing.id);
  assert.equal(snapshot.provenance.pricingFingerprint, fingerprint({ pricingMode: pricing.pricingMode,
    selectedPricingTemplateKey: pricing.selectedPricingTemplateKey, pricingData: pricing.pricingData, modifiedFromTemplate: pricing.modifiedFromTemplate }));
  assert.deepEqual(snapshot.provenance.signedReview, getFiservSignedReviewProvenance());
  if (initiallyRequired) assert.equal(snapshot.provenance.signatureAcquisition, undefined);
  else {
    const acquired = await setupRow();
    assert.deepEqual(snapshot.provenance.signatureAcquisition, { addedAt: acquired.signatureAddedAt!.toISOString(),
      addedByUserId: context.user.id, priorSubmissionAt: original.submittedAt!.toISOString() });
  }
  // Use the existing canonical mapper, plus concrete assertions against the real
  // intake values. No alternate answer authority or signing implementation.
  const draft = getFiservDraftData(app.draftData);
  const expected = buildFiservCanonicalValues({ draft: { ...draft, owners: [{ ...draft.owners[0],
    firstName: recipient.firstName, lastName: recipient.lastName, email: recipient.email, title: recipient.signerTitle }] },
    bank: { bankName: "Synthetic Bank", accountType: "checking", routingNumber: "122105155", accountNumber: "000123456789" },
    ownerDateOfBirth: "1990-01-02", ownerSsn: "321456789", primarySignerEmail: recipient.email, pricingData: pricing.pricingData });
  assert.deepEqual(snapshot.ordinaryValues, getFiservOrdinarySigningValues(expected), "frozen canonical ordinary values");
  assert.equal(snapshot.ordinaryValues["business.legalName"], draft.business.legalName);
  assert.equal(snapshot.ordinaryValues["owner[].email"], recipient.email);
  assert.equal(snapshot.logicalFingerprint, fingerprint({ ordinaryValues: snapshot.ordinaryValues, provenance: snapshot.provenance }));
  assert.equal(snapshot.protectedMaterialFingerprint, fingerprint([
    { valueKey: "owner_0_date_of_birth", value: "1990-01-02" }, { valueKey: "owner_0_ssn", value: "321456789" },
    { valueKey: "bank_name", value: "Synthetic Bank" }, { valueKey: "bank_account_type", value: "checking" },
    { valueKey: "bank_routing_number", value: "122105155" }, { valueKey: "bank_account_number", value: "000123456789" },
  ]), "frozen protected material must match specialized intake saves");
  const protectedRows = await db.select().from(schema.applicationSigningInputSnapshotProtectedValues).where(eq(schema.applicationSigningInputSnapshotProtectedValues.snapshotId, snapshot.id));
  assert.equal(protectedRows.length, 6);
  for (const row of protectedRows) {
    const source = row.valueKey.startsWith("bank_") ? originalIdentity.bank[0]
      : originalIdentity.owners.find(owner => owner.fieldKey === (row.valueKey === "owner_0_ssn" ? "ssn" : "date_of_birth"));
    assert.ok(source); assert.equal(row.sourceRecordId, source.id); assert.deepEqual(row.sourceUpdatedAt, source.updatedAt);
    assert.equal(row.applicationId, applicationId); assert.equal(row.organizationId, organizationId);
  }
  assert.ok(storedSnapshot.signablePdfStorageKey);
  const signable = await readVerifiedSignableFiservSnapshotPdf({ storageKey: storedSnapshot.signablePdfStorageKey,
    checksumSha256: snapshot.signablePdfChecksumSha256, sizeBytes: snapshot.signablePdfSizeBytes });
  assert.ok(signable); assert.equal(sha256Hex(signable), snapshot.signablePdfChecksumSha256);
  assert.equal(signable.length, snapshot.signablePdfSizeBytes);
  await assertPreserved();
  phase("fresh consent, accepted execution and post-upload failure");
  let persistCalls = 0;
  let acceptedEvidence: typeof schema.applicationSigningCeremonies.$inferSelect | undefined;
  let finalization: Awaited<ReturnType<typeof finalizeAcceptedFiservApplicationArtifacts>> | undefined;
  let failAfterUpload = !initiallyRequired;
  let loseActivationResponse = false;
  let injectedPostUploadFailure = false;
  let injectedActivationLoss = false;
  const uploadedKeys: string[] = [];
  const execution = (acknowledgmentAccepted: boolean) => request(() => submitFiservSignedExecutionCore({
    routeToken, presentedSnapshot: { id: snapshot.id, revision: snapshot.revision },
    ceremonyInput: { typedLegalName: `${recipient.firstName} ${recipient.lastName}`, confirmedInitials: "AM", acknowledgmentAccepted },
    dependencies: {
      resolveTarget: resolveTrustedFullStandardSignedReviewTarget,
      getAccepted: target => getAcceptedFiservSignedExecutionState({ target }),
      getStrictSnapshot: resolveStrictCurrentFiservSignedExecutionSnapshot,
      persist: async ({ target, snapshot, ceremonyInput }) => {
        persistCalls++;
        const result = await persistFiservSignedExecution({ target, snapshot, input: ceremonyInput });
        [acceptedEvidence] = await db.select().from(schema.applicationSigningCeremonies).where(eq(schema.applicationSigningCeremonies.id, result.ceremonyId));
        await assertPreserved();
        return result;
      },
      notify: sendApplicationSubmittedNotification,
      finalizeAccepted: async () => {
        finalization = await finalizeAcceptedFiservApplicationArtifacts({ organizationId, applicationId,
          dependencies: {
            uploadObject: async args => {
              const result = await uploadFiservFinalArtifactAttemptObject(args);
              if (process.argv.includes("--interrupt-after-artifact-write")) {
                // Kill before returning PUT acknowledgement to finalization. Recovery
                // must discover this object without a successful artifact-object row.
                console.log(`744 intentional interruption after artifact PUT; recover ${input.statePath}`);
                process.kill(process.pid, "SIGKILL"); await new Promise(() => {});
              }
              uploadedKeys.push(result.storageKey);
              return result;
            },
            failurePoint: point => {
              if (failAfterUpload && point === "after_signed_pdf_upload") {
                injectedPostUploadFailure = true;
                throw new Error("744 injected post-upload failure");
              }
              if (loseActivationResponse && point === "after_activation_commit") {
                injectedActivationLoss = true;
                throw new Error("744 injected activation response loss");
              }
            },
          } });
      },
    },
  }));
  assert.equal((await execution(false)).ok, false, "fresh consent must be required");
  assert.equal(persistCalls, 0);
  assert.equal((await db.select().from(schema.applicationSigningCeremonies).where(eq(schema.applicationSigningCeremonies.applicationId, applicationId))).length, 0);
  assert.equal((await execution(true)).ok, true);
  assert.equal(persistCalls, 1); assert.ok(acceptedEvidence);
  const immutableEvidence = (row: typeof acceptedEvidence) => {
    assert.ok(row);
    return Object.fromEntries(Object.entries(row).filter(([key]) => key !== "status" && key !== "updatedAt"));
  };
  const acceptedBaseline = immutableEvidence(acceptedEvidence);
  assert.equal(acceptedEvidence!.evidenceSnapshot.signatureAppearanceVersion, ALLURA_SIGNATURE_APPEARANCE_VERSION);
  const assertAccepted = async () => {
    const rows = await db.select().from(schema.applicationSigningCeremonies).where(eq(schema.applicationSigningCeremonies.applicationId, applicationId));
    assert.equal(rows.length, 1); assert.deepEqual(immutableEvidence(rows[0]), acceptedBaseline, "accepted evidence changed during finalization");
    assert.deepEqual((await db.select().from(schema.applicationSigningInputSnapshots).where(eq(schema.applicationSigningInputSnapshots.id, snapshot.id)))[0], storedSnapshot);
    assert.deepEqual(await db.select().from(schema.applicationSigningInputSnapshotProtectedValues).where(eq(schema.applicationSigningInputSnapshotProtectedValues.snapshotId, snapshot.id)), protectedRows);
    const accepted = await getAcceptedFiservSignedExecutionState({ target }); assert.ok(accepted);
    assert.equal(accepted.ceremonyId, acceptedEvidence!.id); assert.equal(accepted.evidenceFingerprint, acceptedEvidence!.evidenceFingerprint);
    await assertPreserved();
  };
  assert.equal(acceptedEvidence.signingInputSnapshotId, snapshot.id); assert.equal(acceptedEvidence.signingInputSnapshotRevision, snapshot.revision);
  assert.equal(acceptedEvidence.applicationRecipientId, recipient.id); assert.equal(acceptedEvidence.publicSubmissionSessionId, sessionId);
  assert.equal(acceptedEvidence.individualPacketCompletionLinkId, linkId);
  assert.equal(acceptedEvidence.signerEmail, recipient.email); assert.equal(acceptedEvidence.signerAuthority, "owner");
  assert.equal(acceptedEvidence.disclosureVersion, FISERV_FULL_STANDARD_DISCLOSURE_VERSION);
  assert.equal(acceptedEvidence.ceremonyVersion, FISERV_FULL_STANDARD_CEREMONY_VERSION);
  assert.deepEqual(acceptedEvidence.esignConsentAcceptedAt, acceptedEvidence.completedAt);
  assert.deepEqual(acceptedEvidence.authorityAffirmedAt, acceptedEvidence.completedAt);
  assert.equal(acceptedEvidence.isSyntheticFixture, false);
  assert.equal(acceptedEvidence.evidenceSnapshot.source, "production");
  const evidence = acceptedEvidence.evidenceSnapshot.fullStandard; assert.ok(evidence);
  assert.equal(evidence.organizationId, organizationId); assert.equal(evidence.applicationId, applicationId);
  assert.equal(evidence.packetSetupId, setup.id); assert.equal(evidence.primarySignerRecipientId, recipient.id);
  assert.equal(evidence.completionLinkId, linkId); assert.equal(evidence.publicSubmissionSessionId, sessionId);
  assert.deepEqual(evidence.snapshot, { id: snapshot.id, revision: snapshot.revision, applicationSigningInputRevision: snapshot.revision,
    signablePdfChecksumSha256: snapshot.signablePdfChecksumSha256, signablePdfSizeBytes: snapshot.signablePdfSizeBytes,
    logicalFingerprint: snapshot.logicalFingerprint, protectedMaterialFingerprint: snapshot.protectedMaterialFingerprint });
  assert.deepEqual(evidence.signedReview, snapshot.provenance.signedReview);
  assert.deepEqual(evidence.signer, { name: `${recipient.firstName} ${recipient.lastName}`, email: recipient.email, title: recipient.signerTitle, authority: "owner" });
  assert.match(acceptedEvidence.evidenceFingerprint, /^[a-f0-9]{64}$/);
  if (initiallyRequired) assert.deepEqual((await sessionRow()).submittedAt, acceptedEvidence.completedAt);
  else assert.ok(acceptedEvidence.completedAt > original.submittedAt!, "signed time must not reuse unsigned submission time");
  await assertAccepted();
  if (!initiallyRequired) {
    assert.equal(injectedPostUploadFailure, true, "must reach the selected fault after an actual PUT");
    assert.equal(uploadedKeys.length, 1);
    assert.ok(finalization && !finalization.ok && finalization.code === "finalization_failed");
    assert.equal(await getFiservFinalArtifactObject(uploadedKeys[0]), null, "failed-attempt bytes must be cleaned");
    assert.equal((await db.select().from(schema.applicationFinalArtifactObjects).where(eq(schema.applicationFinalArtifactObjects.applicationId, applicationId))).length, 0);
    assert.equal(await issueFiservCompletedCopyCredential({ routeToken }), null, "failed finalization cannot issue completed copy");
    phase("retry without re-signing, committed activation response loss");
    failAfterUpload = false; loseActivationResponse = true;
    assert.deepEqual(await execution(false), { ok: true, replayed: true });
    assert.equal(persistCalls, 1, "finalization retry must not invoke signature persistence");
    assert.equal(injectedActivationLoss, true, "must reach activation commit before losing response");
    await assertAccepted();
  }
  assert.ok(finalization?.ok && finalization.status === "finalized", "finalization/reconciliation failed");
  const finalized = finalization;
  if (!initiallyRequired) assert.equal(finalized.reusedExisting, true);
  const versions = await db.select().from(schema.applicationFinalArtifactVersions).where(eq(schema.applicationFinalArtifactVersions.applicationId, applicationId));
  assert.equal(versions.length, 1); const version = versions[0];
  assert.equal(version.id, finalized.artifactVersionId); assert.equal(version.signingCeremonyId, acceptedEvidence.id);
  assert.equal(version.status, "finalized"); assert.equal(version.artifactVersion, finalized.artifactVersion);
  const authority = await resolveAcceptedFiservFinalizationAuthority({ organizationId, applicationId }); assert.ok(authority);
  assert.equal(authority.snapshot.id, snapshot.id); assert.equal(authority.snapshot.revision, snapshot.revision);
  assert.equal(authority.snapshot.logicalFingerprint, snapshot.logicalFingerprint);
  assert.equal(authority.snapshot.protectedMaterialFingerprint, snapshot.protectedMaterialFingerprint);
  assert.equal(authority.evidence.id, acceptedEvidence.id);
  assert.equal(authority.evidence.evidenceFingerprint, acceptedEvidence.evidenceFingerprint);
  assert.equal(version.finalizationFingerprint, buildAcceptedFiservFinalizationFingerprint(authority));
  assert.equal(version.applicationDataSnapshotFingerprint, buildAcceptedFiservSourceSnapshotFingerprint(authority));
  assert.equal(version.signerEvidenceFingerprint, acceptedEvidence.evidenceFingerprint);
  const appearance = signatureAppearanceProfile(acceptedEvidence.evidenceSnapshot.signatureAppearanceVersion);
  assert.equal(authority.evidence.signatureAppearanceVersion, ALLURA_SIGNATURE_APPEARANCE_VERSION);
  assert.equal(version.signatureRendererVersion, appearance.rendererVersion);
  assert.equal(version.metadataSnapshot.finalCompositionVersion, appearance.finalCompositionVersion);
  assert.equal(version.metadataSnapshot.signatureFontIdentity, appearance.fontIdentity);
  assert.equal(version.metadataSnapshot.certificateFormatVersion, appearance.certificateFormatVersion);
  const attempts = await db.select().from(schema.applicationFinalizationAttempts).where(eq(schema.applicationFinalizationAttempts.applicationId, applicationId));
  assert.equal(attempts.length, initiallyRequired ? 1 : 2);
  assert.equal(attempts.filter(row => row.status === "succeeded").length, 1);
  assert.equal(attempts.filter(row => row.status === "failed").length, initiallyRequired ? 0 : 1);
  const winner = attempts.find(row => row.status === "succeeded")!;
  phase("authoritative PDF/certificate private bytes and completed copy");
  const objects = await db.select().from(schema.applicationFinalArtifactObjects).where(eq(schema.applicationFinalArtifactObjects.artifactVersionId, version.id));
  assert.equal(objects.length, 2);
  const downloaded = new Map<string, Buffer>();
  for (const kind of ["signed_pdf", "esignature_certificate"] as const) {
    const matches = objects.filter(row => row.kind === kind); assert.equal(matches.length, 1); const object = matches[0];
    assert.equal(object.applicationId, applicationId); assert.equal(object.organizationId, organizationId); assert.equal(object.status, "stored");
    assert.equal(object.storageProvider, "vercel_blob");
    assert.equal(object.storageKey, `applications/${applicationId}/fiserv-final-artifacts/${version.id}/attempts/${winner.id}/${kind === "signed_pdf" ? "signed-fiserv-mpa" : "esignature-certificate"}.pdf`);
    assert.equal(object.checksumSha256, kind === "signed_pdf" ? version.signedPdfChecksumSha256 : version.certificateChecksumSha256);
    const blob = await getFiservFinalArtifactObject(object.storageKey); assert.ok(blob);
    assert.equal(blob.etag, object.storageVersion); assert.equal(blob.contentType, "application/pdf");
    const bytes = await readStreamToBuffer(blob.stream);
    assert.equal(bytes.length, object.sizeBytes); assert.equal(sha256Hex(bytes), object.checksumSha256);
    assert.ok(bytes.subarray(0, 8).toString().startsWith("%PDF-"));
    const download = await getFiservFinalArtifactDownload({ appContext: context, applicationId, artifactVersionId: version.id, kind });
    assert.ok(download); assert.deepEqual(download.bytes, bytes); downloaded.set(kind, bytes);
  }
  assert.notDeepEqual(downloaded.get("signed_pdf"), downloaded.get("esignature_certificate"));
  const completed = await request(() => getFiservSignedReviewPageState(routeToken));
  assert.ok(completed?.kind === "submitted"); assert.equal(completed.signedCopyStatus, "ready");
  const cookieName = getPublicSessionCookieName(slug);
  const rawSessionToken = originalCookie.split("; ").find(cookie => cookie.startsWith(`${cookieName}=`))?.slice(cookieName.length + 1);
  if (initiallyRequired) assert.ok(rawSessionToken);
  const credential = await issueFiservCompletedCopyCredential({ routeToken, ...(initiallyRequired ? { rawSessionToken } : {}) }); assert.ok(credential);
  const credentials = await db.select().from(schema.applicationCompletedCopyCredentials).where(eq(schema.applicationCompletedCopyCredentials.applicationId, applicationId));
  assert.equal(credentials.length, 1); assert.equal(credentials[0].tokenHash, hashCompletedCopyToken(credential.rawToken));
  assert.equal(credentials[0].signingCeremonyId, acceptedEvidence.id); assert.equal(credentials[0].organizationId, organizationId);
  const copy = await getFiservCompletedCopyArtifactState({ scope: { ...target, ceremonyId: acceptedEvidence.id } });
  assert.equal(copy?.readyArtifact?.artifactVersionId, version.id);
  assert.equal(copy?.readyArtifact?.signedPdfObjectId, objects.find(row => row.kind === "signed_pdf")!.id);
  for (let replay = 0; replay < 2; replay++) {
    const result = await downloadFiservCompletedCopy({ routeToken, rawToken: credential.rawToken }); assert.ok(result);
    assert.deepEqual(result.bytes, downloaded.get("signed_pdf"));
  }
  loseActivationResponse = false;
  assert.deepEqual(await execution(false), { ok: true, replayed: true }); assert.equal(persistCalls, 1);
  assert.deepEqual(await db.select().from(schema.applicationFinalizationAttempts).where(eq(schema.applicationFinalizationAttempts.applicationId, applicationId)), attempts);
  assert.deepEqual(await db.select().from(schema.applicationFinalArtifactObjects).where(eq(schema.applicationFinalArtifactObjects.artifactVersionId, version.id)), objects);
  await assertAccepted();
  console.log(JSON.stringify({ applicationId, sessionId, linkId, setupId: setup.id, recipientId: recipient.id, pricingId: pricing.id,
    snapshotId: snapshot.id, revision: snapshot.revision, ceremonyId: acceptedEvidence.id, artifactVersionId: version.id,
    artifacts: objects.map(row => ({ id: row.id, kind: row.kind, sizeBytes: row.sizeBytes, checksumSha256: row.checksumSha256 })),
    credentialId: credentials[0].id, persistCalls, privateBytesVerified: true, cleanupPending: true }));
}

runCanonicalJourney(signedJourney).catch(error => {
  // No SQL parameters, credentials, protected values or full exception dumps.
  console.error(error instanceof assert.AssertionError ? `744 assertion failed: ${error.message.split("\n")[0]}` : "744 failed; inspect the last named phase and retained recovery state.");
  process.exitCode = 1;
});
