"use client";

import { useId, useState, type ReactNode } from "react";
import {
  Calendar,
  Check,
  ChevronDown,
  ChevronRight,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import {
  calendarDaysBefore,
  DEFAULT_LIST_DATE_RANGE,
  LIST_DATE_PRESETS,
  listDateLabel,
  type ListDateRange,
} from "@/lib/list-date-range";
import { ListMenuSurface, useListMenu } from "./list-menu";

const itemClass =
  "flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-left text-[12.5px] text-[#25313E] transition-colors hover:bg-[#F5FAF9] hover:text-[#0B5E59] focus:bg-[#F5FAF9] focus:outline-none";
const triggerClass =
  "inline-flex h-8 items-center gap-1.5 rounded-md border bg-white px-2.5 text-[12.5px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]/40";
const onClass = "border-[#0F766E]/40 text-[#0F766E] hover:border-[#0F766E]/60";
const offClass =
  "border-[#E2E7EE] text-[#536170] hover:border-[#CBD5E1] hover:text-[#25313E]";
type Value = string | null;
export type ListFilter<K extends string = string> = { key: K; value: Value };
export type ListFilterDimension<K extends string = string> = {
  key: K;
  label: string;
  options: { value: Value; label: string }[];
};

export function ListControlRow({
  quickViews,
  controls,
  chips,
}: {
  quickViews: ReactNode;
  controls: ReactNode;
  chips?: ReactNode;
}) {
  return (
    <div className="border-b border-[#EEF2F6] bg-white px-4 sm:px-5">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <nav
          aria-label="Quick views"
          className="-mb-px flex min-w-0 max-w-full items-center gap-5 overflow-x-auto"
        >
          {quickViews}
        </nav>
        <div className="flex items-center gap-2 py-2">{controls}</div>
      </div>
      {chips && (
        <div className="flex flex-wrap items-center gap-1.5 border-t border-[#F1F4F7] py-2">
          {chips}
        </div>
      )}
    </div>
  );
}
export function ListQuickView({
  active,
  onSelect,
  children,
}: {
  active: boolean;
  onSelect: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onSelect}
      className={cn(
        "whitespace-nowrap border-b-2 py-3 text-[13px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#0F766E]/40",
        active
          ? "border-[#0F766E] text-[#0F766E]"
          : "border-transparent text-[#6B7785] hover:text-[#0B5E59]",
      )}
    >
      {children}
    </button>
  );
}

export function ListDateControl({
  value,
  today,
  onChange,
}: {
  value: ListDateRange;
  today: string;
  onChange: (value: ListDateRange) => void;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [custom, setCustom] = useState(false);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const changed = value.preset !== "30d";
  const menu = useListMenu({
    open,
    setOpen,
    optionCount: 5 + Number(changed),
    selectedIndex: LIST_DATE_PRESETS.findIndex((p) => p.value === value.preset),
    align: "right",
  });
  const select = (range: ListDateRange) => {
    onChange(range);
    menu.closeMenu(true);
  };
  const showCustom = () => {
    setFrom(value.from || calendarDaysBefore(today, 29));
    setTo(value.to || today);
    setCustom(true);
  };
  return (
    <>
      <button
        ref={menu.triggerRef}
        type="button"
        aria-haspopup={custom ? "dialog" : "menu"}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-label={`Last activity: ${listDateLabel(value)}`}
        onKeyDown={(e) => {
          setCustom(false);
          menu.onTriggerKeyDown(e);
        }}
        onClick={() => {
          setCustom(false);
          if (open) menu.closeMenu(false);
          else menu.openMenu();
        }}
        className={cn(triggerClass, changed ? onClass : offClass)}
      >
        <Calendar className="size-3.5" strokeWidth={1.9} />
        {listDateLabel(value)}
        <ChevronDown className="size-3.5 text-[#98A2AE]" strokeWidth={2} />
      </button>
      {open && (
        <ListMenuSurface
          id={id}
          label="Last activity"
          role={custom ? "dialog" : "menu"}
          widthClass="w-60"
          menuRef={menu.menuRef}
          menuStyle={menu.menuStyle}
          onKeyDown={(event) => {
            if (!custom || event.key === "Escape") menu.onMenuKeyDown(event);
            // The custom step is a form: Tab moves between its inputs and buttons.
            if (custom && event.key === "Tab") {
              const fields = Array.from(
                menu.menuRef.current?.querySelectorAll<HTMLElement>(
                  "input,button",
                ) ?? [],
              );
              if (
                (!event.shiftKey && document.activeElement === fields.at(-1)) ||
                (event.shiftKey && document.activeElement === fields[0])
              )
                menu.onMenuKeyDown(event);
            }
          }}
        >
          {!custom ? (
            <div className="p-1">
              <p className="px-2.5 pb-1 pt-1.5 text-[11px] font-medium uppercase tracking-[0.05em] text-[#A6B0BC]">
                Last activity
              </p>
              {LIST_DATE_PRESETS.map((preset, index) => (
                <button
                  key={preset.value}
                  ref={(node) => {
                    menu.optionRefs.current[index] = node;
                  }}
                  type="button"
                  role="menuitem"
                  onClick={() =>
                    select({ preset: preset.value, from: "", to: "" })
                  }
                  className={itemClass}
                >
                  {preset.label}
                  {value.preset === preset.value && (
                    <Check className="size-3.5 text-[#0F766E]" />
                  )}
                </button>
              ))}
              <div className="my-1 h-px bg-[#EEF2F6]" role="separator" />
              <button
                ref={(node) => {
                  menu.optionRefs.current[4] = node;
                }}
                type="button"
                role="menuitem"
                onClick={showCustom}
                className={itemClass}
              >
                Custom range…
                {value.preset === "custom" && (
                  <Check className="size-3.5 text-[#0F766E]" />
                )}
              </button>
              {changed && (
                <>
                  <div className="my-1 h-px bg-[#EEF2F6]" role="separator" />
                  <button
                    ref={(node) => {
                      menu.optionRefs.current[5] = node;
                    }}
                    type="button"
                    role="menuitem"
                    onClick={() => select(DEFAULT_LIST_DATE_RANGE)}
                    className={cn(itemClass, "text-[#0F766E]")}
                  >
                    Reset to Last 30 days
                  </button>
                </>
              )}
            </div>
          ) : (
            <form
              className="p-2.5"
              onSubmit={(event) => {
                event.preventDefault();
                if (!from || !to || from <= to)
                  select({ preset: "custom", from, to });
              }}
            >
              <label
                htmlFor={`${id}-from`}
                className="mb-1 block text-[11px] font-medium uppercase tracking-[0.08em] text-[#A6B0BC]"
              >
                From
              </label>
              <input
                autoFocus
                id={`${id}-from`}
                type="date"
                value={from}
                max={to || today}
                onChange={(e) => setFrom(e.target.value)}
                className="mb-2.5 h-8 w-full rounded-md border border-[#E2E7EE] px-2 text-[12.5px]"
              />
              <label
                htmlFor={`${id}-to`}
                className="mb-1 block text-[11px] font-medium uppercase tracking-[0.08em] text-[#A6B0BC]"
              >
                To
              </label>
              <input
                id={`${id}-to`}
                type="date"
                value={to}
                min={from || undefined}
                max={today}
                onChange={(e) => setTo(e.target.value)}
                className="mb-2.5 h-8 w-full rounded-md border border-[#E2E7EE] px-2 text-[12.5px]"
              />
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setCustom(false);
                    requestAnimationFrame(() =>
                      menu.optionRefs.current[4]?.focus(),
                    );
                  }}
                  className="rounded-md px-2 py-1 text-[12px] text-[#8994A1] hover:text-[#0F766E]"
                >
                  Back
                </button>
                <button
                  type="submit"
                  disabled={Boolean(from && to && from > to)}
                  className="rounded-md bg-[#0F766E] px-3 py-1.5 text-[12px] font-medium text-white hover:bg-[#0B5E59] disabled:opacity-50"
                >
                  Apply
                </button>
              </div>
            </form>
          )}
        </ListMenuSurface>
      )}
    </>
  );
}

export function ListFiltersButton<K extends string>({
  dimensions,
  active,
  onToggle,
}: {
  dimensions: ListFilterDimension<K>[];
  active: ListFilter<K>[];
  onToggle: (filter: ListFilter<K>) => void;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [key, setKey] = useState<K | null>(null);
  const dimension = dimensions.find((d) => d.key === key);
  const menu = useListMenu({
    open,
    setOpen,
    optionCount: dimension ? dimension.options.length : dimensions.length,
    selectedIndex: 0,
    align: "right",
  });
  const step = (next: K | null, index = 0) => {
    setKey(next);
    requestAnimationFrame(() => menu.optionRefs.current[index]?.focus());
  };
  return (
    <>
      <button
        ref={menu.triggerRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-label={
          active.length ? `Filters, ${active.length} applied` : "Filters"
        }
        onKeyDown={(event) => {
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            setKey(null);
            menu.openMenu(event.key === "ArrowUp" ? dimensions.length - 1 : 0);
          }
        }}
        onClick={() => {
          setKey(null);
          if (open) menu.closeMenu(false);
          else menu.openMenu();
        }}
        className={cn(triggerClass, active.length ? onClass : offClass)}
      >
        <SlidersHorizontal className="size-3.5" strokeWidth={1.9} />
        Filters
        {active.length > 0 && (
          <span className="inline-flex min-w-4 items-center justify-center rounded-sm bg-[#0F766E] px-1 text-[11px] font-semibold leading-4 text-white tabular-nums">
            {active.length}
          </span>
        )}
      </button>
      {open && (
        <ListMenuSurface
          id={id}
          label={dimension ? `${dimension.label} values` : "Filter dimensions"}
          role="menu"
          widthClass="w-[236px]"
          menuRef={menu.menuRef}
          menuStyle={menu.menuStyle}
          onKeyDown={(event) => {
            if (dimension && event.key === "ArrowLeft") {
              event.preventDefault();
              step(null, dimensions.indexOf(dimension));
            } else menu.onMenuKeyDown(event);
          }}
        >
          {!dimension ? (
            <div className="p-1">
              {dimensions.map((d, index) => (
                <button
                  key={d.key}
                  ref={(node) => {
                    menu.optionRefs.current[index] = node;
                  }}
                  type="button"
                  role="menuitem"
                  onClick={() => step(d.key)}
                  className={itemClass}
                >
                  {d.label}
                  <span className="flex items-center gap-1.5">
                    {active.some((f) => f.key === d.key) && (
                      <span className="text-[11.5px] text-[#0F766E]">
                        {active.filter((f) => f.key === d.key).length}
                      </span>
                    )}
                    <ChevronRight className="size-3.5 text-[#A6B0BC]" />
                  </span>
                </button>
              ))}
            </div>
          ) : (
            <>
              <div className="flex items-center gap-1.5 border-b border-[#EEF2F6] px-3 pb-1.5 pt-1 text-[11px] font-medium uppercase tracking-[0.05em] text-[#94A3B8]">
                <button
                  type="button"
                  onClick={() => step(null, dimensions.indexOf(dimension))}
                  className="hover:text-[#0F766E]"
                >
                  Filters
                </button>
                <ChevronRight className="size-3" />
                <span className="text-[#536170]">{dimension.label}</span>
              </div>
              <div className="max-h-[240px] overflow-y-auto p-1">
                {dimension.options.map((option, index) => {
                  const selected = active.some(
                    (f) => f.key === dimension.key && f.value === option.value,
                  );
                  return (
                    <button
                      key={option.value ?? "__null__"}
                      ref={(node) => {
                        menu.optionRefs.current[index] = node;
                      }}
                      type="button"
                      role="menuitemcheckbox"
                      aria-checked={selected}
                      onClick={() =>
                        onToggle({ key: dimension.key, value: option.value })
                      }
                      className={itemClass}
                    >
                      <span className="truncate">{option.label}</span>
                      {selected && (
                        <Check className="size-3.5 shrink-0 text-[#0F766E]" />
                      )}
                    </button>
                  );
                })}
              </div>
            </>
          )}
        </ListMenuSurface>
      )}
    </>
  );
}

export function ListFilterChip<K extends string>({
  filter,
  dimension,
  onChange,
  onRemove,
}: {
  filter: ListFilter<K>;
  dimension: ListFilterDimension<K>;
  onChange: (value: Value) => void;
  onRemove: () => void;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const selected = dimension.options.findIndex(
    (option) => option.value === filter.value,
  );
  const label =
    dimension.options[selected]?.label ?? String(filter.value ?? "Complete");
  const menu = useListMenu({
    open,
    setOpen,
    optionCount: dimension.options.length,
    selectedIndex: selected,
  });
  return (
    <span className="inline-flex h-6 items-center rounded-[5px] border border-[#DCE3EA] bg-white text-[12px] text-[#3B4A5C]">
      <button
        ref={menu.triggerRef}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-label={`Edit ${dimension.label} filter, currently ${label}`}
        onKeyDown={menu.onTriggerKeyDown}
        onClick={() => (open ? menu.closeMenu(false) : menu.openMenu())}
        className="inline-flex h-full items-center gap-1 rounded-l-[5px] pl-2 pr-1 hover:text-[#0B5E59]"
      >
        <span className="text-[#7A8696]">{dimension.label}</span>
        <span className="font-medium text-[#25313E]">{label}</span>
        <ChevronDown className="size-3 text-[#98A2AE]" />
      </button>
      <button
        type="button"
        aria-label={`Remove filter ${dimension.label} ${label}`}
        onClick={(event) => {
          const next = event.currentTarget
            .closest("main")
            ?.querySelector<HTMLElement>('button[aria-label^="Filters"]');
          onRemove();
          requestAnimationFrame(() => next?.focus());
        }}
        className="flex h-full items-center justify-center rounded-r-[5px] border-l border-[#EEF2F6] px-1.5 text-[#98A2AE] hover:bg-[#F5FAF9] hover:text-[#0B5E59]"
      >
        <X className="size-3" />
      </button>
      {open && (
        <ListMenuSurface
          id={id}
          label={`${dimension.label} filter`}
          widthClass="w-[200px]"
          menuRef={menu.menuRef}
          menuStyle={menu.menuStyle}
          onKeyDown={menu.onMenuKeyDown}
        >
          {dimension.options.map((option, index) => (
            <button
              key={option.value ?? "__null__"}
              ref={(node) => {
                menu.optionRefs.current[index] = node;
              }}
              type="button"
              role="option"
              aria-selected={option.value === filter.value}
              onClick={() => {
                const fallback = menu.triggerRef.current
                  ?.closest("main")
                  ?.querySelector<HTMLElement>('button[aria-label^="Filters"]');
                onChange(option.value);
                menu.closeMenu(true);
                requestAnimationFrame(() => {
                  if (!menu.triggerRef.current?.isConnected) fallback?.focus();
                });
              }}
              className={itemClass}
            >
              <span className="truncate">{option.label}</span>
              {option.value === filter.value && (
                <Check className="size-3.5 shrink-0 text-[#0F766E]" />
              )}
            </button>
          ))}
        </ListMenuSurface>
      )}
    </span>
  );
}
