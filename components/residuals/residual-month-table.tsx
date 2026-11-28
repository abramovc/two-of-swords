"use client";
// Structure, controls and row composition: pinned 0c448e4 residual-month-table.
import { useId, useState, type Dispatch, type SetStateAction } from "react";
import { MonthMerchantLink } from "./month-return";
import type { MonthReturnView } from "@/modules/residuals/merchant-return";
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronsUpDown,
  History,
  PencilLine,
  Search,
} from "lucide-react";
import type {
  ResidualResult,
  ResultEvidence,
} from "@/modules/residuals/results-contracts";
import {
  accountKey,
  needsAttention,
  population,
  revenueFor,
  earningsFor,
  usd,
  sum,
  compare,
} from "@/modules/residuals/results-presentation";
import { asPercent, decimalText, fromCents } from "@/modules/residuals/decimal";
import {
  eyebrowClass,
  focusRing,
  inputClass,
  quietButton,
  secondaryButton,
} from "@/components/partners/pinned/term-controls";
import { AppSelect } from "@/components/partners/pinned/app-select";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from "./pinned/sheet";
import { cn } from "@/lib/utils";
import { formatMonth } from "@/modules/residuals/intake-contracts";
import {
  MerchantTermsDetail,
  merchantChangeMarker,
  ResultSources,
  ResultHistory,
} from "./residual-result-evidence";
import { rowStatus } from "@/modules/residuals/month-workspace-presentation";
import { StatusLabel } from "./residual-month-shared";
type SortKey = "name" | "accounts" | "revenue" | "earnings" | "status";
type Sort = { key: SortKey; dir: "asc" | "desc" } | null;
const TEXT_KEYS: SortKey[] = ["name", "status"];
const COLS = "sm:grid-cols-[minmax(0,1fr)_9rem_8rem_8rem_8rem_1rem]",
  PAGE_SIZE = 50;
export function MonthMerchantTable({
  result: r,
  view,
  onViewChange,
  provider,
  onProviderChange,
  onReviewAttention,
  onEdit,
}: {
  result: ResidualResult;
  view: MonthReturnView;
  onViewChange: Dispatch<SetStateAction<MonthReturnView>>;
  provider: string;
  onProviderChange: (v: string) => void;
  onReviewAttention: () => void;
  onEdit: (id: string, mode: "allocation" | "adjustment") => void;
}) {
  const uid = useId(),
    [open, setOpen] = useState<string | null>(null),
    [details, setDetails] = useState<{
      id: string;
      focus: "details" | "history";
    } | null>(null);
  const { partner, show, limit, query, sort } = view;
  const setPartner = (partner: string) =>
    onViewChange((v) => ({ ...v, partner }));
  const setShow = (show: "all" | "attention") =>
    onViewChange((v) => ({ ...v, show }));
  const setLimit = (value: SetStateAction<number>) =>
    onViewChange((v) => ({
      ...v,
      limit: typeof value === "function" ? value(v.limit) : value,
    }));
  const setQuery = (query: string) => onViewChange((v) => ({ ...v, query }));
  const setSort = (value: SetStateAction<Sort>) =>
    onViewChange((v) => ({
      ...v,
      sort: typeof value === "function" ? value(v.sort) : value,
    }));
  const otherCategory = provider === "category:other-processors";
  const providerLabel = otherCategory ? "Other processors" : provider;
  const providers = [...new Set(r.evidence.map((l) => l.provider))].sort();
  const grouped = [
    ...new Set([
      ...r.evidence.map((l) => l.merchantId ?? accountKey(l)),
      ...r.inputs.adjustments.map((a) => a.merchant_id),
      ...(r.inputs.merchantIds ?? []),
    ]),
  ].map((id) => ({
    id,
    merchant: r.merchants.find((m) => m.id === id) ?? null,
    all: r.evidence.filter((l) => (l.merchantId ?? accountKey(l)) === id),
  }));
  const all = grouped.flatMap((g) => {
    let lines = g.all.filter(
      (l) => provider === "all" || (otherCategory ? l.catalogId === "other-processors" : l.provider === provider),
    );
    if (partner !== "all")
      lines = lines.filter((l) =>
        r.recipients
          .find((p) => p.payeeId === partner)
          ?.detail.lines.some(
            (d) =>
              d.contributionId === l.id ||
              (!d.contributionId && d.merchantId === l.merchantId),
          ),
      );
    const businessRecipient =
      provider === "all" &&
      (partner === "all" ||
        r.recipients.some(
          (p) =>
            p.payeeId === partner &&
            (p.detail.lines.some(
              (d) => !d.contributionId && d.merchantId === g.id,
            ) ||
              p.detail.adjustments.some((a) => a.merchant_id === g.id)),
        ));
    if (!lines.length && !businessRecipient) return [];
    const revenue = revenueFor(r, lines),
      earnings = earningsFor(
        r,
        lines,
        g.merchant?.id ?? null,
        partner,
        provider === "all",
      );
    const status = rowStatus(r, lines, g.id);
    const attention = needsAttention(r, lines, g.id) || !r.current;
    if (show === "attention" && !attention) return [];
    const excluded =
      lines.length > 0 &&
      lines.every((l) =>
        r.summary.contributions.some(
          (c) => c.id === l.id && (!c.included || c.allocationExcluded),
        ),
      );
    const noResidual =
      lines.length > 0 &&
      lines.every((l) =>
        r.summary.contributions.some(
          (c) => c.id === l.id && c.noResidual && c.included,
        ),
      );
    const exclusionLabel = lines.every((l) =>
      r.summary.contributions.some((c) => c.id === l.id && !c.included),
    )
      ? "Revenue excluded"
      : lines.every((l) =>
            r.summary.contributions.some(
              (c) => c.id === l.id && c.included && c.allocationExcluded,
            ),
          )
        ? "Allocation excluded"
        : "Excluded components";
    return [
      {
        ...g,
        lines,
        revenue,
        earnings,
        attention,
        status,
        excluded,
        exclusionLabel,
        noResidual,
      },
    ];
  });
  const q = query.trim().toLowerCase();
  const rows = all
    .filter(
      (g) =>
        !q ||
        [
          g.merchant?.name,
          g.id,
          ...g.lines.flatMap((l) => [
            l.identifier,
            l.accountId,
            ...(l.rawIdentifiers.identifiers ?? []).map((i) => i.value),
          ]),
        ].some((v) => v?.toLowerCase().includes(q)),
    )
    .map((r, i) => ({ r, i }))
    .sort((a, b) => {
      if (!sort) return a.i - b.i;
      const value = (v: (typeof all)[number]): string | null =>
        sort.key === "name"
          ? (v.merchant?.name ?? "Unresolved account")
          : sort.key === "status"
            ? v.status
            : sort.key === "accounts"
              ? String(new Set(v.lines.map(accountKey)).size)
              : sort.key === "revenue"
                ? v.revenue.value
                : v.earnings.value;
      const x = value(a.r),
        y = value(b.r);
      if (x === null || y === null)
        return x === y ? a.i - b.i : x === null ? 1 : -1;
      const c = TEXT_KEYS.includes(sort.key)
        ? x.localeCompare(y)
        : compare(x, y);
      return (sort.dir === "asc" ? c : -c) || a.i - b.i;
    })
    .map((v) => v.r);
  const visible = rows.slice(0, limit),
    filtered = provider !== "all" || partner !== "all" || show !== "all" || !!q;
  const reset = () => {
    setLimit(PAGE_SIZE);
    setOpen(null);
  };
  const toggleSort = (key: SortKey) => {
    setSort((s) => {
      const first = TEXT_KEYS.includes(key) ? "asc" : "desc";
      return !s || s.key !== key
        ? { key, dir: first }
        : s.dir === first
          ? { key, dir: first === "asc" ? "desc" : "asc" }
          : null;
    });
    reset();
  };
  const filteredRevenue = rows.some(
    (v) => v.revenue.partial || v.revenue.value === null,
  )
    ? null
    : sum(rows.map((v) => v.revenue.value));
  const filteredEarnings = rows.some(
    (v) => v.earnings.partial || v.earnings.value === null,
  )
    ? null
    : sum(rows.map((v) => v.earnings.value));
  return (
    <section aria-labelledby="month-merchants" className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h2
          id="month-merchants"
          className="text-[17px] font-medium text-[#172033]"
        >
          Merchants
        </h2>
      </div>
      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end">
        <div className="flex flex-col gap-1 sm:min-w-64 sm:flex-1 lg:max-w-80">
          <label
            htmlFor={`${uid}-search`}
            className="text-[13px] font-medium text-[#172033]"
          >
            Search
          </label>
          <div className="relative">
            <Search
              className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-[#66727F]"
              strokeWidth={1.75}
              aria-hidden
            />
            <input
              id={`${uid}-search`}
              type="search"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setLimit(PAGE_SIZE);
                setOpen(null);
              }}
              placeholder="Merchant, MID or account ID"
              autoComplete="off"
              className={cn(inputClass, "h-9 w-full pl-8")}
            />
          </div>
        </div>
        <Filter
          id={uid + "provider"}
          label="Provider"
          value={provider}
          onChange={(v) => {
            onProviderChange(v);
            reset();
          }}
          options={[
            { value: "all", label: "All providers" },
            ...(r.evidence.some((l) => l.catalogId === "other-processors")
              ? [
                  {
                    value: "category:other-processors",
                    label: "Other processors · file category",
                  },
                ]
              : []),
            ...providers.map((v) => ({ value: v, label: v })),
          ]}
        />
        <Filter
          id={uid + "partner"}
          label="Partner"
          value={partner}
          onChange={(v) => {
            setPartner(v);
            reset();
          }}
          options={[
            { value: "all", label: "All Partners" },
            ...r.recipients.map((p) => ({ value: p.payeeId, label: p.name })),
          ]}
        />
        <div
          role="radiogroup"
          aria-label="Show"
          className="inline-flex self-start rounded-[8px] border border-[#D8DEE6] p-0.5 sm:self-auto"
        >
          {(["all", "attention"] as const).map((v) => (
            <button
              key={v}
              type="button"
              role="radio"
              aria-checked={show === v}
              onClick={() => {
                setShow(v);
                reset();
              }}
              className={cn(
                "h-8 rounded-[6px] px-3 text-[13px] font-medium",
                focusRing,
                show === v
                  ? "bg-[#E6F2F0] text-[#0F766E]"
                  : "text-[#66727F] hover:text-[#172033]",
              )}
            >
              {v === "all" ? "All" : "Needs attention"}
            </button>
          ))}
        </div>
        {filtered && (
          <button
            type="button"
            className={cn(
              quietButton,
              "h-9 self-start px-3 text-[#66727F] hover:text-[#172033] sm:self-auto",
            )}
            onClick={() => {
              onProviderChange("all");
              setPartner("all");
              setShow("all");
              setQuery("");
              reset();
            }}
          >
            Clear filters
          </button>
        )}
      </div>
      {filtered && (
        <p
          className="text-pretty text-[13px] text-[#3A4655]"
          aria-live="polite"
        >
          Showing {rows.length} of {grouped.length} · filtered revenue{" "}
          {usd(filteredRevenue)} · filtered Partner earnings{" "}
          {usd(filteredEarnings)}
          {provider !== "all" && (
            <span className="text-[#66727F]">
              {" "}
              · {providerLabel} contributions only, before dollar adjustments and business
              monthly amounts
            </span>
          )}
          {partner !== "all" && provider === "all" && (
            <span className="text-[#66727F]">
              {" "}
              · revenue on accounts where this Partner is allocated
            </span>
          )}
        </p>
      )}
      {!rows.length ? (
        <p className="border-y border-[#C9D1DB] py-6 text-[14px] text-[#66727F]">
          {filtered
            ? "No Merchants match these filters."
            : "No revenue lines have been normalized for this month."}
        </p>
      ) : (
        <div className="flex flex-col border-y border-[#C9D1DB]">
          {/* Column headers are hidden on narrow screens; this exposes the same sort fields and directions. */}
          <div className="flex items-end gap-2 border-b border-[#C9D1DB] px-3 py-2.5 sm:hidden">
            <div className="min-w-0 flex-1">
              <Filter
                id={`${uid}-sort`}
                label="Sort by"
                value={sort?.key ?? "default"}
                onChange={(v: string) => {
                  const key = v === "default" ? null : (v as SortKey);
                  setSort(
                    key
                      ? { key, dir: TEXT_KEYS.includes(key) ? "asc" : "desc" }
                      : null,
                  );
                  setLimit(PAGE_SIZE);
                  setOpen(null);
                }}
                options={[
                  { value: "default", label: "Default order" },
                  { value: "name", label: "Merchant" },
                  { value: "accounts", label: "Accounts" },
                  {
                    value: "revenue",
                    label:
                      provider !== "all" ? `${providerLabel} revenue` : "Revenue",
                  },
                  {
                    value: "earnings",
                    label:
                      partner !== "all"
                        ? "Partner’s earnings"
                        : "Partner earnings",
                  },
                  { value: "status", label: "Status" },
                ]}
              />
            </div>
            {sort && (
              <button
                type="button"
                className={cn(quietButton, "h-9 shrink-0 px-3")}
                aria-label={`Sort direction: ${sort.dir === "asc" ? "ascending" : "descending"}. Switch direction`}
                onClick={() => {
                  setSort({
                    key: sort.key,
                    dir: sort.dir === "asc" ? "desc" : "asc",
                  });
                  setLimit(PAGE_SIZE);
                  setOpen(null);
                }}
              >
                {sort.dir === "asc"
                  ? TEXT_KEYS.includes(sort.key)
                    ? "A to Z"
                    : "Low to high"
                  : TEXT_KEYS.includes(sort.key)
                    ? "Z to A"
                    : "High to low"}
              </button>
            )}
          </div>
          <div
            className={cn(
              "hidden items-center gap-4 border-b border-[#C9D1DB] px-3 py-2 sm:grid",
              COLS,
            )}
          >
            <SortHeader
              label="Merchant"
              k="name"
              sort={sort}
              onSort={toggleSort}
            />
            <SortHeader
              label="Accounts"
              k="accounts"
              sort={sort}
              onSort={toggleSort}
            />
            {
              <SortHeader
                label={provider !== "all" ? `${providerLabel} revenue` : "Revenue"}
                k="revenue"
                sort={sort}
                onSort={toggleSort}
                right
              />
            }
            <SortHeader
              label={
                partner !== "all" ? "Partner’s earnings" : "Partner earnings"
              }
              k="earnings"
              sort={sort}
              onSort={toggleSort}
              right
            />
            <SortHeader
              label="Status"
              k="status"
              sort={sort}
              onSort={toggleSort}
            />
            <span />
          </div>
          <ul className="flex flex-col divide-y divide-[#EEF2F6]">
            {visible.map((v) => {
              const p = population(r, v.lines),
                expanded = open === v.id,
                revised = r.inputs.adjustments.some(
                  (a) => a.merchant_id === v.id,
                ),
                name = v.merchant?.name ?? "Unresolved account";
              return (
                <li key={v.id}>
                  <div
                    className={cn(
                      "relative grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1 px-3 py-2.5 text-[14px]",
                      COLS,
                      expanded && "bg-sidebar-accent",
                    )}
                  >
                    <span className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-0.5">
                      {v.merchant ? (
                        <MonthMerchantLink
                          id={v.id}
                          className={cn(
                            "relative z-10 rounded-sm text-[15px] font-medium text-[#172033] hover:text-[#0F766E] hover:underline",
                            focusRing,
                          )}
                        >
                          {name}
                        </MonthMerchantLink>
                      ) : (
                        <button
                          className={cn(
                            "relative z-10 rounded-sm text-left text-[15px] text-[#172033] hover:text-[#0F766E]",
                            focusRing,
                          )}
                          onClick={onReviewAttention}
                        >
                          {name}
                          <span className="block break-all font-mono text-[12px] text-[#66727F]">
                            {v.lines[0]?.identifier}
                          </span>
                        </button>
                      )}
                      {r.reviewRequired?.includes(v.id) && (
                        <span className="text-[12px] font-medium text-[#B45309]">
                          Review updated result
                        </span>
                      )}
                      {r.termConflicts.includes(v.id) && (
                        <span className="text-[12px] font-medium text-[#B45309]">
                          Terms changed since review
                        </span>
                      )}
                      {r.inputs.changes.some((c) =>
                        r.inputs.scopes.some(
                          (s) =>
                            s.id === c.schedule_id && s.merchant_id === v.id,
                        ),
                      ) && (
                        <span className="text-[12px] font-medium text-[#0F766E]">
                          {merchantChangeMarker(r, v.id)}
                        </span>
                      )}
                      {revised && (
                        <button
                          type="button"
                          onClick={() =>
                            setDetails({ id: v.id, focus: "history" })
                          }
                          className={cn(
                            "relative z-10 inline-flex items-center gap-1 rounded-sm text-[12px] font-medium text-[#0F766E] hover:underline",
                            focusRing,
                          )}
                        >
                          <History
                            className="size-3.5"
                            strokeWidth={1.75}
                            aria-hidden
                          />
                          Revised
                        </button>
                      )}
                    </span>
                    <span className="text-[13px] text-[#66727F]">
                      {[
                        p.mids &&
                          `${p.mids} processor${p.mids === 1 ? "" : "s"}`,
                        p.gateways &&
                          `${p.gateways} gateway${p.gateways === 1 ? "" : "s"}`,
                      ]
                        .filter(Boolean)
                        .join(" · ") || "No accounts"}
                    </span>
                    <Value label="Revenue" className="text-[#3A4655]">
                      {usd(v.revenue.value)}
                      {v.revenue.partial && v.revenue.value !== null && (
                        <small className="block">Known subtotal</small>
                      )}
                    </Value>
                    <Value
                      label="Partner earnings"
                      className="font-medium text-[#172033]"
                    >
                      {v.excluded && v.earnings.value === null
                        ? "Excluded"
                        : usd(v.earnings.value)}
                      {v.earnings.partial && v.earnings.value !== null && (
                        <small className="block font-normal">
                          Known subtotal
                        </small>
                      )}
                    </Value>
                    <span className="text-[13px]">
                      <span className="sr-only">Status </span>
                      <StatusLabel value={v.status} />
                      {v.excluded &&
                        v.exclusionLabel !== "Allocation excluded" && (
                          <span className="block text-[12px] text-[#66727F]">
                            {v.exclusionLabel}
                          </span>
                        )}
                    </span>
                    <button
                      type="button"
                      aria-expanded={expanded}
                      aria-controls={uid + v.id}
                      aria-label={`${expanded ? "Hide" : "Show"} ${name} accounts`}
                      onClick={() => setOpen(expanded ? null : v.id)}
                      className={cn(
                        "col-start-2 row-start-1 rounded-sm text-[#66727F] after:absolute after:inset-0 sm:col-start-auto sm:row-start-auto",
                        focusRing,
                      )}
                    >
                      <ChevronDown
                        className={cn(
                          "size-4 transition-transform",
                          expanded && "rotate-180",
                        )}
                        strokeWidth={1.75}
                        aria-hidden
                      />
                    </button>
                  </div>
                  {expanded && (
                    <div
                      id={uid + v.id}
                      className="flex flex-col gap-4 px-3 pb-5 pt-3"
                    >
                      <ResultBreakdown
                        result={r}
                        lines={v.lines}
                        merchantId={v.merchant?.id ?? null}
                        partner={partner}
                        includeBusinessAmounts={provider === "all"}
                      />
                      {v.merchant && (
                        <MerchantTermsDetail result={r} merchantId={v.id} />
                      )}
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          className={secondaryButton}
                          onClick={() =>
                            setDetails({ id: v.id, focus: "details" })
                          }
                        >
                          View details
                        </button>
                        {v.merchant && r.status === "draft" && (
                          <>
                            <button
                              type="button"
                              className={cn(
                                quietButton,
                                "h-9 px-3 text-[#3A4655] hover:text-[#0F766E]",
                              )}
                              onClick={() => onEdit(v.id, "allocation")}
                            >
                              Edit allocation
                            </button>
                            <button
                              type="button"
                              className={cn(
                                quietButton,
                                "h-9 gap-1.5 px-3 text-[#3A4655] hover:text-[#0F766E]",
                              )}
                              onClick={() => onEdit(v.id, "adjustment")}
                            >
                              <PencilLine
                                className="size-4"
                                strokeWidth={1.75}
                                aria-hidden
                              />
                              Adjust earnings
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}
      {rows.length > 0 && (
        <div className="flex items-center justify-between gap-3 text-[13px] text-[#66727F]">
          <span className="tabular-nums" aria-live="polite">
            Showing {visible.length} of {rows.length}
          </span>
          {visible.length < rows.length && (
            <button
              type="button"
              className={secondaryButton}
              onClick={() => setLimit((l) => l + PAGE_SIZE)}
            >
              Load {Math.min(PAGE_SIZE, rows.length - visible.length)} more
            </button>
          )}
        </div>
      )}

      <Sheet open={!!details} onOpenChange={(v) => !v && setDetails(null)}>
        <SheetContent className="w-full gap-0 overflow-y-auto bg-white sm:max-w-[520px]">
          {details && (
            <>
              <SheetHeader className="border-b border-[#E5EAF0] px-5 py-4">
                <SheetTitle className="text-[17px] font-medium text-[#172033]">
                  {formatMonth(r.month)} details
                </SheetTitle>
                <SheetDescription className="text-[13px] text-[#66727F]">
                  Reported amounts, sources and revisions.
                </SheetDescription>
              </SheetHeader>
              <div className="flex flex-col gap-7 px-5 py-5">
                <section className="flex flex-col gap-2">
                  <h3 className={eyebrowClass}>Reported final amounts</h3>
                  <p className="text-[12px] text-[#66727F]">
                    Reported amounts are separate from calculated earnings. No
                    supported final-report comparison is available for these
                    lines.
                  </p>
                  <ul className="flex flex-col divide-y divide-[#EEF2F6] border-y border-[#EEF2F6]">
                    {r.recipients
                      .filter(
                        (p) =>
                          p.detail.lines.some(
                            (l) => l.merchantId === details.id,
                          ) ||
                          p.detail.adjustments.some(
                            (a) => a.merchant_id === details.id,
                          ),
                      )
                      .map((p) => (
                        <li
                          key={p.payeeId}
                          className="flex flex-col gap-2 py-3"
                        >
                          <span className="text-[14px] font-medium text-[#172033]">
                            {p.name}
                          </span>
                          <dl className="grid grid-cols-2 gap-x-4 text-[13px] tabular-nums">
                            <div className="flex flex-col">
                              <dt className="text-[12px] text-[#66727F]">
                                {earningsFor(
                                  r,
                                  grouped.find((g) => g.id === details.id)
                                    ?.all ?? [],
                                  details.id,
                                  p.payeeId,
                                ).partial &&
                                earningsFor(
                                  r,
                                  grouped.find((g) => g.id === details.id)
                                    ?.all ?? [],
                                  details.id,
                                  p.payeeId,
                                ).value !== null
                                  ? "Known subtotal"
                                  : "Calculated"}
                              </dt>
                              <dd>
                                {usd(
                                  earningsFor(
                                    r,
                                    grouped.find((g) => g.id === details.id)
                                      ?.all ?? [],
                                    details.id,
                                    p.payeeId,
                                  ).value,
                                )}
                              </dd>
                            </div>
                            <div className="flex flex-col">
                              <dt className="text-[12px] text-[#66727F]">
                                Reported
                              </dt>
                              <dd>Not available</dd>
                            </div>
                          </dl>
                        </li>
                      ))}
                  </ul>
                </section>
                <ResultSources
                  result={r}
                  lines={grouped.find((g) => g.id === details.id)?.all ?? []}
                />
                <ResultHistory
                  result={r}
                  lines={grouped.find((g) => g.id === details.id)?.all ?? []}
                  merchantId={details.id}
                  first={details.focus === "history"}
                />
              </div>
            </>
          )}
        </SheetContent>
      </Sheet>
    </section>
  );
}
export function ResultBreakdown({
  result: r,
  lines,
  merchantId,
  partner = "all",
  includeBusinessAmounts = true,
}: {
  result: ResidualResult;
  lines: ResultEvidence[];
  merchantId: string | null;
  partner?: string;
  includeBusinessAmounts?: boolean;
}) {
  const LINE_COLS =
    "sm:grid-cols-[minmax(0,1.5fr)_7rem_minmax(0,1fr)_4.5rem_7rem]";
  const rows: {
    key: string;
    account: React.ReactNode;
    revenue: React.ReactNode;
    partner: string;
    rate: string;
    earnings: string;
  }[] = [];
  for (const l of lines) {
    const c = r.summary.contributions.find((c) => c.id === l.id);
    const details = r.recipients
      .filter((p) => partner === "all" || p.payeeId === partner)
      .flatMap((p) =>
        p.detail.lines
          .filter((d) => d.contributionId === l.id)
          .map((d) => ({ p, d })),
      );
    if (!details.length)
      rows.push({
        key: l.id,
        account: (
          <AccountCell
            title={`${l.provider} ${l.accountKind}`}
            id={l.identifier}
            note={l.coordinate}
          />
        ),
        revenue: c?.included ? usd(c.amount) : "Excluded",
        partner: c?.noResidual ? "No downstream residual" : "Not available",
        rate: "Not available",
        earnings:
          c?.allocationExcluded || !c?.included
            ? "Excluded"
            : c?.noResidual || c?.zeroIncomeWithoutTerms
              ? "$0.00"
              : "Not available",
      });
    for (const [{ p, d }, i] of details.map((x, i) => [x, i] as const))
      rows.push({
        key: l.id + p.payeeId + d.scheduleId,
        account: (
          <AccountCell
            title={`${l.provider} ${l.accountKind}`}
            id={l.identifier}
            note={l.coordinate}
          />
        ),
        revenue: i
          ? "Included above"
          : c?.included
            ? usd(c.amount)
            : "Excluded",
        partner: p.name,
        rate:
          d.basis === "source_payout"
            ? `Source Payouts · ${d.sourcePayout?.coordinate ?? "Unavailable"}`
            : d.rate === null
              ? "Not available"
              : asPercent(d.rate) + "%",
        earnings: d.excluded ? "Excluded" : usd(d.amount),
      });
  }
  for (const p of r.recipients.filter(
    (p) => partner === "all" || p.payeeId === partner,
  ))
    for (const l of p.detail.lines.filter(
      (l) =>
        includeBusinessAmounts &&
        !l.contributionId &&
        l.merchantId === merchantId,
    ))
      rows.push({
        key: p.payeeId + l.scheduleId,
        account: (
          <AccountCell
            title="Monthly amount"
            id={null}
            note="Once per business"
          />
        ),
        revenue: "—",
        partner: p.name,
        rate: "Fixed",
        earnings: l.excluded ? "Excluded" : usd(l.amount),
      });
  for (const a of r.inputs.adjustments.filter(
    (a) =>
      includeBusinessAmounts &&
      a.merchant_id === merchantId &&
      (partner === "all" || a.payee_id === partner),
  ))
    rows.push({
      key: a.id,
      account: (
        <AccountCell title="Earnings adjustment" id={null} note={a.reason} />
      ),
      revenue: "—",
      partner: r.partners.find((p) => p.id === a.payee_id)?.name ?? "Partner",
      rate: "Additive",
      earnings: usd(decimalText(fromCents(a.cents))),
    });
  return (
    <div className="flex flex-col">
      <div
        aria-hidden
        className={cn(
          "hidden gap-4 border-b border-[#E3E8EE] pb-2 sm:grid",
          LINE_COLS,
        )}
      >
        {["Account", "Revenue", "Partner", "Rate", "Earnings"].map((h, i) => (
          <span
            key={h}
            className={cn(eyebrowClass, (i === 1 || i >= 3) && "text-right")}
          >
            {h}
          </span>
        ))}
      </div>
      <ul className="flex flex-col divide-y divide-[#EEF2F6]">
        {rows.map((r) => (
          <li
            key={r.key}
            className={cn(
              "grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 py-2.5 text-[14px] tabular-nums sm:items-baseline",
              LINE_COLS,
            )}
          >
            <span className="col-span-2 sm:col-span-1">{r.account}</span>
            <Cell label="Revenue" className="sm:text-right">
              {r.revenue}
            </Cell>
            <Cell label="Partner">{r.partner}</Cell>
            <Cell label="Rate" className="sm:text-right">
              {r.rate}
            </Cell>
            <Cell label="Earnings" className="font-medium sm:text-right">
              {r.earnings}
            </Cell>
          </li>
        ))}
      </ul>
    </div>
  );
}

function AccountCell({
  title,
  id,
  note,
}: {
  title: string;
  id: string | null;
  note?: string;
}) {
  return (
    <span className="flex min-w-0 flex-col">
      <span className="text-[#172033]">{title}</span>
      {(id || note) && (
        <span className="break-all font-mono text-[12px] text-[#66727F]">
          {id ?? <span className="font-sans">{note}</span>}
        </span>
      )}
    </span>
  );
}

function Cell({
  label,
  className,
  children,
}: {
  label: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <span
      className={cn(
        "col-span-2 flex justify-between gap-4 text-[#172033] sm:col-span-1 sm:block",
        className,
      )}
    >
      <span className="text-[12px] font-normal text-[#66727F] sm:sr-only">
        {label}
      </span>
      <span>{children}</span>
    </span>
  );
}
function Filter({
  id,
  label,
  value,
  onChange,
  options,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: { value: string; label: string }[];
}) {
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-[13px] font-medium text-[#172033]">
        {label}
      </label>
      <AppSelect
        id={id}
        value={value}
        onValueChange={onChange}
        options={options}
        className={cn(inputClass, "h-9 sm:w-48")}
      />
    </div>
  );
}
function Value({
  label,
  className,
  children,
}: {
  label: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <span
      className={cn(
        "col-span-2 flex justify-between gap-4 tabular-nums sm:col-span-1 sm:block sm:text-right",
        className,
      )}
    >
      <span className="text-[12px] font-normal text-[#66727F] sm:sr-only">
        {label}
      </span>
      <span>{children}</span>
    </span>
  );
}

function SortHeader({
  label,
  k,
  sort,
  onSort,
  right,
}: {
  label: string;
  k: SortKey;
  sort: Sort;
  onSort: (k: SortKey) => void;
  right?: boolean;
}) {
  const active = sort?.key === k;
  const text = TEXT_KEYS.includes(k);
  const dirLabel = active
    ? sort!.dir === "asc"
      ? text
        ? "A to Z"
        : "ascending"
      : text
        ? "Z to A"
        : "descending"
    : "not sorted";
  const Icon = !active
    ? ChevronsUpDown
    : sort!.dir === "asc"
      ? ArrowUp
      : ArrowDown;
  return (
    <button
      type="button"
      onClick={() => onSort(k)}
      aria-label={`${label}, ${dirLabel}. Change sort`}
      className={cn(
        eyebrowClass,
        "inline-flex items-center gap-1 rounded-sm hover:text-[#172033]",
        active ? "text-[#172033]" : "text-[#3A4655]",
        right && "justify-self-end",
        focusRing,
      )}
    >
      {label}
      <Icon
        className={cn("size-3", active ? "text-[#0F766E]" : "text-[#9AA4B0]")}
        aria-hidden
      />
    </button>
  );
}
