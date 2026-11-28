"use client";

import * as Sentry from "@sentry/nextjs";
import { useRouter } from "next/navigation";
import { startTransition, useEffect } from "react";

export default function WorkspaceError({
  error,
  reset
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const router = useRouter();

  useEffect(() => {
    Sentry.captureException(error);
  }, [error]);

  return (
    <section className="mx-auto max-w-xl px-6 py-16" aria-labelledby="workspace-error-title">
      <div role="alert">
        <h1 id="workspace-error-title" className="text-xl font-semibold text-foreground">
          This page couldn’t be loaded.
        </h1>
        <p className="mt-3 text-sm leading-6 text-muted-foreground">
          Try again, or use the navigation to open another page.
        </p>
      </div>
      <button
        type="button"
        onClick={() => {
          startTransition(() => {
            // Reset alone can replay the failed RSC payload. Fetch a fresh one.
            router.refresh();
            reset();
          });
        }}
        className="mt-6 rounded-md border border-border px-4 py-2 text-sm font-medium text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        Try again
      </button>
    </section>
  );
}
