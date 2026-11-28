"use client";

import { useEffect, useRef, useState } from "react";
import type { useCredentialController } from "../developer-settings-modal";
import { nameError, normalizeName } from "@/modules/partner-access/credential-name";

export type Rename = {
  attemptId: string;
  draft: string;
  submitted: string | null;
  status: "editing" | "saving" | "rejected" | "unconfirmed" | "checking";
  message?: string;
};
type Controller = ReturnType<typeof useCredentialController>;

/** Mounted inside 916's identity/session/environment/history-keyed page. */
export function useCredentialNames(c: Controller) {
  const [rename, setRename] = useState<Rename | null>(null);
  const active = useRef(false);
  const generation = useRef(0);
  const pending = useRef(false);
  useEffect(() => {
    active.current = true;
    return () => { active.current = false; pending.current = false; };
  }, []);
  const locked = !!rename && !["editing", "rejected"].includes(rename.status);
  const focus = (id: string) => requestAnimationFrame(() => {
    if (!active.current || (document.activeElement && document.activeElement !== document.body)) return;
    document.querySelector<HTMLElement>(`[data-edit-name-for="${id}"]`)?.focus();
  });
  const start = (attemptId: string) => {
    if (pending.current || locked || c.inFlight.current || c.busy || c.cooldown || c.secret || c.denied) return;
    const row = c.overview?.credentials.find(row => row.attemptId === attemptId);
    if (!row?.keyId) return;
    generation.current++;
    setRename({attemptId, draft: row.name ?? "", submitted: row.name ?? null, status: "editing"});
  };
  const cancel = () => {
    if (!rename || pending.current || locked) return;
    generation.current++; setRename(null); focus(rename.attemptId);
  };
  const updateDraft = (draft: string) => setRename(current => current && !["saving", "checking"].includes(current.status)
    ? {...current, draft, message: undefined, status: current.status === "rejected" ? "editing" : current.status} : current);
  const adopt = (attemptId: string, name: string | null) => c.setOverview(current => current ? {
    ...current, credentials: current.credentials.map(row => row.attemptId === attemptId ? {...row, name} : row),
  } : current);

  const save = async () => {
    if (!rename || pending.current || c.inFlight.current || c.secret || c.cooldown || nameError(rename.draft)) return;
    const token = ++generation.current, attempt = rename, submitted = normalizeName(attempt.draft);
    pending.current = true; c.inFlight.current = true;
    setRename({...attempt, submitted, status: "saving", message: undefined});
    try {
      const result = await c.post("rename", attempt.attemptId, undefined, submitted);
      if (!active.current || token !== generation.current) return;
      if (result.status === "renamed" && result.attemptId === attempt.attemptId &&
        (result.name === null || (typeof result.name === "string" && !nameError(result.name)))) {
        adopt(attempt.attemptId, result.name); setRename(null); focus(attempt.attemptId);
      } else if (result.status === "invalid-name") {
        setRename({...attempt, submitted, status: "rejected", message: result.message});
      } else if (result.status === "denied") {
        c.setDenied(true); c.setOverview(null); setRename(null);
      } else {
        setRename({...attempt, submitted, status: "unconfirmed"});
      }
    } catch {
      if (active.current && token === generation.current) setRename({...attempt, submitted, status: "unconfirmed"});
    } finally {
      if (active.current && token === generation.current) { pending.current = false; c.inFlight.current = false; }
    }
  };

  const check = async (discard: boolean) => {
    if (!rename || rename.status !== "unconfirmed" || pending.current || c.inFlight.current) return;
    const token = ++generation.current, attempt = rename;
    pending.current = true; c.inFlight.current = true;
    setRename({...attempt, status: "checking", message: undefined});
    try {
      // Ordinary overview only. Missing rows are not evidence of an unchanged name.
      const overview = await c.load(false);
      if (!active.current || token !== generation.current) return;
      const row = overview?.credentials.find(row => row.attemptId === attempt.attemptId);
      if (!overview || !row?.keyId) throw new Error("Metadata unavailable");
      c.setOverview(overview);
      const canonical = row.name ?? null;
      if (discard || canonical === normalizeName(attempt.draft)) {
        setRename(null); focus(attempt.attemptId);
      } else {
        // The submitted value and any subsequently edited draft remain distinct.
        setRename({...attempt, status: "editing", message: canonical === attempt.submitted
          ? "Your submitted name was saved. Your newer draft hasn't been saved."
          : "The saved name was refreshed. Your draft hasn't been saved."});
      }
    } catch {
      if (active.current && token === generation.current) setRename({...attempt, status: "unconfirmed",
        message: "We couldn't check the saved name. The outcome is still unconfirmed; your draft is kept here."});
    } finally {
      if (active.current && token === generation.current) { pending.current = false; c.inFlight.current = false; }
    }
  };
  return {rename, locked, start, cancel, updateDraft, save, check};
}
