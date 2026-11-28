import { projectOpportunityApplicationSources } from "@/modules/opportunities/application-source";
import type { ApplicationLevel2Source } from "@/modules/applications/application-level2";
import { getFiservDraftData } from "@/modules/applications/fiserv-draft";
import { DEFAULT_FISERV_SETUP } from "@/modules/applications/fiserv-setup";
import { toApplicationLevel2Data } from "@/modules/applications/application-level2";
import {
  getFiservPricingPayload,
  getInitialFiservPricingValues,
  validateFiservPricingPayload,
} from "@/modules/pricing/fiserv-v2-pricing-contract";

// Synthetic ordinary values matching the pinned design's density, never customer data.
const answers = getFiservDraftData({
  fiservApplicationFieldContractVersion: 3,
  business: {
    legalName: "Sonoran Shade & Awning LLC",
    dba: "Sonoran Shade",
    businessStartDate: "2016-03-14",
    industry: "1799",
    email: "office@example.test",
    phone: "4805550142",
    website: "https://example.test",
    companyStructure: "LLC",
    stateFiled: "AZ",
    productsServicesSold:
      "Design, fabrication and installation of custom shade structures, retractable awnings and aluminum patio covers for residential and commercial properties across the Phoenix metro area.",
    businessAddress: {
      street: "1820 E University Dr, Suite 104",
      city: "Tempe",
      state: "AZ",
      zip: "85281",
    },
    legalAddressSameAsBusiness: false,
    legalAddress: {
      street: "2390 E Camelback Rd, Suite 130",
      city: "Phoenix",
      state: "AZ",
      zip: "85016",
    },
    billingAddressSource: "legal",
  },
  owners: [
    {
      firstName: "Jordan",
      lastName: "Example",
      email: "jordan@example.test",
      phone: "4805550142",
      title: "Owner",
      ownershipPct: "100",
      homeAddress: {
        street: "123 Example Street",
        city: "Phoenix",
        state: "AZ",
        zip: "85001",
      },
    },
  ],
  processing: {
    currentlyProcessesCreditCards: false,
    averageTicket: "0",
    highestTicketAmount: "500",
    grossMonthlySalesVolume: "12000",
    cardAcceptanceMethod: "in_person_only",
  },
});
const pricing = validateFiservPricingPayload(
  getFiservPricingPayload(
    "surcharge",
    getInitialFiservPricingValues("surcharge", "fiserv_v3"),
    "fiserv_v3",
  ),
).pricing!;
export const level2Fixture = toApplicationLevel2Data({
  id: "10n-816-synthetic",
  statusLabel: "In progress",
  archivedAt: null,
  signedInputsLocked: false,
  canEditApplicationAnswers: true,
  canOfferSensitiveDataReveal: false,
  currentAnswers: answers,
  acceptedSubmissionId: null,
  signingWriteAuthority: "synthetic-authority-1",
  pricingSnapshot: { ...pricing, updatedLabel: "Oct 7, 2026, 12:38 PM MST" },
  fiservSetup: DEFAULT_FISERV_SETUP,
  fiservSetupSource: DEFAULT_FISERV_SETUP,
  isFiserv: true,
  showBankTab: true,
  showPricingTab: true,
  completionLinkLabel: "http://localhost:3816/synthetic-completion",
  completionLinkUnavailable: false,
  detailSections: {
    business: [],
    processing: [],
    owners: [
      {
        fieldKey: "owner_date_of_birth",
        label: "DOB",
        value: "Date of birth saved",
        readOnly: true,
      },
      {
        fieldKey: "owner_ssn",
        label: "SSN",
        value: "SSN ending in 0001",
        readOnly: true,
      },
    ],
    bank: [
      {
        fieldKey: "bank_name",
        label: "Bank name",
        value: "Example Bank",
        readOnly: true,
      },
      {
        fieldKey: "bank_account_type",
        label: "Account type",
        value: "Checking",
        readOnly: true,
      },
      {
        fieldKey: "bank_routing_number",
        label: "Routing number",
        value: "•••• 0001",
        readOnly: true,
      },
      {
        fieldKey: "bank_account_number",
        label: "Account number",
        value: "•••• 0002",
        readOnly: true,
      },
    ],
  },
} satisfies ApplicationLevel2Source);

// Current answers include later fields; only the original sparse handoff confers Source.
const originalSources = projectOpportunityApplicationSources(
  {
    intake: { business_legal_name: "Sonoran Shade & Awning LLC" },
    creatorName: "Jordan Example",
    creatorEmail: null,
  },
  {
    fields: Object.fromEntries(
      Object.entries({
        state_filed: {
          value: "AZ",
          origin: { class: "provider", source: "Middesk" },
          evidence: ["Arizona registry"],
        },
        business_industry: {
          value: "1799",
          origin: { class: "provider", source: "Middesk" },
          businessSupport: {
            sources: ["Derived from NAICS"],
            responseIds: [],
            rule: "naics-v1",
          },
        },
        business_website: {
          value: "https://example.test",
          origin: { class: "provider", source: "Middesk" },
          businessSupport: {
            sources: ["Business website"],
            responseIds: [],
            rule: "direct",
          },
        },
        owner_first_name: {
          value: "Jordan",
          origin: { class: "internal", actorName: "Jordan Example" },
        },
      }).map(([id, current]) => [
        id,
        { current, decision: null, history: [], alternatives: [] },
      ]),
    ),
  },
);
export const opportunityLevel2Fixture = {
  ...level2Fixture,
  showSource: true,
  rows: Object.fromEntries(
    Object.entries(level2Fixture.rows).map(([section, rows]) => [
      section,
      rows.map((row) => ({
        ...row,
        source: originalSources[row.fieldKey ?? ""],
      })),
    ]),
  ) as typeof level2Fixture.rows,
};
