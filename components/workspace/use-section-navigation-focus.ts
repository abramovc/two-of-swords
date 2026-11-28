"use client";

import { useEffect, useRef, type FocusEvent } from "react";

/** Keep keyboard focus on Level 2 navigation when its container layout changes. */
export function useSectionNavigationFocus() {
  const ref = useRef<HTMLDivElement>(null);
  const focused = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const row = ref.current;
    if (!row) return;
    const observer = new ResizeObserver(() => {
      const previous = focused.current;
      if (!previous || previous.getClientRects().length) return;
      // A deliberate move into a field/action must never be stolen by a resize.
      if (
        document.activeElement !== document.body &&
        document.activeElement !== previous
      )
        return;
      const selector = row.querySelector<HTMLElement>(
        "[data-section-trigger], select",
      );
      const destination = selector?.getClientRects().length
        ? selector
        : Array.from(
            row.querySelectorAll<HTMLButtonElement>(
              'nav [aria-current="page"]',
            ),
          ).find((button) => button.getClientRects().length);
      destination?.focus();
    });
    observer.observe(row.parentElement ?? row);
    const pointerDown = (event: PointerEvent) => {
      if (
        event.target instanceof Element &&
        !event.target.closest("[data-section-trigger], nav")
      )
        focused.current = null;
    };
    const focusIn = (event: globalThis.FocusEvent) => {
      if (
        event.target instanceof HTMLElement &&
        event.target !== document.body &&
        !row.contains(event.target)
      )
        focused.current = null;
    };
    document.addEventListener("focusin", focusIn, true);
    document.addEventListener("pointerdown", pointerDown, true);
    return () => {
      observer.disconnect();
      document.removeEventListener("pointerdown", pointerDown, true);
      document.removeEventListener("focusin", focusIn, true);
    };
  }, []);

  return {
    ref,
    onFocusCapture(event: FocusEvent<HTMLDivElement>) {
      const target = event.target;
      focused.current =
        target.matches("[data-section-trigger], select") ||
        target.closest("nav")
          ? target
          : null;
    },
  };
}
