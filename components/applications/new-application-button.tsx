"use client";

import { type ComponentProps } from "react";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";
import { cn } from "@/lib/utils";

/** Every workspace entry goes through the same explicit creation form. */
export function NewApplicationButton({ children, className, ...props }: Omit<ComponentProps<"button">, "onClick">) {
  const router = useRouter();
  return (
    <button
      {...props}
      type="button"
      onClick={() => router.push("/applications/new")}
      className={cn(className ?? "inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg bg-[#0F766E] px-3 text-[13px] font-semibold text-white shadow-[0_1px_2px_rgba(15,118,110,0.25)] transition-colors hover:bg-[#0B5E59]", "disabled:cursor-wait disabled:opacity-80")}
    >
      {children ?? <><Plus className="size-4" strokeWidth={2.4} /><span className="whitespace-nowrap">New application</span></>}
    </button>
  );
}
