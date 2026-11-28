"use client";

import { createContext, useActionState, useContext, useRef, useState, type FormEvent, type ReactNode } from "react";
import { unstable_rethrow } from "next/navigation";
import { Loader2, Plus } from "lucide-react";
import { createCanonicalOnlineForm } from "@/modules/online-forms/actions";
import { useAppToast } from "@/components/ui/app-toast";
import { cn } from "@/lib/utils";

const OnlineFormCreationContext = createContext<{
  pending: boolean;
  action: (data: FormData) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
} | null>(null);

export function OnlineFormCreationProvider({ children }: { children: ReactNode }) {
  const { showToast } = useAppToast();
  const pendingRef = useRef(false);
  const [immediatePending, setImmediatePending] = useState(false);
  const [, action, pending] = useActionState(async (previous: { error: string | null }, data: FormData) => {
    let result: { error: string | null };
    try {
      result = await createCanonicalOnlineForm(previous, data);
    } catch (error) {
      unstable_rethrow(error);
      result = { error: "Creation could not be confirmed. Check Online Forms before creating another draft." };
    } finally {
      pendingRef.current = false;
      setImmediatePending(false);
    }
    if (result.error) showToast({
      id: "online-form-creation-failed",
      title: "Online form creation unavailable",
      description: result.error,
      placement: "bottom",
    });
    return result;
  }, { error: null });

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    if (pendingRef.current) {
      event.preventDefault();
      return;
    }
    pendingRef.current = true;
    setImmediatePending(true);
  }

  return <OnlineFormCreationContext.Provider value={{ pending: pending || immediatePending, action, onSubmit }}>{children}</OnlineFormCreationContext.Provider>;
}

export function CanonicalOnlineFormCreate({ empty = false, className, children }: { empty?: boolean; className?: string; children?: ReactNode }) {
  const creation = useContext(OnlineFormCreationContext);
  if (!creation) throw new Error("Online Form creation requires its workspace provider.");
  return (
    <form action={creation.action} onSubmit={creation.onSubmit} className={empty ? undefined : "w-full shrink-0 sm:w-auto"}>
      <button
        type="submit"
        disabled={creation.pending}
        aria-busy={creation.pending}
        className={cn(className ?? (empty
          ? "inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-[8px] bg-[#0F766E] px-3.5 py-2 text-[12.5px] font-medium text-white transition-colors hover:bg-[#0B5E59]"
          : "inline-flex h-9 w-full shrink-0 items-center justify-center gap-1.5 rounded-lg bg-[#0F766E] px-3.5 text-[13px] font-semibold text-white shadow-[0_1px_2px_rgba(15,118,110,0.25)] transition-colors hover:bg-[#0B5E59] sm:w-auto"), "disabled:cursor-wait disabled:opacity-80")}
      >
        {creation.pending ? <><Loader2 className="size-4 animate-spin" strokeWidth={2.2} />Creating online form…</> : children ?? <><Plus className={empty ? "size-3.5" : "size-4"} strokeWidth={empty ? 2 : 2.4} />{empty ? "Create online form" : "New online form"}</>}
      </button>
    </form>
  );
}
