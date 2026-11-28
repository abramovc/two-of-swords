import { earningLineIncomplete } from "./completeness";
import type { ResidualResult } from "./results-contracts";
import type { StandardOverviewMonth } from "./overview-contracts";
import { standardOverviewMonth } from "./overview-projection";
import { accountKey, compare, sum } from "./results-presentation";
import { asPercent, decimalText, fromCents } from "./decimal";

/** Only recipient-scoped display facts cross the server boundary. */
export type StandardCalculationLine = {
  key: string;
  account: string;
  identifier: string | null;
  earningType: string;
  kind: "rate" | "supplied" | "fixed" | "adjustment" | "no-residual";
  basis: string | null;
  sourcePayout: string | null;
  rate: string | null;
  amount: string | null;
  excluded: boolean;
  incomplete: boolean;
};
export type StandardMerchant = {
  id: string;
  name: string;
  canOpenMerchant: boolean;
  accounts: number;
  earnings: string | null;
  earningsIncomplete: boolean;
  unknown: number;
  excluded: number;
  lines: StandardCalculationLine[];
};
export type StandardMonth = {
  id: string;
  publication: { revision: number; at: string } | null;
  totals: StandardOverviewMonth;
  merchants: StandardMerchant[];
};
export type StandardMonthView = {
  month: StandardMonth;
  previous: StandardMonth;
};

export function previousCalendarMonth(month: string) {
  const [year, number] = month.split("-").map(Number);
  return new Date(Date.UTC(year, number - 2, 1)).toISOString().slice(0, 10);
}

/** Uses immutable evidence, not current account ownership or current terms. */
export function projectStandardMonth(
  month: string,
  result: ResidualResult | null,
  payeeId: string | null,
  visible: Set<string>,
): StandardMonth {
  const totals = standardOverviewMonth(month, result, payeeId);
  if (result && !result.approval?.at)
    throw new Error("Publication metadata unavailable");
  const value: StandardMonth = {
    id: month,
    publication: result
      ? { revision: result.revision, at: result.approval!.at }
      : null,
    totals,
    merchants: [],
  };
  const recipient = result?.recipients.find((p) => p.payeeId === payeeId);
  if (!result || !recipient) return value;
  const merchants = new Map<string, StandardMerchant>();
  const accountIds = new Map<string, Set<string>>();
  const merchant = (id: string) => {
    let row = merchants.get(id);
    if (!row) {
      row = {
        id,
        name:
          result.merchants.find((m) => m.id === id)?.name ??
          "Merchant unavailable",
        canOpenMerchant: visible.has(id),
        accounts: 0,
        earnings: null,
        earningsIncomplete: false,
        unknown: 0,
        excluded: 0,
        lines: [],
      };
      merchants.set(id, row);
      accountIds.set(id, new Set());
    }
    return row;
  };
  for (const [index, line] of recipient.detail.lines.entries()) {
    const row = merchant(line.merchantId);
    const evidence = result.evidence.find((e) => e.id === line.contributionId);
    const contribution = result.summary.contributions.find(
      (c) => c.id === line.contributionId,
    );
    const scope = result.inputs.scopes.find((s) => s.id === line.scheduleId);
    const component = scope?.component;
    const supplied = line.basis === "source_payout";
    const fixed = !line.contributionId;
    // Override provenance is frozen separately from the recipient component.
    const override =
      !!line.changeId ||
      (!!scope?.agreement_schedule_id && !line.agreementVersionId);
    const type =
      component === "primary"
        ? "Direct"
        : component === "merchant_referral" || component === "agent_referral"
          ? "Referral"
          : fixed
            ? "Monthly amount"
            : "Earnings";
    row.lines.push({
      key: `line:${index}`,
      account: fixed
        ? "Monthly amount"
        : evidence
          ? evidence.provider
          : "Account unavailable",
      identifier: evidence?.identifier ?? line.identifier,
      earningType: override && !fixed ? `${type} · Override` : type,
      kind: fixed
        ? "fixed"
        : supplied
          ? "supplied"
          : line.basis === "none" && line.amount === "0"
            ? "no-residual"
            : "rate",
      // Exclusion affects earned totals, not availability of frozen source facts.
      basis: contribution?.amount ?? null,
      sourcePayout: supplied
        ? (line.sourcePayout?.amount ?? line.amount)
        : null,
      rate: line.rate === null ? null : asPercent(line.rate),
      amount: line.amount,
      excluded: !!line.excluded,
      incomplete: earningLineIncomplete(result, line),
    });
    if (evidence) accountIds.get(row.id)!.add(accountKey(evidence));
    else if (line.accountId) accountIds.get(row.id)!.add(line.accountId);
  }
  for (const adjustment of recipient.detail.adjustments) {
    merchant(adjustment.merchant_id).lines.push({
      key: `adjustment:${adjustment.id}`,
      account: "Earnings adjustment",
      identifier: null,
      earningType: "This month only",
      kind: "adjustment",
      basis: null,
      sourcePayout: null,
      rate: null,
      amount: decimalText(fromCents(adjustment.cents)),
      excluded: false,
      incomplete: false,
    });
  }
  for (const row of merchants.values()) {
    row.accounts = accountIds.get(row.id)!.size;
    row.earningsIncomplete = row.lines.some((l) => l.incomplete);
    row.earnings = sum(
      row.lines.filter((l) => !l.excluded).map((l) => l.amount),
    );
    row.unknown = row.lines.filter(
      (l) => !l.excluded && l.amount === null,
    ).length;
    row.excluded = row.lines.filter((l) => l.excluded).length;
  }
  value.merchants = [...merchants.values()];
  return value;
}

export type StandardSort = {
  key: "name" | "accounts" | "earnings";
  dir: "asc" | "desc";
};
/** Full-population search/sort; the UI limits only the resulting list. */
export function standardMerchantRows(
  merchants: StandardMerchant[],
  query: string,
  sort: StandardSort,
) {
  const q = query.trim().toLowerCase();
  return merchants
    .filter(
      (m) =>
        !q ||
        m.name.toLowerCase().includes(q) ||
        m.lines.some(
          (l) =>
            l.identifier?.toLowerCase().includes(q) ||
            l.account.toLowerCase().includes(q),
        ),
    )
    .sort((a, b) => {
      if (
        sort.key === "earnings" &&
        (a.earnings === null) !== (b.earnings === null)
      )
        return a.earnings === null ? 1 : -1;
      const order =
        sort.key === "name"
          ? a.name.localeCompare(b.name)
          : sort.key === "accounts"
            ? a.accounts - b.accounts
            : compare(a.earnings, b.earnings);
      return (
        (sort.dir === "asc" ? order : -order) ||
        a.name.localeCompare(b.name) ||
        a.id.localeCompare(b.id)
      );
    });
}
