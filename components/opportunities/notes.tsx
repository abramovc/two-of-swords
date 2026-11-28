"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useNoteDraft } from "@/components/workspace/use-note-draft";
import { useConfirmedNotes } from "@/components/workspace/use-confirmed-notes";
import { ArrowLeft } from "lucide-react";
import { formatOperationalTimestamp } from "@/lib/datetime";
import {
  RecordActivity,
  type ActivityViewState,
  type RecordActivityItem,
} from "@/components/workspace/record-activity";
import type {
  OpportunityNote,
  OpportunityNoteRequest,
  OpportunityNoteResult,
} from "@/modules/opportunities/note-view";

export function OpportunityNotes({
  noteScope,
  opportunityId,
  name,
  notes: initialNotes,
  editable,
  applicationHref,
  saveAction,
  embedded = false,
  events = [],
  variant,
}: {
  variant?: "notes" | "feed";
  noteScope?: string;
  embedded?: boolean;
  events?: {
    id: string;
    at: string;
    who: string;
    text: string;
    href?: string;
  }[];
  opportunityId: string;
  name: string;
  notes: OpportunityNote[];
  editable: boolean;
  applicationHref?: string;
  saveAction: (input: OpportunityNoteRequest) => Promise<OpportunityNoteResult>;
}) {
  const router = useRouter();
  const [knownNotes, confirmNote] = useConfirmedNotes(noteScope, initialNotes);
  const notes = [...knownNotes].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt) || b.id.localeCompare(a.id));
  const [view, setView] = useState<ActivityViewState>({
    expanded: false, composing: false, notesOpen: !embedded,
  });
  const draft = useNoteDraft(noteScope);
  const { body, pending, feedback } = draft;
  const [readOnly, setReadOnly] = useState(false);
  const writable = editable && !readOnly && feedback?.error !== "read_only";
  const uncertain = !!draft.request;
  const denied = feedback?.error === "denied";
  function cancel() {
    if (draft.cancel()) setView((current) => ({ ...current, composing: false }));
  }
  async function save() {
    if ((!writable && !draft.request) || denied) return;
    await draft.save(saveAction, (note, editable) => {
      confirmNote(note);
      setReadOnly(!editable);
      setView((current) => ({ ...current, composing: false, expanded: true }));
      router.refresh();
    });
  }

  const noteItems: RecordActivityItem[] = notes.map((note) => ({
    id: note.id,
    kind: "note",
    text: note.body, mentions: note.mentions,
    who: note.author,
    when: formatOperationalTimestamp(note.createdAt),
  }));
  const items: RecordActivityItem[] = [
    ...events.map((event) => ({
      ...event,
      kind: "event" as const,
      when: formatOperationalTimestamp(event.at),
    })),
    ...noteItems.map((note, index) => ({
      ...note,
      at: notes[index].createdAt,
    })),
  ].sort(
    (a, b) => Date.parse(b.at) - Date.parse(a.at) || b.id.localeCompare(a.id),
  );
  const notice = !writable ? (
    <>
      These Opportunity notes are historical and read-only.{" "}
      {applicationHref ? (
        <Link className="text-[#0F766E] hover:underline" href={applicationHref}>
          Add new notes on the Application.
        </Link>
      ) : (
        "New notes belong on the Application."
      )}
    </>
  ) : undefined;
  const feedbackView = feedback ? (
    <p role="alert" className="mt-2 text-[12px] text-[#9A6700]">
      {feedback.message}
      {denied && (
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="ml-2 text-[#0F766E] underline"
        >
          Reload Opportunity
        </button>
      )}
    </p>
  ) : undefined;
  return (
    <div
      className={
        embedded ? "" : "min-h-full bg-white px-4 pb-10 pt-9 sm:px-10 xl:px-14"
      }
    >
      {!embedded && (
        <Link
          href={`/opportunities/${opportunityId}`}
          className="mb-6 inline-flex items-center gap-1.5 rounded-sm text-[13px] text-[#5B6472] hover:text-[#0F766E] focus-visible:outline-[#0F766E]"
        >
          <ArrowLeft className="size-3.5" aria-hidden />
          {name}
        </Link>
      )}
      <RecordActivity
        variant={variant}
        record={{ kind: "opportunity", id: opportunityId }}
        key={opportunityId}
        items={items}
        notes={noteItems}
        view={view}
        onViewChange={setView}
        notice={notice}
        composer={
          writable || !!body
            ? {
                body, mentions: draft.mentions,
                onChange: draft.change,
                onSave: () => void save(),
                onCancel: cancel,
                pending,
                readOnly: !draft.ready || !writable || uncertain || denied,
                saveDisabled: !draft.ready || denied || (!writable && !draft.request),
                cancelDisabled: uncertain || !draft.ready,
                saveLabel: uncertain ? "Check save" : "Save note",
                feedback: feedbackView,
              }
            : undefined
        }
      />
    </div>
  );
}
