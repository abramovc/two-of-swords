"use client";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

/** Queue-local popup behavior: keep the pinned menu inside the available viewport,
 * including narrow cards and a horizontally scrollable table. */
export function QueuePopover({ children, onClose, width }: { children: ReactNode; onClose: () => void; width: number }) {
  const anchor = useRef<HTMLSpanElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  const [position, setPosition] = useState<{ left: number; top: number } | null>(null);
  useLayoutEffect(() => {
    const trigger = anchor.current?.parentElement?.querySelector("button");
    const place = () => {
      const rect = trigger?.getBoundingClientRect();
      if (!rect) return;
      const height = panel.current?.offsetHeight ?? 220;
      setPosition({ left: Math.max(8, Math.min(rect.left, window.innerWidth - width - 8)), top: Math.max(8, Math.min(rect.bottom + 4, window.innerHeight - height - 8)) });
    };
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => { window.removeEventListener("resize", place); window.removeEventListener("scroll", place, true); trigger?.focus({ preventScroll: true }); };
  }, [width]);
  const positioned = position !== null;
  useEffect(() => { if (positioned) panel.current?.querySelector<HTMLButtonElement>("button")?.focus(); }, [positioned]); // Focus once on open.
  return <><span ref={anchor} />{position ? createPortal(<>
    <div className="fixed inset-0 z-[60]" onClick={(e) => { e.stopPropagation(); close.current(); }} aria-hidden />
    <div ref={panel} role="dialog" aria-label="Choose a value" className="fixed z-[61] max-h-[calc(100vh-16px)] overflow-y-auto rounded-xl border border-[#E5EAF0] bg-white py-1 shadow-[0_8px_32px_rgba(23,32,51,0.12)]" style={{ ...position, width }}
      onClick={(e) => e.stopPropagation()} onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Escape" || e.key === "Tab") { if (e.key === "Escape") e.preventDefault(); close.current(); }
        if (e.key === "ArrowDown" || e.key === "ArrowUp") {
          e.preventDefault();
          const choices = [...(panel.current?.querySelectorAll<HTMLButtonElement>("button") ?? [])];
          const index = choices.indexOf(document.activeElement as HTMLButtonElement);
          choices[(index + (e.key === "ArrowDown" ? 1 : -1) + choices.length) % choices.length]?.focus();
        }
      }}>{children}</div>
  </>, document.body) : null}</>;
}
