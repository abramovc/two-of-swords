export type LinkedOpportunityApplication = { id: string; reference: string; status: string | null; accessible: boolean };
export type MaterializationResult =
  | { kind: "linked"; application: LinkedOpportunityApplication }
  | { kind: "absent" }
  | { kind: "failed" | "indeterminate" | "changed" | "denied" };
