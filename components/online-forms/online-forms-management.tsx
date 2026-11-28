"use client";

import { operationalDayKey, formatOperationalTimestamp } from "@/lib/datetime";
import { CanonicalOnlineFormCreate } from "./canonical-online-form-create";
import {
  useEffect,
  useCallback,
  useTransition,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from "react";
import { useFormStatus, createPortal } from "react-dom";
import { OnlineFormArchiveMenu } from "./online-form-archive-menu";
import { ArchiveOnlineFormModal } from "./archive-online-form-modal";
import { archiveOnlineForm } from "@/modules/online-forms/form-archive-actions";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Check,
  Copy,
  ExternalLink,
  Globe,
  Rocket,
  Search,
  type LucideIcon,
} from "lucide-react";

import { publishOnlineApplicationForm } from "@/modules/online-forms/actions";
import { useAssistantPageContextRegistration } from "@/components/dashboard/assistant-page-context-provider";
import { useWorkspaceNarrow } from "@/components/dashboard/use-workspace-narrow";
import type { OnlineApplicationFormManagementRow } from "@/modules/online-forms/queries";
import { getAbsoluteOnlineFormPublicUrl } from "@/modules/online-forms/public-url";
import { getRuntimePackageDisplayName } from "@/modules/package-policy";
import { cn } from "@/lib/utils";
import {
  ASSISTANT_VISIBLE_FIELD_LIMIT,
  ASSISTANT_VISIBLE_RECORD_LIMIT,
  type AssistantVisibleField,
  capAssistantPageContextItems,
  createAssistantPageContextSnapshot,
} from "@/modules/assistant/page-context-snapshot";

import { ListPageHeader } from "@/components/lists/list-page-header";
import {
  ListControlRow,
  ListQuickView,
  ListDateControl,
  ListFiltersButton,
  ListFilterChip,
  type ListFilterDimension,
} from "@/components/lists/list-controls";
import {
  listTableClass,
  listTableHeadingClass,
  listTableRowClass,
} from "@/components/lists/list-presentation";
import {
  DEFAULT_LIST_DATE_RANGE,
  listDateLabel,
  type ListDateRange,
} from "@/lib/list-date-range";
import {
  filterOnlineForms,
  onlineFormListOwner,
  type OnlineFormQuickView,
  type OnlineFormFilterKey,
  type OnlineFormListFilter,
} from "@/modules/online-forms/list-filters";

type OnlineFormsManagementProps = {
  forms: OnlineApplicationFormManagementRow[];
  canArchive?: boolean;
};

type ArchiveHandler = (
  form: OnlineApplicationFormManagementRow,
  trigger: HTMLButtonElement | null,
) => void;

type Status = "Draft" | "Published" | "Paused" | "Archived";
type Tone = "neutral" | "blue" | "green" | "amber" | "teal" | "red";
type FormView = OnlineFormQuickView;

function assistantVisibleField(
  label: string,
  value: string | null | undefined,
  kind?: AssistantVisibleField["kind"],
): AssistantVisibleField | null {
  const safeValue = value?.trim();

  if (!safeValue) {
    return null;
  }

  return {
    label,
    value: safeValue,
    ...(kind ? { kind } : {}),
  };
}

function compactAssistantVisibleFields(
  fields: Array<AssistantVisibleField | null | undefined>,
) {
  return fields
    .filter((field): field is AssistantVisibleField => Boolean(field))
    .slice(0, ASSISTANT_VISIBLE_FIELD_LIMIT);
}

const serif = {
  fontFamily: "var(--font-fraunces), Georgia, 'Times New Roman', serif",
};

const PILL: Record<Tone, string> = {
  neutral: "bg-[#F1F4F7] text-[#536170]",
  blue: "bg-[#EAF2FF] text-[#2563A8]",
  green: "bg-[#E9F8EE] text-[#1B7F45]",
  amber: "bg-[#FFF3E9] text-[#B45309]",
  teal: "bg-[#EAF6F4] text-[#0F766E]",
  red: "bg-[#FDECEC] text-[#B42318]",
};

const DOT_TONE: Record<Tone, string> = {
  neutral: "bg-[#94A3B8]",
  blue: "bg-[#2563A8]",
  green: "bg-[#1B7F45]",
  amber: "bg-[#B45309]",
  teal: "bg-[#0F766E]",
  red: "bg-[#B42318]",
};

const STATUS_TABS: FormView[] = ["All", "Published", "Draft"];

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
    archived: "Archived",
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
  return getRuntimePackageDisplayName(
    packetPackage,
    humanizeKey(packetPackage),
  );
}

function formatDate(date: Date | null) {
  if (!date) {
    return "Not published";
  }

  return formatOperationalTimestamp(
    new Date(date),
    {
      month: "short",
      day: "numeric",
      year: "numeric",
    },
    { includeZoneSuffix: false },
  );
}

const formatOwner = onlineFormListOwner;

function StatusText({ status }: { status: Status }) {
  return (
    <span
      className={cn(
        "whitespace-nowrap text-[12.5px] font-medium",
        status === "Published"
          ? "text-[#1B7F45]"
          : status === "Archived"
            ? "text-[#7A8696]"
            : status === "Paused"
              ? "text-[#B45309]"
              : "text-[#2B3A4D]",
      )}
    >
      {status}
    </span>
  );
}

function Pill({
  tone = "neutral",
  children,
}: {
  tone?: Tone;
  children: ReactNode;
}) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium",
        PILL[tone],
      )}
    >
      {children}
    </span>
  );
}

function StatusDot({ tone }: { tone: Tone }) {
  return (
    <span className={cn("size-2 shrink-0 rounded-full", DOT_TONE[tone])} />
  );
}

function StatusBadge({ status }: { status: Status }) {
  const tone = statusTone(status);

  return (
    <Pill tone={tone}>
      <StatusDot tone={tone} />
      {status}
    </Pill>
  );
}

function SubmitButton({
  children,
  className,
  icon: Icon,
}: {
  children: ReactNode;
  className: string;
  icon?: LucideIcon;
}) {
  const { pending } = useFormStatus();

  return (
    <button type="submit" disabled={pending} className={className}>
      {Icon ? <Icon className="size-3.5" strokeWidth={2} /> : null}
      {pending ? "Saving..." : children}
    </button>
  );
}

function PrimaryButton({
  icon: Icon,
  children,
  full,
  size = "md",
  onClick,
}: {
  icon?: LucideIcon;
  children: ReactNode;
  full?: boolean;
  size?: "sm" | "md";
  onClick?: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-[8px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]/40",
        full
          ? "bg-[#0F766E] text-white hover:bg-[#0B5E59]"
          : "text-[#527C79] hover:bg-[#EAF6F4] hover:text-[#0B5E59]",
        size === "sm" ? "px-3 py-1.5 text-[12px]" : "px-3.5 py-2 text-[12.5px]",
        full && "w-full py-2.5",
      )}
    >
      {Icon ? <Icon className="size-3.5" strokeWidth={2} /> : null}
      {children}
    </button>
  );
}

function GhostButton({
  icon: Icon,
  children,
  full,
  onClick,
}: {
  icon?: LucideIcon;
  children: ReactNode;
  full?: boolean;
  onClick?: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-[8px] px-3 py-2 text-[12.5px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]/40",
        full
          ? "border border-[#E5EAF0] bg-white text-[#3B4A5C] hover:border-[#C5CCD6] hover:bg-[#FAFBFC]"
          : "text-[#7A8696] hover:bg-[#F5F7FA]",
        full && "w-full",
      )}
    >
      {Icon ? <Icon className="size-3.5" strokeWidth={2} /> : null}
      {children}
    </button>
  );
}

function PrimaryAction({
  form,
  copiedFormId,
  onCopy,
  onOpen,
  full,
  size = "sm",
}: {
  form: OnlineApplicationFormManagementRow;
  copiedFormId: string | null;
  onCopy: (form: OnlineApplicationFormManagementRow) => void;
  onOpen: (formId: string) => void;
  full?: boolean;
  size?: "sm" | "md";
}) {
  const status = formatStatus(form.status);

  if (status === "Archived" || status === "Paused") {
    return (
      <GhostButton
        icon={ExternalLink}
        full={full}
        onClick={() => onOpen(form.id)}
      >
        {full ? "View details" : "View"}
      </GhostButton>
    );
  }

  if (!form.slug) {
    return (
      <PrimaryButton
        icon={Rocket}
        full={full}
        size={size}
        onClick={() => onOpen(form.id)}
      >
        Complete form setup
      </PrimaryButton>
    );
  }

  if (status === "Draft") {
    return (
      <form
        action={publishOnlineApplicationForm}
        className={cn(full && "w-full")}
      >
        <input type="hidden" name="onlineFormId" value={form.id} />
        <SubmitButton
          icon={Rocket}
          className={cn(
            "inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-[8px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]/40",
            full
              ? "bg-[#0F766E] text-white hover:bg-[#0B5E59]"
              : "text-[#527C79] hover:bg-[#EAF6F4] hover:text-[#0B5E59]",
            size === "sm"
              ? "px-3 py-1.5 text-[12px]"
              : "px-3.5 py-2 text-[12.5px]",
            full && "w-full py-2.5",
          )}
        >
          {full ? "Publish & copy link" : "Publish"}
        </SubmitButton>
      </form>
    );
  }

  return (
    <button
      type="button"
      onClick={() => onCopy(form)}
      className={cn(
        "inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-[8px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]/40",
        size === "sm" ? "px-3 py-1.5 text-[12px]" : "px-3.5 py-2 text-[12.5px]",
        full
          ? "bg-[#0F766E] text-white hover:bg-[#0B5E59]"
          : "text-[#527C79] hover:bg-[#EAF6F4] hover:text-[#0B5E59]",
        full && "w-full py-2.5",
      )}
    >
      {copiedFormId === form.id ? (
        <Check className="size-3.5" strokeWidth={2.4} />
      ) : (
        <Copy className="size-3.5" strokeWidth={2} />
      )}
      {copiedFormId === form.id ? "Copied" : "Copy link"}
    </button>
  );
}

function SubmissionsSummary({
  form,
}: {
  form: OnlineApplicationFormManagementRow;
}) {
  const submitted = form.submissionsSubmittedCount ?? 0;

  if (submitted === 0) {
    return (
      <span className="text-[12px] text-[#A6B0BC]">No submissions yet</span>
    );
  }

  return (
    <span className="whitespace-nowrap text-[12px] text-[#536170]">
      <span className="font-medium text-[#172033]">{submitted}</span> submitted
    </span>
  );
}

function EmptyState() {
  return (
    <div className="flex flex-col items-center justify-center rounded-[12px] border border-dashed border-[#D7DEE7] bg-white px-6 py-16 text-center">
      <span className="mb-4 flex size-12 items-center justify-center rounded-full bg-[#EAF6F4]">
        <Globe className="size-6 text-[#0F766E]" strokeWidth={1.7} />
      </span>
      <h2
        style={serif}
        className="text-[20px] font-medium tracking-[-0.01em] text-[#172033]"
      >
        Create your first online form
      </h2>
      <p className="mt-2 max-w-md text-[13px] leading-relaxed text-[#7A8696]">
        Create an online form, then complete its setup in the form workspace.
      </p>
      <div className="mt-5">
        <CanonicalOnlineFormCreate empty />
      </div>
    </div>
  );
}

function NoResults({ onClear }: { onClear: () => void }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-[12px] border border-[#E5EAF0] bg-white px-6 py-14 text-center">
      <span className="mb-3 flex size-10 items-center justify-center rounded-full bg-[#EEF2F6]">
        <Search className="size-5 text-[#94A3B8]" strokeWidth={1.8} />
      </span>
      <p className="text-[13px] font-semibold text-[#172033]">
        No forms match your filters
      </p>
      <p className="mt-1 text-[12px] text-[#7A8696]">
        Try a wider date range or clear the filters.
      </p>
      <button
        type="button"
        onClick={onClear}
        className="mt-4 text-[12.5px] font-medium text-[#0F766E] hover:text-[#0B5E59]"
      >
        Clear filters
      </button>
    </div>
  );
}

function FormsTable({
  forms,
  copiedFormId,
  onCopy,
  onOpen,
  onArchive,
}: {
  forms: OnlineApplicationFormManagementRow[];
  copiedFormId: string | null;
  onCopy: (form: OnlineApplicationFormManagementRow) => void;
  onOpen: (formId: string) => void;
  onArchive?: ArchiveHandler;
}) {
  return (
    <div className="-mx-4 overflow-x-auto sm:-mx-5">
      <table className={listTableClass}>
        <thead className="sticky top-0 z-10 bg-white">
          <tr className={cn("whitespace-nowrap", listTableHeadingClass)}>
            <th scope="col" className="pb-2.5 pl-4 pr-2 pt-4 font-medium">
              Form
            </th>
            <th scope="col" className="px-3 pb-2.5 pt-4 font-medium">
              Status
            </th>
            <th scope="col" className="px-3 pb-2.5 pt-4 font-medium">
              Submissions
            </th>
            <th scope="col" className="px-3 pb-2.5 pt-4 font-medium">
              Owner
            </th>
            <th scope="col" className="px-3 pb-2.5 pt-4 font-medium">
              Updated
            </th>
            <th scope="col" className="px-3 pb-2.5 pt-4 font-medium">
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {forms.map((form) => (
            <FragmentRow
              key={form.id}
              form={form}
              copiedFormId={copiedFormId}
              onCopy={onCopy}
              onOpen={onOpen}
              onArchive={onArchive}
            />
          ))}
        </tbody>
      </table>
    </div>
  );
}

function FragmentRow({
  form,
  copiedFormId,
  onCopy,
  onOpen,
  onArchive,
}: {
  form: OnlineApplicationFormManagementRow;
  copiedFormId: string | null;
  onCopy: (form: OnlineApplicationFormManagementRow) => void;
  onOpen: (formId: string) => void;
  onArchive?: ArchiveHandler;
}) {
  const href = `/online-forms/${form.id}`;
  const openFormDetail = () => onOpen(form.id);
  const stopRowOpen = (event: ReactMouseEvent<HTMLElement>) => {
    event.stopPropagation();
  };

  return (
    <tr onClick={openFormDetail} className={listTableRowClass}>
      <td className="py-3.5 pl-4 pr-2">
        <div className="flex min-w-0 flex-col items-start gap-0.5">
          <Link
            href={href}
            onClick={stopRowOpen}
            aria-label={`Open online form record for ${form.name || "Untitled form"}`}
            className="max-w-full truncate rounded text-[13px] font-medium text-[#172033] underline-offset-2 group-hover/row:underline hover:text-[#0B5E59] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]/40"
          >
            {form.name || "Untitled form"}
          </Link>
          <span className="max-w-full truncate text-[11.5px] text-[#94A3B8]">
            {form.publicTitle ?? "Public title not set"}
          </span>
        </div>
      </td>
      <td className="px-3 py-3.5">
        <StatusText status={formatStatus(form.status)} />
      </td>
      <td className="px-3 py-3.5">
        <SubmissionsSummary form={form} />
      </td>
      <td className="px-3 py-3.5">
        <span className="whitespace-nowrap text-[13px] text-[#3B4A5C]">
          {formatOwner(form)}
        </span>
      </td>
      <td className="px-3 py-3.5">
        <span className="whitespace-nowrap text-[12.5px] text-[#7A8696]">
          {formatDate(form.updatedAt)}
        </span>
      </td>
      <td className="px-3 py-3.5" onClick={stopRowOpen}>
        <div className="flex items-center justify-end gap-1">
          <PrimaryAction
            form={form}
            copiedFormId={copiedFormId}
            onCopy={onCopy}
            onOpen={onOpen}
          />
          {onArchive && form.status !== "archived" && !form.archivedAt ? (
            <OnlineFormArchiveMenu
              quiet
              name={form.name || "Untitled form"}
              onArchive={(trigger) => onArchive(form, trigger)}
            />
          ) : null}
        </div>
      </td>
    </tr>
  );
}

function FormCard({
  form,
  copiedFormId,
  onCopy,
  onOpen,
  onArchive,
}: {
  form: OnlineApplicationFormManagementRow;
  copiedFormId: string | null;
  onCopy: (form: OnlineApplicationFormManagementRow) => void;
  onOpen: (formId: string) => void;
  onArchive?: ArchiveHandler;
}) {
  const href = `/online-forms/${form.id}`;
  const openFormDetail = () => onOpen(form.id);
  const stopCardOpen = (event: ReactMouseEvent<HTMLElement>) => {
    event.stopPropagation();
  };

  return (
    <div className="space-y-3">
      <div
        onClick={openFormDetail}
        className="cursor-pointer rounded-[12px] border border-[#E5EAF0] bg-white p-4 shadow-[0_1px_2px_rgba(16,24,40,0.04)]"
      >
        <div className="flex items-start justify-between gap-3">
          <Link
            href={href}
            onClick={stopCardOpen}
            aria-label={`Open online form record for ${form.name || "Untitled form"}`}
            className="group/link flex min-w-0 items-start gap-2.5 rounded-[8px] outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]/25"
          >
            <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-[8px] bg-[#EAF6F4]">
              <Globe className="size-4 text-[#0F766E]" strokeWidth={1.8} />
            </span>
            <div className="min-w-0">
              <span className="block truncate text-[14px] font-semibold tracking-[-0.01em] text-[#172033] transition-colors group-hover/link:text-[#0F766E]">
                {form.name || "Untitled form"}
              </span>
              <p className="truncate text-[12px] text-[#94A3B8]">
                {form.publicTitle ?? "Public title not set"}
              </p>
            </div>
          </Link>
          <StatusBadge status={formatStatus(form.status)} />
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[12px] text-[#536170]">
          <SubmissionsSummary form={form} />
        </div>

        <div className="mt-3 flex items-center justify-between gap-2">
          <span className="text-[11.5px] text-[#94A3B8]">
            Updated {formatDate(form.updatedAt)}
          </span>
          <span className="text-[11.5px] text-[#536170]">
            {formatOwner(form)}
          </span>
        </div>

        <div
          className="mt-3 flex items-center gap-2 border-t border-[#F1F4F7] pt-3"
          onClick={stopCardOpen}
        >
          <div className="flex-1">
            <PrimaryAction
              form={form}
              copiedFormId={copiedFormId}
              onCopy={onCopy}
              onOpen={onOpen}
              full
              size="md"
            />
          </div>
          {onArchive && form.status !== "archived" && !form.archivedAt ? (
            <OnlineFormArchiveMenu
              name={form.name || "Untitled form"}
              onArchive={(trigger) => onArchive(form, trigger)}
            />
          ) : null}
        </div>
      </div>
    </div>
  );
}

export function OnlineFormsManagement({
  forms: persistedForms,
  canArchive = false,
}: OnlineFormsManagementProps) {
  const { isViewportNarrow } = useWorkspaceNarrow();
  const forms = useMemo(
    () =>
      persistedForms.map((form) =>
        form.archivedAt ? { ...form, status: "archived" as const } : form,
      ),
    [persistedForms],
  );
  const [archiveTarget, setArchiveTarget] =
    useState<OnlineApplicationFormManagementRow | null>(null);
  const [archiveError, setArchiveError] = useState<string | null>(null);
  const [archivePending, startArchiveTransition] = useTransition();
  const archiveBusy = useRef(false);
  const archiveTrigger = useRef<HTMLButtonElement | null>(null);
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [statusTab, setStatusTab] = useState<FormView>("All");
  const [filters, setFilters] = useState<OnlineFormListFilter[]>([]);
  const [date, setDate] = useState<ListDateRange>(DEFAULT_LIST_DATE_RANGE);
  const [today, setToday] = useState(() => operationalDayKey(new Date()));
  useEffect(() => {
    setToday(operationalDayKey(new Date()));
  }, []);
  const [copiedFormId, setCopiedFormId] = useState<string | null>(null);
  const [actionFeedback, setActionFeedback] = useState<string | null>(null);

  const dimensions = useMemo<ListFilterDimension<OnlineFormFilterKey>[]>(
    () => [
      {
        key: "status",
        label: "Status",
        options: ["Published", "Draft", "Archived"]
          .filter((status) => status !== statusTab)
          .map((status) => ({ value: status.toLowerCase(), label: status })),
      },
      {
        key: "owner",
        label: "Owner",
        options: Array.from(new Set(forms.map(formatOwner))).map((owner) => ({
          value: owner,
          label: owner,
        })),
      },
      {
        key: "package",
        label: "Package",
        options: Array.from(
          new Set(forms.map((form) => form.packetPackage)),
        ).map((value) => ({ value, label: formatPacketPackage(value) })),
      },
    ],
    [forms, statusTab],
  );

  const filteredForms = useMemo(
    () =>
      filterOnlineForms(forms, {
        query,
        view: statusTab,
        filters,
        date,
        today,
      }),
    [forms, query, statusTab, filters, date, today],
  );

  function selectView(view: FormView) {
    setStatusTab(view);
    setFilters((current) =>
      current.filter(
        (filter) =>
          filter.key !== "status" || filter.value !== view.toLowerCase(),
      ),
    );
  }

  function toggleFilter(filter: OnlineFormListFilter) {
    setFilters((current) =>
      current.some(
        (item) => item.key === filter.key && item.value === filter.value,
      )
        ? current.filter(
            (item) => item.key !== filter.key || item.value !== filter.value,
          )
        : [...current, filter],
    );
  }

  const pageContext = useMemo(() => {
    const cappedForms = capAssistantPageContextItems(
      filteredForms,
      ASSISTANT_VISIBLE_RECORD_LIMIT,
    );

    return createAssistantPageContextSnapshot({
      route: "/online-forms",
      routePattern: "/online-forms",
      pageType: "online_forms_list",
      pageTitle: "Online Forms",
      workspace: "online_forms",
      tabs: STATUS_TABS.map((tab) => ({
        label: tab,
        active: statusTab === tab,
      })),
      sections: [
        {
          label: "Reusable online forms",
          summary: `${filteredForms.length} visible of ${forms.length} forms`,
        },
      ],
      visibleRecords: cappedForms.items.map((form) => {
        const status = formatStatus(form.status);
        const submitted = form.submissionsSubmittedCount ?? 0;
        const submissionsSummary =
          submitted === 0 ? "No submissions yet" : `${submitted} submitted`;
        const packetPackage = formatPacketPackage(form.packetPackage);
        const owner = formatOwner(form);
        const updated = formatDate(form.updatedAt);

        return {
          type: "online_form",
          id: form.id,
          title: form.name,
          subtitle: form.publicTitle ?? "Public title not set",
          status,
          package: packetPackage,
          owner,
          visibleFields: compactAssistantVisibleFields([
            assistantVisibleField("Form name", form.name, "text"),
            assistantVisibleField(
              "Public title",
              form.publicTitle ?? "Public title not set",
              "text",
            ),
            assistantVisibleField("Status", status, "status"),
            assistantVisibleField("Submissions", submissionsSummary, "count"),
            assistantVisibleField("Owner", owner, "owner"),
            assistantVisibleField("Updated", updated, "date"),
          ]),
          href: `/online-forms/${form.id}`,
          counts: {
            submitted,
          },
          actions: [
            {
              label: "Open online form",
              kind: "open",
              href: `/online-forms/${form.id}`,
            },
            {
              label:
                status === "Archived" || status === "Paused"
                  ? isViewportNarrow
                    ? "View details"
                    : "View"
                  : !form.slug
                    ? "Complete form setup"
                    : status === "Draft"
                      ? isViewportNarrow
                        ? "Publish & copy link"
                        : "Publish"
                      : status === "Published"
                        ? "Copy link"
                        : "View details",
              kind:
                status === "Published" && form.slug
                  ? "copy_link"
                  : "form_primary",
            },
          ],
        };
      }),
      filters: [
        { label: "Status", value: statusTab },
        { label: "Last activity", value: listDateLabel(date) },
        ...(query ? [{ label: "Search", value: query }] : []),
        ...filters.map((filter) => ({
          label: dimensions.find((d) => d.key === filter.key)!.label,
          value:
            dimensions
              .find((d) => d.key === filter.key)!
              .options.find((o) => o.value === filter.value)?.label ??
            String(filter.value),
        })),
      ],
      search: {
        placeholder: "Search by form name or public title",
        value: query,
      },
      links: [
        {
          label: "Online Forms",
          href: "/online-forms",
          kind: "internal",
        },
      ],
      actions: [
        {
          label: "New online form",
          kind: "create_online_form",
        },
        ...(filteredForms.length === 0 && forms.length > 0
          ? [{ label: "Clear filters", kind: "clear_filters" }]
          : []),
      ],
      emptyState:
        forms.length === 0
          ? {
              title: "Create your first online form",
              body: "Create an online form, then complete its setup in the form workspace.",
              actionLabel: "Create online form",
            }
          : filteredForms.length === 0
            ? {
                title: "No forms match your filters",
                body: "Try a wider date range or clear the filters.",
                actionLabel: "Clear filters",
              }
            : undefined,
      limits: {
        visibleRecordsLimit: ASSISTANT_VISIBLE_RECORD_LIMIT,
        visibleRecordsTotal: cappedForms.total,
        truncated: cappedForms.truncated,
      },
    });
  }, [
    filteredForms,
    forms.length,
    query,
    statusTab,
    date,
    filters,
    dimensions,
    isViewportNarrow,
  ]);

  useAssistantPageContextRegistration(pageContext);

  function clearFilters() {
    setQuery("");
    setStatusTab("All");
    setFilters([]);
    setDate(DEFAULT_LIST_DATE_RANGE);
    requestAnimationFrame(() =>
      document
        .querySelector<HTMLButtonElement>(
          '[data-online-form-quick-views] button[aria-pressed="true"]',
        )
        ?.focus(),
    );
  }

  function showFeedback(message: string) {
    setActionFeedback(message);
    window.setTimeout(() => setActionFeedback(null), 1800);
  }

  function openFormDetail(formId: string) {
    router.push(`/online-forms/${formId}`);
  }

  async function handleCopyUrl(form: OnlineApplicationFormManagementRow) {
    if (!form.slug) return;
    try {
      await navigator.clipboard.writeText(
        getAbsoluteOnlineFormPublicUrl({
          origin: window.location.origin,
          slug: form.slug,
          utmParams: form.defaultUtmParams,
        }),
      );
    } catch {
      showFeedback("Copy link is unavailable in this browser context.");
      return;
    }

    setCopiedFormId(form.id);
    window.setTimeout(() => setCopiedFormId(null), 1600);
  }

  const closeArchive = useCallback(() => {
    if (archiveBusy.current) return;
    setArchiveTarget(null);
    setArchiveError(null);
    requestAnimationFrame(
      () =>
        archiveTrigger.current?.isConnected && archiveTrigger.current.focus(),
    );
  }, []);

  const openArchive: ArchiveHandler = (form, trigger) => {
    archiveTrigger.current = trigger;
    setArchiveError(null);
    setArchiveTarget(form);
  };

  function confirmArchive() {
    if (!archiveTarget || archiveBusy.current) return;
    archiveBusy.current = true;
    startArchiveTransition(async () => {
      try {
        const result = await archiveOnlineForm(archiveTarget.id);
        if (result.error) {
          setArchiveError(result.error);
          return;
        }
        setArchiveTarget(null);
        showFeedback("Online Form archived.");
        router.refresh();
        requestAnimationFrame(() =>
          document
            .querySelector<HTMLButtonElement>(
              '[data-online-form-quick-views] button[aria-pressed="true"]',
            )
            ?.focus(),
        );
      } catch {
        setArchiveError("Archive could not be confirmed. Please try again.");
      } finally {
        archiveBusy.current = false;
      }
    });
  }

  const isEmptyAccount = forms.length === 0;

  return (
    <main className="min-h-full bg-white text-foreground">
      {archiveTarget
        ? createPortal(
            <ArchiveOnlineFormModal
              open
              canonical={archiveTarget.isCanonical}
              pending={archivePending}
              error={archiveError}
              onConfirm={confirmArchive}
              onClose={closeArchive}
            />,
            document.body,
          )
        : null}
      <div>
        <ListPageHeader
          title="Online Forms"
          helper="Create reusable application forms you can embed, share, and use across marketing campaigns."
          total={isEmptyAccount ? undefined : forms.length}
          visible={filteredForms.length}
          action={<CanonicalOnlineFormCreate />}
        />

        {actionFeedback ? (
          <div
            role="status"
            className="mx-4 mt-4 rounded-[10px] border border-[#B8D8D5] bg-[#F7FCFB] px-3.5 py-2 text-[12.5px] font-medium text-[#0B5E59]"
          >
            {actionFeedback}
          </div>
        ) : null}

        {isEmptyAccount ? (
          <div className="px-4 pb-6 pt-4 sm:px-5">
            <EmptyState />
          </div>
        ) : (
          <>
            <div data-online-form-quick-views>
              <ListControlRow
                quickViews={STATUS_TABS.map((view) => (
                  <ListQuickView
                    key={view}
                    active={statusTab === view}
                    onSelect={() => selectView(view)}
                  >
                    {view}
                  </ListQuickView>
                ))}
                controls={
                  <>
                    <ListDateControl
                      value={date}
                      today={today}
                      onChange={setDate}
                    />
                    <ListFiltersButton
                      dimensions={dimensions}
                      active={filters}
                      onToggle={toggleFilter}
                    />
                  </>
                }
                chips={
                  filters.length > 0 ? (
                    <>
                      {filters.map((filter, index) => (
                        <ListFilterChip
                          key={`${filter.key}-${index}`}
                          filter={filter}
                          dimension={dimensions.find(
                            (d) => d.key === filter.key,
                          )!}
                          onChange={(value) =>
                            setFilters((current) =>
                              current
                                .filter(
                                  (f) =>
                                    f === filter ||
                                    f.key !== filter.key ||
                                    f.value !== value,
                                )
                                .map((f) => (f === filter ? { ...f, value } : f)),
                            )
                          }
                          onRemove={() =>
                            setFilters((current) =>
                              current.filter((f) => f !== filter),
                            )
                          }
                        />
                      ))}
                      <button
                        type="button"
                        className="text-[12px] text-[#7A8696] hover:text-[#0F766E]"
                        onClick={() => {
                          setFilters([]);
                          requestAnimationFrame(() =>
                            document
                              .querySelector<HTMLButtonElement>(
                                'button[aria-label="Filters"]',
                              )
                              ?.focus(),
                          );
                        }}
                      >
                        Clear all
                      </button>
                    </>
                  ) : undefined
                }
              />
            </div>
            <div className="px-4 pb-6 sm:px-5">
              <div className="mt-4 lg:mt-0">
                {filteredForms.length === 0 ? (
                  <div className="mt-4">
                    <NoResults onClear={clearFilters} />
                  </div>
                ) : (
                  <>
                    <div className="hidden lg:block">
                      <FormsTable
                        forms={filteredForms}
                        copiedFormId={copiedFormId}
                        onCopy={handleCopyUrl}
                        onOpen={openFormDetail}
                        onArchive={canArchive ? openArchive : undefined}
                      />
                    </div>
                    <div className="space-y-3 lg:hidden">
                      {filteredForms.map((form) => (
                        <FormCard
                          key={form.id}
                          form={form}
                          copiedFormId={copiedFormId}
                          onCopy={handleCopyUrl}
                          onOpen={openFormDetail}
                          onArchive={canArchive ? openArchive : undefined}
                        />
                      ))}
                    </div>
                  </>
                )}
              </div>
            </div>
          </>
        )}
      </div>
    </main>
  );
}
