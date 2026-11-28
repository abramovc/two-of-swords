import assert from "node:assert/strict";
import { createRequire } from "node:module";
import React, { type ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";

Object.assign(globalThis, { React });
const require = createRequire(import.meta.url);
const noWrite = () => { throw new Error("Rendering must not invoke actions"); };
// Framework/provider substitutes only. The real queue, row mapping, controls,
// source cell, and signature indicator render below; browser interaction is separate.
for (const [path, exports] of Object.entries({
  "next/navigation": { useRouter: () => ({ push: noWrite, refresh: noWrite }), usePathname: () => "/applications" },
  "@/modules/applications/actions": { archiveApplicationAction: noWrite, promoteApplicationToMerchantAction: noWrite, updateApplicationStatusAction: noWrite },
  "@/modules/applications/responsibility-actions": { reassignApplicationAssigneeAction: noWrite, updateApplicationWaitingOnAction: noWrite },
  "@/modules/online-forms/actions": { createCanonicalOnlineForm: noWrite },
  "@/modules/workflow/client-analytics": { captureWorkflowEvent: noWrite },
  "@/components/dashboard/assistant-page-context-provider": { useAssistantPageContextRegistration: () => {} },
})) require.cache[require.resolve(path)] = { exports } as NodeJS.Module;
const { ApplicationsOperationalQueue } = require("../../app/dashboard/applications/applications-operational-queue") as typeof import("../../app/dashboard/applications/applications-operational-queue");
const { AppToastProvider } = require("../../components/ui/app-toast") as typeof import("../../components/ui/app-toast");
type Row = ComponentProps<typeof ApplicationsOperationalQueue>["applications"][number];
const date = new Date("2026-10-25T19:00:00Z");
const base: Row = {
  id: "packet", merchantId: null, status: "draft", statusChangedAt: date,
  productType: "payment_processing", processorTarget: "fiserv", createdAt: date,
  updatedAt: date, lastActivityAt: date, draftData: { fiservApplicationFieldContractVersion: 3 },
  merchantLegalName: "Synthetic merchant", merchantDbaName: "Synthetic merchant",
  createdByUserId: "qa", createdByUserName: "QA", createdByUserEmail: "qa@example.test",
  ownerUserId: "qa", ownerUserName: "QA", ownerUserEmail: "qa@example.test",
  assigneeUserId: "qa", assigneeUserName: "QA", assigneeUserEmail: "qa@example.test",
  waitingOn: "payline", packetPackage: "fiserv", signatureRequired: true, signatureAccepted: false,
  publicSubmissionSourceType: "individual_packet", publicSubmissionStatus: null,
  publicSubmissionCreatedAt: null, publicSubmissionSubmittedAt: null, publicSubmissionRevokedAt: null,
  publicSubmissionTokenExpiresAt: null, publicSubmissionFormSnapshot: null,
  publicSubmissionAutosaveData: null, publicSubmissionOnlineFormStatus: null,
  uploadedDocumentCount: 0, requestedDocumentCount: 0, hasIndividualPacketCompletionLink: true,
  individualPacketCompletionPublicPath: "/forms/packet/synthetic", individualPacketCompletionStatus: "active",
  individualPacketCompletionTokenExpiresAt: null, individualPacketCompletionRevokedAt: null,
  email: "merchant@example.test", displayEmail: "merchant@example.test",
  promotionMerchantName: "Synthetic merchant", promotionHasLegalName: true,
  responsibilityCapabilities: { canReassignAssignee: false, canUpdateWaitingOn: false }
};
const applications: Row[] = [base,
  { ...base, id: "opportunity", fromOpportunity: true, signatureAccepted: true },
  { ...base, id: "online", signatureRequired: false, draftData: { ...base.draftData, applicationEntry: { kind: "online_form" } } },
  { ...base, id: "unknown", signatureRequired: null, hasIndividualPacketCompletionLink: false, publicSubmissionSourceType: null },
];
const html = renderToStaticMarkup(React.createElement(AppToastProvider, null,
  React.createElement(ApplicationsOperationalQueue, {
    applications, today: "2026-10-26", currentUserId: "qa", currentUserRole: "admin",
    organizationId: "qa-org", eligibleAssignees: [], canArchiveApplications: false
  })));
assert.match(html, />Source<\/th>/);
assert.match(html, /<th[^>]*><span class="sr-only">Signature<\/span><\/th><th[^>]*>Status<\/th>/);
assert.doesNotMatch(html, /Package &amp; Source|Updated Oct 25/);
const body = html.split("<tbody>")[1].split("</tbody>")[0];
const rows = body.match(/<tr\b[\s\S]*?<\/tr>/g)!;
assert.equal(rows.length, 4);
for (const [index, source] of ["Individual packet", "Opportunity", "Reusable online form", "Unknown source"].entries()) {
  const cells = rows[index].match(/<td\b[\s\S]*?<\/td>/g)!;
  assert.equal(cells.length, 8);
  assert.doesNotMatch(cells[0], /role="img"/);
  assert.match(cells[0], new RegExp(`href="/applications/${applications[index].id}"`));
  assert.ok(cells[5].includes(source));
  assert.doesNotMatch(cells[5], /Full Standard|role="img"/);
  assert.match(cells[6], />Oct 25</);
  if (index < 3) assert.match(cells[7], /Copy merchant link/, "packet access survives both online and Opportunity origins");
  else assert.doesNotMatch(cells[7], /Copy merchant link/);
  assert.doesNotMatch(cells[1], /<a\b|<button\b|tabindex=/,
    "the passive indicator retains cell navigation, without becoming a separate link action");
  if (index < 2) {
    const label = index === 0 ? "Merchant signature outstanding" : "Merchant signature accepted";
    assert.ok(cells[1].includes(`title="${label}"`));
    assert.ok(cells[1].includes(`aria-label="${label}"`));
    assert.equal((cells[1].match(/role="img"/g) ?? []).length, 1);
  } else assert.doesNotMatch(cells[1], /role="img"/);
}
console.log("Queue render: creation sources, Merchant signature states, links, and date-only activity passed. SSR only.");
