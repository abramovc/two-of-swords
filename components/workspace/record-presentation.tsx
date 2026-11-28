"use client";

import { useId, type ReactNode } from "react";
import { cn } from "@/lib/utils";

export const recordSerif = {
  fontFamily: "var(--font-fraunces), Georgia, 'Times New Roman', serif",
};
export const recordPageClassName =
  "mx-auto flex w-full max-w-[924px] flex-col gap-10 px-5 pb-16 pt-8 sm:px-8 sm:pb-24 sm:pt-10";
export const recordSectionHeading =
  "text-[16px] font-semibold tracking-[-0.005em] text-[#172033]";

/** Callers retain their own destinations, action permissions and identity fields. */
export function RecordHeader({
  breadcrumb,
  action,
  notice,
  title,
  identity,
  children,
  className,
}: {
  breadcrumb: ReactNode;
  action?: ReactNode;
  notice?: ReactNode;
  title: ReactNode;
  identity?: ReactNode;
  children?: ReactNode;
  className?: string;
}) {
  return (
    <header className={cn("flex flex-col gap-5", className)}>
      <div className="flex min-h-10 flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <nav aria-label="Breadcrumb" className="flex h-10 items-center">
          {breadcrumb}
        </nav>
        {action ? (
          <div className="flex min-h-10 min-w-0 max-w-full flex-wrap items-center gap-2">
            {action}
          </div>
        ) : null}
      </div>
      {notice}
      <div className="flex min-w-0 flex-col gap-1.5">
        <h1
          style={recordSerif}
          className="min-w-0 break-words text-balance text-[34px] leading-tight tracking-[-0.01em] text-[#172033]"
        >
          {title}
        </h1>
        {identity}
      </div>
      {children}
    </header>
  );
}

/** No overflow clipping: existing operational popovers may render inside cells. */
export function StandingStrip({
  label,
  describedBy,
  children,
  className,
}: {
  label: string;
  describedBy?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={cn("mt-3 rounded-xl border border-[#E3E8EE] bg-white", className)}>
      <dl
        aria-label={label}
        aria-describedby={describedBy}
        className="grid grid-cols-2 sm:grid-cols-4"
      >
        {children}
      </dl>
    </div>
  );
}

export function StripField({
  label,
  meta,
  index,
  children,
}: {
  label: string;
  meta?: ReactNode;
  index: 0 | 1 | 2 | 3;
  children: ReactNode;
}) {
  return (
    <div
      className={cn(
        "flex min-w-0 flex-col gap-2 border-[#E3E8EE] px-5 py-4",
        [
          "",
          "border-l",
          "border-t sm:border-t-0 sm:border-l",
          "border-t border-l sm:border-t-0",
        ][index],
      )}
    >
      <dt className="text-[13px] leading-5 text-[#66727F]">{label}</dt>
      <dd className="flex min-w-0 flex-col gap-1.5 break-words text-[15px] leading-7 text-[#172033]">
        {children}
        {meta != null ? (
          <span className="text-[13px] leading-5 text-[#66727F]">{meta}</span>
        ) : null}
      </dd>
    </div>
  );
}

export function SectionRow({
  title,
  value,
  meta,
  action,
  actionPlacement = "end",
  children,
}: {
  title: string;
  value?: ReactNode;
  meta?: ReactNode;
  action?: ReactNode;
  actionPlacement?: "end" | "inline";
  children?: ReactNode;
}) {
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-4 py-6">
      <div
        className={cn(
          "flex flex-wrap items-start gap-x-8 gap-y-2",
          actionPlacement === "end" && "justify-between",
        )}
      >
        <div
          className={cn(
            "flex min-w-0 flex-1 flex-col gap-1",
            actionPlacement === "end" && "basis-48",
          )}
        >
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
            <h2 id={headingId} className={recordSectionHeading}>
              {title}
            </h2>
            {actionPlacement === "inline" ? action : null}
          </div>
          {value != null ? (
            <div className="text-pretty text-[14px] leading-relaxed text-[#36424F]">
              {value}
            </div>
          ) : null}
          {meta != null ? (
            <p className="text-[13px] text-[#66727F]">{meta}</p>
          ) : null}
        </div>
        {actionPlacement === "end" && action ? (
          <div className="-mt-1 flex max-w-full flex-wrap items-center">
            {action}
          </div>
        ) : null}
      </div>
      {children}
    </section>
  );
}
