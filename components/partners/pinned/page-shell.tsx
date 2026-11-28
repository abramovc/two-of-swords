import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowLeft } from "lucide-react";
import { cn } from "@/lib/utils";

const serif = {
  fontFamily: "var(--font-fraunces), Georgia, 'Times New Roman', serif",
};
const focusRing =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40";

/** Detail-page header grammar shared with Merchant detail: back link, serif title, meta row. */
export function DetailHeader({
  backHref,
  backLabel,
  eyebrow,
  title,
  meta,
  action,
  children,
}: {
  backHref: string;
  backLabel: string;
  eyebrow?: string;
  title: string;
  meta?: ReactNode;
  action?: ReactNode;
  /** Rendered under the title block, e.g. a tab list. */
  children?: ReactNode;
}) {
  return (
    <header className="flex flex-col gap-5">
      <nav aria-label="Breadcrumb" className="flex h-10 items-center">
        <Link
          href={backHref}
          className={cn(
            "-mx-1 inline-flex items-center gap-2 rounded-sm px-1 text-[14px] text-[#66727F] transition-colors hover:text-[#0F766E]",
            focusRing,
          )}
        >
          <ArrowLeft className="size-4" strokeWidth={1.75} aria-hidden />
          {backLabel}
        </Link>
      </nav>
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex min-w-0 flex-col gap-1.5">
          {eyebrow && (
            <p className="text-[11px] font-medium uppercase tracking-[0.06em] text-[#66727F]">
              {eyebrow}
            </p>
          )}
          <h1
            style={serif}
            className="text-balance text-[34px] leading-tight tracking-[-0.01em] text-[#172033]"
          >
            {title}
          </h1>
          {meta && (
            <div className="flex min-h-8 flex-wrap items-center gap-x-8 gap-y-2">
              {meta}
            </div>
          )}
        </div>
        {action && (
          <div className="flex shrink-0 items-center gap-3">{action}</div>
        )}
      </div>
      {children}
    </header>
  );
}

/** Index-page header: serif title, one-line description, optional primary action. */
export function IndexHeader({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <header className="flex flex-col gap-4 border-b border-[#C9D1DB] pb-6 sm:flex-row sm:items-end sm:justify-between">
      <div className="flex min-w-0 flex-col gap-1.5">
        <h1
          style={serif}
          className="text-balance text-[34px] leading-tight tracking-[-0.01em] text-[#172033]"
        >
          {title}
        </h1>
        <p className="max-w-[620px] text-pretty text-[14px] leading-relaxed text-[#66727F]">
          {description}
        </p>
      </div>
      {action && (
        <div className="flex shrink-0 items-center gap-3">{action}</div>
      )}
    </header>
  );
}

export const pageMain =
  "mx-auto flex w-full max-w-[924px] flex-col gap-8 px-5 pb-16 pt-8 sm:px-8 sm:pb-24 sm:pt-10";

export const rowLink = cn(
  "flex min-h-14 flex-col gap-1 px-3 py-3 transition-colors hover:bg-sidebar-accent sm:flex-row sm:items-center sm:gap-6",
  focusRing,
  "focus-visible:ring-inset",
);

export function MetaItem({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <p className="flex items-center gap-2">
      <span className="text-[11px] font-medium uppercase tracking-[0.06em] text-[#66727F]">
        {label}
      </span>
      <span className="text-[15px] text-[#172033]">{children}</span>
    </p>
  );
}

/** A named region whose contents are designed in a later pass. Keeps the page's structure honest without fake data. */
export function PendingSection({
  title,
  description,
}: {
  title: string;
  description: string;
}) {
  return (
    <section
      aria-labelledby={`${slug(title)}-title`}
      className="flex flex-col gap-1.5 py-6"
    >
      <h2
        id={`${slug(title)}-title`}
        className="text-[15px] font-medium text-[#172033]"
      >
        {title}
      </h2>
      <p className="max-w-[620px] text-pretty text-[14px] leading-relaxed text-[#66727F]">
        {description}
      </p>
    </section>
  );
}

export function PendingSections({
  sections,
}: {
  sections: { title: string; description: string }[];
}) {
  return (
    <div className="flex flex-col divide-y divide-[#EEF2F6] border-y border-[#C9D1DB]">
      {sections.map((s) => (
        <PendingSection key={s.title} {...s} />
      ))}
    </div>
  );
}

/** Full-page notice for a destination the viewer can't open. */
export function AccessNotice({
  eyebrow,
  title,
  body,
  href,
  cta,
}: {
  eyebrow: string;
  title: string;
  body: string;
  href: string;
  cta: string;
}) {
  return (
    <div className="flex min-h-full items-center justify-center bg-white px-6 py-20">
      <div className="max-w-md text-center">
        <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#66727F]">
          {eyebrow}
        </p>
        <h1
          style={serif}
          className="mt-3 text-pretty text-[26px] font-medium tracking-[-0.01em] text-[#172033]"
        >
          {title}
        </h1>
        <p className="mt-2 text-pretty text-[14px] leading-relaxed text-[#66727F]">
          {body}
        </p>
        <Link
          href={href}
          className={cn(
            "mt-6 inline-flex items-center justify-center rounded-[8px] bg-[#0F766E] px-3.5 py-2 text-[13px] font-medium text-white transition-colors hover:bg-[#0B5E59]",
            focusRing,
            "focus-visible:ring-offset-2",
          )}
        >
          {cta}
        </Link>
      </div>
    </div>
  );
}

export const primaryButton = cn(
  "inline-flex h-9 items-center gap-2 rounded-[8px] bg-[#0F766E] px-3.5 text-[13px] font-medium text-white transition-colors hover:bg-[#0B5E59]",
  focusRing,
  "focus-visible:ring-offset-2",
);

function slug(s: string) {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, "-");
}
