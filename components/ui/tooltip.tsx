"use client";

import * as React from "react";
import * as TooltipPrimitive from "@radix-ui/react-tooltip";

import { cn } from "@/lib/utils";

const tooltipDelays = {
  instant: 0,
  nav: 0,
  action: 250,
  list: 500
} as const;

type TooltipDelay = keyof typeof tooltipDelays | number;

type TooltipSide = React.ComponentProps<typeof TooltipPrimitive.Content>["side"];
type TooltipAlign = React.ComponentProps<typeof TooltipPrimitive.Content>["align"];

function resolveDelay(delay: TooltipDelay | undefined) {
  if (typeof delay === "number") {
    return delay;
  }

  return tooltipDelays[delay ?? "list"];
}

type TooltipProviderProps = React.ComponentProps<typeof TooltipPrimitive.Provider> & {
  delay?: TooltipDelay;
};

function TooltipProvider({
  delay,
  delayDuration,
  skipDelayDuration = 100,
  ...props
}: TooltipProviderProps) {
  return (
    <TooltipPrimitive.Provider
      delayDuration={delayDuration ?? resolveDelay(delay)}
      skipDelayDuration={skipDelayDuration}
      {...props}
    />
  );
}

type TooltipProps = React.ComponentProps<typeof TooltipPrimitive.Root> & {
  delay?: TooltipDelay;
  skipDelayDuration?: number;
};

function Tooltip({
  delay,
  skipDelayDuration,
  children,
  ...props
}: TooltipProps) {
  return (
    <TooltipProvider delay={delay} skipDelayDuration={skipDelayDuration}>
      <TooltipPrimitive.Root {...props}>{children}</TooltipPrimitive.Root>
    </TooltipProvider>
  );
}

function TooltipTrigger({
  ...props
}: React.ComponentProps<typeof TooltipPrimitive.Trigger>) {
  return <TooltipPrimitive.Trigger {...props} />;
}

type TooltipContentProps = React.ComponentProps<typeof TooltipPrimitive.Content> & {
  showArrow?: boolean;
};

function TooltipContent({
  className,
  sideOffset = 8,
  showArrow = true,
  children,
  ...props
}: TooltipContentProps) {
  return (
    <TooltipPrimitive.Portal>
      <TooltipPrimitive.Content
        sideOffset={sideOffset}
        className={cn(
          "z-[70] max-w-[min(320px,calc(100vw-24px))] rounded-[7px] bg-[#172033] px-2.5 py-1.5 text-[12px] font-medium leading-snug text-white shadow-[0_8px_24px_rgba(7,12,30,0.24),0_2px_8px_rgba(7,12,30,0.16)] ring-1 ring-white/10",
          "data-[state=delayed-open]:animate-none data-[state=instant-open]:animate-none",
          className
        )}
        {...props}
      >
        {children}
        {showArrow ? (
          <TooltipPrimitive.Arrow className="size-2.5 fill-[#172033]" />
        ) : null}
      </TooltipPrimitive.Content>
    </TooltipPrimitive.Portal>
  );
}

type ListTooltipProps = Omit<TooltipProps, "delay"> & {
  delay?: TooltipDelay;
};

function ListTooltip({ delay = "list", ...props }: ListTooltipProps) {
  return <Tooltip delay={delay} {...props} />;
}

type ActionTooltipProps = Omit<TooltipProps, "delay"> & {
  delay?: TooltipDelay;
};

function ActionTooltip({ delay = "action", ...props }: ActionTooltipProps) {
  return <Tooltip delay={delay} {...props} />;
}

type NavTooltipProps = Omit<TooltipProps, "delay"> & {
  delay?: TooltipDelay;
};

function NavTooltip({ delay = "nav", ...props }: NavTooltipProps) {
  return <Tooltip delay={delay} {...props} />;
}

type TruncatedTextTooltipProps = {
  children: React.ReactNode;
  className?: string;
  content?: React.ReactNode;
  delay?: TooltipDelay;
  side?: TooltipSide;
  align?: TooltipAlign;
  sideOffset?: number;
  disabled?: boolean;
  focusable?: boolean;
  contentClassName?: string;
};

function TruncatedTextTooltip({
  children,
  className,
  content,
  delay = "list",
  side = "top",
  align = "center",
  sideOffset = 8,
  disabled = false,
  focusable = false,
  contentClassName
}: TruncatedTextTooltipProps) {
  const triggerRef = React.useRef<HTMLSpanElement>(null);
  const showTimeoutRef = React.useRef<number | null>(null);
  const [isTruncated, setIsTruncated] = React.useState(false);
  const [isOpen, setIsOpen] = React.useState(false);

  const clearShowTimeout = React.useCallback(() => {
    if (showTimeoutRef.current !== null) {
      window.clearTimeout(showTimeoutRef.current);
      showTimeoutRef.current = null;
    }
  }, []);

  const updateTruncatedState = React.useCallback(() => {
    const trigger = triggerRef.current;

    if (!trigger) {
      setIsTruncated(false);
      return false;
    }

    const nextIsTruncated = trigger.scrollWidth > trigger.clientWidth;
    setIsTruncated(nextIsTruncated);

    return nextIsTruncated;
  }, []);

  const showTooltip = React.useCallback(() => {
    if (disabled) {
      return;
    }

    const nextIsTruncated = updateTruncatedState();

    if (!nextIsTruncated) {
      setIsOpen(false);
      return;
    }

    clearShowTimeout();
    showTimeoutRef.current = window.setTimeout(() => {
      setIsOpen(true);
      showTimeoutRef.current = null;
    }, resolveDelay(delay));
  }, [clearShowTimeout, delay, disabled, updateTruncatedState]);

  const hideTooltip = React.useCallback(() => {
    clearShowTimeout();
    setIsOpen(false);
  }, [clearShowTimeout]);

  React.useLayoutEffect(() => {
    const triggerElement = triggerRef.current;

    if (!triggerElement) {
      return;
    }

    const animationFrame = window.requestAnimationFrame(updateTruncatedState);

    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", updateTruncatedState);

      return () => {
        window.cancelAnimationFrame(animationFrame);
        window.removeEventListener("resize", updateTruncatedState);
      };
    }

    const resizeObserver = new ResizeObserver(updateTruncatedState);
    resizeObserver.observe(triggerElement);
    if (triggerElement.parentElement) {
      resizeObserver.observe(triggerElement.parentElement);
    }

    return () => {
      window.cancelAnimationFrame(animationFrame);
      resizeObserver.disconnect();
    };
  }, [children, updateTruncatedState]);

  React.useEffect(() => clearShowTimeout, [clearShowTimeout]);

  React.useEffect(() => {
    if (disabled || !isTruncated) {
      hideTooltip();
    }
  }, [disabled, hideTooltip, isTruncated]);

  const trigger = (
    <span
      ref={triggerRef}
      className={cn("block truncate", className)}
      onBlur={focusable ? hideTooltip : undefined}
      onFocus={focusable ? showTooltip : undefined}
      onPointerEnter={showTooltip}
      onPointerLeave={hideTooltip}
      tabIndex={focusable && isTruncated ? 0 : undefined}
    >
      {children}
    </span>
  );

  return (
    <ListTooltip
      delay={delay}
      open={!disabled && isTruncated && isOpen}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) {
          hideTooltip();
        }
      }}
    >
      <TooltipTrigger asChild>{trigger}</TooltipTrigger>
      <TooltipContent
        side={side}
        align={align}
        sideOffset={sideOffset}
        className={contentClassName}
      >
        {content ?? children}
      </TooltipContent>
    </ListTooltip>
  );
}

export {
  ActionTooltip,
  ListTooltip,
  NavTooltip,
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
  TruncatedTextTooltip,
  tooltipDelays
};
