import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { ModuleKind, ScriptTarget, transpileModule } from "typescript";
import { inspectionDetails, inspectionOverview, inspectionQueueRow, type InspectionAnswers, type InspectionIdentity, type InspectionSummary } from "../../modules/applications-api/inspection-model";
import { FISERV_V3_FIELD_DEFINITIONS } from "../../modules/applications/fiserv-v2-field-contract";
import { getDefaultApplicationQueueFilterState } from "../../modules/applications/application-queue-filters";
import { getFiservPricingDraftFromData } from "../../modules/pricing/fiserv-v2-pricing-contract";

const id = "11111111-1111-4111-8111-111111111111";
const summary: InspectionSummary = { id, status: "submitted", statusChangedAt: "2026-10-29T00:00:00Z", archivedAt: null,
  createdAt: "2026-10-28T00:00:00Z", updatedAt: "2026-10-29T00:00:00Z", legalName: "Synthetic Cedar", dbaName: null,
  email: null, ownerUserId: null, ownerName: null, assigneeUserId: null, assigneeName: null, waitingOn: null, callerId: id, signatureAccepted: true };
const identity: InspectionIdentity = { organizationId: id, organizationName: "Synthetic", clerkOrganizationId: "org_test", environment: "sandbox",
  issuer: "https://fixture.test", userId: id, clerkUserId: "user_test", callerId: id, mode: "partner" };
const answers: InspectionAnswers = { applicationId: id, status: "submitted", archivedAt: null, ownerUserId: null, assigneeUserId: null,
  signing: { accepted: true, acceptedAt: summary.updatedAt, disposition: null }, artifacts: { state: "finalized", versionId: id,
    items: ["signed_pdf","esignature_certificate"].map(kind => ({kind,downloadPath:`/api/partner-access/${id}/applications/${id}/artifacts/${id}/${kind}`})) },
  merchantData: Object.fromEntries(FISERV_V3_FIELD_DEFINITIONS.map(f => [f.id,null])),
  fieldStates: Object.fromEntries(FISERV_V3_FIELD_DEFINITIONS.map(f => [f.id,"absent" as const])),
  pricing: { model: "cash_discount", contract: "fiserv_v3", revision: "four_model_v1", values: { debit_card_transaction_fee: "0.00", gateway_setup: null } } };
Object.assign(answers.merchantData,{ owner_ssn: "000112222", bank_account_number: "000123456789", owner_date_of_birth: "1990-01-02", currently_processing_credit_cards: false });
for (const field of ["owner_ssn","bank_account_number","owner_date_of_birth","currently_processing_credit_cards"]) answers.fieldStates[field] = "available";
answers.fieldStates.current_processor = "not_applicable";
const detail = inspectionDetails(answers);
assert.deepEqual(Object.values(detail.rows).flat().map(r=>r.fieldKey).sort(),FISERV_V3_FIELD_DEFINITIONS.map(f=>f.fieldKey).sort());
assert.equal(detail.rows.owners.find(r=>r.fieldKey==="owner_ssn")?.value,"000112222");
assert.equal(detail.rows.bank.find(r=>r.fieldKey==="bank_account_number")?.value,"000123456789");
assert.equal(detail.rows.processing.find(r=>r.fieldKey==="currently_processing_credit_cards")?.value,"false");
assert.equal(detail.rows.processing.find(r=>r.fieldKey==="current_processor")?.value,"Not applicable");
assert.equal(detail.canEditApplicationAnswers,false); assert.equal(detail.canOfferSensitiveDataReveal,false);
const pricing = getFiservPricingDraftFromData(detail.pricingSnapshot?.pricingData);
assert.equal(pricing.pricing,"cash_discount"); assert.equal(pricing.pricingRevision,"four_model_v1"); assert.equal(pricing.values.debit_card_transaction_fee,"0.00");
assert.equal(getDefaultApplicationQueueFilterState("standard").quick,"assigned_to_me");
assert.equal(getDefaultApplicationQueueFilterState("inspection").quick,null);
const queue = inspectionQueueRow(summary);
assert.equal(queue.ownerUserId,null); assert.equal(queue.assigneeUserId,null); assert.equal(queue.createdByCallerId,id);
assert.equal(queue.individualPacketCompletionPublicPath,null); assert.equal(queue.merchantId,null);
const overview = inspectionOverview(summary,identity,answers,[]);
assert.equal(overview.ownerName,"Unassigned"); assert.equal(overview.overview?.signatureState,"available");
assert.deepEqual(overview.notes,[]); assert.equal(overview.canAddSignature,false);
assert(!JSON.stringify(overview).includes("000112222")); assert(!JSON.stringify(queue).includes("000123456789"));
const voided = inspectionOverview(summary,identity,{...answers,signing:{...answers.signing,disposition:"voided"},artifacts:{...answers.artifacts,state:"voided"}},[]);
assert.equal(voided.overview?.signatureState,"available"); assert.equal(voided.inspectionStatus?.signingDisposition,"voided");

// Execute the actual route wrapper with admission and transaction seams. This
// proves dispatch/denial and commit-barrier behavior, not Clerk or database QA.
async function routeProof() {
  const { ApiError } = await import("../../modules/applications-api/input");
  class Denied extends Error {}
  const target = { ...identity, clerkIssuer: identity.issuer };
  let admitted = true, released = false, callbacks = 0, actualMode = "", failCommit = false;
  const mod = { exports: {} as { partnerInspectionApi: typeof import("../../modules/applications-api/inspection").partnerInspectionApi } };
  const seams: Record<string,unknown> = {
    "server-only": {}, "./input": { ApiError },
    "@/modules/partner-access/authority": { PartnerAccessDenied: Denied },
    "./transport": { countAttempt: async()=>null, apiErrorResponse: (e: InstanceType<typeof ApiError>) => Response.json({error:{code:e.code}},{status:e.status}) },
    "@/modules/partner-access/context": { withPartnerInspectionCapability: async (_id: string,mode: string,run: (db: unknown, context: unknown)=>Promise<Response>) => {
      actualMode=mode; if (!admitted) throw new Denied();
      const value=await run({query:async()=>({rows:[]})},{target,kind:mode === "inspection" ? "platform_inspection" : "partner_read",actor:{userId:id,clerkUserId:"user_test"}});
      assert.equal(released,false); if(failCommit) throw new Error("commit failed"); return value;
    } },
  };
  const source=transpileModule(readFileSync("modules/applications-api/inspection.ts","utf8"),{compilerOptions:{module:ModuleKind.CommonJS,target:ScriptTarget.ES2022}}).outputText;
  runInNewContext(source,{exports:mod.exports,require:(name:string)=>{assert(name in seams,name);return seams[name];},URL,Response});
  for(const mode of ["partner","inspection"]) {
    released=false;
    const response=await mod.exports.partnerInspectionApi(new Request(`https://test/api${mode === "inspection" ? "?inspection=1" : ""}`),id,async(_db,_target,actor)=>{
      callbacks++; assert.equal(actor.kind,mode === "inspection" ? "platform_inspection" : "partner_user"); return Response.json({ok:true});
    }).then(value=>{released=true;return value;});
    assert.equal(response.status,200); assert.equal(actualMode,mode);
  }
  const callback=async()=>{callbacks++;return Response.json({secret:"must-not-escape"});};
  admitted=false; const before=callbacks;
  assert.equal((await mod.exports.partnerInspectionApi(new Request("https://test/api"),id,callback)).status,403); assert.equal(callbacks,before);
  admitted=true; released=false; failCommit=true;
  const failure=await mod.exports.partnerInspectionApi(new Request("https://test/api"),id,callback);
  assert.equal(failure.status,503); assert(!(await failure.text()).includes("must-not-escape"));
  for(const query of ["?inspection=0","?inspection=1&inspection=1","?organization=other"]) {
    const calls=callbacks; assert.equal((await mod.exports.partnerInspectionApi(new Request(`https://test/api${query}`),id,callback)).status,400);assert.equal(callbacks,calls);
  }
}
void routeProof().then(()=>console.log("912 focused presentation, Unassigned, current/protected answers, route admission and commit-barrier seams passed; no browser/database claim."));
