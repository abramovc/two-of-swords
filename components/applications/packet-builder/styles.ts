export function cn(...classes: (string | boolean | null | undefined)[]) {
  return classes.filter(Boolean).join(" ");
}

export const builderFocusClassName =
  "focus-visible:ring-[#0ABAB5]/20 focus-visible:ring-offset-background";

export const builderInputClassName =
  "w-full h-[36px] rounded-[8px] border border-[#E5EAF0] bg-white px-3 text-[13px] text-[#172033] placeholder:text-[#94A3B8] focus:outline-none focus:ring-0 focus:border-[#0ABAB5] focus-visible:ring-2 focus-visible:ring-[#0ABAB5]/20 focus-visible:ring-offset-0 transition-colors [&:-webkit-autofill]:shadow-[0_0_0_1000px_white_inset]";

export const builderSelectClassName =
  "w-full h-[36px] rounded-[8px] border border-[#E5EAF0] bg-white px-3 text-[13px] text-[#172033] focus:outline-none focus:ring-0 focus:border-[#0ABAB5] focus-visible:ring-2 focus-visible:ring-[#0ABAB5]/20 focus-visible:ring-offset-0 transition-colors appearance-none cursor-pointer";

export const sectionCardClassName =
  "rounded-[10px] border border-[#E5EAF0] bg-white";

export const sectionHeaderClassName =
  "flex items-center justify-between px-5 py-3.5 border-b border-[#EEF2F6]";

export const sectionTitleClassName =
  "text-[13.5px] font-semibold text-[#172033] tracking-[-0.01em]";

export const sectionContentClassName = "px-5 py-4";

export const railCardClassName =
  "rounded-[10px] border bg-white";
