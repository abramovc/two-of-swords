"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { useClerk } from "@clerk/nextjs";
import { MoreHorizontal } from "lucide-react";
import { AccountMenuItems, type AccountMenuAction } from "./account-menu-items";
import { DeveloperSettingsModal } from "./developer-settings-modal";

/** AccountAnchor presentation/keyboard pattern, without internal workspace links. */
export function PartnerAccountMenu({ callerId }: { callerId: string }) {
  const { openUserProfile, signOut } = useClerk();
  const [open, setOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const last = useRef(false);
  const id = useId();
  const closeSettings = useCallback(() => setSettingsOpen(false), []);
  useEffect(() => {
    if (!open) return;
    const entries = () => Array.from(root.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? []);
    const items = entries(); items[last.current ? items.length - 1 : 0]?.focus(); last.current = false;
    const outside = (event: MouseEvent) => { if (!root.current?.contains(event.target as Node)) setOpen(false); };
    const keydown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      if (event.key === "Escape" || event.key === "Tab") {
        setOpen(false); if (event.key === "Escape") event.preventDefault(); trigger.current?.focus(); return;
      }
      const items = entries(); const index = items.indexOf(document.activeElement as HTMLElement);
      const next = event.key === "ArrowDown" ? (index + 1) % items.length : event.key === "ArrowUp" ?
        (index - 1 + items.length) % items.length : event.key === "Home" ? 0 : event.key === "End" ? items.length - 1 : null;
      if (next !== null) { event.preventDefault(); items[next]?.focus(); }
    };
    document.addEventListener("mousedown", outside); document.addEventListener("keydown", keydown);
    return () => { document.removeEventListener("mousedown", outside); document.removeEventListener("keydown", keydown); };
  }, [open]);
  const action = (value: AccountMenuAction | undefined) => {
    setOpen(false);
    if (value === "developer-settings") setSettingsOpen(true);
    // Native key UI is not our credential-management route. Hiding it is only
    // presentation: real FAPI authority must still pass the independent proof.
    if (value === "account-settings") openUserProfile({ apiKeysProps: { hide: true } });
    if (value === "logout") void signOut({ redirectUrl: "/sign-in" });
  };
  return <div className="relative w-fit" ref={root}>
    <button ref={trigger} type="button" aria-haspopup="menu" aria-expanded={open} aria-controls={open ? id : undefined}
      onClick={() => setOpen(!open)} onKeyDown={event => {
        if (["ArrowDown", "ArrowUp"].includes(event.key)) { event.preventDefault(); last.current = event.key === "ArrowUp"; setOpen(true); }
      }} className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm hover:bg-[#F3F5F8] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]">
      Account <MoreHorizontal className="size-4 text-sidebar-muted" />
    </button>
    {open && <div role="menu" aria-label="Account actions" id={id}
      className="absolute left-0 top-full z-[70] mt-2 w-[228px] overflow-hidden rounded-xl border border-[#E5EAF0] bg-white py-1.5 shadow-[0_8px_32px_rgba(23,32,51,0.12)]">
      <AccountMenuItems role="standard" inviteClassName="" partnerCallerId={callerId} onAction={action} onNavigate={() => setOpen(false)} />
    </div>}
    <DeveloperSettingsModal callerId={callerId} open={settingsOpen} onClose={closeSettings} returnFocusRef={trigger} />
  </div>;
}
