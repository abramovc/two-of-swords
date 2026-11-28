import { MERCHANT_STATUS_LABELS, merchantStatusLabel, merchantWaitingLabel } from "./operations";
import type {
  ListFilter,
  ListFilterDimension,
} from "@/components/lists/list-controls";
import { formatOperationalTimestamp } from "@/lib/datetime";
import {
  isInListDateRange,
  listDateLabel,
  type ListDateRange,
} from "@/lib/list-date-range";
import { PRODUCTS } from "@/lib/product-data";
import {
  ASSISTANT_VISIBLE_RECORD_LIMIT,
  capAssistantPageContextItems,
  createAssistantPageContextSnapshot,
} from "@/modules/assistant/page-context-snapshot";
import type { MerchantListRow } from "./queries";

export type MerchantFilterKey =
  "status" | "waitingOn" | "assignee" | "owner";
export type MerchantFilter = ListFilter<MerchantFilterKey>;
export const MERCHANT_QUICK_VIEWS = [
  { value: null, label: "All" },
  { value: "assigned_to_me", label: "Assigned to me" },
  { value: "boarding", label: "Boarding" },
  { value: "live", label: "Live" },
  { value: "waiting_on_payline", label: "Waiting on Two of Swords" },
  { value: "waiting_on_merchant", label: "Waiting on Merchant" },
] as const;
export type MerchantQuickView = (typeof MERCHANT_QUICK_VIEWS)[number]["value"];
export type MerchantListSelection = {
  quick: MerchantQuickView;
  query: string;
  date: ListDateRange;
  filters: MerchantFilter[];
};
export const merchantHref = (id: string) => `/merchants/${id}`;
export const merchantActivityDate = (row: MerchantListRow) =>
  formatOperationalTimestamp(row.lastActivityAt, {
    month: "short",
    day: "numeric",
  }, { includeZoneSuffix: false });

export function merchantFilterDimensions(
  rows: MerchantListRow[],
): ListFilterDimension<MerchantFilterKey>[] {
  // Options come only from already-authorized rows, never the assignment directory.
  const owners = new Map(rows.map((row) => [row.ownerFilterId, row.ownerName]));
  const assignees = new Map(rows.map((row) => [row.operations.assigneeUserId, row.operations.assigneeName]));
  assignees.set(null, "Unassigned");
  return [
    {
      key: "status",
      label: "Status",
      options: Object.entries(MERCHANT_STATUS_LABELS).map(([value, label]) => ({ value, label })),
    },
    {
      key: "waitingOn",
      label: "Waiting on",
      options: ["payline", "merchant", null].map((value) => ({ value, label: merchantWaitingLabel(value) })),
    },
    {
      key: "assignee",
      label: "Assignee",
      options: [...assignees].map(([value, label]) => ({ value, label })),
    },
    {
      key: "owner",
      label: "Owner",
      options: [...owners].map(([value, label]) => ({ value, label })),
    },
  ];
}

function matchesFilter(row: MerchantListRow, filter: MerchantFilter) {
  switch (filter.key) {
    case "status":
      return row.operations.status === filter.value;
    case "waitingOn":
      return row.operations.waitingOn === filter.value &&
        (filter.value !== null || (row.operations.recordOrigin !== "minimal" || row.operations.waitingKnown));
    case "assignee":
      return row.operations.assigneeUserId === filter.value;
    case "owner":
      return row.ownerFilterId === filter.value;
    default:
      return false;
  }
}

function matchesQuickView(row: MerchantListRow, quick: MerchantQuickView, currentUserId: string) {
  switch (quick) {
    case null:
      return true;
    case "assigned_to_me":
      return row.operations.assigneeUserId === currentUserId;
    case "boarding":
    case "live":
      return row.operations.status === quick;
    case "waiting_on_payline":
      return row.operations.waitingOn === "payline";
    case "waiting_on_merchant":
      return row.operations.waitingOn === "merchant";
  }
}

export function filterMerchantRows(
  rows: MerchantListRow[],
  selection: MerchantListSelection,
  today: string,
  currentUserId: string,
) {
  const query = selection.query.trim().toLowerCase();
  const keys = [...new Set(selection.filters.map((filter) => filter.key))];
  return rows.filter((row) => {
    const search = [
      row.id,
      row.displayName,
      row.legalName,
      row.contact,
      row.businessEmail,
      row.businessPhone,
      row.website,
      row.ownerSearchText,
      ...row.applications.flatMap((app) => [
        app.id,
        app.ownerName,
        app.processorTarget,
        app.statusLabel,
        app.product ? PRODUCTS[app.product].name : app.productType,
        app.product ? PRODUCTS[app.product].short : null,
      ]),
    ]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();
    return (
      matchesQuickView(row, selection.quick, currentUserId) &&
      (!query || search.includes(query)) &&
      isInListDateRange(row.lastActivityAt, selection.date, today) &&
      keys.every((key) =>
        selection.filters.some(
          (filter) => filter.key === key && matchesFilter(row, filter),
        ),
      )
    );
  });
}

export function merchantListPageContext(
  rows: MerchantListRow[],
  visible: MerchantListRow[],
  selection: MerchantListSelection,
) {
  const capped = capAssistantPageContextItems(
    visible,
    ASSISTANT_VISIBLE_RECORD_LIMIT,
  );
  const dimensions = merchantFilterDimensions(rows);
  return createAssistantPageContextSnapshot({
    route: "/merchants",
    routePattern: "/merchants",
    pageType: "merchants_list",
    pageTitle: "Merchants",
    workspace: "merchants",
    tabs: MERCHANT_QUICK_VIEWS.map(({ value, label }) => ({ label, active: selection.quick === value })),
    sections: [
      {
        label: "Merchant records",
        summary: `${visible.length} visible of ${rows.length} merchants`,
      },
    ],
    visibleRecords: capped.items.map((row) => ({
      type: "merchant",
      id: row.id,
      title: row.displayName,
      subtitle: row.contact,
      owner: row.ownerName,
      status: merchantStatusLabel(row.operations.status),
      href: merchantHref(row.id),
      visibleFields: [
        { label: "Merchant", value: row.displayName, kind: "merchant" },
        { label: "Contact", value: row.contact, kind: "contact" },
        { label: "Owner", value: row.ownerName, kind: "owner" },
        { label: "Status", value: merchantStatusLabel(row.operations.status), kind: "status" },
        { label: "Waiting on", value: merchantWaitingLabel(row.operations.waitingOn, row.operations.recordOrigin, row.operations.waitingKnown) },
        { label: "Assignee", value: row.operations.assigneeName },
        { label: "eMRR", value: row.revenueDisplay },
        { label: "eMRR basis", value: row.revenueBasis },
        {
          label: "Linked applications",
          value: String(row.applications.length),
          kind: "count",
        },
        {
          label: "Last activity",
          value: `Updated ${merchantActivityDate(row)}`,
          kind: "activity",
        },
      ],
      counts: { linkedApplications: row.applications.length },
      actions: [
        { label: "Open merchant", kind: "open", href: merchantHref(row.id) },
        { label: "Start application", kind: "create_application" },
        ...(row.applications[0]
          ? [
              {
                label: "Open latest application",
                kind: "open",
                href: `/applications/${row.applications[0].id}`,
              },
            ]
          : []),
        { label: "Open documents", kind: "open_documents", disabled: true },
      ],
    })),
    filters: [
      { label: "Last activity", value: listDateLabel(selection.date) },
      ...selection.filters.map((filter) => {
        const dimension = dimensions.find((item) => item.key === filter.key)!;
        return {
          label: dimension.label,
          value:
            dimension.options.find((option) => option.value === filter.value)
              ?.label ?? String(filter.value),
        };
      }),
    ],
    search: {
      placeholder:
        "Search by merchant, email, product, owner, or application ID",
      value: selection.query,
    },
    actions:
      visible.length === 0 && rows.length > 0
        ? [{ label: "Clear filters", kind: "clear_filters" }]
        : [],
    emptyState:
      rows.length === 0
        ? {
            title: "No merchants in this portfolio yet",
            actionLabel: "Start an application",
          }
        : visible.length === 0
          ? {
              title: "No merchants match your filters",
              actionLabel: "Clear filters",
            }
          : undefined,
    limits: {
      visibleRecordsLimit: ASSISTANT_VISIBLE_RECORD_LIMIT,
      visibleRecordsTotal: capped.total,
      truncated: capped.truncated,
    },
  });
}
