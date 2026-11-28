import "server-only";
import {
  OTHER_PROCESSORS,
  processorKey,
  processorNamespace,
  sourceExcluded,
  sourceFingerprint,
  sourceReview,
} from "./other-processors";
import type { ApplicationPromotionDatabase as Database } from "@/modules/applications/application-promotion-write";
import type { ResidualActor, ResidualMutation } from "./foundation";
import { residualDigest } from "./foundation";
import {
  decisionScope,
  validResolution,
  type ResolutionCommand,
} from "./resolution-contracts";
import { baseline, predecessor, scopeFor } from "./economics-write";
import { readCalculationInputs } from "./economics-queries";
import { calculateResiduals } from "./calculator";
import { decimal } from "./decimal";
import type { Identity } from "./report-adapters";
type Reject = (code: "invalid" | "denied" | "conflict") => never;
/** Runs inside the established foundation transaction, never a nested mutation. */
export async function mutateResolution(
  db: Database,
  actor: ResidualActor,
  i: ResolutionCommand,
  reject: Reject,
  mutate: (input: ResidualMutation) => Promise<Record<string, unknown>>,
): Promise<Record<string, unknown>> {
  if (!validResolution(i)) return reject("invalid");
  const org = actor.organizationId;
  const owner = (
    await db.query<{ month: string }>(
      `select m.reporting_month::text as month from residual_revisions r join residual_months m on m.id=r.month_id where r.id=$1 and r.organization_id=$2`,
      [i.revisionId, org],
    )
  ).rows[0];
  if (!owner) return reject("denied");
  await db.query(`select residual_lock_month($1,$2::date)`, [org, owner.month]);
  const revision = (
    await db.query<{ status: string; generation: number }>(
      `select status,generation from residual_revisions where id=$1 and organization_id=$2 for update`,
      [i.revisionId, org],
    )
  ).rows[0];
  if (
    revision.status !== "draft" ||
    revision.generation !== i.expectedGeneration
  )
    return reject("conflict");
  const dependency = (
    await db.query<{ value: unknown }>(
      `select residual_month_dependencies($1,$2,residual_dependency_snapshot($1,$2)) as value`,
      [org, i.revisionId],
    )
  ).rows[0].value;
  if (residualDigest(dependency) !== i.dependencyDigest)
    return reject("conflict");
  const lines = (
    await db.query<{
      id: string;
      source_id: string;
      account_id: string | null;
      merchant_id: string | null;
      amount: string | null;
      raw_amount: string | null;
      raw_identifiers: {
        identifiers: Identity[];
        otherProcessor?: { processorKey: string };
      };
      provider: string;
      mapping: { catalogId?: string };
      coordinate: string;
    }>(
      `select c.id,c.source_id,c.account_id,c.merchant_id,c.amount::text,c.raw_amount,c.raw_identifiers,c.coordinate,coalesce(c.raw_identifiers->'otherProcessor'->>'reportedProcessor',d.provider) as provider,d.mapping from residual_contributions c join residual_revision_sources s on s.id=c.source_id and s.organization_id=c.organization_id join residual_report_definitions d on d.id=s.definition_id where c.id=any($1::uuid[]) and c.revision_id=$2 and c.organization_id=$3 and s.selected and s.disposition<>'excluded' and d.role='revenue' order by c.id`,
      [i.contributionIds, i.revisionId, org],
    )
  ).rows;
  if (lines.length !== i.contributionIds.length) return reject("conflict");
  const before = (
    await db.query<{
      id: string;
      kind: string;
      evidence: Record<string, unknown>;
    }>(
      `select * from residual_decisions where organization_id=$1 and revision_id=$2 and contribution_id=any($3::uuid[]) order by id`,
      [org, i.revisionId, i.contributionIds],
    )
  ).rows;
  const clear = async (scope: string) => {
    const ids = before
      .filter((d) => decisionScope(d) === scope)
      .map((d) => d.id);
    if (ids.length)
      await db.query(
        `delete from residual_decisions where organization_id=$1 and revision_id=$2 and id=any($3::uuid[])`,
        [org, i.revisionId, ids],
      );
  };
  const record = async (
    kind: string,
    scope: string,
    extra: Record<string, unknown> = {},
  ) => {
    for (const l of lines)
      await db.query(
        `insert into residual_decisions(organization_id,revision_id,contribution_id,kind,reason,evidence,actor_user_id) values($1,$2,$3,$4,$5,$6::jsonb,$7)`,
        [
          org,
          i.revisionId,
          l.id,
          kind,
          i.reason,
          JSON.stringify({
            version: 1,
            scope,
            ...extra,
            original: {
              amount: l.amount,
              rawAmount: l.raw_amount,
              accountId: l.account_id,
              merchantId: l.merchant_id,
              coordinate: l.coordinate,
            },
            affectedContributionIds: lines.map((x) => x.id),
          }),
          actor.userId,
        ],
      );
  };
  const beforeTerms = (
    await db.query(
      `select * from residual_allocation_changes where organization_id=$1 and revision_id=$2 order by id`,
      [org, i.revisionId],
    )
  ).rows;
  if (i.action === "review_duplicates") {
    // A bounded group of explicitly selected zero duplicates, in the same existing
    // transaction. Each source keeps its own fingerprint/counterpart decision.
    const inputs = await readCalculationInputs(
      db,
      org,
      i.revisionId,
      owner.month,
    );
    const calculation = calculateResiduals(inputs);
    for (const pair of i.counterparts) {
      const value = calculation.summary.contributions.find(
        (c) => c.id === pair.contributionId,
      );
      if (value?.amount == null || decimal(value.amount).units !== BigInt(0))
        return reject("invalid");
    }
    const results = [];
    for (const pair of i.counterparts) {
      const generation = (
        await db.query<{ generation: number }>(
          "select generation from residual_revisions where id=$1",
          [i.revisionId],
        )
      ).rows[0].generation;
      const dep = (
        await db.query<{ value: unknown }>(
          "select residual_month_dependencies($1,$2,residual_dependency_snapshot($1,$2)) as value",
          [org, i.revisionId],
        )
      ).rows[0].value;
      results.push(
        await mutateResolution(
          db,
          actor,
          {
            operation: "resolveResidual",
            requestId: i.requestId,
            revisionId: i.revisionId,
            expectedGeneration: generation,
            dependencyDigest: residualDigest(dep),
            reason: i.reason,
            contributionIds: [pair.contributionId],
            action: "review_source",
            treatment: "duplicate",
            counterpartId: pair.counterpartId,
          },
          reject,
          mutate,
        ),
      );
    }
    return {
      revisionId: i.revisionId,
      generation: results.at(-1)!.generation,
      results,
    };
  }
  let persistent: Record<string, unknown> | null = null;
  if (i.action === "review_source") {
    const inputs = await readCalculationInputs(
      db,
      org,
      i.revisionId,
      owner.month,
    );
    const line = inputs.lines.find((l) => l.id === i.contributionIds[0]);
    if (!line) return reject("invalid");
    const review = sourceReview(line, inputs.lines, inputs.decisions);
    if (
      !review ||
      !review.valid ||
      (!review.other && !["distinct", "duplicate"].includes(i.treatment))
    )
      return reject("invalid");
    if (
      i.treatment === "merchant_terms" &&
      (!line.account_id || !line.merchant_id)
    )
      return reject("invalid");
    const authority = review.candidates.find((c) => c.id === i.counterpartId);
    if (
      i.treatment === "duplicate" &&
      (!authority ||
        sourceExcluded(authority, inputs.decisions) ||
        sourceReview(authority, inputs.lines, inputs.decisions)?.duplicate)
    )
      return reject("invalid");
    if (i.treatment === "duplicate" && !review.candidates.length)
      return reject("invalid");
    await clear(
      ["distinct", "duplicate"].includes(i.treatment)
        ? "overlap"
        : "source_policy",
    );
    await record(
      "allocation",
      ["distinct", "duplicate"].includes(i.treatment)
        ? "overlap"
        : "source_policy",
      {
        sourceReview: {
          version: 1,
          action: i.treatment,
          fingerprint: sourceFingerprint(line, inputs.decisions),
          counterparts: review.counterparts,
          ...(authority
            ? { authority: sourceFingerprint(authority, inputs.decisions) }
            : {}),
        },
      },
    );
  } else if (
    i.action === "amount" ||
    i.action === "exclude_revenue" ||
    i.action === "clear_revenue"
  ) {
    await clear("revenue");
    if (i.action !== "clear_revenue")
      await record(
        i.action === "amount" ? "amount" : "exclude",
        "revenue",
        i.action === "amount" ? { amount: i.amount } : {},
      );
  } else if (i.action === "link") {
    // Each link operates on one exact source identity, including all explicitly
    // selected fee lines. Never guess provider, digits or a Merchant name.
    const primary = lines[0].raw_identifiers.identifiers?.[0];
    if (
      !primary?.eligible ||
      !primary.value ||
      lines.some(
        (l) =>
          l.provider !== lines[0].provider ||
          JSON.stringify(l.raw_identifiers.identifiers?.[0]) !==
            JSON.stringify(primary),
      )
    )
      return reject("invalid");
    const family = lines[0].mapping.catalogId;
    const expectedKind =
      family === "nmi" || family === "authnet"
        ? "gateway"
        : [
              "cardconnect",
              "tsys",
              "maverick",
              "ems",
              "nexio",
              "nuvei",
              "choice",
              "other-processors",
            ].includes(family ?? "")
          ? "processor"
          : null;
    if (!expectedKind) return reject("invalid");
    let accountId: string;
    if ("id" in i.account) accountId = i.account.id;
    else {
      // A corrected account may use a CRM/mapping namespace. Require reuse,
      // rather than creating the same source identity in a second namespace.
      if (
        family !== OTHER_PROCESSORS &&
        (
          await db.query(
            `select 1 from merchant_accounts a where a.organization_id=$1 and lower(a.provider)=lower($2) and a.kind=$3 and (a.identifier=$4 or exists(select 1 from account_crosswalks x where x.organization_id=a.organization_id and x.account_id=a.id and x.namespace=$5 and x.identifier=$4)) limit 1`,
            [
              org,
              lines[0].provider,
              expectedKind,
              primary.value,
              primary.namespace,
            ],
          )
        ).rows.length
      )
        return reject("conflict");
      const kind =
        family === "nmi" || family === "authnet"
          ? "gateway"
          : [
                "cardconnect",
                "tsys",
                "maverick",
                "ems",
                "nexio",
                "nuvei",
                "choice",
                "other-processors",
              ].includes(family ?? "")
            ? "processor"
            : null;
      if (kind !== "processor" && kind !== "gateway") return reject("invalid");
      persistent = await mutate({
        operation: "createMerchantAccount",
        requestId: i.requestId,
        merchant: i.account.merchant,
        provider: lines[0].provider,
        kind,
        namespace: primary.namespace,
        identifier: primary.value,
        reason: i.reason,
        evidence: { source: i.reason },
      });
      accountId = (persistent.after as { id: string }).id;
    }
    const account = (
      await db.query<{
        id: string;
        merchant_id: string;
        namespace: string;
        identifier: string;
        provider: string;
        kind: string;
      }>(
        `select id,merchant_id,namespace,identifier,provider,kind from merchant_accounts where organization_id=$1 and id=$2 for update`,
        [org, accountId],
      )
    ).rows[0];
    if (
      !account ||
      (family === OTHER_PROCESSORS
        ? processorKey(account.provider) !==
            lines[0].raw_identifiers.otherProcessor?.processorKey &&
          !(
            await db.query(
              `select 1 from account_crosswalks where organization_id=$1 and account_id=$2 and namespace=$3 and identifier=$4`,
              [
                org,
                account.id,
                processorNamespace(
                  lines[0].raw_identifiers.otherProcessor!.processorKey,
                ),
                primary.value,
              ],
            )
          ).rows.length
        : account.provider.toLowerCase() !== lines[0].provider.toLowerCase()) ||
      account.kind !== expectedKind
    )
      return reject("invalid");
    if (
      account.namespace !== primary.namespace ||
      account.identifier !== primary.value
    ) {
      const referenceNamespace =
        family === OTHER_PROCESSORS
          ? processorNamespace(
              lines[0].raw_identifiers.otherProcessor!.processorKey,
            )
          : primary.namespace;
      const existing = (
        await db.query<{ id: string; version: number }>(
          `select id,version from account_crosswalks where organization_id=$1 and account_id=$2 and namespace=$3 and identifier=$4`,
          [org, accountId, referenceNamespace, primary.value],
        )
      ).rows[0];
      if (!existing)
        persistent = await mutate({
          operation: "setAccountReference",
          requestId: i.requestId,
          accountId,
          referenceId: null,
          expectedVersion: 0,
          namespace: referenceNamespace,
          identifier: primary.value,
          reason: i.reason,
          evidence: { source: i.reason },
        });
    }
    await clear("identity");
    await clear("allocation");
    await record("allocation", "identity", {
      accountId,
      merchantId: account.merchant_id,
    });
    if (i.earnings === "no-residual") await record("no_residual", "allocation");
    if (i.earnings === "term") {
      const generation = (
        await db.query<{ generation: number }>(
          `select generation from residual_revisions where id=$1`,
          [i.revisionId],
        )
      ).rows[0].generation;
      const dep = (
        await db.query<{ value: unknown }>(
          `select residual_month_dependencies($1,$2,residual_dependency_snapshot($1,$2)) as value`,
          [org, i.revisionId],
        )
      ).rows[0].value;
      await mutateResolution(
        db,
        actor,
        {
          ...i,
          action: "terms",
          expectedGeneration: generation,
          dependencyDigest: residualDigest(dep),
          payeeId: i.term!.payeeId,
          rate: i.term!.rate,
          mode: "percent",
          effectiveMonth: i.term!.effectiveMonth,
        },
        reject,
        mutate,
      );
    }
    if (i.earnings === "merchant-terms") {
      const calculation = calculateResiduals(
        await readCalculationInputs(db, org, i.revisionId, owner.month),
      );
      if (
        calculation.summary.issues.some(
          (issue) =>
            issue.contributionId &&
            i.contributionIds.includes(issue.contributionId) &&
            issue.reason !== "Source amount is unknown",
        )
      )
        return reject("invalid");
    }
  } else if (i.action === "terms") {
    // The selected reporting month is940's staged-term boundary. Other/future
    // schedules survive and only945 may commit this proposal.
    if (i.effectiveMonth !== owner.month) return reject("invalid");
    const inputs = await readCalculationInputs(
      db,
      org,
      i.revisionId,
      owner.month,
    );
    const resolved = inputs.lines.filter((l) =>
      i.contributionIds.includes(l.id),
    );
    const a = resolved[0];
    if (
      !a.account_id ||
      !a.merchant_id ||
      resolved.some(
        (l) => l.account_id !== a.account_id || l.merchant_id !== a.merchant_id,
      )
    )
      return reject("invalid");
    const scope = await scopeFor(
      db,
      org,
      a.merchant_id,
      a.account_id,
      i.payeeId,
      reject,
    );
    await baseline(db, org, i.revisionId, scope.id, owner.month);
    const previous = await predecessor(db, scope.id, owner.month);
    await db.query(
      `insert into residual_allocation_changes(organization_id,revision_id,schedule_id,intent,effective_month,replaces_term_version_id,mode,basis,rate,reason,actor_user_id) values($1,$2,$3,'recurring',$4,$5,$6,$7,$8,$9,$10) on conflict(revision_id,schedule_id) do update set intent='recurring',effective_month=excluded.effective_month,replaces_term_version_id=excluded.replaces_term_version_id,mode=excluded.mode,basis=excluded.basis,rate=excluded.rate,low_rate=null,moderate_rate=null,high_rate=null,monthly_cents=null,reason=excluded.reason,actor_user_id=excluded.actor_user_id`,
      [
        org,
        i.revisionId,
        scope.id,
        owner.month,
        previous,
        i.mode,
        i.mode === "follow" ? "none" : "payline_top_line",
        i.rate,
        i.reason,
        actor.userId,
      ],
    );
    await clear("allocation");
  } else {
    await clear("allocation");
    if (i.action !== "clear_allocation")
      await record(
        i.action === "no_residual" ? "no_residual" : "exclude",
        "allocation",
      );
  }
  const after = (
    await db.query(
      `select * from residual_decisions where organization_id=$1 and revision_id=$2 and contribution_id=any($3::uuid[]) order by id`,
      [org, i.revisionId, i.contributionIds],
    )
  ).rows;
  const generation = (
    await db.query<{ generation: number }>(
      `select generation from residual_revisions where id=$1`,
      [i.revisionId],
    )
  ).rows[0].generation;
  const afterTerms = (
    await db.query(
      `select * from residual_allocation_changes where organization_id=$1 and revision_id=$2 order by id`,
      [org, i.revisionId],
    )
  ).rows;
  return {
    revisionId: i.revisionId,
    generation,
    before,
    after,
    beforeTerms,
    afterTerms,
    persistent,
  };
}
