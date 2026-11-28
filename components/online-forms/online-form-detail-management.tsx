"use client";

import {
  CanonicalFormNamingEditor,
  CanonicalFormNamingButton,
  FormPublishedPayoff,
  useCanonicalFormNaming,
  namingFont,
} from "./canonical-form-naming";
import pricingStyles from "@/components/applications/application-level2.module.css";
import { ApplicationPricingSection } from "@/components/applications/application-pricing-section";
import { DEFAULT_FISERV_SETUP } from "@/modules/applications/fiserv-setup";
import type { ReactNode } from "react";

import { formatOperationalTimestamp } from "@/lib/datetime";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useTransition
} from "react";
import { createPortal, useFormStatus } from "react-dom";
import { useRouter } from "next/navigation";
import {
  Archive,
  BarChart3,
  Building2,
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  Copy,
  Dot,
  FileText,
  Globe,
  Inbox,
  Landmark,
  MoreHorizontal,
  Pause,
  PenLine,
  Plus,
  Play,
  Rocket,
  ShieldCheck,
  Tag,
  Trash2,
  Users,
  type LucideIcon
} from "lucide-react";

import { isCanonicalOnlineEntry } from "@/modules/online-forms/canonical-online-entry";
import { PageBackLink } from "@/components/workspace";
import { useAssistantPageContextRegistration } from "@/components/dashboard/assistant-page-context-provider";
import { FullStandardApplicationIcon } from "@/components/icons/full-standard-application-icon";
import {
  publishOnlineApplicationForm,
  unpublishOnlineApplicationForm,
  updateFiservOnlineFormPricing,
  updateOnlineApplicationFormUtmDefaults
} from "@/modules/online-forms/actions";
import {
  validateFiservPricingPayload,
  getFiservCorePricingFields,
  switchFiservPricingDraft,
  type FiservPricingDraft,
  type FiservPricingRevision,
  getFiservPricingModes,
  getFiservAdvancedPricingFields,
  getFiservPricingDraftFromData,
  getFiservPricingDraftSignature,
  getFiservPricingFieldLabel,
  getFiservPricingLabel,
  getFiservPricingPayload,
  isFiservPricingMode,
  type FiservPricingContract,
  type FiservPricingMode,
  type FiservPricingUnit,
} from "@/modules/pricing/fiserv-v2-pricing-contract";
import {
  createDocumentRequestRowAction,
  removeDocumentRequestRowAction,
  updateDocumentRequestRowAction,
} from "@/modules/online-forms/document-request-actions";
import type { DocumentRequestRowWithFiles } from "@/modules/online-forms/document-request-rows";
import type { OnlineApplicationFormDetail } from "@/modules/online-forms/queries";
import { getAbsoluteOnlineFormPublicUrl } from "@/modules/online-forms/public-url";
import {
  getRuntimePackageDisplayName,
} from "@/modules/package-policy";
import { captureWorkflowEvent } from "@/modules/workflow/client-analytics";
import { cn } from "@/lib/utils";
import {
  ASSISTANT_DOCUMENT_REQUEST_LIMIT,
  capAssistantPageContextItems,
  createAssistantPageContextSnapshot
} from "@/modules/assistant/page-context-snapshot";

type OnlineFormDetailManagementProps = {
  form: OnlineApplicationFormDetail;
  documentRequestRows: DocumentRequestRowWithFiles[];
};

type Status = "Draft" | "Published" | "Paused" | "Archived";
type Tone = "neutral" | "blue" | "green" | "amber" | "teal" | "red";
type UtmRow = { id: string; key: string; value: string; local?: boolean };
type RequirementLevel = "requested" | "required";
type MenuItem = {
  label: string;
  icon: LucideIcon;
  danger?: boolean;
  disabled?: boolean;
  onSelect?: () => void;
};
type MenuPosition = { left: number; top: number; width: number };
type RequestedDoc = {
  id: string;
  name: string;
  requirementLevel: RequirementLevel;
  note?: string;
  local?: boolean;
};
type DocumentDraft = {
  id?: string;
  name: string;
  requirementLevel: RequirementLevel;
};
type TimelineItem = { label: string; time: string; done: boolean };

const STATUSES: Status[] = ["Draft", "Published", "Paused", "Archived"];
const OVERFLOW_MENU_WIDTH = 224;
const OVERFLOW_MENU_OFFSET = 8;
const OVERFLOW_MENU_VIEWPORT_GUTTER = 12;

const DEFAULT_COLLECTION: { label: string; icon: LucideIcon; note: string }[] = [
  { label: "Business", icon: Building2, note: "Legal Business Name, EIN, address, MCC" },
  {
    label: "Owner information",
    icon: Users,
    note: "Owners >= 25%, contact, address, and ownership",
  },
  {
    label: "Processing profile",
    icon: BarChart3,
    note: "Volume, ticket size, card mix"
  },
  { label: "Bank", icon: Landmark, note: "Account + routing for funding" },
  { label: "Documents", icon: FileText, note: "Uploads (see below)" },
  {
    label: "Review & legal",
    icon: ShieldCheck,
    note: "Terms, e-sign, disclosures"
  }
];
const FISERV_COLLECTION = DEFAULT_COLLECTION.map((collectionItem) =>
  collectionItem.label === "Processing profile"
    ? {
        ...collectionItem,
        note: "Volume, ticket size, payment acceptance method"
      }
    : collectionItem
);
const STANDARD_PRE_APPLICATION_COLLECTION: {
  label: string;
  icon: LucideIcon;
  note: string;
}[] = [
  {
    label: "Business",
    icon: Building2,
    note: "Business identity, address, website, and phone"
  },
  {
    label: "Owner information",
    icon: Users,
    note: "Primary owner contact, title, address, and ownership"
  },
  {
    label: "Processing profile",
    icon: BarChart3,
    note: "Expected volume, ticket size, fulfillment timing, and card mix"
  },
  {
    label: "Requested documents",
    icon: FileText,
    note: "Shown for tracking; uploads do not block submission"
  },
  {
    label: "Review and submit",
    icon: ShieldCheck,
    note: "Merchant confirms the lightweight pre-application details"
  }
];

const serif = {
  fontFamily: "var(--font-fraunces), Georgia, 'Times New Roman', serif"
};

const PILL: Record<Tone, string> = {
  neutral: "bg-[#F1F4F7] text-[#536170]",
  blue: "bg-[#EAF2FF] text-[#2563A8]",
  green: "bg-[#E9F8EE] text-[#1B7F45]",
  amber: "bg-[#FFF3E9] text-[#B45309]",
  teal: "bg-[#EAF6F4] text-[#0F766E]",
  red: "bg-[#FDECEC] text-[#B42318]"
};

const DOT_TONE: Record<Tone, string> = {
  neutral: "bg-[#94A3B8]",
  blue: "bg-[#2563A8]",
  green: "bg-[#1B7F45]",
  amber: "bg-[#B45309]",
  teal: "bg-[#0F766E]",
  red: "bg-[#B42318]"
};

function humanizeKey(value: string) {
  return value
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\b\w/g, (character) => character.toUpperCase());
}

function formatStatus(status: string): Status {
  const statusLabels: Record<string, Status> = {
    draft: "Draft",
    published: "Published",
    paused: "Paused",
    archived: "Archived"
  };

  return statusLabels[status] ?? "Draft";
}

function statusTone(status: Status): Tone {
  switch (status) {
    case "Published":
      return "green";
    case "Paused":
      return "amber";
    case "Archived":
      return "neutral";
    default:
      return "blue";
  }
}

function formatPacketPackage(packetPackage: string) {
  return getRuntimePackageDisplayName(packetPackage, humanizeKey(packetPackage));
}

function formatDate(date: Date | null | undefined, emptyLabel = "Not set") {
  if (!date) {
    return emptyLabel;
  }

  return formatOperationalTimestamp(new Date(date), {
    month: "short",
    day: "numeric",
    year: "numeric"
  });
}

function formatOwner(form: OnlineApplicationFormDetail) {
  return (
    form.assignedAgentUserName ??
    form.assignedAgentUserEmail ??
    "Not assigned"
  );
}

function getRecordString(data: Record<string, unknown>, key: string) {
  const value = data[key];

  return typeof value === "string" ? value.trim() : "";
}

function formatPricing(form: OnlineApplicationFormDetail) {
  const fiservPricingMode = getRecordString(form.pricingData, "fiservPricingMode");

  if (form.packetPackage === "fiserv" && isFiservPricingMode(fiservPricingMode)) {
    return getFiservPricingLabel(fiservPricingMode);
  }

  if (form.selectedPricingTemplateKey) {
    return humanizeKey(form.selectedPricingTemplateKey);
  }

  if (form.pricingMode === "custom") {
    return "Custom pricing";
  }

  if (form.pricingMode === "template") {
    return "Template pricing";
  }

  return "Not configured";
}

function getPricingPlaceholder(unit: FiservPricingUnit) {
  return unit === "currency" ? "0.00" : "0";
}

function getChangedFiservPricingFieldCount(
  pricing: FiservPricingMode,
  pricingContract: FiservPricingContract,
  values: Record<string, string>,
  savedValues: Record<string, string>,
  pricingRevision?: FiservPricingRevision,
) {
  return [
    ...getFiservCorePricingFields(pricing, pricingRevision),
    ...getFiservAdvancedPricingFields(pricingContract),
  ].filter((field) => values[field.key] !== savedValues[field.key]).length;
}

function getPackageLabel(form: OnlineApplicationFormDetail) {
  return formatPacketPackage(form.packetPackage);
}

function getRequestedDocsFromRows(rows: DocumentRequestRowWithFiles[]) {
  return rows.map((row) => ({
    id: row.id,
    name: row.label,
    requirementLevel: row.requirementLevel,
    note:
      row.source === "package_default"
        ? "Package default"
        : row.source === "agent_added"
          ? "Agent-added document"
          : undefined
  })) satisfies RequestedDoc[];
}

function getUtmRowsFromParams(defaultUtmParams: Record<string, unknown>) {
  return Object.entries(defaultUtmParams)
    .filter((entry): entry is [string, string] => {
      const [key, value] = entry;
      return key.trim().length > 0 && typeof value === "string";
    })
    .map(([key, value]) => ({
      id: key,
      key,
      value
    })) satisfies UtmRow[];
}

function getInitialUtmRows(form: OnlineApplicationFormDetail) {
  return getUtmRowsFromParams(form.defaultUtmParams);
}

function getUtmParamsFromRows(rows: UtmRow[]) {
  return rows.reduce<Record<string, string>>((params, row) => {
    const key = row.key.trim();
    const value = row.value.trim();

    if (key && value) {
      params[key] = value;
    }

    return params;
  }, {});
}

function getEmbedCode(form: OnlineApplicationFormDetail, publicLink: string) {
  const title = form.publicTitle ?? form.name;

  return `<iframe src="${publicLink}" title="${title}" width="100%" height="720" frameborder="0"></iframe>`;
}

function formatActivityDate(date: Date | null | undefined, emptyLabel = "Not yet") {
  if (!date) {
    return emptyLabel;
  }

  return formatOperationalTimestamp(new Date(date), {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit"
  });
}

async function copyToClipboard({
  value,
  onSuccess,
  onError
}: {
  value: string;
  onSuccess: () => void;
  onError: () => void;
}) {
  try {
    await navigator.clipboard.writeText(value);
    onSuccess();
  } catch {
    onError();
  }
}

function getActivityItems({
  form,
  status,
  utmRows,
  requestedDocs
}: {
  form: OnlineApplicationFormDetail;
  status: Status;
  utmRows: UtmRow[];
  requestedDocs: RequestedDoc[];
}) {
  const items: TimelineItem[] = [
    {
      label: "Form created",
      time: formatActivityDate(form.createdAt),
      done: true
    },
    {
      label: `Package selected · ${getPackageLabel(form)}`,
      time: formatActivityDate(form.createdAt),
      done: true
    },
    {
      label:
        requestedDocs.length > 0
          ? "Collection requirements configured"
          : "Collection requirements not configured",
      time: requestedDocs.length > 0 ? formatActivityDate(form.updatedAt) : "Not yet",
      done: requestedDocs.length > 0
    },
    {
      label:
        utmRows.length > 0 ? "UTM defaults configured" : "No UTM defaults configured",
      time: utmRows.length > 0 ? formatActivityDate(form.updatedAt) : "Not yet",
      done: utmRows.length > 0
    },
    {
      label: "Form published",
      time: formatActivityDate(form.publishedAt),
      done: status !== "Draft" && Boolean(form.publishedAt)
    }
  ];

  if (status !== "Draft" && form.lastSubmissionAt) {
    items.push({
      label: "Latest submission activity",
      time: formatActivityDate(form.lastSubmissionAt),
      done: true
    });
  }

  return items;
}

function Pill({
  tone = "neutral",
  children
}: {
  tone?: Tone;
  children: React.ReactNode;
}) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium",
        PILL[tone]
      )}
    >
      {children}
    </span>
  );
}

function StatusDot({ tone }: { tone: Tone }) {
  return <span className={cn("size-2 shrink-0 rounded-full", DOT_TONE[tone])} />;
}

function Card({
  id,
  className,
  children
}: {
  id?: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div
      id={id}
      className={cn(
        "rounded-[12px] border border-[#E5EAF0] bg-white shadow-[0_1px_2px_rgba(16,24,40,0.04)]",
        className
      )}
    >
      {children}
    </div>
  );
}

function CardHead({
  icon: Icon,
  title,
  right,
  naming = false
}: {
  icon?: LucideIcon;
  title: string;
  right?: React.ReactNode;
  naming?: boolean;
}) {
  return (
    <div
      style={naming ? namingFont : undefined}
      className={naming
        ? "flex items-center justify-between gap-3 border-b border-[#EEF2F6] px-5 py-3.5"
        : "flex items-start justify-between gap-3 border-b border-[#EEF2F6] px-4 py-3.5 sm:items-center sm:px-5"}
    >
      <div className="flex min-w-0 items-center gap-2">
        {Icon ? (
          <Icon
            className="size-4 shrink-0 text-[#94A3B8]"
            strokeWidth={1.8}
          />
        ) : null}
        <h2 className="truncate text-[13.5px] font-semibold tracking-[-0.01em] text-[#172033]">
          {title}
        </h2>
      </div>
      <div className="shrink-0">{right}</div>
    </div>
  );
}

function GhostButton({
  icon: Icon,
  children,
  onClick,
  full,
  disabled
}: {
  icon?: LucideIcon;
  children: React.ReactNode;
  onClick?: () => void;
  full?: boolean;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={cn(
        "inline-flex items-center justify-center gap-1.5 rounded-[8px] border border-[#E5EAF0] bg-white px-3 py-2 text-[12.5px] font-medium text-[#3B4A5C] transition-colors hover:border-[#C5CCD6] hover:bg-[#FAFBFC]",
        full && "w-full",
        disabled && "cursor-not-allowed opacity-60 hover:border-[#E5EAF0] hover:bg-white"
      )}
    >
      {Icon ? <Icon className="size-3.5" strokeWidth={2} /> : null}
      {children}
    </button>
  );
}

function PrimaryButton({
  icon: Icon,
  children,
  onClick,
  full,
  disabled
}: {
  icon?: LucideIcon;
  children: React.ReactNode;
  onClick?: () => void;
  full?: boolean;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={cn(
        "inline-flex items-center justify-center gap-1.5 rounded-[8px] bg-[#0F766E] px-3.5 py-2 text-[12.5px] font-medium text-white transition-colors hover:bg-[#0B5E59]",
        full && "w-full py-2.5",
        disabled && "cursor-not-allowed opacity-60 hover:bg-[#0F766E]"
      )}
    >
      {Icon ? <Icon className="size-3.5" strokeWidth={2} /> : null}
      {children}
    </button>
  );
}

function ItemOverflow({ groups }: { groups: MenuItem[][] }) {
  const [open, setOpen] = useState(false);
  const [menuPosition, setMenuPosition] = useState<MenuPosition | null>(null);
  const ref = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const ignoreNextClickRef = useRef(false);
  const visibleGroups = groups.filter((group) => group.length > 0);

  const updateMenuPosition = useCallback(() => {
    const trigger = triggerRef.current;

    if (!trigger) {
      return;
    }

    const triggerRect = trigger.getBoundingClientRect();
    const menuWidth = Math.min(
      OVERFLOW_MENU_WIDTH,
      Math.max(0, window.innerWidth - OVERFLOW_MENU_VIEWPORT_GUTTER * 2)
    );
    const menuHeight = menuRef.current?.offsetHeight ?? 0;
    const maxLeft = Math.max(
      OVERFLOW_MENU_VIEWPORT_GUTTER,
      window.innerWidth - menuWidth - OVERFLOW_MENU_VIEWPORT_GUTTER
    );
    const preferredLeft = triggerRect.right - menuWidth;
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
      currentPosition?.left === left &&
      currentPosition.top === top &&
      currentPosition.width === menuWidth
        ? currentPosition
        : { left, top, width: menuWidth }
    );
  }, []);

  useEffect(() => {
    if (!open) {
      return;
    }

    function onDocumentMouseDown(event: MouseEvent) {
      const target = event.target as Node;

      if (
        ref.current &&
        !ref.current.contains(target) &&
        menuRef.current &&
        !menuRef.current.contains(target)
      ) {
        setOpen(false);
      }
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        setOpen(false);
      }
    }

    document.addEventListener("mousedown", onDocumentMouseDown);
    document.addEventListener("keydown", onKeyDown);

    return () => {
      document.removeEventListener("mousedown", onDocumentMouseDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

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

  if (visibleGroups.length === 0) {
    return null;
  }

  return (
    <div ref={ref} className="relative">
      <button
        ref={triggerRef}
        type="button"
        onMouseDown={(event) => {
          if (event.button !== 0) {
            return;
          }

          event.preventDefault();
          event.stopPropagation();

          if (ignoreNextClickRef.current) {
            return;
          }

          ignoreNextClickRef.current = true;
          window.setTimeout(() => {
            ignoreNextClickRef.current = false;
          }, 500);
          triggerRef.current?.focus();
          setOpen((current) => !current);
        }}
        onPointerDown={(event) => {
          if (event.pointerType !== "touch" && event.pointerType !== "pen") {
            return;
          }

          event.preventDefault();
          event.stopPropagation();
          ignoreNextClickRef.current = true;
          window.setTimeout(() => {
            ignoreNextClickRef.current = false;
          }, 500);
          setOpen((current) => !current);
        }}
        onClick={(event) => {
          event.preventDefault();
          event.stopPropagation();

          if (ignoreNextClickRef.current) {
            ignoreNextClickRef.current = false;
            return;
          }

          setOpen((current) => !current);
        }}
        aria-label="More actions"
        aria-haspopup="menu"
        aria-expanded={open}
        className={cn(
          "inline-flex size-8 items-center justify-center rounded-[8px] border text-[#536170] transition-colors",
          open
            ? "border-[#C5CCD6] bg-[#F5F7FA]"
            : "border-transparent hover:border-[#E5EAF0] hover:bg-[#FAFBFC]"
        )}
      >
        <MoreHorizontal className="size-4" strokeWidth={2} />
      </button>
      {open && menuPosition && typeof document !== "undefined" ? createPortal(
        <div
          ref={menuRef}
          onClick={(event) => event.stopPropagation()}
          className="fixed z-50 overflow-hidden rounded-[12px] border border-[#E8EDF2] bg-white p-1.5 shadow-[0_12px_36px_-10px_rgba(16,24,40,0.28)]"
          style={{
            left: menuPosition.left,
            top: menuPosition.top,
            width: menuPosition.width
          }}
        >
          {visibleGroups.map((group, groupIndex) => (
            <div
              key={groupIndex}
              className={cn(
                groupIndex > 0 && "mt-1.5 border-t border-[#F1F4F7] pt-1.5"
              )}
            >
              {group.map((item) => (
                <button
                  key={item.label}
                  type="button"
                  disabled={item.disabled}
                  onClick={(event) => {
                    event.preventDefault();
                    event.stopPropagation();

                    if (item.disabled) {
                      return;
                    }

                    item.onSelect?.();
                    setOpen(false);
                  }}
                  className={cn(
                    "group/item flex w-full items-center gap-2.5 rounded-[8px] px-2.5 py-2 text-left text-[13px] font-medium tracking-[-0.005em] transition-colors",
                    item.disabled
                      ? "cursor-not-allowed text-[#B4BECC]"
                      : item.danger
                        ? "text-[#B42318] hover:bg-[#FDECEC]"
                        : "text-[#3B4A5C] hover:bg-[#EAF6F4] hover:text-[#0F766E]"
                  )}
                >
                  <item.icon
                    className={cn(
                      "size-4 shrink-0 transition-colors",
                      item.disabled
                        ? "text-[#C5CCD6]"
                        : item.danger
                          ? "text-[#D92D20]"
                          : "text-[#94A3B8] group-hover/item:text-[#0F766E]"
                    )}
                    strokeWidth={1.9}
                  />
                  <span>{item.label}</span>
                </button>
              ))}
            </div>
          ))}
        </div>,
        document.body
      ) : null}
    </div>
  );
}

function SubmitButton({
  icon: Icon,
  children,
  full,
  pendingLabel = "Publishing..."
}: {
  icon?: LucideIcon;
  children: React.ReactNode;
  full?: boolean;
  pendingLabel?: string;
}) {
  const { pending } = useFormStatus();

  return (
    <button
      type="submit"
      disabled={pending}
      className={cn(
        "inline-flex items-center justify-center gap-1.5 rounded-[8px] bg-[#0F766E] px-3.5 py-2 text-[12.5px] font-medium text-white transition-colors hover:bg-[#0B5E59] disabled:cursor-not-allowed disabled:opacity-70",
        full && "w-full py-2.5"
      )}
    >
      {Icon ? <Icon className="size-3.5" strokeWidth={2} /> : null}
      {pending ? pendingLabel : children}
    </button>
  );
}

function FieldRow({
  label,
  children,
  muted,
  action
}: {
  label: string;
  children: React.ReactNode;
  muted?: boolean;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1 py-2 sm:flex-row sm:items-baseline sm:justify-between sm:gap-4">
      <span className="text-[12px] text-[#7A8696] sm:shrink-0">{label}</span>
      <span className="flex min-w-0 items-center justify-start gap-2 sm:justify-end">
        <span
          className={cn(
            "min-w-0 break-words text-left text-[12.5px] sm:text-right",
            muted ? "text-[#A6B0BC]" : "font-medium text-[#172033]"
          )}
        >
          {children}
        </span>
        {action}
      </span>
    </div>
  );
}

function StatusControl({
  status,
  setStatus
}: {
  status: Status;
  setStatus: (status: Status) => void;
}) {
  const [open, setOpen] = useState(false);
  const tone = statusTone(status);

  return (
    <div className="relative z-[1]">
      <button
        type="button"
        onClick={() => setOpen((currentValue) => !currentValue)}
        className={cn(
          "inline-flex items-center gap-1.5 rounded-full py-1 pl-2.5 pr-2 text-[11px] font-medium transition-colors",
          PILL[tone]
        )}
      >
        <StatusDot tone={tone} />
        {status}
        <ChevronDown className="size-3.5 opacity-70" strokeWidth={2} />
      </button>
      {open ? (
        <div className="absolute left-0 z-[1] mt-1.5 w-[min(13rem,calc(100vw-2rem))] max-w-[calc(100vw-2rem)] overflow-hidden rounded-[10px] border border-[#E5EAF0] bg-white p-1 shadow-[0_8px_28px_-8px_rgba(16,24,40,0.25)] sm:left-auto sm:right-0 sm:w-52">
            <p className="px-2.5 py-1.5 text-[10.5px] font-semibold uppercase tracking-wide text-[#94A3B8]">
              Set status
            </p>
            {STATUSES.map((nextStatus) => {
              const isSelected = nextStatus === status;

              return (
                <button
                  key={nextStatus}
                  type="button"
                  onClick={() => {
                    setStatus(nextStatus);
                    setOpen(false);
                  }}
                  className={cn(
                    "flex w-full items-center justify-between rounded-[7px] px-2.5 py-1.5 text-left text-[12.5px] transition-colors hover:bg-[#F5F7FA]",
                    isSelected ? "text-[#172033]" : "text-[#536170]"
                  )}
                >
                  <span className="flex items-center gap-2">
                    <StatusDot tone={statusTone(nextStatus)} />
                    {nextStatus}
                  </span>
                  {isSelected ? (
                    <Check
                      className="size-3.5 text-[#0F766E]"
                      strokeWidth={2.4}
                    />
                  ) : null}
                </button>
              );
            })}
        </div>
      ) : null}
    </div>
  );
}

function CopyField({
  value,
  valueToCopy,
  label,
  mono,
  onCopied
}: {
  value: string;
  valueToCopy?: string | (() => string);
  label: string;
  mono?: boolean;
  onCopied?: () => void;
}) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) {
      return;
    }

    const timeout = window.setTimeout(() => setCopied(false), 1600);
    return () => window.clearTimeout(timeout);
  }, [copied]);

  async function copyValue() {
    const copyTarget =
      typeof valueToCopy === "function" ? valueToCopy() : (valueToCopy ?? value);

    await copyToClipboard({
      value: copyTarget,
      onSuccess: () => {
        setCopied(true);
        onCopied?.();
      },
      onError: () => setCopied(false)
    });
  }

  return (
    <div className="flex min-w-0 items-center gap-2 rounded-[8px] border border-[#E5EAF0] bg-[#FAFBFC] px-3 py-2">
      <span
        className={cn(
          "min-w-0 flex-1 truncate text-[12px] text-[#536170]",
          mono && "font-mono"
        )}
      >
        {value}
      </span>
      <button
        type="button"
        onClick={copyValue}
        className={cn(
          "inline-flex shrink-0 items-center gap-1 text-[12px] font-medium transition-colors",
          copied ? "text-[#0F766E]" : "text-[#0F766E] hover:text-[#0B5E59]"
        )}
        aria-label={`Copy ${label}`}
      >
        {copied ? (
          <>
            <Check className="size-3.5" strokeWidth={2.2} />
            Copied
          </>
        ) : (
          <Copy className="size-3.5" strokeWidth={2} />
        )}
      </button>
    </div>
  );
}

function EmbedCode({
  value,
  valueToCopy
}: {
  value: string;
  valueToCopy?: string | (() => string);
}) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) {
      return;
    }

    const timeout = window.setTimeout(() => setCopied(false), 1600);
    return () => window.clearTimeout(timeout);
  }, [copied]);

  async function copyValue() {
    const copyTarget =
      typeof valueToCopy === "function" ? valueToCopy() : (valueToCopy ?? value);

    await copyToClipboard({
      value: copyTarget,
      onSuccess: () => setCopied(true),
      onError: () => setCopied(false)
    });
  }

  return (
    <div className="flex items-start gap-2 rounded-[8px] border border-[#E5EAF0] bg-[#0F172A] px-3 py-2.5">
      <code className="min-w-0 flex-1 whitespace-pre-wrap break-all font-mono text-[11.5px] leading-relaxed text-[#CBD5E1]">
        {value}
      </code>
      <button
        type="button"
        onClick={copyValue}
        className={cn(
          "inline-flex shrink-0 items-center gap-1 text-[12px] font-medium transition-colors",
          copied ? "text-[#BFEDEB]" : "text-[#BFEDEB] hover:text-white"
        )}
        aria-label="Copy embed code"
      >
        {copied ? (
          <>
            <Check className="size-3.5" strokeWidth={2.2} />
            Copied
          </>
        ) : (
          <Copy className="size-3.5" strokeWidth={2} />
        )}
      </button>
    </div>
  );
}

function UtmDefaults({
  rows,
  editingId,
  draft,
  setDraft,
  onAdd,
  onEdit,
  onSave,
  onCancel,
  onRemove,
  saving
}: {
  rows: UtmRow[];
  editingId: string | null;
  draft: { key: string; value: string };
  setDraft: (draft: { key: string; value: string }) => void;
  onAdd: () => void;
  onEdit: (row: UtmRow) => void;
  onSave: () => void;
  onCancel: () => void;
  onRemove: (rowId: string) => void;
  saving?: boolean;
}) {
  return (
    <div>
      <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <Tag className="size-3.5 text-[#94A3B8]" strokeWidth={1.9} />
          <span className="text-[11.5px] font-semibold uppercase tracking-wide text-[#94A3B8]">
            UTM defaults
          </span>
        </div>
        <button
          type="button"
          onClick={onAdd}
          disabled={saving}
          className="inline-flex items-center gap-1 text-[12px] font-medium text-[#0F766E] hover:text-[#0B5E59]"
        >
          <Plus className="size-3.5" strokeWidth={2.2} />
          Add UTM parameter
        </button>
      </div>
      <p className="mb-2.5 text-[11.5px] leading-relaxed text-[#94A3B8]">
        These values are automatically added to the public link whenever
        it&apos;s copied, shared, or embedded.
      </p>
      {rows.length === 0 && editingId === null ? (
        <div className="min-h-[76px] rounded-[8px] border border-dashed border-[#E5EAF0] px-3 py-3 text-[12px] text-[#94A3B8] sm:min-h-0">
          No UTM defaults configured.
        </div>
      ) : (
        <div className="min-h-[76px] overflow-hidden rounded-[8px] border border-[#E5EAF0] sm:min-h-0">
          {rows.map((row, index) => {
            const isEditing = editingId === row.id;

            return (
              <div
                key={row.id}
                className={cn(
                  "flex flex-wrap items-center gap-x-1.5 gap-y-2 px-3 py-2 sm:flex-nowrap sm:gap-2",
                  index < rows.length - 1 && "border-b border-[#F1F4F7]"
                )}
              >
                {isEditing ? (
                  <div className="grid w-full grid-cols-[minmax(0,7.25rem)_auto_minmax(0,1fr)] items-center gap-x-1.5 gap-y-2 sm:flex sm:items-center sm:gap-2">
                    <input
                      value={draft.key}
                      onChange={(event) =>
                        setDraft({ ...draft, key: event.target.value })
                      }
                      className="min-w-0 rounded-[6px] border border-[#D8E0E8] bg-white px-2 py-1 font-mono text-[11.5px] text-[#3B4A5C] outline-none focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/20 sm:w-28 sm:shrink-0"
                      aria-label="UTM parameter key"
                    />
                    <span className="text-[#CBD3DD]">=</span>
                    <input
                      value={draft.value}
                      onChange={(event) =>
                        setDraft({ ...draft, value: event.target.value })
                      }
                      className="min-w-0 rounded-[6px] border border-[#D8E0E8] bg-white px-2 py-1 text-[12px] font-medium text-[#3B4A5C] outline-none focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/20 sm:flex-1"
                      aria-label="UTM parameter value"
                    />
                    <div className="col-span-3 flex justify-end gap-3 sm:col-span-1 sm:contents">
                      <button
                        type="button"
                        onClick={onSave}
                        disabled={saving}
                        className="shrink-0 text-[12px] font-medium text-[#0F766E] hover:text-[#0B5E59]"
                      >
                        {saving ? "Saving..." : "Save"}
                      </button>
                      <button
                        type="button"
                        onClick={onCancel}
                        className="shrink-0 text-[12px] font-medium text-[#94A3B8] hover:text-[#536170]"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    <span className="w-28 shrink-0 truncate font-mono text-[11.5px] text-[#7A8696]">
                      {row.key}
                    </span>
                    <span className="text-[#CBD3DD]">=</span>
                    <span className="min-w-[120px] flex-1 truncate text-[12px] font-medium text-[#3B4A5C]">
                      {row.value}
                    </span>
                    <button
                      type="button"
                      onClick={() => onEdit(row)}
                      className="shrink-0 text-[#94A3B8] hover:text-[#536170]"
                      aria-label={`Edit ${row.key}`}
                    >
                      <PenLine className="size-3.5" strokeWidth={1.9} />
                    </button>
                    <button
                      type="button"
                      onClick={() => onRemove(row.id)}
                      disabled={saving}
                      className="shrink-0 text-[#94A3B8] hover:text-[#B42318]"
                      aria-label={`Remove ${row.key}`}
                    >
                      <Trash2 className="size-3.5" strokeWidth={1.9} />
                    </button>
                  </>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function HeaderActions({
  form,
  status,
  publicUrl,
  onFeedback
}: {
  form: OnlineApplicationFormDetail;
  status: Status;
  publicUrl: string;
  onFeedback: (message: string) => void;
}) {
  async function copyLink() {
    await copyToClipboard({
      value: publicUrl,
      onSuccess: () => {
        captureWorkflowEvent("workflow_completion_link_copied", {
          workflow_area: "online_form",
          route: "/online-forms/[id]",
          online_form_id: form.id,
          package_key: form.packetPackage,
          form_type: "reusable",
          packet_type: "reusable",
          link_type: "public_form",
          response_status: "success",
        });
        onFeedback("Public link copied locally.");
      },
      onError: () =>
        onFeedback("Copy link is unavailable in this browser context.")
    });
  }

  if (isCanonicalOnlineEntry(form) && !form.slug) return null;

  return (
    <div className={cn("items-center gap-2 md:flex", isCanonicalOnlineEntry(form) ? "flex" : "hidden")}>
      {status === "Draft" ? (
        <form action={publishOnlineApplicationForm}>
          <input type="hidden" name="onlineFormId" value={form.id} />
          <SubmitButton icon={Rocket}>Publish &amp; copy link</SubmitButton>
        </form>
      ) : status === "Paused" ? (
        <PrimaryButton
          icon={Play}
          onClick={() =>
            onFeedback("Resume form is a local-only affordance for now.")
          }
        >
          Resume form
        </PrimaryButton>
      ) : status === "Archived" ? null : (
        <>
          {isCanonicalOnlineEntry(form) ? (
            <form action={unpublishOnlineApplicationForm}>
              <input type="hidden" name="onlineFormId" value={form.id} />
              <SubmitButton icon={Pause} pendingLabel="Unpublishing...">Unpublish</SubmitButton>
            </form>
          ) : <GhostButton
            icon={Pause}
            onClick={() =>
              onFeedback(
                "Pause form is a local-only affordance until paused status is modeled."
              )
            }
          >
            Pause
          </GhostButton>}
          <PrimaryButton icon={Copy} onClick={copyLink}>
            Copy link
          </PrimaryButton>
        </>
      )}
    </div>
  );
}

function FormHeader({
  form,
  status,
  setStatus,
  publicUrl,
  onFeedback
}: {
  form: OnlineApplicationFormDetail;
  status: Status;
  setStatus: (status: Status) => void;
  publicUrl: string;
  onFeedback: (message: string) => void;
}) {
  const PackageIcon =
    form.packetPackage === "fiserv" ? FullStandardApplicationIcon : FileText;
  const incomplete = form.status !== "archived" && !form.archivedAt && isCanonicalOnlineEntry(form) && !form.slug;

  return (
    <div className="border-b border-[#EEF2F6] bg-white">
      <div className="mx-auto max-w-[1100px] px-4 pb-5 pt-5 md:px-6">
        <PageBackLink href="/online-forms" label="Online forms" />

        <div className="mt-3 flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
          <div className="flex min-w-0 items-start gap-3.5">
            <span className="mt-0.5 flex size-11 shrink-0 items-center justify-center rounded-[10px] bg-[#EAF6F4]">
              <Globe className="size-5 text-[#0F766E]" strokeWidth={1.8} />
            </span>
            <div className="min-w-0">
              <h1
                style={serif}
                className={cn(
                  "break-words text-pretty text-[24px] font-medium leading-[1.15] tracking-[-0.01em]",
                  incomplete ? "text-[#A6B0BC]" : "text-[#172033]"
                )}
              >
                {incomplete ? "Untitled form" : form.name}
              </h1>
              <p
                style={incomplete ? namingFont : undefined}
                className={cn("mt-1 break-words text-[13px]", incomplete ? "text-[#A6B0BC]" : "text-[#536170]")}
              >
                {incomplete ? "Add a public title to finish setup" : (
                  <>Public title:{" "}
                    <span className="font-medium text-[#3B4A5C]">
                      {form.publicTitle ?? "Public title not set"}
                    </span>
                  </>
                )}
              </p>
              <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-[#7A8696]">
                <span className="inline-flex items-center gap-1">
                  <PackageIcon
                    className="size-3.5 text-[#94A3B8]"
                    strokeWidth={1.8}
                  />
                  {formatPacketPackage(form.packetPackage)}
                </span>
                <Dot className="size-3 text-[#CBD3DD]" />
                <span>Reusable online form</span>
                <Dot className="size-3 text-[#CBD3DD]" />
                <span className="break-all font-mono text-[11.5px] text-[#94A3B8]">
                  {form.id}
                </span>
              </div>
            </div>
          </div>

          <div className="flex flex-col items-start gap-2.5 md:items-end">
            <div className="flex items-center gap-2">
              {isCanonicalOnlineEntry(form) || status === "Archived" ? (
                <span className={cn("rounded-full px-2.5 py-1 text-[11px] font-medium", PILL[statusTone(status)])}>{status}</span>
              ) : <StatusControl
                status={status}
                setStatus={(nextStatus) => {
                  setStatus(nextStatus);
                  onFeedback("Status preview changed locally.");
                }}
              />}
            </div>
            <HeaderActions
              form={form}
              status={status}
              publicUrl={publicUrl}
              onFeedback={onFeedback}
            />
          </div>
        </div>
      </div>
    </div>
  );
}

function LinkEmbedCard({
  form,
  status,
  publicUrl,
  utmRows,
  editingUtmId,
  utmDraft,
  setUtmDraft,
  onAddUtm,
  onEditUtm,
  onSaveUtm,
  onCancelUtm,
  onRemoveUtm,
  savingUtmDefaults,
  namingEditor,
  justPublished
}: {
  form: OnlineApplicationFormDetail;
  status: Status;
  publicUrl: string;
  utmRows: UtmRow[];
  editingUtmId: string | null;
  utmDraft: { key: string; value: string };
  setUtmDraft: (draft: { key: string; value: string }) => void;
  onAddUtm: () => void;
  onEditUtm: (row: UtmRow) => void;
  onSaveUtm: () => void;
  onCancelUtm: () => void;
  onRemoveUtm: (rowId: string) => void;
  savingUtmDefaults: boolean;
  namingEditor?: ReactNode;
  justPublished: boolean;
}) {
  const isDraft = status === "Draft";
  const isPaused = status === "Paused";
  const isArchived = status === "Archived";
  const copyAnalyticsProperties = {
    workflow_area: "online_form" as const,
    route: "/online-forms/[id]" as const,
    online_form_id: form.id,
    package_key: form.packetPackage,
    form_type: "reusable" as const,
    packet_type: "reusable" as const,
    response_status: "success",
  };

  return (
    <Card id="of-lead-card" className={cn(!isDraft && (namingEditor ? "border-[#CFEFED]" : "border-[#CDE5E1]"))}>
      <CardHead
        naming={!!namingEditor}
        icon={Globe}
        title={!isArchived && isCanonicalOnlineEntry(form) && !form.slug ? "Complete form setup" : "Public link & embed"}
        right={
          isDraft ? (
            <Pill tone="blue">
              <StatusDot tone="blue" />
              Not published
            </Pill>
          ) : isPaused ? (
            <Pill tone="amber">
              <StatusDot tone="amber" />
              Paused
            </Pill>
          ) : isArchived ? (
            <Pill tone="neutral">
              <StatusDot tone="neutral" />
              Archived
            </Pill>
          ) : (
            <Pill tone="green">
              <StatusDot tone="green" />
              Live
            </Pill>
          )
        }
      />

      {namingEditor ? (
        <div>
          <div className="px-5 py-4">{namingEditor}</div>
          <div className="mx-4 mb-4 border-t border-[#EEF2F6] pt-4 sm:mx-5">
            <UtmDefaults
              rows={utmRows}
              editingId={editingUtmId}
              draft={utmDraft}
              setDraft={setUtmDraft}
              onAdd={onAddUtm}
              onEdit={onEditUtm}
              onSave={onSaveUtm}
              onCancel={onCancelUtm}
              onRemove={onRemoveUtm}
              saving={savingUtmDefaults}
            />
            {!isDraft ? (
              <div className="mt-3">
                <p className="mb-1.5 text-[11.5px] font-semibold uppercase tracking-wide text-[#94A3B8]">
                  Generated link with UTM
                </p>
                <CopyField
                  value={publicUrl}
                  valueToCopy={publicUrl}
                  label="UTM link"
                  mono
                  onCopied={() =>
                    captureWorkflowEvent("workflow_completion_link_copied", {
                      ...copyAnalyticsProperties,
                      has_utm: utmRows.length > 0,
                      link_type: "public_form_utm",
                      utm_key_count: utmRows.length,
                    })
                  }
                />
              </div>
            ) : null}
          </div>
        </div>
      ) : isDraft ? (
        <div className="px-4 py-4 sm:px-5">
          <p className="text-[13px] leading-relaxed text-[#536170]">
            This form isn&apos;t published yet. Publish it to make the public
            link and embed code ready for sharing. Your UTM defaults below will
            be applied automatically.
          </p>
          <div className="mt-3 rounded-[10px] border border-dashed border-[#CDE5E1] bg-[#EAF6F4] px-4 py-3">
            <div className="flex flex-wrap items-center gap-2 text-[12.5px] text-[#7A8696]">
              <Globe className="size-3.5 text-[#0F766E]" strokeWidth={1.9} />
              <span className="break-all font-mono text-[#A6B0BC]">
                {publicUrl}
              </span>
              <Pill tone="neutral">Available after publishing</Pill>
            </div>
          </div>
          <div className="mt-4 border-t border-[#EEF2F6] pt-4">
            <UtmDefaults
              rows={utmRows}
              editingId={editingUtmId}
              draft={utmDraft}
              setDraft={setUtmDraft}
              onAdd={onAddUtm}
              onEdit={onEditUtm}
              onSave={onSaveUtm}
              onCancel={onCancelUtm}
              onRemove={onRemoveUtm}
              saving={savingUtmDefaults}
            />
          </div>
        </div>
      ) : isArchived && !form.slug ? (
        <p className="px-4 py-4 text-[13px] leading-relaxed text-[#536170] sm:px-5">
          This Online Form is archived and no longer accepts new Starts. Its history and related records are preserved.
        </p>
      ) : (
        <div className="space-y-4 px-4 py-4 sm:px-5">
          {justPublished ? <FormPublishedPayoff /> : null}
          {isPaused || isArchived ? (
            <div className="flex items-start gap-2 rounded-[8px] border border-[#FBE7CF] bg-[#FFF8F0] px-3 py-2.5 text-[12px] leading-relaxed text-[#9A5410]">
              <Pause className="mt-0.5 size-3.5 shrink-0" strokeWidth={2} />
              <span>
                {isPaused
                  ? "This form is paused — the public link shows a not accepting submissions message. Resume to start collecting again."
                  : "This Online Form is archived and no longer accepts new Starts. Its history and related records are preserved."}
              </span>
            </div>
          ) : null}

          <div>
            <p className="mb-1.5 text-[11.5px] font-semibold uppercase tracking-wide text-[#94A3B8]">
              Public link
            </p>
            <CopyField
              value={publicUrl}
              valueToCopy={publicUrl}
              label="link"
              mono
              onCopied={() =>
                captureWorkflowEvent("workflow_completion_link_copied", {
                  ...copyAnalyticsProperties,
                  link_type: "public_form",
                })
              }
            />
          </div>

          <div className="border-t border-[#EEF2F6] pt-4">
            <p className="mb-1.5 text-[11.5px] font-semibold uppercase tracking-wide text-[#94A3B8]">
              Embed code
            </p>
            <EmbedCode
              value={getEmbedCode(form, publicUrl)}
              valueToCopy={getEmbedCode(form, publicUrl)}
            />
          </div>

          <div className="border-t border-[#EEF2F6] pt-4">
            <UtmDefaults
              rows={utmRows}
              editingId={editingUtmId}
              draft={utmDraft}
              setDraft={setUtmDraft}
              onAdd={onAddUtm}
              onEdit={onEditUtm}
              onSave={onSaveUtm}
              onCancel={onCancelUtm}
              onRemove={onRemoveUtm}
              saving={savingUtmDefaults}
            />
            <div className="mt-3">
              <p className="mb-1.5 text-[11.5px] font-semibold uppercase tracking-wide text-[#94A3B8]">
                Generated link with UTM
              </p>
              <CopyField
                value={publicUrl}
                valueToCopy={publicUrl}
                label="UTM link"
                mono
                onCopied={() =>
                  captureWorkflowEvent("workflow_completion_link_copied", {
                    ...copyAnalyticsProperties,
                    has_utm: utmRows.length > 0,
                    link_type: "public_form_utm",
                    utm_key_count: utmRows.length,
                  })
                }
              />
            </div>
          </div>
        </div>
      )}
    </Card>
  );
}

function MobileStickyAction({
  form,
  status,
  publicUrl,
  onFeedback
}: {
  form: OnlineApplicationFormDetail;
  status: Status;
  publicUrl: string;
  onFeedback: (message: string) => void;
}) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) {
      return;
    }

    const timeout = window.setTimeout(() => setCopied(false), 1600);
    return () => window.clearTimeout(timeout);
  }, [copied]);

  async function copyLink() {
    await copyToClipboard({
      value: publicUrl,
      onSuccess: () => {
        captureWorkflowEvent("workflow_completion_link_copied", {
          workflow_area: "online_form",
          route: "/online-forms/[id]",
          online_form_id: form.id,
          package_key: form.packetPackage,
          form_type: "reusable",
          packet_type: "reusable",
          link_type: "public_form",
          response_status: "success",
        });
        setCopied(true);
        onFeedback("Public link copied locally.");
      },
      onError: () => {
        setCopied(false);
        onFeedback("Copy link is unavailable in this browser context.");
      }
    });
  }

  if (status === "Archived") return null;

  return (
    <div className="fixed inset-x-0 bottom-0 z-30 border-t border-[#E8EDF2] bg-white px-4 py-3 lg:hidden">
      {status === "Draft" ? (
        <form action={publishOnlineApplicationForm}>
          <input type="hidden" name="onlineFormId" value={form.id} />
          <SubmitButton icon={Rocket} full>
            Publish &amp; copy link
          </SubmitButton>
        </form>
      ) : status === "Paused" ? (
        <PrimaryButton
          icon={Play}
          full
          onClick={() =>
            onFeedback("Resume form is a local-only affordance for now.")
          }
        >
          Resume form
        </PrimaryButton>
      ) : (
        <PrimaryButton icon={copied ? Check : Copy} full onClick={copyLink}>
          {copied ? "Copied" : "Copy link"}
        </PrimaryButton>
      )}
    </div>
  );
}

function SummaryStat({
  label,
  value,
  tone
}: {
  label: string;
  value: number;
  tone: Tone;
}) {
  return (
    <div className="rounded-[10px] border border-[#E8EDF2] bg-[#FAFBFC] px-3.5 py-3">
      <div className="flex items-center gap-1.5">
        <StatusDot tone={tone} />
        <span className="text-[11.5px] text-[#7A8696]">{label}</span>
      </div>
      <p className="mt-1 text-[20px] font-semibold tracking-[-0.01em] text-[#172033]">
        {value}
      </p>
    </div>
  );
}

function SubmissionsCard({
  form,
  status
}: {
  form: OnlineApplicationFormDetail;
  status: Status;
}) {
  const empty = status === "Draft";

  return (
    <Card>
      <CardHead icon={Inbox} title="Submissions" />
      {empty ? (
        <div className="flex flex-col items-center justify-center px-6 py-10 text-center">
          <span className="mb-3 flex size-10 items-center justify-center rounded-full bg-[#EEF2F6]">
            <Inbox className="size-5 text-[#94A3B8]" strokeWidth={1.8} />
          </span>
          <p className="text-[13px] font-semibold text-[#172033]">
            No submissions yet
          </p>
          <p className="mt-1 max-w-xs text-[12px] leading-relaxed text-[#7A8696]">
            Publish this form and share the link to start collecting merchant
            applications.
          </p>
        </div>
      ) : (
        <div className="px-4 py-4 sm:px-5">
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            <SummaryStat
              label="In progress"
              value={form.submissionsInProgressCount ?? 0}
              tone="amber"
            />
            <SummaryStat
              label="Submitted"
              value={form.submissionsSubmittedCount ?? 0}
              tone="green"
            />
            <SummaryStat
              label="Converted to merchants"
              value={form.submissionsConvertedCount ?? 0}
              tone="teal"
            />
          </div>
          <p className="mt-3 text-[12px] text-[#7A8696]">
            Last submission{" "}
            <span className="font-medium text-[#3B4A5C]">
              {formatDate(form.lastSubmissionAt, "No submissions yet")}
            </span>
          </p>
        </div>
      )}
    </Card>
  );
}

function RequestedDocsCard({
  docs,
  draft,
  saving,
  onAdd,
  onEdit,
  onArchive,
  onDraftChange,
  onSave,
  onCancel
}: {
  docs: RequestedDoc[];
  draft: DocumentDraft | null;
  saving: boolean;
  onAdd: () => void;
  onEdit: (docId: string) => void;
  onArchive: (docId: string) => void;
  onDraftChange: (draft: DocumentDraft) => void;
  onSave: () => void;
  onCancel: () => void;
}) {
  return (
    <Card>
      <CardHead
        icon={FileText}
        title="Initial documents"
        right={
          <button
            type="button"
            onClick={onAdd}
            className="inline-flex items-center gap-1 text-[12px] font-medium text-[#0F766E] hover:text-[#0B5E59]"
          >
            <Plus className="size-3.5" strokeWidth={2.2} />
            Add document
          </button>
        }
      />
      <div className="px-4 py-3 sm:px-5">
        <p className="mb-3 text-[11.5px] leading-relaxed text-[#7A8696]">
          Documents future applicants will be asked to provide.
        </p>
        {draft ? (
          <DocumentRequestShelf
            draft={draft}
            saving={saving}
            helperCopy="Future public sessions use this document request."
            onDraftChange={onDraftChange}
            onSave={onSave}
            onCancel={onCancel}
          />
        ) : null}
        {docs.length === 0 ? (
          <div className="rounded-[8px] border border-dashed border-[#E5EAF0] px-3 py-3 text-[12px] text-[#94A3B8]">
            No initial documents configured.
          </div>
        ) : (
          <div className="divide-y divide-[#F1F4F7]">
            {docs.map((document) => (
              <div
                key={document.id}
                className="flex items-start justify-between gap-2 py-2.5 sm:gap-3"
              >
                <div className="flex min-w-0 flex-1 items-start gap-2.5">
                  <FileText
                    className="mt-0.5 size-3.5 shrink-0 text-[#94A3B8]"
                    strokeWidth={1.9}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex min-w-0 items-center gap-2">
                      <p className="min-w-0 truncate text-[12.5px] font-medium text-[#172033]">
                        {document.name}
                      </p>
                      {document.requirementLevel === "requested" ? (
                        <Pill tone="neutral">Optional</Pill>
                      ) : null}
                    </div>
                    {document.note ? (
                      <p className="text-[11px] text-[#94A3B8]">
                        {document.note}
                      </p>
                    ) : null}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <ItemOverflow
                    groups={[
                      [
                        {
                          label: "Edit requirement",
                          icon: PenLine,
                          onSelect: () => onEdit(document.id)
                        }
                      ],
                      [
                        {
                          label: "Archive requirement",
                          icon: Archive,
                          danger: true,
                          onSelect: () => onArchive(document.id)
                        }
                      ]
                    ]}
                  />
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </Card>
  );
}

function FiservPricingCard({
  pricing,
  pricingContract,
  pricingRevision,
  pricingValues,
  advancedOpen,
  saving,
  dirty,
  onPricingModeChange,
  onPricingFieldChange,
  onAdvancedOpenChange,
  onSave,
  onReset
}: {
  pricing: FiservPricingMode;
  pricingContract: FiservPricingContract;
  pricingRevision?: FiservPricingRevision;
  pricingValues: Record<string, string>;
  advancedOpen: boolean;
  saving: boolean;
  dirty: boolean;
  onPricingModeChange: (pricingMode: FiservPricingMode) => void;
  onPricingFieldChange: (fieldKey: string, value: string) => void;
  onAdvancedOpenChange: (isOpen: boolean) => void;
  onSave: () => void;
  onReset: () => void;
}) {
  const advancedPricingFields =
    getFiservAdvancedPricingFields(pricingContract);
  return (
    <Card>
      <CardHead
        icon={Landmark}
        title="Full Standard pricing"
        right={<Pill tone="teal">{getFiservPricingLabel(pricing)}</Pill>}
      />
      <div className="px-4 py-4 sm:px-5">
        <p className="mb-3 text-[12px] leading-relaxed text-[#7A8696]">
          {pricingRevision
            ? "Configure pricing for new Full Standard Applications started from this form. Core and Advanced pricing appear in merchant review."
            : "Internal pricing configuration for this Full Standard reusable online form. Public pricing disclosure is handled separately in a later release."}
        </p>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          {getFiservPricingModes(pricingRevision).map((pricingMode) => {
            const isSelected = pricing === pricingMode.key;

            return (
              <button
                key={pricingMode.key}
                type="button"
                onClick={() => onPricingModeChange(pricingMode.key)}
                disabled={saving}
                className={cn(
                  "rounded-[10px] border px-3 py-3 text-left transition-colors",
                  isSelected
                    ? "border-[#0F766E] bg-[#EAF6F4] text-[#172033] shadow-[0_0_0_2px_rgba(15,118,110,0.10)]"
                    : "border-[#E5EAF0] bg-white text-[#536170] hover:border-[#C5CCD6] hover:bg-[#FAFBFC]",
                  saving && "cursor-not-allowed opacity-70"
                )}
              >
                <span className="block text-[13px] font-semibold">
                  {pricingMode.label}
                </span>
                <span className="mt-0.5 block text-[11.5px] text-[#94A3B8]">
                  {pricingMode.meta}
                </span>
              </button>
            );
          })}
        </div>

        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
          {getFiservCorePricingFields(pricing, pricingRevision).map((field) => (
            <PricingInput
              key={`${pricing}-${field.key}`}
              label={getFiservPricingFieldLabel(field)}
              value={pricingValues[field.key] ?? ""}
              placeholder={getPricingPlaceholder(field.unit)}
              unit={field.unit}
              disabled={saving}
              onChange={(value) => onPricingFieldChange(field.key, value)}
            />
          ))}
        </div>

        <div className="mt-4 rounded-[9px] border border-[#E5EAF0] bg-[#FAFBFC]">
          <button
            type="button"
            onClick={() => onAdvancedOpenChange(!advancedOpen)}
            aria-expanded={advancedOpen}
            disabled={saving}
            className="flex w-full items-center gap-2.5 px-4 py-3 text-left disabled:cursor-not-allowed disabled:opacity-70"
          >
            <ChevronRight
              className={cn(
                "size-4 shrink-0 text-[#94A3B8] transition-transform",
                advancedOpen && "rotate-90"
              )}
              strokeWidth={2}
            />
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="text-[12.5px] font-medium text-[#172033]">
                Advanced pricing{" "}
                <span className="font-normal text-[#94A3B8]">(optional)</span>
              </span>
              <span className="mt-0.5 text-[11px] text-[#94A3B8]">
                Fine-tune {advancedPricingFields.length} additional fees and rates
              </span>
            </span>
          </button>

          {advancedOpen ? (
            <div className="border-t border-[#EEF2F6] px-4 pb-4 pt-3">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                {advancedPricingFields.map((field) => (
                  <PricingInput
                    key={field.key}
                    label={getFiservPricingFieldLabel(field)}
                    value={pricingValues[field.key] ?? ""}
                    placeholder={getPricingPlaceholder(field.unit)}
                    unit={field.unit}
                    disabled={saving}
                    onChange={(value) => onPricingFieldChange(field.key, value)}
                  />
                ))}
              </div>
            </div>
          ) : null}
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[#EEF2F6] pt-3">
          <p className="text-[11.5px] leading-relaxed text-[#94A3B8]">
            {pricingRevision
              ? "Saving updates pricing for future Applications started from this form."
              : "Saving updates this form's internal pricing configuration."}
          </p>
          <div className="flex flex-wrap gap-2">
            <GhostButton onClick={onReset} disabled={saving}>
              Reset
            </GhostButton>
            <PrimaryButton onClick={onSave} disabled={saving || !dirty}>
              {saving ? "Saving..." : "Save pricing"}
            </PrimaryButton>
          </div>
        </div>
      </div>
    </Card>
  );
}

function PricingInput({
  label,
  value,
  placeholder,
  unit,
  disabled,
  onChange
}: {
  label: string;
  value: string;
  placeholder: string;
  unit: FiservPricingUnit;
  disabled?: boolean;
  onChange: (value: string) => void;
}) {
  const prefix = unit === "currency" ? "$" : null;
  const suffix = unit === "percent" ? "%" : null;

  return (
    <label className="flex flex-col gap-1.5">
      <span className="text-[12px] font-medium text-[#536170]">{label}</span>
      <span className="sr-only">
        {unit === "currency" ? "Amount in dollars" : "Percentage"}
      </span>
      <span className="relative block">
        {prefix ? (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[13px] text-[#94A3B8]"
          >
            {prefix}
          </span>
        ) : null}
        <input
          type="text"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder={placeholder}
          disabled={disabled}
          className={cn(
            "h-9 w-full rounded-[8px] border border-[#DCE3EA] bg-white px-3 font-mono text-[13px] tabular-nums text-[#172033] outline-none transition-colors placeholder:text-[#94A3B8] focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/20 disabled:cursor-not-allowed disabled:bg-[#F8FAFC] disabled:text-[#94A3B8]",
            prefix && "pl-7",
            suffix && "pr-8"
          )}
        />
        {suffix ? (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[13px] text-[#94A3B8]"
          >
            {suffix}
          </span>
        ) : null}
      </span>
    </label>
  );
}

function DocumentRequestShelf({
  draft,
  saving,
  helperCopy,
  onDraftChange,
  onSave,
  onCancel
}: {
  draft: DocumentDraft;
  saving: boolean;
  helperCopy?: string;
  onDraftChange: (draft: DocumentDraft) => void;
  onSave: () => void;
  onCancel: () => void;
}) {
  const required = draft.requirementLevel === "required";

  return (
    <div className="mb-3 rounded-[9px] border border-[#E5EAF0] bg-[#FAFBFC] px-3.5 py-3">
      <p className="text-[13px] font-semibold text-[#172033]">
        {draft.id ? "Edit document" : "Add document"}
      </p>
      {helperCopy ? (
        <p className="mt-1 text-[11.5px] leading-relaxed text-[#7A8696]">
          {helperCopy}
        </p>
      ) : null}
      <label className="mt-3 grid gap-1.5">
        <span className="text-[11px] font-semibold uppercase tracking-[0.03em] text-[#7A8696]">
          Document name
        </span>
        <input
          value={draft.name}
          onChange={(event) =>
            onDraftChange({ ...draft, name: event.target.value })
          }
          placeholder="Last 3 months bank statements"
          className="h-9 rounded-[8px] border border-[#DCE3EA] bg-white px-3 text-[13px] text-[#172033] outline-none transition-colors focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/20"
        />
      </label>
      <button
        type="button"
        onClick={() =>
          onDraftChange({
            ...draft,
            requirementLevel: required ? "requested" : "required"
          })
        }
        className="mt-3 inline-flex items-center gap-2"
        aria-pressed={required}
      >
        <span
          className={cn(
            "relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors",
            required ? "bg-[#0F766E]" : "bg-[#CBD3DD]"
          )}
        >
          <span
            className={cn(
              "absolute size-4 rounded-full bg-white transition-transform",
              required ? "translate-x-[18px]" : "translate-x-0.5"
            )}
          />
        </span>
        <span className="text-[12.5px] font-medium text-[#172033]">Required</span>
      </button>
      <p className="mt-1.5 text-[11.5px] leading-relaxed text-[#7A8696]">
        {required
          ? "Future applicants must upload this before the document request is complete."
          : "Not required. Shown to future applicants, but does not block completion."}
      </p>
      <div className="mt-4 grid grid-cols-2 gap-2 border-t border-[#EEF2F6] pt-3 sm:flex sm:flex-wrap">
        <button
          type="button"
          disabled={saving}
          onClick={onSave}
          className="rounded-[8px] bg-[#0F766E] px-3.5 py-2 text-[12.5px] font-medium text-white hover:bg-[#0B5E59] disabled:cursor-not-allowed disabled:opacity-60"
        >
          {saving ? "Saving..." : "Save"}
        </button>
        <button
          type="button"
          disabled={saving}
          onClick={onCancel}
          className="rounded-[8px] border border-[#E5EAF0] bg-white px-3.5 py-2 text-[12.5px] font-medium text-[#3B4A5C] hover:bg-[#FAFBFC] disabled:cursor-not-allowed disabled:opacity-60"
        >
          Cancel
        </button>
      </div>
    </div>
  );
}

function CollectionCard({ form }: { form: OnlineApplicationFormDetail }) {
  const collection =
    form.packetPackage === "pre_application"
      ? STANDARD_PRE_APPLICATION_COLLECTION
      : form.packetPackage === "fiserv"
        ? FISERV_COLLECTION
        : DEFAULT_COLLECTION;
  const description =
    form.packetPackage === "pre_application"
      ? "This Standard PreApplication collects only the lightweight intake sections the merchant needs to review before submitting."
      : `Based on the ${getPackageLabel(form)} package — this is what the merchant will be asked to complete.`;

  return (
    <Card>
      <CardHead icon={ShieldCheck} title="What this form collects" />
      <div className="px-4 py-4 sm:px-5">
        <p className="mb-3 text-[12px] leading-relaxed text-[#7A8696]">
          {description}
        </p>
        <div className="grid gap-2 sm:grid-cols-2">
          {collection.map((collectionItem) => (
            <div
              key={collectionItem.label}
              className="flex items-start gap-2.5 rounded-[9px] border border-[#EEF2F6] px-3 py-2.5"
            >
              <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-[7px] bg-[#F1F4F7]">
                <collectionItem.icon
                  className="size-3.5 text-[#536170]"
                  strokeWidth={1.9}
                />
              </span>
              <div className="min-w-0">
                <p className="text-[12.5px] font-medium text-[#172033]">
                  {collectionItem.label}
                </p>
                <p className="text-[11.5px] leading-snug text-[#94A3B8]">
                  {collectionItem.note}
                </p>
              </div>
            </div>
          ))}
        </div>
      </div>
    </Card>
  );
}

function Timeline({ items }: { items: TimelineItem[] }) {
  return (
    <ol className="space-y-4">
      {items.map((item, index) => (
        <li key={`${item.label}-${index}`} className="flex gap-3">
          <span
            className={cn(
              "mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full border",
              item.done
                ? "border-[#0F766E] bg-[#0F766E] text-white"
                : "border-[#E5EAF0] bg-white text-[#CBD3DD]"
            )}
          >
            {item.done ? (
              <Check className="size-3" strokeWidth={2.2} />
            ) : (
              <span className="size-1.5 rounded-full bg-current" />
            )}
          </span>
          <div className="min-w-0">
            <p
              className={cn(
                "text-[12.5px] font-medium",
                item.done ? "text-[#172033]" : "text-[#94A3B8]"
              )}
            >
              {item.label}
            </p>
            <p className="text-[11.5px] text-[#94A3B8]">{item.time}</p>
          </div>
        </li>
      ))}
    </ol>
  );
}

function ActivityCard({ items }: { items: TimelineItem[] }) {
  return (
    <Card>
      <CardHead icon={Clock} title="Activity" />
      <div className="px-4 py-5 sm:px-5">
        <Timeline items={items} />
      </div>
    </Card>
  );
}

function SetupCard({ form, onEdit }: {
  form: OnlineApplicationFormDetail;
  onEdit: () => void;
}) {
  const incomplete = form.status !== "archived" && !form.archivedAt && isCanonicalOnlineEntry(form) && !form.slug;
  return (
    <Card>
      <CardHead
        title="Form setup"
        right={form.status === "archived" || form.archivedAt ? null :
          <button
            type="button"
            onClick={isCanonicalOnlineEntry(form) ? onEdit : undefined}
            style={isCanonicalOnlineEntry(form) ? namingFont : undefined}
            className="inline-flex items-center gap-1 text-[12px] font-medium text-[#0F766E] hover:text-[#0B5E59]"
          >
            {isCanonicalOnlineEntry(form) ? <><PenLine className="size-3.5" strokeWidth={2} />Edit form details</> : "Edit"}
          </button>
        }
      />
      <div className="px-4 py-3 sm:px-5">
        <div className="space-y-0.5">
          <FieldRow label="Internal name" muted={incomplete && !form.name}>
            {incomplete ? form.name || "Not set" : form.name}
          </FieldRow>
          <FieldRow label="Public title" muted={incomplete && !form.publicTitle}>
            {form.publicTitle ?? (incomplete ? "Not set" : "Public title not set")}
          </FieldRow>
          <FieldRow label="Package">
            {formatPacketPackage(form.packetPackage)}
          </FieldRow>
          <FieldRow label="Pricing">{formatPricing(form)}</FieldRow>
          <FieldRow label="Assigned agent">{formatOwner(form)}</FieldRow>
        </div>
      </div>
    </Card>
  );
}

function RecordCard({ form }: { form: OnlineApplicationFormDetail }) {
  return (
    <Card>
      <CardHead title="Record" />
      <div className="px-4 py-3 sm:px-5">
        <div className="space-y-0.5">
          <FieldRow label="Form ID">
            <span className="font-mono text-[11.5px]">{form.id}</span>
          </FieldRow>
          <FieldRow label="Slug">
            <span className="font-mono text-[11.5px]">{form.slug}</span>
          </FieldRow>
          <FieldRow label="Created" muted>
            {formatDate(form.createdAt)}
          </FieldRow>
          <FieldRow label="Last updated" muted>
            {formatDate(form.updatedAt)}
          </FieldRow>
          <FieldRow label="Published" muted>
            {formatDate(form.publishedAt, "Not published")}
          </FieldRow>
        </div>
      </div>
    </Card>
  );
}

export function OnlineFormDetailManagement({
  form: persistedForm,
  documentRequestRows
}: OnlineFormDetailManagementProps) {
  const router = useRouter();
  const naming = useCanonicalFormNaming({ id: persistedForm.id, internalName: persistedForm.name,
    publicTitle: persistedForm.publicTitle ?? "", slug: persistedForm.slug, status: persistedForm.status,
    revision: persistedForm.namingRevision });
  const form = useMemo(() => persistedForm.archivedAt || persistedForm.status === "archived"
    ? { ...persistedForm, status: "archived" as const } : isCanonicalOnlineEntry(persistedForm) ? { ...persistedForm, name: naming.state.internalName,
    publicTitle: naming.state.publicTitle || persistedForm.publicTitle,
    slug: naming.state.slug, status: naming.state.status } : persistedForm, [persistedForm, naming.state]);
  const showNaming = form.status !== "archived" && isCanonicalOnlineEntry(form) && naming.visible;
  const [documentActionPending, startDocumentTransition] = useTransition();
  const [previewStatus, setStatus] = useState<Status>(() => formatStatus(form.status));
  const status = form.status === "archived" ? "Archived" : isCanonicalOnlineEntry(form) ? formatStatus(form.status) : previewStatus;
  const [actionFeedback, setActionFeedback] = useState<string | null>(null);
  const [currentOrigin, setCurrentOrigin] = useState<string | null>(null);
  const [savingUtmDefaults, setSavingUtmDefaults] = useState(false);
  const [savingFiservPricing, setSavingFiservPricing] = useState(false);
  const [editingFiservPricing, setEditingFiservPricing] = useState(false);
  const [expectedPricingData, setExpectedPricingData] = useState(form.pricingData);
  const [savedFiservPricingDraft, setSavedFiservPricingDraft] = useState(() =>
    getFiservPricingDraftFromData(form.pricingData)
  );
  const [fiservPricing, setFiservPricing] = useState<FiservPricingMode>(
    () => savedFiservPricingDraft.pricing
  );
  const [fiservPricingValues, setFiservPricingValues] = useState(
    () => savedFiservPricingDraft.values
  );
  const fiservPricingContract = savedFiservPricingDraft.pricingContract;
  const pricingRevision = savedFiservPricingDraft.pricingRevision;
  const modelDrafts = useRef<Partial<Record<FiservPricingMode, FiservPricingDraft>>>({});
  const [fiservAdvancedOpen, setFiservAdvancedOpen] = useState(false);
  const [utmRows, setUtmRows] = useState<UtmRow[]>(() =>
    getInitialUtmRows(form)
  );
  const [editingUtmId, setEditingUtmId] = useState<string | null>(null);
  const [utmDraft, setUtmDraft] = useState({ key: "", value: "" });
  const [requestedDocs, setRequestedDocs] = useState<RequestedDoc[]>(() =>
    getRequestedDocsFromRows(documentRequestRows)
  );
  const [documentDraft, setDocumentDraft] = useState<DocumentDraft | null>(null);
  const publicUrl = useMemo(
    () =>
      form.slug ? getAbsoluteOnlineFormPublicUrl({
        origin: currentOrigin,
        slug: form.slug,
        utmParams: utmRows
      }) : "",
    [currentOrigin, form.slug, utmRows]
  );
	  const activityItems = useMemo(
    () =>
      getActivityItems({
        form,
        status,
        utmRows,
        requestedDocs
      }),
	    [form, requestedDocs, status, utmRows]
	  );
  const fiservPricingDirty =
    getFiservPricingDraftSignature({
      pricing: fiservPricing,
      pricingContract: fiservPricingContract,
      pricingRevision,
      values: fiservPricingValues,
    }) !== getFiservPricingDraftSignature(savedFiservPricingDraft);
  useEffect(() => {
    if (!editingFiservPricing && !savingFiservPricing && !fiservPricingDirty) {
      const draft = getFiservPricingDraftFromData(form.pricingData);
      setExpectedPricingData(form.pricingData);
      setSavedFiservPricingDraft(draft);
      setFiservPricing(draft.pricing);
      setFiservPricingValues(draft.values);
      modelDrafts.current = {};
    }
  }, [form.pricingData]); // eslint-disable-line react-hooks/exhaustive-deps
  const pageContext = useMemo(() => {
    const cappedDocs = capAssistantPageContextItems(
      requestedDocs,
      ASSISTANT_DOCUMENT_REQUEST_LIMIT
    );
    const publicLinkVisible = status !== "Draft";

    return createAssistantPageContextSnapshot({
      route: `/online-forms/${form.id}`,
      routePattern: "/online-forms/[id]",
      pageType: "online_form_detail",
      pageTitle: form.name,
      workspace: "online_forms",
      sections: [
        {
          label: "Public link & embed",
          summary: publicLinkVisible
            ? "Public link and embed code are visible"
            : "Publish this form to make the public link and embed code ready"
        },
        {
          label: "UTM defaults",
          summary:
            utmRows.length > 0
              ? `${utmRows.length} UTM default key${utmRows.length === 1 ? "" : "s"} configured: ${utmRows.map((row) => row.key).join(", ")}`
              : "No UTM defaults configured"
        },
        {
          label: "Documents",
          summary: `${requestedDocs.length} requested document row${requestedDocs.length === 1 ? "" : "s"}`
        }
      ],
      currentRecord: {
        type: "online_form",
        id: form.id,
        title: form.name,
        summary: form.publicTitle ?? "Public title not set",
        status,
        package: getPackageLabel(form),
        href: `/online-forms/${form.id}`,
        fields: [
          { label: "Owner", value: formatOwner(form) },
          { label: "Pricing", value: formatPricing(form) },
          { label: "Published", value: formatDate(form.publishedAt, "Not published") },
          { label: "Last submission", value: formatDate(form.lastSubmissionAt, "No submissions yet") }
        ]
      },
      documents: {
        counts: {
          requestedDocumentCount: requestedDocs.length
        },
        requests: cappedDocs.items.map((document) => ({
          name: document.name,
          status:
            document.requirementLevel === "required" ? "Required" : "Optional",
          required: document.requirementLevel === "required",
          actions: [
            {
              label: document.local ? "Save document request" : "Edit document request",
              kind: "edit_document_request",
              disabled: documentActionPending,
              disabledReason: documentActionPending ? "Document action is pending" : undefined
            }
          ]
        }))
      },
      links: publicLinkVisible
        ? [
            {
              label: "Public form link",
              href: publicUrl,
              kind: "public"
            }
          ]
        : [],
      actions: [
        {
          label:
            status === "Draft"
              ? "Publish & copy link"
              : status === "Paused"
                ? "Resume form"
                : "Copy link",
          kind: status === "Draft" ? "publish" : "copy_link",
          href: publicLinkVisible ? publicUrl : undefined,
          disabled: status === "Paused",
          disabledReason:
            status === "Paused"
              ? "Resume form is a local-only affordance for now"
              : undefined
        },
        ...(publicLinkVisible
          ? [
              {
                label: "Copy embed code",
                kind: "copy_embed",
                href: publicUrl
              }
            ]
          : []),
        {
          label: "Save UTM defaults",
          kind: "save",
          disabled: savingUtmDefaults,
          disabledReason: savingUtmDefaults ? "UTM defaults are saving" : undefined
        },
        {
          label: "Save pricing",
          kind: "save",
          disabled: savingFiservPricing || !fiservPricingDirty,
          disabledReason: !fiservPricingDirty
            ? "No pricing changes to save"
            : savingFiservPricing
              ? "Pricing is saving"
              : undefined
        }
      ],
      pageCopy: activityItems.slice(0, 5).map((item) => `${item.label}: ${item.time}`),
      limits: {
        documentRequestsLimit: ASSISTANT_DOCUMENT_REQUEST_LIMIT,
        documentRequestsTotal: cappedDocs.total,
        truncated: cappedDocs.truncated
      }
    });
  }, [
    activityItems,
    documentActionPending,
    fiservPricingDirty,
    form,
    publicUrl,
    requestedDocs,
    savingFiservPricing,
    savingUtmDefaults,
    status,
    utmRows
  ]);

  useAssistantPageContextRegistration(pageContext);

  useEffect(() => {
    setCurrentOrigin(window.location.origin);
  }, []);

  useEffect(() => {
    captureWorkflowEvent("workflow_online_form_opened", {
      workflow_area: "online_form",
      route: "/online-forms/[id]",
      online_form_id: form.id,
      package_key: form.packetPackage,
      form_type: "reusable",
      packet_type: "reusable",
      pricing_mode:
        form.packetPackage === "fiserv" ? savedFiservPricingDraft.pricing : undefined,
      status: form.status,
    });
  }, [form.id, form.packetPackage, form.status, savedFiservPricingDraft.pricing]);

  useEffect(() => {
    const nextPricing = getFiservPricingDraftFromData(form.pricingData);
    modelDrafts.current = {};
    setSavedFiservPricingDraft(nextPricing);
    setFiservPricing(nextPricing.pricing);
    setFiservPricingValues(nextPricing.values);
  }, [form.pricingData]);

  useEffect(() => {
    setRequestedDocs(getRequestedDocsFromRows(documentRequestRows));
  }, [documentRequestRows]);

  function showFeedback(message: string) {
    setActionFeedback(message);
    window.setTimeout(() => setActionFeedback(null), 1800);
  }

  async function persistUtmRows(nextRows: UtmRow[]) {
    const formData = new FormData();
    formData.set("onlineFormId", form.id);
    formData.set(
      "defaultUtmParams",
      JSON.stringify(getUtmParamsFromRows(nextRows))
    );

    setSavingUtmDefaults(true);

    try {
      const result = await updateOnlineApplicationFormUtmDefaults(formData);

      if (result.error) {
        showFeedback(result.error);
        return false;
      }

      setUtmRows(getUtmRowsFromParams(result.defaultUtmParams));
      captureWorkflowEvent("workflow_online_form_utm_saved", {
        workflow_area: "online_form",
        route: "/online-forms/[id]",
        online_form_id: form.id,
        package_key: form.packetPackage,
        form_type: "reusable",
        packet_type: "reusable",
        has_utm: Object.keys(result.defaultUtmParams).length > 0,
        response_status: "success",
        utm_key_count: Object.keys(result.defaultUtmParams).length,
      });
      showFeedback("UTM defaults saved.");
      return true;
    } finally {
      setSavingUtmDefaults(false);
    }
  }

  function selectFiservPricingMode(pricingMode: FiservPricingMode) {
    setFiservPricing(pricingMode);
    const next = switchFiservPricingDraft({ pricing: fiservPricing, pricingContract: fiservPricingContract, pricingRevision, values: fiservPricingValues }, pricingMode, modelDrafts.current);
    modelDrafts.current = next.modelDrafts;
    setFiservPricingValues(next.draft.values);
  }

  function setFiservPricingFieldValue(fieldKey: string, value: string) {
    setFiservPricingValues((currentValues) => ({
      ...currentValues,
      [fieldKey]: value,
    }));
  }

  function resetFiservPricing() {
    modelDrafts.current = {};
    setFiservPricing(savedFiservPricingDraft.pricing);
    setFiservPricingValues(savedFiservPricingDraft.values);
    setEditingFiservPricing(false);
  }

  async function saveFiservPricing() {
    const pricingPayload = getFiservPricingPayload(
      fiservPricing,
      fiservPricingValues,
      fiservPricingContract,
      pricingRevision,
    );

    setSavingFiservPricing(true);

    try {
      const result = await updateFiservOnlineFormPricing({
        onlineFormId: form.id,
        pricing: pricingPayload,
        expectedPricingData,
      });

      if (result.error) {
        showFeedback(result.error);
        return;
      }

      modelDrafts.current = {};
      setExpectedPricingData(result.pricingData!);
      setEditingFiservPricing(false);
      setSavedFiservPricingDraft({
        pricing: fiservPricing,
        pricingContract: fiservPricingContract,
        pricingRevision,
        values: fiservPricingValues,
      });
      captureWorkflowEvent("workflow_pricing_saved", {
        workflow_area: "online_form",
        route: "/online-forms/[id]",
        online_form_id: form.id,
        package_key: form.packetPackage,
        form_type: "reusable",
        packet_type: "reusable",
        pricing_mode: fiservPricing,
        changed_field_count: getChangedFiservPricingFieldCount(
          fiservPricing,
          fiservPricingContract,
          fiservPricingValues,
          savedFiservPricingDraft.values,
          pricingRevision,
        ),
        response_status: "success",
      });
      showFeedback("Full Standard pricing saved.");
      router.refresh();
    } catch {
      showFeedback("Pricing save could not be confirmed. Reload the form to check its saved pricing before trying again.");
    } finally {
      setSavingFiservPricing(false);
    }
  }

  function addUtmRow() {
    const nextId = `local-utm-${Date.now()}`;
    setUtmRows((currentRows) => [
      ...currentRows,
      { id: nextId, key: "utm_term", value: "local-value", local: true }
    ]);
    setEditingUtmId(nextId);
    setUtmDraft({ key: "utm_term", value: "local-value" });
    showFeedback("UTM parameter added locally.");
  }

  function editUtmRow(row: UtmRow) {
    setEditingUtmId(row.id);
    setUtmDraft({ key: row.key, value: row.value });
  }

  async function saveUtmRow() {
    if (!editingUtmId) {
      return;
    }

    const nextKey = utmDraft.key.trim() || "utm_parameter";
    const nextValue = utmDraft.value.trim() || "not_configured";
    const nextRows = utmRows.map((row) =>
      row.id === editingUtmId
        ? {
            ...row,
            key: nextKey,
            value: nextValue,
            local: row.local || row.id.startsWith("local-utm-")
          }
        : row
    );
    const saved = await persistUtmRows(nextRows);

    if (!saved) {
      return;
    }

    setEditingUtmId(null);
    setUtmDraft({ key: "", value: "" });
  }

  async function removeUtmRow(rowId: string) {
    const nextRows = utmRows.filter((row) => row.id !== rowId);
    const saved = await persistUtmRows(nextRows);

    if (!saved) {
      return;
    }

    if (editingUtmId === rowId) {
      setEditingUtmId(null);
      setUtmDraft({ key: "", value: "" });
    }
  }

  function cancelUtmEdit() {
    const editingRow = utmRows.find((row) => row.id === editingUtmId);

    if (editingRow?.local && editingRow.key === "utm_term") {
      setUtmRows((currentRows) =>
        currentRows.filter((row) => row.id !== editingRow.id)
      );
    }

    setEditingUtmId(null);
    setUtmDraft({ key: "", value: "" });
  }

  function addRequestedDoc() {
    setDocumentDraft({
      name: "",
      requirementLevel: "requested"
    });
  }

  function editRequestedDoc(docId: string) {
    const document = requestedDocs.find((doc) => doc.id === docId);

    if (!document) {
      return;
    }

    setDocumentDraft({
      id: document.id,
      name: document.name,
      requirementLevel: document.requirementLevel
    });
  }

  function archiveRequestedDoc(docId: string) {
    startDocumentTransition(() => {
      void (async () => {
        const result = await removeDocumentRequestRowAction({
          scopeType: "online_form",
          scopeId: form.id,
          rowId: docId,
        });

        if (result.error) {
          showFeedback(result.error);
          return;
        }

        showFeedback("Document requirement archived.");
        router.refresh();
      })();
    });
  }

  function saveRequestedDoc() {
    if (!documentDraft) {
      return;
    }

    startDocumentTransition(() => {
      void (async () => {
        const result = documentDraft.id
          ? await updateDocumentRequestRowAction({
              scopeType: "online_form",
              scopeId: form.id,
              rowId: documentDraft.id,
              label: documentDraft.name,
              requirementLevel: documentDraft.requirementLevel,
            })
          : await createDocumentRequestRowAction({
              scopeType: "online_form",
              scopeId: form.id,
              label: documentDraft.name,
              requirementLevel: documentDraft.requirementLevel,
            });

        if (result.error) {
          showFeedback(result.error);
          return;
        }

        setDocumentDraft(null);
        showFeedback(
          documentDraft.id
            ? "Document requirement updated."
            : "Document requirement added."
        );
        router.refresh();
      })();
    });
  }

  return (
    <main className={cn(pricingStyles.root, "min-h-full bg-[#FCFCFD]")}>
      <FormHeader
        form={form}
        status={status}
        setStatus={setStatus}
        publicUrl={publicUrl}
        onFeedback={showFeedback}
      />

      <div className="mx-auto max-w-[1100px] px-4 pb-28 pt-5 md:px-6 lg:pb-16">
        {actionFeedback ? (
          <div className="mb-4 rounded-[10px] border border-[#CDE5E1] bg-[#EAF6F4] px-3.5 py-2 text-[12.5px] font-medium text-[#0F766E]">
            {actionFeedback}
          </div>
        ) : null}

        <div className="grid gap-4 lg:grid-cols-[1fr_320px] lg:gap-6">
          <div className="min-w-0 space-y-4">
            <LinkEmbedCard
              form={form}
              status={status}
              publicUrl={publicUrl}
              utmRows={utmRows}
              editingUtmId={editingUtmId}
              utmDraft={utmDraft}
              setUtmDraft={setUtmDraft}
              onAddUtm={addUtmRow}
              onEditUtm={editUtmRow}
              onSaveUtm={saveUtmRow}
              onCancelUtm={cancelUtmEdit}
              onRemoveUtm={removeUtmRow}
              savingUtmDefaults={savingUtmDefaults}
              justPublished={naming.justPublished}
              namingEditor={showNaming ? <CanonicalFormNamingEditor values={naming.values}
                errors={naming.errors} error={naming.error} pending={naming.pending} editing={!!form.slug}
                publicUrl={form.slug ? publicUrl : currentOrigin ?? ""} onChange={naming.change}
                onSave={naming.save} onCancel={naming.cancel} /> : undefined}
            />
            {form.packetPackage === "fiserv" && form.processorTarget === "fiserv" ? (
              pricingRevision ? <Card>
                <CardHead icon={Landmark} title="Pricing" right={editingFiservPricing ? (
                  <div className="flex items-center gap-3">
                    <GhostButton onClick={resetFiservPricing} disabled={savingFiservPricing}>Cancel</GhostButton>
                    <PrimaryButton onClick={saveFiservPricing} disabled={savingFiservPricing || Boolean(validateFiservPricingPayload(getFiservPricingPayload(fiservPricing, fiservPricingValues, fiservPricingContract, pricingRevision)).error)}>
                      {savingFiservPricing ? "Saving…" : "Save changes"}
                    </PrimaryButton>
                  </div>
                ) : status !== "Archived" ? <GhostButton onClick={() => setEditingFiservPricing(true)}>Edit pricing</GhostButton> : undefined} />
                <div className="px-4 py-4 sm:px-5">
                  <ApplicationPricingSection
                    draft={{ pricing: fiservPricing, pricingContract: fiservPricingContract, pricingRevision, values: fiservPricingValues }}
                    committed={savedFiservPricingDraft} modelDrafts={modelDrafts.current}
                    editing={editingFiservPricing} disabled={savingFiservPricing}
                    caption="Saved form pricing · Used for future Applications"
                    updatedLabel={formatOperationalTimestamp(form.updatedAt)} setup={DEFAULT_FISERV_SETUP}
                    onChange={setFiservPricingFieldValue} onModeChange={selectFiservPricingMode}
                  />
                </div>
              </Card> : <FiservPricingCard
                pricing={fiservPricing}
                pricingContract={fiservPricingContract}
                pricingRevision={pricingRevision}
                pricingValues={fiservPricingValues}
                advancedOpen={fiservAdvancedOpen}
                saving={savingFiservPricing}
                dirty={fiservPricingDirty}
                onPricingModeChange={selectFiservPricingMode}
                onPricingFieldChange={setFiservPricingFieldValue}
                onAdvancedOpenChange={setFiservAdvancedOpen}
                onSave={saveFiservPricing}
                onReset={resetFiservPricing}
              />
            ) : null}
            {status === "Draft" ? null : (
            <SubmissionsCard
              form={form}
              status={status}
            />
            )}
            <RequestedDocsCard
              docs={requestedDocs}
              draft={documentDraft}
              saving={documentActionPending}
              onAdd={addRequestedDoc}
              onEdit={editRequestedDoc}
              onArchive={archiveRequestedDoc}
              onDraftChange={setDocumentDraft}
              onSave={saveRequestedDoc}
              onCancel={() => setDocumentDraft(null)}
            />
            <CollectionCard form={form} />
            <ActivityCard items={activityItems} />
          </div>

          <aside className="space-y-4">
            <SetupCard form={form} onEdit={naming.edit} />
            <RecordCard form={form} />
          </aside>
        </div>
      </div>
      {showNaming ? <div className="fixed inset-x-0 bottom-0 z-30 border-t border-[#E8EDF2] bg-white px-4 py-3 lg:hidden">
        <CanonicalFormNamingButton values={naming.values} error={naming.error} pending={naming.pending}
          editing={!!form.slug} onSave={naming.save} full />
      </div> : <MobileStickyAction
        form={form}
        status={status}
        publicUrl={publicUrl}
        onFeedback={showFeedback}
      />}
    </main>
  );
}
