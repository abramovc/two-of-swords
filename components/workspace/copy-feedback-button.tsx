"use client";

import { Check, Copy } from "lucide-react";
import { useEffect, useState } from "react";

import { cn } from "@/lib/utils";

export type CopyFeedbackButtonProps = {
  value: string;
  label?: string;
  copiedLabel?: string;
  disabled?: boolean;
  className?: string;
};

export function CopyFeedbackButton({
  value,
  label = "Copy",
  copiedLabel = "Copied",
  disabled = false,
  className
}: CopyFeedbackButtonProps) {
  const [isCopied, setIsCopied] = useState(false);

  useEffect(() => {
    if (!isCopied) {
      return;
    }

    const timeoutId = window.setTimeout(() => setIsCopied(false), 1600);

    return () => window.clearTimeout(timeoutId);
  }, [isCopied]);

  async function handleCopy() {
    if (disabled) {
      return;
    }

    if (!navigator.clipboard) {
      return;
    }

    try {
      await navigator.clipboard.writeText(value);
    } catch {
      return;
    }

    setIsCopied(true);
  }

  return (
    <button
      type="button"
      disabled={disabled}
      onClick={handleCopy}
      className={cn(
        "inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-[8px] px-3 py-1.5 text-[12px] font-medium text-white transition-colors",
        isCopied ? "bg-[#0A7E79]" : "bg-[#0ABAB5] hover:bg-[#0A9B97]",
        disabled && "cursor-not-allowed bg-[#D7DEE7] text-[#7A8696] hover:bg-[#D7DEE7]",
        className
      )}
    >
      {isCopied ? (
        <Check className="size-3.5" strokeWidth={2.4} />
      ) : (
        <Copy className="size-3.5" strokeWidth={2} />
      )}
      {isCopied ? copiedLabel : label}
    </button>
  );
}
