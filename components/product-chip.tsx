"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { PRODUCTS, type ProductKey } from "@/lib/product-data";
import { cn } from "@/lib/utils";

const UNKNOWN_PRODUCT = {
  short: "--",
  name: "Product not mapped",
  hint: "Runtime product type is not recognized",
  chipClass: "border-dashed border-[#D7DEE7] bg-[#FBFCFD] text-[#7A8696]"
};

const TOOLTIP_OFFSET = 6;
const TOOLTIP_GUTTER = 8;
const TOOLTIP_FALLBACK_WIDTH = 180;

type TooltipPosition = {
  left: number;
  top: number;
};

export function ProductChip({
  product,
  size = 32,
  className
}: {
  product: ProductKey | null | undefined;
  size?: number;
  className?: string;
}) {
  const productMeta = product ? PRODUCTS[product] : UNKNOWN_PRODUCT;
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState<TooltipPosition | null>(null);
  const triggerRef = useRef<HTMLSpanElement>(null);
  const tooltipRef = useRef<HTMLSpanElement>(null);

  const updatePosition = useCallback(() => {
    const trigger = triggerRef.current;

    if (!trigger) {
      return;
    }

    const triggerRect = trigger.getBoundingClientRect();
    const tooltipWidth = tooltipRef.current?.offsetWidth ?? TOOLTIP_FALLBACK_WIDTH;
    const tooltipHeight = tooltipRef.current?.offsetHeight ?? 0;
    const centeredLeft = triggerRect.left + triggerRect.width / 2 - tooltipWidth / 2;
    const maxLeft = Math.max(TOOLTIP_GUTTER, window.innerWidth - tooltipWidth - TOOLTIP_GUTTER);
    const left = Math.min(Math.max(centeredLeft, TOOLTIP_GUTTER), maxLeft);
    const top = Math.max(
      TOOLTIP_GUTTER,
      triggerRect.top - tooltipHeight - TOOLTIP_OFFSET
    );

    setPosition((currentPosition) =>
      currentPosition?.left === left && currentPosition.top === top
        ? currentPosition
        : { left, top }
    );
  }, []);

  const showTooltip = () => {
    setOpen(true);
    updatePosition();
  };
  const hideTooltip = () => setOpen(false);

  useLayoutEffect(() => {
    if (open) {
      updatePosition();
    } else {
      setPosition(null);
    }
  }, [open, updatePosition]);

  useEffect(() => {
    if (!open) {
      return;
    }

    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);

    return () => {
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
    };
  }, [open, updatePosition]);

  return (
    <>
      <span
        ref={triggerRef}
        tabIndex={0}
        role="img"
        aria-label={`${productMeta.name} - ${productMeta.hint}`}
        onMouseEnter={showTooltip}
        onMouseLeave={hideTooltip}
        onFocus={showTooltip}
        onBlur={hideTooltip}
        className={cn(
          "inline-flex shrink-0 cursor-default items-center justify-center rounded-[8px] border px-1.5 text-[11px] font-semibold leading-none tracking-tight outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]/40 focus-visible:ring-offset-1",
          productMeta.chipClass,
          className
        )}
        style={{ height: size, minWidth: size }}
      >
        {productMeta.short}
      </span>
      {open && position && typeof document !== "undefined"
        ? createPortal(
            <span
              ref={tooltipRef}
              className="pointer-events-none fixed z-50 block w-max max-w-[180px] rounded-[7px] bg-[#172033] px-2.5 py-1.5 text-white opacity-100 shadow-[0_10px_28px_-12px_rgba(16,24,40,0.45)]"
              style={{ left: position.left, top: position.top }}
            >
              <span className="block text-[12px] font-semibold leading-tight">
                {productMeta.name}
              </span>
              <span className="mt-0.5 block text-[11px] leading-tight text-white/70">
                {productMeta.hint}
              </span>
            </span>,
            document.body
          )
        : null}
    </>
  );
}
