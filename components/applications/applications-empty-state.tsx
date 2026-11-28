import Link from "next/link";
import { FileText, Plus } from "lucide-react";

export function ApplicationsEmptyState() {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-20">
      <div className="mb-3.5 flex size-11 items-center justify-center rounded-xl bg-[#F5F7F9]">
        <FileText className="size-[18px] text-[#94A3B8]" strokeWidth={1.5} />
      </div>
      <h2 className="mb-1 text-[14px] font-medium text-foreground">
        No applications yet
      </h2>
      <p className="max-w-[320px] text-center text-[13px] leading-relaxed text-[#7A8696]">
        Create your first Application Packet draft to start the internal
        onboarding queue.
      </p>
      <Link
        href="/applications/new"
        className="mt-4 flex h-[34px] items-center gap-1.5 rounded-[9px] border border-[#E5EAF0] bg-white px-3.5 text-[13px] font-medium text-foreground transition-colors hover:bg-[#F8FAFB]"
      >
        <Plus className="size-[14px]" strokeWidth={2} />
        New application
      </Link>
    </div>
  );
}
