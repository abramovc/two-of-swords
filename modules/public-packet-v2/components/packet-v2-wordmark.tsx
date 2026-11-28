import { cn } from "@/lib/utils"

export function PacketV2Wordmark({
  className,
  markClassName,
  textClassName,
}: {
  className?: string
  markClassName?: string
  textClassName?: string
}) {
  return (
    <span className={cn("inline-flex items-center gap-2", className)}>
      <span
        className={cn(
          "text-lg font-semibold tracking-tight text-slate-800",
          textClassName,
        )}
      >
        Two of Swords
      </span>
      <span
        aria-hidden
        className={cn(
          "inline-flex h-5 w-5 items-center justify-center rounded-[5px] bg-teal-700",
          markClassName,
        )}
      >
        <svg viewBox="0 0 24 24" className="h-2.5 w-2.5 fill-white">
          <path d="M4 3L20 21M20 3L4 21M1 16L8 23M16 23L23 16" fill="none" stroke="white" strokeWidth="2" />
        </svg>
      </span>
    </span>
  )
}
