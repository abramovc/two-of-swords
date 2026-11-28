import { DEFAULT_LIST_DATE_RANGE, type ListDateRange } from "@/lib/list-date-range";
import {
  getRuntimePackageOptions,
  type RuntimePacketPackageKey
} from "@/modules/package-policy";
import {
  APPLICATION_STATUS_OPTIONS,
  type ApplicationStatus
} from "@/modules/applications/status";

export const APPLICATION_QUEUE_QUICK_FILTERS = [
  "assigned_to_me",
  "waiting_on_payline",
  "waiting_on_merchant"
] as const;

export type ApplicationQueueQuickFilter =
  (typeof APPLICATION_QUEUE_QUICK_FILTERS)[number];

export const APPLICATION_QUEUE_FILTER_KEYS = [
  "status",
  "assignee",
  "owner",
  "waitingOn",
  "package",
  "source",
  "documents"
] as const;

export type ApplicationQueueFilterKey =
  (typeof APPLICATION_QUEUE_FILTER_KEYS)[number];

export type ApplicationQueueRole = "admin" | "standard" | "inspection";
export type ApplicationQueueWaitingOnValue = "payline" | "merchant" | null;
export type ApplicationQueueDocumentValue =
  | "complete"
  | "partial"
  | "missing"
  | "none";
export type ApplicationQueueSourceValue =
  | "partner_api"
  | "individual_packet"
  | "evergreen_online_form"
  | "opportunity"
  | "unknown";
export type ApplicationQueuePackageValue =
  | RuntimePacketPackageKey
  | "legacy_application_packet"
  | "package_not_selected";

export type ApplicationQueueFilterValue =
  | ApplicationStatus
  | string
  | null;

export type ActiveApplicationQueueFilter = {
  key: ApplicationQueueFilterKey;
  value: ApplicationQueueFilterValue;
};

export type ApplicationQueueFilterState = {
  date?: ListDateRange;
  quick: ApplicationQueueQuickFilter | null;
  advanced: ActiveApplicationQueueFilter[];
};

export type ApplicationQueueFilterRow = {
  id: string;
  status: ApplicationStatus;
  assigneeUserId: string | null;
  ownerUserId: string | null;
  waitingOn: ApplicationQueueWaitingOnValue;
  packageFilterValue: ApplicationQueuePackageValue;
  sourceFilterValue: ApplicationQueueSourceValue;
  documentFilterValue: ApplicationQueueDocumentValue;
};

export type ApplicationQueuePersonRow = {
  assigneeUserId: string | null;
  assigneeName: string | null;
  assigneeEmail: string | null;
  ownerUserId: string | null;
  ownerName: string | null;
  ownerEmail: string | null;
};

export type ApplicationQueueFilterOption = {
  value: ApplicationQueueFilterValue;
  label: string;
};

export const APPLICATION_QUEUE_FILTER_LABELS: Record<
  ApplicationQueueFilterKey,
  string
> = {
  status: "Status",
  assignee: "Assignee",
  owner: "Owner",
  waitingOn: "Waiting On",
  package: "Package",
  source: "Source",
  documents: "Documents"
};

export const APPLICATION_QUEUE_QUICK_FILTER_LABELS: Record<
  ApplicationQueueQuickFilter,
  string
> = {
  assigned_to_me: "Assigned to me",
  waiting_on_payline: "Waiting on Two of Swords",
  waiting_on_merchant: "Waiting on Merchant"
};

export const APPLICATION_QUEUE_DOCUMENT_OPTIONS = [
  { value: "complete", label: "Complete" },
  { value: "partial", label: "Partial" },
  { value: "missing", label: "Missing" },
  { value: "none", label: "Not requested" }
] as const satisfies readonly ApplicationQueueFilterOption[];

export const APPLICATION_QUEUE_WAITING_ON_OPTIONS = [
  { value: "payline", label: "Two of Swords" },
  { value: "merchant", label: "Merchant" },
  { value: null, label: "Complete" }
] as const satisfies readonly ApplicationQueueFilterOption[];

export const APPLICATION_QUEUE_SOURCE_LABELS = {
  partner_api: "Partner API",
  individual_packet: "Individual packet",
  evergreen_online_form: "Reusable online form",
  opportunity: "Opportunity",
  unknown: "Unknown source"
} as const satisfies Record<ApplicationQueueSourceValue, string>;

export const APPLICATION_QUEUE_SOURCE_OPTIONS = Object.entries(
  APPLICATION_QUEUE_SOURCE_LABELS
).map(([value, label]) => ({ value, label }));

// Keep supported identities available for retained chips, even with no current rows.
export const APPLICATION_QUEUE_PACKAGE_OPTIONS: ApplicationQueueFilterOption[] = [
  ...getRuntimePackageOptions().map(({ value, label }) => ({ value, label })),
  { value: "legacy_application_packet", label: "Application packet" },
  { value: "package_not_selected", label: "Packet not selected" }
];

export function getDefaultApplicationQueueFilterState(
  role: ApplicationQueueRole
): ApplicationQueueFilterState {
  return {
    date: DEFAULT_LIST_DATE_RANGE,
    quick: role === "standard" ? "assigned_to_me" : null,
    advanced: []
  };
}

export function clearApplicationQueueFilters(role: ApplicationQueueRole) {
  return getDefaultApplicationQueueFilterState(role);
}

export function toggleApplicationQueueQuickFilter(
  state: ApplicationQueueFilterState,
  quick: ApplicationQueueQuickFilter
): ApplicationQueueFilterState {
  return {
    ...state,
    quick: state.quick === quick ? null : quick
  };
}

export function addApplicationQueueFilter(
  state: ApplicationQueueFilterState,
  filter: ActiveApplicationQueueFilter
): ApplicationQueueFilterState {
  if (
    state.advanced.some(
      (active) => active.key === filter.key && active.value === filter.value
    )
  ) {
    return state;
  }

  return { ...state, advanced: [...state.advanced, filter] };
}

export function removeApplicationQueueFilter(
  state: ApplicationQueueFilterState,
  index: number
): ApplicationQueueFilterState {
  return {
    ...state,
    advanced: state.advanced.filter((_, activeIndex) => activeIndex !== index)
  };
}

export function replaceApplicationQueueFilter(
  state: ApplicationQueueFilterState,
  index: number,
  value: ApplicationQueueFilterValue
): ApplicationQueueFilterState {
  const current = state.advanced[index];

  if (!current || current.value === value) {
    return state;
  }

  const duplicateIndex = state.advanced.findIndex(
    (active, activeIndex) =>
      activeIndex !== index && active.key === current.key && active.value === value
  );

  return {
    ...state,
    advanced: state.advanced
      .map((active, activeIndex) =>
        activeIndex === index ? { ...active, value } : active
      )
      .filter((_, activeIndex) => activeIndex !== duplicateIndex)
  };
}

function rowValue(
  row: ApplicationQueueFilterRow,
  key: ApplicationQueueFilterKey
): ApplicationQueueFilterValue {
  switch (key) {
    case "status":
      return row.status;
    case "assignee":
      return row.assigneeUserId;
    case "owner":
      return row.ownerUserId;
    case "waitingOn":
      return row.waitingOn;
    case "package":
      return row.packageFilterValue;
    case "source":
      return row.sourceFilterValue;
    case "documents":
      return row.documentFilterValue;
  }
}

function matchesQuickFilter(
  row: ApplicationQueueFilterRow,
  quick: ApplicationQueueQuickFilter | null,
  currentUserId: string
) {
  switch (quick) {
    case "assigned_to_me":
      return row.assigneeUserId === currentUserId;
    case "waiting_on_payline":
      return row.waitingOn === "payline";
    case "waiting_on_merchant":
      return row.waitingOn === "merchant";
    case null:
      return true;
  }
}

export function filterApplicationQueueRows<Row extends ApplicationQueueFilterRow>(
  rows: readonly Row[],
  state: ApplicationQueueFilterState,
  currentUserId: string
) {
  const valuesByDimension = new Map<
    ApplicationQueueFilterKey,
    Set<ApplicationQueueFilterValue>
  >();

  for (const filter of state.advanced) {
    const values = valuesByDimension.get(filter.key) ?? new Set();
    values.add(filter.value);
    valuesByDimension.set(filter.key, values);
  }

  return rows.filter((row) => {
    if (!matchesQuickFilter(row, state.quick, currentUserId)) {
      return false;
    }

    for (const [key, selectedValues] of valuesByDimension) {
      if (!selectedValues.has(rowValue(row, key))) {
        return false;
      }
    }

    return true;
  });
}

export function classifyApplicationDocuments({
  requestedCount,
  receivedCount
}: {
  requestedCount: number;
  receivedCount: number;
}): ApplicationQueueDocumentValue {
  if (requestedCount === 0) {
    return "none";
  }

  if (receivedCount === 0) {
    return "missing";
  }

  if (receivedCount < requestedCount) {
    return "partial";
  }

  return "complete";
}

export function normalizeApplicationQueuePackage({
  runtimePackageKey,
  productType
}: {
  runtimePackageKey: RuntimePacketPackageKey | null;
  productType: string;
}): ApplicationQueuePackageValue {
  if (runtimePackageKey) {
    return runtimePackageKey;
  }

  return productType === "payment_processing"
    ? "legacy_application_packet"
    : "package_not_selected";
}

/** Completion machinery is independent of creation origin. Preserve its predicate. */
export function hasApplicationQueuePacketSource({ sourceType, hasIndividualPacketCompletionLink }: {
  sourceType: string | null;
  hasIndividualPacketCompletionLink: boolean;
}) {
  return sourceType === "individual_packet" ||
    (sourceType !== "evergreen_online_form" && hasIndividualPacketCompletionLink);
}

export function normalizeApplicationQueueSource({
  createdByCallerId,
  draftData,
  formSnapshot,
  fromOpportunity,
  sourceType,
  hasIndividualPacketCompletionLink
}: {
  createdByCallerId?: string | null;
  draftData?: Record<string, unknown> | null;
  formSnapshot?: Record<string, unknown> | null;
  fromOpportunity?: boolean;
  sourceType: string | null;
  hasIndividualPacketCompletionLink: boolean;
}): ApplicationQueueSourceValue {
  if (createdByCallerId) return "partner_api";
  // The durable creation relationship wins over later packet/access artifacts.
  if (fromOpportunity) return "opportunity";

  const entry = draftData?.applicationEntry;
  const origin = formSnapshot?.sourceMetadata;
  if (
    (entry && typeof entry === "object" && "kind" in entry && entry.kind === "online_form") ||
    (origin && typeof origin === "object" && "createdFrom" in origin && origin.createdFrom === "online_form") ||
    sourceType === "evergreen_online_form"
  ) {
    return "evergreen_online_form";
  }

  if (hasApplicationQueuePacketSource({ sourceType, hasIndividualPacketCompletionLink })) {
    return "individual_packet";
  }

  // Absence of provenance does not establish a manual/internal creation origin.
  return "unknown";
}

export function deriveApplicationQueuePackageOptions(
  rows: readonly Pick<ApplicationQueueFilterRow, "packageFilterValue">[]
): ApplicationQueueFilterOption[] {
  const represented = new Set(rows.map((row) => row.packageFilterValue));
  return APPLICATION_QUEUE_PACKAGE_OPTIONS.filter((option) =>
    represented.has(option.value as ApplicationQueuePackageValue)
  );
}

function personBaseLabel(name: string | null, email: string | null) {
  return name?.trim() || email?.trim() || "Unknown person";
}

export function deriveApplicationQueuePersonOptions(
  rows: readonly ApplicationQueuePersonRow[],
  dimension: "assignee" | "owner"
): ApplicationQueueFilterOption[] {
  const byId = new Map<
    string | null,
    { id: string | null; name: string | null; email: string | null; baseLabel: string }
  >();

  for (const row of rows) {
    const id = dimension === "assignee" ? row.assigneeUserId : row.ownerUserId;
    const name = dimension === "assignee" ? row.assigneeName : row.ownerName;
    const email = dimension === "assignee" ? row.assigneeEmail : row.ownerEmail;

    if (!byId.has(id)) {
      byId.set(id, { id, name, email, baseLabel: id ? personBaseLabel(name, email) : "Unassigned" });
    }
  }

  const duplicateCounts = new Map<string, number>();
  for (const person of byId.values()) {
    const key = person.baseLabel.toLocaleLowerCase();
    duplicateCounts.set(key, (duplicateCounts.get(key) ?? 0) + 1);
  }

  return Array.from(byId.values())
    .map((person) => {
      const duplicate =
        (duplicateCounts.get(person.baseLabel.toLocaleLowerCase()) ?? 0) > 1;
      const email = person.email?.trim();

      return {
        value: person.id,
        label: duplicate && email ? `${person.baseLabel} (${email})` : person.baseLabel
      };
    })
    .sort((left, right) =>
      left.label.localeCompare(right.label, undefined, { sensitivity: "base" }) ||
      String(left.value).localeCompare(String(right.value))
    );
}

export function getApplicationQueueFilterOptions({
  rows,
  assignees,
  owners
}: {
  rows: readonly ApplicationQueueFilterRow[];
  assignees: ApplicationQueueFilterOption[];
  owners: ApplicationQueueFilterOption[];
}): Record<ApplicationQueueFilterKey, ApplicationQueueFilterOption[]> {
  return {
    status: APPLICATION_STATUS_OPTIONS.map(({ value, label }) => ({ value, label })),
    assignee: assignees,
    owner: owners,
    waitingOn: [...APPLICATION_QUEUE_WAITING_ON_OPTIONS],
    package: deriveApplicationQueuePackageOptions(rows),
    source: [...APPLICATION_QUEUE_SOURCE_OPTIONS],
    documents: [...APPLICATION_QUEUE_DOCUMENT_OPTIONS]
  };
}

export function applicationQueueFilterValueKey(
  value: ApplicationQueueFilterValue
) {
  return value === null ? "__complete__" : String(value);
}
