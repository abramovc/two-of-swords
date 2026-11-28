export type FiservSetupData = {
  adminDefaults: {
    discount: string;
    cardAcceptance: string;
    pciProgramBilled: string;
    additionalCardTypes: string;
  };
  equipment: {
    equipmentUsed: string;
    equipmentProvidedBy: string;
    equipmentType: string;
    salesPrice: string;
  };
};

export type FiservSetupField = {
  key: keyof FiservSetupData["adminDefaults"] | keyof FiservSetupData["equipment"];
  label: string;
  defaultValue: string;
};

export type ValidatedFiservSetup =
  | { error: null; setup: FiservSetupData }
  | { error: string; setup: null };

const MAX_SETUP_FIELD_LENGTH = 120;

export const FISERV_ADMIN_DEFAULT_FIELDS = [
  { key: "discount", label: "Discount", defaultValue: "Daily" },
  { key: "cardAcceptance", label: "Card Acceptance", defaultValue: "All" },
  {
    key: "pciProgramBilled",
    label: "PCI Program Billed",
    defaultValue: "Monthly",
  },
  {
    key: "additionalCardTypes",
    label: "Additional Card Types",
    defaultValue: "None",
  },
] satisfies readonly FiservSetupField[];

export const FISERV_EQUIPMENT_FIELDS = [
  { key: "equipmentUsed", label: "Equipment Used", defaultValue: "" },
  {
    key: "equipmentProvidedBy",
    label: "Provided By",
    defaultValue: "",
  },
  { key: "equipmentType", label: "Type", defaultValue: "" },
  { key: "salesPrice", label: "Sales Price", defaultValue: "" },
] satisfies readonly FiservSetupField[];

export const DEFAULT_FISERV_SETUP: FiservSetupData = {
  adminDefaults: {
    discount: "Daily",
    cardAcceptance: "All",
    pciProgramBilled: "Monthly",
    additionalCardTypes: "None",
  },
  equipment: {
    equipmentUsed: "",
    equipmentProvidedBy: "",
    equipmentType: "",
    salesPrice: "",
  },
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function getTrimmedString(
  source: Record<string, unknown>,
  fieldName: string,
  fallback: string,
) {
  const value = source[fieldName];

  return typeof value === "string" && value.trim() ? value.trim() : fallback;
}

function getOptionalTrimmedString(
  source: Record<string, unknown>,
  fieldName: string,
  fallback: string,
) {
  if (!Object.prototype.hasOwnProperty.call(source, fieldName)) {
    return fallback;
  }

  const value = source[fieldName];

  return typeof value === "string" ? value.trim() : "";
}

export function getFiservSetupData(value: unknown): FiservSetupData {
  const source = isRecord(value) ? value : {};
  const setup = isRecord(source.fiservSetup) ? source.fiservSetup : {};
  const adminDefaults = isRecord(setup.adminDefaults)
    ? setup.adminDefaults
    : {};
  const equipment = isRecord(setup.equipment) ? setup.equipment : {};

  return {
    adminDefaults: {
      discount: getTrimmedString(
        adminDefaults,
        "discount",
        DEFAULT_FISERV_SETUP.adminDefaults.discount,
      ),
      cardAcceptance: getTrimmedString(
        adminDefaults,
        "cardAcceptance",
        DEFAULT_FISERV_SETUP.adminDefaults.cardAcceptance,
      ),
      pciProgramBilled: getTrimmedString(
        adminDefaults,
        "pciProgramBilled",
        DEFAULT_FISERV_SETUP.adminDefaults.pciProgramBilled,
      ),
      additionalCardTypes: getTrimmedString(
        adminDefaults,
        "additionalCardTypes",
        DEFAULT_FISERV_SETUP.adminDefaults.additionalCardTypes,
      ),
    },
    equipment: {
      equipmentUsed: getOptionalTrimmedString(
        equipment,
        "equipmentUsed",
        DEFAULT_FISERV_SETUP.equipment.equipmentUsed,
      ),
      equipmentProvidedBy: getOptionalTrimmedString(
        equipment,
        "equipmentProvidedBy",
        DEFAULT_FISERV_SETUP.equipment.equipmentProvidedBy,
      ),
      equipmentType: getOptionalTrimmedString(
        equipment,
        "equipmentType",
        DEFAULT_FISERV_SETUP.equipment.equipmentType,
      ),
      salesPrice: getOptionalTrimmedString(
        equipment,
        "salesPrice",
        DEFAULT_FISERV_SETUP.equipment.salesPrice,
      ),
    },
  };
}

export function getFiservSetupSignature(setup: FiservSetupData) {
  return JSON.stringify(setup);
}

export function validateFiservSetupPayload(
  setup: FiservSetupData,
): ValidatedFiservSetup {
  const normalizedSetup = getFiservSetupData({ fiservSetup: setup });
  const requiredFields = FISERV_ADMIN_DEFAULT_FIELDS.map((field) => ({
      ...field,
      value: normalizedSetup.adminDefaults[field.key as keyof FiservSetupData["adminDefaults"]],
  }));

  for (const field of requiredFields) {
    if (!field.value.trim()) {
      return { error: `${field.label} is required.`, setup: null };
    }

    if (field.value.length > MAX_SETUP_FIELD_LENGTH) {
      return {
        error: `${field.label} must be ${MAX_SETUP_FIELD_LENGTH} characters or fewer.`,
        setup: null,
      };
    }
  }

  for (const field of FISERV_EQUIPMENT_FIELDS) {
    const fieldKey = field.key as keyof FiservSetupData["equipment"];
    const value = normalizedSetup.equipment[fieldKey];

    if (value.length > MAX_SETUP_FIELD_LENGTH) {
      return {
        error: `${field.label} must be ${MAX_SETUP_FIELD_LENGTH} characters or fewer.`,
        setup: null,
      };
    }
  }

  return { error: null, setup: normalizedSetup };
}
