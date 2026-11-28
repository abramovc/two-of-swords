import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Pool, type PoolClient } from "@neondatabase/serverless";
import Ajv2020 from "ajv/dist/2020";
import addFormats from "ajv-formats";
import { retrieveApplication, retrieveApplicationStatus, retrieveApplicationArtifact, type RetrievalActor } from "../../modules/applications-api/retrieval";
import { partnerTransaction, type PartnerTarget } from "../../modules/partner-access/authority";
import { normalizeCreateInput, resolveCreatePricing, ApiError } from "../../modules/applications-api/input";
import { prepareOwnerIdentityFieldWrite } from "../../modules/online-forms/owner-identity-records";
import { prepareBankAccountWrite } from "../../modules/online-forms/bank-account-records";
import { getFiservCorePricingFields, getFiservAdvancedPricingFields, type FiservPricingMode } from "../../modules/pricing/fiserv-v2-pricing-contract";
import { FISERV_FULL_STANDARD_EXECUTION_CONTRACT_VERSION } from "../../modules/online-forms/fiserv-signed-execution-contract";
import { sanitizeSentryEvent } from "../../modules/observability/sentry-privacy";

process.env.FORM_SENSITIVE_DATA_KEY = "ab".repeat(32);
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12,"0")}`;
const target: PartnerTarget = { callerId: id(1),bindingId: id(2),organizationId: id(3),organizationName: "Synthetic QA",environment: "sandbox",clerkIssuer: "https://example.test",clerkOrganizationId: "org_test" };
const actor = { kind: "machine",keyId: "key_test",credentialOperationId: id(4) } satisfies RetrievalActor;
const applicationId = id(5), sessionId = id(6);
const ssn = "900001234", accountNumber = "12345678901";
const owner = prepareOwnerIdentityFieldWrite({ ownerIndex: 0,fieldKey: "ssn",normalizedValue: ssn,updatedByUserId: null });
const bank = prepareBankAccountWrite({ accountHolderName: "Synthetic Owner",bankName: "Synthetic Bank",accountType: "checking",routingNumber: "021000021",accountNumber });
const application = { id: applicationId,organizationId: target.organizationId,status: "draft",archivedAt: null,ownerUserId: null,assigneeUserId: null,
  draftData: { fiservApplicationFieldContractVersion: 3,business: { legalName: "Merchant edit",legalAddressSameAsBusiness: true },processing: { currentlyProcessesCreditCards: false } } };
const pricing = resolveCreatePricing(normalizeCreateInput({ requestId: id(8),merchantData: { business_legal_name: "Original" },pricing: { model: "cash_discount" } })).pricingData;
const document = JSON.parse(readFileSync("docs/openapi/applications-v1.json","utf8"));
const ajv = new Ajv2020({ strict: false }); addFormats(ajv); ajv.addSchema({ $id: "https://example.test/openapi",...document });
const validate = ajv.compile<{ merchantData: Record<string,unknown>; fieldStates: Record<string,string>; pricing: { model: string }; ownerUserId: string | null; assigneeUserId: string | null }>({ $ref: "https://example.test/openapi#/components/schemas/ApplicationResponse" });

function fixture(options: { corrupt?: boolean; ambiguous?: boolean; absent?: boolean; foreign?: boolean; auditFailure?: boolean; signed?: boolean; status?: string; pricing?: Record<string,unknown>; commit?: () => Promise<void> } = {}) {
  const calls: string[] = [], audits: unknown[][] = [];
  const database = { async query(text: string, values: unknown[] = []) {
    calls.push(text);
    let rows: unknown[];
    if (text === "commit") { await options.commit?.(); rows = []; }
    else if (["begin","rollback"].includes(text) || text.includes("set_config")) rows = [];
    else if (text.includes("from applications where")) {
      assert.deepEqual(values,[applicationId,target.organizationId,target.callerId]); rows = options.foreign ? [] : [{ ...application,status: options.status ?? application.status }];
    } else if (text.includes("from application_signing_ceremonies")) rows = options.signed ? [{ id: id(12),organizationId: target.organizationId,applicationId,completionLinkId: id(9),publicSubmissionSessionId: sessionId,synthetic: false,evidence: { source: "production",fullStandard: { contractVersion: FISERV_FULL_STANDARD_EXECUTION_CONTRACT_VERSION } } }] : [];
    else if (text.includes("from application_final_artifact_versions")) rows = options.signed ? [{ id: id(13) }] : [];
    else if (text.includes("from public_submission_sessions as public_session")) {
      const session = { id: sessionId,organizationId: target.organizationId,sourceType: "individual_packet",convertedApplicationId: applicationId,
        onlineApplicationFormId: null,onlineFormOrganizationId: null,individualPacketCompletionLinkId: id(9),linkApplicationId: applicationId,linkOrganizationId: target.organizationId };
      rows = options.ambiguous ? [session,{ ...session,id: id(10) }] : [session];
    } else if (text.includes("from public_submission_owner_identity_records")) rows = options.absent ? [] : [{ organizationId: target.organizationId,
      ownerIndex: 0,fieldKey: "ssn",maskedSummary: owner.maskedSummary,...owner.encryptedOwnerIdentityPayload,
      ...(options.corrupt ? { encryptionVersion: 99 } : {}) }];
    else if (text.includes("from public_submission_bank_accounts")) rows = options.absent ? [] : [{ organizationId: target.organizationId,purpose: "deposits_and_withdrawals",maskedSummary: bank.maskedSummary,...bank.encryptedBankPayload }];
    else if (text.includes("from application_pricing")) rows = [{ data: options.pricing ?? pricing }];
    else if (text.includes("insert into partner_application_access_events")) {
      audits.push(values); if (options.auditFailure) throw new Error("synthetic audit failure"); rows = [{ id: id(11) }];
    } else throw new Error("Unexpected test query");
    return { rows,rowCount: rows.length };
  },release() {} } as unknown as PoolClient;
  return { database,calls,audits };
}
async function main() {
  const normal = fixture();
  const response = await retrieveApplication(normal.database,target,actor,applicationId);
  assert.equal(response.status,200); assert.equal(response.headers.get("cache-control"),"no-store");
  const body = await response.json(); assert(validate(body),JSON.stringify(validate.errors));
  assert.equal(body.merchantData.owner_ssn,ssn); assert.equal(body.merchantData.bank_account_number,accountNumber);
  assert.equal(body.merchantData.currently_processing_credit_cards,false); assert.equal(body.fieldStates.current_processor,"not_applicable");
  assert.equal(body.merchantData.owner_date_of_birth,null); assert.equal(body.fieldStates.owner_date_of_birth,"absent");
  assert.equal(body.merchantData.business_legal_name,"Merchant edit"); assert.equal(body.pricing.model,"cash_discount"); assert.equal(body.ownerUserId,null); assert.equal(body.assigneeUserId,null);
  assert.equal(normal.audits[0][7],actor.credentialOperationId); assert.equal(normal.audits[0][8],actor.keyId);
  for (const secret of [ssn,accountNumber,"Synthetic Bank"]) assert(!JSON.stringify(normal.audits).includes(secret));
  for (const options of [{ corrupt: true },{ ambiguous: true }]) {
    const f = fixture(options), result = await retrieveApplication(f.database,target,actor,applicationId);
    assert.equal(result.status,503); const json = await result.json(); assert.equal(json.error.code,"protected_data_unavailable");
    assert(!JSON.stringify(json).includes(ssn)); assert.equal(f.audits[0][11],"unavailable");
  }
  for (const model of ["ic_plus","flat_rate","surcharge","cash_discount"] as FiservPricingMode[]) {
    for (const revision of model === "cash_discount" ? ["four_model_v1" as const] : ["four_model_v1" as const,undefined]) {
      const stored = { pricingContract: "fiserv_v3",fiservPricingMode: model,...(revision ? { pricingRevision: revision } : {}),
        ...Object.fromEntries([...getFiservCorePricingFields(model,revision),...getFiservAdvancedPricingFields("fiserv_v3")].map(field => [field.key,"0"])) };
      const result = await retrieveApplication(fixture({ pricing: stored }).database,target,actor,applicationId);
      assert.equal(result.status,200); assert(validate(await result.json()),JSON.stringify(validate.errors));
    }
  }
  const absent = await (await retrieveApplication(fixture({ absent: true }).database,target,actor,applicationId)).json();
  assert.equal(absent.fieldStates.owner_ssn,"absent");
  await assert.rejects(retrieveApplication(fixture({ foreign: true }).database,target,actor,applicationId));
  await assert.rejects(retrieveApplication(fixture({ auditFailure: true }).database,target,actor,applicationId));
  for (const status of ["draft","in_progress"]) {
    for (const operation of ["current","status","artifact"]) {
      const f = fixture({ signed: true,status });
      const result = operation === "current" ? retrieveApplication(f.database,target,actor,applicationId) : operation === "status" ? retrieveApplicationStatus(f.database,target,applicationId) : retrieveApplicationArtifact(f.database,target,actor,applicationId,id(13),"signed_pdf");
      await assert.rejects(result,(error: unknown) => error instanceof ApiError && error.status === 503);
      assert.equal(f.audits.length,0);
    }
  }
  const polling = fixture(); const status = await (await retrieveApplicationStatus(polling.database,target,applicationId)).json();
  assert.equal(status.signing.accepted,false); assert.equal(status.artifacts.state,"not_started");
  assert.equal(polling.audits.length,0); assert(!polling.calls.some(sql => sql.includes("public_submission_owner_identity_records")));
  assert(!JSON.stringify(status).includes(ssn));

  // Exercise the production transaction function itself, with a scripted network
  // connection. Independent QA additionally verifies actual database persistence.
  const originalConnect = Pool.prototype.connect, originalEnd = Pool.prototype.end;
  try {
    let releaseCommit!: () => void;
    const commitBarrier = new Promise<void>(resolve => { releaseCommit = resolve; });
    const f = fixture({ commit: () => commitBarrier });
    Pool.prototype.connect = (async () => f.database) as typeof Pool.prototype.connect;
    Pool.prototype.end = (async () => undefined) as typeof Pool.prototype.end;
    let escaped = false;
    const pending = partnerTransaction(db => retrieveApplication(db,target,actor,applicationId)).then(result => { escaped = true; return result; });
    for (let i=0;i<30 && !f.calls.includes("commit");i++) await new Promise(resolve => setTimeout(resolve,1));
    assert(f.calls.includes("commit")); assert.equal(f.audits.length,1); assert.equal(escaped,false);
    releaseCommit(); assert.equal((await pending).status,200); assert.equal(escaped,true);
    for (const committed of [false,true]) {
      let persisted = false;
      const failed = fixture({ commit: async () => { persisted = committed; throw new Error("commit outcome unavailable"); } });
      Pool.prototype.connect = (async () => failed.database) as typeof Pool.prototype.connect;
      let released = false;
      await assert.rejects(partnerTransaction(db => retrieveApplication(db,target,actor,applicationId)).then(result => { released = true; return result; }));
      assert.equal(released,false); assert.equal(persisted,committed); assert.equal(failed.audits.length,1);
      assert.equal(failed.calls.filter(sql => sql === "commit").length,1);
    }
  } finally { Pool.prototype.connect = originalConnect; Pool.prototype.end = originalEnd; }
  for (const path of ["/api/v1/applications/any","/api/partner-access/any/applications/any"]) {
    const event = sanitizeSentryEvent({ type: undefined,request: { url: `https://example.test${path}?${ssn}`,headers: { Authorization: ssn },data: accountNumber },message: ssn,extra: { raw: accountNumber } });
    assert(!JSON.stringify(event).includes(ssn)); assert(!JSON.stringify(event).includes(accountNumber));
  }
  console.log("910 focused current-answer, field-state, protected-authority, audit/commit barrier, privacy and OpenAPI checks passed.");
}
void main().catch(error => { console.error(error instanceof assert.AssertionError ? error.message : "910 focused checks failed"); process.exitCode = 1; });
