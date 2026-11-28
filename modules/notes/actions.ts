"use server";
import { getCurrentAppContext } from "@/lib/app-context";
import { readNoteContext } from "./context";
import type { NoteRecord } from "./mentions";
export async function getNoteContextAction(record: NoteRecord) {
  const context = await getCurrentAppContext();
  return readNoteContext({ organizationId: context.organization.id, userId: context.user.id }, record);
}
