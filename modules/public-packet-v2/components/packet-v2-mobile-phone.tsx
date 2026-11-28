import { cn } from "@/lib/utils"
import { usePacketV2Demo } from "./packet-v2-demo-context"

// A realistic phone shell. The body scrolls; an optional footer stays anchored
// to the bottom of the device, outside the scrolling form content.
export function PacketV2MobilePhone({
  children,
  footer,
  className,
}: {
  children: React.ReactNode
  footer?: React.ReactNode
  className?: string
}) {
  const demo = usePacketV2Demo()

  if (demo) {
    return (
      <div className={cn("relative min-h-screen overflow-hidden bg-white", className)}>
        <div className={cn("min-h-screen overflow-y-auto", footer ? "pb-28" : "pb-6")}>
          {children}
        </div>
        {footer}
      </div>
    )
  }

  return (
    <div
      className={cn(
        "mx-auto w-[380px] max-w-full rounded-[2.5rem] border border-slate-300 bg-slate-900 p-2.5 shadow-xl",
        className,
      )}
    >
      <div className="relative h-[760px] overflow-hidden rounded-[2rem] bg-white">
        {/* status notch */}
        <div className="pointer-events-none absolute inset-x-0 top-0 z-10 flex justify-center">
          <div className="mt-2 h-1.5 w-24 rounded-full bg-slate-200" />
        </div>
        <div
          className={cn(
            "h-full overflow-y-auto",
            footer ? "pb-28" : "pb-6",
          )}
        >
          {children}
        </div>
        {footer}
      </div>
    </div>
  )
}
