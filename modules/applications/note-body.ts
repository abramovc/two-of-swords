export const NOTE_MAX_LENGTH = 2000;

export function validateNoteBody(body: unknown): { body: string; error: null } | { body: null; error: string } {
  const trimmed = typeof body === "string" ? body.trim() : "";
  if (!trimmed) return { body: null, error: "Add a note before saving." };
  if (trimmed.length > NOTE_MAX_LENGTH) {
    return { body: null, error: `Notes must be ${NOTE_MAX_LENGTH.toLocaleString()} characters or fewer.` };
  }
  return { body: trimmed, error: null };
}
