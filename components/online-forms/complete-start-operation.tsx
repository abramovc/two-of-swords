"use client";

import { useEffect } from "react";

/** Clear only the pending creation receipt after arriving at bound access. */
export function CompleteStartOperation({ sourceSlug }: { sourceSlug: string }) {
  useEffect(() => {
    try {
      sessionStorage.removeItem(`application-start:${sourceSlug}`);
    } catch {
      /* Storage is only a continuity aid; bound access remains valid. */
    }
  }, [sourceSlug]);
  return null;
}
