import Link from "next/link";
import { ArrowLeft } from "lucide-react";

import { cn } from "@/lib/utils";

export type PageBackLinkProps = {
  href: string;
  label: string;
  className?: string;
};

export function PageBackLink({ href, label, className }: PageBackLinkProps) {
  return (
    <Link
      href={href}
      className={cn(
        "inline-flex items-center gap-1.5 text-[12.5px] font-medium text-[#7A8696] transition-colors hover:text-[#0F766E]",
        className
      )}
    >
      <ArrowLeft className="size-3.5" strokeWidth={2} />
      {label}
    </Link>
  );
}
