import { normalizeMentions, sameMentionRequest, type NoteMention } from "./mentions";
import type { OpportunityNoteRequest } from "@/modules/opportunities/note-view";

export type NoteDraft = { body: string; mentions?: NoteMention[]; request?: OpportunityNoteRequest };
export const emptyNoteDraft: NoteDraft = { body: "" };
export function noteDraftKey(scope: string) { return `notes:draft:v1:${scope}`; }
export function readNoteDraft(raw: string | null): NoteDraft {
  if (!raw) return emptyNoteDraft;
  const value = JSON.parse(raw) as NoteDraft;
  if (typeof value.body !== "string" || value.body.length > 2000 ||
    (value.request && (typeof value.request.id !== "string" ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value.request.id) ||
      typeof value.request.body !== "string" || !value.request.body.trim() || value.request.body.length > 2000))) {
    throw new Error("Invalid note recovery state");
  }
  const mentions = normalizeMentions(value.body, value.mentions);
  const requestMentions = value.request && normalizeMentions(value.request.body, value.request.mentions);
  if (!mentions || requestMentions === null) throw new Error("Invalid mention recovery state");
  return { body: value.body, ...(mentions.length ? { mentions } : {}), ...(value.request ? { request: { ...value.request, ...(requestMentions?.length ? { mentions: requestMentions } : {}) } } : {}) };
}

/** Late completion can only acknowledge its own immutable attempt. */
export function acknowledgeNote(draft: NoteDraft, request: OpportunityNoteRequest): NoteDraft {
  if (!draft.request || !sameMentionRequest(draft.request, request)) return draft;
  return draft.body.trim() === request.body ? emptyNoteDraft : { body: draft.body, ...(draft.mentions ? { mentions: draft.mentions } : {}) };
}

/** Notes are append-only. Callers must fence this union by current read authority. */
export function mergeNotes<T extends { id: string }>(previous: readonly T[], incoming: readonly T[]): T[] {
  const rows = new Map(incoming.map((note) => [note.id, note]));
  for (const note of previous) if (!rows.has(note.id)) rows.set(note.id, note);
  return [...rows.values()];
}
