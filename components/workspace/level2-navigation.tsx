"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Check, ChevronDown, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { useSectionNavigationFocus } from "./use-section-navigation-focus";
import styles from "./level2-presentation.module.css";

export const sectionEditLink =
  "inline-flex h-10 shrink-0 items-center gap-1.5 rounded-sm text-[14px] font-medium text-[#0F766E] hover:text-[#0B5E58] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]/40 disabled:opacity-50";

export const sectionEditButton =
  "inline-flex h-9 shrink-0 items-center gap-2 rounded-lg border border-[#D5DCE4] bg-white px-3.5 text-[14px] font-medium text-[#16212E] transition-colors hover:border-[#B9D6D2] hover:bg-[#F0F7F6] hover:text-[#0F766E] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]/40";

/** Presentation only: callers own drafts, permissions and section-switch guards. */
export function Level2Navigation<T extends string>({
  record,
  subjects,
  active,
  dirty,
  blocked,
  feedback,
  onBlocked,
  onSwitch,
  actions,
  sideNav = false,
  editing = false,
  children,
}: {
  sideNav?: boolean;
  editing?: boolean;
  children?: ReactNode;
  record: "Application" | "Opportunity";
  subjects: readonly T[];
  active: T;
  dirty: boolean;
  blocked: boolean;
  feedback?: string;
  onBlocked: () => void;
  onSwitch: (subject: T) => void;
  actions: (mobile: boolean) => ReactNode;
}) {
  const navigation = useSectionNavigationFocus();
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const id = useId();
  useEffect(() => {
    if (!open) return;
    const sheet = dialog.current;
    if (!sheet?.open) sheet?.showModal();
    const previousOverflow = document.documentElement.style.overflow;
    document.documentElement.style.overflow = "hidden";
    const observer = new ResizeObserver(() => {
      if (!trigger.current?.getClientRects().length) sheet?.close();
    });
    if (navigation.ref.current?.parentElement)
      observer.observe(navigation.ref.current.parentElement);
    return () => {
      observer.disconnect();
      document.documentElement.style.overflow = previousOverflow;
    };
  }, [open, navigation.ref]);
  const switchTo = (subject: T) => {
    if (blocked && subject !== active) {
      onBlocked();
      return;
    }
    onSwitch(subject);
    dialog.current?.close();
  };
  const dirtyDot = dirty ? (
    <>
      <span
        className="size-1.5 shrink-0 rounded-full bg-[#0F766E]"
        aria-hidden
      />
      <span className="sr-only">(unsaved changes)</span>
    </>
  ) : null;
  const message = (
    <p
      role="status"
      aria-live="polite"
      className="text-[13px] font-medium leading-5 text-[#0B5E59]"
    >
      {feedback || ""}
    </p>
  );
  return (
    <div {...navigation} className={styles.navigation}>
      <div className={cn(styles.mobileBar, sideNav && styles.recordMobileBar)}>
        <div className={cn("flex min-h-14 items-center gap-3", (!sideNav || editing) && "justify-between")}>
          <button
            ref={trigger}
            data-section-trigger
            type="button"
            aria-haspopup="dialog"
            aria-expanded={open}
            aria-controls={id}
            aria-label={`Section: ${active}. Change section`}
            aria-disabled={blocked || undefined}
            onClick={() => (blocked ? onBlocked() : setOpen(true))}
            className="-ml-1 inline-flex min-w-0 items-center gap-1.5 rounded-md px-1 py-2 text-[20px] font-semibold leading-7 text-[#16212E] transition-colors hover:text-[#0F766E] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]/40"
          >
            <span className="truncate">{active}</span>
            {dirtyDot}
            <ChevronDown
              className="size-4 shrink-0 text-[#6B7684]"
              aria-hidden
            />
          </button>
          <div className="flex shrink-0 items-center gap-4">
            {actions(true)}
          </div>
        </div>
        {feedback ? <div className="pb-3">{message}</div> : null}
      </div>
      <dialog
        ref={dialog}
        id={id}
        aria-labelledby={`${id}-title`}
        aria-describedby={`${id}-description`}
        className={styles.sheet}
        onClose={() => {
          setOpen(false);
          const destination = trigger.current?.getClientRects().length
            ? trigger.current
            : Array.from(
                navigation.ref.current?.querySelectorAll<HTMLButtonElement>(
                  'nav [aria-current="page"]',
                ) ?? [],
              ).find((button) => button.getClientRects().length);
          destination?.focus();
        }}
        onClick={(event) => {
          if (event.target === event.currentTarget) {
            const rect = event.currentTarget.getBoundingClientRect();
            if (
              event.clientY < rect.top ||
              event.clientY > rect.bottom ||
              event.clientX < rect.left ||
              event.clientX > rect.right
            )
              event.currentTarget.close();
          }
        }}
      >
        <div className="relative px-5 pb-2 pt-5">
          <h2
            id={`${id}-title`}
            className="text-[16px] font-semibold text-[#16212E]"
          >
            Sections
          </h2>
          <p id={`${id}-description`} className="sr-only">
            Choose a section of this {record.toLowerCase()} to view.
          </p>
          <button
            type="button"
            aria-label="Close"
            onClick={() => dialog.current?.close()}
            className="absolute right-4 top-4 rounded-sm text-[#6B7684] opacity-70 hover:opacity-100 focus-visible:ring-2 focus-visible:ring-[#0F766E]/40"
          >
            <X className="size-4" aria-hidden />
          </button>
        </div>
        <nav aria-label={`${record} sections`} className="flex flex-col px-2">
          {subjects.map((subject, index) => (
            <button
              key={subject}
              type="button"
              autoFocus={index === 0}
              aria-current={subject === active ? "page" : undefined}
              aria-disabled={(blocked && subject !== active) || undefined}
              onClick={() => switchTo(subject)}
              className={cn(
                "flex min-h-12 items-center justify-between rounded-md px-3 text-left text-[16px] transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]/40",
                subject === active
                  ? "font-semibold text-[#0F766E]"
                  : "font-medium text-[#25313E] hover:text-[#0F766E]",
              )}
            >
              {subject}
              {subject === active ? (
                <Check className="size-4" strokeWidth={2.25} aria-hidden />
              ) : null}
            </button>
          ))}
        </nav>
      </dialog>
      <div className={sideNav ? cn(styles.recordGrid, record === "Opportunity" && styles.opportunityRecordGrid) : "contents"}>
      {sideNav ? <nav aria-label="Details sections" className={styles.recordSections}>
        <ul className="sticky top-8 flex flex-col border-l border-[#E4EAF0]">
          {subjects.map(subject => <li key={subject}><button type="button"
            aria-current={subject === active ? "page" : undefined} aria-disabled={(blocked && subject !== active) || undefined}
            onClick={() => switchTo(subject)}
            className={cn("-ml-px flex min-h-9 w-full items-center gap-2 border-l-2 pl-4 text-left text-[14px] transition-colors focus:outline-none focus-visible:text-[#0F766E]",
              subject === active ? "border-[#0F766E] font-semibold text-[#16212E]" : "border-transparent font-medium text-[#6B7684]",
              blocked && subject !== active ? "cursor-not-allowed opacity-50" : "hover:text-[#0F766E]")}>
            {subject}{subject === active ? dirtyDot : null}
          </button></li>)}
        </ul>
      </nav> : <div className={styles.tabs}>
        <nav
          aria-label={`${record} sections`}
          className="flex flex-wrap items-end gap-x-7 gap-y-2"
        >
          {subjects.map((subject) => (
            <button
              key={subject}
              type="button"
              aria-current={subject === active ? "page" : undefined}
              aria-disabled={(blocked && subject !== active) || undefined}
              onClick={() => switchTo(subject)}
              className={cn(
                "-mb-px inline-flex items-center gap-2 border-b-2 pb-3 text-[14px] leading-6 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]/40",
                subject === active
                  ? "border-[#0F766E] font-semibold text-[#16212E]"
                  : "border-transparent font-medium text-[#6B7684]",
                blocked && subject !== active
                  ? "cursor-not-allowed"
                  : "hover:text-[#0F766E]",
              )}
            >
              {subject}
              {subject === active ? dirtyDot : null}
            </button>
          ))}
        </nav>
      </div>}
      <section className={sideNav ? "min-w-0" : "contents"}>
      <div className={cn(styles.heading, sideNav && styles.recordHeading, sideNav && !editing && styles.inlineActions)}>
        <h2 className="text-[17px] font-semibold text-[#16212E]">{active}</h2>
        <div className="flex items-center gap-4">
          {feedback ? message : null}
          {actions(false)}
        </div>
      </div>
      {children}
      </section>
      </div>
    </div>
  );
}
