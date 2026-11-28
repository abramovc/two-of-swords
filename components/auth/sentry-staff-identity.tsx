"use client";

import * as Sentry from "@sentry/nextjs";
import { useEffect } from "react";

export function SentryStaffIdentity({
  id,
  email,
}: {
  id: string;
  email: string;
}) {
  useEffect(() => {
    Sentry.setUser({ id, email });
  }, [email, id]);

  return null;
}
