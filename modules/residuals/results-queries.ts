import "server-only";
import { readFrozenPublishedRevision } from "./published-authority";
import { unresolvedTermChanges, pendingTermReviews } from "./approval-terms";
import type { ApplicationPromotionDatabase as Database } from "@/modules/applications/application-promotion-write";
import type { ResidualActor } from "./foundation";
import { residualDigest } from "./foundation";
import { readCalculationInputs } from "./economics-queries";
import { calculateResiduals, type CalculationInput } from "./calculator";
import type { ResidualResult, MonthResults } from "./results-contracts";
import { validMonth } from "./intake-contracts";
import { payoutReviews } from "./payout-review";
import { isSettledZeroCompanyResult } from "./result-review";

/** All fields and package dependencies are captured in one read-only snapshot. */
export async function readMonthResults(
  db: Database,
  actor: ResidualActor,
  month: string,
  withinTransaction = false,
): Promise<MonthResults | null> {
  if (!validMonth(month)) return null;
  if (!withinTransaction)
    await db.query("begin isolation level repeatable read read only");
  try {
    const org = actor.organizationId;
    if (
      !(
        await db.query(
          `select 1 from organization_memberships where organization_id=$1 and user_id=$2 and status='active' and role='admin'`,
          [org, actor.userId],
        )
      ).rows.length
    ) {
      if (!withinTransaction) await db.query("rollback");
      return null;
    }
    const revisions = (
      await db.query<{
        id: string;
        revision: number;
        month: string;
        status: "draft" | "approved";
        generation: number;
        current: boolean;
        calculation_version: string | null;
        results: ResidualResult["summary"] & {
          reviewedCalculationRequestId?: string;
          foundationDependencies?: unknown;
        };
        dependencies: unknown;
        as_of: string;
        previous: boolean;
      }>(
        `select r.id,r.revision,m.reporting_month::text as month,r.status,r.generation,r.calculation_version,r.results,residual_month_dependencies($1,r.id,residual_dependency_snapshot($1,r.id)) as dependencies,transaction_timestamp()::text as as_of,coalesce(residual_calculation_current($1,r.id),false) as current,m.reporting_month<$2 as previous from residual_revisions r join residual_months m on m.id=r.month_id where r.organization_id=$1 and ((m.reporting_month=$2 and (r.status='draft' or r.id=m.published_revision_id)) or (m.reporting_month=($2::date-interval '1 month')::date and (r.id=m.published_revision_id or (m.published_revision_id is null and r.status='draft')))) order by m.reporting_month,r.revision`,
        [org, month],
      )
    ).rows;
    const output: MonthResults = {
      draft: null,
      published: null,
      previous: null,
    };
    for (const r of revisions) {
      if (r.status === "approved") {
        const frozenApproval = await readFrozenPublishedRevision(db, org, r.id);
        if (frozenApproval) {
          output[r.previous ? "previous" : "published"] = frozenApproval;
          continue;
        }
      }
      let inputs: CalculationInput;
      const frozen = (
        await db.query<{ inputs: CalculationInput }>(
          `select prep.result->'calculationInputs' as inputs from residual_mutation_receipts saved join residual_mutation_receipts prep on prep.organization_id=saved.organization_id and prep.actor_user_id=saved.actor_user_id and prep.request_id=(saved.input->>'preparationId')::uuid and prep.operation='prepareCalculation' where saved.organization_id=$1 and saved.operation='persistCalculation' and saved.input->>'revisionId'=$2 and saved.request_id=$3::uuid`,
          [org, r.id, r.results?.reviewedCalculationRequestId ?? null],
        )
      ).rows[0]?.inputs;
      if (r.status === "approved") {
        if (!frozen) continue;
        inputs = frozen;
      } else inputs = await readCalculationInputs(db, org, r.id, r.month);
      const preview = calculateResiduals(inputs);
      const current = r.status === "approved" || r.current;
      const recipients = current
        ? (
            await db.query<{
              payeeId: string;
              preciseAmount: string | null;
              roundedCents: string | null;
              availability: ResidualResult["recipients"][number]["availability"];
              detail: ResidualResult["recipients"][number]["detail"];
              name: string;
            }>(
              `select rr.payee_id as "payeeId",rr.precise_amount::text as "preciseAmount",rr.rounded_cents::text as "roundedCents",rr.availability,rr.detail,coalesce(p.business_name,p.name) as name from residual_recipient_results rr join earnings_payees p on p.id=rr.payee_id and p.organization_id=rr.organization_id where rr.organization_id=$1 and rr.revision_id=$2 order by rr.payee_id`,
              [org, r.id],
            )
          ).rows
        : preview.recipients.map((p) => ({
            ...p,
            roundedCents: null,
            name: "",
          }));
      const partners = (
        await db.query<{ id: string; name: string; kind: string }>(
          `select id,coalesce(business_name,name) as name,kind from earnings_payees where organization_id=$1 order by lower(coalesce(business_name,name)),id`,
          [org],
        )
      ).rows;
      for (const p of recipients)
        p.name =
          partners.find((n) => n.id === p.payeeId)?.name ??
          "Recorded recipient";
      const sources = (
        await db.query<ResidualResult["sources"][number]>(
          `select s.id,d.provider,s.report_scope as "reportScope",d.role,s.disposition,s.reason,s.artifact_id as "artifactId",a.filename,a.checksum from residual_revision_sources s join residual_report_definitions d on d.id=s.definition_id and d.organization_id=s.organization_id left join residual_artifacts a on a.id=s.artifact_id where s.organization_id=$1 and s.revision_id=$2 and s.selected order by d.provider,s.id`,
          [org, r.id],
        )
      ).rows;
      const raw = (
        await db.query<ResidualResult["evidence"][number]>(
          `select c.id,c.source_id as "sourceId",c.coordinate,c.raw_amount as "rawAmount",c.raw_identifiers as "rawIdentifiers",c.source_period as "sourcePeriod",c.account_id as "originalAccountId",c.merchant_id as "originalMerchantId",d.provider,d.mapping->>'catalogId' as "catalogId" from residual_contributions c join residual_revision_sources s on s.id=c.source_id and s.selected join residual_report_definitions d on d.id=s.definition_id where c.organization_id=$1 and c.revision_id=$2 and d.role='revenue' order by c.id`,
          [org, r.id],
        )
      ).rows;
      const evidence = raw.map((l) => {
        const resolved = inputs.lines.find((x) => x.id === l.id);
        return {
          ...l,
          provider:
            l.rawIdentifiers.otherProcessor?.reportedProcessor ?? l.provider,
          identifier:
            l.rawIdentifiers.identifiers?.[0]?.value ??
            "Identifier unavailable",
          accountKind: (l.catalogId === "nmi" || l.catalogId === "authnet"
            ? "gateway"
            : "processor") as "gateway" | "processor",
          accountId: resolved?.account_id ?? null,
          merchantId: resolved?.merchant_id ?? null,
        };
      });
      const merchants = (
        await db.query<ResidualResult["merchants"][number]>(
          `select id,coalesce(display_name,dba_name,legal_name,'Merchant') as name,operational_revision as revision from merchants where organization_id=$1 order by lower(coalesce(display_name,dba_name,legal_name,'Merchant')),id`,
          [org],
        )
      ).rows;
      const accounts = (
        await db.query<ResidualResult["accounts"][number]>(
          `select a.id,a.merchant_id as "merchantId",a.provider,a.kind,a.identifier,a.namespace from merchant_accounts a where a.organization_id=$1 order by a.id`,
          [org],
        )
      ).rows;
      if (r.status === "draft") {
        const refs = (
          await db.query<{
            account_id: string;
            namespace: string;
            identifier: string;
          }>(
            `select account_id,namespace,identifier from account_crosswalks where organization_id=$1 and evidence is not null order by id`,
            [org],
          )
        ).rows;
        for (const account of accounts)
          account.sourceReferences = refs
            .filter((x) => x.account_id === account.id)
            .map(({ namespace, identifier }) => ({ namespace, identifier }));
      }
      const decisions = (
        await db.query<ResidualResult["decisions"][number]>(
          `select d.id,d.contribution_id,d.source_id,d.kind,d.reason,d.evidence,coalesce(u.name,u.email,'Recorded user') as actor,d.created_at::text as at from residual_decisions d left join users u on u.id=d.actor_user_id where d.organization_id=$1 and d.revision_id=$2 order by d.created_at,d.id`,
          [org, r.id],
        )
      ).rows;
      const history = (
        await db.query<ResidualResult["history"][number]>(
          `select x.id,x.operation,x.input->>'reason' as reason,coalesce(u.name,u.email,'Recorded user') as actor,x.created_at::text as at,x.input,x.result from residual_mutation_receipts x left join users u on u.id=x.actor_user_id where x.organization_id=$1 and (case when x.operation='stageMerchantCorrection' then x.result->>'revisionId' else x.input->>'revisionId' end)=$2 and x.operation in ('resolveResidual','saveDraftAllocation','adjustment','stageMerchantCorrection','setSourceDisposition','confirmReplacement') order by x.created_at,x.id`,
          [org, r.id],
        )
      ).rows;
      const conflicts =
        r.status === "draft"
          ? (
              await db.query<{ id: string }>(
                `select distinct coalesce(s.merchant_id,child.merchant_id) as id from residual_term_baselines b join residual_term_schedules s on s.id=b.schedule_id left join residual_term_schedules child on child.agreement_schedule_id=s.id and child.organization_id=s.organization_id where b.organization_id=$1 and b.revision_id=$2 and residual_baseline_changed(b.organization_id,b.revision_id,b.schedule_id)`,
                [org, r.id],
              )
            ).rows
              .map((c) => c.id)
              .filter(Boolean)
          : [];
      if (r.status === "draft")
        for (const id of await unresolvedTermChanges(db, org, r.id, inputs)) {
          if (!conflicts.includes(id)) conflicts.push(id);
        }
      const termBaselines = (
        await db.query<ResidualResult["termBaselines"][number]>(
          `select schedule_id as "scheduleId",term_version_id as "termVersionId" from residual_term_baselines where organization_id=$1 and revision_id=$2 order by schedule_id`,
          [org, r.id],
        )
      ).rows;
      const summary = current
        ? { ...preview.summary, ...r.results }
        : preview.summary;
      const revenueSources = sources.filter((s) => s.role === "revenue");
      const reviewRequired =
        r.status === "draft"
          ? (await pendingTermReviews(db, org, r.id)).filter(
              (id) =>
                !current ||
                conflicts.includes(id) ||
                !isSettledZeroCompanyResult(id, inputs, {
                  summary,
                  recipients,
                }),
            )
          : [];
      const reviewSnapshots =
        r.status === "draft" && reviewRequired.length
          ? (
              await db.query<{
                at: string;
                recipients: ResidualResult["recipients"];
              }>(
                `select created_at::text as at,input->'recipients' as recipients from residual_mutation_receipts where organization_id=$1 and operation='persistCalculation' and input->>'revisionId'=$2 and request_id<>$3::uuid and created_at < (select created_at from residual_mutation_receipts where organization_id=$1 and operation='persistCalculation' and request_id=$3::uuid) order by created_at desc,id desc limit 1`,
                [org, r.id, r.results?.reviewedCalculationRequestId ?? null],
              )
            ).rows
          : [];
      const blockers = [
        ...(reviewRequired.length
          ? [`${reviewRequired.length} updated results require review`]
          : []),
        ...revenueSources
          .filter(
            (s) => s.disposition !== "ready" && s.disposition !== "excluded",
          )
          .map(
            (s) =>
              `${s.provider} · ${s.reportScope}: expected revenue input needs a disposition`,
          ),
        ...sources
          .filter(
            (s) =>
              s.role !== "revenue" &&
              // Inherited optional definitions are not required uploads (955/943).
              (s.artifactId !== null || s.disposition !== "awaiting") &&
              s.disposition !== "ready" &&
              s.disposition !== "excluded",
          )
          .map(
            (s) =>
              `${s.provider} · ${s.reportScope}: selected reference input needs a disposition`,
          ),
        ...summary.issues.map((i) => i.reason),
        ...(summary.unknownRevenueCount
          ? [`${summary.unknownRevenueCount} source amounts unavailable`]
          : []),
        ...(conflicts.length
          ? ["Terms changed since this draft was reviewed"]
          : []),
        ...(!current ? ["Calculation stale or not yet calculated"] : []),
        ...(!revenueSources.length ? ["No expected revenue inputs"] : []),
      ];
      const dependencyDigest = residualDigest(
        r.status === "approved"
          ? r.results.foundationDependencies
          : r.dependencies,
      );
      const value: ResidualResult = {
        version: 1,
        revisionId: r.id,
        revision: r.revision,
        month: r.month,
        status: r.status,
        generation: r.generation,
        asOf: r.as_of,
        dependencyDigest,
        calculationVersion: r.calculation_version,
        calculationRequestId: r.results?.reviewedCalculationRequestId ?? null,
        current,
        summary,
        recipients,
        inputs,
        evidence,
        sources,
        merchants,
        accounts,
        partners,
        decisions,
        history,
        termBaselines,
        termConflicts: conflicts,
        reviewRequired,
        payoutReviews: payoutReviews(
          { recipients },
          reviewRequired,
          reviewSnapshots,
        ),
        readiness: {
          ready: !blockers.length,
          blockers,
          partial:
            summary.partial ||
            revenueSources.some((s) => s.disposition !== "ready"),
          received: revenueSources.filter(
            (s) => s.artifactId && s.disposition !== "excluded",
          ).length,
          expected: revenueSources.filter((s) => s.disposition !== "excluded")
            .length,
          excludedSources: revenueSources.filter(
            (s) => s.disposition === "excluded",
          ).length,
        },
        package:
          current &&
          r.results?.reviewedCalculationRequestId &&
          r.calculation_version
            ? {
                version: 1,
                revisionId: r.id,
                generation: r.generation,
                asOf: r.as_of,
                dependencyDigest,
                calculationRequestId: r.results.reviewedCalculationRequestId,
                calculationVersion: r.calculation_version,
              }
            : null,
      };
      output[
        r.previous ? "previous" : r.status === "draft" ? "draft" : "published"
      ] = r.previous && !value.current ? null : value;
    }
    // Completed receipts only, scoped by the writer's actual revision contract. Keep this
    // separate from frozen approval reviews: display history must not rewrite package bytes.
    output.historyByRevision = {};
    for (const revision of [output.draft, output.published]) {
      if (!revision) continue;
      output.historyByRevision[revision.revisionId] = (
        await db.query<ResidualResult["history"][number]>(
          `select x.id,x.operation,x.input->>'reason' as reason,coalesce(u.name,u.email,'Recorded user') as actor,x.created_at::text as at,x.input,x.result
         from residual_mutation_receipts x left join users u on u.id=x.actor_user_id
         where x.organization_id=$1 and
         (case when x.operation in ('startIntake','stageMerchantCorrection') then x.result->>'revisionId' else x.input->>'revisionId' end)=$2
         and x.operation in ('startIntake','addIntakeScope','commitOriginal','normalizeOriginal','confirmReplacement','setSourceDisposition','resolveResidual','saveDraftAllocation','adjustment','stageMerchantCorrection','persistCalculation','reviewCalculation','publish')
         order by x.created_at,x.id`,
          [org, revision.revisionId],
        )
      ).rows;
    }
    if (!withinTransaction) await db.query("commit");
    return output;
  } catch (error) {
    if (!withinTransaction) await db.query("rollback").catch(() => undefined);
    throw error;
  }
}
