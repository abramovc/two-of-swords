import Link from "next/link";
import { opportunitySerif } from "@/components/opportunities/canvas";

export default function OpportunityNotFound() {
  return <div className="flex min-h-full items-center justify-center bg-[#FCFCFD] px-6 py-20">
    <div className="max-w-md text-center">
      <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#94A3B8]">Opportunity</p>
      <h1 style={opportunitySerif} className="mt-3 text-pretty text-[26px] font-medium tracking-[-0.01em] text-[#172033]">We couldn&apos;t find that opportunity</h1>
      <p className="mt-2 text-[13px] leading-relaxed text-[#7A8696]">The link may be out of date, or this opportunity hasn&apos;t been assembled yet.</p>
      <Link href="/opportunities" className="mt-6 inline-flex items-center justify-center rounded-[8px] bg-[#0F766E] px-3.5 py-2 text-[12.5px] font-medium text-white transition-colors hover:bg-[#0B5E59]">Back to all opportunities</Link>
    </div>
  </div>;
}
