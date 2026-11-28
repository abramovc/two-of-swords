"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { ApplicationDetailWorkspaceData } from "@/app/dashboard/applications/[id]/application-detail-workspace";
import { createApplicationNoteAction } from "@/modules/applications/actions";
import { useNoteDraft } from "@/components/workspace/use-note-draft";
import { useConfirmedNotes } from "@/components/workspace/use-confirmed-notes";
import { RecordActivity, type ActivityViewState, type RecordActivityItem } from "@/components/workspace/record-activity";

export function ApplicationActivity({ application, variant }: { application: ApplicationDetailWorkspaceData; variant?: "notes" | "feed" }) {
  const router = useRouter();
  const [view, setView] = useState<ActivityViewState>({ expanded: true, composing: false, notesOpen: false });
  const draft = useNoteDraft(application.noteScope);
  const [known, confirmNote] = useConfirmedNotes(application.noteScope, application.notes);
  const notes = [...known].sort((a, b) => Date.parse(b.createdAt ?? b.when) - Date.parse(a.createdAt ?? a.when) || b.id.localeCompare(a.id));
  const noteItems: RecordActivityItem[] = notes.map((note) => ({
    id: note.id, kind: "note", text: note.body, mentions: note.mentions, who: note.who, when: note.when,
    origin: note.opportunityId ? "Opportunity" : undefined,
  }));
  // Only Notes are merged. Existing Activity event projection stays authoritative.
  const items = [
    ...(application.overview?.activity ?? []).filter((item) => item.body === undefined).map((item) => ({
      id: item.id, kind: "event" as const, text: item.label, who: item.actor,
      when: item.timeLabel, href: item.opportunityHref, at: item.occurredAt,
    })),
    ...noteItems.map((note, index) => ({ ...note, at: notes[index].createdAt ?? notes[index].when })),
  ].sort((a, b) => Date.parse(b.at) - Date.parse(a.at) || b.id.localeCompare(a.id));
  function cancel() {
    if (draft.cancel()) setView((current) => ({ ...current, composing: false }));
  }
  async function save() {
    await draft.save(async (input) => {
      const result = await createApplicationNoteAction({ applicationId: application.id, ...input });
      return result.note
        ? { ok: true as const, note: result.note, editable: true }
        : { ok: false as const, error: result.errorCode ?? "unconfirmed", message: result.error ?? "Note could not be saved." };
    }, (note) => {
      confirmNote(note);
      setView((current) => ({ ...current, composing: false, expanded: true }));
      router.refresh();
    });
  }
  return <><RecordActivity variant={variant} record={{ kind: "application", id: application.id }} items={items} notes={noteItems} view={view} onViewChange={setView}
    composer={application.canCreateNotes ? {
      body: draft.body, mentions: draft.mentions, onChange: draft.change, onSave: () => void save(), onCancel: cancel,
      pending: draft.pending, readOnly: !draft.ready || !!draft.request,
      saveDisabled: !draft.ready || draft.feedback?.error === "denied",
      cancelDisabled: !draft.ready || !!draft.request,
      saveLabel: draft.request ? "Check save" : "Save note",
      feedback: draft.feedback ? <p role="alert" className="mt-2 text-[13px] text-[#B42318]">{draft.feedback.message}</p> : undefined,
    } : undefined} />
    {variant !== "notes" && <p className="mt-2 text-xs text-slate-500">Approximate location based on IP.</p>}
  </>;
}
