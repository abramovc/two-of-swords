import "server-only";

import { and, asc, desc, eq, ne, sql } from "drizzle-orm";

import { getDb } from "@/db/client";
import {
  documentRequestRows,
  onlineApplicationForms,
  publicSubmissionSessions
} from "@/db/schema";
import {
  getRuntimePackageDisplayName,
  isRuntimePacketPackageKey,
  type RuntimePacketPackageKey
} from "@/modules/package-policy";
import {
  getSafeRouteLink,
  type AssistantActionLink
} from "@/modules/assistant/route-links";
import {
  getAssistantMerchantPublicPricingVisibility,
  type AssistantMerchantPublicPricingVisibility,
  type AssistantMerchantPublicPricingVisibilityState
} from "@/modules/assistant/pricing-visibility";
import {
  getOnlineFormVisibilityWhere,
  type AppContext
} from "@/lib/visibility";

export const assistantOnlineFormStatuses = [
  "draft",
  "published",
  "archived"
] as const;

export type AssistantOnlineFormStatus =
  (typeof assistantOnlineFormStatuses)[number];

export type AssistantOnlineFormPricingState =
  | "configured"
  | "missing"
  | "not_required"
  | "unknown";

export const assistantOnlineFormPricingStates = [
  "configured",
  "missing",
  "not_required",
  "unknown"
] as const;

export type AssistantOnlineFormDocumentSummary = {
  requestCount: number;
  requiredCount: number;
  requestedCount: number;
  labels: Array<{
    id: string;
    label: string;
    requirementLevel: "requested" | "required";
  }>;
};

export type AssistantOnlineFormSubmissionSummary = {
  inProgressCount: number;
  submittedCount: number;
  convertedCount: number;
  totalStartedCount: number;
  lastSubmissionAt: string | null;
};

export type AssistantOnlineFormUtmSummary = {
  configured: boolean;
  keyCount: number;
};

export type AssistantOnlineFormSearchResult = {
  id: string;
  displayName: string;
  publicTitle: string | null;
  status: AssistantOnlineFormStatus | string;
  statusLabel: string;
  statusSince: string | null;
  packageKey: string | null;
  packageLabel: string;
  productType: string | null;
  processorTarget: string | null;
  signatureRequired: boolean | null;
  createdAt: string | null;
  updatedAt: string | null;
  publishedAt: string | null;
  archivedAt: string | null;
  lastSubmissionAt: string | null;
  submissions: AssistantOnlineFormSubmissionSummary;
  documentRequestCount: number;
  pricingState: AssistantOnlineFormPricingState;
  pricingMerchantPublicVisibilityState: AssistantMerchantPublicPricingVisibilityState;
  utm: AssistantOnlineFormUtmSummary;
  configurationReasons: string[];
  action: AssistantActionLink | null;
};

export type AssistantOnlineFormSummary = AssistantOnlineFormSearchResult & {
  formStatus: {
    value: AssistantOnlineFormStatus | string;
    label: string;
    since: string | null;
  };
  documents: AssistantOnlineFormDocumentSummary;
  pricing: {
    state: AssistantOnlineFormPricingState;
    label: string;
    explanation: string;
    merchantPublicVisibility: AssistantMerchantPublicPricingVisibility;
  };
};

export type SearchAssistantOnlineFormsInput = {
  query?: string | null;
  statuses?: AssistantOnlineFormStatus[] | null;
  packageKeys?: RuntimePacketPackageKey[] | null;
  processorTargets?: string[] | null;
  productTypes?: string[] | null;
  hasSubmissions?: boolean | null;
  hasStartedNotSubmittedActivity?: boolean | null;
  hasDocumentRequests?: boolean | null;
  pricingState?: AssistantOnlineFormPricingState | null;
  createdOnOrAfter?: string | null;
  updatedOnOrAfter?: string | null;
  lastSubmissionOnOrAfter?: string | null;
  limit?: number | null;
};

type OnlineFormBaseRow = {
  id: string;
  name: string;
  publicTitle: string | null;
  status: string;
  productType: string | null;
  packageKey: string | null;
  processorTarget: string | null;
  signatureRequired: boolean | null;
  pricingMode: string | null;
  selectedPricingTemplateKey: string | null;
  createdAt: Date | string;
  updatedAt: Date | string;
  publishedAt: Date | string | null;
  archivedAt: Date | string | null;
  inProgressCount: number;
  submittedCount: number;
  convertedCount: number;
  totalStartedCount: number;
  lastSubmissionAt: Date | string | null;
  utmKeyCount: number;
};

const DEFAULT_SEARCH_LIMIT = 5;
const MAX_SEARCH_LIMIT = 8;
const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const uuidSearchPattern =
  /[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}/i;

function toIso(value: Date | string | null | undefined) {
  if (!value) {
    return null;
  }

  const date = value instanceof Date ? value : new Date(value);

  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function getDateTime(value: Date | string | null | undefined) {
  const iso = toIso(value);

  return iso ? new Date(iso).getTime() : 0;
}

function parseStartDate(value: string | null | undefined) {
  if (!value) {
    return null;
  }

  if (!/^\d{4}-\d{2}-\d{2}$/.test(value.trim())) {
    return null;
  }

  const date = new Date(`${value.trim()}T00:00:00.000Z`);

  return Number.isNaN(date.getTime()) ? null : date;
}

function isOnOrAfter(
  value: Date | string | null | undefined,
  threshold: Date | null
) {
  if (!threshold) {
    return true;
  }

  return getDateTime(value) >= threshold.getTime();
}

function clampLimit(limit: number | null | undefined) {
  return Number.isInteger(limit)
    ? Math.max(1, Math.min(limit ?? DEFAULT_SEARCH_LIMIT, MAX_SEARCH_LIMIT))
    : DEFAULT_SEARCH_LIMIT;
}

function getDisplayName(form: OnlineFormBaseRow) {
  return (
    form.name.trim() ||
    form.publicTitle?.trim() ||
    `Online form ${form.id.slice(0, 8)}`
  );
}

function getStatusLabel(status: string) {
  const labels: Record<string, string> = {
    draft: "Draft",
    published: "Published",
    archived: "Archived"
  };

  return labels[status] ?? "Unknown";
}

function getStatusSince(form: OnlineFormBaseRow) {
  if (form.status === "published") {
    return toIso(form.publishedAt ?? form.updatedAt);
  }

  if (form.status === "archived") {
    return toIso(form.archivedAt ?? form.updatedAt);
  }

  return toIso(form.createdAt);
}

function getPackageLabel(packageKey: string | null | undefined) {
  return getRuntimePackageDisplayName(packageKey, "Unknown package");
}

function getPricingState(form: OnlineFormBaseRow) {
  if (form.pricingMode || form.selectedPricingTemplateKey) {
    return "configured" satisfies AssistantOnlineFormPricingState;
  }

  if (form.packageKey === "fiserv") {
    return "missing" satisfies AssistantOnlineFormPricingState;
  }

  if (form.packageKey && isRuntimePacketPackageKey(form.packageKey)) {
    return "not_required" satisfies AssistantOnlineFormPricingState;
  }

  return "unknown" satisfies AssistantOnlineFormPricingState;
}

function getPricingSummary({
  state,
  merchantPublicVisibility
}: {
  state: AssistantOnlineFormPricingState;
  merchantPublicVisibility: AssistantMerchantPublicPricingVisibility;
}) {
  switch (state) {
    case "configured":
      return {
        state,
        label: "Pricing is configured.",
        explanation:
          "Pricing setup is present internally. The assistant does not expose raw pricing values in chat.",
        merchantPublicVisibility
      };
    case "missing":
      return {
        state,
        label: "Pricing is missing.",
        explanation: "Fiserv reusable online forms require internal pricing setup.",
        merchantPublicVisibility
      };
    case "not_required":
      return {
        state,
        label: "Pricing is not required.",
        explanation:
          "This reusable online form package does not require Fiserv pricing setup.",
        merchantPublicVisibility
      };
    case "unknown":
      return {
        state,
        label: "Pricing requirement is unknown.",
        explanation:
          "The assistant could not determine pricing requirements from safe online form fields.",
        merchantPublicVisibility
      };
  }
}

function getConfigurationReasons({
  form,
  documents,
  pricingState
}: {
  form: OnlineFormBaseRow;
  documents: AssistantOnlineFormDocumentSummary;
  pricingState: AssistantOnlineFormPricingState;
}) {
  const reasons: string[] = [];

  if (form.status === "draft") {
    reasons.push("Form is draft and not accepting public submissions yet.");
  }

  if (form.status === "archived") {
    reasons.push("Form is archived.");
  }

  if (pricingState === "missing") {
    reasons.push("Pricing is missing.");
  }

  if (documents.requestCount === 0) {
    reasons.push("No requested documents are configured.");
  }

  if (Number(form.inProgressCount) > 0) {
    reasons.push("Started but not submitted activity exists.");
  }

  return reasons;
}

function isOnlineFormStatus(value: string): value is AssistantOnlineFormStatus {
  return (assistantOnlineFormStatuses as readonly string[]).includes(value);
}

function isPricingState(value: string): value is AssistantOnlineFormPricingState {
  return (assistantOnlineFormPricingStates as readonly string[]).includes(value);
}

async function getVisibleOnlineFormBaseRows({
  appContext,
  onlineFormId
}: {
  appContext: AppContext;
  onlineFormId?: string | null;
}) {
  const visibilityWhere = getOnlineFormVisibilityWhere(appContext);
  const rows = await getDb()
    .select({
      id: onlineApplicationForms.id,
      name: onlineApplicationForms.name,
      publicTitle: onlineApplicationForms.publicTitle,
      status: onlineApplicationForms.status,
      productType: onlineApplicationForms.productType,
      packageKey: onlineApplicationForms.packetPackage,
      processorTarget: onlineApplicationForms.processorTarget,
      signatureRequired: onlineApplicationForms.signatureRequired,
      pricingMode: onlineApplicationForms.pricingMode,
      selectedPricingTemplateKey: onlineApplicationForms.selectedPricingTemplateKey,
      createdAt: onlineApplicationForms.createdAt,
      updatedAt: onlineApplicationForms.updatedAt,
      publishedAt: onlineApplicationForms.publishedAt,
      archivedAt: onlineApplicationForms.archivedAt,
      inProgressCount: sql<number>`(
        select count(*)::int
        from ${publicSubmissionSessions}
        where ${publicSubmissionSessions.onlineApplicationFormId} = ${onlineApplicationForms.id}
          and ${publicSubmissionSessions.organizationId} = ${onlineApplicationForms.organizationId}
          and ${publicSubmissionSessions.status} in ('opened', 'email_captured', 'in_progress')
      )`,
      submittedCount: sql<number>`(
        select count(*)::int
        from ${publicSubmissionSessions}
        where ${publicSubmissionSessions.onlineApplicationFormId} = ${onlineApplicationForms.id}
          and ${publicSubmissionSessions.organizationId} = ${onlineApplicationForms.organizationId}
          and ${publicSubmissionSessions.status} = 'submitted'
      )`,
      convertedCount: sql<number>`(
        select count(*)::int
        from ${publicSubmissionSessions}
        where ${publicSubmissionSessions.onlineApplicationFormId} = ${onlineApplicationForms.id}
          and ${publicSubmissionSessions.organizationId} = ${onlineApplicationForms.organizationId}
          and ${publicSubmissionSessions.status} = 'converted'
      )`,
      totalStartedCount: sql<number>`(
        select count(*)::int
        from ${publicSubmissionSessions}
        where ${publicSubmissionSessions.onlineApplicationFormId} = ${onlineApplicationForms.id}
          and ${publicSubmissionSessions.organizationId} = ${onlineApplicationForms.organizationId}
      )`,
      lastSubmissionAt: sql<Date | null>`(
        select max(${publicSubmissionSessions.updatedAt})
        from ${publicSubmissionSessions}
        where ${publicSubmissionSessions.onlineApplicationFormId} = ${onlineApplicationForms.id}
          and ${publicSubmissionSessions.organizationId} = ${onlineApplicationForms.organizationId}
      )`,
      utmKeyCount: sql<number>`(
        select count(*)::int
        from jsonb_object_keys(${onlineApplicationForms.defaultUtmParams})
      )`
    })
    .from(onlineApplicationForms)
    .where(
      onlineFormId
        ? and(eq(onlineApplicationForms.id, onlineFormId), visibilityWhere)
        : visibilityWhere
    )
    .orderBy(desc(onlineApplicationForms.updatedAt), desc(onlineApplicationForms.createdAt));

  return rows;
}

async function getDocumentSummary({
  appContext,
  onlineFormId
}: {
  appContext: AppContext;
  onlineFormId: string;
}): Promise<AssistantOnlineFormDocumentSummary> {
  const rows = await getDb()
    .select({
      id: documentRequestRows.id,
      label: documentRequestRows.label,
      requirementLevel: documentRequestRows.requirementLevel
    })
    .from(documentRequestRows)
    .where(
      and(
        eq(documentRequestRows.organizationId, appContext.organization.id),
        eq(documentRequestRows.scopeType, "online_form"),
        eq(documentRequestRows.scopeId, onlineFormId),
        eq(documentRequestRows.status, "active"),
        ne(documentRequestRows.source, "supporting_other")
      )
    )
    .orderBy(asc(documentRequestRows.displayOrder), asc(documentRequestRows.label));

  const requestedRows = rows.filter(
    (row) =>
      row.requirementLevel === "requested" || row.requirementLevel === "required"
  );

  return {
    requestCount: requestedRows.length,
    requiredCount: requestedRows.filter(
      (row) => row.requirementLevel === "required"
    ).length,
    requestedCount: requestedRows.filter(
      (row) => row.requirementLevel === "requested"
    ).length,
    labels: requestedRows.slice(0, 5).map((row) => ({
      id: row.id,
      label: row.label,
      requirementLevel: row.requirementLevel
    }))
  };
}

async function toAssistantOnlineFormSummary({
  appContext,
  form
}: {
  appContext: AppContext;
  form: OnlineFormBaseRow;
}): Promise<AssistantOnlineFormSummary> {
  const documents = await getDocumentSummary({
    appContext,
    onlineFormId: form.id
  });
  const pricingState = getPricingState(form);
  const merchantPublicPricingVisibility =
    getAssistantMerchantPublicPricingVisibility({
      packageKey: form.packageKey,
      pricingState
    });
  const statusLabel = getStatusLabel(form.status);
  const statusSince = getStatusSince(form);
  const lastSubmissionAt = toIso(form.lastSubmissionAt);
  const action = getSafeRouteLink({ kind: "online_form", id: form.id });
  const submissions = {
    inProgressCount: Number(form.inProgressCount),
    submittedCount: Number(form.submittedCount),
    convertedCount: Number(form.convertedCount),
    totalStartedCount: Number(form.totalStartedCount),
    lastSubmissionAt
  };
  const utm = {
    configured: Number(form.utmKeyCount) > 0,
    keyCount: Number(form.utmKeyCount)
  };
  const configurationReasons = getConfigurationReasons({
    form,
    documents,
    pricingState
  });

  return {
    id: form.id,
    displayName: getDisplayName(form),
    publicTitle: form.publicTitle,
    status: form.status,
    statusLabel,
    statusSince,
    packageKey: form.packageKey,
    packageLabel: getPackageLabel(form.packageKey),
    productType: form.productType,
    processorTarget: form.processorTarget,
    signatureRequired: form.signatureRequired,
    createdAt: toIso(form.createdAt),
    updatedAt: toIso(form.updatedAt),
    publishedAt: toIso(form.publishedAt),
    archivedAt: toIso(form.archivedAt),
    lastSubmissionAt,
    submissions,
    documentRequestCount: documents.requestCount,
    pricingState,
    pricingMerchantPublicVisibilityState: merchantPublicPricingVisibility.state,
    utm,
    configurationReasons,
    action,
    formStatus: {
      value: form.status,
      label: statusLabel,
      since: statusSince
    },
    documents,
    pricing: getPricingSummary({
      state: pricingState,
      merchantPublicVisibility: merchantPublicPricingVisibility
    })
  };
}

function normalizeSearchText(value: string | null | undefined) {
  return value?.trim().slice(0, 100) || null;
}

function normalizeStatuses(value: AssistantOnlineFormStatus[] | null | undefined) {
  return (value ?? []).filter(isOnlineFormStatus);
}

function normalizePackageKeys(value: RuntimePacketPackageKey[] | null | undefined) {
  return (value ?? []).filter(isRuntimePacketPackageKey);
}

function normalizeProcessorTargets(value: string[] | null | undefined) {
  return (value ?? [])
    .map((target) => target.trim().slice(0, 50))
    .filter(Boolean)
    .slice(0, 4);
}

function normalizeProductTypes(value: string[] | null | undefined) {
  return (value ?? [])
    .map((productType) => productType.trim().slice(0, 50))
    .filter(Boolean)
    .slice(0, 4);
}

export async function getAssistantOnlineFormSummary({
  appContext,
  onlineFormId
}: {
  appContext: AppContext;
  onlineFormId: string | null;
}) {
  if (!onlineFormId || !uuidPattern.test(onlineFormId)) {
    return null;
  }

  const [form] = await getVisibleOnlineFormBaseRows({
    appContext,
    onlineFormId
  });

  if (!form) {
    return null;
  }

  return toAssistantOnlineFormSummary({ appContext, form });
}

export async function searchAssistantOnlineForms({
  appContext,
  input
}: {
  appContext: AppContext;
  input: SearchAssistantOnlineFormsInput;
}) {
  const query = normalizeSearchText(input.query);
  const statuses = normalizeStatuses(input.statuses);
  const packageKeys = normalizePackageKeys(input.packageKeys);
  const processorTargets = normalizeProcessorTargets(input.processorTargets);
  const productTypes = normalizeProductTypes(input.productTypes);
  const createdOnOrAfter = parseStartDate(input.createdOnOrAfter);
  const updatedOnOrAfter = parseStartDate(input.updatedOnOrAfter);
  const lastSubmissionOnOrAfter = parseStartDate(input.lastSubmissionOnOrAfter);
  const limit = clampLimit(input.limit);
  const exactIdQuery = query?.match(uuidSearchPattern)?.[0] ?? null;
  const normalizedQuery = query?.toLowerCase() ?? null;
  const pricingState =
    input.pricingState && isPricingState(input.pricingState)
      ? input.pricingState
      : null;
  const baseRows = await getVisibleOnlineFormBaseRows({ appContext });
  const prefilteredRows = baseRows.filter((form) => {
    if (exactIdQuery && form.id !== exactIdQuery) {
      return false;
    }

    if (
      statuses.length > 0 &&
      !statuses.includes(form.status as AssistantOnlineFormStatus)
    ) {
      return false;
    }

    if (
      packageKeys.length > 0 &&
      !packageKeys.includes(form.packageKey as RuntimePacketPackageKey)
    ) {
      return false;
    }

    if (
      processorTargets.length > 0 &&
      (!form.processorTarget || !processorTargets.includes(form.processorTarget))
    ) {
      return false;
    }

    if (
      productTypes.length > 0 &&
      (!form.productType || !productTypes.includes(form.productType))
    ) {
      return false;
    }

    if (!isOnOrAfter(form.createdAt, createdOnOrAfter)) {
      return false;
    }

    if (!isOnOrAfter(form.updatedAt, updatedOnOrAfter)) {
      return false;
    }

    return true;
  });
  const summaries = await Promise.all(
    prefilteredRows.map((form) =>
      toAssistantOnlineFormSummary({ appContext, form })
    )
  );
  const filtered = summaries
    .filter((form) => {
      if (normalizedQuery && !exactIdQuery) {
        const haystack = [form.displayName, form.publicTitle]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();

        return haystack.includes(normalizedQuery);
      }

      return true;
    })
    .filter((form) =>
      input.hasSubmissions === true
        ? form.submissions.submittedCount + form.submissions.convertedCount > 0
        : input.hasSubmissions === false
          ? form.submissions.submittedCount + form.submissions.convertedCount === 0
          : true
    )
    .filter((form) =>
      input.hasStartedNotSubmittedActivity === true
        ? form.submissions.inProgressCount > 0
        : input.hasStartedNotSubmittedActivity === false
          ? form.submissions.inProgressCount === 0
          : true
    )
    .filter((form) =>
      input.hasDocumentRequests === true
        ? form.documentRequestCount > 0
        : input.hasDocumentRequests === false
          ? form.documentRequestCount === 0
          : true
    )
    .filter((form) => (pricingState ? form.pricingState === pricingState : true))
    .filter((form) =>
      isOnOrAfter(form.lastSubmissionAt, lastSubmissionOnOrAfter)
    )
    .sort(
      (a, b) =>
        getDateTime(b.lastSubmissionAt) - getDateTime(a.lastSubmissionAt) ||
        getDateTime(b.updatedAt) - getDateTime(a.updatedAt)
    );
  const results = filtered.slice(0, limit);

  return {
    totalMatched: filtered.length,
    returnedCount: results.length,
    limit,
    filtersApplied: {
      query: query ?? null,
      statuses,
      packageKeys,
      processorTargets,
      productTypes,
      hasSubmissions: input.hasSubmissions ?? null,
      hasStartedNotSubmittedActivity:
        input.hasStartedNotSubmittedActivity ?? null,
      hasDocumentRequests: input.hasDocumentRequests ?? null,
      pricingState,
      createdOnOrAfter: input.createdOnOrAfter ?? null,
      updatedOnOrAfter: input.updatedOnOrAfter ?? null,
      lastSubmissionOnOrAfter: input.lastSubmissionOnOrAfter ?? null
    },
    results
  };
}
