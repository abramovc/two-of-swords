"use client";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  saveIntakeAction,
  reconcileIntakeAction,
} from "@/modules/residuals/intake-actions";
import type { IntakeMutation } from "@/modules/residuals/intake-contracts";
import { quietButton } from "@/components/partners/pinned/term-controls";
export type SaveResult =
  | { ok: true; value: Record<string, unknown> }
  | { ok: false; error: string };
export const errorText = (code: string) =>
  code === "conflict"
    ? "This draft changed. Refresh and review the saved state before trying again."
    : code === "denied"
      ? "Your access has changed. This action is not permitted."
      : code === "invalid"
        ? "Check the file, scope and required fields."
        : "Save not confirmed. Check the saved state before retrying.";
export function useIntakeSave() {
  const router = useRouter(),
    [status, setStatus] = useState(""),
    [busy, setBusy] = useState(false),
    pending = useRef<IntakeMutation | null>(null);
  const run = async (input: IntakeMutation): Promise<SaveResult> => {
    if (busy) return { ok: false, error: "conflict" };
    pending.current = input;
    setBusy(true);
    setStatus("Saving…");
    let result: SaveResult;
    try {
      result = await saveIntakeAction(input);
    } catch {
      result = { ok: false, error: "unconfirmed" };
    }
    setBusy(false);
    if (result.ok) {
      pending.current = null;
      setStatus("Saved");
      router.refresh();
    } else {
      setStatus(errorText(result.error));
      if (result.error !== "unconfirmed") pending.current = null;
    }
    return result;
  };
  const check = async () => {
    if (!pending.current) return;
    setBusy(true);
    let result: SaveResult;
    try {
      result = await reconcileIntakeAction(pending.current.requestId);
    } catch {
      result = { ok: false, error: "unconfirmed" };
    }
    setBusy(false);
    if (result.ok) {
      pending.current = null;
      setStatus("Saved");
      router.refresh();
    } else setStatus(errorText(result.error));
  };
  const feedback = (
    <div
      aria-live="polite"
      className="flex flex-wrap items-center gap-2 text-[12px] text-[#66727F]"
    >
      {status}
      {pending.current && !busy && (
        <>
          <button type="button" className={quietButton} onClick={check}>
            Check saved state
          </button>
          <button
            type="button"
            className={quietButton}
            onClick={() => pending.current && run(pending.current)}
          >
            Retry save
          </button>
        </>
      )}
    </div>
  );
  return { run, busy, feedback, status };
}
