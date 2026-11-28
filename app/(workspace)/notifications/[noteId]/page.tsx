import { NotificationDestination } from "./notification-destination";
export default async function NotificationPage({ params }: { params: Promise<{ noteId: string }> }) {
  return <NotificationDestination noteId={(await params).noteId} />;
}
