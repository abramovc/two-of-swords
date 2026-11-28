import { ExternalLink } from "lucide-react";
import { cn } from "@/lib/utils";
/** Canonical business UUID; destination authorizes workspace access independently.
 * Kept separate from the caller's account-expansion control. */
export function MerchantNewTabLink({
  id,
  name,
  from,
  className,
}: {
  id: string;
  name: string;
  from?: string;
  className?: string;
}) {
  const href = `/merchants/${encodeURIComponent(id)}${from ? `?from=${encodeURIComponent(from)}` : ""}`;
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className={cn(
        "inline-flex items-center gap-1 rounded-sm text-[#0F766E] underline-offset-2 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]/40",
        className,
      )}
    >
      {name}
      <ExternalLink
        className="size-3.5 shrink-0"
        strokeWidth={1.75}
        aria-hidden
      />
      <span className="sr-only">(opens in a new tab)</span>
    </a>
  );
}
