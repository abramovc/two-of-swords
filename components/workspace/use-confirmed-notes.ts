"use client";
import { useEffect, useState } from "react";
import { mergeNotes } from "@/modules/notes/recovery";

/** Call only after an authorized read; scope includes principal and record.
 * Merchant additionally includes its visible Application set. The session cache
 * carries confirmed read/write receipts across cached-route remounts, never
 * grants access or feeds a server writer.
 */
export function useConfirmedNotes<T extends { id: string }>(scope: string | undefined, incoming: T[]) {
  const [known, setKnown] = useState({ scope, incoming, notes: incoming });
  const [restoredScope, setRestoredScope] = useState<string | null>(null);
  let notes = known.notes;
  if (known.scope !== scope || known.incoming !== incoming) {
    notes = known.scope === scope ? mergeNotes(known.notes, incoming) : incoming;
    setKnown({ scope, incoming, notes });
  }
  useEffect(() => {
    if (!scope) return;
    try {
      const saved: unknown = JSON.parse(sessionStorage.getItem(`notes:confirmed:v1:${scope}`) ?? "[]");
      if (Array.isArray(saved) && saved.every((row) => row && typeof row.id === "string")) {
        setKnown((current) => current.scope === scope
          ? { ...current, notes: mergeNotes(saved as T[], current.notes) }
          : current);
      }
    } catch { /* Current authorized server data remains available. */ }
    setRestoredScope(scope);
  }, [scope]);
  useEffect(() => {
    if (!scope || restoredScope !== scope) return;
    try { sessionStorage.setItem(`notes:confirmed:v1:${scope}`, JSON.stringify(notes)); }
    catch { /* In-memory confirmation still fences refreshes in this adapter. */ }
  }, [scope, notes, restoredScope]);
  return [notes, (note: T) => setKnown((current) => ({
    scope, incoming, notes: mergeNotes(current.scope === scope ? current.notes : incoming, [note]),
  }))] as const;
}
