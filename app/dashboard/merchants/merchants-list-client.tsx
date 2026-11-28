"use client";

import { MerchantOperationalControl, MerchantOperationalLabel } from "@/components/merchants/operational-controls";
import type { MerchantPersonOption } from "@/modules/merchants/operations";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useMemo, useState } from "react";
import {
  Copy,
  Check,
  ExternalLink,
  FilePlus,
  FileText,
  MoreHorizontal,
  Search,
  Store,
} from "lucide-react";
import { NewApplicationButton } from "@/components/applications/new-application-button";
import { useAssistantPageContextRegistration } from "@/components/dashboard/assistant-page-context-provider";
import { useWorkspaceNarrow } from "@/components/dashboard/use-workspace-narrow";
import {
  ListControlRow,
  ListDateControl,
  ListFilterChip,
  ListFiltersButton,
  ListQuickView,
} from "@/components/lists/list-controls";
import { ListMenuSurface, useListMenu } from "@/components/lists/list-menu";
import { ListPageHeader } from "@/components/lists/list-page-header";
import {
  listTableClass,
  listTableHeadingClass,
  listTableRowClass,
} from "@/components/lists/list-presentation";
import { operationalDayKey } from "@/lib/datetime";
import {
  DEFAULT_LIST_DATE_RANGE,
  type ListDateRange,
} from "@/lib/list-date-range";
import { cn } from "@/lib/utils";
import {
  MERCHANT_QUICK_VIEWS,
  type MerchantQuickView,
  filterMerchantRows,
  merchantActivityDate,
  merchantFilterDimensions,
  merchantHref,
  merchantListPageContext,
  type MerchantFilter,
} from "@/modules/merchants/list-presentation";
import type { MerchantListRow } from "@/modules/merchants/queries";

const serif = {
  fontFamily: "var(--font-fraunces), Georgia, 'Times New Roman', serif",
};
const menuItem =
  "group/item flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13px] font-medium text-[#3B4A5C] transition-colors hover:bg-[#EAF6F4] hover:text-[#0F766E] focus:bg-[#EAF6F4] focus:outline-none disabled:cursor-not-allowed disabled:text-[#A6B0BC] disabled:hover:bg-transparent";
const menuIcon = "size-4 shrink-0 text-[#94A3B8]";

function MerchantCell({
  row,
  large = false,
}: {
  row: MerchantListRow;
  large?: boolean;
}) {
  return (
    <div className="flex min-w-0 max-w-[280px] flex-col items-start gap-0.5">
      <Link
        href={merchantHref(row.id)}
        onClick={(event) => event.stopPropagation()}
        className={cn(
          "max-w-full truncate rounded font-medium text-[#172033] underline-offset-2 hover:text-[#0B5E59] hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]/40",
          large ? "text-[14px] font-semibold" : "text-[13px]",
        )}
        title={row.displayName}
      >
        {row.displayName}
      </Link>
      <span
        className={cn(
          "max-w-full truncate text-[#94A3B8]",
          large ? "text-[12px]" : "text-[11.5px]",
        )}
        title={row.contact}
      >
        {row.contact}
      </span>
    </div>
  );
}

function RevenueCell({ row }: { row: MerchantListRow }) {
  if (row.revenueKind === "none")
    return (
      <span
        title={row.revenueBasis}
        aria-label="eMRR: Not available"
        className="text-[12.5px] text-[#94A3B8]"
      >
        Not available
      </span>
    );
  return (
    <span
      title={row.revenueBasis}
      className="inline-flex items-baseline gap-1.5 whitespace-nowrap"
    >
      <span className="text-[12.5px] font-medium text-[#172033]">
        {row.revenueDisplay}
      </span>
      <span className="text-[11px] text-[#94A3B8]">eMRR</span>
    </span>
  );
}
function LastActivity({ row }: { row: MerchantListRow }) {
  return (
    <p
      className="whitespace-nowrap text-[12.5px] text-[#3B4A5C]"
      title={`Updated ${merchantActivityDate(row)}`}
    >
      {merchantActivityDate(row)}
    </p>
  );
}

function ActionsMenu({ row }: { row: MerchantListRow }) {
  const router = useRouter();
  const id = useId();
  const [open, setOpen] = useState(false);
  const [feedback, setFeedback] = useState("");
  const application = row.originalApplicationId;
  const entries = [
    ...(application
      ? [
          {
            label: "Open application",
            icon: ExternalLink,
            href: `/applications/${application}`,
          },
          {
            label: "Open documents workspace",
            icon: FileText,
            href: `/documents/${application}`,
          },
        ]
      : []),
    ...(row.operations.mid
      ? [
          {
            label: row.operations.legacyAccountId ? "Copy linked MID" : "Copy legacy MID",
            icon: feedback === "MID copied" ? Check : Copy,
            href: null,
          },
        ]
      : []),
  ];
  const menu = useListMenu({
    open,
    setOpen,
    optionCount: entries.length,
    selectedIndex: 0,
    align: "right",
  });
  if (!entries.length) return null;
  return (
    <div
      onClick={(event) => event.stopPropagation()}
      onKeyDown={(event) => event.stopPropagation()}
    >
      <button
        ref={menu.triggerRef}
        type="button"
        aria-label={`Actions for ${row.displayName}`}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onKeyDown={menu.onTriggerKeyDown}
        onClick={() => {
          setFeedback("");
          if (open) menu.closeMenu(true);
          else menu.openMenu();
        }}
        className={cn(
          "inline-flex size-8 items-center justify-center rounded-lg border text-[#536170] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]/40",
          open
            ? "border-[#0F766E]/40 bg-[#EAF6F4] text-[#0F766E]"
            : "border-[#E5EAF0] bg-white hover:border-[#0F766E]/40 hover:bg-[#EAF6F4] hover:text-[#0F766E]",
        )}
      >
        <MoreHorizontal className="size-4" strokeWidth={2} />
      </button>
      {open && (
        <ListMenuSurface
          id={id}
          label={`Actions for ${row.displayName}`}
          role="menu"
          widthClass="w-72"
          menuRef={menu.menuRef}
          menuStyle={menu.menuStyle}
          onKeyDown={menu.onMenuKeyDown}
        >
          <div className="p-1">
            {entries.map(({ label, icon: Icon, href }, index) => (
              <button
                key={label}
                type="button"
                role="menuitem"
                ref={(node) => {
                  menu.optionRefs.current[index] = node;
                }}
                className={menuItem}
                onClick={async () => {
                  if (href) {
                    menu.closeMenu(false);
                    router.push(href);
                  } else {
                    try {
                      await navigator.clipboard.writeText(row.operations.mid!);
                      setFeedback("MID copied");
                    } catch {
                      setFeedback("Couldn’t copy MID. Try again.");
                    }
                  }
                }}
              >
                <Icon className={menuIcon} />
                {!href && feedback === "MID copied"
                  ? feedback
                  : label}
              </button>
            ))}
            <span
              role="status"
              className={
                feedback && feedback !== "MID copied"
                  ? "block px-2.5 py-2 text-[12px] text-[#9A6700]"
                  : "sr-only"
              }
            >
              {feedback}
            </span>
          </div>
        </ListMenuSurface>
      )}
    </div>
  );
}

function MerchantsTable({ rows, people }: { rows: MerchantListRow[]; people: MerchantPersonOption[] }) {
  const router = useRouter();
  return (
    <div className="overflow-x-auto">
      <table className={cn(listTableClass, "min-w-[960px]")}>
        <thead className="bg-white">
          <tr className={cn(listTableHeadingClass, "whitespace-nowrap")}>
            <th scope="col" className="pb-2.5 pl-4 pr-2 pt-4 font-medium">
              Merchant
            </th>
            {[
              "Status",
              "Waiting on",
              "Assignee",
              "Owner",
              "Revenue",
              "Last activity",
            ].map((label) => (
              <th
                key={label}
                scope="col"
                className="px-3 pb-2.5 pt-4 font-medium"
              >
                {label}
              </th>
            ))}
            <th scope="col" className="pb-2.5 pl-3 pr-4 pt-4 font-medium">
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr
              key={row.id}
              onClick={() => router.push(merchantHref(row.id))}
              className={cn(listTableRowClass, "last:border-0")}
            >
              <td className="py-3.5 pl-4 pr-2">
                <MerchantCell row={row} />
              </td>
              <td className="p-0">
                <MerchantOperationalControl merchantId={row.id} operations={row.operations} field="status" cell stackReason />
              </td>
              <td className="p-0">
                <MerchantOperationalControl merchantId={row.id} operations={row.operations} field="waitingOn" cell />
              </td>
              <td className="max-w-[180px] p-0">
                <MerchantOperationalControl merchantId={row.id} operations={row.operations} field="assigneeUserId" people={people} cell />
              </td>
              <td
                className="max-w-[180px] truncate px-3 py-3.5 text-[12.5px] text-[#7A8696]"
                title={row.ownerName}
              >
                {row.ownerName}
              </td>
              <td className="px-3 py-3.5">
                <RevenueCell row={row} />
              </td>
              <td className="max-w-[180px] px-3 py-3.5">
                <LastActivity row={row} />
              </td>
              <td className="py-3 pl-3 pr-4">
                <div className="flex justify-end">
                  <ActionsMenu row={row} />
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function MerchantCard({ row }: { row: MerchantListRow }) {
  const router = useRouter();
  return (
    <div
      role="link"
      tabIndex={0}
      aria-label={`Open merchant ${row.displayName}`}
      onClick={() => router.push(merchantHref(row.id))}
      onKeyDown={(event) => {
        if (event.key === "Enter" && event.target === event.currentTarget)
          router.push(merchantHref(row.id));
      }}
      className="cursor-pointer rounded-xl border border-[#E5EAF0] bg-white p-4 transition-colors hover:border-[#C5CCD6] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]/40"
    >
      <div className="flex items-start justify-between gap-3">
        <MerchantCell row={row} large />
        <div className="shrink-0">
          <MerchantOperationalLabel operations={row.operations} field="status" stackReason />
        </div>
      </div>
      <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-[12px]">
        <div className="min-w-0">
          <dt className="text-[11px] text-[#94A3B8]">Waiting on</dt>
          <dd>
            <MerchantOperationalLabel operations={row.operations} field="waitingOn" />
          </dd>
        </div>
        <div className="min-w-0">
          <dt className="text-[11px] text-[#94A3B8]">Assignee</dt>
          <dd>
            <MerchantOperationalLabel operations={row.operations} field="assigneeUserId" />
          </dd>
        </div>
        <div className="min-w-0">
          <dt className="text-[11px] text-[#94A3B8]">Owner</dt>
          <dd className="truncate text-[#3B4A5C]" title={row.ownerName}>
            {row.ownerName}
          </dd>
        </div>
        <div className="min-w-0">
          <dt className="text-[11px] text-[#94A3B8]">Revenue</dt>
          <dd>
            <RevenueCell row={row} />
          </dd>
        </div>
      </dl>
      <div className="mt-3 flex items-center justify-between gap-2 border-t border-[#F1F4F7] pt-3">
        <div className="min-w-0">
          <LastActivity row={row} />
        </div>
        <ActionsMenu row={row} />
      </div>
    </div>
  );
}

function EmptyState() {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-[#D7DEE7] bg-white px-6 py-16 text-center">
      <span className="mb-4 flex size-12 items-center justify-center rounded-full bg-[#EAF6F4]">
        <Store className="size-6 text-[#0F766E]" strokeWidth={1.7} />
      </span>
      <h2
        style={serif}
        className="text-[20px] font-medium tracking-[-0.01em] text-[#172033]"
      >
        No merchants in this portfolio yet
      </h2>
      <p className="mt-2 max-w-md text-[13px] leading-relaxed text-[#7A8696]">
        Start an application to begin tracking merchants, revenue, and follow-up
        across your book of business.
      </p>
      <div className="mt-5 flex flex-col items-center gap-2 sm:flex-row">
        <NewApplicationButton className="inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-[#0F766E] px-3.5 py-2 text-[12.5px] font-medium text-white hover:bg-[#0B5E59]">
          <FilePlus className="size-3.5" />
          Start an application
        </NewApplicationButton>
        <Link
          href="/applications"
          className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#E5EAF0] bg-white px-3.5 py-2 text-[12.5px] font-medium text-[#3B4A5C] hover:border-[#0F766E]/40 hover:bg-[#EAF6F4]"
        >
          <ExternalLink className="size-3.5" />
          Go to applications
        </Link>
      </div>
    </div>
  );
}

export function MerchantsListClient({ rows, currentUserId, people = [] }: { rows: MerchantListRow[]; currentUserId: string; people?: MerchantPersonOption[] }) {
  // Pinned @3xl/workspace is 48rem; measure the workspace, including drawer compression.
  const { containerRef, hasMeasuredWorkspaceWidth, isWorkspaceNarrow } =
    useWorkspaceNarrow(768);
  const [quick, setQuick] = useState<MerchantQuickView>(null);
  const [query, setQuery] = useState("");
  const [date, setDate] = useState<ListDateRange>(DEFAULT_LIST_DATE_RANGE);
  const [filters, setFilters] = useState<MerchantFilter[]>([]);
  const today = operationalDayKey(new Date());
  const dimensions = useMemo(() => merchantFilterDimensions(rows), [rows]);
  const selection = useMemo(
    () => ({ quick, query, date, filters }),
    [quick, query, date, filters],
  );
  const visible = useMemo(
    () => filterMerchantRows(rows, selection, today, currentUserId),
    [rows, selection, today, currentUserId],
  );
  const context = useMemo(
    () => merchantListPageContext(rows, visible, selection),
    [rows, visible, selection],
  );
  useAssistantPageContextRegistration(context);
  const clearSecondaryFilters = (button: HTMLButtonElement) => {
    const next = button
      .closest("main")
      ?.querySelector<HTMLButtonElement>('button[aria-label^="Filters"]');
    setFilters([]);
    // Both reset controls can disappear; keep focus in the list controls.
    requestAnimationFrame(() => next?.focus());
  };
  const clear = (button: HTMLButtonElement) => {
    setQuick(null);
    setQuery("");
    setDate(DEFAULT_LIST_DATE_RANGE);
    clearSecondaryFilters(button);
  };
  const toggle = (filter: MerchantFilter) =>
    setFilters((current) =>
      current.some(
        (item) => item.key === filter.key && item.value === filter.value,
      )
        ? current.filter(
            (item) => item.key !== filter.key || item.value !== filter.value,
          )
        : [...current, filter],
    );
  const isEmpty = rows.length === 0;
  return (
    <div ref={containerRef} className="min-h-full bg-white">
      <ListPageHeader
        title="Merchants"
        helper="Manage approved merchants, track eMRR, and bring residual performance into one ongoing record."
        total={isEmpty ? undefined : rows.length}
        visible={visible.length}
      />
      {!isEmpty && (
        <>
          <ListControlRow
            quickViews={
              <>
                {MERCHANT_QUICK_VIEWS.map(({ value, label }) => (
                  <ListQuickView
                    key={value ?? "all"}
                    active={quick === value}
                    onSelect={() => setQuick(value)}
                  >
                    {label}
                  </ListQuickView>
                ))}
              </>
            }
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
                  onToggle={toggle}
                />
              </>
            }
            chips={
              filters.length ? (
                <>
                  {filters.map((filter, index) => (
                    <ListFilterChip
                      key={`${filter.key}:${filter.value}`}
                      filter={filter}
                      dimension={dimensions.find(
                        (dimension) => dimension.key === filter.key,
                      )!}
                      onRemove={() =>
                        setFilters((current) =>
                          current.filter((_, i) => i !== index),
                        )
                      }
                      onChange={(value) =>
                        setFilters((current) =>
                          current
                            .map((item, i) =>
                              i === index ? { ...item, value } : item,
                            )
                            .filter(
                              (item, i, all) =>
                                all.findIndex(
                                  (other) =>
                                    other.key === item.key &&
                                    other.value === item.value,
                                ) === i,
                            ),
                        )
                      }
                    />
                  ))}
                  <button
                    type="button"
                    onClick={(event) =>
                      clearSecondaryFilters(event.currentTarget)
                    }
                    className="ml-1 text-[12px] font-medium text-[#7A8696] underline-offset-2 hover:text-[#0F766E] hover:underline"
                  >
                    Clear detailed filters
                  </button>
                </>
              ) : undefined
            }
          />
        </>
      )}
      <div className="px-4 pb-6 sm:px-5">
        <div className="mt-4">
          {isEmpty ? (
            <EmptyState />
          ) : visible.length === 0 ? (
            <div
              role="status"
              className="flex flex-col items-center justify-center rounded-xl border border-[#E5EAF0] bg-white px-6 py-14 text-center"
            >
              <span className="mb-3 flex size-10 items-center justify-center rounded-full bg-[#EAF6F4]">
                <Search className="size-5 text-[#0F766E]" />
              </span>
              <p className="text-[13px] font-semibold text-[#172033]">
                No merchants match your filters
              </p>
              <p className="mt-1 text-[12px] text-[#7A8696]">
                Try a wider date range or clear the filters.
              </p>
              <button
                type="button"
                onClick={(event) => clear(event.currentTarget)}
                className="mt-4 text-[12.5px] font-medium text-[#0F766E] hover:text-[#0B5E59]"
              >
                Clear filters
              </button>
            </div>
          ) : (
            <>
              {hasMeasuredWorkspaceWidth &&
                (isWorkspaceNarrow ? (
                  <div className="flex flex-col gap-3">
                    {visible.map((row) => (
                      <MerchantCard key={row.id} row={row} />
                    ))}
                  </div>
                ) : (
                  <MerchantsTable rows={visible} people={people} />
                ))}
              <p className="mt-4 text-[12px] text-[#94A3B8]">
                {visible.length}{" "}
                {visible.length === 1 ? "merchant" : "merchants"}
              </p>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
