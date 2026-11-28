"use client";

import Link from "next/link";
import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import {
  monthMerchantHref,
  type MonthReturnView,
} from "@/modules/residuals/merchant-return";

const MonthReturnContext = createContext<{
  month: string;
  view: MonthReturnView;
  root: RefObject<HTMLElement | null>;
} | null>(null);

/** Scoped to the month page, including its portalled Issues drawer. */
export function MonthReturnScope({
  month,
  view,
  children,
}: {
  month: string;
  view: MonthReturnView;
  children: ReactNode;
}) {
  const root = useRef<HTMLDivElement>(null);
  const [initialScroll] = useState(view.scroll);
  useEffect(() => {
    // The workspace main, not window, owns scrolling. Restore after route layout.
    const frame = requestAnimationFrame(() => {
      const scroller = root.current?.closest("main");
      if (scroller) scroller.scrollTop = initialScroll;
    });
    return () => cancelAnimationFrame(frame);
  }, [initialScroll]);
  return (
    <MonthReturnContext.Provider value={{ month, view, root }}>
      <div ref={root} className="contents">
        {children}
      </div>
    </MonthReturnContext.Provider>
  );
}

export function MonthMerchantLink({
  id,
  tab = "residuals",
  className,
  children,
}: {
  id: string;
  tab?: "residuals" | "economics";
  className?: string;
  children: ReactNode;
}) {
  const origin = useContext(MonthReturnContext);
  const [scroll, setScroll] = useState(0);
  if (!origin) throw new Error("Month Merchant link requires its month origin");
  const captureScroll = () =>
    setScroll(Math.round(origin.root.current?.closest("main")?.scrollTop ?? 0));
  return (
    <Link
      href={monthMerchantHref(
        id,
        origin.month,
        { ...origin.view, scroll },
        tab,
      )}
      className={className}
      onPointerDown={captureScroll}
      onFocus={captureScroll}
      onKeyDown={captureScroll}
      onContextMenu={captureScroll}
    >
      {children}
    </Link>
  );
}
