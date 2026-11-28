"use client";

import { formatCalendarDate, formatOperationalTimestamp, operationalDayKey } from "@/lib/datetime";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { Calendar, Check, ChevronDown, Plus, Search, X } from "lucide-react";

import { CategoryGlyph, cn } from "@/components/activity/shared";
import type { WorkspaceActivityRow } from "@/modules/activity/read-model";

const DAY_MS = 86_400_000;

function dayKeyToTime(key: string) {
  const [year, month, day] = key.split("-").map(Number);
  return Date.UTC(year, month - 1, day);
}

function keyOf(value: string | number | Date) {
  return operationalDayKey(value);
}

function fmtDay(key: string) {
  return formatCalendarDate(key, { month: "short", day: "numeric" });
}

function getDayLabel(dayKey: string, anchorKey: string) {
  const offset = Math.round(
    (dayKeyToTime(anchorKey) - dayKeyToTime(dayKey)) / DAY_MS
  );

  if (offset === 0) {
    return "Today";
  }

  if (offset === 1) {
    return "Yesterday";
  }

  return fmtDay(dayKey);
}

function formatAbsoluteTime(occurredAt: string) {
  return formatOperationalTimestamp(new Date(occurredAt), {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function formatTimeShort({
  anchorKey,
  asOf,
  occurredAt
}: {
  anchorKey: string;
  asOf: string;
  occurredAt: string;
}) {
  if (keyOf(occurredAt) !== anchorKey) {
    return formatOperationalTimestamp(new Date(occurredAt), {
      hour: "numeric",
      minute: "2-digit",
    });
  }

  const elapsedMs = Math.max(
    0,
    new Date(asOf).getTime() - new Date(occurredAt).getTime()
  );
  const elapsedMinutes = Math.floor(elapsedMs / 60_000);

  if (elapsedMinutes < 1) {
    return "Just now";
  }

  if (elapsedMinutes < 60) {
    return `${elapsedMinutes}m ago`;
  }

  return `${Math.floor(elapsedMinutes / 60)}h ago`;
}

type DatePreset = "today" | "7d" | "30d" | "custom";

const DATE_PRESETS: Array<{
  value: Exclude<DatePreset, "custom">;
  label: string;
}> = [
  { value: "today", label: "Today" },
  { value: "7d", label: "Last 7 days" },
  { value: "30d", label: "Last 30 days" }
];
const DEFAULT_PRESET: DatePreset = "30d";

function dateLabel(preset: DatePreset, from: string, to: string) {
  if (preset === "custom") {
    if (from && to) return `${fmtDay(from)} – ${fmtDay(to)}`;
    if (from) return `From ${fmtDay(from)}`;
    if (to) return `Until ${fmtDay(to)}`;
    return "Custom range";
  }

  return DATE_PRESETS.find((item) => item.value === preset)?.label ?? "Date";
}

function inDateWindow({
  anchorDay,
  from,
  item,
  preset,
  to
}: {
  anchorDay: number;
  from: string;
  item: WorkspaceActivityRow;
  preset: DatePreset;
  to: string;
}) {
  const itemDay = dayKeyToTime(keyOf(item.occurredAt));

  switch (preset) {
    case "today":
      return itemDay === anchorDay;
    case "7d":
      return itemDay >= anchorDay - 6 * DAY_MS;
    case "30d":
      return itemDay >= anchorDay - 29 * DAY_MS;
    case "custom":
      if (from && itemDay < dayKeyToTime(from)) return false;
      if (to && itemDay > dayKeyToTime(to)) return false;
      return true;
  }
}

type Dim = "who" | "business" | "result";

const DIM_LABEL: Record<Dim, string> = {
  who: "Who",
  business: "Business",
  result: "Result"
};

type ResultFilter = "all" | "success" | "failure";
type WhoOption = {
  value: string;
  kind: WorkspaceActivityRow["actorKind"];
};
type BusinessOption = { id: string; name: string };
type FilterState = {
  who: Set<string>;
  businesses: Set<string>;
  result: ResultFilter;
};

function isDimActive(dim: Dim, state: FilterState) {
  switch (dim) {
    case "who":
      return state.who.size > 0;
    case "business":
      return state.businesses.size > 0;
    case "result":
      return state.result !== "all";
  }
}

function dimSummary(
  dim: Dim,
  state: FilterState,
  businessOptions: BusinessOption[]
) {
  switch (dim) {
    case "who":
      return state.who.size === 1
        ? `Who: ${[...state.who][0]}`
        : `Who · ${state.who.size}`;
    case "business": {
      if (state.businesses.size === 1) {
        const id = [...state.businesses][0];
        return `Business: ${
          businessOptions.find((business) => business.id === id)?.name ??
          "Unavailable"
        }`;
      }

      return `Business · ${state.businesses.size}`;
    }
    case "result":
      return `Result: ${state.result === "success" ? "Success" : "Failure"}`;
  }
}

function useOutside<T extends HTMLElement>(active: boolean, onOut: () => void) {
  const ref = useRef<T>(null);

  useEffect(() => {
    if (!active) return;

    function onDocumentMouseDown(event: MouseEvent) {
      if (ref.current && !ref.current.contains(event.target as Node)) {
        onOut();
      }
    }

    document.addEventListener("mousedown", onDocumentMouseDown);
    return () => document.removeEventListener("mousedown", onDocumentMouseDown);
  }, [active, onOut]);

  return ref;
}

function ResultCell({ result }: { result: WorkspaceActivityRow["result"] }) {
  if (result === "success") {
    return <span className="text-[12px] text-[#6B8A84]">Success</span>;
  }

  if (result === "failure") {
    return (
      <span className="inline-flex items-center gap-1.5 text-[12px] text-[#B4791F]">
        <span className="size-1.5 rounded-full bg-[#C6862F]" />
        Failure
      </span>
    );
  }

  return null;
}

const COL = {
  time: "w-[76px] shrink-0",
  who: "w-[148px] shrink-0",
  // Keep Business anchored: original 3/5 share after 360px of fixed columns/gaps,
  // less the 16px transferred to Time (60% * 360px + 16px = 232px).
  activity: "min-w-0 basis-[calc(60%_-_232px)] shrink-0 max-w-[444px]",
  business: "min-w-0 flex-[2]",
  result: "w-[88px] shrink-0"
};

function BusinessCell({ item }: { item: WorkspaceActivityRow }) {
  const className =
    "block truncate rounded-[3px] text-[12.5px] text-[#536170] underline decoration-transparent decoration-1 underline-offset-2 transition-colors hover:text-[#0F766E] hover:decoration-[#0F766E] focus-visible:text-[#0F766E] focus-visible:decoration-[#0F766E] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]/50 focus-visible:ring-offset-1";

  if (!item.destination) {
    return (
      <span className="block truncate text-[12.5px] text-[#536170]" title={item.recordLabel}>
        {item.recordLabel}
      </span>
    );
  }

  const recordLink = (
    <Link className={className} href={item.destination} title={item.recordLabel}>
      {item.recordLabel}
    </Link>
  );
  if (!item.opportunityHref) return recordLink;
  return (
    <span className="flex min-w-0 items-baseline gap-1.5">
      {recordLink}
      <Link className={cn(className, "shrink-0")} href={item.opportunityHref}>
        Opportunity
      </Link>
    </span>
  );
}

function LogRow({
  anchorKey,
  asOf,
  item
}: {
  anchorKey: string;
  asOf: string;
  item: WorkspaceActivityRow;
}) {
  return (
    <li className="group flex items-baseline gap-4 px-3 py-2 transition-colors hover:bg-[#FAFBFC]">
      <time
        className={cn(
          COL.time,
          "whitespace-nowrap pt-[1px] text-right font-mono text-[11px] tabular-nums text-[#A6B0BC]"
        )}
        dateTime={item.occurredAt}
        title={formatAbsoluteTime(item.occurredAt)}
      >
        {formatTimeShort({ anchorKey, asOf, occurredAt: item.occurredAt })}
      </time>

      <span
        className={cn(
          COL.who,
          "truncate text-[12.5px]",
          item.actorKind === "internal"
            ? "text-[#3B4A5C]"
            : "text-[#98A2AE]"
        )}
        title={item.actorDisplay}
      >
        {item.actorDisplay}
      </span>

      <span className={cn(COL.activity, "flex items-baseline gap-1.5")}>
        <CategoryGlyph
          className="mt-[3px] size-[13px] shrink-0 self-start text-[#AEB9C4]"
          sourceType={item.sourceType}
        />
        <span
          className="truncate text-[13px] leading-[1.4] text-[#25313E]"
          title={item.activityLabel}
        >
          {item.activityLabel}
        </span>
      </span>

      <span className={cn(COL.business, "min-w-0")}>
        <BusinessCell item={item} />
      </span>

      <span className={cn(COL.result, "pt-[1px]")}>
        <ResultCell result={item.result} />
      </span>
    </li>
  );
}

function OptionRow({
  children,
  on,
  onClick
}: {
  children: React.ReactNode;
  on: boolean;
  onClick: () => void;
}) {
  return (
    <button
      className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-[12.5px] text-[#25313E] hover:bg-[#F4F6F9]"
      onClick={onClick}
      type="button"
    >
      <span
        className={cn(
          "grid size-4 shrink-0 place-items-center rounded border",
          on
            ? "border-[#0F766E] bg-[#0F766E] text-white"
            : "border-[#CBD5DF] bg-white"
        )}
      >
        {on ? <Check className="size-3" strokeWidth={3} /> : null}
      </span>
      <span className="min-w-0 flex-1 truncate">{children}</span>
    </button>
  );
}

function DimEditor({
  businessOptions,
  dim,
  set,
  state,
  whoOptions
}: {
  businessOptions: BusinessOption[];
  dim: Dim;
  set: React.Dispatch<React.SetStateAction<FilterState>>;
  state: FilterState;
  whoOptions: WhoOption[];
}) {
  if (dim === "who") {
    return (
      <div className="max-h-[300px] w-[240px] overflow-auto p-1">
        {whoOptions.map((user) => (
          <OptionRow
            key={user.value}
            on={state.who.has(user.value)}
            onClick={() =>
              set((current) => {
                const next = new Set(current.who);
                if (next.has(user.value)) {
                  next.delete(user.value);
                } else {
                  next.add(user.value);
                }
                return { ...current, who: next };
              })
            }
          >
            <span
              className={
                user.kind === "internal"
                  ? "text-[#25313E]"
                  : "text-[#8994A1]"
              }
            >
              {user.value}
            </span>
          </OptionRow>
        ))}
      </div>
    );
  }

  if (dim === "business") {
    return (
      <div className="max-h-[320px] w-[280px] overflow-auto p-1">
        {businessOptions.map((business) => (
          <OptionRow
            key={business.id}
            on={state.businesses.has(business.id)}
            onClick={() =>
              set((current) => {
                const next = new Set(current.businesses);
                if (next.has(business.id)) {
                  next.delete(business.id);
                } else {
                  next.add(business.id);
                }
                return { ...current, businesses: next };
              })
            }
          >
            {business.name}
          </OptionRow>
        ))}
      </div>
    );
  }

  const resultOptions: Array<{
    value: Exclude<ResultFilter, "all">;
    label: string;
  }> = [
    { value: "success", label: "Success" },
    { value: "failure", label: "Failure" }
  ];

  return (
    <div className="w-[180px] p-1">
      {resultOptions.map((option) => (
        <OptionRow
          key={option.value}
          on={state.result === option.value}
          onClick={() =>
            set((current) => ({
              ...current,
              result:
                current.result === option.value ? "all" : option.value
            }))
          }
        >
          {option.label}
        </OptionRow>
      ))}
    </div>
  );
}

function FilterChip({
  autoOpen,
  businessOptions,
  dim,
  onRemove,
  set,
  state,
  whoOptions
}: {
  autoOpen: boolean;
  businessOptions: BusinessOption[];
  dim: Dim;
  onRemove: () => void;
  set: React.Dispatch<React.SetStateAction<FilterState>>;
  state: FilterState;
  whoOptions: WhoOption[];
}) {
  const [open, setOpen] = useState(autoOpen);
  const ref = useOutside<HTMLDivElement>(open, () => {
    setOpen(false);
    if (!isDimActive(dim, state)) onRemove();
  });

  return (
    <div ref={ref} className="relative">
      <span className="inline-flex items-center gap-1 rounded-lg border border-[#0F766E]/30 bg-[#0F766E]/[0.06] py-1 pl-2.5 pr-1 text-[12px] text-[#0F766E]">
        <button
          className="max-w-[220px] truncate"
          onClick={() => setOpen((value) => !value)}
          type="button"
        >
          {isDimActive(dim, state)
            ? dimSummary(dim, state, businessOptions)
            : DIM_LABEL[dim]}
        </button>
        <button
          aria-label={`Remove ${DIM_LABEL[dim]} filter`}
          className="grid size-4 place-items-center rounded text-[#0F766E]/60 hover:bg-[#0F766E]/10 hover:text-[#0F766E]"
          onClick={onRemove}
          type="button"
        >
          <X className="size-3" strokeWidth={2.5} />
        </button>
      </span>

      {open ? (
        <div className="absolute left-0 top-9 z-30 overflow-hidden rounded-xl border border-[#E2E7EE] bg-white shadow-[0_8px_24px_-8px_rgba(22,33,46,0.18)]">
          <DimEditor
            businessOptions={businessOptions}
            dim={dim}
            set={set}
            state={state}
            whoOptions={whoOptions}
          />
        </div>
      ) : null}
    </div>
  );
}

function AddFilter({
  activeDims,
  onAdd
}: {
  activeDims: Dim[];
  onAdd: (dim: Dim) => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useOutside<HTMLDivElement>(open, () => setOpen(false));
  const remaining = (Object.keys(DIM_LABEL) as Dim[]).filter(
    (dim) => !activeDims.includes(dim)
  );

  if (!remaining.length) return null;

  return (
    <div ref={ref} className="relative">
      <button
        className="inline-flex h-9 items-center gap-1 rounded-lg border border-dashed border-[#CBD5DF] px-2.5 text-[12.5px] text-[#536170] transition-colors hover:border-[#0F766E]/40 hover:bg-[#F4F6F9] hover:text-[#0F766E]"
        onClick={() => setOpen((value) => !value)}
        type="button"
      >
        <Plus className="size-3.5" strokeWidth={2} />
        Add filter
      </button>

      {open ? (
        <div className="absolute right-0 top-10 z-30 w-[176px] overflow-hidden rounded-xl border border-[#E2E7EE] bg-white p-1 shadow-[0_8px_24px_-8px_rgba(22,33,46,0.18)]">
          {remaining.map((dim) => (
            <button
              className="flex w-full items-center rounded-md px-2.5 py-1.5 text-left text-[12.5px] text-[#25313E] hover:bg-[#F4F6F9]"
              key={dim}
              onClick={() => {
                onAdd(dim);
                setOpen(false);
              }}
              type="button"
            >
              {DIM_LABEL[dim]}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function DateControl({
  anchorKey,
  from,
  oldestKey,
  onChange,
  preset,
  to
}: {
  anchorKey: string;
  from: string;
  oldestKey: string;
  onChange: (preset: DatePreset, from: string, to: string) => void;
  preset: DatePreset;
  to: string;
}) {
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<"list" | "custom">("list");
  const [draftFrom, setDraftFrom] = useState(from || oldestKey);
  const [draftTo, setDraftTo] = useState(to || anchorKey);
  const ref = useOutside<HTMLDivElement>(open, () => {
    setOpen(false);
    setMode("list");
  });
  const active = preset !== DEFAULT_PRESET;

  return (
    <div ref={ref} className="relative">
      <button
        className={cn(
          "inline-flex h-9 items-center gap-2 rounded-lg border bg-white px-3 text-[12.5px] transition-colors hover:bg-[#F4F6F9]",
          active
            ? "border-[#0F766E]/40 text-[#0F766E]"
            : "border-[#E2E7EE] text-[#536170]"
        )}
        onClick={() => setOpen((value) => !value)}
        type="button"
      >
        <Calendar className="size-3.5" strokeWidth={1.75} />
        {dateLabel(preset, from, to)}
        <ChevronDown className="size-3.5 text-[#98A2AE]" strokeWidth={2} />
      </button>

      {open ? (
        <div className="absolute right-0 top-10 z-30 w-[248px] overflow-hidden rounded-xl border border-[#E2E7EE] bg-white p-1 shadow-[0_8px_24px_-8px_rgba(22,33,46,0.18)]">
          {mode === "list" ? (
            <>
              {DATE_PRESETS.map((option) => (
                <button
                  className="flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-left text-[12.5px] text-[#25313E] hover:bg-[#F4F6F9]"
                  key={option.value}
                  onClick={() => {
                    onChange(option.value, "", "");
                    setOpen(false);
                  }}
                  type="button"
                >
                  {option.label}
                  {preset === option.value ? (
                    <Check
                      className="size-3.5 text-[#0F766E]"
                      strokeWidth={2.5}
                    />
                  ) : null}
                </button>
              ))}
              <div className="my-1 h-px bg-[#EEF2F6]" role="separator" />
              <button
                className="flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-left text-[12.5px] text-[#25313E] hover:bg-[#F4F6F9]"
                onClick={() => setMode("custom")}
                type="button"
              >
                Custom range…
                {preset === "custom" ? (
                  <Check
                    className="size-3.5 text-[#0F766E]"
                    strokeWidth={2.5}
                  />
                ) : null}
              </button>
            </>
          ) : (
            <div className="p-1.5">
              <label
                className="mb-1 block text-[11px] font-medium uppercase tracking-[0.08em] text-[#A6B0BC]"
                htmlFor="activity-date-from"
              >
                From
              </label>
              <input
                className="mb-2.5 h-8 w-full rounded-lg border border-[#E2E7EE] bg-white px-2 text-[12.5px] text-[#25313E] focus-visible:border-[#0F766E]/40 focus-visible:outline-none"
                id="activity-date-from"
                max={anchorKey}
                min={oldestKey}
                onChange={(event) => setDraftFrom(event.target.value)}
                type="date"
                value={draftFrom}
              />
              <label
                className="mb-1 block text-[11px] font-medium uppercase tracking-[0.08em] text-[#A6B0BC]"
                htmlFor="activity-date-to"
              >
                To
              </label>
              <input
                className="mb-2.5 h-8 w-full rounded-lg border border-[#E2E7EE] bg-white px-2 text-[12.5px] text-[#25313E] focus-visible:border-[#0F766E]/40 focus-visible:outline-none"
                id="activity-date-to"
                max={anchorKey}
                min={oldestKey}
                onChange={(event) => setDraftTo(event.target.value)}
                type="date"
                value={draftTo}
              />
              <div className="flex items-center justify-between gap-2">
                <button
                  className="rounded-md px-2 py-1 text-[12px] text-[#8994A1] hover:text-[#536170]"
                  onClick={() => setMode("list")}
                  type="button"
                >
                  Back
                </button>
                <button
                  className="rounded-lg bg-[#0F766E] px-3 py-1.5 text-[12px] font-medium text-white transition-colors hover:bg-[#0B5E59]"
                  onClick={() => {
                    onChange("custom", draftFrom, draftTo);
                    setOpen(false);
                    setMode("list");
                  }}
                  type="button"
                >
                  Apply
                </button>
              </div>
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}

export function ActivityLog({
  asOf,
  isTruncated,
  items
}: {
  asOf: string;
  isTruncated: boolean;
  items: WorkspaceActivityRow[];
}) {
  const all = useMemo(
    () =>
      [...items].sort(
        (left, right) =>
          right.occurredAt.localeCompare(left.occurredAt) ||
          left.id.localeCompare(right.id)
      ),
    [items]
  );
  const anchorKey = keyOf(asOf);
  const anchorDay = dayKeyToTime(anchorKey);
  const oldestKey = all.length
    ? all.reduce((oldest, item) => {
        const itemKey = keyOf(item.occurredAt);
        return itemKey < oldest ? itemKey : oldest;
      }, anchorKey)
    : anchorKey;
  const businessOptions = useMemo(() => {
    const seen = new Map<string, string>();

    for (const item of all) {
      if (item.recordKey !== null && !seen.has(item.recordKey)) {
        seen.set(item.recordKey, item.recordLabel);
      }
    }

    return [...seen.entries()]
      .map(([id, name]) => ({ id, name }))
      .sort((left, right) => left.name.localeCompare(right.name));
  }, [all]);
  const whoOptions = useMemo(() => {
    const seen = new Map<string, WorkspaceActivityRow["actorKind"]>();

    for (const item of all) {
      if (!seen.has(item.actorDisplay)) {
        seen.set(item.actorDisplay, item.actorKind);
      }
    }

    return [...seen.entries()]
      .map(([value, kind]) => ({ value, kind }))
      .sort((left, right) => {
        if (left.kind === "internal" && right.kind !== "internal") return -1;
        if (left.kind !== "internal" && right.kind === "internal") return 1;
        return left.value.localeCompare(right.value);
      });
  }, [all]);
  const [query, setQuery] = useState("");
  const [searchFocused, setSearchFocused] = useState(false);
  const [datePreset, setDatePreset] = useState<DatePreset>(DEFAULT_PRESET);
  const [customFrom, setCustomFrom] = useState("");
  const [customTo, setCustomTo] = useState("");
  const [state, setState] = useState<FilterState>({
    who: new Set(),
    businesses: new Set(),
    result: "all"
  });
  const [activeDims, setActiveDims] = useState<Dim[]>([]);
  const [autoOpenDim, setAutoOpenDim] = useState<Dim | null>(null);

  function addDim(dim: Dim) {
    setActiveDims((current) =>
      current.includes(dim) ? current : [...current, dim]
    );
    setAutoOpenDim(dim);
  }

  function removeDim(dim: Dim) {
    setActiveDims((current) => current.filter((value) => value !== dim));
    setState((current) => {
      switch (dim) {
        case "who":
          return { ...current, who: new Set() };
        case "business":
          return { ...current, businesses: new Set() };
        case "result":
          return { ...current, result: "all" };
      }
    });
  }

  const rows = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();

    return all.filter((item) => {
      if (
        !inDateWindow({
          anchorDay,
          from: customFrom,
          item,
          preset: datePreset,
          to: customTo
        })
      ) {
        return false;
      }
      if (state.who.size && !state.who.has(item.actorDisplay)) return false;
      if (
        state.businesses.size &&
        (item.recordKey === null || !state.businesses.has(item.recordKey))
      ) {
        return false;
      }
      if (state.result !== "all" && item.result !== state.result) return false;
      if (normalizedQuery) {
        const haystack = `${item.activityLabel} ${item.recordLabel} ${item.actorDisplay}`.toLowerCase();
        if (!haystack.includes(normalizedQuery)) return false;
      }

      return true;
    });
  }, [all, anchorDay, customFrom, customTo, datePreset, query, state]);
  const days = useMemo(() => {
    const grouped = new Map<
      string,
      { key: string; label: string; items: WorkspaceActivityRow[] }
    >();

    for (const item of rows) {
      const dayKey = keyOf(item.occurredAt);
      const existing = grouped.get(dayKey);

      if (existing) {
        existing.items.push(item);
      } else {
        grouped.set(dayKey, {
          key: dayKey,
          label: getDayLabel(dayKey, anchorKey),
          items: [item]
        });
      }
    }

    return [...grouped.values()];
  }, [anchorKey, rows]);
  const narrowing =
    query.trim() !== "" ||
    activeDims.length > 0 ||
    datePreset !== DEFAULT_PRESET;

  function resetAll() {
    setQuery("");
    setDatePreset(DEFAULT_PRESET);
    setCustomFrom("");
    setCustomTo("");
    setActiveDims([]);
    setState({ who: new Set(), businesses: new Set(), result: "all" });
  }

  const showHelper = searchFocused && query.trim() === "";

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[240px] flex-1">
          <Search
            className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-[#AEB8C2]"
            strokeWidth={1.75}
          />
          <input
            aria-label="Search activity"
            className="h-9 w-full rounded-lg border border-[#E2E7EE] bg-white pr-3 text-[13px] text-[#25313E] placeholder:text-[#AEB8C2] focus-visible:border-[#0F766E]/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]/20"
            onBlur={() => setSearchFocused(false)}
            onChange={(event) => setQuery(event.target.value)}
            onFocus={() => setSearchFocused(true)}
            placeholder="Search by business, teammate, or activity"
            style={{ paddingLeft: "2.1rem" }}
            value={query}
          />
        </div>

        <DateControl
          anchorKey={anchorKey}
          from={customFrom}
          oldestKey={oldestKey}
          onChange={(preset, from, to) => {
            setDatePreset(preset);
            setCustomFrom(from);
            setCustomTo(to);
          }}
          preset={datePreset}
          to={customTo}
        />

        <AddFilter activeDims={activeDims} onAdd={addDim} />
      </div>

      {activeDims.length ? (
        <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
          {activeDims.map((dim) => (
            <FilterChip
              autoOpen={autoOpenDim === dim}
              businessOptions={businessOptions}
              dim={dim}
              key={dim}
              onRemove={() => removeDim(dim)}
              set={setState}
              state={state}
              whoOptions={whoOptions}
            />
          ))}
        </div>
      ) : null}

      <div className="mt-2 flex min-h-[18px] items-center gap-3 text-[12px]">
        {showHelper ? (
          <span className="text-[#98A2AE]">
            Try a business name, teammate, or activity like &ldquo;submitted&rdquo;.
          </span>
        ) : narrowing ? (
          <>
            <span className="tabular-nums text-[#8994A1]">
              Showing{" "}
              <span className="font-medium text-[#536170]">{rows.length}</span>{" "}
              of {isTruncated ? `the latest ${all.length}` : all.length}
            </span>
            <button
              className="text-[#0F766E] underline decoration-transparent underline-offset-2 hover:decoration-[#0F766E]"
              onClick={resetAll}
              type="button"
            >
              Reset
            </button>
          </>
        ) : isTruncated ? (
          <span className="tabular-nums text-[#8994A1]">
            Showing the latest {all.length} activities.
          </span>
        ) : null}
      </div>

      <div className="mt-2 overflow-x-auto rounded-xl border border-[#EEF2F6]">
        <div className="min-w-[760px]">
          <div className="flex items-center gap-4 border-b border-[#EEF2F6] bg-white px-3 py-2 text-[10.5px] font-medium uppercase tracking-[0.09em] text-[#AEB8C2]">
            <span className={cn(COL.time, "text-right")}>Time</span>
            <span className={COL.who}>Who</span>
            <span className={COL.activity}>Activity</span>
            <span className={COL.business}>Business</span>
            <span className={COL.result}>Result</span>
          </div>

          {rows.length === 0 ? (
            <div className="px-4 py-16 text-center text-[13px] text-[#8994A1]">
              No activity matches these filters.
            </div>
          ) : (
            days.map((day) => (
              <section key={day.key}>
                <div className="sticky top-0 z-10 border-b border-[#EEF2F6] bg-[#FAFBFC]/95 px-3 py-1.5 text-[11px] font-medium uppercase tracking-[0.1em] text-[#AEB8C2] backdrop-blur">
                  {day.label}
                </div>
                <ul className="divide-y divide-[#F2F5F8]">
                  {day.items.map((item) => (
                    <LogRow
                      anchorKey={anchorKey}
                      asOf={asOf}
                      item={item}
                      key={item.id}
                    />
                  ))}
                </ul>
              </section>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
