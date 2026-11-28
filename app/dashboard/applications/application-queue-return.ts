import { restoreListDateRange } from "@/lib/list-date-range";
import {
  APPLICATION_QUEUE_FILTER_KEYS,
  APPLICATION_QUEUE_QUICK_FILTERS,
  getDefaultApplicationQueueFilterState,
  type ApplicationQueueFilterState,
  type ApplicationQueueRole
} from "@/modules/applications/application-queue-filters";

/** One refresh per entry/return, shared by the browser's overlapping signals. */
export function subscribeToApplicationQueueReturns(
  refresh: () => void,
  browser: EventTarget,
  page: EventTarget & { visibilityState: DocumentVisibilityState }
) {
  let away = true;
  let scheduled: ReturnType<typeof setTimeout> | undefined;

  const leave = () => {
    away = true;
  };
  const enter = () => {
    if (page.visibilityState !== "visible" || !away) return;
    away = false;
    if (scheduled !== undefined) return;
    scheduled = setTimeout(() => {
      scheduled = undefined;
      if (page.visibilityState === "visible" && !away) refresh();
    }, 0);
  };
  const visibilityChanged = () => {
    if (page.visibilityState === "visible") enter();
    else leave();
  };

  browser.addEventListener("blur", leave);
  browser.addEventListener("pagehide", leave);
  browser.addEventListener("focus", enter);
  browser.addEventListener("pageshow", enter);
  page.addEventListener("visibilitychange", visibilityChanged);
  enter();

  return () => {
    clearTimeout(scheduled);
    browser.removeEventListener("blur", leave);
    browser.removeEventListener("pagehide", leave);
    browser.removeEventListener("focus", enter);
    browser.removeEventListener("pageshow", enter);
    page.removeEventListener("visibilitychange", visibilityChanged);
  };
}

export function applicationQueueFilterStorageKey(
  organizationId: string,
  userId: string,
  role: ApplicationQueueRole
) {
  return `applications:filters:v1:${organizationId}:${userId}:${role}`;
}

export function restoreApplicationQueueFilters(
  stored: string | null,
  role: ApplicationQueueRole
): { state: ApplicationQueueFilterState; removedObsoleteSource: boolean } {
  try {
    const value = stored ? JSON.parse(stored) : null;
    if (
      value &&
      (value.quick === null || APPLICATION_QUEUE_QUICK_FILTERS.includes(value.quick)) &&
      Array.isArray(value.advanced) &&
      value.advanced.every((filter: { key?: unknown; value?: unknown } | null) =>
        filter &&
        APPLICATION_QUEUE_FILTER_KEYS.some((key) => key === filter.key) &&
        (filter.value === null || typeof filter.value === "string")
      )
    ) {
      const advanced: ApplicationQueueFilterState["advanced"] = value.advanced;
      const retained = advanced.filter((filter) =>
        !(filter.key === "source" && filter.value === "manual_internal")
      );
      return {
        state: {
          date: restoreListDateRange(value.date),
          quick: value.quick,
          advanced: retained.map(({ key, value }) => ({ key, value }))
        },
        removedObsoleteSource: retained.length !== advanced.length
      };
    }
  } catch {
    // Old or malformed tab state must not prevent the queue from opening.
  }
  return { state: getDefaultApplicationQueueFilterState(role), removedObsoleteSource: false };
}
