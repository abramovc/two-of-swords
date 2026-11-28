"use client";

import * as Sentry from "@sentry/nextjs";
import { useEffect } from "react";

export default function GlobalError({
  error,
  reset
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    Sentry.captureException(error);
  }, [error]);

  return (
    <html lang="en">
      <body>
        <main className="min-h-screen bg-background px-6 py-16 text-foreground">
          <div className="mx-auto max-w-xl">
            <p className="text-sm font-medium text-muted-foreground">
              Something went wrong
            </p>
            <h1 className="mt-3 text-3xl font-semibold tracking-normal">
              The app hit an unexpected error.
            </h1>
            <p className="mt-4 text-sm leading-6 text-muted-foreground">
              The error has been captured for review. You can try loading this
              screen again.
            </p>
            <button
              type="button"
              onClick={reset}
              className="mt-6 rounded-md border border-border px-4 py-2 text-sm font-medium"
            >
              Try again
            </button>
          </div>
        </main>
      </body>
    </html>
  );
}
