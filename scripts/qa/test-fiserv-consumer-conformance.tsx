import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import React from "react";
import { getTableName, type Table } from "drizzle-orm";
import { renderToStaticMarkup } from "react-dom/server";
import {
  FISERV_V3_FIELD_DEFINITIONS as fields,
  getFiservDraftPathValue,
  getFiservFieldLabel,
} from "@/modules/applications/fiserv-v2-field-contract";
import { FISERV_V3_CONSUMER_BINDINGS as bindings } from "@/modules/applications/fiserv-v3-consumer-bindings";
import {
  checkFiservV3PdfBindingTransforms,
  checkFiservV3ConsumerConformance as check,
  FISERV_V3_CONSUMER_SURFACES as surfaces,
  type FiservV3ConsumerEvidence,
} from "@/modules/applications/fiserv-v3-consumer-conformance";
import { getFiservDraftData, getFiservDraftDataWithUpdatedSection } from "@/modules/applications/fiserv-draft";
import { packagePolicies } from "@/modules/package-policy";
import { projectFiservMerchantReviewBusiness } from "@/modules/applications/fiserv-merchant-review-business";
import {
  FISERV_PDF_MAPPING_ENTRIES,
  FISERV_PDF_MAPPING_IDENTITY,
  validateFiservPdfCanonicalFieldLinks,
  validateFiservPdfInventoryContractTargets,
} from "@/modules/applications/fiserv-pdf-mapping";
import {
  getFiservPricingPayload,
  getInitialFiservPricingValues,
} from "@/modules/pricing/fiserv-v2-pricing-contract";

async function main() {
  // Render the actual client components without invoking their server actions.
  // No database, browser, Blob, or lifecycle writes. This is author-side proof.
  const require = createRequire(import.meta.url);
  require.extensions[".css"] = (module) => { module.exports = {}; };
  require.cache[require.resolve("server-only")] = {
    exports: {},
  } as NodeJS.Module;
  require.cache[require.resolve("@/modules/online-forms/actions")] = {
    exports: new Proxy(
      {},
      {
        get: () => async () => {
          throw new Error("A render must not execute an action");
        },
      },
    ),
  } as NodeJS.Module;
  Object.assign(globalThis, { React });
  function mockReadModule(path: string, exports: Record<string, unknown>) {
    require.cache[require.resolve(path)] = { exports } as NodeJS.Module;
  }
  // Only IO is mocked; production projections, validation, route wiring and editors run.
  const readRows = (table: Table) => {
    switch (getTableName(table)) {
      case "public_submission_bank_accounts":
        return [{ maskedSummary: bankSummary }];
      case "applications":
        assert.ok(linkSourceRow, "Link-source fixture must be initialized");
        return [linkSourceRow];
      case "individual_packet_completion_links":
        return [];
      default:
        throw new Error(`Unexpected read fixture: ${getTableName(table)}`);
    }
  };
  mockReadModule("@/db/client", {
    getDb: () => ({
      execute: async () => ({
        rows: [
          {
            applicationRevision: 1,
            applicationDraftData: signedReadDraft,
            sessionAutosaveData: {},
            sessionEmail: "qa@example.test",
            recipientFirstName: "Recipient",
            recipientLastName: "Override",
            recipientEmail: "recipient@example.test",
            recipientTitle: "President",
            pricingData,
          },
        ],
      }),
      select: () => ({
        from: (table: Table) => {
          const query = {
            leftJoin: () => query,
            where: () => Object.assign(Promise.resolve(readRows(table)), {
              limit: async () => readRows(table),
              orderBy: () => ({ limit: async () => readRows(table) }),
            }),
          };
          return query;
        },
      }),
    }),
  });
  mockReadModule("@/modules/online-forms/owner-identity-records", {
    getPublicSubmissionOwnerIdentityMaskedSummariesForSession: async () =>
      identity,
  });
  mockReadModule("@/modules/online-forms/fiserv-packet-documents", {
    // This projection fixture supplies eligible document IO; real authority and
    // lifecycle ordering remain in the packet/submission integration suites.
    hasFiservPacketDocumentAuthority: async () => true,
    getFiservPacketDocumentRows: async () => [],
    getFiservPacketDocumentReceipts: async () => [],
  });
  const { PublicFormBusinessStep } =
    require("@/components/online-forms/public-form-business-step") as typeof import("@/components/online-forms/public-form-business-step");
  const { PublicFormOwnersStep } =
    require("@/components/online-forms/public-form-owners-step") as typeof import("@/components/online-forms/public-form-owners-step");
  const { PublicFormProcessingStep } =
    require("@/components/online-forms/public-form-processing-step") as typeof import("@/components/online-forms/public-form-processing-step");
  const { PublicFormBankStep } =
    require("@/components/online-forms/public-form-bank-step") as typeof import("@/components/online-forms/public-form-bank-step");
  const review =
    require("@/components/online-forms/public-form-review-step") as typeof import("@/components/online-forms/public-form-review-step");
  const signed =
    require("@/modules/online-forms/fiserv-signed-review") as typeof import("@/modules/online-forms/fiserv-signed-review");
  const { buildFiservCanonicalValues } =
    require("@/modules/applications/fiserv-pdf-generation/application-draft") as typeof import("@/modules/applications/fiserv-pdf-generation/application-draft");

  const draft = getFiservDraftData({
    fiservApplicationFieldContractVersion: 3,
  });
  for (const field of fields.filter(
    (f) => f.storageBoundary === "normal_packet_data",
  )) {
    const parts = field.draftPath.split(".");
    let parent: unknown = draft;
    for (const part of parts.slice(0, -1))
      parent = (parent as Record<string, unknown>)[part];
    (parent as Record<string, unknown>)[parts.at(-1)!] =
      field.options?.[0].value ??
      (
        {
          boolean: true,
          currency: "1234.56",
          percent: "100",
          date: "2020-01-02",
          ein: "123456789",
          email: "qa@example.test",
          phone: "6025550100",
          zip: "85001",
          state: "AZ",
          url: "https://example.test",
        } as Record<string, unknown>
      )[field.valueType] ??
      `QA ${field.id}`;
  }
  draft.business.industry = "0742";
  draft.business.legalAddressSameAsBusiness = false;
  draft.business.billingAddressSource = "legal";
  draft.processing.currentlyProcessesCreditCards = true;
  let signedReadDraft = draft;
  const parsed = getFiservDraftData(draft);
  for (const field of fields.filter(
    (f) => f.storageBoundary === "normal_packet_data",
  )) {
    assert.deepEqual(
      getFiservDraftPathValue(parsed, field.draftPath),
      getFiservDraftPathValue(draft, field.draftPath),
      `${field.id}: draft adapter dropped or changed current answer`,
    );
  }
  for (const policy of packagePolicies) {
    const identityField = policy.fields.find((field) => field.fieldKey === "businessLegalName");
    assert.equal(identityField?.label, "Legal Business Name", policy.id);
    assert.equal(identityField?.sourceCsvLabel, "Legal Name", policy.id);
  }
  assert.equal(getFiservFieldLabel("business_legal_name", 3), "Legal Business Name");
  assert.equal(packagePolicies.find((policy) => policy.id === "cardconnect")?.fields.find(
    (field) => field.fieldKey === "businessTaxFilingName",
  )?.label, "Tax Filing Name");
  // Prior label-only editor payloads remain supported; canonical keys win.
  for (const label of ["Legal Name", "Legal name"]) {
    const legacy = getFiservDraftDataWithUpdatedSection({
      currentDraftData: { business: { legalName: "Before LLC" } },
      section: "business", rows: [{ label, value: "Legacy LLC" }],
    });
    assert.equal(legacy.business.legalName, "Legacy LLC");
  }
  const renamed = getFiservDraftDataWithUpdatedSection({
    currentDraftData: draft, section: "business", rows: [
      { fieldKey: "business_legal_name", label: "Legal Business Name", value: "Canonical LLC" },
      { label: "Legal Name", value: "Wrong fallback LLC" },
    ],
  });
  assert.equal(renamed.business.legalName, "Canonical LLC");
  const noop = () => {};
  const props = {
    formSlug: "packet/synthetic",
    packetPackage: "fiserv",
    currentSession: { email: "qa@example.test", autosaveData: draft },
    showSavedMessage: false,
    onBack: noop,
    onSaved: noop,
  };
  const controls = {
    business: renderToStaticMarkup(<PublicFormBusinessStep {...props} />),
    owner: renderToStaticMarkup(
      <PublicFormOwnersStep
        {...props}
        ownerIdentitySummaries={[]}
        onBackToBusiness={noop}
      />,
    ),
    processing: renderToStaticMarkup(
      <PublicFormProcessingStep {...props} onBackToOwners={noop} />,
    ),
    bank: renderToStaticMarkup(
      <PublicFormBankStep
        {...props}
        bankSummary={null}
        onBackToProcessing={noop}
      />,
    ),
  };
  const merchant = new Set(
    Object.entries(controls).flatMap(([section, html]) =>
      [
        ...html.matchAll(
          /<(?:input|select|textarea)\b[^>]*\b(?:name|id)="([^"]+)"/g,
        ),
      ].map((match) => `${section}:${match[1]}`),
    ),
  );
  const bank = {
    bankName: "QA Bank",
    accountType: "checking" as const,
    routingNumber: "122105155",
    accountNumber: "000123456789",
  };
  const bankSummary = {
    bankName: bank.bankName,
    accountType: bank.accountType,
    accountLast4: "6789",
    routingLast4: "5155",
    purpose: "deposits_and_withdrawals" as const,
    savedAt: "2026-01-01T00:00:00Z",
  };
  const identity = [
    {
      ownerIndex: 0,
      fieldKey: "date_of_birth" as const,
      hasValue: true as const,
      label: "Date of birth saved" as const,
      savedAt: bankSummary.savedAt,
    },
    {
      ownerIndex: 0,
      fieldKey: "ssn" as const,
      hasValue: true as const,
      label: "SSN saved" as const,
      ssnLast4: "6789",
      savedAt: bankSummary.savedAt,
    },
  ];
  const business = projectFiservMerchantReviewBusiness({ autosaveData: draft });
  const merchantRows = [
    ...review.getBusinessRows(draft, "fiserv", business),
    ...review.getOwnerRows(draft, "fiserv", identity),
    ...review.getProcessingRows(draft, false, "fiserv"),
    ...review.getBankRows(bankSummary),
  ];
  function reviewTargets(rows: { label: string; value: string }[]) {
    const labels = new Set(
      rows.filter((row) => row.value).map((row) => row.label),
    );
    const targets = new Set(
      fields
        .filter((field) => labels.has(field.label))
        .map((field) => field.id),
    );
    for (const [id, label] of Object.entries({
      business_address_aggregate: getFiservFieldLabel("business_address", 3),
      legal_address_aggregate: getFiservFieldLabel("legal_address", 3),
      billing_address_source: "Billing address",
      bank_name: "Bank name",
      bank_account_type: "Account",
      bank_account_number: "Account",
      bank_routing_number: "Routing",
    })) {
      if (labels.has(label)) targets.add(id);
    }
    return targets;
  }
  const pricingData = getFiservPricingPayload(
    "ic_plus",
    getInitialFiservPricingValues("ic_plus", "fiserv_v3"),
    "fiserv_v3",
  ).pricingData;
  const target = {
    applicationId: "synthetic",
    organizationId: "synthetic",
    publicSubmissionSessionId: "synthetic",
    primarySignerRecipientId: "synthetic",
    completionLinkId: "synthetic",
  };
  const signedModel = await signed.getFiservSignedReviewReadModel(target);
  assert.ok(signedModel, "production signed Review model must be eligible");
  const signedBusinessIdentity = signedModel.application.businessRows.find(
    (row) => row.canonicalFieldId === "business_legal_name",
  );
  assert.equal(signedBusinessIdentity?.label, "Legal Business Name");
  assert.equal(signedBusinessIdentity?.value, draft.business.legalName);
  const signedRows = [
    ...signedModel.application.businessRows,
    ...signedModel.application.ownerRows,
    ...signedModel.application.processingRows,
    ...signedModel.application.bankRows,
  ];
  assert.equal(
    signedModel.application.ownerRows.find(
      (row) => row.label === getFiservFieldLabel("owner_email", 3),
    )?.value,
    "recipient@example.test",
  );
  // Enrolling an aggregate must retain each member, not merely its heading.
  for (const rows of [merchantRows, signedRows]) {
    for (const [id, address] of [
      ["business_address", draft.business.businessAddress],
      ["legal_address", draft.business.legalAddress],
      ["owner_home_address", draft.owners[0].homeAddress],
    ] as const) {
      const value = rows.find(
        (row) => row.label === getFiservFieldLabel(id, 3),
      )?.value;
      for (const member of Object.values(address)) {
        assert.ok(
          value?.includes(member),
          `${id}: aggregate dropped ${member}`,
        );
      }
    }
  }
  const canonical = buildFiservCanonicalValues({
    draft,
    bank,
    ownerDateOfBirth: "1990-01-01",
    ownerSsn: "123456789",
    pricingData,
  });
  // Finite expectations exercise the actual specialized adapter for every enrolled
  // enum option. They do not derive expected output from its implementation.
  const adapterInput = {
    draft,
    bank,
    ownerDateOfBirth: "1990-01-01",
    ownerSsn: "123456789",
    pricingData,
  };
  const companyCases = {
    "Sole Proprietor": "sole",
    LLC: "llc",
    "Private Corporation": "privateCorporation",
    "Public Corporation": "publicCorporation",
    Partnership: "partnership",
    "Non-profit": "nonprofit",
    "Association / Estate": null,
    "Medical / Legal Corporation": null,
  };
  const cardCases = {
    in_person_only: ["100", "0", "100", "0", "0", "0"],
    phone_or_manually_keyed_only: ["0", "100", "0", "0", "100", "0"],
    online_ecommerce_only: ["0", "100", "0", "0", "0", "100"],
    in_person_and_phone_or_manually_keyed: ["50", "50", "50", "0", "50", "0"],
  };
  const deliveryCases = {
    "0-7 days": "zeroToSeven",
    "8-14 days": "eightToFourteen",
    "15-30 days": "fifteenToThirty",
    "31+ days": "thirtyOneToNinety",
  };
  const refundCases = {
    "No refunds": [true, false, false],
    "Exchange only": [false, true, false],
    "Store credit": [false, true, false],
    "Refund within 30 days": [false, false, true],
    Other: [false, false, false],
  };
  for (const [id, cases] of [
    ["company_structure", companyCases],
    ["card_acceptance_method", cardCases],
    ["transaction_to_delivery_timeframe", deliveryCases],
    ["refund_policy_type", refundCases],
  ] as const) {
    assert.deepEqual(
      Object.keys(cases).sort(),
      fields
        .find((field) => field.id === id)!
        .options!.map((option) => option.value)
        .sort(),
      `${id} / pdf+signing: option missing behavioral case`,
    );
  }
  for (const [companyStructure, selected] of Object.entries(companyCases)) {
    const values = buildFiservCanonicalValues({
      ...adapterInput,
      draft: { ...draft, business: { ...draft.business, companyStructure } },
    });
    for (const key of [
      "sole",
      "llc",
      "privateCorporation",
      "publicCorporation",
      "partnership",
      "nonprofit",
    ]) {
      assert.equal(
        values[`business.companyStructure.${key}`],
        key === selected,
        `company_structure / pdf+signing: ${companyStructure}`,
      );
    }
  }
  for (const [cardAcceptanceMethod, expected] of Object.entries(cardCases) as [
    keyof typeof cardCases,
    string[],
  ][]) {
    const values = buildFiservCanonicalValues({
      ...adapterInput,
      draft: {
        ...draft,
        processing: { ...draft.processing, cardAcceptanceMethod },
      },
    });
    assert.deepEqual(
      ["swiped", "keyed", "pos", "mail", "phone", "internet"].map(
        (key) => values[`processing.transactionMethod.${key}`],
      ),
      expected,
      `card_acceptance_method / pdf+signing: ${cardAcceptanceMethod}`,
    );
  }
  for (const [
    averageTransactionToDeliveryTimeframe,
    selected,
  ] of Object.entries(deliveryCases)) {
    const values = buildFiservCanonicalValues({
      ...adapterInput,
      draft: {
        ...draft,
        processing: {
          ...draft.processing,
          averageTransactionToDeliveryTimeframe,
        },
      },
    });
    for (const key of Object.values(deliveryCases)) {
      assert.equal(
        values[`processing.fulfillment.${key}`],
        key === selected ? "100" : "0",
        `transaction_to_delivery_timeframe / pdf+signing: ${averageTransactionToDeliveryTimeframe}`,
      );
    }
  }
  const assertRefund = (values: typeof canonical, expected: boolean[]) =>
    assert.deepEqual(
      ["none", "exchange", "full"].map(
        (key) => values[`processing.refund.${key}`],
      ),
      expected,
      "refund_policy_type / pdf+signing: incompatible adapter meaning",
    );
  for (const [refundPolicyType, expected] of Object.entries(refundCases)) {
    const values = buildFiservCanonicalValues({
      ...adapterInput,
      draft: {
        ...draft,
        processing: { ...draft.processing, refundPolicyType },
      },
    });
    assertRefund(values, expected);
  }
  assert.throws(
    () =>
      assertRefund(
        { ...canonical, "processing.refund.full": true },
        refundCases["No refunds"],
      ),
    /refund_policy_type.*incompatible adapter/,
  );
  for (const sameAs of [false, true]) {
    for (const billingAddressSource of ["business", "legal"] as const) {
      const sample = {
        ...draft,
        business: {
          ...draft.business,
          legalAddressSameAsBusiness: sameAs,
          billingAddressSource,
        },
      };
      const values = buildFiservCanonicalValues({
        ...adapterInput,
        draft: sample,
      });
      const source = sameAs ? "business" : billingAddressSource;
      assert.equal(values["business.billingAddress.source"], source);
      const address =
        source === "business"
          ? sample.business.businessAddress
          : sample.business.legalAddress;
      for (const key of ["street", "city", "state", "zip"] as const)
        assert.equal(
          values[`business.billingAddress.${key}`],
          address[key],
          `billing_address_source / pdf+signing: ${key}`,
        );
    }
  }
  for (const [companyStructure, taxId, expectedSsn] of [
    ["Sole Proprietor", "123456789", true],
    ["LLC", "123456789", false],
    ["Sole Proprietor", "987654321", false],
  ] as const) {
    const values = buildFiservCanonicalValues({
      ...adapterInput,
      draft: {
        ...draft,
        business: { ...draft.business, companyStructure, taxId },
      },
    });
    assert.equal(values["business.taxIdType.ssn"], expectedSsn);
    assert.equal(values["business.taxIdType.ein"], !expectedSsn);
  }
  const withRecipient = buildFiservCanonicalValues({
    ...adapterInput,
    primarySignerEmail: "recipient@example.test",
  });
  assert.equal(withRecipient["contact.email"], "recipient@example.test");
  assert.equal(withRecipient["owner[].email"], draft.owners[0].email);
  const monthly = buildFiservCanonicalValues({
    ...adapterInput,
    draft: {
      ...draft,
      processing: { ...draft.processing, grossMonthlySalesVolume: "100.005" },
    },
  });
  assert.deepEqual(
    [
      "annualSales",
      "networkAnnualVolume.mcVisa",
      "networkAnnualVolume.discover",
      "networkAnnualVolume.amex",
    ].map((key) => monthly[`processing.${key}`]),
    ["1200.12", "1020.10", "60.01", "120.01"],
  );
  const { fingerprint } =
    require("@/modules/applications/fiserv-final-artifacts/crypto") as typeof import("@/modules/applications/fiserv-final-artifacts/crypto");
  assert.equal(
    fingerprint(FISERV_PDF_MAPPING_ENTRIES),
    FISERV_PDF_MAPPING_IDENTITY.checksumSha256,
  );
  const inventory = validateFiservPdfInventoryContractTargets(
    JSON.parse(
      readFileSync(
        "docs/reference/fiserv/fiserv-citizens-mpa-v2905-2026.inventory.json",
        "utf8",
      ),
    ),
  );
  assert.deepEqual(inventory.missingNamedTargets, []);
  assert.deepEqual(inventory.incompatibleTargetTypes, []);
  assert.deepEqual(inventory.duplicateDestinationOwners, []);
  const { getFiservOrdinarySigningValues, FISERV_SIGNING_PROTECTED_FIELDS } =
    require("@/modules/applications/fiserv-signing-input-snapshots/snapshot") as typeof import("@/modules/applications/fiserv-signing-input-snapshots/snapshot");
  const ordinarySigning = getFiservOrdinarySigningValues(canonical);
  for (const key of [
    "owner[].dateOfBirth",
    "owner[].ssn",
    "bank.name",
    "bank.accountType",
    "bank.routingNumber",
    "bank.accountNumber",
  ]) {
    assert.ok(key in canonical);
    assert.ok(
      !(key in ordinarySigning),
      `${key}: leaked into ordinary signing values`,
    );
  }
  const { FiservSignedReviewJourney } =
    require("@/components/online-forms/fiserv-signed-review-journey") as typeof import("@/components/online-forms/fiserv-signed-review-journey");
  const signedRoot = (
    <FiservSignedReviewJourney
      token="synthetic"
      continueAction={async () => ({ ok: true })}
      model={signedModel}
    />
  );
  const merchantRoot = (
    <review.PublicFormReviewStep
      form={{
        slug: "packet/synthetic",
        productType: "payment_processing",
        packetPackage: "fiserv",
      }}
      currentSession={{ autosaveData: draft }}
      bankSummary={bankSummary}
      ownerIdentitySummaries={identity}
      documentSummaries={[]}
      showPricing={false}
      fiservPricingDisclosure={null}
      reviewLinks={[]}
      showReviewLinks={false}
      requestedDocuments={[]}
      showRequestedDocuments={false}
      showBankSection
      onEditBusiness={noop}
      onEditOwners={noop}
      onEditProcessing={noop}
      onEditBank={noop}
      onEditDocuments={noop}
      onBackToDocuments={noop}
    />
  );
  const signedMarkup = renderToStaticMarkup(signedRoot);
  const merchantMarkup = renderToStaticMarkup(merchantRoot);
  assert.ok(merchantMarkup.includes("Processing profile"));
  assert.ok(signedMarkup.includes("Processing"));
  // Test-only initial-state fixture: execute both real roots with boolean state
  // enabled so the real accordion branches mount. All components/props/children
  // stay intact. This proves expanded wiring, not browser clicks or interaction.
  function renderExpandedReview(root: React.ReactElement) {
    const useState = React.useState;
    try {
      React.useState = ((initial?: unknown) =>
        useState(initial === false ? true : initial)) as typeof React.useState;
      return renderToStaticMarkup(root);
    } finally {
      React.useState = useState;
    }
  }
  const merchantExpandedMarkup = renderExpandedReview(merchantRoot);
  const signedExpandedMarkup = renderExpandedReview(signedRoot);
  const escapedText = (value: string) =>
    renderToStaticMarkup(<span>{value}</span>).replace(
      /^<span>|<\/span>$/g,
      "",
    );
  // Observe adjacent label/value cells from the actual root output, excluding
  // collapsed summaries and hidden form data. Neither helper output nor a direct
  // SummaryRows render supplies consumer evidence.
  function presentedReviewRows(
    html: string,
    rows: { label: string; value: string }[],
  ) {
    const cells = [
      ...html.matchAll(
        /<(?:span|dt)\b[^>]*>([^<]*)<\/(?:span|dt)><(?:span|dd)\b[^>]*>([^<]*)<\/(?:span|dd)>/g,
      ),
    ];
    return rows.filter((row) =>
      cells.some(
        (cell) =>
          cell[1] === escapedText(row.label) &&
          cell[2] === escapedText(row.value),
      ),
    );
  }
  for (const [surface, collapsed, expanded, rows] of [
    ["merchant_review", merchantMarkup, merchantExpandedMarkup, merchantRows],
    ["signed_review", signedMarkup, signedExpandedMarkup, signedRows],
  ] as const) {
    assert.ok(collapsed.includes('aria-expanded="false"'));
    assert.ok(expanded.includes('aria-expanded="true"'));
    assert.equal(
      presentedReviewRows(collapsed, [...rows]).length,
      0,
      `${surface}: collapsed output cannot prove rows`,
    );
    const rendered = reviewTargets(presentedReviewRows(expanded, [...rows]));
    for (const id of [
      "gross_monthly_sales_volume",
      "highest_ticket_amount",
      "transaction_to_delivery_timeframe",
      "refund_policy_type",
      "has_additional_owners_25_pct",
    ]) {
      assert.ok(
        rendered.has(id),
        `${id} / ${surface}: missing expanded root row`,
      );
    }
    assert.ok(!expanded.includes(bank.accountNumber));
    assert.ok(!expanded.includes(bank.routingNumber));
    assert.ok(!expanded.includes("1990-01-01"));
  }
  for (const [amount, expected] of [
    ["75.5", "$75.50"],
    ["0", "$0.00"],
    ["", undefined],
  ]) {
    const sample = {
      ...draft,
      processing: { ...draft.processing, averageTicket: amount },
    };
    const rows = review.getProcessingRows(sample, false, "fiserv");
    assert.equal(
      rows.find(
        (row) =>
          row.label === getFiservFieldLabel("processing_average_ticket", 3),
      )?.value,
      expected,
    );
  }
  // Actual native select option values, including historical-version selection.
  for (const field of fields.filter((field) => field.options)) {
    const html = controls[field.publicSection];
    const select = [
      ...html.matchAll(/<select\b([^>]*)>([\s\S]*?)<\/select>/g),
    ].find((match) => match[1].includes(`name="${field.publicFormFieldName}"`));
    if (!select) continue; // MCC and radio/custom controls retain their own fixtures.
    const options = [...select[2].matchAll(/<option\b[^>]*value="([^"]*)"/g)]
      .map((match) => match[1])
      .filter(Boolean);
    assert.deepEqual(
      options.sort(),
      field.options!.map((option) => option.value).sort(),
      `${field.id}: rendered options differ`,
    );
  }
  for (const field of fields.filter(
    (field) => field.valueType === "currency" || field.valueType === "percent",
  )) {
    const input = [
      ...controls[field.publicSection].matchAll(/<input\b[^>]*>/g),
    ].find((match) => match[0].includes(`name="${field.publicFormFieldName}"`));
    assert.ok(
      input?.[0].includes('inputMode="decimal"') ||
        input?.[0].includes('inputmode="decimal"'),
      `${field.id}: decimal control binding changed`,
    );
  }
  // Invoke the actual page, then render its actual section editor with its row props.
  mockReadModule("next/font/google", { Inter: () => ({ className: "" }) });
  mockReadModule("next/headers", { headers: async () => new Headers() });
  mockReadModule("@/lib/app-context", {
    getCurrentAppContext: async () => ({
      organization: { id: "synthetic", name: "QA" },
      user: { id: "synthetic" },
      membership: { role: "member", canRevealSensitiveData: false },
    }),
  });
  mockReadModule("@/modules/applications/queries", {
    getApplicationForOrganization: async () => ({
      id: "synthetic",
      organizationId: "synthetic",
      draftData: draft,
      packetSetup: { packetPackage: "fiserv", signatureRequired: true },
      productType: "payment_processing",
      status: "draft",
      archivedAt: null,
      createdAt: new Date("2026-01-01"),
      updatedAt: new Date("2026-01-01"),
      recipients: [],
      notes: [],
      responsibilityHistory: [],
      publicSubmission: null,
      completionLink: null,
    }),
  });
  const { getFullStandardDraftDefaultPricing } = require("@/modules/applications/full-standard-draft-pilot") as typeof import("@/modules/applications/full-standard-draft-pilot");
  const linkSourceRow = {
    archivedAt: null, status: "draft", merchantId: null, draftData: draft,
    packetSetupId: "synthetic", packetPackage: "fiserv", signatureRequired: true,
    primarySignerRecipientId: null, primarySignerId: null, hasUnboundRecipients: false,
    primarySignerFirstName: null, primarySignerLastName: null, primarySignerEmail: null,
    signerIsOwner: null, configuredOwnerCount: null, ownerOneInitializedAt: null,
    ownerName: "QA", ownerEmail: "qa@example.test", ownerMembershipStatus: "active",
    ...getFullStandardDraftDefaultPricing("fiserv_v3"),
    hasPublicSubmissionSession: false, hasSigningCeremony: false, hasSigningInputSnapshot: false,
  };
  mockReadModule("@/modules/applications/activity", {
    getApplicationActivity: () => [],
  });
  mockReadModule("@/modules/applications/application-overview-signing", { getApplicationOverviewSigningEvidence: async () => ({ acceptedAt: null, awaiting: false }) });
  mockReadModule("@/modules/applications/fiserv-final-artifacts", {
    getFiservFinalArtifactStatus: async () => null,
  });
  mockReadModule("@/modules/applications/fiserv-accepted-execution-authority", {
    hasAcceptedFiservExecution: async () => false,
  });
  mockReadModule("@/modules/online-forms/document-request-rows", {
    getApplicationDocumentStateWithFiles: async () => ({
      requestedRows: [],
      supportingRows: [],
      requestedCount: 0,
      receivedRequestedCount: 0,
      activeFileCount: 0,
    }),
  });
  const { default: ApplicationDetailPage } =
    require("@/app/dashboard/applications/[id]/page") as typeof import("@/app/dashboard/applications/[id]/page");
  const { DetailSection } =
    require("@/app/dashboard/applications/[id]/application-detail-workspace") as typeof import("@/app/dashboard/applications/[id]/application-detail-workspace");
  const page = await ApplicationDetailPage({
    params: Promise.resolve({ id: "synthetic" }),
  });
  const application = page.props.children[1].props
    .application as import("@/app/dashboard/applications/[id]/application-detail-workspace").ApplicationDetailWorkspaceData;
  assert.equal(application.canEnsureFullStandardCompletionLink, true);
  assert.equal(application.completionLinkUnavailable, false);
  linkSourceRow.ownerMembershipStatus = "inactive";
  const unavailablePage = await ApplicationDetailPage({ params: Promise.resolve({ id: "synthetic" }) });
  const unavailableApplication = unavailablePage.props.children[1].props.application;
  assert.equal(unavailableApplication.canEnsureFullStandardCompletionLink, false);
  assert.equal(unavailableApplication.completionLinkUnavailable, true);
  linkSourceRow.ownerMembershipStatus = "active";
  const internal = new Set<string>(
    Object.values(application.detailSections)
      .flat()
      .map((row) => row.fieldKey)
      .filter((id): id is string => Boolean(id)),
  );
  const editMarkup = (
    id: "business" | "owners" | "processing",
    rows = application.detailSections[id],
    editorApplication = application,
  ) =>
    renderToStaticMarkup(
      <DetailSection
        id={id}
        application={editorApplication}
        editing
        draftRows={rows}
        saving={false}
        ownerIdentityDraft={{ date_of_birth: "", ssn: "" }}
        ownerIdentityFieldErrors={{}}
        sectionFieldErrors={{}}
        onDraftRowsChange={noop}
        onOwnerIdentityDraftChange={noop}
        onSave={noop}
        onCancel={noop}
      />,
    );
  // Standard uses the generic editor and fallback classifier, unlike Fiserv.
  for (const label of ["Legal Business Name", "Changed identity copy"]) {
    const html = editMarkup("business", [{
      fieldKey: "business_legal_name", label, value: "Editable Identity LLC",
    }], { ...application, isFiserv: false, isStandardPreApplication: true });
    assert.match(html, /<input[^>]*name="business_legal_name"/);
    assert.equal(html.split(label).length - 1, 2, "label and placeholder only; no read-only fallback duplicate");
    assert.match(html, /value="Editable Identity LLC"/);
  }
  for (const label of ["Legal Name", "Legal name"]) {
    const html = editMarkup("business", [{ label, value: "Legacy Identity LLC" }],
      { ...application, isFiserv: false, isStandardPreApplication: true });
    assert.match(html, /<input[^>]*value="Legacy Identity LLC"/);
  }
  const lockedIdentity = editMarkup("business", [{
    fieldKey: "business_legal_name", label: "Legal Business Name", value: "Locked LLC", readOnly: true,
  }], { ...application, isFiserv: false, isStandardPreApplication: true });
  assert.match(lockedIdentity, /<input[^>]*readOnly=""/);
  const internalEditMarkup = {
    business: editMarkup("business"),
    owners: editMarkup("owners"),
    processing: editMarkup("processing"),
  };
  function ordinaryEditTargets(markup: typeof internalEditMarkup) {
    const targets = new Set<string>();
    for (const field of fields.filter(
      (field) => field.storageBoundary === "normal_packet_data",
    )) {
      const html =
        markup[
          (field.internalSection === "owner"
            ? "owners"
            : field.internalSection) as keyof typeof internalEditMarkup
        ];
      const label =
        field.id === "billing_address_source" ? "Billing address" : field.label;
      const escapedLabel = renderToStaticMarkup(<span>{label}</span>).replace(
        /^<span>|<\/span>$/g,
        "",
      );
      // The actual editor nests its input/select in a label (MCC is a labeled combobox).
      const control = [...html.matchAll(/<label\b[\s\S]*?<\/label>/g)].find(
        (match) =>
          match[0].includes(escapedLabel) &&
          /<(input|select)\b/.test(match[0]) &&
          match[0].includes(`name="${field.fieldKey}"`),
      );
      const labelFor = [
        ...html.matchAll(
          /<label\b[^>]*for="([^"]+)"[^>]*>([\s\S]*?)<\/label>/g,
        ),
      ].find((match) => match[2].includes(escapedLabel));
      const combobox =
        html.includes(`name="${field.fieldKey}"`) &&
        labelFor &&
        [...html.matchAll(/<input\b[^>]*>/g)].some(
          (match) =>
            match[0].includes(`id="${labelFor[1]}"`) &&
            match[0].includes('role="combobox"'),
        );
      if (control || combobox) targets.add(field.id);
    }
    return targets;
  }
  const internalEdit = ordinaryEditTargets(internalEditMarkup);
  // Protected internal participation is the existing specialized safe display, not an ordinary editor.
  for (const field of fields.filter(
    (field) => field.storageBoundary !== "normal_packet_data",
  )) {
    const html =
      field.storageBoundary === "owner_identity"
        ? internalEditMarkup.owners
        : renderToStaticMarkup(
            <DetailSection
              id="bank"
              application={application}
              editing={false}
              draftRows={application.detailSections.bank}
              saving={false}
              ownerIdentityDraft={{ date_of_birth: "", ssn: "" }}
              ownerIdentityFieldErrors={{}}
              sectionFieldErrors={{}}
              onDraftRowsChange={noop}
              onOwnerIdentityDraftChange={noop}
              onSave={noop}
              onCancel={noop}
            />,
          );
    if (html.includes(field.label)) internalEdit.add(field.id);
  }
  assert.equal(
    (internalEditMarkup.business.match(/>Billing address</g) ?? []).length,
    1,
    "billing_address_source / internal_edit: expected exactly one Billing selector",
  );
  const sameAddressEdit = editMarkup(
    "business",
    application.detailSections.business.map((row) =>
      row.fieldKey === "legal_address_same_as_business"
        ? { ...row, value: "true" }
        : row,
    ),
  );
  assert.ok(
    /<select[^>]*disabled[^>]*>[\s\S]*?<option value="business" selected=""/.test(
      sameAddressEdit,
    ),
    "same-address effective Billing must be Business address",
  );
  const mappingKeys = new Set(
    FISERV_PDF_MAPPING_ENTRIES.map((entry) => entry.canonicalKey),
  );
  // Existing nonprinted participants remain specialized, explicitly acknowledged
  // here so changing a printed binding to unmapped cannot silently satisfy proof.
  const nonprintedPdfKeys = new Set([
    "business.legalAddress.sameAsBusiness",
    "owner[].firstName",
    "owner[].lastName",
    "owner[].email",
    "bank.name",
    "bank.accountType",
  ]);
  for (const binding of bindings.filter(
    (binding) => binding.surface === "pdf",
  )) {
    for (const target of binding.targets) {
      if (target === "business.billingAddress.source") continue; // Selection dependency.
      const entry = FISERV_PDF_MAPPING_ENTRIES.find(
        (entry) => entry.canonicalKey === target,
      );
      assert.equal(
        entry?.status,
        nonprintedPdfKeys.has(target) ? "intentionally_unmapped" : "mapped",
        `${binding.fieldId} / pdf: missing or stale mapping status for ${target}`,
      );
    }
  }
  const pdf = new Set(
    Object.keys(canonical).filter((key) => mappingKeys.has(key)),
  );
  // Billing selection is an adapter dependency; its concrete output is not printed.
  if (canonical["business.billingAddress.source"])
    pdf.add("business.billingAddress.source");
  const evidence: FiservV3ConsumerEvidence = {
    merchant,
    internal,
    internal_edit: internalEdit,
    merchant_review: reviewTargets(
      presentedReviewRows(merchantExpandedMarkup, merchantRows),
    ),
    signed_review: reviewTargets(
      presentedReviewRows(signedExpandedMarkup, signedRows),
    ),
    pdf,
    signing: new Set([
      ...Object.keys(ordinarySigning),
      ...Object.keys(FISERV_SIGNING_PROTECTED_FIELDS),
      ...Object.values(FISERV_SIGNING_PROTECTED_FIELDS).map(
        (key) => `protected:${key}`,
      ),
    ]),
  };
  // Missing real row/control fixtures go through the same production rendering and
  // evidence collection as baseline; declarations alone cannot make them pass.
  const omittedBilling = ordinaryEditTargets({
    ...internalEditMarkup,
    business: editMarkup(
      "business",
      application.detailSections.business.filter(
        (row) => row.fieldKey !== "billing_address_source",
      ),
    ),
  });
  assert.ok(
    check(fields, bindings, {
      ...evidence,
      internal_edit: omittedBilling,
    }).some((f) =>
      f.includes("billing_address_source / internal_edit: missing target"),
    ),
  );
  const omittedMerchantProcessing = renderExpandedReview(
    React.cloneElement(merchantRoot, {
      currentSession: {
        autosaveData: getFiservDraftData({ ...draft, processing: {} }),
      },
    }),
  );
  const omittedSignedProcessing = renderExpandedReview(
    React.cloneElement(signedRoot, {
      model: {
        ...signedModel,
        application: { ...signedModel.application, processingRows: [] },
      },
    }),
  );
  for (const [surface, html, rows] of [
    ["merchant_review", omittedMerchantProcessing, merchantRows],
    ["signed_review", omittedSignedProcessing, signedRows],
  ] as const) {
    assert.ok(
      check(fields, bindings, {
        ...evidence,
        [surface]: reviewTargets(presentedReviewRows(html, [...rows])),
      }).some((f) =>
        f.includes(`processing_average_ticket / ${surface}: missing target`),
      ),
      `${surface}: omitted expanded Processing must fail`,
    );
  }
  for (const id of [
    "card_acceptance_method",
    "processing_average_ticket",
    "currently_processing_credit_cards",
    "current_processor",
  ]) {
    assert.ok(
      internalEdit.has(id),
      `${id}: actual internal edit control missing`,
    );
    assert.ok(
      controls.processing.includes(getFiservFieldLabel(id, 3)),
      `${id}: merchant label missing`,
    );
  }
  const processingControls = [
    ...internalEditMarkup.processing.matchAll(/<label\b[\s\S]*?<\/label>/g),
  ];
  for (const row of application.detailSections.processing) {
    const control = processingControls.find((match) =>
      match[0].includes(row.label),
    )?.[0];
    assert.ok(control, `${row.fieldKey}: actual editable control missing`);
    if (row.options) {
      assert.deepEqual(
        [...control.matchAll(/<option[^>]*value="([^"]+)"/g)].map(
          (match) => match[1],
        ),
        row.options,
        `${row.fieldKey}: options`,
      );
      assert.ok(
        control.includes(`value="${row.value}" selected=""`),
        `${row.fieldKey}: selection`,
      );
    } else
      assert.ok(
        control.includes(`value="${row.value}"`),
        `${row.fieldKey}: value`,
      );
  }
  const noProcessorEdit = editMarkup(
    "processing",
    application.detailSections.processing.map((row) =>
      row.fieldKey === "currently_processing_credit_cards"
        ? { ...row, value: "false" }
        : row,
    ),
  );
  assert.ok(
    !noProcessorEdit.includes(getFiservFieldLabel("current_processor", 3)),
    "internal currentProcessor must hide when false",
  );
  for (const html of [merchantMarkup, signedMarkup]) {
    assert.ok(
      !html.replace(/<[^>]+>/g, "").includes("in_person_only"),
      "collapsed Review uses canonical option label",
    );
    for (const context of [
      "$1234.56 monthly sales",
      "$1234.56 average ticket",
      "$1234.56 highest ticket",
    ])
      assert.ok(html.includes(context), `collapsed Review missing ${context}`);
  }
  for (const rows of [merchantRows, signedRows]) {
    for (const id of [
      "gross_monthly_sales_volume",
      "processing_average_ticket",
      "highest_ticket_amount",
    ]) {
      assert.equal(
        rows.find((row) => row.label === getFiservFieldLabel(id, 3))?.value,
        "$1234.56",
        `${id}: Review currency display`,
      );
    }
  }
  assert.deepEqual(validateFiservPdfCanonicalFieldLinks().findings, []);
  assert.deepEqual(check(fields, bindings, evidence), []);
  assert.deepEqual(
    checkFiservV3PdfBindingTransforms(bindings, FISERV_PDF_MAPPING_ENTRIES),
    [],
  );
  assert.ok(
    checkFiservV3PdfBindingTransforms(
      bindings,
      FISERV_PDF_MAPPING_ENTRIES.map((entry) =>
        entry.canonicalKey === "processing.averageTicket"
          ? { ...entry, transform: "percentage" }
          : entry,
      ),
    ).some((f) => f.includes("requires currency transform")),
  );

  // Positive and adversarial exercises use fixtures only, never Product mutations.
  const representative = fields.find(
    (field) => field.id === "processing_average_ticket",
  )!;
  const addition = {
    ...representative,
    id: "qa_added_amount",
    fieldKey: "qa_added_amount",
    publicFormFieldName: "qaAmount",
    draftPath: "processing.qaAmount",
  };
  const addedBindings = bindings
    .filter((binding) => binding.fieldId === representative.id)
    .map((binding) => ({
      ...binding,
      fieldId: addition.id,
      targets: [
        binding.surface === "merchant"
          ? "processing:qaAmount"
          : "qa_added_amount",
      ],
    }));
  const addedEvidence = Object.fromEntries(
    surfaces.map((surface) => [
      surface,
      new Set([
        ...evidence[surface],
        ...addedBindings
          .filter((b) => b.surface === surface)
          .flatMap((b) => b.targets),
      ]),
    ]),
  ) as unknown as FiservV3ConsumerEvidence;
  assert.deepEqual(
    check(
      [...fields, addition],
      [...bindings, ...addedBindings],
      addedEvidence,
    ),
    [],
  );
  assert.ok(
    check(
      [...fields, addition],
      [...bindings, ...addedBindings],
      evidence,
    ).some((f) => f.includes("qa_added_amount / merchant: missing target")),
  );
  assert.ok(
    check([...fields, addition], bindings, evidence).some((f) =>
      f.includes("qa_added_amount / merchant: missing"),
    ),
  );
  assert.ok(
    check(
      fields,
      bindings.filter(
        (binding) =>
          !(
            binding.fieldId === representative.id &&
            binding.surface === "signed_review"
          ),
      ),
      evidence,
    ).some((f) =>
      f.includes("processing_average_ticket / signed_review: missing"),
    ),
  );
  assert.ok(
    check(
      fields.filter((field) => field.id !== representative.id),
      bindings,
      evidence,
    ).some((f) => f.includes("unknown or removed field")),
  );
  assert.ok(
    check(
      fields.map((field) =>
        field.id === representative.id
          ? { ...field, valueType: "percent", unit: "percent" }
          : field,
      ),
      bindings,
      evidence,
    ).some((f) => f.includes("incompatible type or unit")),
  );
  assert.ok(
    check(
      fields.map((field) =>
        field.id === "card_acceptance_method"
          ? {
              ...field,
              options: [
                ...field.options!,
                { value: "qa_new_option", label: "QA option" },
              ],
            }
          : field,
      ),
      bindings,
      evidence,
    ).some((f) => f.includes("incompatible options")),
  );
  assert.ok(
    check(
      fields.map((field) =>
        field.id === representative.id
          ? { ...field, storageBoundary: "bank", sensitivity: "protected" }
          : field,
      ),
      bindings,
      evidence,
    ).some((f) => f.includes("protected field has ordinary binding")),
  );
  assert.ok(
    check(
      fields.map((field) =>
        field.id === representative.id
          ? { ...field, requirement: "currently_processing" }
          : field,
      ),
      bindings,
      evidence,
    ).some((f) => f.includes("stale conditional participation")),
  );
  const excluded = bindings.find((binding) => binding.exclusion)!;
  assert.equal(excluded.fieldId, "has_additional_owners_25_pct");
  assert.ok(
    check(
      fields,
      bindings.map((binding) =>
        binding === excluded ? { ...binding, exclusion: "" } : binding,
      ),
      evidence,
    ).some((f) => f.includes("unjustified exclusion")),
  );
  const missingOutput = {
    ...evidence,
    pdf: new Set([...pdf].filter((key) => key !== "processing.averageTicket")),
  };
  assert.ok(
    check(fields, bindings, missingOutput).some((f) =>
      f.includes("processing_average_ticket / pdf: missing target"),
    ),
  );

  // Current projection fixes and conditional transitions through the actual callers.
  for (const fieldId of [
    "gross_monthly_sales_volume",
    "highest_ticket_amount",
    "transaction_to_delivery_timeframe",
    "refund_policy_type",
    "has_additional_owners_25_pct",
  ]) {
    assert.ok(
      evidence.merchant_review.has(fieldId),
      `merchant Review omitted ${fieldId}`,
    );
    assert.ok(
      evidence.signed_review.has(fieldId),
      `signed Review omitted ${fieldId}`,
    );
  }
  const changed = getFiservDraftData({
    ...draft,
    business: { ...draft.business, legalAddressSameAsBusiness: true },
    processing: { ...draft.processing, currentlyProcessesCreditCards: false },
  });
  assert.equal(changed.processing.currentProcessor, "");
  assert.equal(changed.business.billingAddressSource, undefined);
  assert.deepEqual(
    changed.business.legalAddress,
    changed.business.businessAddress,
  );
  const changedProcessingMarkup = renderToStaticMarkup(
    <PublicFormProcessingStep
      {...props}
      currentSession={{ autosaveData: changed }}
      onBackToOwners={noop}
    />,
  );
  assert.ok(!changedProcessingMarkup.includes('name="currentProcessor"'));
  assert.ok(controls.processing.includes('name="currentProcessor"'));
  assert.equal(
    projectFiservMerchantReviewBusiness({ autosaveData: changed }).rows.find(
      (row) => row.canonicalFieldId === "legal_address_aggregate",
    )?.value,
    "Same as business address",
  );
  signedReadDraft = changed;
  const changedSignedModel =
    await signed.getFiservSignedReviewReadModel(target);
  assert.ok(changedSignedModel);
  signedReadDraft = draft;
  for (const rows of [
    review.getProcessingRows(changed, false, "fiserv"),
    changedSignedModel.application.processingRows,
  ]) {
    assert.ok(
      !rows.some(
        (row) => row.label === getFiservFieldLabel("current_processor", 3),
      ),
    );
  }
  const changedCanonical = buildFiservCanonicalValues({
    draft: changed,
    bank,
    ownerDateOfBirth: "1990-01-01",
    ownerSsn: "123456789",
    pricingData,
  });
  assert.equal(changedCanonical["processing.currentProcessor"], undefined);
  assert.equal(
    changedCanonical["business.billingAddress.street"],
    changed.business.businessAddress.street,
  );
  for (const version of [2, undefined]) {
    const historical = getFiservDraftData({
      ...draft,
      fiservApplicationFieldContractVersion: version,
    });
    assert.ok(
      !projectFiservMerchantReviewBusiness({
        autosaveData: historical,
      }).rows.some(
        (row) => row.canonicalFieldId === "has_additional_owners_25_pct",
      ),
    );
    if (version === 2)
      assert.equal(
        review.getProcessingRows(historical, false, "fiserv").length,
        4,
      );
  }
  assert.deepEqual(review.getProcessingRows({}, true, "pre_application"), []);
  assert.equal(surfaces.length, 7);
  console.log(
    "738 consumer bindings, actual merchant controls/Review projections, adapter outputs, add/remove/type/options/conditional/protected/exclusion fixtures passed. Production page/editor and signed-model fixtures use mocked reads; not browser or lifecycle proof.",
  );
}
void main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
