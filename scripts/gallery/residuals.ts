import {
  calculateResiduals,
  type CalculationInput,
} from "@/modules/residuals/calculator";
import { roundCents, decimal } from "@/modules/residuals/decimal";
import { projectStandardMonth } from "@/modules/residuals/standard-month";
import type { ResidualResult } from "@/modules/residuals/results-contracts";
import type {
  MonthView,
  SourceView,
} from "@/modules/residuals/intake-contracts";
import { names, stamp } from "./fixtures";
const source: SourceView = {
  id: "demo-source",
  definitionId: "demo-definition",
  provider: "CardConnect / Fiserv",
  reportScope: "Residual detail · Sheet0",
  role: "revenue",
  format: "xlsx",
  mapping: { catalogId: "cardconnect" },
  disposition: "ready",
  reason: null,
  artifactId: "demo-artifact",
  filename: "demo-october-residuals.xlsx",
  sizeBytes: "1024",
  checksum: "0".repeat(64),
  receivedAt: stamp,
  knownRevenue: "22400",
  missingAmounts: 0,
  sourcePeriods: [],
  replacesSourceId: null,
  previous: [],
};
function result(month: string, amounts: number[]): ResidualResult {
  const inputs: CalculationInput = {
    month,
    merchantIds: names.map((_, i) => "demo-" + i),
    lines: amounts.map((n, i) => ({
      id: "demo-line-" + i,
      source_id: source.id,
      coordinate: "Sheet0!" + (i + 2),
      adapter_version: "demo",
      merchant_id: "demo-" + i,
      account_id: "demo-account-" + i,
      amount: String(n),
      disposition: "ready",
    })),
    accounts: names.map((_, i) => ({
      id: "demo-account-" + i,
      merchant_id: "demo-" + i,
      identifier: "DEMO-MID-" + (101 + i),
    })),
    scopes: names.map((_, i) => ({
      id: "demo-scope-" + i,
      payee_id: "demo-northstar",
      name: "Northstar Partners",
      component: "primary",
      merchant_id: "demo-" + i,
      account_id: null,
      agreement_schedule_id: null,
      generation: 1,
    })),
    terms: names.map((_, i) => ({
      id: "demo-term-" + i,
      schedule_id: "demo-scope-" + i,
      generation: 1,
      effective_month: "2026-08-01",
      cancelled: false,
      actor: "Morgan Ellis",
      reason: "Illustrative partner allocation",
      mode: "percent",
      basis: "payline_top_line",
      rate: "0.5",
      low_rate: null,
      moderate_rate: null,
      high_rate: null,
      monthly_cents: null,
    })),
    risk: [],
    changes: [],
    adjustments: [],
    decisions: [],
  };
  const calc = calculateResiduals(inputs);
  return {
    version: 1,
    revisionId: "demo-" + month,
    revision: 1,
    month,
    status: "approved",
    approval: {
      requestId: "demo-approval",
      userId: "demo-user",
      name: "Morgan Ellis",
      at: stamp,
    },
    generation: 1,
    asOf: stamp,
    dependencyDigest: "demo-digest",
    calculationVersion: "demo",
    calculationRequestId: "demo-calculation",
    current: true,
    summary: calc.summary,
    recipients: calc.recipients.map((r) => ({
      ...r,
      name: "Northstar Partners",
      roundedCents:
        r.preciseAmount === null ? null : roundCents(decimal(r.preciseAmount)),
    })),
    inputs,
    evidence: inputs.lines.map((line, i) => ({
      id: line.id,
      sourceId: source.id,
      coordinate: line.coordinate,
      rawAmount: line.amount,
      rawIdentifiers: { identifiers: [] },
      sourcePeriod: month,
      provider: source.provider,
      catalogId: "cardconnect",
      accountKind: "processor",
      identifier: "DEMO-MID-" + (101 + i),
      merchantId: line.merchant_id,
      accountId: line.account_id,
      originalMerchantId: line.merchant_id,
      originalAccountId: line.account_id,
    })),
    sources: [source],
    merchants: names.map((name, i) => ({ id: "demo-" + i, name, revision: 1 })),
    accounts: inputs.accounts.map((a) => ({
      id: a.id,
      merchantId: a.merchant_id,
      provider: source.provider,
      kind: "processor",
      identifier: a.identifier!,
      namespace: "mid",
    })),
    partners: [
      { id: "demo-northstar", name: "Northstar Partners", kind: "agent" },
    ],
    decisions: [],
    history: [],
    termConflicts: [],
    termBaselines: [],
    readiness: {
      ready: true,
      blockers: [],
      partial: false,
      received: 1,
      expected: 1,
      excludedSources: 0,
    },
    package: null,
  };
}
export const october = result("2026-10-01", [6800, 5200, 4400, 3600, 2400]);
export const september = result("2026-09-01", [6200, 4800, 4200, 3200, 2150]);
export const residualView: MonthView = {
  month: october.month,
  draft: null,
  published: {
    id: october.revisionId,
    revision: 1,
    generation: 1,
    status: "approved",
    savedAt: stamp,
    parentApprovedRevisionId: null,
    sources: [source],
    candidates: [],
    calculated: true,
  },
  pending: [],
};
export const standardMonth = {
  month: projectStandardMonth(
    october.month,
    october,
    "demo-northstar",
    new Set(names.map((_, i) => "demo-" + i)),
  ),
  previous: projectStandardMonth(
    september.month,
    september,
    "demo-northstar",
    new Set(names.map((_, i) => "demo-" + i)),
  ),
};
export const merchantEconomics: import("@/modules/residuals/economics-contracts").MerchantEconomicsView =
  {
    merchantId: "demo-0",
    name: names[0],
    month: october.month,
    admin: true,
    ownPayeeId: null,
    accounts: [
      {
        id: "demo-account-0",
        provider: source.provider,
        kind: "processor",
        identifier: "DEMO-MID-101",
      },
    ],
    partners: october.partners,
    scopes: october.inputs.scopes.slice(0, 1),
    terms: october.inputs.terms.slice(0, 1),
    risk: { risk_tier: "low", source_kind: "manual" },
    recorded: [],
  };
