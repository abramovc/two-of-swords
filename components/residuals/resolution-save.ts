"use client";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { resolveResidualAction } from "@/modules/residuals/resolution-actions";
import { calculateDraftAction } from "@/modules/residuals/economics-actions";
import type { ResolutionCommand } from "@/modules/residuals/resolution-contracts";
import { errorText } from "./save-state";
export function useResolutionSave(onSaved: () => void) {
  const router = useRouter(),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState("");
  const pending = useRef<ResolutionCommand | null>(null),
    calc = useRef<Parameters<typeof calculateDraftAction>[0] | null>(null);
  async function run(command?: ResolutionCommand) {
    if (busy) return;
    pending.current ??= command ?? null;
    if (!pending.current && !calc.current) return;
    setBusy(true);
    setMessage("Saving…");
    try {
      if (!calc.current && pending.current) {
        const r = await resolveResidualAction(pending.current);
        if (!r.ok) {
          setMessage(errorText(r.error));
          if (r.error !== "unconfirmed") pending.current = null;
          return;
        }
        calc.current = {
          revisionId: pending.current.revisionId,
          expectedGeneration: Number(r.value.generation),
          requestId: crypto.randomUUID(),
          preparationRequestId: crypto.randomUUID(),
        };
        pending.current = null;
      }
      const r = await calculateDraftAction(calc.current!);
      if (!r.ok) {
        setMessage(
          `Resolution saved. ${errorText(r.error)} Calculation is not current.`,
        );
        if (r.error !== "unconfirmed") {
          calc.current = null;
          router.refresh();
          onSaved();
        }
        return;
      }
      calc.current = null;
      setMessage("Resolution and calculation saved.");
      router.refresh();
      onSaved();
    } catch {
      setMessage("Outcome unconfirmed. Check the same save before editing.");
    } finally {
      setBusy(false);
    }
  }
  return { run, busy, message, pending: !!pending.current || !!calc.current };
}
