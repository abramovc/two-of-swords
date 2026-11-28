import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

// Pinned entry-flow.tsx, 529d5eb: Canvas, SearchField and Masthead geometry.
export const opportunitySerif = {
  fontFamily: "var(--font-fraunces), Georgia, 'Times New Roman', serif"
};

export function OpportunityCanvas({ children, low = false }: { children: ReactNode; low?: boolean }) {
  return <div className={cn("px-10 pb-10 xl:px-14", low ? "pt-[86px]" : "pt-9")}>
    <div className="w-full min-w-0 max-w-[532px]">{children}</div>
  </div>;
}

export function OpportunityMasthead({ name, note }: { name?: string; note: string }) {
  return <div className="border-b border-[#EDF1F5] pb-6">
    {name ? <h1 style={opportunitySerif} className="text-pretty text-[30px] font-normal leading-[1.14] tracking-[-0.02em] text-[#16212E]">{name}</h1> : null}
    {note ? <p className="mt-2 text-[13px] text-[#7A8794]">{note}</p> : null}
  </div>;
}
