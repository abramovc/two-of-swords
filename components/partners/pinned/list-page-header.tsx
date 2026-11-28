import type { ReactNode } from "react";
import Link from "next/link";
import { Plus } from "lucide-react";

/** Primary "+ New …" action for a list page header, matching New opportunity. */
export function ListPageAction({
  href,
  children,
}: {
  href: string;
  children: ReactNode;
}) {
  return (
    <Link
      href={href}
      className="inline-flex h-9 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-[#0F766E] px-3 text-[13px] font-semibold text-white shadow-[0_1px_2px_rgba(15,118,110,0.25)] transition-colors hover:bg-[#0B5E59] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]/40"
    >
      <Plus className="size-4" strokeWidth={2.4} aria-hidden />
      {children}
    </Link>
  );
}

export { ListPageHeader } from "@/components/lists/list-page-header";
