"use client";

import { useEffect } from "react";
import { getApplicationEntryRecoveryAction } from "@/modules/applications/new-application-entry-action";
import { applicationStartStorageKey, readApplicationStartIntent, LEGACY_APPLICATION_START_KEY } from "@/modules/applications/new-application-entry";

export function AcknowledgeApplicationStart({ organizationId, userId, applicationId, recoveryRevision }: {
  organizationId: string; userId: string; applicationId: string; recoveryRevision?: string;
}) {
  useEffect(() => {
    const key = applicationStartStorageKey(organizationId, userId);
    let cancelled = false;
    async function acknowledge() {
      try {
        const raw = sessionStorage.getItem(key);
        const intent = readApplicationStartIntent(raw);
        if (!intent) return;
        const receipt = await getApplicationEntryRecoveryAction(intent);
        if (cancelled || !receipt?.complete || receipt.applicationId !== applicationId || sessionStorage.getItem(key) !== raw) return;
        if (sessionStorage.getItem(LEGACY_APPLICATION_START_KEY) === intent.operationId) {
          sessionStorage.removeItem(LEGACY_APPLICATION_START_KEY);
        }
        sessionStorage.removeItem(key);
      } catch {
        // Failed or ambiguous acknowledgement retains the original receipt.
      }
    }
    void acknowledge();
    return () => { cancelled = true; };
  }, [organizationId, userId, applicationId, recoveryRevision]);
  return null;
}
