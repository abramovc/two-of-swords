"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { openNotificationAction } from "@/modules/notifications/actions";
/** Native target=_blank opens immediately without popup races. GET does not
 * mutate state: authenticated action resolves access and marks read in this tab. */
export function NotificationDestination({ noteId }: { noteId: string }) {
  const router = useRouter(); const [message, setMessage] = useState('Opening note…'); const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  useEffect(() => {
    let active = true; setFailed(false); setUnavailable(false); setMessage('Opening note…');
    openNotificationAction(noteId).then(href => {
      if (!active) return;
      if (href) router.replace(href);
      else setUnavailable(true);
    }).catch(() => { if (active) { setMessage('Could not open this note. Try again.'); setFailed(true); } });
    return () => { active = false; };
  }, [noteId, router, attempt]);
  if (unavailable) return <main className="mx-auto flex w-full max-w-[480px] flex-col items-start gap-3 px-5 py-24">
    <h1 className="text-[20px] font-semibold text-[#172033]">This note isn&apos;t available</h1>
    <p className="text-pretty text-[14.5px] leading-relaxed text-[#4A5868]">
      The note may have been removed, or you no longer have access to the record it belongs to.
    </p>
    <Link href="/" className="text-[14px] font-medium text-primary hover:underline">Back to Two of Swords</Link>
  </main>;
  if (!failed) return <p className="sr-only" role="status">{message}</p>;
  return <div className="p-8 text-[14px] text-[#66727F]"><p role="status">{message}</p><button className="mt-3 underline" onClick={() => setAttempt(n => n+1)}>Try again</button></div>;
}
