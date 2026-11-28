import type { OpportunityWorkingState } from "./working-state";

export type OpportunityPresentation = {
  research?: import("./research").ResearchState;
  state: OpportunityWorkingState; revision: number;
  enrichment: import("./enrichment-view").EnrichmentView;
  application: import("./materialization-result").LinkedOpportunityApplication | null;
};

export type OpportunityMutationResult =
  | { ok: true; state: OpportunityWorkingState; revision: number; editable: boolean; changed: boolean }
  | { ok: false; error: "invalid" | "denied" | "conflict" | "unconfirmed"; message: string };
