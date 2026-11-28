"use client";

import { useEffect, useRef } from "react";
import { AlertCircle, Archive, Loader2, X } from "lucide-react";

export function ArchiveOnlineFormModal({
  open,
  canonical,
  pending,
  error,
  onConfirm,
  onClose
}: {
  open: boolean;
  canonical: boolean;
  pending?: boolean;
  error?: string | null;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) {
      return;
    }

    if (pending) dialogRef.current?.focus();
    else cancelRef.current?.focus();

    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        if (!pending) {
          onClose();
        }
        return;
      }

      if (event.key !== "Tab") {
        return;
      }

      const focusableElements = Array.from(
        dialogRef.current?.querySelectorAll<HTMLElement>(
          "button:not(:disabled), [href], input, select, textarea, [tabindex]:not([tabindex='-1'])"
        ) ?? []
      ).filter((element) => !element.hasAttribute("disabled"));
      const firstElement = focusableElements[0];
      const lastElement = focusableElements[focusableElements.length - 1];

      if (!firstElement || !lastElement) {
        event.preventDefault();
        dialogRef.current?.focus();
        return;
      }

      if (event.shiftKey && document.activeElement === firstElement) {
        event.preventDefault();
        lastElement.focus();
        return;
      }

      if (!event.shiftKey && document.activeElement === lastElement) {
        event.preventDefault();
        firstElement.focus();
      }
    };

    document.addEventListener("keydown", onKey);

    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose, pending]);

  if (!open) {
    return null;
  }

  return (
    <div
      className="fixed inset-0 z-[60] flex items-end justify-center sm:items-center"
      role="dialog"
      aria-modal="true"
      aria-labelledby="archive-online-form-title"
      aria-describedby="archive-online-form-description"
    >
      <div
        className="absolute inset-0 bg-[#0B1220]/40 backdrop-blur-[1px]"
        onClick={() => {
          if (!pending) {
            onClose();
          }
        }}
        aria-hidden
      />
      <div
        ref={dialogRef}
        tabIndex={-1}
        aria-busy={pending}
        className="relative z-[61] w-full max-w-[420px] overflow-hidden rounded-t-[16px] border border-[#E8EDF2] bg-white shadow-[0_24px_64px_-16px_rgba(16,24,40,0.4)] outline-none sm:rounded-[16px]"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-start gap-3 px-5 pt-5">
          <span className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-[10px] bg-[#FFF7ED]">
            <Archive className="size-4.5 text-[#B45309]" strokeWidth={1.9} />
          </span>
          <div className="min-w-0 flex-1">
            <h2
              id="archive-online-form-title"
              className="text-[16px] font-semibold tracking-[-0.01em] text-[#172033]"
            >
              Archive this Online Form?
            </h2>
            <p
              id="archive-online-form-description"
              className="mt-1 text-[12.5px] leading-relaxed text-[#536170]"
            >
              It will be removed from active intake, but its history and related
              records will be preserved.
              <span className="mt-2 block">{canonical
                ? "Existing Applications can still be resumed through their own links."
                : "Its public link will no longer allow Start, Resume, or confirmation access."}</span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={pending}
            aria-label="Close"
            className="-mr-1 -mt-1 inline-flex size-8 shrink-0 items-center justify-center rounded-[8px] text-[#94A3B8] transition-colors hover:bg-[#F5F7FA] hover:text-[#536170] disabled:pointer-events-none disabled:opacity-50"
          >
            <X className="size-4" strokeWidth={2} />
          </button>
        </div>

        {error ? (
          <div role="alert" className="mx-5 mt-4 flex gap-2 rounded-[10px] border border-[#F9D3C7] bg-[#FFF7ED] px-3 py-2.5 text-[12.5px] leading-relaxed text-[#9A3412]">
            <AlertCircle
              className="mt-0.5 size-3.5 shrink-0 text-[#9A3412]"
              strokeWidth={2.1}
            />
            <span>{error}</span>
          </div>
        ) : null}

        <div className="mt-5 flex items-center justify-end gap-2 border-t border-[#F1F4F7] px-5 py-4">
          <button
            ref={cancelRef}
            type="button"
            onClick={onClose}
            disabled={pending}
            className="inline-flex items-center rounded-[8px] border border-[#E5EAF0] bg-white px-3.5 py-2 text-[12.5px] font-medium text-[#536170] transition-colors hover:border-[#C5CCD6] hover:bg-[#FAFBFC] disabled:pointer-events-none disabled:opacity-60"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={pending}
            className="inline-flex items-center gap-1.5 rounded-[8px] bg-[#B45309] px-3.5 py-2 text-[12.5px] font-medium text-white transition-colors hover:bg-[#92400E] disabled:pointer-events-none disabled:opacity-60"
          >
            {pending ? (
              <>
                <Loader2 className="size-3.5 animate-spin" strokeWidth={2.2} />
                Archiving
              </>
            ) : (
              <>
                <Archive className="size-3.5" strokeWidth={2.1} />
                Archive Online Form
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
