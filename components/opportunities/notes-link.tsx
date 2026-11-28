import Link from "next/link";

export function OpportunityNotesLink({ href, count }: { href: string; count: number }) {
  return <Link href={href} className="inline-block shrink-0 rounded-sm text-left text-[13px] text-[#8994A1] transition-colors hover:text-[#0F766E] focus-visible:outline-[#0F766E]">
    Notes{count > 0 ? ` · ${count}` : ""}
  </Link>;
}
