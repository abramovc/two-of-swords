import type { ResidualResult, ResultEvidence } from "./results-contracts";
import {
  accountKey,
  isMonthlySourceCoverageIssue,
  monthlySourceCoverageMerchants,
} from "./results-presentation";
import { formatMonth } from "./intake-contracts";

export type AccountTask = {
  key: string;
  lines: ResultEvidence[];
  reasons: string[];
};
/** A presentation projection, never approval authority. Account tasks retain every source row. */
export function reviewTasks(r: ResidualResult) {
  const group = (lines: ResultEvidence[]): AccountTask[] =>
    [...new Set(lines.map(accountKey))].map((key) => {
      const selected = lines.filter((l) => accountKey(l) === key);
      return {
        key,
        lines: selected,
        reasons: [
          ...new Set(
            r.summary.issues
              .filter((i) => selected.some((l) => l.id === i.contributionId))
              .map((i) => i.reason),
          ),
        ],
      };
    });
  const unresolved = r.evidence.filter((l) =>
    r.summary.issues.some((i) => i.contributionId === l.id),
  );
  const duplicate = unresolved.filter(
    (l) =>
      r.summary.contributions.find((c) => c.id === l.id)?.sourceTreatment
        ?.pending,
  );
  const matching = unresolved.filter(
    (l) =>
      !l.merchantId ||
      !l.accountId ||
      r.summary.issues.some(
        (i) =>
          i.contributionId === l.id &&
          i.reason === "Account association requires review",
      ),
  );
  const amounts = r.evidence.filter((l) =>
    r.summary.contributions.some(
      (c) => c.id === l.id && c.included && c.amount === null,
    ),
  );
  const setup = unresolved.filter(
    (l) =>
      l.merchantId &&
      l.accountId &&
      !duplicate.includes(l) &&
      !matching.includes(l) &&
      r.summary.issues.some(
        (i) =>
          i.contributionId === l.id && i.reason !== "Source amount is unknown" &&
          i.reason !== "Revenue decision requires review after replacement",
      ),
  );
  const files = r.sources.filter(
    (s) =>
      s.disposition !== "ready" &&
      s.disposition !== "excluded" &&
      (s.role === "revenue" ||
        s.artifactId !== null ||
        s.disposition !== "awaiting"),
  );
  const changed = [
    ...new Set([...r.termConflicts, ...(r.reviewRequired ?? [])]),
  ];
  const business = [
    ...new Set(
      r.summary.issues
        .filter((i) => i.contributionId === null && !isMonthlySourceCoverageIssue(i))
        .map((i) => i.reason),
    ),
  ];
  const tasks = {
    files,
    sourceCoverage: monthlySourceCoverageMerchants(r),
    matching: group(matching),
    amounts: group(amounts),
    setup: group(setup),
    duplicates: group(duplicate),
    changed,
    business,
  };
  const parts = [
    files.length &&
      `${files.length} file${files.length === 1 ? " needs" : "s need"} attention`,
    tasks.sourceCoverage.length &&
      `${tasks.sourceCoverage.length} Merchant source coverage check${tasks.sourceCoverage.length === 1 ? "" : "s"}`,
    tasks.matching.length &&
      `${tasks.matching.length} account${tasks.matching.length === 1 ? " needs" : "s need"} matching`,
    tasks.amounts.length &&
      `${tasks.amounts.length} account${tasks.amounts.length === 1 ? " has" : "s have"} missing amounts`,
    tasks.setup.length &&
      `${tasks.setup.length} account${tasks.setup.length === 1 ? " needs" : "s need"} Partner setup`,
    business.length &&
      `${business.length} monthly payout check${business.length === 1 ? "" : "s"}`,
    tasks.duplicates.length &&
      `${tasks.duplicates.length} account${tasks.duplicates.length === 1 ? " needs" : "s need"} source comparison`,
    changed.length &&
      `1 results review (${changed.length} Merchant${changed.length === 1 ? "" : "s"})`,
    !r.current && "calculation needs updating",
  ].filter(Boolean);
  if (!parts.length && !r.readiness.ready)
    parts.push("review remaining readiness requirements");
  return {
    ...tasks,
    summary: parts.length
      ? `Finish ${formatMonth(r.month)}: ${parts.join(" · ")}`
      : "Ready for final review",
  };
}

/** Same exact namespace/provider/kind boundary as intake; never name-only suggestions. */
export function evidencedAccount(r: ResidualResult, lines: ResultEvidence[]) {
  const choices = lines.map((line) => {
    const ids = line.rawIdentifiers.identifiers ?? [];
    return r.accounts.filter(
      (a) =>
        a.provider.toLowerCase() === line.provider.toLowerCase() &&
        a.kind === line.accountKind &&
        ((ids[0]?.eligible &&
          a.namespace === ids[0].namespace &&
          a.identifier === ids[0].value) ||
          a.sourceReferences?.some((ref) =>
            ids.some(
              (id) =>
                id.eligible &&
                id.namespace === ref.namespace &&
                id.value === ref.identifier,
            ),
          )),
    );
  });
  return choices.length &&
    choices.every((c) => c.length === 1 && c[0].id === choices[0][0]?.id)
    ? choices[0][0]
    : null;
}
