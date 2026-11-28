import { AlertTriangle, Inbox, RefreshCw, Search } from "lucide-react";
import type { ReactNode } from "react";

export const listTableClass = "w-full border-collapse text-left";
export const listTableHeadingClass =
  "border-b border-[#EEF2F6] text-left text-[12px] font-medium text-[#64748B]";
export const listTableRowClass =
  "group/row cursor-pointer border-b border-[#F2F5F8] transition-colors hover:bg-[#FBFDFC] has-[[data-edit-cell]:hover]:bg-transparent";

export function ListState({
  kind,
  title,
  description,
  action,
}: {
  kind: "empty" | "filtered" | "error";
  title: string;
  description: string;
  action?: ReactNode;
}) {
  const Icon =
    kind === "empty" ? Inbox : kind === "error" ? AlertTriangle : Search;
  const tone =
    kind === "empty"
      ? "bg-[#EAF6F4] text-[#0F766E]"
      : kind === "error"
        ? "bg-[#FDECEC] text-[#B42318]"
        : "bg-[#F1F4F7] text-[#94A3B8]";
  return (
    <div
      className="flex h-full flex-col items-center justify-center px-6 py-16 text-center"
      role={kind === "error" ? "alert" : "status"}
    >
      <div
        className={`mb-3 flex size-11 items-center justify-center rounded-full ${tone}`}
      >
        <Icon className="size-5" strokeWidth={2} />
      </div>
      <p className="text-[14px] font-medium text-[#172033]">{title}</p>
      <p className={kind === "empty" ? "mx-auto mt-1 max-w-[380px] text-[12.5px] leading-relaxed text-[#7A8696]" : "mx-auto mt-1 max-w-[360px] text-[12.5px] leading-relaxed text-[#7A8696]"}>
        {description}
      </p>
      {action && <div className="mt-3">{action}</div>}
    </div>
  );
}
export const listStateActionClass =
  "inline-flex items-center gap-1.5 rounded-lg border border-[#D8DFE8] bg-white px-3 py-1.5 text-[12.5px] font-medium text-[#0F766E] hover:bg-[#F0F7F6] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]/40";
export function ListRetryButton({ onRetry }: { onRetry: () => void }) {
  return (
    <button type="button" onClick={onRetry} className={listStateActionClass}>
      <RefreshCw className="size-3.5" strokeWidth={2} />
      Try again
    </button>
  );
}
export function ListLoadingState({ label }: { label: string }) {
  return (
    <div className="p-4 sm:p-5" aria-busy="true" aria-live="polite">
      <span className="sr-only">{label}</span>
    </div>
  );
}
