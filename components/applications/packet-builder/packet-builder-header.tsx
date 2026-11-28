import Link from "next/link";
import { ChevronRight } from "lucide-react";

export function PacketBuilderHeader() {
  return (
    <>
      <nav className="flex items-center gap-1.5 mb-5">
        <Link
          href="/applications"
          className="text-[13px] text-[#7A8696] hover:text-[#3B4A5C] transition-colors"
        >
          Applications
        </Link>
        <ChevronRight className="size-3 text-[#C5CCD6]" strokeWidth={2} />
        <span className="text-[13px] text-[#172033] font-medium">
          New application
        </span>
      </nav>

      <div className="flex items-start justify-between mb-1">
        <div>
          <h1 className="text-[24px] font-semibold text-[#172033] leading-[30px] tracking-[-0.02em] mb-1.5">
            New Application
          </h1>
          <p className="text-[14px] text-[#536170] leading-[22px]">
            Select a package, confirm the Assigned Agent, set pricing, and
            prepare the Recipient / Signer requirements.
          </p>
        </div>
      </div>
    </>
  );
}
