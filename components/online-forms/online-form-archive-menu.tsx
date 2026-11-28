"use client";

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { Archive, MoreHorizontal } from "lucide-react";
import { cn } from "@/lib/utils";
import { getApplicationMenuTabTarget } from "@/components/applications/application-choice-menu";

type MenuPosition = { left: number; top: number };
const OVERFLOW_MENU_WIDTH = 240;
const OVERFLOW_MENU_OFFSET = 4;
const OVERFLOW_MENU_VIEWPORT_GUTTER = 12;

// Online Forms v0 presentation; shipped Applications portal and focus mechanics.
export function OnlineFormArchiveMenu({ name, onArchive, quiet = false }: {
  name: string;
  quiet?: boolean;
  onArchive: (trigger: HTMLButtonElement | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const [menuPosition, setMenuPosition] = useState<MenuPosition | null>(null);
  const menuId = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const hasFocusedMenuRef = useRef(false);

  const closeMenu = useCallback((returnFocus = false) => {
    setOpen(false);

    if (returnFocus) {
      requestAnimationFrame(() => triggerRef.current?.focus());
    }
  }, []);

  const closeMenuForTabTraversal = useCallback((reverse: boolean) => {
    const trigger = triggerRef.current;
    const menu = menuRef.current;

    if (!trigger) {
      closeMenu();
      return;
    }

    const focusTarget = getApplicationMenuTabTarget(trigger, menu, reverse);

    closeMenu();
    requestAnimationFrame(() => {
      if (focusTarget?.isConnected) {
        focusTarget.focus();
      } else {
        triggerRef.current?.focus();
      }
    });
  }, [closeMenu]);

  const updateMenuPosition = useCallback(() => {
    const trigger = triggerRef.current;

    if (!trigger) {
      return;
    }

    const triggerRect = trigger.getBoundingClientRect();
    const menuHeight = menuRef.current?.offsetHeight ?? 0;
    const maxLeft = Math.max(
      OVERFLOW_MENU_VIEWPORT_GUTTER,
      window.innerWidth - OVERFLOW_MENU_WIDTH - OVERFLOW_MENU_VIEWPORT_GUTTER
    );
    const preferredLeft =
      triggerRect.right - OVERFLOW_MENU_WIDTH;
    const left = Math.min(
      Math.max(preferredLeft, OVERFLOW_MENU_VIEWPORT_GUTTER),
      maxLeft
    );
    let top = triggerRect.bottom + OVERFLOW_MENU_OFFSET;

    if (
      menuHeight > 0 &&
      top + menuHeight > window.innerHeight - OVERFLOW_MENU_VIEWPORT_GUTTER
    ) {
      top = Math.max(
        OVERFLOW_MENU_VIEWPORT_GUTTER,
        triggerRect.top - menuHeight - OVERFLOW_MENU_OFFSET
      );
    }

    setMenuPosition((currentPosition) =>
      currentPosition?.left === left && currentPosition.top === top
        ? currentPosition
        : { left, top }
    );
  }, []);

  useEffect(() => {
    if (!open) {
      hasFocusedMenuRef.current = false;
      return;
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        closeMenu(true);
      }
    };

    document.addEventListener("keydown", onKeyDown);

    return () => {
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [closeMenu, open]);

  useLayoutEffect(() => {
    if (!open) {
      setMenuPosition(null);
      return;
    }

    updateMenuPosition();
  }, [open, updateMenuPosition]);

  useLayoutEffect(() => {
    if (open && menuRef.current) {
      updateMenuPosition();
    }
  });

  useEffect(() => {
    if (!open || !menuPosition || hasFocusedMenuRef.current) {
      return;
    }

    const frame = requestAnimationFrame(() => {
      const firstMenuItem = menuRef.current?.querySelector<HTMLElement>(
        '[role="menuitem"]:not([disabled])'
      );

      firstMenuItem?.focus();
      hasFocusedMenuRef.current = true;
    });

    return () => cancelAnimationFrame(frame);
  }, [menuPosition, open]);

  useEffect(() => {
    if (!open) {
      return;
    }

    window.addEventListener("resize", updateMenuPosition);
    window.addEventListener("scroll", updateMenuPosition, true);

    return () => {
      window.removeEventListener("resize", updateMenuPosition);
      window.removeEventListener("scroll", updateMenuPosition, true);
    };
  }, [open, updateMenuPosition]);

  const onMenuKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Tab") {
      event.preventDefault();
      event.stopPropagation();
      closeMenuForTabTraversal(event.shiftKey);
      return;
    }

    const menuItems = Array.from(
      menuRef.current?.querySelectorAll<HTMLElement>(
        '[role="menuitem"]:not([disabled])'
      ) ?? []
    );

    if (menuItems.length === 0) {
      return;
    }

    const currentIndex = menuItems.indexOf(document.activeElement as HTMLElement);
    let nextIndex: number | null = null;

    switch (event.key) {
      case "ArrowDown":
        nextIndex = currentIndex < 0 ? 0 : (currentIndex + 1) % menuItems.length;
        break;
      case "ArrowUp":
        nextIndex = currentIndex <= 0 ? menuItems.length - 1 : currentIndex - 1;
        break;
      case "Home":
        nextIndex = 0;
        break;
      case "End":
        nextIndex = menuItems.length - 1;
        break;
      default:
        return;
    }

    event.preventDefault();
    event.stopPropagation();
    menuItems[nextIndex].focus();
  };

  return (
    <div className="relative shrink-0" onClick={(event) => event.stopPropagation()}>
      <button
        ref={triggerRef}
        type="button"
        onClick={(event) => {
          event.preventDefault();
          event.stopPropagation();
          setOpen((currentOpen) => !currentOpen);
        }}
        aria-label={`More actions for ${name}`}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        className={cn(
          "inline-flex size-8 items-center justify-center rounded-[8px] transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]/40",
          quiet ? "text-[#94A3B8] hover:bg-[#EAF6F4] hover:text-[#0F766E]" : "border border-[#E5EAF0] bg-white text-[#536170] hover:border-[#C5CCD6] hover:bg-[#FAFBFC]",
          open && (quiet ? "bg-[#EAF6F4] text-[#0F766E]" : "border-[#C5CCD6] bg-[#F5F7FA]")
        )}
      >
        <MoreHorizontal className="size-4" strokeWidth={2} />
      </button>
      {open && menuPosition && typeof document !== "undefined" ? createPortal(
        <>
          <div
            className="fixed inset-0 z-40"
            onMouseDown={(event) => {
              event.preventDefault();
              event.stopPropagation();
            }}
            onClick={(event) => {
              event.preventDefault();
              event.stopPropagation();
              closeMenu();
            }}
            aria-hidden
          />
          <div
            id={menuId}
            ref={menuRef}
            role="menu"
            aria-label={`Actions for ${name}`}
            onClick={(event) => event.stopPropagation()}
            onMouseDown={(event) => event.stopPropagation()}
            onKeyDown={onMenuKeyDown}
            className="fixed z-50 w-60 max-h-[calc(100vh-24px)] overflow-y-auto rounded-[12px] border border-[#E8EDF2] bg-white p-1.5 shadow-[0_12px_36px_-10px_rgba(16,24,40,0.28)]"
            style={{ left: menuPosition.left, top: menuPosition.top }}
          >
            <button type="button" role="menuitem"
              onClick={(event) => {
                event.preventDefault(); event.stopPropagation();
                onArchive(triggerRef.current); closeMenu();
              }}
              className="flex w-full items-center gap-2.5 rounded-[8px] px-2.5 py-2 text-left text-[13px] font-medium tracking-[-0.005em] text-[#B42318] hover:bg-[#FEF3F2] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]/40">
              <Archive className="size-4 shrink-0 text-[#D6584B]" strokeWidth={1.9} />
              Archive
            </button>
          </div>
        </>,
        document.body
      ) : null}
    </div>
  );
}
