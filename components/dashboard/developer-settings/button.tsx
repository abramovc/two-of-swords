"use client";

import { forwardRef } from "react";
import { Button as RuntimeButton, type ButtonProps } from "@/components/ui/button";
import { cn } from "@/lib/utils";

// Pinned v0 button sizing is local to this page; other runtime surfaces keep theirs.
export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function DeveloperButton({size, variant, className, ...props}, ref) {
  return <RuntimeButton ref={ref} size={size} variant={variant} className={cn(
    size === "sm" ? "gap-1.5 has-[>svg]:px-2.5" : "h-9 has-[>svg]:px-3",
    (!variant || variant === "default") && "shadow-none",
    className,
  )} {...props} />;
});
