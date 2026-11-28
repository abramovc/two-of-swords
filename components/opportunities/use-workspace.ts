"use client";
import { useEffect, useRef, useState } from "react";
import type { OpportunityWorkspaceData } from "@/modules/opportunities/workspace-view";
import type { FieldRequest } from "@/modules/opportunities/working-state";
import type { OpportunityMutationResult } from "@/modules/opportunities/working-view";
import type { MaterializationResult } from "@/modules/opportunities/materialization-result";
import type {
  OperationalRequest,
  OperationalResult,
} from "@/modules/opportunities/operations";
import type {
  OpportunityNoteRequest,
  OpportunityNoteResult,
} from "@/modules/opportunities/note-view";

export type WorkspaceActions = {
  evidence?: (request: import("@/modules/opportunities/reported-evidence").EvidenceRequest) => Promise<import("@/modules/opportunities/reported-evidence").EvidencePage | null>;
  read: () => Promise<OpportunityWorkspaceData | null>;
  save: (request: FieldRequest) => Promise<OpportunityMutationResult>;
  create: (revision: number) => Promise<MaterializationResult>;
  check: () => Promise<MaterializationResult>;
  operate: (request: OperationalRequest) => Promise<OperationalResult>;
  note: (request: OpportunityNoteRequest) => Promise<OpportunityNoteResult>;
};
export function useOpportunityWorkspace(
  initial: OpportunityWorkspaceData,
  read: WorkspaceActions["read"],
  paused = false,
) {
  const [data, setData] = useState(initial);
  const [unavailable, setUnavailable] = useState(false);
  const current = useRef(data),
    pause = useRef(paused),
    inFlight = useRef(false);
  current.current = data;
  pause.current = paused;
  useEffect(() => {
    if (pause.current) return;
    const live = current.current;
    if (
      initial.revision >= live.revision &&
      initial.operationalRevision >= live.operationalRevision &&
      !(live.research?.settled && !initial.research?.settled) &&
      !(live.application && !initial.application)
    )
      setData(initial);
  }, [initial]);
  useEffect(() => {
    let mounted = true;
    async function refresh() {
      if (
        pause.current ||
        inFlight.current ||
        document.visibilityState !== "visible"
      )
        return;
      const before = current.current;
      inFlight.current = true;
      try {
        const next = await read();
        if (!mounted || pause.current || current.current !== before) return;
        if (!next) {
          setUnavailable(true);
          return;
        }
        if (
          next.revision < before.revision ||
          next.operationalRevision < before.operationalRevision ||
          (before.research?.settled && !next.research?.settled) ||
          (before.application && !next.application)
        )
          return;
        setData(next);
        setUnavailable(false);
      } catch {
        if (mounted) setUnavailable(true);
      } finally {
        inFlight.current = false;
      }
    }
    const timer = window.setInterval(() => {
      if (!current.current.application) void refresh();
    }, 3000);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      mounted = false;
      clearInterval(timer);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [read]);
  return { data, setData, unavailable };
}
