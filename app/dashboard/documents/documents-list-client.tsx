"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useMemo, useState } from "react";
import {
  Search,
  ChevronDown,
  ChevronUp,
  MoreHorizontal,
  CheckCircle2,
  AlertCircle,
  Clock,
  FileText,
  ExternalLink,
  Send,
  Paperclip,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { PRODUCTS, type ProductKey } from "@/lib/product-data";
import { formatOperationalTimestamp, operationalDayKey } from "@/lib/datetime";
import {
  DEFAULT_LIST_DATE_RANGE,
  isInListDateRange,
  listDateLabel,
  type ListDateRange,
} from "@/lib/list-date-range";
import { ListPageHeader } from "@/components/lists/list-page-header";
import {
  ListControlRow,
  ListQuickView,
  ListDateControl,
  ListFiltersButton,
  ListFilterChip,
  type ListFilter,
  type ListFilterDimension,
} from "@/components/lists/list-controls";
import { ListMenuSurface, useListMenu } from "@/components/lists/list-menu";
import { useWorkspaceNarrow } from "@/components/dashboard/use-workspace-narrow";
import { useAssistantPageContextRegistration } from "@/components/dashboard/assistant-page-context-provider";
import {
  documentCompleteness,
  type DocumentCompleteness,
} from "@/modules/documents/list-completeness";
import type {
  DocumentCollectionRow as DocRow,
  DocumentCollectionRow,
  DocumentCollectionItem as DocItem,
  DocumentCollectionItemStatus as DocItemStatus,
  DocumentCollectionItemCategory as DocCategory,
  DocumentCollectionStatus,
} from "@/modules/documents/queries";
import {
  ASSISTANT_DOCUMENT_REQUEST_LIMIT,
  ASSISTANT_VISIBLE_FIELD_LIMIT,
  ASSISTANT_VISIBLE_RECORD_LIMIT,
  type AssistantVisibleField,
  capAssistantPageContextItems,
  createAssistantPageContextSnapshot,
} from "@/modules/assistant/page-context-snapshot";

type StatusFilter = "All" | DocumentCollectionStatus;

type Filters = {
  query: string;
  status: StatusFilter;
  product: string;
  docType: string;
  requirement: string;
  source: string;
  owner: string;
};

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

const STATUS_PILLS: StatusFilter[] = [
  "All",
  "Not requested",
  "Requested",
  "Partially received",
  "Uploaded",
  "Supporting docs only",
];
function productName(product: ProductKey | null) {
  return product ? PRODUCTS[product].name : "Product not mapped";
}

function productShort(product: ProductKey | null) {
  return product ? PRODUCTS[product].short : "";
}

function documentWorkspaceHref(row: DocumentCollectionRow) {
  return `/documents/${row.applicationId}`;
}

function isInteractiveTarget(target: EventTarget) {
  const targetElement =
    target instanceof Element
      ? target
      : target instanceof Node
        ? target.parentElement
        : null;

  return Boolean(targetElement?.closest("a, button, input, select, textarea"));
}

const serif = {
  fontFamily: "var(--font-fraunces), Georgia, 'Times New Roman', serif",
};

type Tone = "neutral" | "blue" | "green" | "amber" | "orange" | "red";

const DOT_TONE: Record<Tone, string> = {
  neutral: "bg-[#94A3B8]",
  blue: "bg-[#2563A8]",
  green: "bg-[#1B7F45]",
  amber: "bg-[#B45309]",
  orange: "bg-[#C2410C]",
  red: "bg-[#B42318]",
};

const TEXT_TONE: Record<Tone, string> = {
  neutral: "text-[#94A3B8]",
  blue: "text-[#2563A8]",
  green: "text-[#1B7F45]",
  amber: "text-[#B45309]",
  orange: "text-[#C2410C]",
  red: "text-[#B42318]",
};

const COMPLETENESS_TONE: Record<DocumentCompleteness, Tone> = {
  "No documents required": "neutral",
  Missing: "red",
  Partial: "amber",
  Complete: "green",
};

function docItemMeta(status: DocItemStatus): {
  tone: Tone;
  icon: typeof Search;
  label: string;
} {
  switch (status) {
    case "received":
      return { tone: "green", icon: CheckCircle2, label: "Received" };
    case "missing":
      return { tone: "red", icon: AlertCircle, label: "Missing" };
    case "optional":
      return { tone: "neutral", icon: FileText, label: "Optional" };
    case "pending":
      return { tone: "neutral", icon: FileText, label: "" };
    case "requested":
      return { tone: "blue", icon: Clock, label: "Requested" };
    case "supporting":
      return { tone: "neutral", icon: Paperclip, label: "Supporting" };
  }
}

function StatusCell({ row, stacked }: { row: DocRow; stacked?: boolean }) {
  const status = documentCompleteness(row);
  const received = row.receivedRequiredCount;
  const required = row.requiredCount;
  const tone = COMPLETENESS_TONE[status];
  return (
    <div className={cn("flex shrink-0 flex-col gap-1", stacked && "items-end")}>
      <span
        className={cn(
          "inline-flex items-center gap-1.5 whitespace-nowrap text-[12.5px] font-medium",
          TEXT_TONE[tone],
        )}
      >
        <span
          className={cn("size-1.5 shrink-0 rounded-full", DOT_TONE[tone])}
          aria-hidden
        />
        {status}
      </span>
      <span className="whitespace-nowrap text-[11px] text-[#94A3B8]">
        {required > 0 ? `${received} of ${required} required received` : null}
      </span>
    </div>
  );
}

function lastActivityLabel(row: DocRow) {
  const date = formatOperationalTimestamp(
    row.lastActivityAt,
    { month: "short", day: "numeric" },
    { includeZoneSuffix: false },
  );
  // The existing query uses this sentinel only when it falls back to creation.
  return `${row.activity === "No document activity" ? "Application created" : "Updated"} ${date}`;
}

function LastActivity({ row }: { row: DocRow }) {
  return (
    <time
      dateTime={row.lastActivityAt}
      title={lastActivityLabel(row)}
      className="whitespace-nowrap text-[12.5px] text-[#3B4A5C]"
    >
      <span aria-hidden="true">{formatOperationalTimestamp(row.lastActivityAt, { month: "short", day: "numeric" }, { includeZoneSuffix: false })}</span>
      <span className="sr-only">{lastActivityLabel(row)}</span>
    </time>
  );
}

function MerchantCell({ row, large }: { row: DocRow; large?: boolean }) {
  return (
    <div className={cn("min-w-0", large && "flex-1")}>
      <Link
        href={detailHref(row.applicationId)}
        onClick={(e) => e.stopPropagation()}
        className={cn(
          "block truncate font-semibold tracking-[-0.01em] text-[#172033] underline-offset-2 hover:text-[#0F766E] hover:underline group-hover/document:underline",
          large ? "text-[14px]" : "text-[13px]",
        )}
      >
        {row.merchantName}
      </Link>
      <p className="truncate text-[11.5px] text-[#94A3B8]">{row.contact}</p>
      {!large && <CollectionContext row={row} />}
    </div>
  );
}

function CollectionContext({ row }: { row: DocRow }) {
  return (
    <div className="min-w-0">
      <p className="mt-0.5 truncate text-[11px] text-[#94A3B8]">
        {productName(row.product)} · {row.packageLabel} · {row.source}
      </p>
      <Link
        href={row.applicationHref}
        onClick={(e) => e.stopPropagation()}
        className="text-[11px] text-[#0F766E] hover:underline"
      >
        {row.applicationLabel}
      </Link>
    </div>
  );
}

function DocChip({ item }: { item: DocItem }) {
  const m = docItemMeta(item.status);
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-[#E8EDF2] bg-white px-2 py-0.5 text-[11px] text-[#3B4A5C]">
      <m.icon
        className={cn("size-3 shrink-0", TEXT_TONE[m.tone])}
        strokeWidth={2}
      />
      <span className="max-w-[140px] truncate">{item.name}</span>
    </span>
  );
}

const CATEGORY_ORDER: DocCategory[] = [
  "Required",
  "Optional",
  "Requested",
  "Supporting",
];
const CATEGORY_LABEL = {
  Required: "Required",
  Optional: "Optional",
  Requested: "Additional Requests",
  Supporting: "Supporting / internal",
};

function DocStrip({
  row,
  expanded,
  onToggle,
}: {
  row: DocRow;
  expanded: boolean;
  onToggle: () => void;
}) {
  const docs = row.docs;
  if (docs.length === 0)
    return (
      <p className="text-[11.5px] text-[#94A3B8]">
        No active requested documents yet
      </p>
    );
  const visible = docs.slice(0, 3);
  const extra = docs.length - visible.length;
  const viewLabel =
    docs.length === 1 && docs[0].fileCount <= 1
      ? "View document"
      : "View all documents";

  const groups = CATEGORY_ORDER.map(
    (cat) => [cat, docs.filter((d) => d.category === cat)] as const,
  ).filter(([, items]) => items.length > 0);

  return (
    <div
      className={
        expanded
          ? "flex flex-col gap-3"
          : "flex flex-wrap items-center gap-x-1.5 gap-y-1"
      }
    >
      {expanded ? (
        groups.map(([cat, items]) => (
          <div key={cat}>
            <p className="mb-1 text-[11px] font-medium text-[#94A3B8]">
              {CATEGORY_LABEL[cat]}
            </p>
            <ul className="divide-y divide-[#EEF2F6] overflow-hidden rounded-[8px] border border-[#EEF2F6] bg-white">
              {items.map((d) => {
                const m = docItemMeta(d.status);
                return (
                  <li
                    key={d.id}
                    className="flex min-w-0 flex-wrap items-center gap-2 px-2.5 py-1.5"
                  >
                    <m.icon
                      className={cn("size-3.5 shrink-0", TEXT_TONE[m.tone])}
                      strokeWidth={2}
                    />
                    <span className="min-w-0 flex-1 truncate text-[12.5px] text-[#3B4A5C]">
                      {d.name}
                    </span>
                    <span className="shrink-0 text-[11px] text-[#94A3B8]">
                      {d.fileCount > 0
                        ? `${d.fileCount} file${d.fileCount === 1 ? "" : "s"}`
                        : "No files"}
                    </span>
                    <span
                      className={cn(
                        "ml-auto shrink-0 text-[11px] font-medium",
                        TEXT_TONE[m.tone],
                      )}
                    >
                      {m.label}
                    </span>
                  </li>
                );
              })}
            </ul>
          </div>
        ))
      ) : (
        <>
          {visible.map((d) => (
            <DocChip key={d.id} item={d} />
          ))}
          {extra > 0 ? (
            <span className="text-[11px] font-medium text-[#7A8696]">
              +{extra}
            </span>
          ) : null}
        </>
      )}
      {/* Keep the same button mounted so keyboard focus survives either toggle. */}
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          e.preventDefault();
          onToggle();
        }}
        className={cn(
          "inline-flex items-center gap-0.5 rounded-[6px] px-1.5 py-0.5 text-[11.5px] font-medium text-[#0F766E] transition-colors hover:bg-[#EAF6F4] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]/40",
          expanded ? "self-end" : "ml-auto",
        )}
        aria-expanded={expanded}
      >
        {expanded ? "Hide documents" : viewLabel}
        {expanded ? (
          <ChevronUp className="size-3.5" strokeWidth={2.2} />
        ) : (
          <ChevronDown className="size-3.5" strokeWidth={2.2} />
        )}
      </button>
    </div>
  );
}

const detailHref = (id: string) => `/documents/${id}`;

function OverflowMenu({ row }: { row: DocRow }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const id = useId();
  const menu = useListMenu({
    open,
    setOpen,
    optionCount: 1,
    selectedIndex: 0,
    align: "right",
  });
  return (
    <>
      <button
        ref={menu.triggerRef}
        type="button"
        aria-label={`More actions for ${row.merchantName}`}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onKeyDown={menu.onTriggerKeyDown}
        onClick={(e) => {
          e.stopPropagation();
          if (open) menu.closeMenu(false);
          else menu.openMenu();
        }}
        className={cn(
          "inline-flex size-8 items-center justify-center rounded-[8px] border text-[#536170] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]/40",
          open
            ? "border-[#C5CCD6] bg-[#F5F7FA]"
            : "border-[#E5EAF0] bg-white hover:border-[#C5CCD6] hover:bg-[#FAFBFC]",
        )}
      >
        <MoreHorizontal className="size-4" strokeWidth={2} />
      </button>
      {open && (
        <ListMenuSurface
          id={id}
          widthClass="w-52"
          label="Document collection actions"
          role="menu"
          {...menu}
          onKeyDown={menu.onMenuKeyDown}
        >
          <button
            ref={(el) => {
              menu.optionRefs.current[0] = el;
            }}
            type="button"
            role="menuitem"
            onClick={() => {
              menu.closeMenu(false);
              router.push(row.applicationHref);
            }}
            className="group/item flex w-full items-center gap-2.5 rounded-[8px] px-2.5 py-2 text-left text-[13px] font-medium tracking-[-0.005em] text-[#3B4A5C] hover:bg-[#EAF6F4] hover:text-[#0F766E] focus:bg-[#EAF6F4] focus:outline-none"
          >
            <ExternalLink
              className="size-4 shrink-0 text-[#94A3B8]"
              strokeWidth={1.9}
            />
            Open application
          </button>
        </ListMenuSurface>
      )}
    </>
  );
}
function DocTableRow({ r }: { r: DocRow }) {
  const [expanded, setExpanded] = useState(false);
  const router = useRouter();
  const go = () => {
    router.push(detailHref(r.applicationId));
  };
  return (
    <>
      <tr
        tabIndex={0}
        aria-label={`Open document workspace for ${r.merchantName}`}
        onClick={(e) => {
          if (
            !e.defaultPrevented &&
            !isInteractiveTarget(e.target) &&
            !e.metaKey &&
            !e.ctrlKey &&
            !e.shiftKey &&
            !e.altKey
          )
            go();
        }}
        onKeyDown={(e) => {
          if (
            !isInteractiveTarget(e.target) &&
            (e.key === "Enter" || e.key === " ")
          ) {
            e.preventDefault();
            go();
          }
        }}
        className="group/document cursor-pointer hover:bg-[#EAF6F4] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#0F766E]/40"
      >
        <td className="pb-2 pl-4 pr-2 pt-3.5 align-top">
          <MerchantCell row={r} />
        </td>
        <td className="px-3 pb-2 pt-3.5 align-top">
          <StatusCell row={r} />
        </td>
        <td className="whitespace-nowrap px-3 pb-2 pt-3.5 align-top text-[12.5px] text-[#3B4A5C]">
          {r.owner}
        </td>
        <td className="px-3 pb-2 pt-3.5 align-top">
          <LastActivity row={r} />
        </td>
        <td className="px-3 pb-2 pt-3.5 align-top">
          <div className="flex justify-end">
            <OverflowMenu row={r} />
          </div>
        </td>
      </tr>
      <tr className="border-b border-[#F2F5F8]">
        <td colSpan={5} className="pb-3.5 pl-4 pr-3 pt-0">
          <div className="rounded-[10px] border border-[#E5EAF0] bg-white px-3 py-2">
            <DocStrip
              row={r}
              expanded={expanded}
              onToggle={() => setExpanded((v) => !v)}
            />
          </div>
        </td>
      </tr>
    </>
  );
}

function DocsTable({ rows, measured }: { rows: DocRow[]; measured: boolean }) {
  return (
    <div className={cn("overflow-x-auto", !measured && "hidden lg:block")}>
      <table className="w-full min-w-[820px] border-collapse text-left">
        <thead className="bg-white">
          <tr className="whitespace-nowrap border-b border-[#EEF2F6] text-[12px] font-medium text-[#64748B]">
            <th scope="col" className="pb-2.5 pl-4 pr-2 pt-4 font-medium">
              Merchant
            </th>
            <th scope="col" className="px-3 pb-2.5 pt-4 font-medium">
              Document status
            </th>
            <th scope="col" className="px-3 pb-2.5 pt-4 font-medium">
              Owner
            </th>
            <th scope="col" className="px-3 pb-2.5 pt-4 font-medium">
              Last activity
            </th>
            <th scope="col" className="px-3 pb-2.5 pt-4 font-medium">
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <DocTableRow key={r.id} r={r} />
          ))}
        </tbody>
      </table>
    </div>
  );
}

/* ──────────────────────────────────────────────────────────────────── */
/*  Mobile cards                                                        */
/* ──────────────────────────────────────────────────────────────────── */

function DocCard({ row }: { row: DocRow }) {
  const [expanded, setExpanded] = useState(false);
  const router = useRouter();
  return (
    <div
      role="link"
      tabIndex={0}
      onClick={(e) => {
        if (
          !e.defaultPrevented &&
          !isInteractiveTarget(e.target) &&
          !e.metaKey &&
          !e.ctrlKey &&
          !e.shiftKey &&
          !e.altKey
        )
          router.push(detailHref(row.applicationId));
      }}
      onKeyDown={(e) => {
        if (
          !isInteractiveTarget(e.target) &&
          (e.key === "Enter" || e.key === " ")
        ) {
          e.preventDefault();
          router.push(detailHref(row.applicationId));
        }
      }}
      aria-label={`Open document workspace for ${row.merchantName}`}
      className="min-w-0 block cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]/40 rounded-[12px] border border-[#E5EAF0] bg-white p-4 shadow-[0_1px_2px_rgba(16,24,40,0.04)] transition-colors hover:border-[#C5CCD6]"
    >
      <div className="flex min-w-0 items-start justify-between gap-3">
        <MerchantCell row={row} large />
        <StatusCell row={row} stacked />
      </div>
      <div className="mt-2">
        <CollectionContext row={row} />
      </div>

      <div
        className="mt-3 rounded-[10px] border border-[#E5EAF0] bg-white px-3 py-2"
        onClick={(e) => e.stopPropagation()}
      >
        <DocStrip
          row={row}
          expanded={expanded}
          onToggle={() => setExpanded((v) => !v)}
        />
      </div>

      <div className="mt-2">
        <LastActivity row={row} />
      </div>

      <div className="mt-3 flex items-center justify-between gap-2 border-t border-[#F1F4F7] pt-3">
        <span className="text-[12px] text-[#3B4A5C]">{row.owner}</span>
        <div onClick={(e) => e.stopPropagation()}>
          <OverflowMenu row={row} />
        </div>
      </div>
    </div>
  );
}

function EmptyState() {
  return (
    <div className="flex flex-col items-center justify-center rounded-[12px] border border-dashed border-[#D7DEE7] bg-white px-6 py-16 text-center">
      <span className="mb-4 flex size-12 items-center justify-center rounded-full bg-[#EAF6F4]">
        <FileText className="size-6 text-[#0F766E]" strokeWidth={1.7} />
      </span>
      <h2
        style={serif}
        className="text-[20px] font-medium tracking-[-0.01em] text-[#172033]"
      >
        No documents to collect yet
      </h2>
      <p className="mt-2 max-w-md text-[13px] leading-relaxed text-[#7A8696]">
        Request documents from a merchant or open an application to start
        tracking voided checks, licenses, and bank statements across your
        portfolio.
      </p>
      <div className="mt-5 flex flex-col items-center gap-2 sm:flex-row">
        <button
          type="button"
          disabled
          title="Open an application to request documents in its Documents workspace"
          className="inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-[8px] bg-[#0F766E] px-3.5 py-2 text-[12.5px] font-medium text-white transition-colors disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Send className="size-3.5" strokeWidth={2} />
          Request documents
        </button>
        <Link
          href="/applications"
          className="inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-[8px] border border-[#E5EAF0] bg-white px-3.5 py-2 text-[12.5px] font-medium text-[#3B4A5C] transition-colors hover:border-[#C5CCD6] hover:bg-[#FAFBFC]"
        >
          <ExternalLink className="size-3.5" strokeWidth={2} />
          Go to applications
        </Link>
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
        No document collections match your filters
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

function getSearchText(row: DocumentCollectionRow) {
  return [
    row.merchantName,
    row.contact,
    row.applicationLabel,
    row.applicationStatusLabel,
    row.packageLabel,
    row.source,
    row.owner,
    productName(row.product),
    productShort(row.product),
    ...row.docs.flatMap((doc) => [doc.name, ...doc.safeFilenames]),
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
}

function matchesRequirement(row: DocumentCollectionRow, requirement: string) {
  switch (requirement) {
    case "required":
      return row.docs.some((doc) => doc.category === "Required");
    case "requested":
      return row.docs.some((doc) => doc.category === "Requested");
    case "optional":
      return row.docs.some((doc) => doc.category === "Optional");
    case "supporting":
      return row.docs.some((doc) => doc.category === "Supporting");
    default:
      return true;
  }
}

function getCounts(rows: DocumentCollectionRow[]) {
  return STATUS_PILLS.reduce<Record<string, number>>((counts, status) => {
    counts[status] =
      status === "All"
        ? rows.length
        : rows.filter((row) => row.status === status).length;

    return counts;
  }, {});
}

export function DocumentsListClient({
  rows,
}: {
  rows: DocumentCollectionRow[];
}) {
  const { containerRef, hasMeasuredWorkspaceWidth, isWorkspaceNarrow } =
    useWorkspaceNarrow();
  const [view, setView] = useState<"All" | DocumentCompleteness>("All");
  const [date, setDate] = useState<ListDateRange>(DEFAULT_LIST_DATE_RANGE);
  const today = operationalDayKey(new Date());
  const [filters, setFiltersState] = useState<Filters>({
    query: "",
    status: "All",
    product: "All",
    docType: "All",
    requirement: "All",
    source: "All",
    owner: "All",
  });

  const setFilters = (nextFilters: Partial<Filters>) => {
    setFiltersState((current) => ({ ...current, ...nextFilters }));
  };
  const clearFilters = () => {
    setView("All");
    setDate(DEFAULT_LIST_DATE_RANGE);
    setFiltersState({
      query: "",
      status: "All",
      product: "All",
      docType: "All",
      requirement: "All",
      source: "All",
      owner: "All",
    });
  };
  const counts = useMemo(() => getCounts(rows), [rows]);
  const filteredRows = useMemo(() => {
    const query = filters.query.trim().toLowerCase();

    return rows.filter((row) => {
      if (view !== "All" && documentCompleteness(row) !== view) return false;
      if (!isInListDateRange(row.lastActivityAt, date, today)) return false;
      if (query && !getSearchText(row).includes(query)) {
        return false;
      }

      if (filters.status !== "All" && row.status !== filters.status) {
        return false;
      }

      if (filters.product !== "All" && row.product !== filters.product) {
        return false;
      }

      if (
        filters.docType !== "All" &&
        !row.docs.some((doc) => doc.name === filters.docType)
      ) {
        return false;
      }

      if (!matchesRequirement(row, filters.requirement)) {
        return false;
      }

      if (filters.source !== "All" && row.source !== filters.source) {
        return false;
      }

      if (filters.owner !== "All" && row.owner !== filters.owner) {
        return false;
      }

      return true;
    });
  }, [filters, rows, view, date, today]);
  const pageContext = useMemo(() => {
    const cappedRows = capAssistantPageContextItems(
      filteredRows,
      ASSISTANT_VISIBLE_RECORD_LIMIT,
    );
    const documentRequests = filteredRows.flatMap((row) =>
      row.docs.map((doc) => ({
        name: doc.name,
        status: docItemMeta(doc.status).label || doc.status,
        files:
          doc.fileCount > 0
            ? [
                {
                  filename: `${doc.fileCount} file${doc.fileCount === 1 ? "" : "s"}`,
                },
              ]
            : [],
        actions: [
          {
            label: "Open document workspace",
            kind: "open",
            href: documentWorkspaceHref(row),
          },
        ],
      })),
    );
    const cappedRequests = capAssistantPageContextItems(
      documentRequests,
      ASSISTANT_DOCUMENT_REQUEST_LIMIT,
    );

    return createAssistantPageContextSnapshot({
      route: "/documents",
      routePattern: "/documents",
      pageType: "documents_list",
      pageTitle: "Documents",
      workspace: "documents",
      sections: [
        {
          label: "Document collections",
          summary: `${filteredRows.length} visible of ${rows.length} application-backed collections`,
        },
      ],
      visibleRecords: cappedRows.items.map((row) => {
        const uploadedFileCount = row.docs.reduce(
          (total, doc) => total + doc.fileCount,
          0,
        );
        const documentsSummary = `${row.docs.length} request${row.docs.length === 1 ? "" : "s"}, ${uploadedFileCount} file${uploadedFileCount === 1 ? "" : "s"} uploaded`;
        const activitySummary = lastActivityLabel(row);

        return {
          type: "document_collection",
          id: row.id,
          title: row.merchantName,
          subtitle: row.contact,
          status: documentCompleteness(row),
          package: row.packageLabel,
          source: row.source,
          product: productName(row.product),
          owner: row.owner,
          lastActivity: { text: activitySummary },
          visibleFields: compactAssistantVisibleFields([
            assistantVisibleField("Merchant", row.merchantName, "merchant"),
            assistantVisibleField("Contact", row.contact, "contact"),
            assistantVisibleField(
              "Status",
              `${documentCompleteness(row)} · ${row.receivedRequiredCount} of ${row.requiredCount} required received`,
              "status",
            ),
            assistantVisibleField("Package", row.packageLabel, "package"),
            assistantVisibleField("Source", row.source, "source"),
            assistantVisibleField(
              "Product",
              productName(row.product),
              "product",
            ),
            assistantVisibleField(
              "Application",
              `${row.applicationLabel} · ${row.applicationStatusLabel}`,
              "application",
            ),
            assistantVisibleField(
              "Documents/uploads",
              documentsSummary,
              "count",
            ),
            assistantVisibleField("Owner", row.owner, "owner"),
            assistantVisibleField("Last activity", activitySummary, "activity"),
          ]),
          href: documentWorkspaceHref(row),
          counts: {
            documentRequestCount: row.docs.length,
            uploadedFileCount,
          },
          actions: [
            {
              label: "Open document workspace",
              kind: "open",
              href: documentWorkspaceHref(row),
            },
            {
              label: "Open application",
              kind: "open",
              href: row.applicationHref,
            },
          ],
        };
      }),
      documents: {
        counts,
        requests: cappedRequests.items,
      },
      filters: [
        { label: "Completeness", value: view },
        { label: "Last activity", value: listDateLabel(date) },
        { label: "Status", value: filters.status },
        { label: "Product", value: filters.product },
        { label: "Document type", value: filters.docType },
        { label: "Requirement", value: filters.requirement },
        { label: "Source", value: filters.source },
        { label: "Owner", value: filters.owner },
      ],
      search: {
        placeholder: "Search documents",
        value: filters.query,
      },
      actions:
        filteredRows.length === 0 && rows.length > 0
          ? [{ label: "Clear filters", kind: "clear_filters" }]
          : [],
      emptyState:
        filteredRows.length === 0
          ? {
              title:
                rows.length === 0
                  ? "No documents to collect yet"
                  : "No document collections match your filters",
              actionLabel:
                rows.length === 0 ? "Go to applications" : "Clear filters",
              href: rows.length === 0 ? "/applications" : undefined,
            }
          : undefined,
      limits: {
        visibleRecordsLimit: ASSISTANT_VISIBLE_RECORD_LIMIT,
        visibleRecordsTotal: cappedRows.total,
        documentRequestsLimit: ASSISTANT_DOCUMENT_REQUEST_LIMIT,
        documentRequestsTotal: cappedRequests.total,
        truncated: cappedRows.truncated || cappedRequests.truncated,
      },
    });
  }, [counts, filteredRows, filters, rows, view, date]);

  useAssistantPageContextRegistration(pageContext);

  type FilterKey = Exclude<keyof Filters, "query">;
  const options = (values: string[]) =>
    Array.from(new Set(values))
      .sort((a, b) => a.localeCompare(b))
      .map((value) => ({ value, label: value }));
  const dimensions: ListFilterDimension<FilterKey>[] = [
    {
      key: "owner",
      label: "Owner",
      options: options(rows.map((row) => row.owner)),
    },
    {
      key: "status",
      label: "Collection status",
      options: STATUS_PILLS.filter((status) => status !== "All").map(
        (value) => ({ value, label: `${value} (${counts[value]})` }),
      ),
    },
    {
      key: "product",
      label: "Product",
      options: Array.from(new Set(rows.map((row) => row.product)))
        .filter((value): value is ProductKey => Boolean(value))
        .map((value) => ({ value, label: productName(value) })),
    },
    {
      key: "docType",
      label: "Document type",
      options: options(rows.flatMap((row) => row.docs.map((doc) => doc.name))),
    },
    {
      key: "requirement",
      label: "Requirement",
      options: [
        { value: "required", label: "Required only" },
        { value: "optional", label: "Optional only" },
        { value: "requested", label: "Additional Requests only" },
        { value: "supporting", label: "Supporting only" },
      ],
    },
    {
      key: "source",
      label: "Package / source",
      options: options(rows.map((row) => row.source)),
    },
  ];
  const active: ListFilter<FilterKey>[] = dimensions
    .filter((d) => filters[d.key] !== "All")
    .map((d) => ({ key: d.key, value: filters[d.key] }));
  const quickViews = ["All", "Missing", "Partial", "Complete"] as const;
  return (
    <div ref={containerRef} data-documents-list className="min-h-full bg-white">
      <ListPageHeader
        title="Documents"
        helper="View the documents for every application and request additional items when needed."
        total={rows.length === 0 ? undefined : rows.length}
        visible={filteredRows.length}
      />
      {rows.length > 0 && (
        <>
          <ListControlRow
            quickViews={quickViews.map((item) => (
              <ListQuickView
                key={item}
                active={view === item}
                onSelect={() => setView(item)}
              >
                {item}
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
                  active={active}
                  onToggle={({ key, value }) =>
                    setFilters({
                      [key]: filters[key] === value ? "All" : value,
                    })
                  }
                />
              </>
            }
            chips={
              active.length > 0 ? (
                <>
                  {active.map((filter) => (
                    <ListFilterChip
                      key={filter.key}
                      filter={filter}
                      dimension={dimensions.find((d) => d.key === filter.key)!}
                      onChange={(value) => setFilters({ [filter.key]: value })}
                      onRemove={() => setFilters({ [filter.key]: "All" })}
                    />
                  ))}
                  <button
                    type="button"
                    onClick={(event) => {
                      event.currentTarget
                        .closest("[data-documents-list]")
                        ?.querySelector<HTMLButtonElement>(
                          'button[aria-label^="Filters"]',
                        )
                        ?.focus();
                      setFilters({
                        status: "All",
                        product: "All",
                        docType: "All",
                        requirement: "All",
                        source: "All",
                        owner: "All",
                      });
                    }}
                    className="ml-1 text-[12px] font-medium text-[#7A8696] underline-offset-2 hover:text-[#0F766E] hover:underline"
                  >
                    Clear all
                  </button>
                </>
              ) : undefined
            }
          />
        </>
      )}
      <div className="px-4 pb-6 sm:px-5">
        <div className="mt-4">
          {rows.length === 0 ? (
            <EmptyState />
          ) : filteredRows.length === 0 ? (
            <NoResults onClear={clearFilters} />
          ) : (
            <>
              {(!hasMeasuredWorkspaceWidth || !isWorkspaceNarrow) && (
                <DocsTable
                  rows={filteredRows}
                  measured={hasMeasuredWorkspaceWidth}
                />
              )}
              {(!hasMeasuredWorkspaceWidth || isWorkspaceNarrow) && (
                <div
                  className={cn(
                    "flex flex-col gap-3",
                    !hasMeasuredWorkspaceWidth && "lg:hidden",
                  )}
                >
                  {filteredRows.map((row) => (
                    <DocCard key={row.id} row={row} />
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
