import type { NoteMention } from "@/modules/notes/mentions";
export type OpportunityNote = {
  id: string;
  body: string;
  mentions?: NoteMention[];
  createdByUserId: string | null;
  author: string;
  createdAt: string;
};

export type OpportunityNoteRequest = { id: string; body: string; mentions?: NoteMention[] };
export type OpportunityNoteResult =
  | { ok: true; note: OpportunityNote; editable: boolean }
  | { ok: false; error: "invalid" | "denied" | "read_only" | "unconfirmed"; message: string };
