import assert from "node:assert/strict";

import {
  PAYMENT_PROCESSING_ECONOMICS_V1_RULES_VERSION,
  calculatePaymentProcessingEconomics,
  type PaymentProcessingProcessor,
  type PaymentProcessingRiskType
} from "@/modules/merchants/payment-processing-economics-v1";

const ruleExpectations: ReadonlyArray<
  readonly [
    PaymentProcessingProcessor,
    PaymentProcessingRiskType,
    number,
    number
  ]
> = [
  ["nexio", "low", 9000, 0],
  ["nexio", "moderate", 7000, 0],
  ["nexio", "high", 7000, 6],
  ["maverick", "low", 9000, 0],
  ["maverick", "moderate", 8000, 0],
  ["maverick", "high", 7000, 30],
  ["nuvei", "low", 7000, 0],
  ["nuvei", "moderate", 7000, 0],
  ["nuvei", "high", 5000, 30],
  ["ems", "low", 8000, 0],
  ["ems", "moderate", 7000, 0],
  ["ems", "high", 5000, 20],
  ["cardconnect", "low", 8500, 0],
  ["cardconnect", "moderate", 8500, 0],
  ["cardconnect", "high", 8500, 2],
  ["fiserv", "low", 10_000, 0],
  ["fiserv", "moderate", 10_000, 0],
  ["fiserv", "high", 10_000, 2],
  ["other", "low", 7000, 0],
  ["other", "moderate", 7000, 0],
  ["other", "high", 5000, 30]
];

function calculate(
  overrides: Partial<{
    rulesVersion: unknown;
    processor: unknown;
    otherProcessorName: unknown;
    riskType: unknown;
    approvedMonthlyProcessingVolumeCents: unknown;
    basisPoints: unknown;
  }> = {}
) {
  return calculatePaymentProcessingEconomics({
    rulesVersion: PAYMENT_PROCESSING_ECONOMICS_V1_RULES_VERSION,
    processor: "fiserv",
    riskType: "low",
    approvedMonthlyProcessingVolumeCents: BigInt(10_000_000),
    basisPoints: 100,
    ...overrides
  });
}

for (const [processor, riskType, split, binFee] of ruleExpectations) {
  const result = calculate({
    processor,
    riskType,
    otherProcessorName: processor === "other" ? "  Acme Processing  " : undefined
  });

  assert.equal(result.ok, true, `${processor}/${riskType} should be valid`);

  if (!result.ok) {
    continue;
  }

  assert.equal(result.economics.expectedVolumeFactorBasisPoints, 7000);
  assert.equal(result.economics.processorSplitBasisPoints, split);
  assert.equal(result.economics.highRiskBinFeeBasisPoints, binFee);
  assert.equal(result.economics.netBasisPoints, 100 - binFee);
  assert.equal(
    result.profile.otherProcessorName,
    processor === "other" ? "Acme Processing" : null
  );

  const expectedMrrCents =
    (BigInt(10_000_000) *
      BigInt(7000) *
      BigInt(100 - binFee) *
      BigInt(split) +
      BigInt(500_000_000_000)) /
    BigInt(1_000_000_000_000);
  assert.equal(
    result.economics.estimatedMonthlyRecurringRevenueCents,
    expectedMrrCents
  );
}

const halfUpTie = calculate({
  approvedMonthlyProcessingVolumeCents: BigInt(50_000),
  basisPoints: 1
});
assert.equal(halfUpTie.ok, true);
if (halfUpTie.ok) {
  assert.equal(
    halfUpTie.economics.estimatedMonthlyRecurringRevenueCents,
    BigInt(4)
  );
}

const noIntermediateRounding = calculate({
  approvedMonthlyProcessingVolumeCents: BigInt(1),
  basisPoints: 5001
});
assert.equal(noIntermediateRounding.ok, true);
if (noIntermediateRounding.ok) {
  assert.equal(
    noIntermediateRounding.economics.estimatedMonthlyRecurringRevenueCents,
    BigInt(0)
  );
}

for (const [processor, binFee] of [
  ["nexio", 6],
  ["maverick", 30],
  ["nuvei", 30],
  ["ems", 20],
  ["cardconnect", 2],
  ["fiserv", 2],
  ["other", 30]
] as const) {
  const invalid = calculate({
    processor,
    otherProcessorName: processor === "other" ? "Acme" : undefined,
    riskType: "high",
    basisPoints: binFee
  });
  assert.equal(invalid.ok, false);
  if (!invalid.ok) {
    assert.match(invalid.fieldErrors.basisPoints ?? "", /must exceed/i);
  }

  const valid = calculate({
    processor,
    otherProcessorName: processor === "other" ? "Acme" : undefined,
    riskType: "high",
    basisPoints: binFee + 1
  });
  assert.equal(valid.ok, true);
  if (valid.ok) {
    assert.equal(valid.economics.netBasisPoints, 1);
  }
}

for (const [overrides, field] of [
  [{ rulesVersion: "payment_processing_economics_v2" }, "rulesVersion"],
  [{ processor: "unknown" }, "processor"],
  [{ riskType: "medium" }, "riskType"],
  [{ approvedMonthlyProcessingVolumeCents: 0 }, "approvedMonthlyProcessingVolumeCents"],
  [{ approvedMonthlyProcessingVolumeCents: "1.00" }, "approvedMonthlyProcessingVolumeCents"],
  [{ approvedMonthlyProcessingVolumeCents: Number.MAX_SAFE_INTEGER + 1 }, "approvedMonthlyProcessingVolumeCents"],
  [{ approvedMonthlyProcessingVolumeCents: "9223372036854775808" }, "approvedMonthlyProcessingVolumeCents"],
  [{ approvedMonthlyProcessingVolumeCents: "0".repeat(1000) + "1" }, "approvedMonthlyProcessingVolumeCents"],
  [{ basisPoints: 0 }, "basisPoints"],
  [{ basisPoints: 1.5 }, "basisPoints"],
  [{ basisPoints: "50.0" }, "basisPoints"],
  [{ basisPoints: "2147483648" }, "basisPoints"],
  [{ basisPoints: "0".repeat(1000) + "1" }, "basisPoints"]
] as const) {
  const result = calculate(overrides);
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.ok(result.fieldErrors[field]);
  }
}

const databaseMaximums = calculate({
  approvedMonthlyProcessingVolumeCents: "9223372036854775807",
  basisPoints: "2147483647"
});
assert.equal(databaseMaximums.ok, true);

const missingOtherName = calculate({
  processor: "other",
  otherProcessorName: "   "
});
assert.equal(missingOtherName.ok, false);
if (!missingOtherName.ok) {
  assert.ok(missingOtherName.fieldErrors.otherProcessorName);
}

const unexpectedOtherName = calculate({
  processor: "fiserv",
  otherProcessorName: "Not allowed"
});
assert.equal(unexpectedOtherName.ok, false);
if (!unexpectedOtherName.ok) {
  assert.ok(unexpectedOtherName.fieldErrors.otherProcessorName);
}

console.log("Payment Processing Economics v1 checks passed.");
