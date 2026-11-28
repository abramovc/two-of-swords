"use client";

import {
  ListControlRow,
  ListDateControl,
  ListFilterChip,
  ListFiltersButton,
  ListQuickView,
} from "@/components/lists/list-controls";
import {
  DEFAULT_LIST_DATE_RANGE,
  type ListDateRange,
} from "@/lib/list-date-range";
import {
  APPLICATION_QUEUE_PACKAGE_OPTIONS,
  APPLICATION_QUEUE_FILTER_KEYS,
  APPLICATION_QUEUE_FILTER_LABELS,
  APPLICATION_QUEUE_QUICK_FILTER_LABELS,
  APPLICATION_QUEUE_QUICK_FILTERS,
  type ActiveApplicationQueueFilter,
  type ApplicationQueueFilterKey,
  type ApplicationQueueFilterOption,
  type ApplicationQueueFilterState,
  type ApplicationQueueFilterValue,
  type ApplicationQueueQuickFilter,
} from "@/modules/applications/application-queue-filters";

export function ApplicationQueueFilterControls({
  state,
  options,
  today,
  currentUserId,
  onQuick,
  onDate,
  onAdd,
  onReplace,
  onRemove,
  onClear,
}: {
  state: ApplicationQueueFilterState;
  options: Record<ApplicationQueueFilterKey, ApplicationQueueFilterOption[]>;
  today: string;
  currentUserId: string;
  onQuick: (quick: ApplicationQueueQuickFilter | null) => void;
  onDate: (date: ListDateRange) => void;
  onAdd: (filter: ActiveApplicationQueueFilter) => void;
  onReplace: (index: number, value: ApplicationQueueFilterValue) => void;
  onRemove: (index: number) => void;
  onClear: () => void;
}) {
  const dimensions = APPLICATION_QUEUE_FILTER_KEYS.map((key) => ({
    key,
    label: APPLICATION_QUEUE_FILTER_LABELS[key],
    options: options[key],
  }));
  // Only hide redundant *choices*. Retained explicit filters keep their semantics.
  const menuDimensions = dimensions.map((dimension) => ({
    ...dimension,
    options: dimension.options.filter(
      (option) =>
        !(
          (state.quick === "assigned_to_me" &&
            dimension.key === "assignee" &&
            option.value === currentUserId) ||
          (state.quick === "waiting_on_payline" &&
            dimension.key === "waitingOn" &&
            option.value === "payline") ||
          (state.quick === "waiting_on_merchant" &&
            dimension.key === "waitingOn" &&
            option.value === "merchant")
        ),
    ),
  }));
  return (
    <ListControlRow
      quickViews={
        <>
          <ListQuickView
            active={state.quick === null}
            onSelect={() => onQuick(null)}
          >
            All
          </ListQuickView>
          {APPLICATION_QUEUE_QUICK_FILTERS.map((quick) => (
            <ListQuickView
              key={quick}
              active={state.quick === quick}
              onSelect={() => onQuick(quick)}
            >
              {APPLICATION_QUEUE_QUICK_FILTER_LABELS[quick]}
            </ListQuickView>
          ))}
        </>
      }
      controls={
        <>
          <ListDateControl
            value={state.date ?? DEFAULT_LIST_DATE_RANGE}
            today={today}
            onChange={onDate}
          />
          <ListFiltersButton
            dimensions={menuDimensions}
            active={state.advanced}
            onToggle={(filter) => {
              const index = state.advanced.findIndex(
                (f) => f.key === filter.key && f.value === filter.value,
              );
              if (index < 0) onAdd(filter);
              else onRemove(index);
            }}
          />
        </>
      }
      chips={
        state.advanced.length > 0 ? (
          <>
            {state.advanced.map((filter, index) => (
              <ListFilterChip
                key={`${filter.key}-${index}`}
                filter={filter}
                dimension={{
                  ...dimensions.find((d) => d.key === filter.key)!,
                  options: filter.key === "package"
                    ? APPLICATION_QUEUE_PACKAGE_OPTIONS.filter((option) =>
                        option.value === filter.value || options.package.some((current) => current.value === option.value)
                      )
                    : options[filter.key]
                }}
                onChange={(value) => onReplace(index, value)}
                onRemove={() => onRemove(index)}
              />
            ))}
            <button
              type="button"
              onClick={onClear}
              className="ml-1 text-[12px] font-medium text-[#7A8696] underline-offset-2 hover:text-[#0F766E] hover:underline"
            >
              Clear all
            </button>
          </>
        ) : undefined
      }
    />
  );
}
