"use client";

import { useInspectionPresentation } from "@/components/partner-access/inspection-presentation";
import { ApplicationStatusBadge } from "@/components/applications/application-status-badge";

import { formatOperationalTimestamp, operationalDayKey } from "@/lib/datetime";
import {
  applicationQueueFilterStorageKey,
  restoreApplicationQueueFilters,
  subscribeToApplicationQueueReturns,
} from "./application-queue-return";
import { useAppToast } from "@/components/ui/app-toast";
import { NewApplicationButton } from "@/components/applications/new-application-button";
import { CanonicalOnlineFormCreate } from "@/components/online-forms/canonical-online-form-create";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useTransition,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
} from "react";
import { createPortal } from "react-dom";
import {
  AlertCircle,
  Archive,
  ArrowUpRight,
  Check,
  Copy,
  FileSignature,
  FileText,
  Globe,
  MoreHorizontal,
  Plus,
  Store,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useAssistantPageContextRegistration } from "@/components/dashboard/assistant-page-context-provider";
import { ListPageHeader } from "@/components/lists/list-page-header";
import { ListState, ListLoadingState, ListRetryButton, listStateActionClass, listTableClass, listTableHeadingClass, listTableRowClass } from "@/components/lists/list-presentation";
import { DEFAULT_LIST_DATE_RANGE, isInListDateRange, listDateLabel } from "@/lib/list-date-range";
import {
  PromoteToMerchantModal,
  type PromoteDetails,
} from "@/components/applications/promote-to-merchant-modal";
import { ArchiveApplicationModal } from "@/components/applications/archive-application-modal";
import {
  archiveApplicationAction,
  promoteApplicationToMerchantAction,
} from "@/modules/applications/actions";
import {
  getRuntimePackageDisplayName,
  isRuntimePacketPackageKey,
} from "@/modules/package-policy";
import { getApplicationMenuTabTarget } from "@/components/applications/application-choice-menu";
import { ApplicationStatusControl } from "@/components/applications/application-status-control";
import {
  ApplicationAssigneeControl,
  ApplicationWaitingOnControl,
  type ApplicationResponsibilityCapabilityProps,
  type EligibleApplicationAssigneeOption,
} from "@/components/applications/application-responsibility-controls";
import { TruncatedTextTooltip } from "@/components/ui/tooltip";
import { ApplicationQueueFilterControls } from "@/components/applications/application-queue-filter-controls";
import {
  APPLICATION_STATUS_LABELS,
  getApplicationStatusDate,
  isApplicationStatus,
  type ApplicationStatus,
} from "@/modules/applications/status";
import {
  getApplicationPromotionEligibility,
  type ApplicationPromotionEconomicsInput,
  type ApplicationPromotionFieldErrors,
} from "@/modules/applications/application-promotion";
import {
  PRODUCTS,
  getProductKeyForApplicationProductType,
  type ProductKey,
} from "@/lib/product-data";
import {
  APPLICATION_QUEUE_PACKAGE_OPTIONS,
  APPLICATION_QUEUE_SOURCE_LABELS,
  hasApplicationQueuePacketSource,
  APPLICATION_QUEUE_FILTER_LABELS,
  APPLICATION_QUEUE_QUICK_FILTER_LABELS,
  addApplicationQueueFilter,
  applicationQueueFilterValueKey,
  classifyApplicationDocuments,
  clearApplicationQueueFilters,
  deriveApplicationQueuePersonOptions,
  filterApplicationQueueRows,
  getApplicationQueueFilterOptions,
  getDefaultApplicationQueueFilterState,
  normalizeApplicationQueuePackage,
  normalizeApplicationQueueSource,
  removeApplicationQueueFilter,
  replaceApplicationQueueFilter,
  type ActiveApplicationQueueFilter,
  type ApplicationQueueDocumentValue,
  type ApplicationQueueFilterOption,
  type ApplicationQueueFilterState,
  type ApplicationQueuePackageValue,
  type ApplicationQueueRole,
  type ApplicationQueueSourceValue,
} from "@/modules/applications/application-queue-filters";
import {
  ASSISTANT_VISIBLE_FIELD_LIMIT,
  ASSISTANT_VISIBLE_RECORD_LIMIT,
  type AssistantVisibleField,
  capAssistantPageContextItems,
  createAssistantPageContextSnapshot,
} from "@/modules/assistant/page-context-snapshot";

export type ApplicationQueueRow = {
  id: string;
  fromOpportunity?: boolean;
  merchantId: string | null;
  status: ApplicationStatus;
  statusChangedAt: Date;
  productType: string;
  processorTarget: string | null;
  createdAt: Date;
  updatedAt: Date;
  lastActivityAt: Date;
  draftData: Record<string, unknown> | null;
  merchantDisplayName?: string | null;
  merchantLegalName: string | null;
  merchantDbaName: string | null;
  createdByCallerId?: string | null;
  createdByUserId: string | null;
  createdByUserName: string | null;
  createdByUserEmail: string | null;
  ownerUserId: string | null;
  ownerUserName: string | null;
  ownerUserEmail: string | null;
  assigneeUserId: string | null;
  assigneeUserName: string | null;
  assigneeUserEmail: string | null;
  waitingOn: "payline" | "merchant" | null;
  packetPackage: string | null;
  signatureRequired: boolean | null;
  signatureAccepted?: boolean;
  publicSubmissionSourceType: string | null;
  publicSubmissionStatus: string | null;
  publicSubmissionCreatedAt: Date | null;
  publicSubmissionSubmittedAt: Date | null;
  publicSubmissionRevokedAt: Date | null;
  publicSubmissionTokenExpiresAt: Date | null;
  publicSubmissionFormSnapshot: Record<string, unknown> | null;
  publicSubmissionAutosaveData: Record<string, unknown> | null;
  publicSubmissionOnlineFormStatus: string | null;
  uploadedDocumentCount: number | null;
  requestedDocumentCount: number | null;
  hasIndividualPacketCompletionLink: boolean;
  individualPacketCompletionPublicPath: string | null;
  individualPacketCompletionStatus: string | null;
  individualPacketCompletionTokenExpiresAt: Date | null;
  individualPacketCompletionRevokedAt: Date | null;
  email: string | null;
  displayEmail: string;
  promotionMerchantName: string | null;
  promotionHasLegalName: boolean;
  responsibilityCapabilities: ApplicationResponsibilityCapabilityProps;
};

type Source = (typeof APPLICATION_QUEUE_SOURCE_LABELS)[ApplicationQueueSourceValue];
type CopyLinkTarget =
  | { kind: "publicPath"; href: string };

type AppRow = {
  id: string;
  merchantId: string | null;
  merchantPath: string | null;
  dba: string | null;
  email: string | null;
  displayEmail: string;
  product: ProductKey | null;
  status: ApplicationStatus;
  statusChangedAt: Date;
  packageLabel: string;
  packageTitle: string;
  packageFilterValue: ApplicationQueuePackageValue;
  signatureRequired: boolean;
  signatureAccepted?: boolean;
  source: Source;
  sourceSummary: string;
  sourceSummaryTitle: string;
  sourceFilterValue: ApplicationQueueSourceValue;
  doc: {
    kind: ApplicationQueueDocumentValue;
    label: string;
    receivedCount: number;
    requestedCount: number;
  };
  documentFilterValue: ApplicationQueueDocumentValue;
  activity: string;
  activityDate: string;
  lastActivityAt: Date;
  waitingOn: ApplicationQueueRow["waitingOn"];
  assigneeUserId: string | null;
  assigneeName: string;
  assigneeEmail: string | null;
  ownerUserId: string | null;
  ownerName: string | null;
  ownerEmail: string | null;
  owner: string;
  copyLink: CopyLinkTarget | null;
  promoteDetails: PromoteDetails;
  canPromoteApplications: boolean;
  promoteDisabledReason: string | null;
  responsibilityCapabilities: ApplicationResponsibilityCapabilityProps;
};

type ArchiveTarget = {
  id: string;
  label: string;
};

function assistantVisibleField(
  label: string,
  value: string | null | undefined,
  kind?: AssistantVisibleField["kind"]
): AssistantVisibleField | null {
  const safeValue = value?.trim();

  if (!safeValue) {
    return null;
  }

  return {
    label,
    value: safeValue,
    ...(kind ? { kind } : {})
  };
}

function compactAssistantVisibleFields(
  fields: Array<AssistantVisibleField | null | undefined>
) {
  return fields
    .filter((field): field is AssistantVisibleField => Boolean(field))
    .slice(0, ASSISTANT_VISIBLE_FIELD_LIMIT);
}

function getAssistantSafePersonLabel(
  value: string | null | undefined,
  fallback: string
) {
  const trimmed = value?.trim();

  return trimmed && !trimmed.includes("@") ? trimmed : fallback;
}

function getAssistantWaitingOnLabel(value: AppRow["waitingOn"]) {
  if (value === "payline") {
    return "Two of Swords";
  }

  if (value === "merchant") {
    return "Merchant";
  }

  return "Complete (waiting on no one)";
}

function getAssistantSafeFilterValue({
  filter,
  options,
  rows
}: {
  filter: ActiveApplicationQueueFilter;
  options: ApplicationQueueFilterOption[];
  rows: AppRow[];
}) {
  if (filter.key === "assignee" || filter.key === "owner") {
    const person = rows.find((row) =>
      filter.key === "assignee"
        ? row.assigneeUserId === filter.value
        : row.ownerUserId === filter.value
    );
    const name =
      filter.key === "assignee" ? person?.assigneeName : person?.ownerName;

    return getAssistantSafePersonLabel(name, "Selected team member");
  }

  return (
    (filter.key === "package" ? APPLICATION_QUEUE_PACKAGE_OPTIONS : options).find(
      (option) =>
        applicationQueueFilterValueKey(option.value) ===
        applicationQueueFilterValueKey(filter.value)
    )?.label ?? "Selected value"
  );
}


function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function getRecordString(data: Record<string, unknown> | null | undefined, fieldName: string) {
  if (!data) {
    return "";
  }

  const value = data[fieldName];

  return typeof value === "string" ? value.trim() : "";
}

function getPublicAutosaveBusiness(application: ApplicationQueueRow) {
  return isRecord(application.publicSubmissionAutosaveData?.business)
    ? application.publicSubmissionAutosaveData.business
    : {};
}

function getInternalDraftBusiness(application: ApplicationQueueRow) {
  return isRecord(application.draftData?.business)
    ? application.draftData.business
    : {};
}

function formatDate(date: Date) {
  return formatOperationalTimestamp(new Date(date), {
    month: "short",
    day: "numeric"
  }, { includeZoneSuffix: false });
}

function humanizeKey(value: string) {
  return value
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\b\w/g, (character) => character.toUpperCase());
}

function getApplicationDisplayStatus(application: ApplicationQueueRow): ApplicationStatus {
  if (
    application.status === "draft" &&
    application.publicSubmissionSourceType === "evergreen_online_form" &&
    application.publicSubmissionStatus &&
    application.publicSubmissionStatus !== "submitted"
  ) {
    return "in_progress";
  }

  return isApplicationStatus(application.status) ? application.status : "pending";
}

function getSourceValue(application: ApplicationQueueRow) {
  return normalizeApplicationQueueSource({
    createdByCallerId: application.createdByCallerId,
    draftData: application.draftData,
    formSnapshot: application.publicSubmissionFormSnapshot,
    fromOpportunity: application.fromOpportunity,
    sourceType: application.publicSubmissionSourceType,
    hasIndividualPacketCompletionLink: application.hasIndividualPacketCompletionLink
  });
}

function formatSource(application: ApplicationQueueRow): Source {
  return APPLICATION_QUEUE_SOURCE_LABELS[getSourceValue(application)];
}

function getRuntimePackageKey(application: ApplicationQueueRow) {
  if (application.packetPackage && isRuntimePacketPackageKey(application.packetPackage)) {
    return application.packetPackage;
  }

  const snapshotPackage = getRecordString(
    application.publicSubmissionFormSnapshot,
    "packetPackage"
  );

  return snapshotPackage && isRuntimePacketPackageKey(snapshotPackage)
    ? snapshotPackage
    : null;
}

function formatPackage(application: ApplicationQueueRow) {
  const runtimePackageKey = getRuntimePackageKey(application);

  if (runtimePackageKey) {
    return getRuntimePackageDisplayName(runtimePackageKey, humanizeKey(runtimePackageKey));
  }

  if (application.productType === "payment_processing") {
    return "Application packet";
  }

  return "Packet not selected";
}

function formatCompactPackage(application: ApplicationQueueRow) {
  const runtimePackageKey = getRuntimePackageKey(application);

  if (runtimePackageKey === "pre_application") {
    return "PreApp";
  }

  if (runtimePackageKey === "fiserv") {
    return "Full Standard";
  }

  return formatPackage(application);
}

function formatFormName(application: ApplicationQueueRow) {
  return (
    getRecordString(application.publicSubmissionFormSnapshot, "formName") ||
    getRecordString(application.publicSubmissionFormSnapshot, "publicTitle") ||
    getRecordString(application.publicSubmissionFormSnapshot, "name") ||
    getRecordString(application.publicSubmissionFormSnapshot, "title") ||
    undefined
  );
}

function getApplicationName(application: ApplicationQueueRow) {
  const draftBusiness = getInternalDraftBusiness(application);
  const draftName =
    getRecordString(draftBusiness, "dba") ||
    getRecordString(draftBusiness, "legalName");
  const publicBusiness = getPublicAutosaveBusiness(application);
  const publicName =
    getRecordString(publicBusiness, "dba") ||
    getRecordString(publicBusiness, "legalName");
  const email = application.email;

  return (
    (application.merchantDisplayName?.trim() || null) ??
    application.merchantDbaName ??
    application.merchantLegalName ??
    (draftName || null) ??
    (publicName || null) ??
    email ??
    formatFormName(application) ??
    null
  );
}

function getProductLabel(product: ProductKey | null) {
  return product ? PRODUCTS[product].name : "Payment Processing";
}

function formatPartner(application: ApplicationQueueRow) {
  return application.processorTarget
    ? humanizeKey(application.processorTarget)
    : "Two of Swords";
}

function formatSourceDescriptor(application: ApplicationQueueRow) {
  const source = formatSource(application);
  const formName = formatFormName(application);
  const email = application.email;

  if (source === "Reusable online form") {
    return formName || null;
  }

  if (source === "Individual packet") {
    return email;
  }

  return null;
}

function formatSourceSummary(application: ApplicationQueueRow) {
  const source = formatSource(application);
  const descriptor = formatSourceDescriptor(application);

  return descriptor ? `${source} · ${descriptor}` : source;
}

function formatPackageSourceTitle(application: ApplicationQueueRow) {
  return `${formatPackage(application)} / ${formatSource(application)}`;
}

function getOwnerFields(application: ApplicationQueueRow) {
  const ownerName = application.ownerUserName?.trim() || null;
  const ownerEmail = application.ownerUserEmail?.trim() || null;

  return {
    ownerUserId: application.ownerUserId,
    ownerName,
    ownerEmail,
    owner: ownerName ?? ownerEmail ?? (application.ownerUserId ? "Owner unavailable" : "Unassigned")
  };
}

function getAssigneeFields(application: ApplicationQueueRow) {
  const assigneeName = application.assigneeUserName?.trim() || null;
  const assigneeEmail = application.assigneeUserEmail?.trim() || null;
  const assignee = assigneeName ?? assigneeEmail ?? (application.assigneeUserId ? "Assignee unavailable" : "Unassigned");

  return {
    assigneeUserId: application.assigneeUserId,
    assigneeName: assignee,
    assigneeEmail
  };
}

function getDocumentSummary(application: ApplicationQueueRow): AppRow["doc"] {
  const requestedCount = Math.max(0, Number(application.requestedDocumentCount ?? 0));
  const receivedCount = Math.max(0, Number(application.uploadedDocumentCount ?? 0));
  const cappedReceivedCount =
    requestedCount > 0 ? Math.min(receivedCount, requestedCount) : receivedCount;

  return {
    kind: classifyApplicationDocuments({
      requestedCount,
      receivedCount: cappedReceivedCount
    }),
    label: `${cappedReceivedCount}/${requestedCount}`,
    receivedCount: cappedReceivedCount,
    requestedCount
  };
}

function getActivity(application: ApplicationQueueRow) {
  if (application.lastActivityAt) {
    return formatDate(application.lastActivityAt);
  }

  if (application.publicSubmissionSubmittedAt) {
    return `Submitted ${formatDate(application.publicSubmissionSubmittedAt)}`;
  }

  return `Created ${formatDate(application.createdAt)}`;
}

function toAppRow(
  application: ApplicationQueueRow,
  canPromoteApplications: boolean
): AppRow {
  const ownerFields = getOwnerFields(application);
  const assigneeFields = getAssigneeFields(application);
  const status = getApplicationDisplayStatus(application);

  const hasValidIndividualPacketLink =
    application.draftData?.fiservApplicationFieldContractVersion === 3 &&
    (status === "draft" || status === "in_progress") &&
    // Completion controls follow packet machinery, independently of origin.
    hasApplicationQueuePacketSource({
      sourceType: application.publicSubmissionSourceType,
      hasIndividualPacketCompletionLink: application.hasIndividualPacketCompletionLink
    }) &&
    Boolean(application.individualPacketCompletionPublicPath) &&
    application.individualPacketCompletionStatus === "active" &&
    !application.individualPacketCompletionRevokedAt &&
    (!application.individualPacketCompletionTokenExpiresAt ||
      new Date(application.individualPacketCompletionTokenExpiresAt).getTime() > Date.now());
  const product = getProductKeyForApplicationProductType(application.productType);
  const runtimePackageKey = getRuntimePackageKey(application);
  const documentSummary = getDocumentSummary(application);
  const promotionEligibility = getApplicationPromotionEligibility({
    isAdmin: canPromoteApplications,
    status,
    merchantId: application.merchantId,
    hasLegalName: application.promotionHasLegalName
  });

  return {
    id: application.id,
    merchantId: application.merchantId,
    merchantPath: application.merchantId ? `/merchants/${application.merchantId}` : null,
    dba: getApplicationName(application),
    email: application.email,
    displayEmail: application.displayEmail,
    product,
    status,
    statusChangedAt: new Date(
      getApplicationStatusDate({
        status,
        statusChangedAt: application.statusChangedAt,
        submittedAt: application.publicSubmissionSubmittedAt,
        publicSubmissionCreatedAt: application.publicSubmissionCreatedAt,
        createdAt: application.createdAt,
        updatedAt: application.updatedAt
      })
    ),
    packageLabel: formatCompactPackage(application),
    packageTitle: formatPackage(application),
    packageFilterValue: normalizeApplicationQueuePackage({
      runtimePackageKey,
      productType: application.productType
    }),
    signatureRequired: application.signatureRequired === true,
    signatureAccepted: application.signatureAccepted,
    source: formatSource(application),
    sourceSummary: formatSource(application),
    sourceSummaryTitle: formatSourceSummary(application),
    sourceFilterValue: getSourceValue(application),
    doc: documentSummary,
    documentFilterValue: documentSummary.kind,
    activity: getActivity(application),
    activityDate: formatDate(application.lastActivityAt ?? application.publicSubmissionSubmittedAt ?? application.createdAt),
    lastActivityAt: application.lastActivityAt,
    waitingOn: application.waitingOn,
    ...assigneeFields,
    ...ownerFields,
    copyLink: hasValidIndividualPacketLink && application.individualPacketCompletionPublicPath
        ? {
            kind: "publicPath",
            href: application.individualPacketCompletionPublicPath
          }
        : null,
    promoteDetails: {
      merchantName:
        application.promotionMerchantName ||
        getApplicationName(application) ||
        "Unnamed merchant",
      product: getProductLabel(product),
      packageSource: formatPackageSourceTitle(application),
      partner: formatPartner(application),
      reference: `APP-${application.id.slice(0, 8)}`
    },
    canPromoteApplications,
    promoteDisabledReason:
      promotionEligibility.state === "disabled"
        ? promotionEligibility.disabledReason
        : null,
    responsibilityCapabilities: application.responsibilityCapabilities
  };
}

function SourceCell({ app }: { app: AppRow }) {
  return (
    <span className="block max-w-[190px] truncate text-[12.5px] text-[#3B4A5C]" title={app.sourceSummaryTitle}>
      {app.sourceSummary}
    </span>
  );
}

function SignatureIndicator({ app }: { app: AppRow }) {
  return app.signatureRequired ? (
    <span
      role="img"
      title={app.signatureAccepted ? "Merchant signature accepted" : "Merchant signature outstanding"}
      aria-label={app.signatureAccepted ? "Merchant signature accepted" : "Merchant signature outstanding"}
      className="mt-0.5 inline-flex shrink-0"
    >
      <FileSignature className="size-3.5 text-[#0F766E]" strokeWidth={1.9} />
    </span>
  ) : null;
}

function useFeedback(duration = 1600) {
  const [done, setDone] = useState(false);

  useEffect(() => {
    if (!done) {
      return;
    }

    const timeout = setTimeout(() => setDone(false), duration);

    return () => clearTimeout(timeout);
  }, [done, duration]);

  return { done, trigger: () => setDone(true) };
}

async function writeCopyTextToClipboard(value: string) {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(value);
      return true;
    } catch {
      // Fall back to the selection-based copy path below.
    }
  }

  const textarea = document.createElement("textarea");
  textarea.value = value;
  textarea.setAttribute("readonly", "");
  textarea.style.position = "fixed";
  textarea.style.left = "0";
  textarea.style.top = "0";
  textarea.style.opacity = "0";
  textarea.style.pointerEvents = "none";
  document.body.append(textarea);
  textarea.focus();
  textarea.select();
  textarea.setSelectionRange(0, value.length);

  try {
    return document.execCommand("copy");
  } finally {
    textarea.remove();
  }
}

function CopyLinkButton({
  copyLink,
  full,
  size = "sm"
}: {
  copyLink: CopyLinkTarget;
  full?: boolean;
  size?: "sm" | "md";
}) {
  const { done, trigger } = useFeedback();
  const [pending, setPending] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!errorMessage) {
      return;
    }

    const timeout = setTimeout(() => setErrorMessage(null), 2400);

    return () => clearTimeout(timeout);
  }, [errorMessage]);

  return (
    <button
      type="button"
      disabled={pending}
      title={errorMessage ?? undefined}
      onClick={async (event) => {
        event.preventDefault();
        event.stopPropagation();
        setPending(true);
        setErrorMessage(null);

        try {
          const recordHref = new URL(copyLink.href, window.location.origin).toString();

          const copied = await writeCopyTextToClipboard(recordHref);

          if (!copied) {
            throw new Error("Clipboard access was blocked.");
          }

          trigger();
        } catch (error) {
          setErrorMessage(
            error instanceof Error && error.message
              ? error.message
              : "Copy failed. Try again."
          );
        } finally {
          setPending(false);
        }
      }}
      className={cn(
        "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]/40",
        errorMessage
          ? "text-[#B42318] hover:bg-[#FDECEC]"
          : "text-[#0F766E] hover:bg-[#EAF4F1]",
        size === "sm" ? "px-2.5 py-1.5 text-[12.5px]" : "px-3.5 py-2.5 text-[12.5px]",
        full && "w-full",
        pending && "cursor-wait opacity-80"
      )}
    >
      {errorMessage ? (
        <AlertCircle className="size-3.5" strokeWidth={2.2} />
      ) : done ? (
        <Check className="size-3.5" strokeWidth={2.4} />
      ) : (
        <Copy className="size-3.5" strokeWidth={2} />
      )}
      {pending
        ? "Copying"
        : errorMessage
          ? "Copy failed"
          : done
            ? "Copied"
            : "Copy merchant link"}
    </button>
  );
}

function QuickAction({
  copyLink,
  full,
  size = "sm"
}: {
  copyLink: CopyLinkTarget | null;
  full?: boolean;
  size?: "sm" | "md";
}) {
  if (!copyLink) {
    return null;
  }

  return <CopyLinkButton copyLink={copyLink} full={full} size={size} />;
}

type MenuItem = {
  key: string;
  label: string;
  icon: LucideIcon;
  trailingIcon?: LucideIcon;
  variant?: "default" | "destructive";
  href?: string;
  onSelect?: (returnFocusElement: HTMLButtonElement | null) => void;
};
type MenuPosition = { left: number; top: number };

const OVERFLOW_MENU_WIDTH = 200;
const OVERFLOW_MENU_OFFSET = 4;
const OVERFLOW_MENU_VIEWPORT_GUTTER = 12;

function overflowGroups({
  app,
  canArchiveApplications,
  onArchive,
  onPromote
}: {
  app: AppRow;
  canArchiveApplications: boolean;
  onArchive: (app: AppRow, returnFocusElement: HTMLButtonElement | null) => void;
  onPromote: (app: AppRow) => void;
}): MenuItem[][] {
  const normalActions: MenuItem[] = [];
  const groups: MenuItem[][] = [];

  normalActions.push({
    key: "manage-documents",
    label: "Manage Documents",
    icon: FileText,
    href: `/documents/${app.id}`
  });

  if (app.merchantPath) {
    normalActions.push({
      key: "open-merchant",
      label: "Open Merchant",
      icon: Store,
      trailingIcon: ArrowUpRight,
      href: app.merchantPath
    });
  }

  groups.push(normalActions);

  if (
    app.canPromoteApplications &&
    !app.merchantPath &&
    !app.promoteDisabledReason
  ) {
    groups.push([
      {
        key: "promote-to-merchant",
        label: "Promote to Merchant",
        icon: Store,
        onSelect: () => onPromote(app)
      }
    ]);
  }

  if (canArchiveApplications) {
    groups.push([
      {
        key: "archive",
        label: "Archive",
        icon: Archive,
        variant: "destructive",
        onSelect: (returnFocusElement: HTMLButtonElement | null) =>
          onArchive(app, returnFocusElement)
      }
    ]);
  }

  return groups;
}

function OverflowMenu({
  app,
  canArchiveApplications,
  onArchive,
  onPromote,
  align = "right"
}: {
  app: AppRow;
  canArchiveApplications: boolean;
  onArchive: (app: AppRow, returnFocusElement: HTMLButtonElement | null) => void;
  onPromote: (app: AppRow) => void;
  align?: "left" | "right";
}) {
  const [open, setOpen] = useState(false);
  const [menuPosition, setMenuPosition] = useState<MenuPosition | null>(null);
  const menuId = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const hasFocusedMenuRef = useRef(false);

  const groups = overflowGroups({
    app,
    canArchiveApplications,
    onArchive,
    onPromote
  });

  const closeMenu = useCallback((returnFocus = false) => {
    setOpen(false);

    if (returnFocus) {
      requestAnimationFrame(() => triggerRef.current?.focus());
    }
  }, []);

  const closeMenuForTabTraversal = useCallback((reverse: boolean) => {
    const trigger = triggerRef.current;
    const menu = menuRef.current;

    if (!trigger) {
      closeMenu();
      return;
    }

    const focusTarget = getApplicationMenuTabTarget(trigger, menu, reverse);

    closeMenu();
    requestAnimationFrame(() => {
      if (focusTarget?.isConnected) {
        focusTarget.focus();
      } else {
        triggerRef.current?.focus();
      }
    });
  }, [closeMenu]);

  const updateMenuPosition = useCallback(() => {
    const trigger = triggerRef.current;

    if (!trigger) {
      return;
    }

    const triggerRect = trigger.getBoundingClientRect();
    const menuHeight = menuRef.current?.offsetHeight ?? 0;
    const maxLeft = Math.max(
      OVERFLOW_MENU_VIEWPORT_GUTTER,
      window.innerWidth - OVERFLOW_MENU_WIDTH - OVERFLOW_MENU_VIEWPORT_GUTTER
    );
    const preferredLeft =
      align === "right"
        ? triggerRect.right - OVERFLOW_MENU_WIDTH
        : triggerRect.left;
    const left = Math.min(
      Math.max(preferredLeft, OVERFLOW_MENU_VIEWPORT_GUTTER),
      maxLeft
    );
    let top = triggerRect.bottom + OVERFLOW_MENU_OFFSET;

    if (
      menuHeight > 0 &&
      top + menuHeight > window.innerHeight - OVERFLOW_MENU_VIEWPORT_GUTTER
    ) {
      top = Math.max(
        OVERFLOW_MENU_VIEWPORT_GUTTER,
        triggerRect.top - menuHeight - OVERFLOW_MENU_OFFSET
      );
    }

    setMenuPosition((currentPosition) =>
      currentPosition?.left === left && currentPosition.top === top
        ? currentPosition
        : { left, top }
    );
  }, [align]);

  useEffect(() => {
    if (!open) {
      hasFocusedMenuRef.current = false;
      return;
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        closeMenu(true);
      }
    };

    document.addEventListener("keydown", onKeyDown);

    return () => {
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [closeMenu, open]);

  useLayoutEffect(() => {
    if (!open) {
      setMenuPosition(null);
      return;
    }

    updateMenuPosition();
  }, [open, updateMenuPosition]);

  useLayoutEffect(() => {
    if (open && menuRef.current) {
      updateMenuPosition();
    }
  });

  useEffect(() => {
    if (!open || !menuPosition || hasFocusedMenuRef.current) {
      return;
    }

    const frame = requestAnimationFrame(() => {
      const firstMenuItem = menuRef.current?.querySelector<HTMLElement>(
        '[role="menuitem"]:not([disabled])'
      );

      firstMenuItem?.focus();
      hasFocusedMenuRef.current = true;
    });

    return () => cancelAnimationFrame(frame);
  }, [menuPosition, open]);

  useEffect(() => {
    if (!open) {
      return;
    }

    window.addEventListener("resize", updateMenuPosition);
    window.addEventListener("scroll", updateMenuPosition, true);

    return () => {
      window.removeEventListener("resize", updateMenuPosition);
      window.removeEventListener("scroll", updateMenuPosition, true);
    };
  }, [open, updateMenuPosition]);

  const onMenuKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Tab") {
      event.preventDefault();
      event.stopPropagation();
      closeMenuForTabTraversal(event.shiftKey);
      return;
    }

    const menuItems = Array.from(
      menuRef.current?.querySelectorAll<HTMLElement>(
        '[role="menuitem"]:not([disabled])'
      ) ?? []
    );

    if (menuItems.length === 0) {
      return;
    }

    const currentIndex = menuItems.indexOf(document.activeElement as HTMLElement);
    let nextIndex: number | null = null;

    switch (event.key) {
      case "ArrowDown":
        nextIndex = currentIndex < 0 ? 0 : (currentIndex + 1) % menuItems.length;
        break;
      case "ArrowUp":
        nextIndex = currentIndex <= 0 ? menuItems.length - 1 : currentIndex - 1;
        break;
      case "Home":
        nextIndex = 0;
        break;
      case "End":
        nextIndex = menuItems.length - 1;
        break;
      default:
        return;
    }

    event.preventDefault();
    event.stopPropagation();
    menuItems[nextIndex].focus();
  };

  return (
    <div className="relative" onClick={(event) => event.stopPropagation()}>
      <button
        ref={triggerRef}
        type="button"
        onClick={(event) => {
          event.preventDefault();
          event.stopPropagation();
          setOpen((currentOpen) => !currentOpen);
        }}
        aria-label={`More actions for ${app.dba ?? app.email ?? "unnamed merchant"}`}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        className={cn(
          "inline-flex size-7 items-center justify-center rounded-lg text-[#94A3B8] transition-colors hover:bg-[#EEF2F6] hover:text-[#536170] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]/40",
          open && "bg-[#EEF2F6] text-[#536170]"
        )}
      >
        <MoreHorizontal className="size-4" strokeWidth={2} />
      </button>
      {open && menuPosition && typeof document !== "undefined" ? createPortal(
        <>
          <div
            className="fixed inset-0 z-40"
            onMouseDown={(event) => {
              event.preventDefault();
              event.stopPropagation();
            }}
            onClick={(event) => {
              event.preventDefault();
              event.stopPropagation();
              closeMenu();
            }}
            aria-hidden
          />
          <div
            id={menuId}
            ref={menuRef}
            role="menu"
            aria-label={`Actions for ${app.dba ?? app.email ?? "unnamed merchant"}`}
            onClick={(event) => event.stopPropagation()}
            onMouseDown={(event) => event.stopPropagation()}
            onKeyDown={onMenuKeyDown}
            className="fixed z-50 w-[200px] max-h-[calc(100vh-24px)] overflow-y-auto rounded-xl border border-[#E5EAF0] bg-white p-1 shadow-[0_8px_32px_rgba(23,32,51,0.12)]"
            style={{ left: menuPosition.left, top: menuPosition.top }}
          >
            {groups.map((group, groupIndex) => (
              <div
                key={groupIndex}
                className={cn(
                  groupIndex > 0 && "mt-1.5 border-t border-[#F1F4F7] pt-1.5"
                )}
              >
                {group.map((item) => {
                  const className = cn(
                    "group/item flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-[12.5px] font-medium text-[#0F766E] transition-colors hover:bg-[#EAF4F1] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]/40",
                    item.variant === "destructive" &&
                      "text-[#B42318] hover:bg-[#FDECEC] hover:text-[#B42318]"
                  );
                  const icon = (
                    <item.icon className="size-4 shrink-0" strokeWidth={1.9} />
                  );
                  const trailingIcon = item.trailingIcon ? (
                    <item.trailingIcon
                      className="ml-auto size-3.5 shrink-0"
                      strokeWidth={2}
                    />
                  ) : null;

                  return item.href ? (
                    <Link
                      key={item.key}
                      role="menuitem"
                      href={item.href}
                      onClick={(event) => {
                        event.stopPropagation();
                        closeMenu();
                      }}
                      className={className}
                    >
                      {icon}
                      <span>{item.label}</span>
                      {trailingIcon}
                    </Link>
                  ) : (
                    <button
                      key={item.key}
                      type="button"
                      role="menuitem"
                      onClick={(event) => {
                        event.preventDefault();
                        event.stopPropagation();
                        item.onSelect?.(triggerRef.current);
                        closeMenu();
                      }}
                      className={className}
                    >
                      {icon}
                      <span>{item.label}</span>
                      {trailingIcon}
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
        </>,
        document.body
      ) : null}
    </div>
  );
}

function AppsTable({
  apps,
  eligibleAssignees,
  canArchiveApplications,
  onArchive,
  onPromote
}: {
  apps: AppRow[];
  eligibleAssignees: EligibleApplicationAssigneeOption[];
  canArchiveApplications: boolean;
  onArchive: (app: AppRow, returnFocusElement: HTMLButtonElement | null) => void;
  onPromote: (app: AppRow) => void;
}) {
  const router = useRouter();
  const inspection = useInspectionPresentation();

  return (
    <div className="min-w-0 overflow-x-auto">
      <table className={listTableClass}>
        <thead className="sticky top-0 z-10 bg-white">
          <tr className={listTableHeadingClass}>
            <th scope="col" className="pb-2.5 pl-4 pr-2 pt-4 font-medium">Merchant</th>
            <th scope="col" className="w-8 px-1 pb-2.5 pt-4"><span className="sr-only">Signature</span></th>
            <th scope="col" className="px-3 pb-2.5 pt-4 font-medium">Status</th>
            <th scope="col" className="px-3 pb-2.5 pt-4 font-medium">Waiting on</th>
            <th scope="col" className="px-3 pb-2.5 pt-4 font-medium">Assignee</th>
            <th scope="col" className="px-3 pb-2.5 pt-4 font-medium">Source</th>
            <th scope="col" className="whitespace-nowrap px-3 pb-2.5 pt-4 font-medium">Last activity</th>
            <th scope="col" aria-label="Actions" className="px-3 pb-2.5 pt-4 font-medium">
            </th>
          </tr>
        </thead>
        <tbody>
          {apps.map((app) => {
            const merchantName = app.dba ?? "Unnamed merchant";
            const href = inspection?.applicationPath(app.id) ?? `/applications/${app.id}`;
            const openApplication = () => router.push(href);
            const openApplicationCell = (event: ReactMouseEvent) => {
              event.stopPropagation();
              openApplication();
            };

            return (
              <tr
                key={app.id}
                onClick={openApplication}
                className={listTableRowClass}
              >
                <td className="py-3.5 pl-4 pr-2" onClick={openApplicationCell}>
                  <div className="flex min-w-[150px] max-w-[220px] items-start gap-1.5">
                    <Link
                      href={href}
                      onClick={(event) => event.stopPropagation()}
                      aria-label={`Open application for ${merchantName}`}
                      className="group/link min-w-0 rounded-[8px] outline-none transition-colors focus-visible:ring-2 focus-visible:ring-[#0F766E]/25"
                    >
                      <TruncatedTextTooltip
                        className={cn(
                          "text-[13px] font-medium tracking-[-0.01em] transition-colors group-hover/link:text-[#0F766E] group-hover/row:underline underline-offset-2",
                          app.dba ? "text-[#172033]" : "italic text-[#7A8696]"
                        )}
                        content={merchantName}
                      >
                        {merchantName}
                      </TruncatedTextTooltip>
                      <TruncatedTextTooltip
                        className="text-[11.5px] text-[#94A3B8]"
                        content={app.displayEmail}
                      >
                        {app.displayEmail}
                      </TruncatedTextTooltip>
                    </Link>
                  </div>
                </td>
                <td className="w-8 px-1 py-3.5 text-center" onClick={openApplicationCell}>
                  <SignatureIndicator app={app} />
                </td>
                <td data-edit-cell className="h-px p-0">
                  {inspection ? <ApplicationStatusBadge status={app.status} /> : <ApplicationStatusControl cell
                    applicationId={app.id}
                    value={app.status}
                    statusChangedAt={app.statusChangedAt}
                  />}
                </td>
                <td data-edit-cell={app.responsibilityCapabilities.canUpdateWaitingOn || undefined} className={app.responsibilityCapabilities.canUpdateWaitingOn ? "h-px p-0" : "px-3 py-3.5"}>
                  <ApplicationWaitingOnControl cell
                    applicationId={app.id}
                    value={app.waitingOn}
                    editable={!inspection && app.responsibilityCapabilities.canUpdateWaitingOn}
                  />
                </td>
                <td data-edit-cell={app.responsibilityCapabilities.canReassignAssignee || undefined} className={app.responsibilityCapabilities.canReassignAssignee ? "h-px max-w-[220px] p-0" : "max-w-[220px] px-3 py-3.5"}>
                  <ApplicationAssigneeControl cell
                    applicationId={app.id}
                    assignee={{
                      userId: app.assigneeUserId,
                      name: app.assigneeName,
                      email: app.assigneeEmail ?? app.assigneeName
                    }}
                    options={eligibleAssignees}
                    editable={!inspection && app.responsibilityCapabilities.canReassignAssignee}
                  />
                </td>
                <td className="min-w-[190px] px-3 py-3.5" onClick={openApplicationCell}>
                  <SourceCell app={app} />
                </td>
                <td className="px-3 py-3.5" onClick={openApplicationCell}>
                  <span title={app.activity} className="whitespace-nowrap text-[12.5px] text-[#7A8696]">
                    <span aria-hidden="true">{app.activityDate}</span>
                    <span className="sr-only">{app.activity}</span>
                  </span>
                </td>
                <td
                  className="px-3 py-3.5"
                  onClick={(event) => event.stopPropagation()}
                >
                  <div className="flex items-center justify-end gap-1.5">
                    {!inspection && <QuickAction copyLink={app.copyLink} />}
                    {!inspection && <OverflowMenu
                      app={app}
                      canArchiveApplications={canArchiveApplications}
                      onArchive={onArchive}
                      onPromote={onPromote}
                    />}
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function EmptyState() {
  return <ListState kind="empty" title="No Applications yet" description="When you create a packet or a merchant submits an online form, it lands here for triage." action={
    <div className="flex flex-wrap justify-center gap-2">
      <NewApplicationButton className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F766E] px-3 py-1.5 text-[12.5px] font-semibold text-white shadow-[0_1px_2px_rgba(15,118,110,0.25)]"><Plus className="size-4" strokeWidth={2.4} />Create your first Application</NewApplicationButton>
      <CanonicalOnlineFormCreate empty className={listStateActionClass}><Globe className="size-3.5" />Create online form</CanonicalOnlineFormCreate>
    </div>
  } />;
}
function NoResults({ onClear }: { onClear: () => void }) {
  return <ListState kind="filtered" title="No Applications match these filters" description="Try removing a filter or a quick filter to widen the queue." action={<button type="button" onClick={onClear} className={listStateActionClass}>Clear all filters</button>} />;
}

export function ApplicationsOperationalQueue({
  applications,
  eligibleAssignees,
  canArchiveApplications,
  organizationId,
  currentUserId,
  currentUserRole,
  today: initialToday,
  loadError = false,
  loading = false,
}: {
  applications: ApplicationQueueRow[];
  today: string;
  loadError?: boolean;
  loading?: boolean;
  eligibleAssignees: EligibleApplicationAssigneeOption[];
  canArchiveApplications: boolean;
  organizationId: string;
  currentUserId: string;
  currentUserRole: ApplicationQueueRole;
}) {
  const inspection = useInspectionPresentation();
  const [today, setToday] = useState(initialToday);
  const { showToast } = useAppToast();
  const [obsoleteSourceNoticeKey, setObsoleteSourceNoticeKey] = useState<string | null>(null);
  const router = useRouter();
  const queueRef = useRef<HTMLElement | null>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const [promotingApp, setPromotingApp] = useState<AppRow | null>(null);
  const [promotionError, setPromotionError] = useState<string | null>(null);
  const [promotionFieldErrors, setPromotionFieldErrors] =
    useState<ApplicationPromotionFieldErrors>({});
  const [isPromoting, startPromotionTransition] = useTransition();
  const [archiveTarget, setArchiveTarget] = useState<ArchiveTarget | null>(null);
  const [archiveError, setArchiveError] = useState<string | null>(null);
  const [archiveNotice, setArchiveNotice] = useState<string | null>(null);
  const [archivedApplicationIds, setArchivedApplicationIds] = useState<
    ReadonlySet<string>
  >(() => new Set());
  const archiveReturnFocusRef = useRef<HTMLButtonElement | null>(null);
  const archiveFocusPendingRef = useRef(false);
  const [isArchiving, startArchiveTransition] = useTransition();
  const [filterState, setFilterState] = useState<ApplicationQueueFilterState>(() =>
    getDefaultApplicationQueueFilterState(currentUserRole)
  );
  const filterStorageKey = (inspection ? `${inspection.scopeKey}:` : "") + applicationQueueFilterStorageKey(
    organizationId,
    currentUserId,
    currentUserRole
  );
  const [restoredFilterKey, setRestoredFilterKey] = useState<string | null>(null);

  useLayoutEffect(() => {
    if (archiveTarget || !archiveFocusPendingRef.current) return;
    archiveFocusPendingRef.current = false;
    const trigger = archiveReturnFocusRef.current;
    archiveReturnFocusRef.current = null;
    // Wait for the dialog/row removal to commit before restoring focus.
    (trigger?.isConnected ? trigger : queueRef.current)?.focus({ preventScroll: true });
  }, [archiveTarget]);

  useLayoutEffect(() => {
    if (loading) return;
    let stored: string | null = null;
    try {
      stored = sessionStorage.getItem(filterStorageKey);
    } catch {
      // Storage can be unavailable; filtering still works for this mount.
    }
    const restored = restoreApplicationQueueFilters(stored, currentUserRole);
    setFilterState(restored.state);
    setObsoleteSourceNoticeKey(restored.removedObsoleteSource ? filterStorageKey : null);
    setRestoredFilterKey(filterStorageKey);
  }, [filterStorageKey, currentUserRole, loading]);

  useEffect(() => {
    if (loading || obsoleteSourceNoticeKey !== filterStorageKey) return;
    // Let the shared toast provider finish its route-entry reset first.
    const timer = window.setTimeout(() => {
      showToast({
        id: "application-source-filter-removed",
        title: "Source filter updated",
        description: "The retired Manual/internal filter was removed. Your other filters are unchanged."
      });
      setObsoleteSourceNoticeKey(null);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [filterStorageKey, obsoleteSourceNoticeKey, loading, showToast]);

  useEffect(() => {
    // The Suspense fallback shares this presentation but must not overwrite the
    // mounted list's retained selections while fresh data is arriving.
    if (loading || restoredFilterKey !== filterStorageKey) return;
    try {
      sessionStorage.setItem(filterStorageKey, JSON.stringify(filterState));
    } catch {
      // Retention is best-effort when the browser disables storage.
    }
  }, [filterState, filterStorageKey, restoredFilterKey, loading]);

  useEffect(() => setToday(initialToday), [initialToday]);

  // Inspection owns its request/visibility lifecycle. An entry refresh here
  // would clear its payload and remount this queue, scheduling another refresh.
  // Fresh internal server props must not resubscribe either.
  const isInspection = inspection !== null;
  useEffect(() => loading || isInspection ? undefined : subscribeToApplicationQueueReturns(() => {
    setToday(operationalDayKey(new Date()));
    const active = document.activeElement;
    returnFocusRef.current =
      active instanceof HTMLElement && queueRef.current?.contains(active) ? active : null;
    router.refresh();
  }, window, document), [router, loading, isInspection]);

  useLayoutEffect(() => {
    const previous = returnFocusRef.current;
    returnFocusRef.current = null;
    if (previous && !previous.isConnected && document.activeElement === document.body) {
      queueRef.current?.focus({ preventScroll: true });
    }
  }, [applications]);

  const source = useMemo(
    () =>
      applications
        .filter((application) => !archivedApplicationIds.has(application.id))
        .map((application) =>
          toAppRow(application, currentUserRole === "admin")
        ),
    [applications, archivedApplicationIds, currentUserRole]
  );

  const filterOptions = useMemo(() => {
    const assignees = deriveApplicationQueuePersonOptions(source, "assignee");
    const owners = deriveApplicationQueuePersonOptions(source, "owner");

    return getApplicationQueueFilterOptions({ rows: source, assignees, owners });
  }, [source]);

  const filtered = useMemo(
    () => filterApplicationQueueRows(source, filterState, currentUserId).filter((row) => isInListDateRange(row.lastActivityAt, filterState.date ?? DEFAULT_LIST_DATE_RANGE, today)),
    [currentUserId, filterState, source, today]
  );
  const isEmptyAccount = source.length === 0;
  const pageContext = useMemo(() => {
    const cappedRows = capAssistantPageContextItems(
      filtered,
      ASSISTANT_VISIBLE_RECORD_LIMIT
    );
    const activeFilters = [
      { label: "Last activity", value: listDateLabel(filterState.date ?? DEFAULT_LIST_DATE_RANGE) },
      ...(filterState.quick
        ? [
            {
              label: "Quick filter",
              value: APPLICATION_QUEUE_QUICK_FILTER_LABELS[filterState.quick]
            }
          ]
        : []),
      ...filterState.advanced.map((filter) => ({
        label: APPLICATION_QUEUE_FILTER_LABELS[filter.key],
        value: getAssistantSafeFilterValue({
          filter,
          options: filterOptions[filter.key],
          rows: source
        })
      }))
    ];

    return createAssistantPageContextSnapshot({
      route: "/applications",
      routePattern: "/applications",
      pageType: "applications_list",
      pageTitle: "Applications",
      workspace: "applications",
      sections: [
        {
          label: "Applications queue",
          summary: loading ? "Loading Applications" : loadError ? "Applications could not be loaded" : `${filtered.length} of ${source.length} visible applications match the active queue filters`
        }
      ],
      visibleRecords: cappedRows.items.map((application) => {
        const productName = application.product
          ? PRODUCTS[application.product].name
          : undefined;
        const documentSummary = `${application.doc.receivedCount}/${application.doc.requestedCount} received`;
        const assigneeLabel = getAssistantSafePersonLabel(
          application.assigneeName,
          "Assignee assigned"
        );
        const merchantLabel = getAssistantSafePersonLabel(
          application.dba,
          "Not promoted to Merchant yet"
        );

        return {
          type: "application",
          id: application.id,
          title: merchantLabel,
          subtitle: application.activity,
          status: APPLICATION_STATUS_LABELS[application.status],
          package: application.packageLabel,
          source: application.source,
          product: productName,
          lastActivity: application.activity
            ? { text: application.activity }
            : undefined,
          visibleFields: compactAssistantVisibleFields([
            assistantVisibleField(
              "Merchant",
              merchantLabel,
              "merchant"
            ),
            assistantVisibleField(
              "Status",
              APPLICATION_STATUS_LABELS[application.status],
              "status"
            ),
            assistantVisibleField(
              "Waiting On",
              getAssistantWaitingOnLabel(application.waitingOn),
              "text"
            ),
            assistantVisibleField("Assignee", assigneeLabel, "text"),
            assistantVisibleField("Source", application.source, "source"),
            assistantVisibleField("Product", productName, "product"),
            assistantVisibleField("Documents", documentSummary, "count"),
            assistantVisibleField("Last activity", application.activity, "activity")
          ]),
          href: `/applications/${application.id}`,
          counts: {
            requestedDocuments: application.doc.requestedCount,
            receivedDocuments: application.doc.receivedCount
          },
          actions: [
            {
              label: "Open application",
              kind: "open",
              href: `/applications/${application.id}`
            },
            ...(application.merchantPath
              ? [
                  {
                    label: "Open merchant",
                    kind: "open",
                    href: application.merchantPath
                  }
                ]
              : []),
            ...(application.copyLink
              ? [
                  {
                    label:
                      "Copy completion link",
                    kind: "copy_link",
                    href:
                      application.copyLink.kind === "publicPath"
                        ? application.copyLink.href
                        : undefined
                  }
                ]
              : []),
            ...(application.canPromoteApplications && !application.merchantId
              ? [
                  {
                    label: "Promote to Merchant",
                    kind: "promote",
                    disabled: Boolean(application.promoteDisabledReason),
                    disabledReason:
                      application.promoteDisabledReason ?? undefined
                  }
                ]
              : []),
            {
              label: "Reassign Assignee",
              kind: "modify_responsibility",
              disabled:
                !application.responsibilityCapabilities.canReassignAssignee,
              disabledReason: application.responsibilityCapabilities
                .canReassignAssignee
                ? undefined
                : "Only an Admin can reassign an Application"
            },
            {
              label: "Update Waiting On",
              kind: "modify_responsibility",
              disabled:
                !application.responsibilityCapabilities.canUpdateWaitingOn,
              disabledReason: application.responsibilityCapabilities
                .canUpdateWaitingOn
                ? undefined
                : "Only an Admin, durable Owner, or current Assignee can update Waiting On"
            }
          ]
        };
      }),
      filters: activeFilters,
      links: [
        {
          label: "Applications",
          href: "/applications",
          kind: "internal"
        }
      ],
      actions: [
        {
          label: "New application",
          kind: "create_application"
        }
      ],
      emptyState: loading ? undefined : loadError ? { title: "We couldn’t load Applications", actionLabel: "Try again" } : isEmptyAccount
        ? {
            title: "No applications yet",
            actionLabel: "New application"
          }
        : filtered.length === 0
          ? {
              title: "No applications match these filters",
              body: "Clear or change the active Applications queue filters."
            }
        : undefined,
      limits: {
        visibleRecordsLimit: ASSISTANT_VISIBLE_RECORD_LIMIT,
        visibleRecordsTotal: cappedRows.total,
        truncated: cappedRows.truncated
      }
    });
  }, [filterOptions, filterState, filtered, isEmptyAccount, source, loadError, loading]);

  useAssistantPageContextRegistration(inspection ? null : pageContext);

  const focusFilters = () => {
    requestAnimationFrame(() =>
      queueRef.current?.querySelector<HTMLButtonElement>('button[aria-label^="Filters"]')?.focus()
    );
  };
  const clearFilters = () => {
    setFilterState(clearApplicationQueueFilters(currentUserRole));
    focusFilters();
  };
  const clearAdvancedFilters = () => {
    setFilterState((current) => ({ ...current, advanced: [] }));
    focusFilters();
  };

  const closePromotionModal = () => {
    if (isPromoting) {
      return;
    }

    setPromotionError(null);
    setPromotionFieldErrors({});
    setPromotingApp(null);
  };
  const openPromotionModal = (app: AppRow) => {
    setPromotionError(null);
    setPromotionFieldErrors({});
    setPromotingApp(app);
  };
  const confirmPromotion = (economicsInput: ApplicationPromotionEconomicsInput) => {
    if (!promotingApp || promotingApp.promoteDisabledReason) {
      return;
    }

    startPromotionTransition(async () => {
      const result = await promoteApplicationToMerchantAction({
        applicationId: promotingApp.id,
        ...economicsInput
      });

      if (result.errorCode) {
        setPromotionError(result.error);
        setPromotionFieldErrors(result.fieldErrors);
        return;
      }

      setPromotionError(null);
      setPromotionFieldErrors({});
      setPromotingApp(null);
      if (result.merchantPath) {
        router.push(result.merchantPath);
      }
    });
  };
  const returnArchiveFocus = () => {
    archiveFocusPendingRef.current = true;
  };
  const closeArchiveModal = () => {
    if (isArchiving) {
      return;
    }

    setArchiveError(null);
    setArchiveTarget(null);
    returnArchiveFocus();
  };
  const openArchiveModal = (
    app: AppRow,
    returnFocusElement: HTMLButtonElement | null
  ) => {
    archiveReturnFocusRef.current = returnFocusElement;
    setArchiveNotice(null);
    setArchiveError(null);
    setArchiveTarget({
      id: app.id,
      label: app.dba ?? app.email ?? `APP-${app.id.slice(0, 8)}`
    });
  };
  const confirmArchive = () => {
    if (!archiveTarget) {
      return;
    }

    startArchiveTransition(async () => {
      const result = await archiveApplicationAction({
        applicationId: archiveTarget.id
      });

      if (result.error) {
        setArchiveError(result.error);
        return;
      }

      setArchiveError(null);
      setArchiveTarget(null);
      if (result.application?.id) {
        setArchivedApplicationIds((current) => {
          const next = new Set(current);
          next.add(result.application!.id);
          return next;
        });
      }
      setArchiveNotice(
        result.application?.changed
          ? "Application archived."
          : "Application was already archived."
      );
      // The archived row is leaving the queue; return to its stable list region.
      archiveReturnFocusRef.current = null;
      returnArchiveFocus();
      if (inspection) inspection.refresh(); else router.refresh();
    });
  };

  return (
    <main
      ref={queueRef}
      tabIndex={-1}
      aria-label="Applications"
      className="flex min-h-full min-w-0 flex-col bg-white"
    >
      <div
        className="flex w-full min-w-0 flex-1 flex-col"
      >
        <ListPageHeader title="Applications" helper={inspection ? "Inspect authorized Applications and their current status." : "Create, complete, and manage merchant applications from draft through submission."} visible={filtered.length} total={loading || loadError || isEmptyAccount ? undefined : source.length} action={inspection ? undefined : <NewApplicationButton />} />

        {archiveNotice ? (
          <div
            role="status"
            className="mt-4 rounded-[10px] border border-[#CDE5E1] bg-[#EAF6F4] px-3.5 py-2.5 text-[13px] font-medium text-[#0F766E]"
          >
            {archiveNotice}
          </div>
        ) : null}

        <ApplicationQueueFilterControls
          state={filterState} options={filterOptions} today={today} currentUserId={currentUserId}
          onQuick={(quick) => setFilterState((current) => ({ ...current, quick }))}
          onDate={(date) => setFilterState((current) => ({ ...current, date }))}
          onAdd={(filter) => setFilterState((current) => addApplicationQueueFilter(current, filter))}
          onReplace={(index, value) => setFilterState((current) => replaceApplicationQueueFilter(current, index, value))}
          onRemove={(index) => setFilterState((current) => removeApplicationQueueFilter(current, index))}
          onClear={clearAdvancedFilters}
        />
        <div className="min-h-0 min-w-0 flex-1 overflow-auto">
          {loading ? <ListLoadingState label="Loading Applications…" /> : loadError ? <ListState kind="error" title="We couldn’t load Applications" description="Something went wrong reaching the queue. Your filters are preserved — try again." action={<ListRetryButton onRetry={() => inspection ? inspection.refresh() : router.refresh()} />} /> : isEmptyAccount ? inspection ? <ListState kind="empty" title="No Applications yet" description="Authorized API-created Applications will appear here." /> : <EmptyState /> : filtered.length === 0 ? <NoResults onClear={clearFilters} /> : <AppsTable apps={filtered} eligibleAssignees={eligibleAssignees} canArchiveApplications={canArchiveApplications} onArchive={openArchiveModal} onPromote={openPromotionModal} />}
        </div>
      </div>
      {promotingApp ? (
        <PromoteToMerchantModal
          open
          details={promotingApp.promoteDetails}
          pending={isPromoting}
          error={promotionError}
          fieldErrors={promotionFieldErrors}
          disabledReason={promotingApp.promoteDisabledReason}
          onInputChange={() => {
            setPromotionError(null);
            setPromotionFieldErrors({});
          }}
          onConfirm={confirmPromotion}
          onClose={closePromotionModal}
        />
      ) : null}
      {archiveTarget ? (
        <ArchiveApplicationModal
          open
          pending={isArchiving}
          error={archiveError}
          onConfirm={confirmArchive}
          onClose={closeArchiveModal}
        />
      ) : null}
    </main>
  );
}
