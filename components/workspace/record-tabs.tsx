"use client";
import { cn } from "@/lib/utils";
export type RecordTab = "overview" | "details" | "activity";

/** bf2fcdca RecordTabs presentation; existing document navigation owns editor exits. */
export function RecordTabs({ current, base, label }: { current: RecordTab; base: string; label: string }) {
  return <nav aria-label={label} className="border-b border-[#E5EAF0]">
    <ul className="flex h-10 items-stretch gap-2">
      {(["overview", "details", "activity"] as const).map(tab => <li key={tab} className="flex">
        <a href={tab === "overview" ? base : `${base}/${tab}`} aria-current={current === tab ? "page" : undefined}
          className={cn("inline-flex h-10 items-center px-4 text-[13px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary/40",
            current === tab ? "text-primary shadow-[inset_0_-2px_0_#0F766E]" : "text-sidebar-muted hover:bg-sidebar-accent")}>
          {tab[0].toUpperCase() + tab.slice(1)}
        </a>
      </li>)}
    </ul>
  </nav>;
}
