import type { ApplicationDetailWorkspaceData } from "@/app/dashboard/applications/[id]/application-detail-workspace";

/** Only consumes the authorized Overview projection; never resolves hidden destinations. */
export function getApplicationRecordRows(application: ApplicationDetailWorkspaceData): [string, string][] {
  return [
    ["Owner", application.ownerName],
    ["Application reference", application.applicationReference],
    ...(application.originLabel ? [["Origin", application.originLabel] as [string, string]] : []),
    ["Completion channel", ["Internal draft", "Partner API"].includes(application.sourceLabel) ? "No completion link" : application.sourceLabel === "API" ? "Not available" : application.sourceLabel],
    ["Created", application.createdLabel],
    ["Last updated", application.updatedLabel],
    ["Link last opened", application.linkOpenedAtLabel ?? "Not opened yet"],
  ];
}

export function getApplicationSupportCopy(application: ApplicationDetailWorkspaceData, pageUrl: string) {
  const rows: [string, string][] = [
    ...getApplicationRecordRows(application),
    ["Page URL", pageUrl],
    ["Processor target", application.processorLabel],
    ["Organization", application.organizationName],
    ["Submitted", application.submittedLabel],
  ];
  if (application.opportunityPath) rows.push(["Originating Opportunity", application.opportunityPath]);
  if (application.merchantPath) rows.push(["Linked Merchant", application.merchantPath]);
  else if (application.merchantStatus) rows.push(["Merchant relationship", "No linked Merchant"]);
  if (application.sourceDetailLabel && application.sourceDetail) rows.push([application.sourceDetailLabel, application.sourceDetail]);
  for (const row of application.sourcePersonRows) rows.push([row.label, row.value]);
  for (const row of application.sourceUtmRows) rows.push([row.key, row.value]);
  if (application.sourceReferrer) rows.push(["Referrer", application.sourceReferrer.value]);
  if (application.sourceLandingPage) rows.push(["Landing URL", application.sourceLandingPage.value]);
  if (application.sourceEmbedOriginLabel) rows.push(["Embed origin", application.sourceEmbedOriginLabel]);
  for (const reference of application.supportReferences) rows.push([reference.label, reference.value]);
  const operational = application.operationalDetails;
  for (const [label, value] of [["Middesk", operational.middeskUrl], ["HubSpot", operational.hubspotUrl], ["Processor", operational.processor], ["Gateway", operational.gateway]]) {
    if (value) rows.push([label!, value]);
  }
  return rows.map(([label, value]) => `${label}: ${value}`).join("\n");
}
