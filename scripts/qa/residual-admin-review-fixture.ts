import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { ApplicationPromotionDatabase as Database } from "@/modules/applications/application-promotion-write";
import { runResidualMutation, residualDigest, type ResidualMutation } from "@/modules/residuals/foundation";
import { CATALOG } from "@/modules/residuals/intake-contracts";
import { sourceReview } from "@/modules/residuals/other-processors";
import { emptyTerms } from "@/modules/residuals/economics-contracts";
import { readMonthResults } from "@/modules/residuals/results-queries";
import { calculateDraft } from "@/modules/residuals/calculation-service";
import { uploadOriginal } from "@/modules/residuals/intake-storage";
import { normalizeOriginal } from "@/modules/residuals/normalization";
import { previewUpload } from "@/modules/residuals/upload-preview";
import type { ResolutionCommand } from "@/modules/residuals/resolution-contracts";
import { replacementCsv } from "./residual-replacement-fixture";
import { standardRows, standardXlsx } from "./residual-standard-fixture-data";
import { otherWorkbook } from "./other-processors-fixture";

/** Synthetic data only. Caller verifies Development, exact catalog clone and owned Blob prefix. */
export async function adminReviewFixture(db: Database, org: string, user: string, exercise = false) {
  const target = (await db.query("select current_setting('neon.branch_id',true) branch,current_schema() schema")).rows[0];
  assert.ok(process.env.QA_NEON_BRANCH_ID, "Explicit QA branch required");
  assert.equal(target.branch, process.env.QA_NEON_BRANCH_ID);
  assert.match(String(target.schema), /^qa_987_admin_a_/);
  const actor = { organizationId: org, userId: user };
  const run = (input: ResidualMutation) => runResidualMutation(db, actor, input);
  const ok = async (input: ResidualMutation) => { const r = await run(input); assert(r.ok, JSON.stringify(r)); return r.value; };
  const merchant = randomUUID(), unconfigured = randomUUID();
  for (const [id, name] of [[merchant, "987 Continuing Company"], [unconfigured, "987 Partner Setup Required"]])
    await db.query("insert into merchants(id,organization_id,display_name,record_origin,intake_risk_tier,status,waiting_on) values($1,$2,$3,'minimal','low',null,null)", [id, org, name]);
  await ok({ operation: "createMerchantAccount", requestId: randomUUID(), merchant: { id: merchant, expectedRevision: 0 }, provider: "Authorize.Net", kind: "gateway", namespace: "gateway_id", identifier: "987COMPANY", reason: "987 synthetic continuing company account", evidence: { source: "Synthetic QA" } });
  const companyAccount = String((await db.query("select id from merchant_accounts where merchant_id=$1", [merchant])).rows[0].id);
  // Persisted ordinary company terms; no residual-month approval or publication.
  await ok({ operation: "configureAccountTerms", requestId: randomUUID(), merchantId: merchant, accountId: companyAccount, kind: "company", payeeId: null, expectedGeneration: 0, effectiveMonth: "2026-07-01", preserveFromMonth: null, expectedScheduleId: null, expectedTimelineDigest: residualDigest([]), terms: emptyTerms("no_residual"), reason: "987 synthetic company agreement" });
  const months: {month:string;revisionId:string;generation:number;knownRevenue:string;unknownRevenueCount:number;issues:unknown[]}[] = [];
  let previewSource = "", previewRevision = "";
  for (const month of ["2026-07-01", "2026-08-01", "2026-09-01", "2026-10-01"]) {
    const revisionId = String((await ok({ operation: "startIntake", requestId: randomUUID(), month, change: false })).revisionId);
    const view = async () => {
      const rows = (await db.query<{generation:number;id:string;mapping:{catalogId:string};reportScope:string}>(`select r.generation,s.id,d.mapping,s.report_scope as "reportScope" from residual_revisions r join residual_revision_sources s on s.revision_id=r.id join residual_report_definitions d on d.id=s.definition_id where r.id=$1`,[revisionId])).rows;
      return {generation:rows[0].generation,sources:rows};
    };
    const source = async (family: string) => {
      let s = (await view()).sources.find(s => s.mapping.catalogId === family);
      if (!s) { const c = CATALOG.find(c=>c.id===family)!; await ok({operation:"addIntakeScope",requestId:randomUUID(),revisionId,expectedGeneration:(await view()).generation,catalogId:family,provider:c.provider,reportScope:c.scope,role:"revenue",format:c.formats[0]}); s=(await view()).sources.find(s=>s.mapping.catalogId===family); }
      assert(s); return s;
    };
    const attach = async (family: string, filename: string, bytes: Buffer) => {
      const s = await source(family);
      const up = await uploadOriginal(db, actor, month, { requestId: randomUUID(), revisionId, expectedGeneration: (await view()).generation, sourceId: s.id, filename, bytes }); assert(up.ok, JSON.stringify(up));
      const norm = await normalizeOriginal(db, actor, month, { requestId: randomUUID(), revisionId, expectedGeneration: (await view()).generation, sourceId: s.id }); assert(norm.ok, JSON.stringify(norm));
    };
    const authRows = [["987COMPANY", month === "2026-10-01" ? "100" : "0"]];
    if (month === "2026-07-01") authRows.push(["987JULYUNKNOWN", ""]);
    if (month === "2026-08-01") authRows.push(["987IDENTITY", "9.25"], ["987IDENTITY", "0"]);
    const auth = Buffer.from(authRows.map(([id, amount], i) => {const data = replacementCsv(month, id, amount).toString(); return i ? data.split("\r\n").slice(1).join("\r\n") : data;}).join(""));
    await attach("authnet", "987-synthetic-gateway.csv", auth);
    if (month === "2026-09-01") {
      const rows = standardRows("nexio", month, ["", "", ""]);
      rows.slice(1).forEach((r, i) => { r[rows[0].indexOf("Account ID")] = `987NEXIO${i}`; });
      await attach("nexio", "987-three-unknown-nexio.xlsx", standardXlsx(rows));
    }
    if (month === "2026-08-01") {
      const rows = standardRows("tsys", month, ["0", "0", "5"]);
      rows.slice(1).forEach((r, i) => { r[rows[0].indexOf("Account ID")] = `987DUP${i}`; });
      await attach("tsys", "987-native-authority.xlsx", standardXlsx(rows));
      await attach("other-processors", "987-other-processors.xlsx", otherWorkbook([["987DUP0", "987 zero duplicate A", month, "TSYS", "", "", "0"], ["987DUP1", "987 zero duplicate B", month, "TSYS", "", "", "0"], ["987DUP2", "987 nonzero duplicate", month, "TSYS", "", "", "5"]]));
    }
    // Explicit synthetic file exclusions isolate the real row causes; they are not treated as complete financial amounts.
    await db.query("update residual_revision_sources set disposition='excluded',reason='987 synthetic unused source' where revision_id=$1 and artifact_id is null", [revisionId]);
    if (month === "2026-10-01") {
      await ok({ operation: "addIntakeScope", requestId: randomUUID(), revisionId, expectedGeneration: (await view()).generation, catalogId: "authnet", provider: "Authorize.Net", reportScope: "987 pre-attach preview", role: "revenue", format: "csv" });
      previewSource = (await view()).sources.find(s => s.reportScope === "987 pre-attach preview")!.id; previewRevision = revisionId;
    }
    let r = (await readMonthResults(db, actor, month))!.draft!;
    if (month === "2026-07-01") {
      const unknown = r.evidence.find(e => e.identifier === "987JULYUNKNOWN")!;
      await ok({ operation: "resolveResidual", requestId: randomUUID(), revisionId, expectedGeneration: r.generation, dependencyDigest: r.dependencyDigest, contributionIds: [unknown.id], action: "exclude_revenue", reason: "987 synthetic July recorded unknown and explicit exclusion; do not invent zero" });
      r = (await readMonthResults(db, actor, month))!.draft!;
    }
    const calc = await calculateDraft(db, actor, { requestId: randomUUID(), preparationRequestId: randomUUID(), revisionId, expectedGeneration: r.generation }); assert(calc.ok, JSON.stringify(calc));
    r = (await readMonthResults(db, actor, month))!.draft!;
    if (month === "2026-09-01") assert.equal(r.summary.unknownRevenueCount, 3);
    console.log("987 fixture seeded",exercise?"core":"browser",month);
    months.push({month,revisionId,generation:r.generation,knownRevenue:r.summary.knownRevenue,unknownRevenueCount:r.summary.unknownRevenueCount,issues:r.summary.issues});
  }
  const checks: string[] = [];
  if (exercise) {
    const month = "2026-08-01";
    const result = async () => (await readMonthResults(db, actor, month))!.draft!;
    const base = async (ids: string[]) => {const r = await result(); return { operation: "resolveResidual" as const, requestId: randomUUID(), revisionId: r.revisionId, expectedGeneration: r.generation, dependencyDigest: r.dependencyDigest, contributionIds: ids, reason: "987 synthetic explicit guarded review" };};
    const snapshot = async () => {
      const names = ["residual_revisions","residual_revision_sources","residual_contributions","residual_decisions","residual_mutation_receipts","residual_artifacts","residual_allocation_changes","residual_term_versions","merchant_accounts"];
      const rows: Record<string,unknown> = {};
      for (const name of names) rows[name] = (await db.query(`select to_jsonb(t) row from ${name} t where organization_id=$1 order by to_jsonb(t)::text`, [org])).rows;
      return JSON.stringify(rows);
    };
    const october = months.find(m => m.month === "2026-10-01")!;
    const ptarget = {revisionId:previewRevision,sourceId:previewSource,expectedGeneration:october.generation,filename:"987-preview.csv",bytes:replacementCsv("2026-10-01","987PRIVATE","")};
    const beforePreview = await snapshot();
    const p = await previewUpload(db, actor, "2026-10-01", ptarget); assert(p.ok); assert.equal(p.value.missingAmounts,1); assert.equal(p.value.rows,1);
    for (const [who, t, m] of [[{...actor,userId:randomUUID()},ptarget,"2026-10-01"],[{...actor,organizationId:randomUUID()},ptarget,"2026-10-01"],[actor,{...ptarget,expectedGeneration:ptarget.expectedGeneration+1},"2026-10-01"],[actor,ptarget,"2026-09-01"]] as const)
      assert.deepEqual(await previewUpload(db,who,m,t),{ok:false,error:"denied"});
    assert.equal(await snapshot(), beforePreview, "authorized and denied previews persist nothing");
    checks.push("real SQL preview ownership/generation/month/Admin guards; all financial and receipt/artifact state unchanged");
    let r = await result();
    const candidates = r.summary.contributions.filter(c => c.sourceTreatment?.pending && r.inputs.lines.find(e=>e.id===c.id)?.sourceIdentity?.family === "other-processors");
    const pairs = candidates.map(c => ({ contributionId:c.id, counterpartId:sourceReview(r.inputs.lines.find(l=>l.id===c.id)!,r.inputs.lines,r.inputs.decisions)!.candidates[0].id }));
    assert.equal(pairs.length,3);
    const zeros = pairs.filter(pair=>r.summary.contributions.find(c=>c.id===pair.contributionId)!.amount === "0"); assert.equal(zeros.length,2);
    const good: ResolutionCommand = {...await base(zeros.map(p=>p.contributionId)),action:"review_duplicates",counterparts:zeros};
    const beforeGuard = await snapshot();
    const bad = {...await base(pairs.map(p=>p.contributionId)),action:"review_duplicates" as const,counterparts:pairs};
    assert.deepEqual(await run(bad),{ok:false,error:"invalid"});
    assert.deepEqual(await run({...good,requestId:randomUUID(),counterparts:zeros.map((p,i)=>i?{...p,counterpartId:randomUUID()}:p)}),{ok:false,error:"invalid"});
    assert.deepEqual(await run({...good,requestId:randomUUID(),expectedGeneration:good.expectedGeneration+1}),{ok:false,error:"conflict"});
    assert.equal(await snapshot(),beforeGuard,"nonzero/invalid counterpart/stale reject atomically including receipts");
    const accepted = await run(good); assert(accepted.ok,JSON.stringify(accepted)); assert.deepEqual(await run(good),accepted,"exact retry is idempotent");
    const decisions=(await db.query("select * from residual_decisions where revision_id=$1 and contribution_id=any($2::uuid[])",[good.revisionId,good.contributionIds])).rows;
    assert.equal(decisions.length,2); assert(decisions.every(d=>d.evidence.scope==="overlap"&&d.evidence.sourceReview.action==="duplicate"));
    assert.deepEqual(await run({...good,requestId:randomUUID()}),{ok:false,error:"conflict"});
    checks.push("two explicit zero duplicates retain per-line counterpart/fingerprint/reason; nonzero/stale/wrong counterpart reject atomically; exact retry idempotent");
    r=await result(); const identity=r.evidence.filter(e=>e.identifier==="987IDENTITY"); assert.equal(identity.length,2);
    const link:ResolutionCommand={...await base(identity.map(e=>e.id)),action:"link",account:{merchant:{id:unconfigured,expectedRevision:0}},earnings:"change"};
    const termsBefore=JSON.stringify((await db.query("select * from residual_term_versions where organization_id=$1 order by id",[org])).rows);
    await ok(link); r=await result();
    assert(identity.every(e=>r.evidence.find(x=>x.id===e.id)?.merchantId===unconfigured));
    assert(identity.some(e=>r.summary.issues.some(i=>i.contributionId===e.id)),"identity-only leaves genuine setup obligations");
    assert.equal(JSON.stringify((await db.query("select * from residual_term_versions where organization_id=$1 order by id",[org])).rows),termsBefore);
    assert.equal((await db.query("select count(*)::int n from residual_allocation_changes where organization_id=$1",[org])).rows[0].n,0);
    checks.push("identity-only exact group links without invented terms; genuine Partner setup remains unresolved");
  }
  const september = months.find(m=>m.month==="2026-09-01")!;
  assert.equal((await db.query("select count(*)::int n from residual_contributions where revision_id=$1 and amount is null",[september.revisionId])).rows[0].n,3);
  assert.equal((await db.query("select count(*)::int n from residual_months where organization_id=$1 and published_revision_id is not null",[org])).rows[0].n,0);
  return {merchant,companyAccount,unconfigured,previewSource,previewRevision,months,checks};
}
