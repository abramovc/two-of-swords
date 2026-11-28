import {
  isInListDateRange,
  type ListDateRange,
} from "../../lib/list-date-range";

export type OnlineFormQuickView = "All" | "Published" | "Draft";
export type OnlineFormFilterKey = "status" | "owner" | "package";
export type OnlineFormListFilter = {
  key: OnlineFormFilterKey;
  value: string | null;
};

type ListRow = {
  name: string;
  publicTitle: string | null;
  slug: string | null;
  status: string;
  archivedAt: Date | null;
  updatedAt: Date;
  packetPackage: string;
  assignedAgentUserName: string | null;
  assignedAgentUserEmail: string;
};

export function onlineFormListStatus(
  form: Pick<ListRow, "status" | "archivedAt">,
) {
  return form.archivedAt ? "archived" : form.status;
}

export function onlineFormListOwner(
  form: Pick<ListRow, "assignedAgentUserName" | "assignedAgentUserEmail">,
) {
  return form.assignedAgentUserName ?? form.assignedAgentUserEmail;
}

/** Presentation predicates only; preserve the authorized query's cohort and order. */
export function filterOnlineForms<T extends ListRow>(
  forms: T[],
  {
    query,
    view,
    date,
    today,
    filters,
  }: {
    query: string;
    view: OnlineFormQuickView;
    date: ListDateRange;
    today: string;
    filters: OnlineFormListFilter[];
  },
): T[] {
  const search = query.trim().toLowerCase();
  const statuses = filters.filter((f) => f.key === "status");
  return forms.filter((form) => {
    const status = onlineFormListStatus(form);
    if (status === "archived" && !statuses.some((f) => f.value === "archived"))
      return false;
    if (view !== "All" && status !== view.toLowerCase()) return false;
    if (!isInListDateRange(form.updatedAt, date, today)) return false;
    if (
      search &&
      ![
        form.name || "Untitled form",
        form.publicTitle ?? "",
        form.slug ?? "",
      ].some((value) => value.toLowerCase().includes(search))
    )
      return false;
    return (["status", "owner", "package"] as const).every((key) => {
      const selected = filters.filter((f) => f.key === key);
      const value =
        key === "status"
          ? status
          : key === "owner"
            ? onlineFormListOwner(form)
            : form.packetPackage;
      return selected.length === 0 || selected.some((f) => f.value === value);
    });
  });
}
