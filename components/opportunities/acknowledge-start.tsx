"use client";

import { useEffect } from "react";
import { opportunityStartStorageKey, readOpportunityStartIntent } from "./start-intent";

export function AcknowledgeOpportunityStart({ organizationId, userId, opportunityId }: {
  organizationId: string; userId: string; opportunityId: string;
}) {
  useEffect(() => {
    const key = opportunityStartStorageKey(organizationId, userId);
    try {
      if (readOpportunityStartIntent(sessionStorage.getItem(key))?.opportunityId === opportunityId) {
        sessionStorage.removeItem(key);
      }
    } catch {
      // Failure to acknowledge keeps recovery available; it never creates work.
    }
  }, [organizationId, userId, opportunityId]);
  return null;
}
