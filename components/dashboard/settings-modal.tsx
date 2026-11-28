"use client";

import { useEffect, useId, useRef, useState, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";

/** InviteUserModal's portal, inert/scroll restoration and guarded dismissal.
 * Include links and all enabled controls in the keyboard trap for settings. */
export function SettingsModal({ open, busy, onClose, returnFocusRef, children }: {
  open: boolean; busy: boolean; onClose: () => void;
  returnFocusRef: RefObject<HTMLButtonElement | null>; children: ReactNode;
}) {
  const [mounted, setMounted] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  useEffect(() => setMounted(true), []);
  useEffect(() => {
    if (!open || !mounted) return;
    const root = rootRef.current;
    if (!root) return;
    const previous = new Map<HTMLElement, boolean>();
    const inert = () => {
      for (const child of Array.from(document.body.children)) {
        if (child instanceof HTMLElement && child !== root && !previous.has(child)) {
          previous.set(child, child.inert); child.inert = true;
        }
      }
    };
    inert();
    const observer = new MutationObserver(inert);
    observer.observe(document.body, { childList: true });
    const overflow = document.body.style.overflow;
    const trigger = returnFocusRef.current;
    document.body.style.overflow = "hidden";
    root.focus();
    return () => {
      observer.disconnect(); previous.forEach((value, element) => { element.inert = value; });
      document.body.style.overflow = overflow; trigger?.focus();
    };
  }, [open, mounted, returnFocusRef]);
  useEffect(() => {
    if (!open) return;
    const keydown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault(); event.stopPropagation(); if (!busy) onClose();
      } else if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault(); event.stopPropagation();
      } else if (event.key === "Tab") {
        const root = rootRef.current;
        const controls = Array.from(root?.querySelectorAll<HTMLElement>(
          'button:not(:disabled):not([tabindex="-1"]), a[href], input:not(:disabled), [tabindex="0"]',
        ) ?? []).filter(control => control.getClientRects().length > 0);
        const first = controls[0]; const last = controls.at(-1);
        if (!first || !last) { event.preventDefault(); root?.focus(); }
        else if (!root?.contains(document.activeElement) || document.activeElement === root) {
          event.preventDefault(); (event.shiftKey ? last : first).focus();
        } else if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
      }
    };
    document.addEventListener("keydown", keydown, true);
    return () => document.removeEventListener("keydown", keydown, true);
  }, [open, busy, onClose]);
  if (!open || !mounted) return null;
  return createPortal(<div ref={rootRef} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby={titleId}
    className="fixed inset-0 z-[80] flex items-center justify-center p-4 outline-none">
    <button type="button" tabIndex={-1} aria-label="Close Developer Settings" disabled={busy} onClick={onClose}
      className="absolute inset-0 bg-[#0B1220]/40 backdrop-blur-[1px]" />
    <div className="relative max-h-[calc(100dvh-2rem)] w-full max-w-xl overflow-y-auto rounded-2xl border border-[#E5EAF0] bg-white p-6 shadow-[0_24px_64px_rgba(23,32,51,0.24)]">
      <Button variant="ghost" size="icon" aria-label="Close" disabled={busy} onClick={onClose} className="absolute right-3 top-3"><X /></Button>
      <h2 id={titleId} className="pr-8 text-base font-semibold text-[#172033]">Developer Settings</h2>
      {children}
    </div>
  </div>, document.body);
}
