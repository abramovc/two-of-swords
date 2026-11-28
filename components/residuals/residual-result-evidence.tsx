"use client";
// MonthDetails / MerchantTermsDetail at the pinned UI; persisted evidence replaces fixtures.
import type {
  ResidualResult,
  ResultEvidence,
} from "@/modules/residuals/results-contracts";
import type { TermValues } from "@/modules/residuals/economics-contracts";
import { effectiveTerm } from "@/modules/residuals/economics-contracts";
import { resolveTerms } from "@/modules/residuals/calculator";
import { decisionScope } from "@/modules/residuals/resolution-contracts";
import { asPercent, decimalText, fromCents } from "@/modules/residuals/decimal";
import { usd } from "@/modules/residuals/results-presentation";
import { formatMonth } from "@/modules/residuals/intake-contracts";
import { eyebrowClass } from "@/components/partners/pinned/term-controls";
import { sourceTreatmentLabel } from "@/modules/residuals/other-processors";
import { cn } from "@/lib/utils";
const object = (v: unknown): Record<string, unknown> =>
  v && typeof v === "object" && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : {};
const records = (v: unknown) => (Array.isArray(v) ? v.map(object) : []);
const text = (v: unknown) => (typeof v === "string" ? v : null);
const amount = (v: unknown) => text(v) ?? "Not available";
export function termText(v: Partial<TermValues> | null) {
  if (!v) return "Not set";
  if (v.mode === "source_payout")
    return "Source Payouts replaces percentage · this month only";
  if (v.mode === "percent") return `${asPercent(v.rate!)}%`;
  if (v.mode === "fixed")
    return `${usd(decimalText(fromCents(v.monthly_cents!)))} per month`;
  if (v.mode === "risk_rates")
    return `Low ${asPercent(v.low_rate!)}% · Moderate ${asPercent(v.moderate_rate!)}% · High ${asPercent(v.high_rate!)}%`;
  return v.mode === "no_residual"
    ? "Explicit no residual"
    : v.mode === "follow"
      ? "Follow agreement"
      : "Not set";
}
function scopeName(r: ResidualResult, id: unknown) {
  const s = r.inputs.scopes.find((s) => s.id === id);
  const a = r.accounts.find((a) => a.id === s?.account_id);
  return `${r.partners.find((p) => p.id === s?.payee_id)?.name ?? "Recorded Partner"}${a ? ` · ${a.provider} ${a.kind} ${a.identifier}` : " · All accounts"}`;
}
function scopeLabel(intent: unknown, approved = false) {
  return intent === "recurring"
    ? approved
      ? "this month and later"
      : "this month and later, applied on approval"
    : "this month only";
}
export function merchantChangeMarker(r: ResidualResult, merchantId: string) {
  const changes = r.inputs.changes.filter((c) =>
    r.inputs.scopes.some(
      (s) => s.id === c.schedule_id && s.merchant_id === merchantId,
    ),
  );
  const modes = [
    ...new Set(
      changes.map((c) =>
        c.intent === "recurring" ? "recurring" : "this month only",
      ),
    ),
  ];
  return modes.length ? `Changed · ${modes.join("; ")}` : null;
}
export function MerchantTermsDetail({
  result: r,
  merchantId,
}: {
  result: ResidualResult;
  merchantId: string;
}) {
  const scopes = r.inputs.scopes.filter((s) => s.merchant_id === merchantId);
  const changes = r.inputs.changes.filter((c) =>
    scopes.some((s) => s.id === c.schedule_id),
  );
  const linked = scopes.filter(
    (s) => s.account_id && resolveTerms(r.inputs, s).values,
  );
  const later = scopes.flatMap((s) => {
    const ids = [
      s.id,
      ...(s.agreement_schedule_id ? [s.agreement_schedule_id] : []),
    ];
    return [
      ...new Set(
        r.inputs.terms
          .filter(
            (t) => ids.includes(t.schedule_id) && t.effective_month > r.month,
          )
          .map((t) => t.effective_month),
      ),
    ]
      .sort()
      .flatMap((month) => {
        const relevant = ids.some(
          (id) =>
            effectiveTerm(r.inputs.terms, id, month)?.effective_month === month,
        );
        return relevant
          ? [
              {
                scope: s,
                month,
                value: resolveTerms({ ...r.inputs, month, changes: [] }, s)
                  .values,
              },
            ]
          : [];
      });
  });
  if (!changes.length && !linked.length && !later.length) return null;
  return (
    <div className="flex flex-col gap-1 border-t border-[#EEF2F6] pt-3">
      {linked.map((s) => {
        const a = r.accounts.find((a) => a.id === s.account_id);
        return (
          a && (
            <p key={s.id} className="text-[12px] text-[#66727F]">
              {a.provider} {a.kind}{" "}
              <span className="font-mono text-[#3A4655]">{a.identifier}</span>{" "}
              uses its linked-account term ·{" "}
              {scopeName(r, s.id).split(" · ")[0]}:{" "}
              {termText(resolveTerms(r.inputs, s).values)}.
            </p>
          )
        );
      })}
      {changes.map((c) => {
        const s = scopes.find((s) => s.id === c.schedule_id)!;
        const baseline = r.termBaselines.find((b) => b.scheduleId === s.id);
        const prior =
          r.inputs.terms.find((t) => t.id === baseline?.termVersionId) ?? null;
        const root = r.termBaselines.find(
          (b) => b.scheduleId === s.agreement_schedule_id,
        );
        const before =
          prior?.mode === "follow"
            ? (r.inputs.terms.find((t) => t.id === root?.termVersionId) ?? null)
            : prior;
        return (
          <p key={c.id} className="text-[12px] text-[#66727F]">
            {r.status === "approved" ? "Approved" : "Pending"} ·{" "}
            {scopeLabel(c.intent, r.status === "approved")} ·{" "}
            {scopeName(r, s.id)}: {termText(resolveTerms(r.inputs, s).values)} ·
            was {termText(before)} · {c.reason}
          </p>
        );
      })}
      {later.length > 0 && (
        <p className="text-[12px] text-[#66727F]">
          Later:{" "}
          {later
            .map(
              (x) =>
                `${scopeName(r, x.scope.id)}: ${termText(x.value)} from ${formatMonth(x.month)}`,
            )
            .join("; ")}
        </p>
      )}
    </div>
  );
}
export function ResultSources({
  result: r,
  lines,
}: {
  result: ResidualResult;
  lines: ResultEvidence[];
}) {
  return (
    <section className="flex flex-col gap-2">
      <h3 className={eyebrowClass}>Sources</h3>
      <p className="text-[12px] leading-relaxed text-[#66727F]">
        Amounts are calculation values, not verified bank receipts or payments.
      </p>
      <ul className="flex flex-col divide-y divide-[#EEF2F6] border-y border-[#EEF2F6]">
        {lines.map((l) => (
          <li key={l.id} className="flex flex-col gap-1 py-2.5">
            <span className="text-[13px] text-[#172033]">
              {l.provider} {l.accountKind}{" "}
              <span className="text-[#66727F]">· {l.identifier}</span>
            </span>
            <span className="text-[12px] text-[#66727F]">
              Period{" "}
              {Object.entries(object(l.sourcePeriod))
                .filter(([k]) => k !== "basis")
                .map(([k, v]) => `${k}: ${String(v)}`)
                .join(" · ") || "not supplied"}
              {text(object(l.sourcePeriod).basis) &&
                ` · ${text(object(l.sourcePeriod).basis)}`}
            </span>
            <span className="text-[12px] text-[#66727F]">
              {r.sources.find((s) => s.id === l.sourceId)?.filename}
              <span className="font-mono"> · {l.coordinate}</span>
            </span>
            {l.rawIdentifiers.otherProcessor && (
              <span className="text-[12px] text-[#66727F]">
                Other processors · reported {l.provider} · account provider{" "}
                {r.accounts.find((a) => a.id === l.accountId)?.provider ??
                  "Unresolved"}{" "}
                ·{" "}
                {sourceTreatmentLabel(
                  r.summary.contributions.find((c) => c.id === l.id)
                    ?.sourceTreatment,
                )}
              </span>
            )}
            {!l.rawIdentifiers.otherProcessor && r.summary.contributions.find(c => c.id === l.id)?.sourceTreatment && (
              <span className="text-[12px] text-[#66727F]">
                {sourceTreatmentLabel(r.summary.contributions.find(c => c.id === l.id)?.sourceTreatment)}
              </span>
            )}
            {l.rawIdentifiers.identifiers?.map((i) => (
              <span
                key={i.namespace + i.value}
                className="break-all text-[12px] text-[#66727F]"
              >
                {i.namespace}:{" "}
                <span className="font-mono">{i.value || "Blank"}</span>
                {!i.eligible && " · not eligible for automatic matching"}
              </span>
            ))}
            <span className="text-[12px] text-[#66727F]">
              Original amount: {l.rawAmount || "Blank"} · normalized:{" "}
              {r.inputs.lines.find((x) => x.id === l.id)?.amount ??
                "Not available"}
            </span>
            <span className="text-[12px] text-[#66727F]">
              Current included amount:{" "}
              {r.summary.contributions.find((c) => c.id === l.id)?.included
                ? (r.summary.contributions.find((c) => c.id === l.id)?.amount ??
                  "Not available")
                : "Excluded"}
            </span>
            {r.decisions
              .filter((d) => d.contribution_id === l.id)
              .map((d) => (
                <span key={d.id} className="text-[12px] text-[#66727F]">
                  {decisionLabel(d)} · {d.reason} · {d.actor} · {d.at}
                </span>
              ))}
          </li>
        ))}
      </ul>
    </section>
  );
}
function decisionLabel(d: Record<string, unknown>) {
  const e = object(d.evidence);
  if (e.sourceReview)
    return `Source review · ${String(object(e.sourceReview).action)}`;
  if (d.kind === "amount") return `Month-only revenue ${amount(e.amount)}`;
  if (d.kind === "exclude")
    return `${decisionScope({ kind: String(d.kind), evidence: e }) === "allocation" ? "Allocation" : "Revenue"} excluded`;
  if (d.kind === "no_residual") return "Explicit no downstream residual";
  return "Persistent account link";
}
export function historyFacts(
  r: ResidualResult,
  h: ResidualResult["history"][number],
  lines: ResultEvidence[],
) {
  if (h.operation === "adjustment" || h.operation === "stageMerchantCorrection")
    return [
      `${r.partners.find((p) => p.id === h.input.payeeId)?.name ?? "Recorded Partner"}: ${usd(decimalText(fromCents(String(h.input.cents))))} additive earnings adjustment · this month only. Calculated base remains separate.`,
    ];
  if (h.operation === "saveDraftAllocation") {
    const before = records(h.result.before),
      after = records(h.result.after);
    return [
      ...new Set([...before, ...after].map((c) => String(c.schedule_id))),
    ].map((id) => {
      const a = before.find((c) => c.schedule_id === id),
        b = after.find((c) => c.schedule_id === id);
      return `${scopeName(r, id)}: ${a ? termText(a as Partial<TermValues>) : "No draft override"} → ${b ? termText(b as Partial<TermValues>) : "Current recurring terms"} · ${scopeLabel(b?.intent ?? a?.intent, r.status === "approved")}`;
    });
  }
  if (h.operation === "resolveResidual") {
    const before = records(h.result.before),
      after = records(h.result.after);
    const ids = Array.isArray(h.input.contributionIds)
      ? h.input.contributionIds
      : [];
    const out = ids.flatMap((id) => {
      const l = lines.find((l) => l.id === id);
      if (!l) return [];
      const a = before.filter((d) => d.contribution_id === id),
        b = after.filter((d) => d.contribution_id === id);
      const original = object(
        [...b, ...a].find((d) => object(d.evidence).original)?.evidence,
      );
      const raw = object(original.original);
      const condition = `Original revenue ${amount(raw.amount ?? r.inputs.lines.find((x) => x.id === id)?.amount)}; ${l.originalAccountId ? "linked account" : "unlinked account"}`;
      return [
        `${l.provider} ${l.identifier} · ${l.coordinate}: ${a.map(decisionLabel).join("; ") || "No recorded disposition"} → ${b.map(decisionLabel).join("; ") || "No recorded disposition"}. ${condition}.`,
      ];
    });
    const beforeTerms = records(h.result.beforeTerms),
      afterTerms = records(h.result.afterTerms);
    for (const c of afterTerms.filter(
      (c) =>
        !beforeTerms.some(
          (b) => b.id === c.id && JSON.stringify(b) === JSON.stringify(c),
        ),
    ))
      out.push(
        `${scopeName(r, c.schedule_id)}: ${termText((beforeTerms.find((b) => b.schedule_id === c.schedule_id) as Partial<TermValues>) ?? null)} → ${termText(c as Partial<TermValues>)} · ${scopeLabel(c.intent, r.status === "approved")}`,
      );
    return out;
  }
  return [];
}
export function ResultHistory({
  result: r,
  lines,
  merchantId,
  first,
}: {
  result: ResidualResult;
  lines: ResultEvidence[];
  merchantId: string;
  first: boolean;
}) {
  const history = r.history.filter(
    (h) =>
      h.input.merchantId === merchantId ||
      (Array.isArray(h.input.contributionIds) &&
        lines.some((l) =>
          (h.input.contributionIds as unknown[]).includes(l.id),
        )),
  );
  return (
    <section className={cn("flex flex-col gap-2", first && "order-first")}>
      <h3 className={eyebrowClass}>Revision history</h3>
      {!history.length ? (
        <p className="text-[13px] text-[#66727F]">
          No corrections for this month.
        </p>
      ) : (
        <ul className="flex flex-col divide-y divide-[#EEF2F6] border-y border-[#EEF2F6]">
          {[...history].reverse().map((h) => (
            <li key={h.id} className="flex flex-col gap-0.5 py-2.5 text-[13px]">
              {historyFacts(r, h, lines).map((fact, i) => (
                <span key={i} className="break-words text-[#172033]">
                  {fact}
                </span>
              ))}
              <span className="text-[#66727F]">
                {h.actor} · {h.at} · {h.reason}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
