import { validAccountSetup,type AccountSetup } from "./account-setup";
import { configureAccountTerms } from "./account-setup-write";
import { validDisplayOwner, type DisplayOwnerAssignment } from "@/modules/merchants/display-owner";
import { assignDisplayOwner } from "@/modules/merchants/display-owner-write";
import { validPrimaryPartnerAssignment, type PrimaryPartnerAssignment } from "@/modules/merchants/primary-partner";
import { assignPrimaryPartner } from "@/modules/merchants/primary-partner-write";
import { validBonusEligibilityCommand, type BonusEligibilityCommand } from "@/modules/bonuses/contracts";
import { verifiedBonusUserSql } from "@/modules/bonuses/identity";
import { approvalIdentity } from "./approval-identity";
import { validMerchantCorrection, type MerchantCorrection } from "./merchant-correction-contracts";
import { stageMerchantCorrection } from "./merchant-correction-write";
import { matchesReview, validApproval, type ApprovalCommand, type ApprovalPreparation } from "./approval-contracts";
import { readMonthResults } from "./results-queries";
import { buildResidualPackage, packageFileProofs } from "./draft-package";
import { unresolvedTermChanges, termChanges, pendingTermReviews } from "./approval-terms";
import { mutateResolution } from "./resolution-write";
import { validResolution, type ResolutionCommand } from "./resolution-contracts";
import { mutateReplacement } from "./replacement-write";
import type { ReplacementMutation } from "./replacement-contracts";
import { mutateNormalization, type NormalizationMutation } from "./normalization-write";
import { isIntakeMutation, validIntake, type IntakeMutation } from "./intake-contracts";
import { mutateIntake } from "./intake-write";
import "server-only";
import { validEconomicsMutation, validMonthOnlyTerms, type EconomicsMutation } from "./economics-contracts";
import { mutateEconomics } from "./economics-write";
import { readCalculationInputs } from "./economics-queries";

import { validAccountMutation, type AccountFoundationMutation } from "@/modules/merchants/accounts";
import { validPartnerInput, isPartnerMutation, type PartnerMutation } from "@/modules/partners/contracts";
import { mutatePartner } from "@/modules/partners/write";
import { createHash } from "node:crypto";
import type { ApplicationPromotionDatabase as Database } from "@/modules/applications/application-promotion-write";

/** Internal persistence boundary only. No route/action calls this module in 937.
 * Callers must derive Actor from authenticated server context and use a dedicated
 * pinned connection. Parsing, calculation, byte verification and UI belong to
 * later stories. A receipt commits with every mutation; exceptions are unconfirmed.
 */
export type ResidualActor = { organizationId: string; userId: string; clerkUserId?: string };
type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
type Result = { ok: true; value: Record<string, Json> } | { ok: false; error: "denied" | "conflict" | "invalid" | "unconfirmed" };
type Terms = { basis: "payline_top_line" | "business_month" | "none"; mode: "percent" | "risk_rates" | "fixed" | "follow" | "no_residual" | "source_payout"; rate?: string; lowRate?: string; moderateRate?: string; highRate?: string; monthlyCents?: string };
type RevisionInput = { revisionId: string; expectedGeneration: number };
type SnapshotReference = { snapshotId: string | null; snapshotRevision: number | null };
export type ResidualSupersessions = { reportingMonth: string; company: SnapshotReference; users: (SnapshotReference & { userId: string })[] };
export type PackageManifest = { approval?: { requestId: string; userId: string; name: string; at: string }; supersessions: ResidualSupersessions; inputDigest: string; supersededUserIds: string[]; summary: FileProof; accountRevenue: FileProof; recipientEarnings: FileProof; unresolvedExcluded: FileProof };
type FileProof = { storageKey: string; checksum: string; sizeBytes: string };
export type ResidualMutation = { requestId: string } & (
  | BonusEligibilityCommand
  | AccountSetup
  | DisplayOwnerAssignment
  | PrimaryPartnerAssignment
  | MerchantCorrection
  | (ApprovalCommand & { operation: "prepareApproval" })
  | (ApprovalCommand & { operation: "reviewCalculation"; merchantId:string })
  | ResolutionCommand
  | IntakeMutation
  | NormalizationMutation
  | ReplacementMutation
  | AccountFoundationMutation
  | PartnerMutation
  | EconomicsMutation
  | { operation: "startDraft"; month: string }
  | { operation: "correctAccount"; accountId: string; expectedVersion: number; merchantId: string; productId: string | null; provider: string; kind: "processor" | "gateway"; namespace: string; identifier: string; reason: string; evidence: Record<string, Json> }
  | { operation: "clearLegacyMid"; merchantId: string; expectedRevision: number; reason: string }
  | { operation: "setIntakeRisk"; merchantId: string; expectedRevision: number; tier: "low" | "moderate" | "high" | null; reason?: string }
  | { operation: "cancelTerm"; scheduleId: string; termVersionId: string; expectedGeneration: number; reason: string }
  | ({ operation: "prepareCalculation" } & RevisionInput)
  | ({ operation: "captureTerms"; scheduleIds: string[] } & RevisionInput)
  | ({ operation: "stageAllocation"; scheduleId: string; intent: "month_only" | "recurring"; effectiveMonth: string; replacesTermVersionId: string | null; terms: Terms; reason: string } & RevisionInput)
  | ({ operation: "adjustment"; payeeId: string; merchantId: string; cents: string; reason: string } & RevisionInput)
  | ({ operation: "persistCalculation"; preparationId: string; calculationVersion: string; summary: Record<string, Json>; recipients: { payeeId: string; preciseAmount: string | null; availability: "known" | "partial" | "unavailable" | "excluded"; detail: Record<string, Json> }[] } & RevisionInput)
  | { operation: "prepareArtifact"; kind: "original" | "package" | "agreement"; monthId?: string; revisionId?: string; payeeId?: string; scheduleId?: string; termVersionId?: string; inputGeneration?: number; storageKey: string; checksum: string; filename: string; mimeType: string; sizeBytes: string }
  | { operation: "finishArtifact"; artifactId: string; outcome: "committed" | "abandoned"; manifest?: PackageManifest }
  | { operation: "confirmArtifactCleanup"; artifactId: string }
  | ({ operation: "publish"; packageArtifactId: string; supersededUserIds: string[]; approvalRequestId?: string } & RevisionInput)
  | { operation: "saveBonus"; userId: string; month: string; expectedRevision: number; cents: string }
);
class Rejected extends Error { constructor(readonly code: "denied" | "conflict" | "invalid") { super(code); } }
const reject = (code: "denied" | "conflict" | "invalid"): never => { throw new Rejected(code); };
const decimal = (v: string) => /^-?\d{1,80}(\.\d{1,40})?$/.test(v);
const cents = (v: string) => /^-?\d{1,18}$/.test(v);
const month = (v: string) => /^\d{4}-(0[1-9]|1[0-2])-01$/.test(v);
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value !== null && typeof value === "object") return `{${Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(",")}}`;
  return JSON.stringify(value);
}
export const residualDigest = (v: unknown) => createHash("sha256").update(canonical(v)).digest("hex");
async function authorize(db: Database, actor: ResidualActor, approval = false) {
  const { rows } = await db.query(`select 1 from organization_memberships where organization_id=$1 and user_id=$2 and status='active' and role='admin' ${approval ? "and can_approve_residuals" : ""} for share`, [actor.organizationId, actor.userId]);
  if (!rows.length) reject("denied");
}
async function draft(db: Database, org: string, input: RevisionInput) {
  // Month advisory lock precedes revision/schedule/snapshot locks in every new writer.
  const { rows: [scope] } = await db.query<{ month: string }>(`select m.reporting_month::text as month from residual_revisions r join residual_months m on m.id=r.month_id where r.id=$1 and r.organization_id=$2`, [input.revisionId, org]);
  if (!scope) reject("denied");
  await db.query(`select residual_lock_month($1,$2::date)`, [org, scope.month]);
  const { rows: [row] } = await db.query<{ id: string; month_id: string; generation: number; status: string }>(`select id,month_id,generation,status from residual_revisions where id=$1 and organization_id=$2 for update`, [input.revisionId, org]);
  if (!row || row.status !== "draft" || row.generation !== input.expectedGeneration) reject("conflict");
  return { ...row, month: scope.month };
}
async function generation(db: Database, revisionId: string) {
  const { rows: [row] } = await db.query<{ generation: number }>(`select generation from residual_revisions where id=$1`, [revisionId]);
  return { revisionId, generation: row.generation };
}

/** Hash only persisted inputs/results, with exact numeric strings. Later package
 * generation consumes this same snapshot; storage verification is outside SQL.
 * Relevant mutable parents are locked during finalization, detecting changes
 * while package bytes were generated. New schedules serialize on payee parents.
 */
async function publicationSnapshot(db: Database, org: string, revisionId: string, checkDependencies = true) {
  await db.query(`select residual_lock_dependencies($1)`, [org]);
  const queries = [
    `select generation,calculation_version,results,parent_approved_revision_id from residual_revisions where id=$1 and organization_id=$2`,
    `select id,definition_id,report_scope,artifact_id,disposition,reason from residual_revision_sources where revision_id=$1 and organization_id=$2 and selected order by id`,
    `select c.* from residual_contributions c join residual_revision_sources s on s.id=c.source_id where c.revision_id=$1 and c.organization_id=$2 and s.selected order by c.id`,
    `select payee_id,precise_amount::text,rounded_cents::text,availability,detail from residual_recipient_results where revision_id=$1 and organization_id=$2 order by payee_id`,
    `select b.schedule_id,b.generation,b.term_version_id from residual_term_baselines b where revision_id=$1 and organization_id=$2 order by schedule_id`,
    `select s.id,s.generation,s.agreement_schedule_id from residual_term_schedules s where s.organization_id=$2 and s.payee_id in (select payee_id from residual_recipient_results where revision_id=$1) order by s.id`,
    `select p.id,p.user_id from earnings_payees p where p.organization_id=$2 and p.id in (select payee_id from residual_recipient_results where revision_id=$1) order by p.id`,
    `select a.id,a.version,a.identifier from merchant_accounts a where a.organization_id=$2 and a.id in (select account_id from residual_contributions where revision_id=$1) order by a.id`,
    `select * from residual_allocation_changes where revision_id=$1 and organization_id=$2 order by id`,
    `select * from residual_adjustments where revision_id=$1 and organization_id=$2 order by id`,
    `select s.id,s.revision,s.completed_month::text from completed_month_economic_snapshots s join residual_months m on m.reporting_month=s.completed_month and m.organization_id=s.organization_id join residual_revisions r on r.month_id=m.id where r.id=$1 and s.organization_id=$2`,
    `select s.id,s.user_id,s.revision,s.completed_month::text from user_monthly_earnings_snapshots s join residual_months m on m.reporting_month=s.completed_month and m.organization_id=s.organization_id join residual_revisions r on r.month_id=m.id where r.id=$1 and s.organization_id=$2 and s.user_id in (select p.user_id from earnings_payees p join residual_recipient_results rr on rr.payee_id=p.id where rr.revision_id=$1) order by s.user_id`,
    `select * from residual_decisions where revision_id=$1 and organization_id=$2 order by id`,
  ];
  const data = [];
  for (const query of queries) data.push((await db.query(query, [revisionId, org])).rows);
  // Preserve exact prior-shape snapshot hashes for originals without secondary
  // evidence. New source values participate in the same immutable input digest.
  for (const row of data[2]) if (row.source_payout_raw == null) {
    delete row.source_payout_raw; delete row.source_payout_amount; delete row.source_payout_coordinate;
  }
  const dependencies = (await db.query<{ dependencies: Json }>(`select residual_dependency_snapshot($1,$2) as dependencies`, [org, revisionId])).rows[0].dependencies;
  const dependencyDigest = residualDigest(dependencies);
  const prepared = data[0][0]?.results as Record<string, Json> | undefined;
  if (checkDependencies && !(await db.query<{ current: boolean }>("select residual_dependencies_current($1,$2,$3::jsonb) as current", [org,revisionId,JSON.stringify(prepared?.foundationDependencies ?? null)])).rows[0].current) reject("conflict");
  return { inputDigest: residualDigest(data), dependencyDigest, dependencies, data };
}

/** Existing authority fences are immutable across corrected publications. */
async function supersessionSnapshot(db: Database, org: string, revisionId: string, userIds: string[]): Promise<ResidualSupersessions> {
  const { rows: [monthRow] } = await db.query<{ id: string; month: string }>(`select m.id,m.reporting_month::text as month from residual_months m join residual_revisions r on r.month_id=m.id where r.id=$1 and r.organization_id=$2`, [revisionId,org]);
  if (!monthRow) reject("denied");
  const { rows: [company] } = await db.query<SnapshotReference>(`select company_snapshot_id as "snapshotId",snapshot_revision as "snapshotRevision" from residual_history_supersessions where month_id=$1 and user_id is null union all select s.id,s.revision from completed_month_economic_snapshots s where s.organization_id=$2 and s.completed_month=$3 and not exists (select 1 from residual_history_supersessions where month_id=$1 and user_id is null)`, [monthRow.id,org,monthRow.month]);
  const users: ResidualSupersessions["users"] = [];
  for (const subject of [...new Set(userIds)].sort()) {
    const allowed = await db.query(`select 1 from residual_recipient_results r join earnings_payees p on p.id=r.payee_id where r.revision_id=$1 and r.organization_id=$2 and p.user_id=$3 and r.availability in ('known','partial')`, [revisionId,org,subject]);
    if (!allowed.rows.length) reject("invalid");
    const { rows: [snapshot] } = await db.query<SnapshotReference>(`select user_snapshot_id as "snapshotId",snapshot_revision as "snapshotRevision" from residual_history_supersessions where month_id=$1 and user_id=$2 union all select s.id,s.revision from user_monthly_earnings_snapshots s where s.organization_id=$3 and s.user_id=$2 and s.completed_month=$4 and not exists (select 1 from residual_history_supersessions where month_id=$1 and user_id=$2)`, [monthRow.id,subject,org,monthRow.month]);
    users.push({ userId: subject, ...(snapshot ?? { snapshotId: null, snapshotRevision: null }) });
  }
  return { reportingMonth: monthRow.month, company: company ?? { snapshotId: null, snapshotRevision: null }, users };
}

export async function readResidualPreparation(db: Database, actor: ResidualActor, input: RevisionInput & { supersededUserIds?: string[] }) {
  try {
    await db.query("begin"); await authorize(db, actor); await db.query(`select residual_lock_dependencies($1)`, [actor.organizationId]); await draft(db, actor.organizationId, input);
    const snapshot = await publicationSnapshot(db, actor.organizationId, input.revisionId);
    const supersessions = await supersessionSnapshot(db, actor.organizationId, input.revisionId, input.supersededUserIds ?? []);
    await db.query("commit"); return { ...snapshot, supersessions };
  } catch (error) { await db.query("rollback").catch(() => undefined); throw error; }
}

/** Internal current-state resolver. Historical readers use retained schedule/
 * contribution scope, never this current account join. No access is granted here. */
export async function readResidualMerchantEconomics(db: Database, actor: ResidualActor, input: { merchantId: string; accountId?: string; reportingMonth: string }) {
  try {
    await db.query("begin"); await authorize(db,actor);
    await db.query(`select residual_lock_dependencies($1)`,[actor.organizationId]);
    if (!month(input.reportingMonth)) reject("invalid");
    const { rows: [risk] }=await db.query<{ merchant_id: string; source_kind: string; source_id: string; risk_tier: string | null; source_version: string }>(`select * from residual_merchant_risk($1) where merchant_id=$2`,[actor.organizationId,input.merchantId]);
    if (!risk) reject("denied");
    if (input.accountId && !(await db.query(`select 1 from merchant_accounts where id=$1 and organization_id=$2 and merchant_id=$3`,[input.accountId,actor.organizationId,input.merchantId])).rows.length) reject("denied");
    const { rows: schedules }=await db.query(`select s.*,to_jsonb(t) as term,to_jsonb(inherited) as agreement_term from residual_term_schedules s left join lateral residual_effective_term(s.organization_id,s.id,$4::date) t on true left join lateral residual_effective_term(s.organization_id,s.agreement_schedule_id,$4::date) inherited on true where s.organization_id=$1 and s.merchant_id=$2 and (s.account_id is null or s.account_id=$3) order by s.id`,[actor.organizationId,input.merchantId,input.accountId??null,input.reportingMonth]);
    await db.query("commit"); return { risk,schedules };
  } catch (error) { await db.query("rollback").catch(()=>undefined); throw error; }
}

async function lockBonusIdentities(db: Database, actor: ResidualActor, userId: string, expectedRecipientClerk?: string) {
  // Recheck current local bindings for writes, replay and receipt recovery.
  if (!actor.clerkUserId) reject("denied");
  for (const id of [...new Set([actor.userId, userId])].sort()) {
    const verified = await db.query(`select u.id from users u join organization_memberships m on m.user_id=u.id
      where m.organization_id=$1 and u.id=$2 and ${verifiedBonusUserSql}
      and (u.id<>$3::uuid or u.clerk_user_id=$4)
      and ($5::text is null or u.id<>$6::uuid or u.clerk_user_id=$5) for share of m,u`, [actor.organizationId,id,actor.userId,actor.clerkUserId,expectedRecipientClerk??null,userId]);
    if (!verified.rows.length) reject("denied");
  }
}

export async function reconcileResidualMutation(db: Database, actor: ResidualActor, requestId: string, expectedInput?: ResidualMutation): Promise<Result> {
  try {
    await db.query("begin"); await authorize(db, actor);
    const { rows: [row] } = await db.query<{ result: Record<string, Json>; input: ResidualMutation }>(`select result,input from residual_mutation_receipts where organization_id=$1 and actor_user_id=$2 and request_id=$3 and ($4::jsonb is null or input=$4::jsonb)`, [actor.organizationId, actor.userId, requestId, expectedInput ? JSON.stringify(expectedInput) : null]);
    const command = row?.input ?? expectedInput;
    if (command?.operation === "publish" || command?.operation === "prepareApproval") {
      if (!(await approvalIdentity(db, actor, true))) reject("denied");
    }
    if (command?.operation === "saveBonus" || command?.operation === "setBonusEligibility") await lockBonusIdentities(db, actor, command.userId, command.operation === "setBonusEligibility" ? command.expectedClerkUserId : undefined);
    await db.query("commit");
    return row ? { ok: true, value: row.result } : { ok: false, error: "unconfirmed" };
  } catch (error) { await db.query("rollback").catch(() => undefined); return { ok: false, error: error instanceof Rejected ? error.code : "unconfirmed" }; }
}

export async function runResidualMutation(db: Database, actor: ResidualActor, input: ResidualMutation): Promise<Result> {
  if (input.operation === "setBonusEligibility" && !validBonusEligibilityCommand(input)) return {ok:false,error:"invalid"};
  if (input.operation === "configureAccountTerms" && !validAccountSetup(input)) return {ok:false,error:"invalid"};
  if (input.operation === "setDisplayOwner" && !validDisplayOwner(input)) return {ok:false,error:"invalid"};
  if (input.operation === "setPrimaryPartner" && !validPrimaryPartnerAssignment(input)) return {ok:false,error:"invalid"};
  if (input.operation === "stageMerchantCorrection" && !validMerchantCorrection(input)) return {ok:false,error:"invalid"};
  if (["prepareApproval","reviewCalculation"].includes(input.operation) && !validApproval(input)) return { ok:false, error:"invalid" };
  if (isIntakeMutation(input) && !validIntake(input)) return {ok:false,error:"invalid"};
  if ((input.operation === "initializeMerchantTerms" || input.operation === "saveMerchantTerms" || input.operation === "saveDraftAllocation") && !validEconomicsMutation(input)) return {ok:false,error:"invalid"};
  if (isPartnerMutation(input) && !validPartnerInput(input)) return {ok:false,error:"invalid"};
  if ((input.operation === "createMerchantAccount" || input.operation === "linkLegacyAccount" || input.operation === "setAccountReference" || input.operation === "setIntakeRisk") && !validAccountMutation(input)) return { ok:false, error:"invalid" };
  try {
    await db.query("begin");
    // Serialize eligibility setters before any membership locks. This avoids
    // competing Admin setters upgrading one another's shared actor locks.
    if (input.operation === "setBonusEligibility") {
      await db.query(`select pg_advisory_xact_lock(hashtextextended($1,0))`, [`bonus-eligibility:${actor.organizationId}`]);
    }
    await authorize(db, actor, input.operation === "publish");
    if (input.operation === "setBonusEligibility") {
      await db.query(`select 1 from organization_memberships where organization_id=$1 and user_id=$2 for update`, [actor.organizationId,input.userId]);
    }
    if (input.operation === "publish" || input.operation === "prepareApproval") {
      if (!(await approvalIdentity(db, actor, true))) reject("denied");
    }
    if (input.operation === "saveBonus" || input.operation === "setBonusEligibility") {
      // Lock verified local identities and memberships through commit, including
      // replay. A report label, Owner, invitation or Partner is not identity proof.
      await lockBonusIdentities(db, actor, input.userId, input.operation === "setBonusEligibility" ? input.expectedClerkUserId : undefined);
    }
    await db.query(`select pg_advisory_xact_lock(hashtextextended($1,0))`, [`residual-request:${actor.organizationId}:${actor.userId}:${input.requestId}`]);
    const { rows: [receipt] } = await db.query<{ matches: boolean; result: Record<string, Json> }>(`select input=$4::jsonb as matches,result from residual_mutation_receipts where organization_id=$1 and actor_user_id=$2 and request_id=$3`, [actor.organizationId, actor.userId, input.requestId, JSON.stringify(input)]);
    if (receipt) {
      if (!receipt.matches) reject("conflict");
      await db.query("commit"); return { ok: true, value: receipt.result };
    }
    if (!["saveBonus", "setBonusEligibility", "prepareArtifact", "finishArtifact", "confirmArtifactCleanup"].includes(input.operation)) {
      await db.query(`select residual_lock_dependencies($1)`, [actor.organizationId]);
    }
    // Return the same JSON shape on first success, replay and reconciliation.
    const value = JSON.parse(JSON.stringify(await mutate(db, actor, input))) as Record<string, Json>;
    await db.query(`insert into residual_mutation_receipts (organization_id,actor_user_id,request_id,operation,input,result) values ($1,$2,$3,$4,$5::jsonb,$6::jsonb)`, [actor.organizationId, actor.userId, input.requestId, input.operation, JSON.stringify(input), JSON.stringify(value)]);
    await db.query("commit"); return { ok: true, value };
  } catch (error) {
    await db.query("rollback").catch(() => undefined);
    // A specific uniqueness rejection is a rolled-back collision, not a merge.
    if (["createMerchantAccount", "correctAccount", "setAccountReference", "createPartner", "linkPartnerUser"].includes(input.operation) && error && typeof error === "object" && "code" in error && error.code === "23505") return {ok:false,error:"conflict"};
    if ((isIntakeMutation(input) || input.operation === "resolveResidual" || ["configureAccountTerms", "initializeMerchantTerms", "saveMerchantTerms", "saveDraftAllocation"].includes(input.operation)) && error && typeof error === "object" && "code" in error) {
      if (error.code === "23514" || error.code === "23503" || error.code === "22003") return {ok:false,error:"invalid"};
      if (error.code === "23505" || error.code === "40P01" || error.code === "40001") return {ok:false,error:"conflict"};
    }
    // Never compensate storage or retry COMMIT based on an exception alone.
    return { ok: false, error: error instanceof Rejected ? error.code : "unconfirmed" };
  }
}

async function mutate(db: Database, actor: ResidualActor, input: ResidualMutation): Promise<Record<string, Json>> {
  if (input.operation === "configureAccountTerms") return await configureAccountTerms(db,actor,input,reject) as unknown as Record<string,Json>;
  if (input.operation === "setDisplayOwner") return await assignDisplayOwner(db,actor.organizationId,input,reject) as unknown as Record<string,Json>;
  if (input.operation === "setPrimaryPartner") return assignPrimaryPartner(db, actor.organizationId, input, reject);
  if (input.operation === "stageMerchantCorrection") return await stageMerchantCorrection(db,actor,input,reject) as Record<string,Json>;
  if (input.operation === "resolveResidual") {
    if (!validResolution(input)) return reject("invalid");
    return await mutateResolution(db,actor,input,reject,(command) => mutate(db,actor,command)) as unknown as Record<string,Json>;
  }
  if (["startReplacement","prepareReplacement","confirmReplacement"].includes(input.operation)) return await mutateReplacement(db,actor,input as ReplacementMutation,reject) as unknown as Record<string,Json>;
  if (input.operation === "normalizeOriginal") return await mutateNormalization(db,actor,input,reject) as Record<string,Json>;
  if (isIntakeMutation(input)) return await mutateIntake(db,actor,input,reject) as Record<string,Json>;
  if (input.operation === "initializeMerchantTerms" || input.operation === "saveMerchantTerms" || input.operation === "saveDraftAllocation") return await mutateEconomics(db,actor,input,reject) as unknown as Record<string,Json>;
  if (isPartnerMutation(input)) return mutatePartner(db,actor,input,reject);
  const org = actor.organizationId;
  const user = actor.userId;
  if (input.operation === "createMerchantAccount") {
    let merchantId: string;
    if ("id" in input.merchant) {
      const current=(await db.query<{ id: string; operational_revision: number }>(`select id,operational_revision from merchants where id=$1 and organization_id=$2 for update`,[input.merchant.id,org])).rows[0];
      if (!current) reject("denied");
      if (current.operational_revision!==input.merchant.expectedRevision) reject("conflict");
      merchantId=current.id;
    } else {
      const created=(await db.query<{ id: string }>(`insert into merchants(organization_id,record_origin,display_name,legal_name,status,waiting_on,intake_risk_tier) values($1,'minimal',$2,null,null,null,$3) returning id`,[org,input.merchant.displayName,input.merchant.tier])).rows[0];
      merchantId=created.id;
    }
    // One product per business, no economics profile or fabricated Application.
    await db.query(`insert into merchant_products(organization_id,merchant_id,product_type) values($1,$2,'payment_processing') on conflict(merchant_id,product_type) do nothing`,[org,merchantId]);
    const product=(await db.query<{ id: string }>(`select id from merchant_products where organization_id=$1 and merchant_id=$2 and product_type='payment_processing'`,[org,merchantId])).rows[0];
    // Provider casing is not identity. The organization dependency lock above
    // serializes this check with every account create/correction.
    const collision=await db.query(`select 1 from merchant_accounts where organization_id=$1 and lower(provider)=lower($2) and kind=$3 and namespace=$4 and identifier=$5`,[org,input.provider,input.kind,input.namespace,input.identifier]);
    if (collision.rows.length) reject("conflict");
    const after=(await db.query<Record<string,Json>>(`insert into merchant_accounts(organization_id,merchant_id,product_id,provider,kind,namespace,identifier,evidence) values($1,$2,$3,$4,$5,$6,$7,$8::jsonb) returning *`,[org,merchantId,product.id,input.provider,input.kind,input.namespace,input.identifier,JSON.stringify(input.evidence)])).rows[0];
    await db.query(`update merchants set account_authority_version=account_authority_version+1,operational_revision=operational_revision+1,updated_at=clock_timestamp() where id=$1`,[merchantId]);
    return { merchantId, before:null, after };
  }
  if (input.operation === "linkLegacyAccount") {
    const before=(await db.query<Record<string,Json>>(`select id,mid,legacy_account_id,account_authority_version,operational_revision from merchants where id=$1 and organization_id=$2 for update`,[input.merchantId,org])).rows[0];
    if (!before) reject("denied");
    if (before.operational_revision!==input.expectedRevision) reject("conflict");
    const account=(await db.query<{ identifier:string; kind:string; version:number }>(`select identifier,kind,version from merchant_accounts where id=$1 and organization_id=$2 and merchant_id=$3 for update`,[input.accountId,org,input.merchantId])).rows[0];
    if (!account) reject("denied");
    if (account.version!==input.expectedVersion) reject("conflict");
    if (account.kind!=="processor" || !/^[0-9]+$/.test(account.identifier)) reject("invalid");
    await db.query(`update merchants set mid=$2,legacy_account_id=$3,account_authority_version=account_authority_version+1,operational_revision=operational_revision+1,updated_at=clock_timestamp() where id=$1`,[input.merchantId,account.identifier,input.accountId]);
    if (before.mid!==account.identifier) await db.query(`insert into merchant_operational_history(organization_id,merchant_id,actor_user_id,field,previous_value,next_value) values($1,$2,$3,'mid',$4,$5)`,[org,input.merchantId,user,before.mid,account.identifier]);
    const after=(await db.query<Record<string,Json>>(`select id,mid,legacy_account_id,account_authority_version,operational_revision from merchants where id=$1`,[input.merchantId])).rows[0];
    return { before,after };
  }
  if (input.operation === "setAccountReference") {
    const account=(await db.query(`select 1 from merchant_accounts where id=$1 and organization_id=$2 for update`,[input.accountId,org])).rows[0];
    if (!account) reject("denied");
    const before=input.referenceId ? (await db.query<Record<string,Json>>(`select * from account_crosswalks where id=$1 and account_id=$2 and organization_id=$3 for update`,[input.referenceId,input.accountId,org])).rows[0] : null;
    if (input.referenceId && !before) reject("denied");
    if (before && before.version!==input.expectedVersion) reject("conflict");
    const after=before ? (await db.query<Record<string,Json>>(`update account_crosswalks set namespace=$2,identifier=$3,evidence=$4::jsonb,version=version+1,updated_at=clock_timestamp() where id=$1 returning *`,[input.referenceId,input.namespace,input.identifier,JSON.stringify(input.evidence)])).rows[0] : (await db.query<Record<string,Json>>(`insert into account_crosswalks(organization_id,account_id,namespace,identifier,evidence) values($1,$2,$3,$4,$5::jsonb) returning *`,[org,input.accountId,input.namespace,input.identifier,JSON.stringify(input.evidence)])).rows[0];
    return { before:before??null,after };
  }
  if (input.operation === "correctAccount") {
    if (!input.reason.trim() || !input.identifier.trim() || !input.provider.trim() || !input.namespace.trim()) reject("invalid");
    const { rows: [before] } = await db.query<Record<string, Json>>(`select * from merchant_accounts where id=$1 and organization_id=$2 for update`, [input.accountId, org]);
    if (!before) reject("denied");
    if (before.version !== input.expectedVersion) reject("conflict");
    const { rows: parents } = await db.query<Record<string, Json>>(`select id,mid,legacy_account_id,account_authority_version,operational_revision from merchants where organization_id=$1 and id=any($2::uuid[]) order by id for update`, [org,[before.merchant_id,input.merchantId]]);
    if (!parents.some(m => m.id===input.merchantId)) reject("denied");
    let productId=input.productId;
    if (productId===null) {
      await db.query(`insert into merchant_products(organization_id,merchant_id,product_type) values($1,$2,'payment_processing') on conflict(merchant_id,product_type) do nothing`,[org,input.merchantId]);
      productId=(await db.query<{id:string}>(`select id from merchant_products where organization_id=$1 and merchant_id=$2 and product_type='payment_processing'`,[org,input.merchantId])).rows[0].id;
    }
    const product = await db.query(`select 1 from merchant_products where id=$1 and merchant_id=$2 and organization_id=$3`, [productId,input.merchantId,org]);
    if (!product.rows.length) reject("denied");
    if ((await db.query(`select 1 from merchant_accounts where organization_id=$1 and lower(provider)=lower($2) and kind=$3 and namespace=$4 and identifier=$5 and id<>$6`,[org,input.provider,input.kind,input.namespace,input.identifier,input.accountId])).rows.length) reject("conflict");
    const linked = (await db.query<Record<string, Json>>(`select id,mid,legacy_account_id,account_authority_version,operational_revision from merchants where organization_id=$1 and legacy_account_id=$2 for update`, [org,input.accountId])).rows;
    // Detach before changing the immediate current-owner FK. Restore only an
    // unchanged owner's existing explicit projection; never choose a new one.
    for (const m of linked) await db.query(`update merchants set legacy_account_id=null,mid=null,account_authority_version=account_authority_version+1,operational_revision=operational_revision+1,updated_at=clock_timestamp() where id=$1`, [m.id]);
    const { rows: [after] } = await db.query<Record<string, Json>>(`update merchant_accounts set merchant_id=$3,product_id=$4,provider=$5,kind=$6,namespace=$7,identifier=$8,evidence=$9::jsonb,version=version+1,updated_at=clock_timestamp() where id=$1 and organization_id=$2 returning *`, [input.accountId,org,input.merchantId,productId,input.provider,input.kind,input.namespace,input.identifier,JSON.stringify(input.evidence)]);
    for (const m of linked) {
      if (m.id===input.merchantId && input.kind==='processor' && /^[0-9]+$/.test(input.identifier)) await db.query(`update merchants set legacy_account_id=$2,mid=$3 where id=$1`, [m.id,input.accountId,input.identifier]);
      const finalMid = m.id===input.merchantId && input.kind==='processor' && /^[0-9]+$/.test(input.identifier) ? input.identifier : null;
      if (m.mid!==finalMid) await db.query(`insert into merchant_operational_history(organization_id,merchant_id,actor_user_id,field,previous_value,next_value) values($1,$2,$3,'mid',$4,$5)`, [org,m.id,user,m.mid,finalMid]);
    }
    // Both current parents now use account authority, including an unlinked
    // destination. A same-parent correction increments once; no link is guessed.
    await db.query(`update merchants set account_authority_version=account_authority_version+1,operational_revision=operational_revision+1,updated_at=clock_timestamp() where organization_id=$1 and id=any($2::uuid[]) and not(id=any($3::uuid[]))`,[org,parents.map(m=>m.id),linked.map(m=>m.id)]);
    const projections = (await db.query<Record<string, Json>>(`select id,mid,legacy_account_id,account_authority_version,operational_revision from merchants where organization_id=$1 and id=any($2::uuid[]) order by id`, [org,parents.map(m=>m.id)])).rows;
    return { before, after, projectionsBefore: parents, projectionsAfter: projections };
  }
  if (input.operation === "clearLegacyMid" || input.operation === "setIntakeRisk") {
    if (input.operation === "clearLegacyMid" && !input.reason.trim()) reject("invalid");
    const { rows: [before] } = await db.query<Record<string, Json>>(`select id,mid,legacy_account_id,account_authority_version,intake_risk_tier,operational_revision from merchants where id=$1 and organization_id=$2 for update`, [input.merchantId,org]);
    if (!before) reject("denied");
    if (before.operational_revision!==input.expectedRevision) reject("conflict");
    if (input.operation==='setIntakeRisk') {
      const risk=(await db.query<{ source_kind: string }>(`select source_kind from residual_merchant_risk($1) where merchant_id=$2`,[org,input.merchantId])).rows[0];
      if (risk.source_kind==='profile') reject("invalid");
      await db.query(`update merchants set intake_risk_tier=$3,operational_revision=operational_revision+1,updated_at=clock_timestamp() where id=$1 and organization_id=$2`,[input.merchantId,org,input.tier]);
    } else {
      await db.query(`update merchants set mid=null,legacy_account_id=null,account_authority_version=account_authority_version+1,operational_revision=operational_revision+1,updated_at=clock_timestamp() where id=$1 and organization_id=$2`,[input.merchantId,org]);
      if (before.mid!==null) await db.query(`insert into merchant_operational_history(organization_id,merchant_id,actor_user_id,field,previous_value,next_value) values($1,$2,$3,'mid',$4,null)`,[org,input.merchantId,user,before.mid]);
    }
    const after=(await db.query<Record<string, Json>>(`select id,mid,legacy_account_id,account_authority_version,intake_risk_tier,operational_revision from merchants where id=$1`,[input.merchantId])).rows[0];
    return { before,after };
  }
  if (input.operation === "cancelTerm") {
    if (!input.reason.trim()) reject("invalid");
    const { rows: [schedule] }=await db.query<{ generation: number }>(`select generation from residual_term_schedules where id=$1 and organization_id=$2 for update`,[input.scheduleId,org]);
    if (!schedule) reject("denied");
    if (schedule.generation!==input.expectedGeneration) reject("conflict");
    const target=(await db.query<{ future:boolean; latest:boolean; cancelled:boolean }>(`select t.effective_month>date_trunc('month',current_date)::date as future, not exists(select 1 from residual_term_versions newer where newer.schedule_id=t.schedule_id and newer.effective_month=t.effective_month and newer.generation>t.generation) as latest, exists(select 1 from residual_term_cancellations c where c.term_version_id=t.id) as cancelled from residual_term_versions t where t.id=$1 and t.schedule_id=$2 and t.organization_id=$3`,[input.termVersionId,input.scheduleId,org])).rows[0];
    if (!target) reject("invalid");
    if (!target.latest || target.cancelled) reject("conflict");
    if (!target.future) reject("invalid");
    const { rows: [cancelled] }=await db.query<Record<string, Json>>(`insert into residual_term_cancellations(organization_id,schedule_id,term_version_id,generation,actor_user_id,reason) values($1,$2,$3,$4,$5,$6) returning *`,[org,input.scheduleId,input.termVersionId,schedule.generation+1,user,input.reason]);
    return { cancellation: cancelled };
  }
  if (input.operation === "startDraft") {
    if (!month(input.month)) reject("invalid");
    await db.query(`select residual_lock_month($1,$2::date)`, [org, input.month]);
    const { rows: [m] } = await db.query<{ id: string }>(`insert into residual_months (organization_id,reporting_month) values ($1,$2) on conflict (organization_id,reporting_month) do update set reporting_month=excluded.reporting_month returning id`, [org, input.month]);
    const { rows: [existing] } = await db.query<{ id: string; generation: number }>(`select id,generation from residual_revisions where month_id=$1 and status='draft'`, [m.id]);
    if (existing) return { revisionId: existing.id, generation: existing.generation };
    const { rows: [created] } = await db.query<{ id: string }>(`insert into residual_revisions (organization_id,month_id,revision,parent_approved_revision_id) select $1,$2,coalesce(max(revision),0)+1,(select published_revision_id from residual_months where id=$2) from residual_revisions where month_id=$2 returning id`, [org, m.id]);
    return { revisionId: created.id, generation: 0 };
  }
  if (input.operation === "setBonusEligibility") {
    const { rows: [before] } = await db.query<{ eligible: boolean }>(`select bonus_eligible as eligible from organization_memberships where organization_id=$1 and user_id=$2 for update`, [org,input.userId]);
    if (!before) reject("denied");
    if (before.eligible !== input.expectedEligible) reject("conflict");
    await db.query(`update organization_memberships set bonus_eligible=$3,updated_at=clock_timestamp() where organization_id=$1 and user_id=$2`, [org,input.userId,input.eligible]);
    return { userId: input.userId, before, after: { eligible: input.eligible }, reason: input.reason };
  }
  if (input.operation === "saveBonus") {
    if (!month(input.month) || !cents(input.cents) || !Number.isSafeInteger(input.expectedRevision) || input.expectedRevision < 0) reject("invalid");
    const { rows: [membership] } = await db.query<{ eligible: boolean }>(`select bonus_eligible as eligible from organization_memberships where organization_id=$1 and user_id=$2 for share`, [org, input.userId]);
    if (!membership) reject("denied");
    await db.query(`select pg_advisory_xact_lock(hashtextextended($1,0))`, [`bonus:${org}:${input.userId}:${input.month}`]);
    const { rows: [current] } = await db.query<{ id: string; revision: number; cents: string }>(`select id,revision,cents::text from user_bonus_revisions where organization_id=$1 and user_id=$2 and bonus_month=$3 order by revision desc limit 1`, [org, input.userId, input.month]);
    // Only persisted state exempts a correction. Receipt replay already returned
    // above, so removal cannot strand an acknowledged or lost-response commit.
    if (!current && !membership.eligible) reject("denied");
    if ((current?.revision ?? 0) !== input.expectedRevision || input.expectedRevision >= 2147483647) reject("conflict");
    const { rows: [row] } = await db.query<{ id: string; revision: number; cents: string; createdAt: string; publishedAt: string }>(`insert into user_bonus_revisions (organization_id,user_id,bonus_month,revision,cents,actor_user_id,request_id) values ($1,$2,$3,$4,$5,$6,$7) returning id,revision,cents::text,created_at::text as "createdAt",published_at::text as "publishedAt"`, [org, input.userId, input.month, input.expectedRevision + 1, input.cents, user, input.requestId]);
    return { bonusId: row.id, revision: row.revision, before: current ?? null, after: row, month: input.month, userId: input.userId };

  }
  if (input.operation === "prepareArtifact") {
    if (!/^[a-f0-9]{64}$/.test(input.checksum) || !/^\d{1,18}$/.test(input.sizeBytes) || BigInt(input.sizeBytes) <= BigInt(0) || !input.storageKey.startsWith(`residuals/${org}/${input.requestId}/`)) reject("invalid");
    const { rows: [row] } = await db.query<{ id: string }>(`insert into residual_artifacts (organization_id,actor_user_id,request_id,kind,month_id,revision_id,payee_id,schedule_id,term_version_id,input_generation,storage_key,checksum,filename,mime_type,size_bytes) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) returning id`, [org,user,input.requestId,input.kind,input.monthId??null,input.revisionId??null,input.payeeId??null,input.scheduleId??null,input.termVersionId??null,input.inputGeneration??null,input.storageKey,input.checksum,input.filename,input.mimeType,input.sizeBytes]);
    return { artifactId: row.id };
  }
  if (input.operation === "finishArtifact" || input.operation === "confirmArtifactCleanup") {
    const { rows: [artifact] } = await db.query<{ status: string; kind: string; request_id: string }>(`select status,kind,request_id from residual_artifacts where id=$1 and organization_id=$2 and actor_user_id=$3 for update`, [input.artifactId, org,user]);
    if (!artifact) reject("denied");
    if (input.operation === "confirmArtifactCleanup") {
      if (artifact.status !== "abandoned") reject("conflict");
      await db.query(`update residual_artifacts set cleanup_confirmed_at=clock_timestamp() where id=$1`, [input.artifactId]);
      return { artifactId: input.artifactId, status: "abandoned" };
    }
    if (artifact.status !== "pending") reject("conflict");
    if (artifact.kind === "package" && input.outcome === "committed") {
      if (!input.manifest || !input.manifest.supersessions || !Array.isArray(input.manifest.supersededUserIds) || !/^[a-f0-9]{64}$/.test(input.manifest.inputDigest)) reject("invalid");
      const keys = new Set<string>();
      for (const key of ["summary","accountRevenue","recipientEarnings","unresolvedExcluded"] as const) {
        const file = input.manifest![key];
        if (file && keys.has(file.storageKey)) reject("invalid");
        if (file) keys.add(file.storageKey);
        if (!file || !file.storageKey.startsWith(`residuals/${org}/${artifact.request_id}/`) || !/^[a-f0-9]{64}$/.test(file.checksum) || !/^\d{1,18}$/.test(file.sizeBytes) || BigInt(file.sizeBytes) <= BigInt(0)) reject("invalid");
      }
    }
    await db.query(`update residual_artifacts set status=$2,committed_at=case when $2='committed' then clock_timestamp() end,manifest=$3::jsonb,updated_at=clock_timestamp() where id=$1`, [input.artifactId,input.outcome,JSON.stringify(input.manifest??null)]);
    return { artifactId: input.artifactId, status: input.outcome };
  }
  const rev = await draft(db, org, input);
  if (input.operation === "reviewCalculation") {
    const review=(await readMonthResults(db,actor,rev.month,true))?.draft;
    if (!review || !matchesReview(review,input) || !review.current || !review.reviewRequired?.includes(input.merchantId)) return reject("conflict");
    const savedDigest=(await db.query<{digest:string}>("select results->>'foundationDependencyDigest' as digest from residual_revisions where id=$1 and organization_id=$2",[rev.id,org])).rows[0].digest;
    return {revisionId:rev.id,merchantId:input.merchantId,calculationRequestId:input.calculationRequestId,reviewedCalculationDependencyDigest:savedDigest};
  }
  if (input.operation === "prepareApproval") {
    const review = (await readMonthResults(db,actor,rev.month,true))?.draft;
    if (!review || !matchesReview(review,input) || !review.current || !review.readiness.ready || !review.package) return reject("conflict");
    const snapshot = await publicationSnapshot(db,org,rev.id);
    const users = (await db.query<{ id: string }>(`select distinct p.user_id as id from residual_recipient_results r join earnings_payees p on p.id=r.payee_id and p.organization_id=r.organization_id where r.revision_id=$1 and r.organization_id=$2 and p.user_id is not null and r.availability in ('known','partial') order by p.user_id`,[rev.id,org])).rows.map(x=>x.id);
    const supersessions = await supersessionSnapshot(db,org,rev.id,users);
    const identity = await approvalIdentity(db,actor,true);
    if (!identity) return reject("denied");
    const at = (await db.query<{ at: string }>("select clock_timestamp()::text as at")).rows[0].at;
    review.status="approved";
    review.asOf=at;
    review.package.asOf=at;
    review.approval={requestId:input.requestId,userId:user,name:identity.name,at};
    return JSON.parse(JSON.stringify({ review, inputDigest:snapshot.inputDigest, supersessions, supersededUserIds:users })) as Record<string,Json>;
  }
  if (input.operation === "prepareCalculation") {
    const calculationInputs=await readCalculationInputs(db,org,rev.id,rev.month);
    if ((await db.query(`select 1 from residual_term_baselines b join residual_term_schedules s on s.id=b.schedule_id where b.revision_id=$1 and residual_baseline_changed(b.organization_id,b.revision_id,b.schedule_id) limit 1`,[rev.id])).rows.length) return reject("conflict");
    if ((await unresolvedTermChanges(db,org,rev.id,calculationInputs)).length) return reject("conflict");
    const explicitReviews=(await db.query<{merchant:string}>(`select p.input->>'merchantId' as merchant from residual_mutation_receipts p join residual_revisions r on r.id=$2 where p.organization_id=$1 and p.operation='saveDraftAllocation' and p.input->>'revisionId'=$2::text and p.result->>'requiresReview'='true' and (p.result->>'reviewedCalculationRequestId') is not distinct from (r.results->>'reviewedCalculationRequestId')`,[org,rev.id])).rows.map(x=>x.merchant);
    const reviewRequired=[...new Set([...(await pendingTermReviews(db,org,rev.id)),...(await termChanges(db,org,rev.id,calculationInputs)).changed,...explicitReviews])];
    const snapshot=await publicationSnapshot(db,org,rev.id,false);
    const preparation={ requestId: input.requestId, generation: rev.generation, dependencies: snapshot.dependencies, reviewRequired };
    await db.query(`update residual_revisions set calculated_generation=null,results=jsonb_build_object('foundationPreparation',$2::jsonb,'reviewedCalculationRequestId',results->'reviewedCalculationRequestId') where id=$1`,[rev.id,JSON.stringify(preparation)]);
    return { preparationId: input.requestId, reviewRequired, generation: rev.generation, dependencies: snapshot.dependencies, inputs: snapshot.data as Json, calculationInputs: await readCalculationInputs(db,org,rev.id,rev.month) as unknown as Json };
  }
  if (input.operation === "captureTerms") {
    const { rows: schedules } = await db.query<{ id: string; generation: number; agreement_schedule_id: string | null }>(`select id,generation,agreement_schedule_id from residual_term_schedules where organization_id=$1 and (id=any($2::uuid[]) or id in (select agreement_schedule_id from residual_term_schedules where organization_id=$1 and id=any($2::uuid[]))) order by id for update`, [org, input.scheduleIds]);
    if (input.scheduleIds.some(id => !schedules.some(s => s.id === id))) reject("denied");
    for (const schedule of schedules) {
      await db.query(`insert into residual_term_baselines (organization_id,revision_id,schedule_id,generation,term_version_id) values ($1,$2,$3,$4,(select id from residual_effective_term($1,$3,$5::date))) on conflict (revision_id,schedule_id) do update set generation=excluded.generation,term_version_id=excluded.term_version_id`, [org,rev.id,schedule.id,schedule.generation,rev.month]);
    }
  } else if (input.operation === "stageAllocation") {
    if (input.effectiveMonth !== rev.month || !input.reason.trim()) reject("invalid");
    const before=(await db.query<Record<string, Json>>(`select * from residual_allocation_changes where revision_id=$1 and schedule_id=$2`,[rev.id,input.scheduleId])).rows[0] ?? null;
    const t=input.terms;
    if(t.mode === "source_payout") {
      if(input.intent !== "month_only" || !validMonthOnlyTerms({mode:t.mode,basis:t.basis,rate:t.rate??null,low_rate:t.lowRate??null,moderate_rate:t.moderateRate??null,high_rate:t.highRate??null,monthly_cents:t.monthlyCents??null})) reject("invalid");
      const scoped=await db.query(`select 1 from residual_term_schedules s join merchant_accounts a on a.id=s.account_id and a.organization_id=s.organization_id and a.merchant_id=s.merchant_id where s.id=$1 and s.organization_id=$2 and s.payee_id is not null and s.component='primary' and a.provider='CardConnect / Fiserv' and a.kind='processor'`,[input.scheduleId,org]);
      if(!scoped.rows.length) reject("invalid");
    }
    for(const v of [t.rate,t.lowRate,t.moderateRate,t.highRate]) if(v!==undefined && !decimal(v)) reject("invalid");
    if(t.monthlyCents!==undefined && !cents(t.monthlyCents)) reject("invalid");
    await db.query(`insert into residual_allocation_changes (organization_id,revision_id,schedule_id,intent,effective_month,mode,rate,low_rate,moderate_rate,high_rate,monthly_cents,reason,actor_user_id,basis,replaces_term_version_id) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) on conflict (revision_id,schedule_id) do update set intent=excluded.intent,effective_month=excluded.effective_month,basis=excluded.basis,replaces_term_version_id=excluded.replaces_term_version_id,mode=excluded.mode,rate=excluded.rate,low_rate=excluded.low_rate,moderate_rate=excluded.moderate_rate,high_rate=excluded.high_rate,monthly_cents=excluded.monthly_cents,reason=excluded.reason,actor_user_id=excluded.actor_user_id`, [org,rev.id,input.scheduleId,input.intent,input.effectiveMonth,t.mode,t.rate??null,t.lowRate??null,t.moderateRate??null,t.highRate??null,t.monthlyCents??null,input.reason,user,t.basis,input.replacesTermVersionId]);
    const after=(await db.query<Record<string, Json>>(`select * from residual_allocation_changes where revision_id=$1 and schedule_id=$2`,[rev.id,input.scheduleId])).rows[0];
    return { ...await generation(db,rev.id), before, after };
  } else if (input.operation === "adjustment") {
    if (!cents(input.cents) || !input.reason.trim()) reject("invalid");
    await db.query(`insert into residual_adjustments (organization_id,revision_id,payee_id,merchant_id,cents,reason,actor_user_id) values ($1,$2,$3,$4,$5,$6,$7)`, [org,rev.id,input.payeeId,input.merchantId,input.cents,input.reason,user]);
  } else if (input.operation === "persistCalculation") {
    const { rows: [saved] }=await db.query<{ results: { foundationPreparation?: { requestId: string; generation: number; dependencies: Json; reviewRequired?: string[] } } }>(`select results from residual_revisions where id=$1`,[rev.id]);
    const preparation=saved.results?.foundationPreparation;
    if (!preparation || preparation.requestId!==input.preparationId || preparation.generation!==rev.generation || !(await db.query<{ current: boolean }>("select residual_dependencies_current($1,$2,$3::jsonb) as current",[org,rev.id,JSON.stringify(preparation.dependencies)])).rows[0].current) return reject("conflict");

    if (!input.calculationVersion.trim()) reject("invalid");
    await db.query(`delete from residual_recipient_results where revision_id=$1`, [rev.id]);
    for (const result of input.recipients) {
      if (result.preciseAmount !== null && !/^-?\d{1,80}(\.\d{1,160})?$/.test(result.preciseAmount)) reject("invalid");
      await db.query(`insert into residual_recipient_results (organization_id,revision_id,payee_id,precise_amount,rounded_cents,availability,detail) values ($1,$2,$3,$4::numeric,round($4::numeric*100)::bigint,$5,$6::jsonb)`, [org,rev.id,result.payeeId,result.preciseAmount,result.availability,JSON.stringify(result.detail)]);
    }
    await db.query(`update residual_revisions set calculated_generation=generation,calculation_version=$2,results=$3::jsonb where id=$1`, [rev.id,input.calculationVersion,JSON.stringify({ ...input.summary, reviewedCalculationRequestId: input.requestId, foundationDependencies: preparation.dependencies, reviewRequired: preparation.reviewRequired ?? [] })]);
    const dependencies = await publicationSnapshot(db, org, rev.id, false);
    await db.query(`update residual_revisions set results=jsonb_set(results,'{foundationDependencyDigest}',to_jsonb($2::text)) where id=$1`, [rev.id,dependencies.dependencyDigest]);
    return { ...await generation(db, rev.id), inputDigest: (await publicationSnapshot(db, org, rev.id)).inputDigest };
  } else if (input.operation === "publish") {
    const prepared = (await db.query<{ result: ApprovalPreparation; input: ApprovalCommand }>(`select result,input from residual_mutation_receipts where organization_id=$1 and actor_user_id=$2 and request_id=$3 and operation='prepareApproval'`,[org,user,input.approvalRequestId ?? null])).rows[0];
    if (!prepared || prepared.input.revisionId!==rev.id || prepared.input.expectedGeneration!==rev.generation) return reject("conflict");
    const current = (await readMonthResults(db,actor,rev.month,true))?.draft;
    if (!current || !current.readiness.ready || !current.current || !matchesReview(current,prepared.input)) return reject("conflict");
    const snapshot = await publicationSnapshot(db, org, rev.id);
    const { rows: baselines } = await db.query<{ schedule_id: string; generation: number; changed: boolean }>(`select b.schedule_id,b.generation,residual_baseline_changed(b.organization_id,b.revision_id,b.schedule_id) as changed from residual_term_baselines b join residual_term_schedules s on s.id=b.schedule_id where b.revision_id=$1 order by s.id for update of s`, [rev.id]);
    if (baselines.some(b => b.changed)) reject("conflict");
    const { rows: [artifact] } = await db.query<{ manifest: PackageManifest; checksum:string; size_bytes:string; filename:string }>(`select manifest,checksum,size_bytes::text,filename from residual_artifacts where id=$1 and organization_id=$2 and revision_id=$3 and status='committed' and kind='package' and input_generation=$4 and actor_user_id=$5 for share`, [input.packageArtifactId,org,rev.id,rev.generation,user]);
    if (!artifact || artifact.manifest.inputDigest !== snapshot.inputDigest || canonical([...new Set(artifact.manifest.supersededUserIds)].sort()) !== canonical([...new Set(input.supersededUserIds)].sort())) reject("conflict");
    if (prepared.result.inputDigest !== snapshot.inputDigest || canonical(artifact.manifest.approval)!==canonical(prepared.result.review.approval)) return reject("conflict");
    const expectedPackage=buildResidualPackage(prepared.result.review);
    if (artifact.checksum!==expectedPackage.checksum || artifact.size_bytes!==expectedPackage.sizeBytes || artifact.filename!==expectedPackage.filename) return reject("conflict");
    const expectedFiles=expectedPackage.files;
    const keys=Object.fromEntries(expectedFiles.map(f=>[f.role,artifact.manifest[f.role].storageKey])) as Record<typeof expectedFiles[number]["role"],string>;
    const proofs=packageFileProofs(expectedFiles,keys);
    for (const file of expectedFiles) if(canonical(proofs[file.role])!==canonical(artifact.manifest[file.role])) return reject("conflict");
    const supersessions = await supersessionSnapshot(db, org, rev.id, input.supersededUserIds);
    if (canonical(artifact.manifest.supersessions) !== canonical(supersessions)) reject("conflict");
    await db.query(`insert into residual_term_versions (organization_id,schedule_id,effective_month,generation,source_revision_id,mode,rate,low_rate,moderate_rate,high_rate,monthly_cents,actor_user_id,reason,basis,replaces_term_version_id) select c.organization_id,c.schedule_id,c.effective_month,s.generation+1,c.revision_id,c.mode,c.rate,c.low_rate,c.moderate_rate,c.high_rate,c.monthly_cents,$2,c.reason,c.basis,c.replaces_term_version_id from residual_allocation_changes c join residual_term_schedules s on s.id=c.schedule_id where c.revision_id=$1 and c.intent='recurring' order by c.schedule_id`, [rev.id,user]);
    await db.query(`update residual_revisions set status='approved',package_artifact_id=$2,approved_by_user_id=$3,approved_at=$4::timestamptz where id=$1`, [rev.id,input.packageArtifactId,user,prepared.result.review.approval!.at]);
    // Preserve existing boundary when publishing a corrected revision; never rewrite history.
    await db.query(`insert into residual_history_supersessions (organization_id,revision_id,month_id,company_snapshot_id,snapshot_revision) select $1,$2,$3,s.id,s.revision from (select 1) seed left join completed_month_economic_snapshots s on s.organization_id=$1 and s.completed_month=$4 on conflict do nothing`, [org,rev.id,rev.month_id,rev.month]);
    for (const subject of [...new Set(input.supersededUserIds)].sort()) {
      await db.query(`insert into residual_history_supersessions (organization_id,revision_id,month_id,user_id,user_snapshot_id,snapshot_revision) select $1,$2,$3,$4,s.id,s.revision from (select 1) seed left join user_monthly_earnings_snapshots s on s.organization_id=$1 and s.user_id=$4 and s.completed_month=$5 on conflict do nothing`, [org,rev.id,rev.month_id,subject,rev.month]);
    }
    await db.query(`update residual_months set published_revision_id=$2,updated_at=clock_timestamp() where id=$1`, [rev.month_id,rev.id]);
    return { revisionId: rev.id, packageArtifactId: input.packageArtifactId };
  }
  return generation(db, rev.id);
}
