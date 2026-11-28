import type { NoteMention } from "@/modules/notes/mentions";
export type NoteNotification = { noteId: string; read: boolean; archived: boolean; available: boolean;
  author: string | null; recordName: string | null; excerpt: string | null; mentions: NoteMention[]; at: string | null };
export function notificationTime(at: string) {
  const minutes = Math.max(0, Math.round((Date.now() - new Date(at).getTime()) / 60000));
  if (minutes < 1) return 'now'; if (minutes < 60) return `${minutes}m`;
  const hours = Math.round(minutes / 60); if (hours < 24) return `${hours}h`;
  const days = Math.round(hours / 24); if (days < 7) return `${days}d`;
  return new Date(at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}
