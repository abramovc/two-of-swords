export type StandardPreApplicationBusinessDraft = {
  legalName: string;
  dba: string;
  ein: string;
  entityType: string;
  industry: string;
  businessDescription: string;
  businessStartDate: string;
  website: string;
  phone: string;
  streetAddress: string;
  city: string;
  state: string;
  zip: string;
};

export type StandardPreApplicationOwnerDraft = {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  homeAddress: string;
  city: string;
  state: string;
  zip: string;
  country: string;
  ownershipPct: string;
  title: string;
};

export type StandardPreApplicationProcessingDraft = {
  monthlyVolume: string;
  averageTicket: string;
  fulfillmentTiming: string;
  cardPresent: string;
  cardNotPresent: string;
  motoKeyed: string;
};

export type StandardPreApplicationDraftData = {
  business: StandardPreApplicationBusinessDraft;
  owner: StandardPreApplicationOwnerDraft;
  processing: StandardPreApplicationProcessingDraft;
};

export type StandardPreApplicationAutosaveData = {
  business: StandardPreApplicationBusinessDraft;
  owners: Array<StandardPreApplicationOwnerDraft & { fullName: string; role: "signer" }>;
  processing: StandardPreApplicationProcessingDraft;
};

const DISPLAY_PLACEHOLDER_VALUES = new Set(["not filled yet"]);

export const EMPTY_STANDARD_PRE_APPLICATION_DRAFT: StandardPreApplicationDraftData = {
  business: {
    legalName: "",
    dba: "",
    ein: "",
    entityType: "",
    industry: "",
    businessDescription: "",
    businessStartDate: "",
    website: "",
    phone: "",
    streetAddress: "",
    city: "",
    state: "",
    zip: "",
  },
  owner: {
    firstName: "",
    lastName: "",
    email: "",
    phone: "",
    homeAddress: "",
    city: "",
    state: "",
    zip: "",
    country: "",
    ownershipPct: "",
    title: "",
  },
  processing: {
    monthlyVolume: "",
    averageTicket: "",
    fulfillmentTiming: "",
    cardPresent: "",
    cardNotPresent: "",
    motoKeyed: "",
  },
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function getStringValue(data: Record<string, unknown>, fieldName: string) {
  const value = data[fieldName];

  return typeof value === "string" ? value.trim() : "";
}

function getAutosaveOwner(data: Record<string, unknown>) {
  const owners = data.owners;

  return Array.isArray(owners) && isRecord(owners[0]) ? owners[0] : {};
}

function isMeaningfulDraftString(value: string) {
  const trimmedValue = value.trim();

  return (
    trimmedValue.length > 0 &&
    !DISPLAY_PLACEHOLDER_VALUES.has(trimmedValue.toLowerCase())
  );
}

function mergeEffectiveStringSection<T extends Record<string, string>>({
  draftSection,
  autosaveSection,
}: {
  draftSection: T;
  autosaveSection: T;
}): T {
  const mergedSection = { ...draftSection };

  for (const fieldName of Object.keys(draftSection) as Array<keyof T>) {
    const draftValue = draftSection[fieldName];
    const autosaveValue = autosaveSection[fieldName];

    mergedSection[fieldName] = (
      isMeaningfulDraftString(draftValue)
        ? draftValue
        : isMeaningfulDraftString(autosaveValue)
          ? autosaveValue
          : ""
    ) as T[typeof fieldName];
  }

  return mergedSection;
}

export function sanitizeStandardPreApplicationRemovedFields(value: unknown) {
  if (!isRecord(value)) {
    return value;
  }

  let changed = false;
  const nextValue: Record<string, unknown> = { ...value };

  if (isRecord(nextValue.owner) && "dateOfBirth" in nextValue.owner) {
    const nextOwner = { ...nextValue.owner };
    delete nextOwner.dateOfBirth;
    nextValue.owner = nextOwner;
    changed = true;
  }

  if (Array.isArray(nextValue.owners)) {
    const nextOwners = nextValue.owners.map((owner) => {
      if (!isRecord(owner) || !("dateOfBirth" in owner)) {
        return owner;
      }

      const nextOwner = { ...owner };
      delete nextOwner.dateOfBirth;
      changed = true;
      return nextOwner;
    });

    if (changed) {
      nextValue.owners = nextOwners;
    }
  }

  if (
    isRecord(nextValue.processing) &&
    "usesTppCardholderData" in nextValue.processing
  ) {
    const nextProcessing = { ...nextValue.processing };
    delete nextProcessing.usesTppCardholderData;
    nextValue.processing = nextProcessing;
    changed = true;
  }

  return changed ? nextValue : value;
}

export function getStandardPreApplicationDraftData(
  value: unknown,
): StandardPreApplicationDraftData {
  const source = isRecord(value) ? value : {};
  const business = isRecord(source.business) ? source.business : {};
  const owner = isRecord(source.owner)
    ? source.owner
    : getAutosaveOwner(source);
  const processing = isRecord(source.processing) ? source.processing : {};

  return {
    business: {
      legalName: getStringValue(business, "legalName"),
      dba: getStringValue(business, "dba"),
      ein: getStringValue(business, "ein"),
      entityType: getStringValue(business, "entityType"),
      industry: getStringValue(business, "industry"),
      businessDescription: getStringValue(business, "businessDescription"),
      businessStartDate: getStringValue(business, "businessStartDate"),
      website: getStringValue(business, "website"),
      phone: getStringValue(business, "phone"),
      streetAddress: getStringValue(business, "streetAddress"),
      city: getStringValue(business, "city"),
      state: getStringValue(business, "state"),
      zip: getStringValue(business, "zip"),
    },
    owner: {
      firstName: getStringValue(owner, "firstName"),
      lastName: getStringValue(owner, "lastName"),
      email: getStringValue(owner, "email"),
      phone: getStringValue(owner, "phone"),
      homeAddress: getStringValue(owner, "homeAddress"),
      city: getStringValue(owner, "city"),
      state: getStringValue(owner, "state"),
      zip: getStringValue(owner, "zip"),
      country: getStringValue(owner, "country"),
      ownershipPct: getStringValue(owner, "ownershipPct"),
      title: getStringValue(owner, "title"),
    },
    processing: {
      monthlyVolume: getStringValue(processing, "monthlyVolume"),
      averageTicket: getStringValue(processing, "averageTicket"),
      fulfillmentTiming: getStringValue(processing, "fulfillmentTiming"),
      cardPresent: getStringValue(processing, "cardPresent"),
      cardNotPresent: getStringValue(processing, "cardNotPresent"),
      motoKeyed: getStringValue(processing, "motoKeyed"),
    },
  };
}

export function getStandardPreApplicationAutosaveData(
  value: unknown,
): StandardPreApplicationAutosaveData {
  const draft = getStandardPreApplicationDraftData(value);
  const fullName = [draft.owner.firstName, draft.owner.lastName]
    .filter(Boolean)
    .join(" ");

  return {
    business: draft.business,
    owners: [
      {
        ...draft.owner,
        fullName,
        role: "signer",
      },
    ],
    processing: draft.processing,
  };
}

export function hasAnyStandardPreApplicationDraftValue(value: unknown) {
  const draft = getStandardPreApplicationDraftData(value);

  return Object.values(draft).some((section) =>
    Object.values(section).some((fieldValue) => fieldValue.trim().length > 0),
  );
}

export function getEffectiveStandardPreApplicationDraftData({
  draftData,
  autosaveData,
}: {
  draftData: unknown;
  autosaveData: unknown;
}): StandardPreApplicationDraftData {
  const draft = getStandardPreApplicationDraftData(
    sanitizeStandardPreApplicationRemovedFields(draftData),
  );
  const autosave = getStandardPreApplicationDraftData(
    sanitizeStandardPreApplicationRemovedFields(autosaveData),
  );

  return {
    business: mergeEffectiveStringSection({
      draftSection: draft.business,
      autosaveSection: autosave.business,
    }),
    owner: mergeEffectiveStringSection({
      draftSection: draft.owner,
      autosaveSection: autosave.owner,
    }),
    processing: mergeEffectiveStringSection({
      draftSection: draft.processing,
      autosaveSection: autosave.processing,
    }),
  };
}
