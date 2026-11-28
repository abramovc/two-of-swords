"use client";

import posthog from "posthog-js";
import { useEffect } from "react";

export function PostHogStaffIdentity({
  id,
  email,
}: {
  id: string;
  email: string;
}) {
  useEffect(() => {
    posthog.identify(id, { email });
  }, [email, id]);

  return null;
}
