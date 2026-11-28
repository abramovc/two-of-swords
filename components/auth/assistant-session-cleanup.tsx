"use client";

import { useAuth } from "@clerk/nextjs";
import * as Sentry from "@sentry/nextjs";
import posthog from "posthog-js";
import { useEffect } from "react";

import { clearAssistantSessionStorage } from "@/modules/assistant/session-storage";

export function AssistantSessionCleanup() {
  const { isLoaded, isSignedIn } = useAuth();

  useEffect(() => {
    if (!isLoaded || isSignedIn) {
      return;
    }

    clearAssistantSessionStorage();
    Sentry.setUser(null);
    posthog.reset();
  }, [isLoaded, isSignedIn]);

  return null;
}
