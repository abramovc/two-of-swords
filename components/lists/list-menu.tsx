"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type MutableRefObject,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";

import { cn } from "@/lib/utils";

const VIEWPORT_GUTTER = 12;
const MENU_OFFSET = 4;

const PAGE_TAB_STOP_SELECTOR = [
  "a[href]",
  "button:not([disabled])",
  "input:not([disabled]):not([type='hidden'])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  "summary",
  "iframe",
  "[contenteditable='true']",
  "[tabindex]:not([tabindex='-1'])",
].join(",");

export function getListMenuTabTarget(
  trigger: HTMLButtonElement,
  menu: HTMLDivElement | null,
  reverse: boolean,
) {
  const tabStops = Array.from(
    document.querySelectorAll<HTMLElement>(PAGE_TAB_STOP_SELECTOR),
  )
    .filter((candidate) => {
      if (
        candidate.tabIndex < 0 ||
        candidate.matches(":disabled") ||
        menu?.contains(candidate) ||
        candidate.closest("[inert], [aria-hidden='true']")
      ) {
        return false;
      }

      const style = window.getComputedStyle(candidate);

      return (
        style.display !== "none" &&
        style.visibility !== "hidden" &&
        candidate.getClientRects().length > 0
      );
    })
    .map((candidate, documentIndex) => ({ candidate, documentIndex }))
    .sort((left, right) => {
      const leftTabIndex = left.candidate.tabIndex;
      const rightTabIndex = right.candidate.tabIndex;

      if (leftTabIndex > 0 || rightTabIndex > 0) {
        if (leftTabIndex === 0) {
          return 1;
        }

        if (rightTabIndex === 0) {
          return -1;
        }

        if (leftTabIndex !== rightTabIndex) {
          return leftTabIndex - rightTabIndex;
        }
      }

      return left.documentIndex - right.documentIndex;
    })
    .map(({ candidate }) => candidate);
  const triggerIndex = tabStops.indexOf(trigger);
  return triggerIndex < 0
    ? null
    : (tabStops[triggerIndex + (reverse ? -1 : 1)] ?? null);
}

export function useListMenu({
  open,
  setOpen,
  optionCount,
  selectedIndex,
  align = "left",
}: {
  open: boolean;
  setOpen: (open: boolean) => void;
  optionCount: number;
  selectedIndex: number;
  align?: "left" | "right";
}) {
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const initialFocusIndexRef = useRef(selectedIndex >= 0 ? selectedIndex : 0);
  const [position, setPosition] = useState<{
    left: number;
    top: number;
  } | null>(null);

  const updatePosition = useCallback(() => {
    const trigger = triggerRef.current;
    const menu = menuRef.current;

    if (!trigger || !menu) {
      return;
    }

    const triggerRect = trigger.getBoundingClientRect();
    const menuHeight = menu.offsetHeight;
    const maximumLeft = Math.max(
      VIEWPORT_GUTTER,
      window.innerWidth - menu.offsetWidth - VIEWPORT_GUTTER,
    );
    const preferredLeft =
      align === "right"
        ? triggerRect.right - menu.offsetWidth
        : triggerRect.left;
    const left = Math.min(
      Math.max(preferredLeft, VIEWPORT_GUTTER),
      maximumLeft,
    );
    const belowTop = triggerRect.bottom + MENU_OFFSET;
    const aboveTop = triggerRect.top - menuHeight - MENU_OFFSET;
    const top =
      belowTop + menuHeight <= window.innerHeight - VIEWPORT_GUTTER ||
      aboveTop < VIEWPORT_GUTTER
        ? Math.min(belowTop, window.innerHeight - menuHeight - VIEWPORT_GUTTER)
        : aboveTop;

    setPosition({
      left,
      top: Math.max(VIEWPORT_GUTTER, top),
    });
  }, [align]);

  const closeMenu = useCallback(
    (restoreFocus: boolean) => {
      setOpen(false);
      setPosition(null);
      if (restoreFocus) {
        requestAnimationFrame(() => triggerRef.current?.focus());
      }
    },
    [setOpen],
  );

  const openMenu = useCallback(
    (focusIndex = selectedIndex >= 0 ? selectedIndex : 0) => {
      initialFocusIndexRef.current = focusIndex;
      setOpen(true);
    },
    [selectedIndex, setOpen],
  );

  useLayoutEffect(() => {
    if (!open) {
      return;
    }

    updatePosition();
    const observer = new ResizeObserver(updatePosition);
    if (menuRef.current) observer.observe(menuRef.current);
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);

    return () => {
      observer.disconnect();
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
    };
  }, [open, updatePosition]);

  useEffect(() => {
    if (!open) {
      return;
    }

    const frame = requestAnimationFrame(() => {
      optionRefs.current[initialFocusIndexRef.current]?.focus();
    });
    const onDocumentMouseDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (
        triggerRef.current?.contains(target) ||
        menuRef.current?.contains(target)
      ) {
        return;
      }

      closeMenu(false);
    };
    const onDocumentKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        closeMenu(true);
      }
    };

    document.addEventListener("mousedown", onDocumentMouseDown);
    document.addEventListener("keydown", onDocumentKeyDown);

    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("mousedown", onDocumentMouseDown);
      document.removeEventListener("keydown", onDocumentKeyDown);
    };
  }, [closeMenu, open]);

  function onTriggerKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") {
      return;
    }

    event.preventDefault();
    event.stopPropagation();
    openMenu(
      event.key === "ArrowUp"
        ? optionCount - 1
        : selectedIndex >= 0
          ? selectedIndex
          : 0,
    );
  }

  function onMenuKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      closeMenu(true);
      return;
    }

    if (event.key === "Tab") {
      event.preventDefault();
      event.stopPropagation();
      const trigger = triggerRef.current;
      const target = trigger
        ? getListMenuTabTarget(trigger, menuRef.current, event.shiftKey)
        : null;
      closeMenu(false);
      requestAnimationFrame(() => {
        if (target?.isConnected) {
          target.focus();
        } else {
          triggerRef.current?.focus();
        }
      });
      return;
    }

    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
      return;
    }

    if (optionCount === 0) {
      return;
    }

    event.preventDefault();
    event.stopPropagation();
    const currentIndex = optionRefs.current.findIndex(
      (option) => option === document.activeElement,
    );
    let nextIndex = currentIndex;

    if (event.key === "Home") {
      nextIndex = 0;
    } else if (event.key === "End") {
      nextIndex = optionCount - 1;
    } else if (event.key === "ArrowDown") {
      nextIndex = currentIndex < 0 ? 0 : (currentIndex + 1) % optionCount;
    } else {
      nextIndex = currentIndex <= 0 ? optionCount - 1 : currentIndex - 1;
    }

    optionRefs.current[nextIndex]?.focus();
  }

  const menuStyle: CSSProperties = {
    left: position?.left ?? 0,
    top: position?.top ?? 0,
    visibility: position ? "visible" : "hidden",
  };

  return {
    triggerRef,
    menuRef,
    optionRefs,
    menuStyle,
    closeMenu,
    openMenu,
    onTriggerKeyDown,
    onMenuKeyDown,
  };
}

export function ListMenuSurface({
  id,
  widthClass,
  className,
  menuRef,
  menuStyle,
  onKeyDown,
  children,
  label,
  role = "listbox",
}: {
  id: string;
  widthClass: string;
  className?: string;
  menuRef: MutableRefObject<HTMLDivElement | null>;
  menuStyle: CSSProperties;
  onKeyDown: (event: KeyboardEvent<HTMLDivElement>) => void;
  children: ReactNode;
  label: string;
  role?: "listbox" | "menu" | "dialog";
}) {
  return createPortal(
    <div
      id={id}
      ref={menuRef}
      role={role}
      aria-label={label}
      className={cn(
        "fixed z-[70] max-w-[calc(100vw-24px)] max-h-[calc(100vh-24px)] overflow-y-auto rounded-xl border border-[#E5EAF0] bg-white py-1 shadow-[0_8px_32px_rgba(23,32,51,0.12)]",
        widthClass,
        className,
      )}
      style={menuStyle}
      onClick={(event) => event.stopPropagation()}
      onMouseDown={(event) => event.stopPropagation()}
      onPointerDown={(event) => event.stopPropagation()}
      onKeyDown={onKeyDown}
    >
      {children}
    </div>,
    document.body,
  );
}
