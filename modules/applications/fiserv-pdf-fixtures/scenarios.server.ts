import "server-only";

import {
  BASE_FISERV_PDF_FIXTURE_VALUES,
  MAPPING_LABEL_FISERV_PDF_FIXTURE_VALUES,
} from "./base-fixture.server";
import type {
  FiservPdfFixtureScenario,
  FiservPdfFixtureScenarioOption,
  FiservPdfFixtureValues,
} from "./types";

export const FISERV_PDF_FIXTURE_SCENARIOS: readonly FiservPdfFixtureScenario[] = [
  {
    id: "llc-dba-one-owner-ic-plus",
    label: "LLC, DBA, one owner, IC+",
    description: "Complete recognizable synthetic happy path.",
    mode: "recognizable_synthetic",
    expectedResult: "warning",
    expectedWarnings: ["Known low-confidence and unresolved contract entries remain visible."],
    sections: ["business", "owner", "processing", "bank", "pricing"],
  },
  {
    id: "mapping-label-diagnostic",
    label: "Mapping-label diagnostic",
    description: "Short labels make it easier to see where fields land.",
    mode: "mapping_label_diagnostic",
    overrides: MAPPING_LABEL_FISERV_PDF_FIXTURE_VALUES,
    expectedResult: "warning",
    expectedWarnings: ["Diagnostic labels are synthetic and intentionally short."],
    sections: ["business", "owner", "processing", "bank", "pricing"],
  },
  {
    id: "sole-proprietor-no-dba",
    label: "Sole proprietor, no DBA",
    description: "Exercises no-DBA and company-structure product-decision handling.",
    mode: "recognizable_synthetic",
    overrides: {
      "business.legalName": "Sole Fixture Studio",
      "business.dbaName": "",
      "business.companyStructure": "sole_proprietor",
      "owner[].ownershipPercent": 100,
      "ownerMeta.hasAdditionalOwners25Percent": false,
    },
    expectedResult: "warning",
    expectedWarnings: ["No-DBA and company-structure mappings remain product decisions."],
    sections: ["business", "owner"],
  },
  {
    id: "corporation-flat-rate",
    label: "Corporation, flat rate",
    description: "Exercises corporation metadata and flat-rate pricing values.",
    mode: "recognizable_synthetic",
    overrides: {
      "business.legalName": "Northstar Test Corporation",
      "business.companyStructure": "private_corporation",
      "pricing.mode": "flat_rate",
      "pricing.visaQualifiedRate": 2.75,
      "pricing.mastercardQualifiedRate": 2.75,
      "pricing.discoverQualifiedRate": 2.75,
      "pricing.amexQualifiedRate": 3.25,
    },
    expectedResult: "warning",
    expectedWarnings: ["Public/private corporation mapping remains a product decision."],
    sections: ["business", "pricing"],
  },
  {
    id: "surcharge-checking",
    label: "Surcharge, checking",
    description: "Representative surcharge pricing with checking account metadata.",
    mode: "recognizable_synthetic",
    overrides: {
      "pricing.mode": "surcharge",
      "pricing.creditCardSurcharge": 3,
      "bank.accountType": "checking",
    },
    expectedResult: "warning",
    expectedWarnings: ["Surcharge agreement-text mapping is not rendered by this story."],
    sections: ["pricing", "bank"],
  },
  {
    id: "multiple-owners",
    label: "Multiple owners",
    description: "Exercises current repeated-owner limitations honestly.",
    mode: "recognizable_synthetic",
    overrides: {
      "ownerMeta.hasAdditionalOwners25Percent": true,
      "owner[].repeatedOwners": "Owner 2: Riley Fixture, 25%",
      "owner[].ownershipPercent": 75,
    },
    expectedResult: "warning",
    expectedWarnings: ["Repeated owner collection and indexing remain downstream-owned."],
    sections: ["owner"],
  },
  {
    id: "no-additional-25-percent-owner",
    label: "No additional 25% owner",
    description: "Exercises blank or inferred additional-owner behavior.",
    mode: "recognizable_synthetic",
    overrides: {
      "ownerMeta.hasAdditionalOwners25Percent": false,
      "owner[].ownershipPercent": 100,
      "owner[].repeatedOwners": "",
    },
    expectedResult: "warning",
    expectedWarnings: ["Direct additional-owner answer remains a product decision."],
    sections: ["owner"],
  },
  {
    id: "savings-account",
    label: "Savings account",
    description: "Exercises bank account-type target-missing reporting.",
    mode: "recognizable_synthetic",
    overrides: {
      "bank.accountType": "savings",
    },
    expectedResult: "warning",
    expectedWarnings: ["Bank account type has no identified PDF target."],
    sections: ["bank"],
  },
  {
    id: "missing-optional-values",
    label: "Missing optional values",
    description: "Optional values omitted while required mapped fields still generate.",
    mode: "recognizable_synthetic",
    overrides: {
      "business.dbaName": "",
      "business.website": "",
      "pricing.gatewaySetupFee": "",
      "pricing.gatewayMonthlyFee": "",
      "pricing.wirelessMonthlyFee": "",
    },
    expectedResult: "warning",
    expectedWarnings: ["Optional missing values are report warnings, not blockers."],
    sections: ["business", "pricing"],
  },
  {
    id: "missing-required-legal-name",
    label: "Missing required legal name",
    description: "Required source-value failure; no PDF should be produced.",
    mode: "recognizable_synthetic",
    overrides: {
      "business.legalName": "",
    },
    expectedResult: "blocking_failure",
    expectedWarnings: [],
    expectedBlockingFailure: "Required fixture value is missing.",
    sections: ["business"],
  },
  {
    id: "invalid-transaction-mix",
    label: "Invalid transaction mix",
    description: "Transaction percentages do not total 100; no PDF should be produced.",
    mode: "recognizable_synthetic",
    overrides: {
      "processing.transactionMethod.cardPresent": 50,
      "processing.transactionMethod.keyed": 10,
      "processing.transactionMethod.mailTelephoneOrder": 10,
      "processing.transactionMethod.ecommerce": 10,
      "processing.transactionMethod.totalEquals100": false,
    },
    expectedResult: "blocking_failure",
    expectedWarnings: [],
    expectedBlockingFailure: "Transaction method percentages must total 100.",
    sections: ["processing"],
  },
] as const;

export function listFiservPdfFixtureScenarios(): FiservPdfFixtureScenarioOption[] {
  return FISERV_PDF_FIXTURE_SCENARIOS.map((scenario) => ({
    id: scenario.id,
    label: scenario.label,
    description: scenario.description,
    mode: scenario.mode,
    expectedResult: scenario.expectedResult,
    expectedWarnings: scenario.expectedWarnings,
    expectedBlockingFailure: scenario.expectedBlockingFailure,
    sections: scenario.sections,
  }));
}

export function getFiservPdfFixtureScenario(scenarioId: string) {
  return FISERV_PDF_FIXTURE_SCENARIOS.find(
    (scenario) => scenario.id === scenarioId,
  );
}

export function buildFiservPdfFixtureValues(
  scenario: FiservPdfFixtureScenario,
): FiservPdfFixtureValues {
  const base =
    scenario.id === "mapping-label-diagnostic"
      ? MAPPING_LABEL_FISERV_PDF_FIXTURE_VALUES
      : BASE_FISERV_PDF_FIXTURE_VALUES;

  return {
    ...base,
    ...(scenario.overrides ?? {}),
  };
}

export function validateFiservPdfFixtureValues(values: FiservPdfFixtureValues) {
  const transactionKeys = [
    "processing.transactionMethod.cardPresent",
    "processing.transactionMethod.keyed",
    "processing.transactionMethod.mailTelephoneOrder",
    "processing.transactionMethod.ecommerce",
  ];
  const transactionTotal = transactionKeys.reduce(
    (sum, key) => sum + Number(values[key] ?? 0),
    0,
  );

  if (transactionTotal !== 100) {
    return {
      valid: false,
      error: "Transaction method percentages must total 100.",
    };
  }

  return { valid: true, error: null };
}
