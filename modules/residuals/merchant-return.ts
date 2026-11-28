import { uuid } from "@/modules/merchants/accounts";
import { validMonth } from "./intake-contracts";

export type MonthSort = {
  key: "name" | "accounts" | "revenue" | "earnings" | "status";
  dir: "asc" | "desc";
} | null;
/** Navigation hints only. Readers still decide which revisions and records exist. */
export type MonthReturnView = {
  tab: "results" | "files";
  basis: "draft" | "published";
  revision: number;
  query: string;
  provider: string;
  partner: string;
  show: "all" | "attention";
  sort: MonthSort;
  limit: number;
  scroll: number;
};
export const defaultMonthView = (
  tab: MonthReturnView["tab"],
  basis: MonthReturnView["basis"],
  revision: number,
): MonthReturnView => ({
  tab,
  basis,
  revision,
  query: "",
  provider: "all",
  partner: "all",
  show: "all",
  sort: null,
  limit: 50,
  scroll: 0,
});
const integer = (v: unknown, min: number, max: number): v is number =>
  typeof v === "number" && Number.isSafeInteger(v) && v >= min && v <= max;
const text = (v: unknown, max: number): v is string =>
  typeof v === "string" && v.length <= max && !/[\u0000-\u001f]/.test(v);

export function parseMonthView(raw: unknown): MonthReturnView | null {
  if (typeof raw !== "string" || raw.length > 3000) return null;
  try {
    const v = JSON.parse(raw);
    if (
      !v ||
      Array.isArray(v) ||
      typeof v !== "object" ||
      Object.keys(v).sort().join() !==
        "basis,limit,partner,provider,query,revision,scroll,show,sort,tab" ||
      !["results", "files"].includes(v.tab) ||
      !["draft", "published"].includes(v.basis) ||
      !integer(v.revision, 1, 1000000) ||
      !text(v.query, 500) ||
      !text(v.provider, 150) ||
      !v.provider ||
      !(v.partner === "all" || uuid(v.partner)) ||
      !["all", "attention"].includes(v.show) ||
      !integer(v.limit, 50, 100000) ||
      v.limit % 50 !== 0 ||
      !integer(v.scroll, 0, 10000000)
    )
      return null;
    if (
      v.sort !== null &&
      (!v.sort ||
        Array.isArray(v.sort) ||
        Object.keys(v.sort).sort().join() !== "dir,key" ||
        !["name", "accounts", "revenue", "earnings", "status"].includes(
          v.sort.key,
        ) ||
        !["asc", "desc"].includes(v.sort.dir))
    )
      return null;
    return v as MonthReturnView;
  } catch {
    return null;
  }
}

export function parseMerchantOrigin(from: unknown, view?: unknown) {
  if (typeof from !== "string") return null;
  const parts = from.split(":");
  if (
    parts[0] === "month" &&
    parts.length === 2 &&
    validMonth(`${parts[1]}-01`)
  ) {
    const state = view === undefined ? undefined : parseMonthView(view);
    if (state === null) return null;
    return { kind: "month" as const, month: parts[1], view: state };
  }
  if (
    parts[0] === "partner" &&
    (parts.length === 2 || parts.length === 3) &&
    uuid(parts[1]) &&
    view === undefined
  ) {
    const tab = parts.length === 2 ? "economics" : parts[2];
    if (!["economics", "earnings", "merchants", "agreements"].includes(tab))
      return null;
    return { kind: "partner" as const, id: parts[1], tab };
  }
  return null;
}

export function monthBackHref(month: string, view?: MonthReturnView) {
  return `/residuals/${month}${view ? `?${new URLSearchParams({ view: JSON.stringify(view) })}` : ""}`;
}

export function monthMerchantHref(
  id: string,
  month: string,
  view: MonthReturnView,
  tab = "residuals",
) {
  return `/merchants/${encodeURIComponent(id)}?${new URLSearchParams({
    tab,
    month,
    from: `month:${month}`,
    view: JSON.stringify(view),
  })}`;
}
