"use client";
import Link from "next/link";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { savePartnerAction } from "@/modules/partners/actions";
import type { PartnerFormInput } from "@/modules/partners/contracts";
import { FormButtons } from "./pinned/term-controls";
import { ErrorMessage } from "./presentation";
type WithoutRequest<T> = T extends unknown ? Omit<T, "requestId"> : never;
export function usePartnerSave() {
  const router = useRouter();
  const pending = useRef<PartnerFormInput | null>(null);
  const [busy, setBusy] = useState(false);
  const [matches, setMatches] = useState<{ id: string; name: string }[]>([]);
  const [error, setError] = useState<string | null>(null);
  const submit = async (
    input: WithoutRequest<PartnerFormInput>,
    done?: (value: Record<string, unknown>) => void,
  ) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    pending.current ??= {
      ...input,
      requestId: crypto.randomUUID(),
    } as PartnerFormInput;
    try {
      const result = await savePartnerAction(pending.current);
      if (result.ok) {
        pending.current = null;
        router.refresh();
        done?.(result.value);
      } else {
        setError(result.error);
        setMatches(
          "matches" in result && Array.isArray(result.matches)
            ? (result.matches as { id: string; name: string }[])
            : [],
        );
        if (result.error !== "unconfirmed") pending.current = null;
      }
    } catch {
      setError("unconfirmed");
    } finally {
      setBusy(false);
    }
  };
  return {
    submit,
    busy,
    error,
    matches,
    locked: busy || error === "unconfirmed",
  };
}
export function SaveControls({
  busy,
  error,
  label = "Save",
  matches = [],
  cancel,
}: {
  busy: boolean;
  error: string | null;
  label?: string;
  matches?: { id: string; name: string }[];
  cancel?: () => void;
}) {
  return (
    <div className="mt-4 flex flex-col gap-3">
      <ErrorMessage error={error} />
      {matches.map((m) => (
        <Link
          className="text-sm text-[#0F766E] underline"
          key={m.id}
          href={`/partners/${m.id}`}
        >
          Open {m.name}’s record
        </Link>
      ))}
      <FormButtons
        onCancel={cancel}
        submitLabel={label}
        busy={busy}
        uncertain={error === "unconfirmed"}
      />
    </div>
  );
}
