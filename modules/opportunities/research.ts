/** Passive projection of the durable Business publication receipt. */
export type ResearchState = {
  enrichment: string; settled: boolean;
};
export const unavailableResearch: ResearchState = {
  enrichment: "unavailable", settled: false,
};
export const immutableOpportunityField = (id: string) => id === "business_legal_name";
export const identityField = (id: string) => id === "business_legal_name" || id === "business_website";
export function researchPresentation(state: ResearchState) {
  return {
    ready: state.settled,
    acknowledgement: state.settled && ["partial", "failed"].includes(state.enrichment)
      ? "Business Enrichment could not complete all research. The overview uses the supported information available." : "",
    expectation: "We'll bring the available business information together before you review it.",
    workingLine: ["uncertain", "unavailable", "suppressed"].includes(state.enrichment) ? "Waiting for research to be confirmed" : "Research is in progress",
    statements: state.settled ? [] : [{ id: `enrichment:${state.enrichment}`, text:
      ["completed", "partial", "no_result", "failed"].includes(state.enrichment) ? "Business information is being prepared for review." :
      state.enrichment === "pending" ? "Business Enrichment is waiting for a result." :
      state.enrichment === "reserved" ? "Business Enrichment is queued." : "Business Enrichment has not yet confirmed a result." }],
  };
}
