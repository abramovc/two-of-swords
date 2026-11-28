"use client";

import { editMentions, normalizeMentions, trimMentionBody, sameMentionRequest, type NoteMention } from "@/modules/notes/mentions";
import { useEffect, useRef, useState } from "react";
import { acknowledgeNote, emptyNoteDraft, noteDraftKey, readNoteDraft, type NoteDraft } from "@/modules/notes/recovery";
import type { OpportunityNoteRequest } from "@/modules/opportunities/note-view";

type Failure = { ok: false; error: "invalid" | "denied" | "read_only" | "unconfirmed"; message: string };
const unconfirmed: Failure = { ok: false, error: "unconfirmed", message: "Couldn’t confirm this note. Try again to check the same save." };

/** One draft owner per record adapter, shared by inline and drawer presentation.
 * Session storage is recovery transport, never evidence of a committed note.
 */
export function useNoteDraft(scope: string | undefined) {
  const [state, setState] = useState<NoteDraft>(emptyNoteDraft);
  const [ready, setReady] = useState(false);
  const [pending, setPending] = useState(false);
  const [feedback, setFeedback] = useState<Failure | null>(null);
  const current = useRef(state);
  const active = useRef<string | undefined>(undefined);
  const busy = useRef(false);
  useEffect(() => {
    active.current = scope;
    busy.current = false;
    setPending(false);
    setReady(false);
    setFeedback(null);
    current.current = emptyNoteDraft;
    setState(emptyNoteDraft);
    if (scope) {
      try {
        const key = noteDraftKey(scope);
        const saved = readNoteDraft(sessionStorage.getItem(key));
        // Confirm storage is writable before accepting edits or sending a save.
        sessionStorage.setItem(key, JSON.stringify(saved));
        current.current = saved;
        setState(saved);
        setReady(true);
        if (saved.request) setFeedback(unconfirmed);
      } catch { setFeedback(unconfirmed); }
    }
    return () => { active.current = undefined; };
  }, [scope]);

  function persist(next: NoteDraft) {
    if (!scope || active.current !== scope) return false;
    try {
      sessionStorage.setItem(noteDraftKey(scope), JSON.stringify(next));
      current.current = next;
      setState(next);
      return true;
    } catch {
      // Keep the last recoverable draft; do not accept unsaved edits or mint a
      // second request when the browser cannot retain its identity.
      setReady(false);
      setFeedback(unconfirmed);
      return false;
    }
  }
  function change(body: string, mentions?: NoteMention[]) {
    if (!ready || busy.current || current.current.request) return;
    const selected = normalizeMentions(body, mentions ?? editMentions(current.current.body, body, current.current.mentions));
    if (body.length > 2000 || !selected) {
      setFeedback({ ok: false, error: "invalid", message: body.length > 2000
        ? "Keep notes at 2,000 characters or fewer." : "Choose mention recipients again before saving." });
      return; // Keep the last valid draft and never persist an unrecoverable request.
    }
    if (persist({ body, mentions: selected })) setFeedback(null);
  }
  function cancel() {
    if (busy.current || current.current.request || !ready) return false;
    if (!persist(emptyNoteDraft)) return false;
    setFeedback(null);
    return true;
  }
  async function save<T>(
    action: (request: OpportunityNoteRequest) => Promise<Failure | { ok: true; note: T; editable: boolean }>,
    onConfirmed: (note: T, editable: boolean) => void,
  ) {
    if (!ready || !scope || busy.current || !current.current.body.trim()) return;
    const input = current.current.request ?? { id: crypto.randomUUID(), ...trimMentionBody(current.current.body, current.current.mentions) };
    if (!persist({ ...current.current, request: input })) return;
    busy.current = true;
    setPending(true);
    setFeedback(null);
    let result: Awaited<ReturnType<typeof action>>;
    try { result = await action(input); } catch { result = unconfirmed; }
    // Leave the recovery request intact after unmount: a fresh authorized
    // adapter must reconcile it. Never mutate another record's state.
    if (active.current !== scope) return;
    busy.current = false;
    setPending(false);
    try {
      const latest = readNoteDraft(sessionStorage.getItem(noteDraftKey(scope)));
      if (!latest.request || !sameMentionRequest(latest.request, input)) return;
      if (!result.ok) {
        if (result.error === "invalid") persist({ body: latest.body, mentions: latest.mentions });
        setFeedback(result);
        return;
      }
      persist(acknowledgeNote(latest, input));
      setFeedback(null);
      onConfirmed(result.note, result.editable);
    } catch { setFeedback(unconfirmed); }
  }
  return { ...state, ready, pending, feedback, change, cancel, save };
}
