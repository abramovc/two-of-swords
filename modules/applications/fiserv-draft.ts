import { isFiservMccCode } from "@/modules/applications/fiserv-mcc-options";
import {
  assertMatchingFiservApplicationFieldContractVersions,
  getFiservApplicationFieldContractVersion,
  usesModernFiservProcessingContract,
  withFiservApplicationFieldContractVersion,
  type FiservApplicationFieldContractVersion,
} from "@/modules/applications/fiserv-field-contract-version";
import {
  deriveFiservSaleTransactionMethod,
  normalizeFiservBusinessLegalAddress,
  normalizeFiservCurrentProcessor,
} from "./fiserv-v3-field-semantics";
import { FISERV_CARD_ACCEPTANCE_METHOD_OPTIONS } from "@/modules/applications/fiserv-v2-field-contract";

export {
  deriveFiservSaleTransactionMethod,
  normalizeFiservBusinessLegalAddress,
} from "./fiserv-v3-field-semantics";

export type FiservAddressDraft = {
  street: string;
  city: string;
  state: string;
  zip: string;
};

export type FiservBillingAddressSource = "business" | "legal";

export type FiservBusinessDraft = {
  legalName: string;
  dba: string;
  taxId: string;
  businessStartDate: string;
  industry: string;
  businessAddress: FiservAddressDraft;
  legalAddressSameAsBusiness: boolean | null;
  legalAddress: FiservAddressDraft;
  billingAddressSource?: FiservBillingAddressSource;
  email: string;
  phone: string;
  website: string;
  companyStructure: string;
  stateFiled: string;
  productsServicesSold: string;
  advertisingMethods: string;
  employeeCount: string;
  terminalCount: string;
};

export type FiservOwnerDraft = {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  homeAddress: FiservAddressDraft;
  title: string;
  ownershipPct: string;
  dateOfBirth: string;
  ssn: string;
  role: "signer";
};

export type FiservOwnersMetaDraft = {
  hasAdditionalOwners25Pct: string;
};

export type FiservSaleTransactionMethodDraft = {
  cardPresentSwipedInPerson: string;
  keyed: string;
  mailTelephoneOrder: string;
  internetEcommerce: string;
};

export type FiservCardAcceptanceMethod =
  (typeof FISERV_CARD_ACCEPTANCE_METHOD_OPTIONS)[number]["value"];

export type FiservProcessingDraft = {
  cardAcceptanceMethod: FiservCardAcceptanceMethod | "";
  saleTransactionMethod: FiservSaleTransactionMethodDraft;
  grossMonthlySalesVolume: string;
  averageTicket: string;
  highestTicketAmount: string;
  currentlyProcessesCreditCards: boolean | null;
  currentProcessor: string;
  averageTransactionToDeliveryTimeframe: string;
  refundPolicyType: string;
};

export type FiservBankingDraft = {
  bankName: string;
  accountType: string;
  routingNumber: string;
  accountNumber: string;
};

export type FiservDraftData = {
  fiservApplicationFieldContractVersion?: 2 | 3;
  business: FiservBusinessDraft;
  owners: FiservOwnerDraft[];
  ownersMeta: FiservOwnersMetaDraft;
  processing: FiservProcessingDraft;
  banking: FiservBankingDraft;
};

export type FiservAutosaveData = FiservDraftData;

export type FiservDraftSectionId =
  | "business"
  | "owners"
  | "processing"
  | "bank";

export type FiservDraftRowInput = {
  fieldKey?: string;
  label: string;
  value?: string;
};

const DISPLAY_PLACEHOLDER_VALUES = new Set(["not filled yet"]);

export {
  FISERV_DELIVERY_TIMEFRAME_OPTIONS,
  FISERV_REFUND_POLICY_OPTIONS,
} from "@/modules/applications/fiserv-v2-field-contract";

const EMPTY_ADDRESS: FiservAddressDraft = {
  street: "",
  city: "",
  state: "",
  zip: "",
};

export const EMPTY_FISERV_DRAFT: FiservDraftData = {
  business: {
    legalName: "",
    dba: "",
    taxId: "",
    businessStartDate: "",
    industry: "",
    businessAddress: EMPTY_ADDRESS,
    legalAddressSameAsBusiness: false,
    legalAddress: EMPTY_ADDRESS,
    email: "",
    phone: "",
    website: "",
    companyStructure: "",
    stateFiled: "",
    productsServicesSold: "",
    advertisingMethods: "",
    employeeCount: "",
    terminalCount: "",
  },
  owners: [
    {
      firstName: "",
      lastName: "",
      email: "",
      phone: "",
      homeAddress: EMPTY_ADDRESS,
      title: "",
      ownershipPct: "",
      dateOfBirth: "",
      ssn: "",
      role: "signer",
    },
  ],
  ownersMeta: {
    hasAdditionalOwners25Pct: "",
  },
  processing: {
    cardAcceptanceMethod: "",
    saleTransactionMethod: {
      cardPresentSwipedInPerson: "",
      keyed: "",
      mailTelephoneOrder: "",
      internetEcommerce: "",
    },
    grossMonthlySalesVolume: "",
    averageTicket: "",
    highestTicketAmount: "",
    currentlyProcessesCreditCards: null,
    currentProcessor: "",
    averageTransactionToDeliveryTimeframe: "",
    refundPolicyType: "",
  },
  banking: {
    bankName: "",
    accountType: "",
    routingNumber: "",
    accountNumber: "",
  },
};

export function sanitizeFiservDraftBankingData(
  draftData: FiservDraftData
): FiservDraftData {
  return {
    ...draftData,
    banking: {
      bankName: "",
      accountType: "",
      routingNumber: "",
      accountNumber: "",
    },
  };
}

export function sanitizeFiservBankingAutosaveData(
  autosaveData: unknown,
): Record<string, unknown> {
  const currentAutosaveData = isRecord(autosaveData) ? { ...autosaveData } : {};

  return {
    ...currentAutosaveData,
    banking: {
      bankName: "",
      accountType: "",
      routingNumber: "",
      accountNumber: "",
    },
  };
}

export function sanitizeFiservPublicAutosaveData(
  autosaveData: unknown,
): Record<string, unknown> {
  const sanitizedAutosaveData =
    sanitizeFiservBankingAutosaveData(autosaveData);
  const owners = sanitizedAutosaveData.owners;

  if (!Array.isArray(owners)) {
    return sanitizedAutosaveData;
  }

  return {
    ...sanitizedAutosaveData,
    owners: owners.map((owner) => {
      if (!isRecord(owner)) {
        return owner;
      }

      return {
        ...owner,
        dateOfBirth: "",
        ssn: "",
      };
    }),
  };
}

export function sanitizeFiservDraftOwnerIdentityData(
  draftData: FiservDraftData
): FiservDraftData {
  return {
    ...draftData,
    owners: draftData.owners.map((owner) => ({
      ...owner,
      dateOfBirth: "",
      ssn: "",
    })),
  };
}

export function sanitizeFiservDraftSensitiveData(
  draftData: FiservDraftData
): FiservDraftData {
  return sanitizeFiservDraftOwnerIdentityData(
    sanitizeFiservDraftBankingData(draftData),
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function getStringValue(data: Record<string, unknown>, fieldName: string) {
  const value = data[fieldName];

  return typeof value === "string" ? value.trim() : "";
}

function getBooleanValue(data: Record<string, unknown>, fieldName: string) {
  const value = data[fieldName];

  if (typeof value === "boolean") {
    return value;
  }

  if (typeof value !== "string") {
    return false;
  }

  return ["1", "on", "true", "yes"].includes(value.trim().toLowerCase());
}

function getNullableBooleanValue(
  data: Record<string, unknown>,
  fieldName: string,
): boolean | null {
  const value = data[fieldName];

  if (typeof value === "boolean") {
    return value;
  }

  if (typeof value !== "string") {
    return null;
  }

  const normalizedValue = value.trim().toLowerCase();
  if (["1", "on", "true", "yes"].includes(normalizedValue)) {
    return true;
  }
  if (["0", "false", "no", "off"].includes(normalizedValue)) {
    return false;
  }

  return null;
}

export function isFiservCardAcceptanceMethod(
  value: string,
): value is FiservCardAcceptanceMethod {
  return FISERV_CARD_ACCEPTANCE_METHOD_OPTIONS.some(
    (option) => option.value === value,
  );
}

function getAddress(value: unknown): FiservAddressDraft {
  const address = isRecord(value) ? value : {};

  return {
    street: getStringValue(address, "street"),
    city: getStringValue(address, "city"),
    state: getStringValue(address, "state"),
    zip: getStringValue(address, "zip"),
  };
}

export function getEffectiveFiservBillingAddressSource(
  draft: Pick<FiservDraftData, "business"> &
    Partial<Pick<FiservDraftData, "fiservApplicationFieldContractVersion">>,
): FiservBillingAddressSource | null {
  if (draft.business.legalAddressSameAsBusiness) return "business";
  if (getFiservApplicationFieldContractVersion(draft) !== 3) return null;
  return draft.business.billingAddressSource ?? null;
}

export function getEffectiveFiservBillingAddress(draft: FiservDraftData) {
  const source = getEffectiveFiservBillingAddressSource(draft);
  return source ? draft.business[`${source}Address`] : null;
}

export function projectFiservCompanyStructure(
  value: string,
  contractVersion: FiservApplicationFieldContractVersion,
) {
  return contractVersion !== 3 && value === "Corporation"
    ? "Private Corporation"
    : value;
}

function getFirstOwner(source: Record<string, unknown>) {
  const owners = source.owners;

  return Array.isArray(owners) && isRecord(owners[0]) ? owners[0] : {};
}

function hasSectionValue(value: unknown, fieldName?: string): boolean {
  if (fieldName === "role") {
    return false;
  }

  if (typeof value === "string") {
    return value.trim().length > 0;
  }

  if (typeof value === "boolean") {
    return fieldName === "currentlyProcessesCreditCards" || value;
  }

  if (Array.isArray(value)) {
    return value.some((item) => hasSectionValue(item));
  }

  if (isRecord(value)) {
    return Object.entries(value).some(([nestedFieldName, nestedValue]) =>
      hasSectionValue(nestedValue, nestedFieldName),
    );
  }

  return false;
}

function isMeaningfulDraftString(value: string) {
  const trimmedValue = value.trim();

  return (
    trimmedValue.length > 0 &&
    !DISPLAY_PLACEHOLDER_VALUES.has(trimmedValue.toLowerCase())
  );
}

function mergeEffectiveDraftValue({
  draftValue,
  autosaveValue,
  fieldName,
}: {
  draftValue: unknown;
  autosaveValue: unknown;
  fieldName?: string;
}): unknown {
  if (typeof draftValue === "string") {
    return isMeaningfulDraftString(draftValue)
      ? draftValue
      : typeof autosaveValue === "string" &&
          isMeaningfulDraftString(autosaveValue)
        ? autosaveValue
        : "";
  }

  if (fieldName === "currentlyProcessesCreditCards") {
    return draftValue ?? autosaveValue ?? null;
  }

  if (typeof draftValue === "boolean") {
    return draftValue || autosaveValue === true;
  }

  if (Array.isArray(draftValue)) {
    const autosaveArray = Array.isArray(autosaveValue) ? autosaveValue : [];

    return draftValue.map((draftItem, index) =>
      mergeEffectiveDraftValue({
        draftValue: draftItem,
        autosaveValue: autosaveArray[index],
      }),
    );
  }

  if (isRecord(draftValue)) {
    const autosaveRecord = isRecord(autosaveValue) ? autosaveValue : {};
    const mergedRecord: Record<string, unknown> = { ...draftValue };

    for (const [fieldName, fieldValue] of Object.entries(draftValue)) {
      mergedRecord[fieldName] = mergeEffectiveDraftValue({
        draftValue: fieldValue,
        autosaveValue: autosaveRecord[fieldName],
        fieldName,
      });
    }

    return mergedRecord;
  }

  return draftValue;
}

function getRowValue(rows: FiservDraftRowInput[], label: string) {
  const row = rows.find((draftRow) => draftRow.label === label);

  return row?.value?.trim() ?? "";
}

function getRowFieldValue(rows: FiservDraftRowInput[], fieldKey: string) {
  const row = rows.find((draftRow) => draftRow.fieldKey === fieldKey);

  return row?.value?.trim() ?? "";
}

function getFirstAvailableRowValue(
  rows: FiservDraftRowInput[],
  options: Array<string | { fieldKey: string }>,
) {
  for (const option of options) {
    const value =
      typeof option === "string"
        ? getRowValue(rows, option)
        : getRowFieldValue(rows, option.fieldKey);

    if (value) {
      return value;
    }
  }

  return "";
}

function getFirstStringValue(
  data: Record<string, unknown>,
  fieldNames: string[],
) {
  for (const fieldName of fieldNames) {
    const value = getStringValue(data, fieldName);

    if (value) {
      return value;
    }
  }

  return "";
}

export function maskLast4(value: string, prefix = "••••") {
  const digits = value.replace(/\D/g, "");

  return digits.length >= 4 ? `${prefix}${digits.slice(-4)}` : "";
}

export function getFiservDraftData(value: unknown): FiservDraftData {
  const source = isRecord(value) ? value : {};
  const contractVersion = getFiservApplicationFieldContractVersion(source);
  const business = isRecord(source.business) ? source.business : {};
  const businessAddress = getAddress(business.businessAddress);
  const legalAddress = getAddress(business.legalAddress);
  const owner = getFirstOwner(source);
  const ownersMeta = isRecord(source.ownersMeta) ? source.ownersMeta : {};
  const processing = isRecord(source.processing) ? source.processing : {};
  const saleTransactionMethod = isRecord(processing.saleTransactionMethod)
    ? processing.saleTransactionMethod
    : {};
  const banking = isRecord(source.banking) ? source.banking : {};
  const rawCardAcceptanceMethod = getStringValue(
    processing,
    "cardAcceptanceMethod",
  );
  const cardAcceptanceMethod = isFiservCardAcceptanceMethod(
    rawCardAcceptanceMethod,
  )
    ? rawCardAcceptanceMethod
    : "";
  const currentlyProcessesCreditCards = getNullableBooleanValue(
    processing,
    "currentlyProcessesCreditCards",
  );
  const saleTransactionMethodDraft =
    usesModernFiservProcessingContract(contractVersion)
      ? cardAcceptanceMethod
        ? deriveFiservSaleTransactionMethod(cardAcceptanceMethod)
        : EMPTY_FISERV_DRAFT.processing.saleTransactionMethod
      : {
          cardPresentSwipedInPerson: getStringValue(
            saleTransactionMethod,
            "cardPresentSwipedInPerson",
          ),
          keyed: getStringValue(saleTransactionMethod, "keyed"),
          mailTelephoneOrder: getStringValue(
            saleTransactionMethod,
            "mailTelephoneOrder",
          ),
          internetEcommerce: getStringValue(
            saleTransactionMethod,
            "internetEcommerce",
          ),
        };

  return withFiservApplicationFieldContractVersion(
    {
      business: normalizeFiservBusinessLegalAddress({
        legalName: getStringValue(business, "legalName"),
        dba: getStringValue(business, "dba"),
        taxId: getStringValue(business, "taxId"),
        businessStartDate: getStringValue(business, "businessStartDate"),
        industry: getStringValue(business, "industry"),
        businessAddress,
        legalAddressSameAsBusiness:
          contractVersion === 3
            ? getNullableBooleanValue(business, "legalAddressSameAsBusiness")
            : getBooleanValue(business, "legalAddressSameAsBusiness"),
        legalAddress,
        billingAddressSource:
          getStringValue(business, "billingAddressSource") === "business" ||
          getStringValue(business, "billingAddressSource") === "legal"
            ? (getStringValue(
                business,
                "billingAddressSource",
              ) as FiservBillingAddressSource)
            : undefined,
        email: getStringValue(business, "email"),
        phone: getFirstStringValue(business, [
          "phone",
          "businessPhone",
          "locationPhone",
          "customerServicePhone",
        ]),
        website: getStringValue(business, "website"),
        companyStructure: getStringValue(business, "companyStructure"),
        stateFiled: getStringValue(business, "stateFiled"),
        productsServicesSold: getStringValue(business, "productsServicesSold"),
        advertisingMethods: getStringValue(business, "advertisingMethods"),
        employeeCount: getStringValue(business, "employeeCount"),
        terminalCount: getStringValue(business, "terminalCount"),
      }),
      owners: [
        {
          firstName: getStringValue(owner, "firstName"),
          lastName: getStringValue(owner, "lastName"),
          email: getStringValue(owner, "email"),
          phone: getStringValue(owner, "phone"),
          homeAddress: getAddress(owner.homeAddress),
          title: getStringValue(owner, "title"),
          ownershipPct: getStringValue(owner, "ownershipPct"),
          dateOfBirth: getStringValue(owner, "dateOfBirth"),
          ssn: getStringValue(owner, "ssn"),
          role: "signer",
        },
      ],
      ownersMeta: {
        hasAdditionalOwners25Pct: getStringValue(
          ownersMeta,
          "hasAdditionalOwners25Pct",
        ),
      },
      processing: {
        cardAcceptanceMethod,
        saleTransactionMethod: saleTransactionMethodDraft,
        grossMonthlySalesVolume: getStringValue(
          processing,
          "grossMonthlySalesVolume",
        ),
        averageTicket: getStringValue(processing, "averageTicket"),
        highestTicketAmount: getStringValue(processing, "highestTicketAmount"),
        currentlyProcessesCreditCards,
        currentProcessor: normalizeFiservCurrentProcessor(
          currentlyProcessesCreditCards,
          getStringValue(processing, "currentProcessor"),
        ),
        averageTransactionToDeliveryTimeframe: getStringValue(
          processing,
          "averageTransactionToDeliveryTimeframe",
        ),
        refundPolicyType: getStringValue(processing, "refundPolicyType"),
      },
      banking: {
        bankName: getStringValue(banking, "bankName"),
        accountType: getStringValue(banking, "accountType"),
        routingNumber: getStringValue(banking, "routingNumber"),
        accountNumber: getStringValue(banking, "accountNumber"),
      },
    },
    contractVersion,
  ) as FiservDraftData;
}

export function hasConsistentFiservV2ProcessingDerivation(value: unknown) {
  if (
    !usesModernFiservProcessingContract(
      getFiservApplicationFieldContractVersion(value),
    )
  ) {
    return true;
  }

  const source = isRecord(value) ? value : {};
  const processing = isRecord(source.processing) ? source.processing : {};
  const method = getStringValue(processing, "cardAcceptanceMethod");
  const rawSaleTransactionMethod = isRecord(processing.saleTransactionMethod)
    ? processing.saleTransactionMethod
    : {};

  if (!isFiservCardAcceptanceMethod(method)) {
    return false;
  }

  const expected = deriveFiservSaleTransactionMethod(method);

  return Object.entries(expected).every(
    ([fieldName, expectedValue]) =>
      getStringValue(rawSaleTransactionMethod, fieldName) === expectedValue,
  );
}

export function getFiservAutosaveData(value: unknown): FiservAutosaveData {
  return sanitizeFiservDraftSensitiveData(getFiservDraftData(value));
}

export function hasAnyFiservDraftValue(value: unknown) {
  return hasSectionValue(
    sanitizeFiservDraftSensitiveData(getFiservDraftData(value)),
  );
}

export function getEffectiveFiservDraftData({
  draftData,
  autosaveData,
}: {
  draftData: unknown;
  autosaveData: unknown;
}): FiservDraftData {
  // Current v3 answers have one physical owner. Never blank-fill a clear from
  // obsolete public-session data (including mismatched/poisoned mirrors).
  if (getFiservApplicationFieldContractVersion(draftData) === 3) {
    return sanitizeFiservDraftSensitiveData(getFiservDraftData(draftData));
  }
  const autosaveRecord = isRecord(autosaveData) ? autosaveData : null;
  if (autosaveRecord && Object.keys(autosaveRecord).length > 0) {
    assertMatchingFiservApplicationFieldContractVersions({
      authority: draftData,
      mirrors: [autosaveData],
    });
  }

  const draft = sanitizeFiservDraftSensitiveData(getFiservDraftData(draftData));
  const autosave = sanitizeFiservDraftSensitiveData(
    getFiservDraftData(autosaveData),
  );
  const mergedDraft = mergeEffectiveDraftValue({
    draftValue: draft,
    autosaveValue: autosave,
  });

  return sanitizeFiservDraftSensitiveData(getFiservDraftData(mergedDraft));
}

export function getInitialFiservDraftData({
  businessDba,
  recipient,
  signerIsOwner = true,
  signerTitle = "",
  contractVersion = "legacy",
}: {
  businessDba: string;
  recipient: {
    firstName: string;
    lastName: string;
    email: string;
  };
  signerIsOwner?: boolean;
  signerTitle?: string;
  contractVersion?: FiservApplicationFieldContractVersion;
}) {
  const draft = getFiservDraftData(
    withFiservApplicationFieldContractVersion({}, contractVersion),
  );

  return {
    ...draft,
    business: {
      ...draft.business,
      dba: businessDba,
    },
    owners: [
      signerIsOwner
        ? {
            ...draft.owners[0],
            firstName: recipient.firstName,
            lastName: recipient.lastName,
            email: recipient.email,
            title: signerTitle.trim(),
          }
        : draft.owners[0],
    ],
  };
}

export function getFiservDraftDataWithInitializedOwnerOne({
  currentDraftData,
  signer,
}: {
  currentDraftData: unknown;
  signer: {
    firstName: string;
    lastName: string;
    email: string;
    signerTitle: string | null;
  };
}): FiservDraftData {
  const draft = getFiservDraftData(currentDraftData);
  const owner = draft.owners[0];

  return sanitizeFiservDraftSensitiveData({
    ...draft,
    owners: [
      {
        ...owner,
        firstName: owner.firstName || signer.firstName,
        lastName: owner.lastName || signer.lastName,
        email: owner.email || signer.email,
        title: owner.title || signer.signerTitle?.trim() || "",
      },
    ],
  });
}

export function getFiservDraftDataWithUpdatedSection({
  currentDraftData,
  section,
  rows,
}: {
  currentDraftData: unknown;
  section: FiservDraftSectionId;
  rows: FiservDraftRowInput[];
}): FiservDraftData {
  const currentDraft = getFiservDraftData(currentDraftData);

  if (section === "business") {
    const industry = getFirstAvailableRowValue(rows, [
      { fieldKey: "business_industry" },
      "Select Your Industry",
      "Industry",
    ]);
    const legalAddressSameAsBusiness =
      getFirstAvailableRowValue(rows, [
        { fieldKey: "legal_address_same_as_business" },
        "Legal address is the same as business address",
      ]) || String(currentDraft.business.legalAddressSameAsBusiness);
    const businessDraft: FiservBusinessDraft = {
      ...currentDraft.business,
      legalAddressSameAsBusiness: ["1", "on", "true", "yes"].includes(
        legalAddressSameAsBusiness.trim().toLowerCase(),
      ),
      billingAddressSource: ["business", "legal"].includes(
        getFirstAvailableRowValue(rows, [
          { fieldKey: "billing_address_source" },
          "Billing address",
        ]),
      )
        ? (getFirstAvailableRowValue(rows, [
            { fieldKey: "billing_address_source" },
            "Billing address",
          ]) as FiservBillingAddressSource)
        : undefined,
      legalName: getFirstAvailableRowValue(rows, [
        { fieldKey: "business_legal_name" },
        "Legal Name",
        "Legal name",
      ]),
      dba: getFirstAvailableRowValue(rows, [
        { fieldKey: "business_dba" },
        "DBA Name",
        "DBA",
      ]),
      taxId: getFirstAvailableRowValue(rows, [
        { fieldKey: "business_tax_id" },
        "Tax ID",
      ]),
      businessStartDate: getFirstAvailableRowValue(rows, [
        { fieldKey: "business_start_date" },
        "Date Business Started",
        "Date business started",
      ]),
      industry: isFiservMccCode(industry) ? industry : "",
      businessAddress: {
        street: getFirstAvailableRowValue(rows, [
          { fieldKey: "business_address" },
          "Business Address",
          "Business address",
        ]),
        city: getFirstAvailableRowValue(rows, [
          { fieldKey: "business_city" },
          "Business city",
        ]),
        state: getFirstAvailableRowValue(rows, [
          { fieldKey: "business_state" },
          "Business state",
        ]),
        zip: getFirstAvailableRowValue(rows, [
          { fieldKey: "business_zip" },
          "Business zip",
        ]),
      },
      legalAddress: {
        street: getFirstAvailableRowValue(rows, [
          { fieldKey: "legal_address" },
          "Legal Address",
          "Legal address",
        ]),
        city: getFirstAvailableRowValue(rows, [
          { fieldKey: "legal_city" },
          "Legal city",
        ]),
        state: getFirstAvailableRowValue(rows, [
          { fieldKey: "legal_state" },
          "Legal state",
        ]),
        zip: getFirstAvailableRowValue(rows, [
          { fieldKey: "legal_zip" },
          "Legal zip",
        ]),
      },
      email: getFirstAvailableRowValue(rows, [
        { fieldKey: "business_email" },
        "Business email address",
      ]),
      phone: getFirstAvailableRowValue(rows, [
        { fieldKey: "business_phone" },
        "Business phone",
      ]),
      website: getFirstAvailableRowValue(rows, [
        { fieldKey: "business_website" },
        "Website",
      ]),
      companyStructure: getFirstAvailableRowValue(rows, [
        { fieldKey: "company_structure" },
        "Company Structure",
        "Company structure",
      ]),
      stateFiled: getFirstAvailableRowValue(rows, [
        { fieldKey: "state_filed" },
        "State Filed",
        "State filed",
      ]),
      productsServicesSold: getFirstAvailableRowValue(rows, [
        { fieldKey: "products_services_sold" },
        "Explanation of Type of Merchandise, Products or Services Sold",
        "Merchandise/products/services sold",
      ]),
    };

    return {
      ...currentDraft,
      business: normalizeFiservBusinessLegalAddress(businessDraft),
      ownersMeta: {
        hasAdditionalOwners25Pct: getFirstAvailableRowValue(rows, [
          { fieldKey: "has_additional_owners_25_pct" },
          { fieldKey: "additional_owners_25_pct" },
          "Do you have additional owners with 25% or more ownership?",
          "Additional owners 25%+?",
        ]),
      },
    };
  }

  if (section === "owners") {
    return {
      ...currentDraft,
      owners: [
        {
          firstName: getFirstAvailableRowValue(rows, [
            { fieldKey: "owner_first_name" },
            "First Name",
            "First name",
          ]),
          lastName: getFirstAvailableRowValue(rows, [
            { fieldKey: "owner_last_name" },
            "Last Name",
            "Last name",
          ]),
          email: getFirstAvailableRowValue(rows, [
            { fieldKey: "owner_email" },
            "Email",
          ]),
          phone: getFirstAvailableRowValue(rows, [
            { fieldKey: "owner_phone" },
            "Phone Number",
            "Phone number",
          ]),
          homeAddress: {
            street: getFirstAvailableRowValue(rows, [
              { fieldKey: "owner_home_address" },
              "Home Address",
              "Owner home address",
            ]),
            city: getFirstAvailableRowValue(rows, [
              { fieldKey: "owner_home_city" },
              "Owner home city",
            ]),
            state: getFirstAvailableRowValue(rows, [
              { fieldKey: "owner_home_state" },
              "Owner home state",
            ]),
            zip: getFirstAvailableRowValue(rows, [
              { fieldKey: "owner_home_zip" },
              "Zip Code",
              "Owner home zip",
            ]),
          },
          title: getRowValue(rows, "Title"),
          ownershipPct: getFirstAvailableRowValue(rows, [
            { fieldKey: "owner_ownership_pct" },
            "Ownership Pct",
            "Ownership pct",
          ]),
          dateOfBirth: getFirstAvailableRowValue(rows, [
            { fieldKey: "owner_date_of_birth" },
            "Date of Birth",
            "Date of birth",
          ]),
          ssn: getRowValue(rows, "SSN"),
          role: "signer",
        },
      ],
      ownersMeta: {
        ...currentDraft.ownersMeta,
      },
    };
  }

  if (section === "processing") {
    if (
      usesModernFiservProcessingContract(
        getFiservApplicationFieldContractVersion(currentDraft),
      )
    ) {
      const cardAcceptanceMethodValue = getFirstAvailableRowValue(rows, [
        { fieldKey: "card_acceptance_method" },
        "How do you accept card payments?",
      ]);
      const cardAcceptanceMethod = isFiservCardAcceptanceMethod(
        cardAcceptanceMethodValue,
      )
        ? cardAcceptanceMethodValue
        : "";
      const currentProcessingValue = getFirstAvailableRowValue(rows, [
        { fieldKey: "currently_processing_credit_cards" },
        "Do you currently process credit card payments?",
      ]).toLowerCase();
      const currentlyProcessesCreditCards =
        currentProcessingValue === "true" || currentProcessingValue === "yes"
          ? true
          : currentProcessingValue === "false" ||
              currentProcessingValue === "no"
            ? false
            : null;

      return {
        ...currentDraft,
        processing: {
          ...currentDraft.processing,
          cardAcceptanceMethod,
          saleTransactionMethod: cardAcceptanceMethod
            ? deriveFiservSaleTransactionMethod(cardAcceptanceMethod)
            : EMPTY_FISERV_DRAFT.processing.saleTransactionMethod,
          grossMonthlySalesVolume: getFirstAvailableRowValue(rows, [
            { fieldKey: "gross_monthly_sales_volume" },
            "Gross Monthly Sales Volume",
          ]),
          averageTicket: getFirstAvailableRowValue(rows, [
            { fieldKey: "processing_average_ticket" },
            "Average ticket amount",
          ]),
          highestTicketAmount: getFirstAvailableRowValue(rows, [
            { fieldKey: "highest_ticket_amount" },
            "Highest Ticket Amount",
            "Highest ticket amount",
          ]),
          currentlyProcessesCreditCards,
          currentProcessor: normalizeFiservCurrentProcessor(
            currentlyProcessesCreditCards,
            getFirstAvailableRowValue(rows, [
              { fieldKey: "current_processor" },
              "Who is your current processor?",
            ]),
          ),
          averageTransactionToDeliveryTimeframe: getFirstAvailableRowValue(
            rows,
            [
              { fieldKey: "transaction_to_delivery_timeframe" },
              "What is the time frame from transaction to delivery?",
            ],
          ),
          refundPolicyType: getFirstAvailableRowValue(rows, [
            { fieldKey: "refund_policy_type" },
            "What type of refund policy?",
          ]),
        },
      };
    }

    return {
      ...currentDraft,
      processing: {
        ...currentDraft.processing,
        saleTransactionMethod: {
          cardPresentSwipedInPerson: getFirstAvailableRowValue(rows, [
            { fieldKey: "sale_transaction_method_card_present" },
            "Card-present / swiped / in-person %",
          ]),
          keyed: getFirstAvailableRowValue(rows, [
            { fieldKey: "sale_transaction_method_keyed" },
            "Keyed %",
          ]),
          mailTelephoneOrder: getFirstAvailableRowValue(rows, [
            { fieldKey: "sale_transaction_method_moto" },
            "Mail / telephone order %",
          ]),
          internetEcommerce: getFirstAvailableRowValue(rows, [
            { fieldKey: "sale_transaction_method_ecommerce" },
            "Internet / e-commerce %",
          ]),
        },
        grossMonthlySalesVolume: getFirstAvailableRowValue(rows, [
          { fieldKey: "gross_monthly_sales_volume" },
          "Gross Monthly Sales Volume",
        ]),
        highestTicketAmount: getFirstAvailableRowValue(rows, [
          { fieldKey: "highest_ticket_amount" },
          "Highest Ticket Amount",
          "Highest ticket amount",
        ]),
        averageTransactionToDeliveryTimeframe: getFirstAvailableRowValue(rows, [
          { fieldKey: "transaction_to_delivery_timeframe" },
          "What is the time frame from transaction to delivery?",
        ]),
        refundPolicyType: getFirstAvailableRowValue(rows, [
          { fieldKey: "refund_policy_type" },
          "What type of refund policy?",
        ]),
      },
    };
  }

  return {
    ...currentDraft,
    banking: {
      bankName: getFirstAvailableRowValue(rows, [
        { fieldKey: "bank_name" },
        "Name of your bank",
      ]),
      accountType: getFirstAvailableRowValue(rows, [
        { fieldKey: "bank_account_type" },
        "Account Type",
        "Account type",
      ]),
      routingNumber: getFirstAvailableRowValue(rows, [
        { fieldKey: "bank_routing_number" },
        "Routing Number",
        "Routing number",
      ]),
      accountNumber: getFirstAvailableRowValue(rows, [
        { fieldKey: "bank_account_number" },
        "Account Number",
        "Account number",
      ]),
    },
  };
}
