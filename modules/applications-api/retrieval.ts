import "server-only";
import type { PoolClient } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-serverless";
import type { PartnerTarget } from "@/modules/partner-access/authority";
import type { PartnerMachineActor } from "@/modules/partner-access/machine-auth";
import { FISERV_V3_FIELD_DEFINITIONS, getFiservDraftPathValue } from "@/modules/applications/fiserv-v2-field-contract";
import { getFiservApplicationFieldContractVersion } from "@/modules/applications/fiserv-field-contract-version";
import { resolveAuthoritativeProtectedSession } from "@/modules/applications/sensitive-data-reveal";
import { decodePublicSubmissionOwnerIdentityRow, isPublicSubmissionOwnerIdentityMaskedSummary } from "@/modules/online-forms/owner-identity-records";
import { decodePublicSubmissionBankAccountRow } from "@/modules/online-forms/bank-account-records";
import { getPartnerSignedArtifactEvidence, type FiservCompletedCopyScope } from "@/modules/applications/fiserv-final-artifacts/completed-copy";
import { readVerifiedFiservFinalArtifactObject } from "@/modules/applications/fiserv-final-artifacts/storage";
import { FISERV_FULL_STANDARD_EXECUTION_CONTRACT_VERSION } from "@/modules/online-forms/fiserv-signed-execution-contract";
import { getFiservCorePricingFields, getFiservAdvancedPricingFields, getFiservPricingRevision, FISERV_INTERNAL_PRICING_KEYS, type FiservPricingMode } from "@/modules/pricing/fiserv-v2-pricing-contract";
import { ApiError, UUID } from "./input";
import { apiErrorResponse, apiHeaders, apiResponse } from "./transport";

export type RetrievalActor = PartnerMachineActor | { kind: "partner_user" | "platform_inspection"; userId: string; clerkUserId: string };
export type ArtifactKind = "signed_pdf" | "esignature_certificate";
type Application = { id: string; organizationId: string; status: string; archivedAt: Date | null;
  ownerUserId: string | null; assigneeUserId: string | null; draftData: Record<string, unknown> };
type Artifact = { id: string; kind: ArtifactKind; status: string; storageProvider: string; storageKey: string;
  mimeType: string; sizeBytes: number; checksumSha256: string };

async function lockApplication(db: PoolClient, target: PartnerTarget, applicationId: string) {
  if (!UUID.test(applicationId)) throw new ApiError(404, "not_found");
  const { rows } = await db.query<Application>(`select id, organization_id as "organizationId", status,
    archived_at as "archivedAt", owner_user_id as "ownerUserId", assignee_user_id as "assigneeUserId", draft_data as "draftData"
    from applications where id=$1 and organization_id=$2 and created_by_caller_id=$3 for update`,
  [applicationId, target.organizationId, target.callerId]);
  if (rows.length !== 1) throw new ApiError(404, "not_found");
  return rows[0];
}

async function audit(db: PoolClient, target: PartnerTarget, actor: RetrievalActor, applicationId: string,
  accessClass: "current_answers" | ArtifactKind, result: "released" | "unavailable", versionId: string | null = null) {
  const { rows } = await db.query(`insert into partner_application_access_events
    (environment,organization_id,caller_id,application_id,actor_kind,actor_user_id,actor_clerk_user_id,
     credential_operation_id,provider_key_id,access_class,artifact_version_id,result,policy)
    values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,'partner_application_retrieval:v1') returning id`,
  [target.environment,target.organizationId,target.callerId,applicationId,actor.kind,
    actor.kind === "machine" ? null : actor.userId,actor.kind === "machine" ? null : actor.clerkUserId,
    actor.kind === "machine" ? actor.credentialOperationId : null,actor.kind === "machine" ? actor.keyId : null,
    accessClass,versionId,result]);
  if (rows.length !== 1) throw new ApiError(503, "service_unavailable");
}

async function currentProtected(db: PoolClient, app: Application) {
  const source = await resolveAuthoritativeProtectedSession({ database: db, applicationId: app.id,
    organizationId: app.organizationId, lockRows: true });
  // Every supported API Application has its durable initialized session. Losing it
  // is unavailable authority, not proof that its protected answers were absent.
  if (source.status !== "resolved") throw new ApiError(503, "protected_data_unavailable");
  const owners = await db.query(`select organization_id as "organizationId",owner_index as "ownerIndex",
    field_key as "fieldKey",encrypted_payload as "encryptedPayload",encryption_key_id as "encryptionKeyId",
    encryption_version as "encryptionVersion",masked_summary as "maskedSummary"
    from public_submission_owner_identity_records where public_submission_session_id=$1 for share`, [source.session.id]);
  const banks = await db.query(`select organization_id as "organizationId",purpose,encrypted_payload as "encryptedPayload",
    encryption_key_id as "encryptionKeyId",encryption_version as "encryptionVersion",masked_summary as "maskedSummary"
    from public_submission_bank_accounts where public_submission_session_id=$1 for share`, [source.session.id]);
  const values: Record<string, string> = {};
  for (const row of owners.rows) {
    if (row.organizationId !== app.organizationId || row.ownerIndex !== 0 || !["ssn", "date_of_birth"].includes(row.fieldKey) ||
      !isPublicSubmissionOwnerIdentityMaskedSummary(row.maskedSummary) || row.maskedSummary.fieldKey !== row.fieldKey)
      throw new ApiError(503, "protected_data_unavailable");
    const key = row.fieldKey === "ssn" ? "owner_ssn" : "owner_date_of_birth";
    if (Object.hasOwn(values,key)) throw new ApiError(503, "protected_data_unavailable");
    values[key] = decodePublicSubmissionOwnerIdentityRow({ ...row, storedFieldKey: row.fieldKey, expectedFieldKey: row.fieldKey });
    if (row.fieldKey === "ssn" && row.maskedSummary.ssnLast4 !== values[key].slice(-4))
      throw new ApiError(503, "protected_data_unavailable");
  }
  if (banks.rows.length > 1) throw new ApiError(503, "protected_data_unavailable");
  if (banks.rows[0]) {
    const row = banks.rows[0];
    if (row.organizationId !== app.organizationId) throw new ApiError(503, "protected_data_unavailable");
    const bank = decodePublicSubmissionBankAccountRow({ ...row, storedPurpose: row.purpose });
    const summary = row.maskedSummary;
    if (!summary || summary.purpose !== row.purpose || typeof summary.savedAt !== "string" || summary.bankName !== bank.bankName || summary.accountType !== bank.accountType ||
      summary.accountLast4 !== bank.accountNumber.slice(-4) || (summary.routingLast4 !== undefined && summary.routingLast4 !== bank.routingNumber.slice(-4)))
      throw new ApiError(503, "protected_data_unavailable");
    Object.assign(values,{ bank_name: bank.bankName,bank_account_type: bank.accountType,
      bank_routing_number: bank.routingNumber,bank_account_number: bank.accountNumber });
  }
  return values;
}

async function signedScope(db: PoolClient, app: Application): Promise<FiservCompletedCopyScope | null> {
  const { rows } = await db.query(`select id,organization_id as "organizationId",application_id as "applicationId",
    individual_packet_completion_link_id as "completionLinkId",public_submission_session_id as "publicSubmissionSessionId",
    is_synthetic_fixture as synthetic,evidence_snapshot as evidence,status
    from application_signing_ceremonies where application_id=$1 for share`, [app.id]);
  if (!rows.length) return null;
  if (["draft","in_progress"].includes(app.status)) throw new ApiError(503, "service_unavailable");
  if (rows.length !== 1 || rows[0].organizationId !== app.organizationId || rows[0].synthetic ||
    rows[0].evidence?.source !== "production" || rows[0].evidence?.fullStandard?.contractVersion !== FISERV_FULL_STANDARD_EXECUTION_CONTRACT_VERSION)
    throw new ApiError(503, "service_unavailable");
  return { organizationId: app.organizationId,applicationId: app.id,ceremonyId: rows[0].id,
    completionLinkId: rows[0].completionLinkId,publicSubmissionSessionId: rows[0].publicSubmissionSessionId };
}
async function artifactObjects(db: PoolClient, app: Application, versionId: string) {
  const { rows } = await db.query<Artifact>(`select id,kind,status,storage_provider as "storageProvider",storage_key as "storageKey",
    mime_type as "mimeType",size_bytes as "sizeBytes",checksum_sha256 as "checksumSha256"
    from application_final_artifact_objects where artifact_version_id=$1 and application_id=$2 and organization_id=$3 for share`,
  [versionId,app.id,app.organizationId]);
  return rows;
}
function validObjects(objects: Artifact[], checksums: Record<ArtifactKind,string>, applicationId: string, versionId: string) {
  const storagePattern = new RegExp(`^applications/${applicationId}/fiserv-final-artifacts/${versionId}/(?:attempts/[a-f0-9-]{36}/)?`);
  const keyMatches = (object: Artifact) => {
    const filename = object.kind === "signed_pdf" ? "signed-fiserv-mpa.pdf" : "esignature-certificate.pdf";
    return storagePattern.test(object.storageKey) && object.storageKey.replace(storagePattern,"") === filename;
  };
  return objects.length === 2 && ["signed_pdf","esignature_certificate"].every(kind => objects.filter(o =>
    o.kind === kind && o.status === "stored" && o.storageProvider === "vercel_blob" && o.mimeType === "application/pdf" &&
    Number.isSafeInteger(o.sizeBytes) && o.sizeBytes > 0 && o.sizeBytes <= 20*1024*1024 &&
    /^[a-f0-9]{64}$/.test(o.checksumSha256) && o.checksumSha256 === checksums[kind as ArtifactKind] && keyMatches(o)).length === 1);
}
async function lifecycle(db: PoolClient, app: Application, target: PartnerTarget, actor?: RetrievalActor) {
  const scope = await signedScope(db,app);
  const base = { applicationId: app.id,status: app.status,archivedAt: app.archivedAt?.toISOString() ?? null,
    ownerUserId: app.ownerUserId,assigneeUserId: app.assigneeUserId };
  if (!scope) {
    const { rows } = await db.query(`select id from application_final_artifact_versions where application_id=$1 limit 1`, [app.id]);
    if (rows.length || !["draft","in_progress"].includes(app.status)) throw new ApiError(503, "service_unavailable");
    return { ...base,signing: { accepted: false,acceptedAt: null,disposition: null },
      artifacts: { state: "not_started",versionId: null,items: [] as Array<{ kind: ArtifactKind; mediaType: string; downloadPath: string }> } };
  }
  const evidence = await getPartnerSignedArtifactEvidence({ scope,database: drizzle(db) });
  if (!evidence) throw new ApiError(503, "service_unavailable");
  const objects = evidence.complete && evidence.versionId ? await artifactObjects(db,app,evidence.versionId) : [];
  const available = !!evidence.checksums && validObjects(objects,evidence.checksums,app.id,evidence.versionId!);
  return { ...base,signing: { accepted: true,acceptedAt: evidence.acceptedAt,disposition: evidence.disposition },
    artifacts: { state: evidence.complete && !available ? "unavailable" : evidence.state,
      versionId: available ? evidence.versionId : null,items: available ? objects.map(o => ({ kind: o.kind,mediaType: o.mimeType,
        downloadPath: actor && actor.kind !== "machine" ? `/api/partner-access/${target.callerId}/applications/${app.id}/artifacts/${evidence.versionId}/${o.kind}${actor.kind === "platform_inspection" ? "?inspection=1" : ""}` : `/api/v1/applications/${app.id}/artifacts/${evidence.versionId}/${o.kind}` })) : [] } };
}

export async function retrieveApplicationStatus(db: PoolClient, target: PartnerTarget, applicationId: string, actor?: RetrievalActor) {
  return apiResponse(await lifecycle(db,await lockApplication(db,target,applicationId),target,actor));
}
export async function retrieveApplication(db: PoolClient, target: PartnerTarget, actor: RetrievalActor, applicationId: string) {
  const app = await lockApplication(db,target,applicationId);
  const state = await lifecycle(db,app,target,actor);
  if (getFiservApplicationFieldContractVersion(app.draftData) !== 3) throw new ApiError(503,"service_unavailable");
  let protectedValues: Record<string,string>;
  try { protectedValues = await currentProtected(db,app); }
  catch {
    await audit(db,target,actor,app.id,"current_answers","unavailable");
    return apiErrorResponse(new ApiError(503,"protected_data_unavailable"));
  }
  const merchantData: Record<string,string | boolean | null> = {};
  const fieldStates: Record<string,"available" | "absent" | "not_applicable"> = {};
  for (const field of FISERV_V3_FIELD_DEFINITIONS) {
    const notApplicable = (field.id === "current_processor" && getFiservDraftPathValue(app.draftData,"processing.currentlyProcessesCreditCards") === false) ||
      (field.requirement === "legal_address_differs" && getFiservDraftPathValue(app.draftData,"business.legalAddressSameAsBusiness") === true);
    const raw = field.storageBoundary === "normal_packet_data" ? getFiservDraftPathValue(app.draftData,field.draftPath) : protectedValues[field.id];
    const value = typeof raw === "boolean" || (typeof raw === "string" && raw.trim()) ? raw : null;
    merchantData[field.id] = notApplicable ? null : value;
    fieldStates[field.id] = notApplicable ? "not_applicable" : value === null ? "absent" : "available";
  }
  const { rows } = await db.query(`select pricing_data as data from application_pricing where application_id=$1 and organization_id=$2 for share`,[app.id,app.organizationId]);
  if (rows.length !== 1 || rows[0].data?.pricingContract !== "fiserv_v3") throw new ApiError(503,"service_unavailable");
  const data = rows[0].data;
  if (!["ic_plus","flat_rate","surcharge","cash_discount"].includes(data.fiservPricingMode)) throw new ApiError(503,"service_unavailable");
  const revision = getFiservPricingRevision(data);
  const keys = [...getFiservCorePricingFields(data.fiservPricingMode as FiservPricingMode,revision),...getFiservAdvancedPricingFields("fiserv_v3")].map(f => f.key);
  const values: Record<string,string | null> = {};
  for (const key of [...keys,...FISERV_INTERNAL_PRICING_KEYS]) {
    const value = data[key] ?? null;
    if (value !== null && (typeof value !== "string" || value.length > 2048 || (keys.includes(key) && !/^\d+(?:\.\d+)?$/.test(value)))) throw new ApiError(503,"service_unavailable");
    values[key] = value;
  }
  await audit(db,target,actor,app.id,"current_answers","released");
  return apiResponse({ ...state,merchantData,fieldStates,pricing: { model: data.fiservPricingMode,contract: data.pricingContract,revision: revision ?? null,values } });
}

export async function retrieveApplicationArtifact(db: PoolClient, target: PartnerTarget, actor: RetrievalActor,
  applicationId: string, versionId: string, kind: string,
  readObject = readVerifiedFiservFinalArtifactObject) {
  const app = await lockApplication(db,target,applicationId);
  if (!UUID.test(versionId) || !["signed_pdf","esignature_certificate"].includes(kind)) throw new ApiError(404,"not_found");
  versionId = versionId.toLowerCase(); // PostgreSQL UUID identity is case-insensitive; stored paths are canonical.
  const { rows } = await db.query(`select id from application_final_artifact_versions where id=$1 and application_id=$2 and organization_id=$3 for share`, [versionId,app.id,app.organizationId]);
  if (rows.length !== 1) throw new ApiError(404,"not_found");
  const scope = await signedScope(db,app);
  if (!scope) throw new ApiError(503,"artifact_unavailable");
  const evidence = await getPartnerSignedArtifactEvidence({ scope,database: drizzle(db),versionId });
  let response: Response;
  let released = false;
  if (evidence && !evidence.complete && ["finalizing","finalization_failed"].includes(evidence.state)) {
    response = apiErrorResponse(new ApiError(409,"artifact_not_ready"));
  } else {
    try {
      const objects = await artifactObjects(db,app,versionId);
      if (!evidence?.complete || !evidence.checksums || !validObjects(objects,evidence.checksums,app.id,versionId)) throw new Error();
      const object = objects.find(o => o.kind === kind)!;
      const verified = await readObject({ storageKey: object.storageKey,checksumSha256: object.checksumSha256,sizeBytes: object.sizeBytes,abortSignal: AbortSignal.timeout(15000) });
      if (!verified || verified.contentType !== "application/pdf") throw new Error();
      // Stream only the already verified buffer. The response cannot reach the
      // route caller until the authority/audit transaction commits. Streaming
      // avoids the provider's buffered-response ceiling without releasing any
      // unverified prefix or exposing a private Blob URL.
      let offset = 0;
      const body = new ReadableStream<Uint8Array>({ pull(controller) {
        if (offset === verified.bytes.length) { controller.close(); return; }
        const end = Math.min(offset + 64 * 1024,verified.bytes.length);
        controller.enqueue(new Uint8Array(verified.bytes.subarray(offset,end))); offset = end;
      } });
      response = new Response(body, { headers: { ...apiHeaders,"Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="application-${kind}.pdf"` } });
      released = true;
    } catch { response = apiErrorResponse(new ApiError(503,"artifact_unavailable")); }
  }
  await audit(db,target,actor,app.id,kind as ArtifactKind,released ? "released" : "unavailable",versionId);
  return response;
}
