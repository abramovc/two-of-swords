export const PAYMENT_PROCESSING_ECONOMICS_V1_RULES_VERSION =
  "payment_processing_economics_v1" as const;

export const PAYMENT_PROCESSING_PROCESSORS = [
  "nexio",
  "maverick",
  "nuvei",
  "ems",
  "cardconnect",
  "fiserv",
  "other"
] as const;

export const PAYMENT_PROCESSING_RISK_TYPES = [
  "low",
  "moderate",
  "high"
] as const;

export type PaymentProcessingProcessor =
  (typeof PAYMENT_PROCESSING_PROCESSORS)[number];
export type PaymentProcessingRiskType =
  (typeof PAYMENT_PROCESSING_RISK_TYPES)[number];

export type PaymentProcessingEconomicsInput = {
  rulesVersion: unknown;
  processor: unknown;
  otherProcessorName?: unknown;
  riskType: unknown;
  approvedMonthlyProcessingVolumeCents: unknown;
  basisPoints: unknown;
};

export type PaymentProcessingEconomicsField =
  | "rulesVersion"
  | "processor"
  | "otherProcessorName"
  | "riskType"
  | "approvedMonthlyProcessingVolumeCents"
  | "basisPoints";

export type ValidatedPaymentProcessingEconomicsV1Profile = {
  rulesVersion: typeof PAYMENT_PROCESSING_ECONOMICS_V1_RULES_VERSION;
  processor: PaymentProcessingProcessor;
  otherProcessorName: string | null;
  riskType: PaymentProcessingRiskType;
  approvedMonthlyProcessingVolumeCents: bigint;
  basisPoints: number;
};

export type PaymentProcessingEconomicsV1Calculation = {
  expectedVolumeFactorBasisPoints: 7000;
  processorSplitBasisPoints: number;
  highRiskBinFeeBasisPoints: number;
  netBasisPoints: number;
  estimatedMonthlyRecurringRevenueCents: bigint;
};

export type PaymentProcessingEconomicsResult =
  | {
      ok: true;
      profile: ValidatedPaymentProcessingEconomicsV1Profile;
      economics: PaymentProcessingEconomicsV1Calculation;
    }
  | {
      ok: false;
      fieldErrors: Partial<Record<PaymentProcessingEconomicsField, string>>;
    };

type ProcessorRules = {
  splits: Record<PaymentProcessingRiskType, number>;
  highRiskBinFeeBasisPoints: number;
};

const EXPECTED_VOLUME_FACTOR_BASIS_POINTS = 7000;
const ZERO = BigInt(0);
const TWO = BigInt(2);
const BASIS_POINTS_DENOMINATOR = BigInt(10_000);
const ESTIMATED_MRR_DENOMINATOR = BASIS_POINTS_DENOMINATOR ** BigInt(3);
const POSTGRES_BIGINT_MAX = BigInt("9223372036854775807");
const POSTGRES_INTEGER_MAX = 2_147_483_647;

const PROCESSOR_RULES: Record<PaymentProcessingProcessor, ProcessorRules> = {
  nexio: {
    splits: { low: 9000, moderate: 7000, high: 7000 },
    highRiskBinFeeBasisPoints: 6
  },
  maverick: {
    splits: { low: 9000, moderate: 8000, high: 7000 },
    highRiskBinFeeBasisPoints: 30
  },
  nuvei: {
    splits: { low: 7000, moderate: 7000, high: 5000 },
    highRiskBinFeeBasisPoints: 30
  },
  ems: {
    splits: { low: 8000, moderate: 7000, high: 5000 },
    highRiskBinFeeBasisPoints: 20
  },
  cardconnect: {
    splits: { low: 8500, moderate: 8500, high: 8500 },
    highRiskBinFeeBasisPoints: 2
  },
  fiserv: {
    splits: { low: 10_000, moderate: 10_000, high: 10_000 },
    highRiskBinFeeBasisPoints: 2
  },
  other: {
    splits: { low: 7000, moderate: 7000, high: 5000 },
    highRiskBinFeeBasisPoints: 30
  }
};

function isProcessor(value: unknown): value is PaymentProcessingProcessor {
  return (
    typeof value === "string" &&
    PAYMENT_PROCESSING_PROCESSORS.some((processor) => processor === value)
  );
}

function isRiskType(value: unknown): value is PaymentProcessingRiskType {
  return (
    typeof value === "string" &&
    PAYMENT_PROCESSING_RISK_TYPES.some((riskType) => riskType === value)
  );
}

function parsePositiveBigInt(value: unknown) {
  if (typeof value === "bigint") {
    return value > ZERO && value <= POSTGRES_BIGINT_MAX ? value : null;
  }

  if (typeof value === "number") {
    return Number.isSafeInteger(value) && value > 0 ? BigInt(value) : null;
  }

  if (
    typeof value === "string" &&
    value.length <= 19 &&
    /^\d+$/.test(value)
  ) {
    const parsed = BigInt(value);

    return parsed > ZERO && parsed <= POSTGRES_BIGINT_MAX ? parsed : null;
  }

  return null;
}

function parsePositiveInteger(value: unknown) {
  if (typeof value === "number") {
    return Number.isSafeInteger(value) &&
      value > 0 &&
      value <= POSTGRES_INTEGER_MAX
      ? value
      : null;
  }

  if (
    typeof value === "string" &&
    value.length <= 10 &&
    /^\d+$/.test(value)
  ) {
    const parsed = Number(value);

    return Number.isSafeInteger(parsed) &&
      parsed > 0 &&
      parsed <= POSTGRES_INTEGER_MAX
      ? parsed
      : null;
  }

  return null;
}

function calculatePaymentProcessingEconomicsV1(
  profile: ValidatedPaymentProcessingEconomicsV1Profile
): PaymentProcessingEconomicsV1Calculation {
  const rules = PROCESSOR_RULES[profile.processor];
  const highRiskBinFeeBasisPoints =
    profile.riskType === "high" ? rules.highRiskBinFeeBasisPoints : 0;
  const netBasisPoints = profile.basisPoints - highRiskBinFeeBasisPoints;
  const processorSplitBasisPoints = rules.splits[profile.riskType];
  const estimatedMrrNumerator =
    profile.approvedMonthlyProcessingVolumeCents *
    BigInt(EXPECTED_VOLUME_FACTOR_BASIS_POINTS) *
    BigInt(netBasisPoints) *
    BigInt(processorSplitBasisPoints);

  return {
    expectedVolumeFactorBasisPoints: EXPECTED_VOLUME_FACTOR_BASIS_POINTS,
    processorSplitBasisPoints,
    highRiskBinFeeBasisPoints,
    netBasisPoints,
    estimatedMonthlyRecurringRevenueCents:
      (estimatedMrrNumerator + ESTIMATED_MRR_DENOMINATOR / TWO) /
      ESTIMATED_MRR_DENOMINATOR
  };
}

export function calculatePaymentProcessingEconomics(
  input: PaymentProcessingEconomicsInput
): PaymentProcessingEconomicsResult {
  const fieldErrors: Partial<
    Record<PaymentProcessingEconomicsField, string>
  > = {};

  if (input.rulesVersion !== PAYMENT_PROCESSING_ECONOMICS_V1_RULES_VERSION) {
    fieldErrors.rulesVersion = "Payment Processing Economics v1 is required.";
  }

  const processor = isProcessor(input.processor) ? input.processor : null;

  if (!processor) {
    fieldErrors.processor = "Select a supported processor.";
  }

  const riskType = isRiskType(input.riskType) ? input.riskType : null;

  if (!riskType) {
    fieldErrors.riskType = "Select a supported risk type.";
  }

  const otherProcessorName =
    typeof input.otherProcessorName === "string"
      ? input.otherProcessorName.trim()
      : "";

  if (processor === "other" && !otherProcessorName) {
    fieldErrors.otherProcessorName = "Enter the processor name.";
  } else if (processor && processor !== "other" && input.otherProcessorName != null) {
    fieldErrors.otherProcessorName =
      "A processor name is only allowed when Processor is Other.";
  }

  const approvedMonthlyProcessingVolumeCents = parsePositiveBigInt(
    input.approvedMonthlyProcessingVolumeCents
  );

  if (approvedMonthlyProcessingVolumeCents === null) {
    fieldErrors.approvedMonthlyProcessingVolumeCents =
      "Approved monthly processing volume must be a positive whole number of cents.";
  }

  const basisPoints = parsePositiveInteger(input.basisPoints);

  if (basisPoints === null) {
    fieldErrors.basisPoints = "Basis Points must be a positive whole number.";
  }

  if (
    processor &&
    riskType === "high" &&
    basisPoints !== null &&
    basisPoints <= PROCESSOR_RULES[processor].highRiskBinFeeBasisPoints
  ) {
    fieldErrors.basisPoints =
      "For High Risk, Basis Points must exceed the processor BIN fee.";
  }

  if (
    Object.keys(fieldErrors).length > 0 ||
    !processor ||
    !riskType ||
    approvedMonthlyProcessingVolumeCents === null ||
    basisPoints === null
  ) {
    return { ok: false, fieldErrors };
  }

  const profile: ValidatedPaymentProcessingEconomicsV1Profile = {
    rulesVersion: PAYMENT_PROCESSING_ECONOMICS_V1_RULES_VERSION,
    processor,
    otherProcessorName: processor === "other" ? otherProcessorName : null,
    riskType,
    approvedMonthlyProcessingVolumeCents,
    basisPoints
  };

  return {
    ok: true,
    profile,
    economics: calculatePaymentProcessingEconomicsV1(profile)
  };
}
