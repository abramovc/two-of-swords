import { executeFullStandardAnswerWrite } from "@/modules/online-forms/full-standard-current-answer-write";
import { acquiredSignatureSql, priorAcquiredSubmissionSql, signedSourceSql } from "@/modules/applications/signature-acquisition-contract";
import {
  getApplicationCurrentAnswers,
  hasApplicationCurrentAnswers,
} from "@/modules/applications/fiserv-current-answers";
import "server-only";

import { randomUUID } from "node:crypto";

import { and, eq, sql } from "drizzle-orm";

import { getDb } from "@/db/client";
import {
  applicationSigningInputSnapshots,
  type PublicSubmissionSensitiveEncryptedPayload,
  type ApplicationSigningInputSnapshotProvenance,
} from "@/db/schema";
import { buildFiservCanonicalValues } from "@/modules/applications/fiserv-pdf-generation/application-draft";
import {
  getEffectiveFiservDraftData,
  getFiservDraftData,
} from "@/modules/applications/fiserv-draft";
import { getFiservApplicationFieldContractVersion } from "@/modules/applications/fiserv-field-contract-version";
import { fingerprint } from "@/modules/applications/fiserv-final-artifacts/crypto";
import { generateFiservPdfFromCanonicalValues } from "@/modules/applications/fiserv-pdf-generation/fill-fiserv-pdf";
import {
  FISERV_PDF_MAPPING_IDENTITY,
  FISERV_PDF_TEMPLATE_IDENTITY,
} from "@/modules/applications/fiserv-pdf-mapping";
import {
  getFiservDraftPathValue,
  getFiservPublicFields,
  type FiservMerchantSection,
} from "@/modules/applications/fiserv-v2-field-contract";
import { validateFiservPublicSection } from "@/modules/applications/fiserv-v2-field-validation";
import { hasValidPersistedFiservPricing } from "@/modules/applications/full-standard-completion-link-readiness";
import {
  getFullStandardSignedReviewFreezeEligibilityCtes,
  type FullStandardPublicApplicationEligibilityTarget,
} from "@/modules/online-forms/full-standard-public-application-eligibility";
import { hasRequiredFiservSignedReviewDocuments } from "@/modules/online-forms/fiserv-signed-review-readiness";
import { decryptSensitiveJsonPayload, encryptSensitiveJsonPayload } from "@/modules/online-forms/sensitive-data";

import {
  deleteSignableFiservSnapshotPdf,
  signableFiservSnapshotAttemptPdfStorageKey,
  storeSignableFiservSnapshotPdf,
  sweepSignableFiservSnapshotPdfs,
  verifySignableFiservSnapshotPdf,
} from "./storage";

export const FISERV_SIGNING_INPUT_BUILD_LEASE_MS = 2 * 60 * 1000;

/** Existing canonical-to-encrypted-key mapping, also consumed by conformance proof. */
export const FISERV_SIGNING_PROTECTED_FIELDS = {
  "owner[].dateOfBirth": "owner_0_date_of_birth",
  "owner[].ssn": "owner_0_ssn",
  "bank.name": "bank_name",
  "bank.accountType": "bank_account_type",
  "bank.routingNumber": "bank_routing_number",
  "bank.accountNumber": "bank_account_number",
} as const;
const PROTECTED_VALUE_KEYS = new Set(Object.keys(FISERV_SIGNING_PROTECTED_FIELDS));

/** The existing freeze partition, exposed for bounded consumer conformance proof. */
export function getFiservOrdinarySigningValues(
  values: Record<string, string | number | boolean | null | undefined>,
) {
  return Object.fromEntries(
    Object.entries(values).filter(([key]) => !PROTECTED_VALUE_KEYS.has(key)),
  ) as Record<string, string | number | boolean | null>;
}

const REQUIRED_PROTECTED_VALUE_KEYS = Object.values(FISERV_SIGNING_PROTECTED_FIELDS);
type SnapshotProtectedValueKey = typeof REQUIRED_PROTECTED_VALUE_KEYS[number];

export type SignedReviewResourceProvenance = {
  resourceId: string;
  displayName: string;
  legalTitle: string | null;
  version: string;
  pageCount: number;
  checksumSha256: string;
};

export type SignedReviewProvenance = {
  contractVersion: string;
  resources: SignedReviewResourceProvenance[];
};

export type FiservSigningInputSnapshotReference = {
  id: string;
  revision: number;
  status: "active";
};

type InternalFiservSigningInputSnapshot = FiservSigningInputSnapshotReference & {
  organizationId: string;
  applicationId: string;
  ordinaryValues: Record<string, string | number | boolean | null>;
  provenance: ApplicationSigningInputSnapshotProvenance;
  logicalFingerprint: string;
  protectedMaterialFingerprint: string;
  signablePdfStorageKey: string;
  signablePdfChecksumSha256: string;
  signablePdfSizeBytes: number;
  activatedAt: Date;
};

export type FiservSigningInputExecutionSnapshot = Omit<
  InternalFiservSigningInputSnapshot,
  "signablePdfStorageKey"
>;

export type FreezeFiservSigningInputResult =
  | { ok: true; snapshot: FiservSigningInputSnapshotReference; reused: boolean }
  | {
      ok: false;
      code:
        | "INCOMPLETE"
        | "STALE"
        | "BUILDING"
        | "PDF_FAILED"
        | "STORAGE_FAILED"
        | "CLEANUP_FAILED";
      message: string;
    };

export type FiservSigningInputSnapshotDb = ReturnType<typeof getDb>;

type SnapshotDependencies = {
  generatePdf: typeof generateFiservPdfFromCanonicalValues;
  storePdf: typeof storeSignableFiservSnapshotPdf;
  deletePdf: typeof deleteSignableFiservSnapshotPdf;
  sweepPdfs: typeof sweepSignableFiservSnapshotPdfs;
  verifyPdf: typeof verifySignableFiservSnapshotPdf;
  readActivationState: typeof readPersistedActivationState;
  now: () => Date;
  afterCapture?: () => void | Promise<void>;
  beforeProtectedCapture?: () => void | Promise<void>;
  afterActivationCommit?: () => void | Promise<void>;
};

export type FreezeFiservSigningInputDependencies = Partial<SnapshotDependencies>;

const DEFAULT_DEPENDENCIES: SnapshotDependencies = {
  generatePdf: generateFiservPdfFromCanonicalValues,
  storePdf: storeSignableFiservSnapshotPdf,
  deletePdf: deleteSignableFiservSnapshotPdf,
  sweepPdfs: sweepSignableFiservSnapshotPdfs,
  verifyPdf: verifySignableFiservSnapshotPdf,
  readActivationState: readPersistedActivationState,
  now: () => new Date(),
};

type CapturedInputRow = {
  signatureAddedAt: Date | string | null;
  signatureAddedByUserId: string | null;
  priorSubmissionAt: Date | string | null;
  applicationRevision: number;
  applicationDraftData: Record<string, unknown>;
  applicationUpdatedAt: Date | string;
  completionLinkUpdatedAt: Date | string;
  sessionAutosaveData: Record<string, unknown>;
  sessionFormSnapshot: Record<string, unknown>;
  sessionEmail: string;
  sessionUpdatedAt: Date | string;
  packetSetupId: string;
  packetSetupUpdatedAt: Date | string;
  primarySignerRecipientId: string;
  recipientFirstName: string;
  recipientLastName: string;
  recipientEmail: string;
  recipientTitle: string;
  recipientUpdatedAt: Date | string;
  pricingId: string;
  pricingMode: string | null;
  selectedPricingTemplateKey: string | null;
  pricingData: Record<string, unknown>;
  pricingModifiedFromTemplate: boolean;
  pricingUpdatedAt: Date | string;
  bankId: string;
  bankEncryptedPayload: PublicSubmissionSensitiveEncryptedPayload;
  bankUpdatedAt: Date | string;
  dobId: string;
  dobEncryptedPayload: PublicSubmissionSensitiveEncryptedPayload;
  dobUpdatedAt: Date | string;
  ssnId: string;
  ssnEncryptedPayload: PublicSubmissionSensitiveEncryptedPayload;
  ssnUpdatedAt: Date | string;
};

type BankPayload = {
  accountHolderName?: string;
  bankName: string;
  accountType: "checking" | "savings";
  routingNumber: string;
  accountNumber: string;
};

type OwnerPayload = { fieldKey: string; value: string };

type ClaimedSnapshot = {
  id: string;
  revision: number;
  buildToken: string;
  outcome: "claimed" | "active" | "building";
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isBankPayload(value: unknown): value is BankPayload {
  return (
    isRecord(value) &&
    typeof value.bankName === "string" &&
    (value.accountType === "checking" || value.accountType === "savings") &&
    typeof value.routingNumber === "string" &&
    typeof value.accountNumber === "string"
  );
}

function isOwnerPayload(value: unknown): value is OwnerPayload {
  return isRecord(value) && typeof value.fieldKey === "string" && typeof value.value === "string";
}

function asDate(value: Date | string) {
  return value instanceof Date ? value : new Date(value);
}

function publicFieldValues(source: unknown, section: FiservMerchantSection) {
  const contractVersion = getFiservApplicationFieldContractVersion(source);
  return Object.fromEntries(
    getFiservPublicFields(section, contractVersion).flatMap((field) => {
      if (field.compositeChildren) {
        return field.compositeChildren.map((child) => {
          const value = getFiservDraftPathValue(source, child.draftPath);
          return [child.publicFormFieldName, typeof value === "boolean" ? String(value) : typeof value === "string" ? value : ""];
        });
      }
      if (!field.publicFormFieldName) return [];
      const value = getFiservDraftPathValue(source, field.draftPath);
      return [[field.publicFormFieldName, typeof value === "boolean" ? String(value) : typeof value === "string" ? value : ""]];
    }),
  );
}

function hasCompletePublicApplication({
  autosaveData,
  sessionEmail,
  dob,
  ssn,
}: {
  autosaveData: Record<string, unknown>;
  sessionEmail: string;
  dob: string;
  ssn: string;
}) {
  if (!sessionEmail.trim()) return false;
  const draft = getFiservDraftData(autosaveData);
  const contractVersion = getFiservApplicationFieldContractVersion(draft);
  const business = publicFieldValues(draft, "business");
  const owner = {
    ...publicFieldValues(draft, "owner"),
    dateOfBirth: dob,
    ssn,
  };
  const processing = publicFieldValues(draft, "processing");
  const review = isRecord(autosaveData.review) ? autosaveData.review : {};

  return (
    Object.keys(
      validateFiservPublicSection({
        section: "business",
        values: business,
        contractVersion,
      }).fieldErrors,
    ).length === 0 &&
    Object.keys(
      validateFiservPublicSection({
        section: "owner",
        values: owner,
        contractVersion,
      }).fieldErrors,
    ).length === 0 &&
    Object.keys(
      validateFiservPublicSection({
        section: "processing",
        values: processing,
        contractVersion,
      }).fieldErrors,
    ).length === 0 &&
    review.acknowledged === true
  );
}

function pricingFingerprint(
  row: Pick<
    CapturedInputRow,
    | "pricingMode"
    | "selectedPricingTemplateKey"
    | "pricingData"
    | "pricingModifiedFromTemplate"
  >,
) {
  return fingerprint({
    pricingMode: row.pricingMode,
    selectedPricingTemplateKey: row.selectedPricingTemplateKey,
    pricingData: row.pricingData,
    modifiedFromTemplate: row.pricingModifiedFromTemplate,
  });
}

function currentTemplateProvenance() {
  return {
    id: FISERV_PDF_TEMPLATE_IDENTITY.templateId,
    version: FISERV_PDF_TEMPLATE_IDENTITY.templateVersion,
    checksumSha256: FISERV_PDF_TEMPLATE_IDENTITY.sha256,
    pageCount: FISERV_PDF_TEMPLATE_IDENTITY.pageCount,
    inventoryFingerprint: FISERV_PDF_TEMPLATE_IDENTITY.fieldInventoryFingerprint,
  };
}

function currentMappingProvenance() {
  return {
    id: FISERV_PDF_MAPPING_IDENTITY.mappingId,
    version: FISERV_PDF_MAPPING_IDENTITY.mappingVersion,
    checksumSha256: FISERV_PDF_MAPPING_IDENTITY.checksumSha256,
  };
}

function buildProvenance({
  target,
  capture,
  signedReview,
  capturedAt,
}: {
  target: FullStandardPublicApplicationEligibilityTarget;
  capture: CapturedInputRow;
  signedReview: SignedReviewProvenance;
  capturedAt: Date;
}): ApplicationSigningInputSnapshotProvenance {
  return {
    ...(capture.signatureAddedAt && capture.signatureAddedByUserId ? { signatureAcquisition: { addedAt: asDate(capture.signatureAddedAt).toISOString(), addedByUserId: capture.signatureAddedByUserId, priorSubmissionAt: capture.priorSubmissionAt ? asDate(capture.priorSubmissionAt).toISOString() : null } } : {}),
    source: "full_standard_review",
    fiservApplicationFieldContractVersion: 3,
    organizationId: target.organizationId,
    applicationId: target.applicationId,
    applicationSigningInputRevision: capture.applicationRevision,
    completionLinkId: target.completionLinkId,
    publicSubmissionSessionId: target.publicSubmissionSessionId,
    packetSetupId: capture.packetSetupId,
    primarySignerRecipientId: capture.primarySignerRecipientId,
    signingContract: {
      signatureRequired: true,
      signerIsOwner: true,
      configuredOwnerCount: 1,
    },
    pricingId: capture.pricingId,
    pricingFingerprint: pricingFingerprint(capture),
    template: currentTemplateProvenance(),
    mapping: currentMappingProvenance(),
    signedReview,
    capturedAt: capturedAt.toISOString(),
  };
}

async function captureEligibleInputs(
  db: FiservSigningInputSnapshotDb,
  target: FullStandardPublicApplicationEligibilityTarget,
) {
  const ctes = getFullStandardSignedReviewFreezeEligibilityCtes(target);
  const result = await executeFullStandardAnswerWrite<CapturedInputRow>(db, target, sql`
    with ${ctes}
    select
      setup.signature_added_at as "signatureAddedAt",
      setup.signature_added_by_user_id as "signatureAddedByUserId",
      public_session.submitted_at as "priorSubmissionAt",
      application.signing_input_revision as "applicationRevision",
      application.draft_data as "applicationDraftData",
      application.updated_at as "applicationUpdatedAt",
      completion_link.updated_at as "completionLinkUpdatedAt",
      case when ${acquiredSignatureSql()} then jsonb_set(public_session.autosave_data, '{review}', coalesce(public_session.autosave_data -> 'signedReview', '{}'::jsonb)) else public_session.autosave_data end as "sessionAutosaveData",
      public_session.form_snapshot as "sessionFormSnapshot",
      public_session.email as "sessionEmail",
      public_session.updated_at as "sessionUpdatedAt",
      setup.id as "packetSetupId",
      setup.updated_at as "packetSetupUpdatedAt",
      recipient.id as "primarySignerRecipientId",
      recipient.first_name as "recipientFirstName",
      recipient.last_name as "recipientLastName",
      recipient.email as "recipientEmail",
      recipient.signer_title as "recipientTitle",
      recipient.updated_at as "recipientUpdatedAt",
      pricing.id as "pricingId",
      pricing.pricing_mode as "pricingMode",
      pricing.selected_pricing_template_key as "selectedPricingTemplateKey",
      pricing.pricing_data as "pricingData",
      pricing.modified_from_template as "pricingModifiedFromTemplate",
      pricing.updated_at as "pricingUpdatedAt",
      bank.id as "bankId",
      bank.encrypted_payload as "bankEncryptedPayload",
      bank.updated_at as "bankUpdatedAt",
      dob.id as "dobId",
      dob.encrypted_payload as "dobEncryptedPayload",
      dob.updated_at as "dobUpdatedAt",
      ssn.id as "ssnId",
      ssn.encrypted_payload as "ssnEncryptedPayload",
      ssn.updated_at as "ssnUpdatedAt"
    from signed_review_eligible
    inner join locked_application as application
      on application.id = signed_review_eligible.application_id
    inner join locked_completion_link as completion_link
      on completion_link.id = signed_review_eligible.completion_link_id
    inner join locked_public_session as public_session
      on public_session.id = signed_review_eligible.public_submission_session_id
    inner join locked_packet_setup as setup
      on setup.id = signed_review_eligible.packet_setup_id
    inner join locked_primary_recipient as recipient
      on recipient.id = signed_review_eligible.primary_signer_recipient_id
    inner join locked_pricing as pricing
      on pricing.id = signed_review_eligible.pricing_id
    inner join locked_bank_account as bank on true
    inner join locked_owner_identity as dob on dob.field_key = 'date_of_birth'
    inner join locked_owner_identity as ssn on ssn.field_key = 'ssn'
  `);
  return result.rows[0] ?? null;
}

async function claimSnapshot({
  db,
  target,
  capture,
  buildToken,
  placeholderProvenance,
  createdByUserId,
  now,
}: {
  db: FiservSigningInputSnapshotDb;
  target: FullStandardPublicApplicationEligibilityTarget;
  capture: CapturedInputRow;
  buildToken: string;
  placeholderProvenance: ApplicationSigningInputSnapshotProvenance;
  createdByUserId: string | null;
  now: Date;
}) {
  const ctes = getFullStandardSignedReviewFreezeEligibilityCtes(target);
  const staleBefore = new Date(now.getTime() - FISERV_SIGNING_INPUT_BUILD_LEASE_MS);
  const result = await executeFullStandardAnswerWrite<ClaimedSnapshot>(db, target, sql`
    with ${ctes},
    captured_match as materialized (
      select signed_review_eligible.*
      from signed_review_eligible
      inner join locked_application as application
        on application.id = signed_review_eligible.application_id
      inner join locked_completion_link as completion_link
        on completion_link.id = signed_review_eligible.completion_link_id
      inner join locked_public_session as public_session
        on public_session.id = signed_review_eligible.public_submission_session_id
      inner join locked_packet_setup as setup
        on setup.id = signed_review_eligible.packet_setup_id
      inner join locked_primary_recipient as recipient
        on recipient.id = signed_review_eligible.primary_signer_recipient_id
      inner join locked_pricing as pricing
        on pricing.id = signed_review_eligible.pricing_id
      inner join locked_bank_account as bank on true
      inner join locked_owner_identity as dob on dob.field_key = 'date_of_birth'
      inner join locked_owner_identity as ssn on ssn.field_key = 'ssn'
      where application.signing_input_revision = ${capture.applicationRevision}
        and date_trunc('milliseconds', application.updated_at) = ${asDate(capture.applicationUpdatedAt)}
        and date_trunc('milliseconds', completion_link.updated_at) = ${asDate(capture.completionLinkUpdatedAt)}
        and date_trunc('milliseconds', public_session.updated_at) = ${asDate(capture.sessionUpdatedAt)}
        and date_trunc('milliseconds', setup.updated_at) = ${asDate(capture.packetSetupUpdatedAt)}
        and date_trunc('milliseconds', recipient.updated_at) = ${asDate(capture.recipientUpdatedAt)}
        and date_trunc('milliseconds', pricing.updated_at) = ${asDate(capture.pricingUpdatedAt)}
        and date_trunc('milliseconds', bank.updated_at) = ${asDate(capture.bankUpdatedAt)}
        and date_trunc('milliseconds', dob.updated_at) = ${asDate(capture.dobUpdatedAt)}
        and date_trunc('milliseconds', ssn.updated_at) = ${asDate(capture.ssnUpdatedAt)}
    ),
    existing as materialized (
      select snapshot.*
      from application_signing_input_snapshots as snapshot
      inner join captured_match
        on captured_match.application_id = snapshot.application_id
      where snapshot.organization_id = ${target.organizationId}
        and snapshot.revision = ${capture.applicationRevision}
      for update of snapshot
    ),
    inserted as (
      insert into application_signing_input_snapshots (
        organization_id, application_id, revision, status, build_token,
        provenance, created_by_user_id, created_at, updated_at
      )
      select
        ${target.organizationId}, ${target.applicationId}, ${capture.applicationRevision},
        'building'::application_signing_input_snapshot_status, ${buildToken},
        ${JSON.stringify(placeholderProvenance)}::jsonb, ${createdByUserId}, ${now}, ${now}
      from captured_match
      where not exists (select 1 from existing)
      on conflict (application_id, revision) do nothing
      returning id, revision, build_token
    ),
    reclaimed as (
      update application_signing_input_snapshots as snapshot
         set status = 'building'::application_signing_input_snapshot_status,
             build_token = ${buildToken},
             failure_code = null,
             failure_message = null,
             updated_at = ${now}
        from captured_match
       where snapshot.application_id = captured_match.application_id
         and snapshot.organization_id = captured_match.organization_id
         and snapshot.revision = ${capture.applicationRevision}
         and (
           snapshot.status = 'failed'
           or (snapshot.status = 'building' and snapshot.updated_at < ${staleBefore})
         )
         and not exists (select 1 from inserted)
      returning snapshot.id, snapshot.revision, snapshot.build_token
    )
    select id, revision, build_token as "buildToken", 'claimed'::text as outcome from inserted
    union all
    select id, revision, build_token as "buildToken", 'claimed'::text as outcome from reclaimed
    union all
    select id, revision, build_token as "buildToken", 'active'::text as outcome
      from existing where status = 'active'
    union all
    select id, revision, build_token as "buildToken", 'building'::text as outcome
      from existing
     where status = 'building' and updated_at >= ${staleBefore}
    limit 1
  `);
  return result.rows[0] ?? null;
}

async function resetOwnedSnapshot({
  db,
  snapshotId,
  buildToken,
  provenance,
  now,
}: {
  db: FiservSigningInputSnapshotDb;
  snapshotId: string;
  buildToken: string;
  provenance: ApplicationSigningInputSnapshotProvenance;
  now: Date;
}) {
  const result = await db.execute<{ id: string }>(sql`
    with reset_snapshot as (
      update application_signing_input_snapshots
         set ordinary_values = '{}'::jsonb,
             provenance = ${JSON.stringify(provenance)}::jsonb,
             logical_fingerprint = null,
             protected_material_fingerprint = null,
             signable_pdf_storage_key = null,
             signable_pdf_checksum_sha256 = null,
             signable_pdf_size_bytes = null,
             signable_pdf_stored_at = null,
             activated_at = null,
             invalidated_at = null,
             invalidation_reason = null,
             failure_code = null,
             failure_message = null,
             updated_at = ${now}
       where id = ${snapshotId}
         and build_token = ${buildToken}
         and status = 'building'
      returning id
    ),
    owned_token_context as materialized (
      select set_config(
        'tennickels.signing_input_build_token',
        ${buildToken},
        true
      )
      from reset_snapshot
    ),
    deleted_protected as (
      delete from application_signing_input_snapshot_protected_values as protected
      using reset_snapshot, owned_token_context
      where protected.snapshot_id = reset_snapshot.id
      returning protected.id
    )
    select id from reset_snapshot
  `);
  return result.rows.length === 1;
}

async function heartbeat(
  db: FiservSigningInputSnapshotDb,
  snapshotId: string,
  buildToken: string,
  now: Date,
) {
  const result = await db.execute<{ id: string }>(sql`
    update application_signing_input_snapshots
       set updated_at = ${now}
     where id = ${snapshotId}
       and build_token = ${buildToken}
       and status = 'building'
    returning id
  `);
  return result.rows.length === 1;
}

async function markOwnedFailure(
  db: FiservSigningInputSnapshotDb,
  snapshotId: string,
  buildToken: string,
  failureCode: string,
  now: Date,
) {
  await db.execute(sql`
    update application_signing_input_snapshots
       set status = 'failed'::application_signing_input_snapshot_status,
           failure_code = ${failureCode},
           failure_message = 'Signing-input snapshot build failed.',
           updated_at = ${now}
     where id = ${snapshotId}
       and build_token = ${buildToken}
       and status = 'building'
  `);
}

async function cleanOwnedObject(
  deletePdf: typeof deleteSignableFiservSnapshotPdf,
  storageKey: string | null,
) {
  if (!storageKey) return true;
  try {
    await deletePdf(storageKey);
    return true;
  } catch {
    return false;
  }
}

type PersistedActivationState = {
  status: string;
  buildToken: string;
  storageKey: string | null;
  checksumSha256: string | null;
  sizeBytes: number | null;
};

async function readPersistedActivationState(
  db: FiservSigningInputSnapshotDb,
  snapshotId: string,
) {
  try {
    const result = await db.execute<PersistedActivationState>(sql`
      select
        status::text,
        build_token as "buildToken",
        signable_pdf_storage_key as "storageKey",
        signable_pdf_checksum_sha256 as "checksumSha256",
        signable_pdf_size_bytes as "sizeBytes"
      from application_signing_input_snapshots
      where id = ${snapshotId}
      limit 1
    `);
    return result.rows[0] ?? null;
  } catch {
    return null;
  }
}

function safeReference(
  snapshot: Pick<InternalFiservSigningInputSnapshot, "id" | "revision" | "status">,
) {
  return { id: snapshot.id, revision: snapshot.revision, status: "active" as const };
}

function isSignedReviewProvenance(value: unknown): value is SignedReviewProvenance {
  return (
    isRecord(value) &&
    typeof value.contractVersion === "string" &&
    value.contractVersion.trim().length > 0 &&
    Array.isArray(value.resources) &&
    value.resources.every(
      (resource) =>
        isRecord(resource) &&
        typeof resource.resourceId === "string" && resource.resourceId.trim().length > 0 &&
        typeof resource.displayName === "string" && resource.displayName.trim().length > 0 &&
        (resource.legalTitle === null || typeof resource.legalTitle === "string") &&
        typeof resource.version === "string" && resource.version.trim().length > 0 &&
        typeof resource.pageCount === "number" && Number.isInteger(resource.pageCount) && resource.pageCount > 0 &&
        typeof resource.checksumSha256 === "string" && /^[a-f0-9]{64}$/i.test(resource.checksumSha256),
    )
  );
}

function sameSignedReviewProvenance(
  first: SignedReviewProvenance,
  second: SignedReviewProvenance,
) {
  return fingerprint(first) === fingerprint(second);
}

async function invalidateForIdentityChange(
  db: FiservSigningInputSnapshotDb,
  target: FullStandardPublicApplicationEligibilityTarget,
) {
  await db.execute(sql`select public.invalidate_application_signing_input_snapshots(
    ${target.applicationId}, ${target.organizationId}, 'signing_contract_identity_changed'
  )`);
}

export async function freezeFiservSigningInputs({
  target,
  signedReviewProvenance,
  expectedApplicationRevision,
  createdByUserId = null,
  db = getDb(),
  dependencies = {},
  identityRetry = false,
}: {
  target: FullStandardPublicApplicationEligibilityTarget;
  signedReviewProvenance: SignedReviewProvenance;
  expectedApplicationRevision?: number;
  createdByUserId?: string | null;
  db?: FiservSigningInputSnapshotDb;
  dependencies?: FreezeFiservSigningInputDependencies;
  identityRetry?: boolean;
}): Promise<FreezeFiservSigningInputResult> {
  if (!isSignedReviewProvenance(signedReviewProvenance)) {
    return { ok: false, code: "INCOMPLETE", message: "Signing review provenance is unavailable." };
  }
  const deps = { ...DEFAULT_DEPENDENCIES, ...dependencies };
  const capture = await captureEligibleInputs(db, target);
  if (!capture) {
    return { ok: false, code: "INCOMPLETE", message: "Reviewed Full Standard inputs are incomplete." };
  }
  if (
    expectedApplicationRevision !== undefined &&
    capture.applicationRevision !== expectedApplicationRevision
  ) {
    return {
      ok: false,
      code: "STALE",
      message: "The reviewed inputs changed after they were presented.",
    };
  }

  const bankPayload = decryptSensitiveJsonPayload(capture.bankEncryptedPayload);
  const dobPayload = decryptSensitiveJsonPayload(capture.dobEncryptedPayload);
  const ssnPayload = decryptSensitiveJsonPayload(capture.ssnEncryptedPayload);
  if (
    !isBankPayload(bankPayload) ||
    !isOwnerPayload(dobPayload) ||
    !isOwnerPayload(ssnPayload) ||
    dobPayload.fieldKey !== "date_of_birth" ||
    ssnPayload.fieldKey !== "ssn" ||
    !hasCompletePublicApplication({
      autosaveData: hasApplicationCurrentAnswers(capture.applicationDraftData) ? getApplicationCurrentAnswers(capture.applicationDraftData, capture.sessionAutosaveData) : capture.sessionAutosaveData,
      sessionEmail: capture.sessionEmail,
      dob: dobPayload.value,
      ssn: ssnPayload.value,
    }) ||
    !hasValidPersistedFiservPricing({
      pricingMode: capture.pricingMode,
      selectedPricingTemplateKey: capture.selectedPricingTemplateKey,
      pricingData: capture.pricingData,
      modifiedFromTemplate: capture.pricingModifiedFromTemplate,
    }, capture.applicationDraftData, true) ||
    !(await hasRequiredFiservSignedReviewDocuments({ target, db }))
  ) {
    return { ok: false, code: "INCOMPLETE", message: "Reviewed Full Standard inputs are incomplete." };
  }

  await deps.afterCapture?.();

  const now = deps.now();
  const provenance = buildProvenance({
    target,
    capture,
    signedReview: signedReviewProvenance,
    capturedAt: now,
  });
  const buildToken = randomUUID();
  const claim = await claimSnapshot({
    db,
    target,
    capture,
    buildToken,
    placeholderProvenance: provenance,
    createdByUserId,
    now,
  });

  if (!claim) {
    return { ok: false, code: "STALE", message: "The reviewed inputs changed before snapshot claim." };
  }
  if (claim.outcome === "building") {
    return { ok: false, code: "BUILDING", message: "A signing-input snapshot is already being built." };
  }
  if (claim.outcome === "active") {
    const [row] = await db
      .select({ checksum: applicationSigningInputSnapshots.signablePdfChecksumSha256 })
      .from(applicationSigningInputSnapshots)
      .where(eq(applicationSigningInputSnapshots.id, claim.id));
    const active = row?.checksum
      ? await resolveActiveFiservSigningInputPdfValues({
          ...target,
          snapshotId: claim.id,
          revision: claim.revision,
          checksumSha256: row.checksum,
          signedReviewProvenance,
          verifyPdf: deps.verifyPdf,
          db,
        })
      : null;
    if (active) {
      try {
        await deps.sweepPdfs({
          applicationId: target.applicationId,
          snapshotId: claim.id,
          retainStorageKeys: [active.snapshot.signablePdfStorageKey],
        });
      } catch {
        return { ok: false, code: "CLEANUP_FAILED", message: "Private snapshot cleanup is incomplete." };
      }
      return { ok: true, snapshot: safeReference(active.snapshot), reused: true };
    }
    if (identityRetry) {
      return { ok: false, code: "STALE", message: "The active signing-input snapshot is inconsistent." };
    }
    await invalidateForIdentityChange(db, target);
    return freezeFiservSigningInputs({
      target,
      signedReviewProvenance,
      expectedApplicationRevision,
      createdByUserId,
      db,
      dependencies,
      identityRetry: true,
    });
  }

  if (!(await resetOwnedSnapshot({ db, snapshotId: claim.id, buildToken, provenance, now }))) {
    return { ok: false, code: "STALE", message: "Snapshot ownership changed during capture." };
  }
  try {
    await deps.sweepPdfs({
      applicationId: target.applicationId,
      snapshotId: claim.id,
    });
  } catch {
    await markOwnedFailure(db, claim.id, buildToken, "CLEANUP_FAILED", deps.now());
    return { ok: false, code: "CLEANUP_FAILED", message: "Private snapshot cleanup is incomplete." };
  }

  const effectiveDraft = getEffectiveFiservDraftData({
    draftData: capture.applicationDraftData,
    autosaveData: capture.sessionAutosaveData,
  });
  const authoritativeSignerDraft = {
    ...effectiveDraft,
    owners: [
      {
        ...effectiveDraft.owners[0],
        firstName: capture.recipientFirstName,
        lastName: capture.recipientLastName,
        email: capture.recipientEmail,
        title: capture.recipientTitle,
      },
    ],
  };
  const canonicalValues = buildFiservCanonicalValues({
    draft: authoritativeSignerDraft,
    bank: bankPayload,
    ownerDateOfBirth: dobPayload.value,
    ownerSsn: ssnPayload.value,
    primarySignerEmail: capture.recipientEmail,
    pricingData: capture.pricingData,
  });
  const ordinaryValues = getFiservOrdinarySigningValues(canonicalValues);
  const protectedValues: Array<{
    valueKey: SnapshotProtectedValueKey;
    value: string;
    sourceRecordId: string;
    sourceUpdatedAt: Date;
  }> = [
    { valueKey: FISERV_SIGNING_PROTECTED_FIELDS["owner[].dateOfBirth"], value: dobPayload.value, sourceRecordId: capture.dobId, sourceUpdatedAt: asDate(capture.dobUpdatedAt) },
    { valueKey: FISERV_SIGNING_PROTECTED_FIELDS["owner[].ssn"], value: ssnPayload.value, sourceRecordId: capture.ssnId, sourceUpdatedAt: asDate(capture.ssnUpdatedAt) },
    { valueKey: FISERV_SIGNING_PROTECTED_FIELDS["bank.name"], value: bankPayload.bankName, sourceRecordId: capture.bankId, sourceUpdatedAt: asDate(capture.bankUpdatedAt) },
    { valueKey: FISERV_SIGNING_PROTECTED_FIELDS["bank.accountType"], value: bankPayload.accountType, sourceRecordId: capture.bankId, sourceUpdatedAt: asDate(capture.bankUpdatedAt) },
    { valueKey: FISERV_SIGNING_PROTECTED_FIELDS["bank.routingNumber"], value: bankPayload.routingNumber, sourceRecordId: capture.bankId, sourceUpdatedAt: asDate(capture.bankUpdatedAt) },
    { valueKey: FISERV_SIGNING_PROTECTED_FIELDS["bank.accountNumber"], value: bankPayload.accountNumber, sourceRecordId: capture.bankId, sourceUpdatedAt: asDate(capture.bankUpdatedAt) },
  ];
  const protectedFingerprint = fingerprint(
    protectedValues.map(({ valueKey, value }) => ({ valueKey, value })),
  );
  const logicalFingerprint = fingerprint({ ordinaryValues, provenance });
  const captured = await db.execute<{ id: string }>(sql`
    update application_signing_input_snapshots
       set ordinary_values = ${JSON.stringify(ordinaryValues)}::jsonb,
           provenance = ${JSON.stringify(provenance)}::jsonb,
           logical_fingerprint = ${logicalFingerprint},
           protected_material_fingerprint = ${protectedFingerprint},
           updated_at = ${deps.now()}
     where id = ${claim.id}
       and build_token = ${buildToken}
       and status = 'building'
       and revision = ${capture.applicationRevision}
    returning id
  `);
  if (captured.rows.length !== 1) {
    return { ok: false, code: "STALE", message: "The reviewed inputs changed during capture." };
  }
  await deps.beforeProtectedCapture?.();
  const encryptedRows = protectedValues.map((protectedValue) => {
    const encrypted = encryptSensitiveJsonPayload({ value: protectedValue.value });
    return {
      valueKey: protectedValue.valueKey,
      encryptedPayload: encrypted.encryptedPayload,
      encryptionKeyId: encrypted.encryptionKeyId,
      encryptionVersion: encrypted.encryptionVersion,
      sourceRecordId: protectedValue.sourceRecordId,
      sourceUpdatedAt: protectedValue.sourceUpdatedAt.toISOString(),
    };
  });
  const insertedProtected = await db.execute<{ count: number }>(sql`
    with owned as (
      select id, organization_id, application_id
      from application_signing_input_snapshots
      where id = ${claim.id}
        and build_token = ${buildToken}
        and status = 'building'
    ), values_to_insert as (
      select * from jsonb_to_recordset(${JSON.stringify(encryptedRows)}::jsonb) as value(
        "valueKey" application_signing_input_protected_value_key,
        "encryptedPayload" jsonb,
        "encryptionKeyId" text,
        "encryptionVersion" integer,
        "sourceRecordId" uuid,
        "sourceUpdatedAt" timestamptz
      )
    ), inserted as (
      insert into application_signing_input_snapshot_protected_values (
        organization_id, application_id, snapshot_id, value_key,
        encrypted_payload, encryption_key_id, encryption_version,
        source_record_id, source_updated_at, created_at, updated_at
      )
      select owned.organization_id, owned.application_id, owned.id,
        value."valueKey", value."encryptedPayload", value."encryptionKeyId",
        value."encryptionVersion", value."sourceRecordId", value."sourceUpdatedAt",
        clock_timestamp(), clock_timestamp()
      from owned cross join values_to_insert as value
      on conflict (snapshot_id, value_key) do nothing
      returning id
    )
    select count(*)::integer as count from inserted
  `);
  if (insertedProtected.rows[0]?.count !== REQUIRED_PROTECTED_VALUE_KEYS.length) {
    await markOwnedFailure(db, claim.id, buildToken, "PROTECTED_CAPTURE_FAILED", deps.now());
    return { ok: false, code: "STALE", message: "Protected signing inputs could not be captured." };
  }

  if (!(await heartbeat(db, claim.id, buildToken, deps.now()))) {
    return { ok: false, code: "STALE", message: "Snapshot ownership changed before PDF generation." };
  }
  let pdf: Awaited<ReturnType<typeof generateFiservPdfFromCanonicalValues>>;
  try {
    pdf = await deps.generatePdf({
      templateId: FISERV_PDF_TEMPLATE_IDENTITY.templateId,
      templateVersion: FISERV_PDF_TEMPLATE_IDENTITY.templateVersion,
      scenarioId: claim.id,
      generationMode: "application_draft",
      valuesByCanonicalKey: canonicalValues,
    });
  } catch {
    await markOwnedFailure(db, claim.id, buildToken, "PDF_FAILED", deps.now());
    return { ok: false, code: "PDF_FAILED", message: "The frozen signable PDF could not be generated." };
  }
  if (!pdf.pdfBytes || !pdf.report.success) {
    await markOwnedFailure(db, claim.id, buildToken, "PDF_FAILED", deps.now());
    return { ok: false, code: "PDF_FAILED", message: "The frozen signable PDF could not be generated." };
  }
  if (
    !(await heartbeat(db, claim.id, buildToken, deps.now())) ||
    !(await heartbeat(db, claim.id, buildToken, deps.now()))
  ) {
    return { ok: false, code: "STALE", message: "Snapshot ownership changed before private storage." };
  }

  let storageKey: string | null = signableFiservSnapshotAttemptPdfStorageKey({
    applicationId: target.applicationId,
    snapshotId: claim.id,
    buildToken,
  });
  let artifact: Awaited<ReturnType<typeof storeSignableFiservSnapshotPdf>>;
  try {
    artifact = await deps.storePdf({
      applicationId: target.applicationId,
      snapshotId: claim.id,
      buildToken,
      bytes: Buffer.from(pdf.pdfBytes),
    });
    storageKey = artifact.storageKey;
  } catch {
    const cleaned = await cleanOwnedObject(deps.deletePdf, storageKey);
    await markOwnedFailure(db, claim.id, buildToken, cleaned ? "STORAGE_FAILED" : "CLEANUP_FAILED", deps.now());
    return cleaned
      ? { ok: false, code: "STORAGE_FAILED", message: "The frozen signable PDF could not be stored." }
      : { ok: false, code: "CLEANUP_FAILED", message: "Private snapshot cleanup is incomplete." };
  }
  if (!(await heartbeat(db, claim.id, buildToken, deps.now()))) {
    const cleaned = await cleanOwnedObject(deps.deletePdf, storageKey);
    return cleaned
      ? { ok: false, code: "STALE", message: "Snapshot ownership changed after private storage." }
      : { ok: false, code: "CLEANUP_FAILED", message: "Private snapshot cleanup is incomplete." };
  }
  if (!(await heartbeat(db, claim.id, buildToken, deps.now()))) {
    const cleaned = await cleanOwnedObject(deps.deletePdf, storageKey);
    return cleaned
      ? { ok: false, code: "STALE", message: "Snapshot ownership changed before activation." }
      : { ok: false, code: "CLEANUP_FAILED", message: "Private snapshot cleanup is incomplete." };
  }

  let activated = false;
  try {
    const activationResult = await executeFullStandardAnswerWrite<{ id: string }>(db, target, sql`
      update application_signing_input_snapshots
         set status = 'active'::application_signing_input_snapshot_status,
             signable_pdf_storage_key = ${artifact.storageKey},
             signable_pdf_checksum_sha256 = ${artifact.checksumSha256},
             signable_pdf_size_bytes = ${artifact.sizeBytes},
             signable_pdf_stored_at = ${deps.now()},
             activated_at = ${deps.now()},
             updated_at = ${deps.now()}
       where id = ${claim.id}
         and build_token = ${buildToken}
         and status = 'building'
         and revision = ${capture.applicationRevision}
      returning id
    `);
    activated = activationResult.rows.length === 1;
    if (activated) await deps.afterActivationCommit?.();
  } catch {
    const persisted = await deps.readActivationState(db, claim.id);
    activated = Boolean(
      persisted &&
        persisted.status === "active" &&
        persisted.buildToken === buildToken &&
        persisted.storageKey === artifact.storageKey &&
        persisted.checksumSha256 === artifact.checksumSha256 &&
        persisted.sizeBytes === artifact.sizeBytes,
    );
    if (!activated) {
      const attemptStillOwnsObject =
        persisted !== null &&
        persisted.status !== "active" &&
        persisted.buildToken === buildToken;
      if (!attemptStillOwnsObject) {
        return {
          ok: false,
          code: "STALE",
          message: "Snapshot activation outcome is unresolved; the attempt remains recoverable.",
        };
      }
    }
  }
  if (!activated) {
    const persisted = await deps.readActivationState(db, claim.id);
    const attemptStillOwnsObject =
      persisted !== null &&
      persisted.status !== "active" &&
      persisted.buildToken === buildToken;
    if (!attemptStillOwnsObject) {
      return {
        ok: false,
        code: "STALE",
        message: "Snapshot activation outcome is unresolved; the attempt remains recoverable.",
      };
    }
    const cleaned = await cleanOwnedObject(deps.deletePdf, storageKey);
    await markOwnedFailure(db, claim.id, buildToken, cleaned ? "STALE" : "CLEANUP_FAILED", deps.now());
    return cleaned
      ? { ok: false, code: "STALE", message: "The reviewed inputs changed before activation." }
      : { ok: false, code: "CLEANUP_FAILED", message: "Private snapshot cleanup is incomplete." };
  }

  return {
    ok: true,
    snapshot: { id: claim.id, revision: claim.revision, status: "active" },
    reused: false,
  };
}

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FINGERPRINT_PATTERN = /^[0-9a-f]{64}$/i;

function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_PATTERN.test(value);
}

function isCanonicalTimestamp(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) && new Date(timestamp).toISOString() === value;
}

export function isCurrentFiservSigningInputSnapshotProvenance(
  value: unknown,
): value is ApplicationSigningInputSnapshotProvenance {
  // Actual 0031 rows do not contain the source-link, signer, mapping, or signed-
  // Review envelope below. They are intentionally incompatible: resolution
  // fails closed and Production preflight must halt while any remain active.
  if (
    !isRecord(value) ||
    !isRecord(value.signingContract) ||
    !isRecord(value.template) ||
    !isRecord(value.mapping) ||
    !isRecord(value.signedReview)
  ) return false;
  return (
    (value.signatureAcquisition === undefined || (
      isRecord(value.signatureAcquisition) &&
      isCanonicalTimestamp(value.signatureAcquisition.addedAt) &&
      isUuid(value.signatureAcquisition.addedByUserId) &&
      (value.signatureAcquisition.priorSubmissionAt === null ||
        isCanonicalTimestamp(value.signatureAcquisition.priorSubmissionAt))
    )) &&
    value.source === "full_standard_review" &&
    value.fiservApplicationFieldContractVersion === 3 &&
    isUuid(value.organizationId) &&
    isUuid(value.applicationId) &&
    Number.isInteger(value.applicationSigningInputRevision) &&
    isUuid(value.completionLinkId) &&
    isUuid(value.publicSubmissionSessionId) &&
    isUuid(value.packetSetupId) &&
    isUuid(value.primarySignerRecipientId) &&
    value.signingContract.signatureRequired === true &&
    value.signingContract.signerIsOwner === true &&
    value.signingContract.configuredOwnerCount === 1 &&
    isUuid(value.pricingId) &&
    typeof value.pricingFingerprint === "string" &&
    FINGERPRINT_PATTERN.test(value.pricingFingerprint) &&
    typeof value.template.id === "string" &&
    typeof value.template.version === "string" &&
    typeof value.template.checksumSha256 === "string" &&
    typeof value.template.pageCount === "number" &&
    typeof value.template.inventoryFingerprint === "string" &&
    typeof value.mapping.id === "string" &&
    typeof value.mapping.version === "string" &&
    typeof value.mapping.checksumSha256 === "string" &&
    isCanonicalTimestamp(value.capturedAt) &&
    isSignedReviewProvenance(value.signedReview)
  );
}

type ProvenanceCompatibilityRow = {
  id: string;
  organizationId: string;
  applicationId: string;
  revision: number;
  status: string;
  provenance: unknown;
  currentApplicationRevision: number | null;
  currentApplicationDraftData: Record<string, unknown> | null;
  currentPacketSetupId: string | null;
  currentPacketPackage: string | null;
  currentPrimarySignerRecipientId: string | null;
  currentSignatureRequired: boolean | null;
  currentSignerIsOwner: boolean | null;
  currentConfiguredOwnerCount: number | null;
  currentPricingId: string | null;
  currentPricingMode: string | null;
  currentSelectedPricingTemplateKey: string | null;
  currentPricingData: Record<string, unknown> | null;
  currentPricingModifiedFromTemplate: boolean | null;
  applicationMatches: boolean;
  completionLinkMatches: boolean;
  publicSessionMatches: boolean;
  primarySignerMatches: boolean;
};

type ResolverRow = ProvenanceCompatibilityRow & {
  ordinaryValues: Record<string, string | number | boolean | null>;
  logicalFingerprint: string | null;
  protectedMaterialFingerprint: string | null;
  signablePdfStorageKey: string | null;
  signablePdfChecksumSha256: string | null;
  signablePdfSizeBytes: number | null;
  activatedAt: Date | string | null;
  protectedRows: Array<{
    valueKey: SnapshotProtectedValueKey;
    encryptedPayload: PublicSubmissionSensitiveEncryptedPayload;
  }>;
};

function provenanceCompatibilityColumnsSql() {
  return sql`
    snapshot.id,
    snapshot.organization_id as "organizationId",
    snapshot.application_id as "applicationId",
    snapshot.revision,
    snapshot.status::text,
    snapshot.provenance,
    application.signing_input_revision as "currentApplicationRevision",
    application.draft_data as "currentApplicationDraftData",
    setup.id as "currentPacketSetupId",
    setup.packet_package as "currentPacketPackage",
    setup.primary_signer_recipient_id as "currentPrimarySignerRecipientId",
    setup.signature_required as "currentSignatureRequired",
    setup.signer_is_owner as "currentSignerIsOwner",
    setup.configured_owner_count as "currentConfiguredOwnerCount",
    pricing.id as "currentPricingId",
    pricing.pricing_mode as "currentPricingMode",
    pricing.selected_pricing_template_key as "currentSelectedPricingTemplateKey",
    pricing.pricing_data as "currentPricingData",
    pricing.modified_from_template as "currentPricingModifiedFromTemplate",
    (
      application.status = 'in_progress'
      and application.archived_at is null
      and application.processor_target = 'fiserv'
    ) as "applicationMatches",
    exists (
      select 1 from individual_packet_completion_links as link
      where link.id::text = snapshot.provenance ->> 'completionLinkId'
        and link.application_id = application.id
        and link.organization_id = application.organization_id
        and link.status = 'active'
        and link.revoked_at is null
        and (link.token_expires_at is null or link.token_expires_at > clock_timestamp())
        and link.setup_snapshot ->> 'sourceType' = 'individual_packet'
        and link.setup_snapshot ->> 'packetPackage' = 'fiserv'
        and ${signedSourceSql(sql`link`)}
        and link.setup_snapshot -> 'sourceMetadata' ->> 'mode' = 'individual_packet'
        and (link.setup_snapshot -> 'signatureRequired' = 'true'::jsonb or ${acquiredSignatureSql()})
        and coalesce(
          link.setup_snapshot -> 'fiservApplicationFieldContractVersion',
          'null'::jsonb
        ) = coalesce(
          application.draft_data -> 'fiservApplicationFieldContractVersion',
          'null'::jsonb
        )
    ) as "completionLinkMatches",
    exists (
      select 1 from public_submission_sessions as session
      where session.id::text = snapshot.provenance ->> 'publicSubmissionSessionId'
        and session.individual_packet_completion_link_id::text = snapshot.provenance ->> 'completionLinkId'
        and session.organization_id = application.organization_id
        and session.source_type = 'individual_packet'
        and ((session.converted_application_id is null and session.status = 'in_progress' and session.submitted_at is null) or ${priorAcquiredSubmissionSql(sql`application`, sql`setup`, sql`session`)})
        and session.revoked_at is null
        and (session.token_expires_at is null or session.token_expires_at > clock_timestamp())
        and (case when ${acquiredSignatureSql()} then session.autosave_data -> 'signedReview' else session.autosave_data -> 'review' end) ->> 'acknowledged' = 'true'
        and coalesce(
          session.form_snapshot -> 'fiservApplicationFieldContractVersion',
          'null'::jsonb
        ) = coalesce(
          application.draft_data -> 'fiservApplicationFieldContractVersion',
          'null'::jsonb
        )
        and coalesce(
          session.autosave_data -> 'fiservApplicationFieldContractVersion',
          'null'::jsonb
        ) = coalesce(
          application.draft_data -> 'fiservApplicationFieldContractVersion',
          'null'::jsonb
        )
    ) as "publicSessionMatches",
    exists (
      select 1 from application_recipients as recipient
      where recipient.id = setup.primary_signer_recipient_id
        and recipient.application_id = application.id
        and recipient.organization_id = application.organization_id
        and nullif(trim(recipient.first_name), '') is not null
        and nullif(trim(recipient.last_name), '') is not null
        and nullif(trim(recipient.email), '') is not null
        and nullif(trim(recipient.signer_title), '') is not null
    ) as "primarySignerMatches"
  `;
}

function provenanceCompatibilityFromSql() {
  return sql`
    from application_signing_input_snapshots as snapshot
    left join applications as application
      on application.id = snapshot.application_id
     and application.organization_id = snapshot.organization_id
    left join application_packet_setups as setup
      on setup.application_id = application.id
     and setup.organization_id = application.organization_id
    left join application_pricing as pricing
      on pricing.application_id = application.id
     and pricing.organization_id = application.organization_id
  `;
}

function hasCurrentProvenanceBinding({
  row,
  target,
  signedReviewProvenance,
}: {
  row: ProvenanceCompatibilityRow;
  target: FullStandardPublicApplicationEligibilityTarget;
  signedReviewProvenance?: SignedReviewProvenance;
}) {
  if (!isCurrentFiservSigningInputSnapshotProvenance(row.provenance)) return false;

  let currentFieldContractVersion: "legacy" | 2 | 3;
  try {
    currentFieldContractVersion = getFiservApplicationFieldContractVersion(
      row.currentApplicationDraftData,
    );
  } catch {
    return false;
  }

  return (
    row.currentApplicationRevision === row.revision &&
    currentFieldContractVersion === 3 &&
    row.provenance.fiservApplicationFieldContractVersion === 3 &&
    row.provenance.organizationId === target.organizationId &&
    row.provenance.applicationId === target.applicationId &&
    row.provenance.completionLinkId === target.completionLinkId &&
    row.provenance.publicSubmissionSessionId === target.publicSubmissionSessionId &&
    row.provenance.applicationSigningInputRevision === row.revision &&
    row.provenance.packetSetupId === row.currentPacketSetupId &&
    row.currentPacketPackage === "fiserv" &&
    row.provenance.primarySignerRecipientId === row.currentPrimarySignerRecipientId &&
    row.currentSignatureRequired === row.provenance.signingContract.signatureRequired &&
    row.currentSignerIsOwner === row.provenance.signingContract.signerIsOwner &&
    row.currentConfiguredOwnerCount === row.provenance.signingContract.configuredOwnerCount &&
    row.provenance.pricingId === row.currentPricingId &&
    isRecord(row.currentPricingData) &&
    row.currentPricingData.pricingContract === "fiserv_v3" &&
    row.applicationMatches &&
    row.completionLinkMatches &&
    row.publicSessionMatches &&
    row.primarySignerMatches &&
    row.provenance.template.id === FISERV_PDF_TEMPLATE_IDENTITY.templateId &&
    row.provenance.template.version === FISERV_PDF_TEMPLATE_IDENTITY.templateVersion &&
    row.provenance.template.checksumSha256 === FISERV_PDF_TEMPLATE_IDENTITY.sha256 &&
    row.provenance.template.pageCount === FISERV_PDF_TEMPLATE_IDENTITY.pageCount &&
    row.provenance.template.inventoryFingerprint === FISERV_PDF_TEMPLATE_IDENTITY.fieldInventoryFingerprint &&
    row.provenance.mapping.id === FISERV_PDF_MAPPING_IDENTITY.mappingId &&
    row.provenance.mapping.version === FISERV_PDF_MAPPING_IDENTITY.mappingVersion &&
    row.provenance.mapping.checksumSha256 === FISERV_PDF_MAPPING_IDENTITY.checksumSha256 &&
    (!signedReviewProvenance ||
      sameSignedReviewProvenance(row.provenance.signedReview, signedReviewProvenance)) &&
    row.currentPricingData !== null &&
    row.provenance.pricingFingerprint === pricingFingerprint({
      pricingMode: row.currentPricingMode,
      selectedPricingTemplateKey: row.currentSelectedPricingTemplateKey,
      pricingData: row.currentPricingData,
      pricingModifiedFromTemplate: row.currentPricingModifiedFromTemplate ?? false,
    })
  );
}

export async function getActiveFiservSigningInputProvenanceCompatibilityCounts({
  applicationIds,
  db = getDb(),
}: {
  applicationIds?: readonly string[];
  db?: FiservSigningInputSnapshotDb;
} = {}) {
  if (applicationIds?.length === 0) {
    return { activeCount: 0, incompatibleCount: 0 };
  }

  const applicationScope = applicationIds
    ? sql`and snapshot.application_id in (${sql.join(
        applicationIds.map((applicationId) => sql`${applicationId}`),
        sql`, `,
      )})`
    : sql``;
  const result = await db.execute<ProvenanceCompatibilityRow>(sql`
    select ${provenanceCompatibilityColumnsSql()}
    ${provenanceCompatibilityFromSql()}
    where snapshot.status = 'active'
    ${applicationScope}
  `);
  const incompatibleCount = result.rows.filter((row) => {
    if (!isCurrentFiservSigningInputSnapshotProvenance(row.provenance)) return true;
    return !hasCurrentProvenanceBinding({
      row,
      target: {
        organizationId: row.organizationId,
        applicationId: row.applicationId,
        completionLinkId: row.provenance.completionLinkId,
        publicSubmissionSessionId: row.provenance.publicSubmissionSessionId,
      },
    });
  }).length;

  return {
    activeCount: result.rows.length,
    incompatibleCount,
  };
}

async function resolverBindingStillCurrent({
  db,
  target,
  snapshotId,
  revision,
  storageKey,
  checksumSha256,
  sizeBytes,
  provenance,
}: {
  db: FiservSigningInputSnapshotDb;
  target: FullStandardPublicApplicationEligibilityTarget;
  snapshotId: string;
  revision: number;
  storageKey: string;
  checksumSha256: string;
  sizeBytes: number;
  provenance: ApplicationSigningInputSnapshotProvenance;
}) {
  const result = await db.execute<{ current: boolean }>(sql`
    select exists (
      select 1
      from application_signing_input_snapshots as snapshot
      inner join applications as application
        on application.id = snapshot.application_id
       and application.organization_id = snapshot.organization_id
      inner join individual_packet_completion_links as completion_link
        on completion_link.id = ${target.completionLinkId}
       and completion_link.application_id = application.id
       and completion_link.organization_id = application.organization_id
      inner join public_submission_sessions as public_session
        on public_session.id = ${target.publicSubmissionSessionId}
       and public_session.individual_packet_completion_link_id = completion_link.id
       and public_session.organization_id = application.organization_id
      inner join application_packet_setups as setup
        on setup.id = ${provenance.packetSetupId}
       and setup.application_id = application.id
       and setup.organization_id = application.organization_id
      where snapshot.id = ${snapshotId}
        and snapshot.organization_id = ${target.organizationId}
        and snapshot.application_id = ${target.applicationId}
        and snapshot.revision = ${revision}
        and snapshot.status = 'active'
        and snapshot.signable_pdf_storage_key = ${storageKey}
        and snapshot.signable_pdf_checksum_sha256 = ${checksumSha256}
        and snapshot.signable_pdf_size_bytes = ${sizeBytes}
        and application.signing_input_revision = snapshot.revision
        and application.status = 'in_progress'
        and application.archived_at is null
        and application.processor_target = 'fiserv'
        and application.draft_data -> 'fiservApplicationFieldContractVersion' = '3'::jsonb
        and completion_link.status = 'active'
        and completion_link.revoked_at is null
        and (
          completion_link.token_expires_at is null
          or completion_link.token_expires_at > clock_timestamp()
        )
        and completion_link.setup_snapshot ->> 'sourceType' = 'individual_packet'
        and completion_link.setup_snapshot ->> 'packetPackage' = 'fiserv'
        and ${signedSourceSql(sql`completion_link`)}
        and completion_link.setup_snapshot -> 'sourceMetadata' ->> 'mode' = 'individual_packet'
        and (completion_link.setup_snapshot -> 'signatureRequired' = 'true'::jsonb or ${acquiredSignatureSql()})
        and completion_link.setup_snapshot -> 'fiservApplicationFieldContractVersion' = '3'::jsonb
        and public_session.source_type = 'individual_packet'
        and ((public_session.converted_application_id is null and public_session.status = 'in_progress' and public_session.submitted_at is null) or ${priorAcquiredSubmissionSql(sql`application`, sql`setup`, sql`public_session`)})
        and public_session.revoked_at is null
        and (
          public_session.token_expires_at is null
          or public_session.token_expires_at > clock_timestamp()
        )
        and (case when ${acquiredSignatureSql()} then public_session.autosave_data -> 'signedReview' else public_session.autosave_data -> 'review' end) ->> 'acknowledged' = 'true'
        and public_session.form_snapshot -> 'fiservApplicationFieldContractVersion' = '3'::jsonb
        and public_session.autosave_data -> 'fiservApplicationFieldContractVersion' = '3'::jsonb
        and setup.packet_package = 'fiserv'
        and setup.signature_required is true
        and setup.signer_is_owner is true
        and setup.configured_owner_count = 1
        and setup.primary_signer_recipient_id = ${provenance.primarySignerRecipientId}
        and exists (
          select 1
          from application_recipients as recipient
          where recipient.id = setup.primary_signer_recipient_id
            and recipient.application_id = application.id
            and recipient.organization_id = application.organization_id
            and nullif(trim(recipient.first_name), '') is not null
            and nullif(trim(recipient.last_name), '') is not null
            and nullif(trim(recipient.email), '') is not null
            and nullif(trim(recipient.signer_title), '') is not null
        )
        and exists (
          select 1
          from application_pricing as pricing
          where pricing.application_id = application.id
            and pricing.organization_id = application.organization_id
            and pricing.id is not distinct from ${provenance.pricingId}
            and pricing.pricing_data ->> 'pricingContract' = 'fiserv_v3'
        )
    ) as current
  `);
  return result.rows[0]?.current === true;
}

export async function resolveActiveFiservSigningInputPdfValues({
  organizationId,
  applicationId,
  completionLinkId,
  publicSubmissionSessionId,
  snapshotId,
  revision,
  checksumSha256,
  signedReviewProvenance,
  verifyPdf = verifySignableFiservSnapshotPdf,
  db = getDb(),
}: FullStandardPublicApplicationEligibilityTarget & {
  snapshotId: string;
  revision: number;
  checksumSha256: string;
  signedReviewProvenance?: SignedReviewProvenance;
  verifyPdf?: typeof verifySignableFiservSnapshotPdf;
  db?: FiservSigningInputSnapshotDb;
}) {
  const result = await db.execute<ResolverRow>(sql`
    select
      ${provenanceCompatibilityColumnsSql()},
      snapshot.ordinary_values as "ordinaryValues",
      snapshot.logical_fingerprint as "logicalFingerprint",
      snapshot.protected_material_fingerprint as "protectedMaterialFingerprint",
      snapshot.signable_pdf_storage_key as "signablePdfStorageKey",
      snapshot.signable_pdf_checksum_sha256 as "signablePdfChecksumSha256",
      snapshot.signable_pdf_size_bytes as "signablePdfSizeBytes",
      snapshot.activated_at as "activatedAt",
      coalesce((
        select jsonb_agg(jsonb_build_object(
          'valueKey', protected.value_key,
          'encryptedPayload', protected.encrypted_payload
        ) order by protected.value_key)
        from application_signing_input_snapshot_protected_values as protected
        where protected.snapshot_id = snapshot.id
          and protected.application_id = snapshot.application_id
          and protected.organization_id = snapshot.organization_id
      ), '[]'::jsonb) as "protectedRows"
    ${provenanceCompatibilityFromSql()}
    where snapshot.id = ${snapshotId}
      and snapshot.organization_id = ${organizationId}
      and snapshot.application_id = ${applicationId}
      and snapshot.revision = ${revision}
      and snapshot.status = 'active'
      and snapshot.signable_pdf_checksum_sha256 = ${checksumSha256}
    limit 1
  `);
  const row = result.rows[0];
  if (
    !row ||
    !isCurrentFiservSigningInputSnapshotProvenance(row.provenance) ||
    !hasCurrentProvenanceBinding({
      row,
      target: {
        organizationId,
        applicationId,
        completionLinkId,
        publicSubmissionSessionId,
      },
      signedReviewProvenance,
    }) ||
    fingerprint({ ordinaryValues: row.ordinaryValues, provenance: row.provenance }) !== row.logicalFingerprint ||
    !row.signablePdfStorageKey ||
    !row.signablePdfChecksumSha256 ||
    row.signablePdfSizeBytes === null ||
    !row.activatedAt ||
    !Array.isArray(row.protectedRows) ||
    row.protectedRows.length !== REQUIRED_PROTECTED_VALUE_KEYS.length
  ) {
    return null;
  }
  const protectedValues = new Map<SnapshotProtectedValueKey, string>();
  try {
    for (const protectedRow of row.protectedRows) {
      if (protectedValues.has(protectedRow.valueKey)) return null;
      const decrypted = decryptSensitiveJsonPayload<{ value: string }>(protectedRow.encryptedPayload);
      if (!decrypted || typeof decrypted.value !== "string" || !decrypted.value) return null;
      protectedValues.set(protectedRow.valueKey, decrypted.value);
    }
  } catch {
    return null;
  }
  if (REQUIRED_PROTECTED_VALUE_KEYS.some((key) => !protectedValues.has(key))) return null;
  const protectedFingerprint = fingerprint(
    REQUIRED_PROTECTED_VALUE_KEYS.map((valueKey) => ({
      valueKey,
      value: protectedValues.get(valueKey)!,
    })),
  );
  if (protectedFingerprint !== row.protectedMaterialFingerprint) return null;
  if (
    !(await verifyPdf({
      storageKey: row.signablePdfStorageKey,
      checksumSha256: row.signablePdfChecksumSha256,
      sizeBytes: row.signablePdfSizeBytes,
    }))
  ) return null;
  if (
    !(await resolverBindingStillCurrent({
      db,
      target: {
        organizationId,
        applicationId,
        completionLinkId,
        publicSubmissionSessionId,
      },
      snapshotId: row.id,
      revision: row.revision,
      storageKey: row.signablePdfStorageKey,
      checksumSha256: row.signablePdfChecksumSha256,
      sizeBytes: row.signablePdfSizeBytes,
      provenance: row.provenance,
    }))
  ) return null;

  const snapshot: InternalFiservSigningInputSnapshot = {
    id: row.id,
    organizationId: row.organizationId,
    applicationId: row.applicationId,
    revision: row.revision,
    status: "active",
    ordinaryValues: row.ordinaryValues,
    provenance: row.provenance,
    logicalFingerprint: row.logicalFingerprint!,
    protectedMaterialFingerprint: row.protectedMaterialFingerprint!,
    signablePdfStorageKey: row.signablePdfStorageKey,
    signablePdfChecksumSha256: row.signablePdfChecksumSha256,
    signablePdfSizeBytes: row.signablePdfSizeBytes,
    activatedAt: asDate(row.activatedAt),
  };
  return {
    snapshot,
    valuesByCanonicalKey: {
      ...row.ordinaryValues,
      "owner[].dateOfBirth": protectedValues.get("owner_0_date_of_birth")!,
      "owner[].ssn": protectedValues.get("owner_0_ssn")!,
      "bank.routingNumber": protectedValues.get("bank_routing_number")!,
      "bank.accountNumber": protectedValues.get("bank_account_number")!,
    },
  };
}

export async function getActiveFiservSigningInputSnapshot({
  organizationId,
  applicationId,
  completionLinkId,
  publicSubmissionSessionId,
  signedReviewProvenance,
  verifyPdf = verifySignableFiservSnapshotPdf,
  db = getDb(),
}: FullStandardPublicApplicationEligibilityTarget & {
  signedReviewProvenance?: SignedReviewProvenance;
  verifyPdf?: typeof verifySignableFiservSnapshotPdf;
  db?: FiservSigningInputSnapshotDb;
}) {
  const executionSnapshot =
    await resolveActiveFiservSigningInputExecutionSnapshot({
      organizationId,
      applicationId,
      completionLinkId,
      publicSubmissionSessionId,
      signedReviewProvenance,
      verifyPdf,
      db,
    });

  return executionSnapshot ? safeReference(executionSnapshot) : null;
}

export async function resolveActiveFiservSigningInputExecutionSnapshot({
  organizationId,
  applicationId,
  completionLinkId,
  publicSubmissionSessionId,
  signedReviewProvenance,
  verifyPdf = verifySignableFiservSnapshotPdf,
  db = getDb(),
}: FullStandardPublicApplicationEligibilityTarget & {
  signedReviewProvenance?: SignedReviewProvenance;
  verifyPdf?: typeof verifySignableFiservSnapshotPdf;
  db?: FiservSigningInputSnapshotDb;
}): Promise<FiservSigningInputExecutionSnapshot | null> {
  const [row] = await db
    .select({
      id: applicationSigningInputSnapshots.id,
      revision: applicationSigningInputSnapshots.revision,
      checksum: applicationSigningInputSnapshots.signablePdfChecksumSha256,
    })
    .from(applicationSigningInputSnapshots)
    .where(
      and(
        eq(applicationSigningInputSnapshots.organizationId, organizationId),
        eq(applicationSigningInputSnapshots.applicationId, applicationId),
        eq(applicationSigningInputSnapshots.status, "active"),
      ),
    );
  if (!row?.checksum) return null;
  const resolved = await resolveActiveFiservSigningInputPdfValues({
    organizationId,
    applicationId,
    completionLinkId,
    publicSubmissionSessionId,
    snapshotId: row.id,
    revision: row.revision,
    checksumSha256: row.checksum,
    signedReviewProvenance,
    verifyPdf,
    db,
  });

  if (!resolved) return null;

  return {
    id: resolved.snapshot.id,
    revision: resolved.snapshot.revision,
    status: resolved.snapshot.status,
    organizationId: resolved.snapshot.organizationId,
    applicationId: resolved.snapshot.applicationId,
    ordinaryValues: resolved.snapshot.ordinaryValues,
    provenance: resolved.snapshot.provenance,
    logicalFingerprint: resolved.snapshot.logicalFingerprint,
    protectedMaterialFingerprint:
      resolved.snapshot.protectedMaterialFingerprint,
    signablePdfChecksumSha256: resolved.snapshot.signablePdfChecksumSha256,
    signablePdfSizeBytes: resolved.snapshot.signablePdfSizeBytes,
    activatedAt: resolved.snapshot.activatedAt,
  };
}
