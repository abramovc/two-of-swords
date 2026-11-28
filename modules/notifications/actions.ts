"use server";
import { getCurrentAppContext } from "@/lib/app-context";
import { readNotifications, readUnreadNotification, archiveNotifications, openNotification } from "./queries";
async function actor() { const c = await getCurrentAppContext(); return { organizationId: c.organization.id, userId: c.user.id }; }
export async function listNotificationsAction() { return readNotifications(await actor()); }
export async function unreadNotificationAction() { return readUnreadNotification(await actor()); }
export async function archiveNotificationsAction(noteId: string | null, archived: boolean) {
  return archiveNotifications(await actor(), noteId, archived);
}
export async function openNotificationAction(noteId: string) { return openNotification(await actor(), noteId); }
