"use client";
import { useId, useState } from "react";
import { Check, Copy, MoreHorizontal } from "lucide-react";
import { ListMenuSurface, useListMenu } from "@/components/lists/list-menu";

/** The existing Level 2 copy operation, presented in PR231's mobile menu. */
export function Level2LinkMenu({
  available,
  copied,
  copy,
}: {
  available: boolean;
  copied: boolean;
  copy: () => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const menu = useListMenu({
    open,
    setOpen,
    optionCount: available ? 1 : 0,
    selectedIndex: 0,
    align: "right",
  });
  return (
    <>
      <button
        ref={menu.triggerRef}
        type="button"
        aria-label="Application actions"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onKeyDown={menu.onTriggerKeyDown}
        onClick={() => (open ? menu.closeMenu(true) : menu.openMenu())}
        className="inline-flex size-10 items-center justify-center rounded-md text-[#6B7684] transition-colors hover:text-[#0F766E] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]/40"
      >
        {copied ? (
          <Check className="size-5 text-[#0F766E]" aria-hidden />
        ) : (
          <MoreHorizontal className="size-5" aria-hidden />
        )}
      </button>
      {open ? (
        <ListMenuSurface
          id={id}
          role="menu"
          label="Application actions"
          widthClass="min-w-56"
          menuRef={menu.menuRef}
          menuStyle={menu.menuStyle}
          onKeyDown={menu.onMenuKeyDown}
        >
          <button
            ref={(el) => {
              menu.optionRefs.current[0] = el;
            }}
            type="button"
            role="menuitem"
            disabled={!available}
            onClick={() => {
              menu.closeMenu(true);
              void copy();
            }}
            className="flex w-full items-center gap-2 px-3 py-2 text-left text-[14px] text-[#16212E] focus:bg-[#F0F7F6] focus:text-[#0F766E] focus:outline-none disabled:text-[#98A2AE]"
          >
            <Copy className="size-4" aria-hidden />
            {available ? "Copy application link" : "No active application link"}
          </button>
        </ListMenuSurface>
      ) : null}
      <span className="sr-only" aria-live="polite">
        {copied ? "Link copied" : ""}
      </span>
    </>
  );
}
