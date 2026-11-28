import { merchantStatusLabel, merchantWaitingLabel } from "./operations";
import {
  ASSISTANT_VISIBLE_RECORD_LIMIT,
  capAssistantPageContextItems,
  createAssistantPageContextSnapshot,
} from "@/modules/assistant/page-context-snapshot";
import type { MerchantDetailRecord } from "./queries";

// Replace the read model's note-added markers with the actual attributed notes.
// Opportunity notes retain their original source; no Merchant event is created.
export function merchantDetailTimeline(merchant: MerchantDetailRecord) {
  const noteMarkers = new Set(merchant.notes.map((note) => `note-${note.id}`));
  return [
    ...merchant.activity
      .filter((event) => !noteMarkers.has(event.id))
      .map((event) => ({
        id: event.id,
        at: event.at,
        kind: "event" as const,
        text: event.label,
        attribution: event.meta,
        applicationId: event.applicationId ?? null,
        applicationLabel: event.applicationLabel ?? null,
      })),
    ...merchant.notes.map((note) => ({
      id: `note-${note.id}`,
      at: note.createdAt,
      kind: "note" as const,
      text: note.body,
      attribution: `${note.authorName} · ${note.merchantId ? "Merchant note" : note.opportunityId ? "Opportunity note" : "Application note"}`,
      applicationId: note.applicationId,
      applicationLabel: note.applicationLabel,
    })),
  ].sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime() || b.id.localeCompare(a.id));
}

export function merchantDetailPageContext(
  merchant: MerchantDetailRecord,
  activityOpen: boolean,
  recordOpen: boolean,
  tab: string = "overview",
) {
  const applications = capAssistantPageContextItems(
    merchant.applications,
    ASSISTANT_VISIBLE_RECORD_LIMIT,
  );
  // Include authoritative operations; inherited note bodies remain excluded.
  return createAssistantPageContextSnapshot({
    route: `/merchants/${merchant.id}`,
    routePattern: "/merchants/[id]",
    pageType: "merchant_detail",
    pageTitle: merchant.displayName,
    workspace: "merchants",
    activeTab: tab[0].toUpperCase() + tab.slice(1),
    sections: tab !== "overview" ? [{ label: tab === "activity" ? "Activity" : tab === "residuals" ? "Residuals" : "Economics", summary: tab === "activity" ? `${merchantDetailTimeline(merchant).length} entries including Notes` : "Existing authorized Merchant workspace" }] : [
      {
        label: "Revenue",
        summary: `${merchant.revenueDisplay}; ${merchant.revenueBasis}`,
      },
      {
        label: "Merchant documents",
        summary:
          "Merchant-owned internal documents. Application documents remain with their linked Applications.",
      },
      {
        label: "Notes",
        summary: `${merchantDetailTimeline(merchant).filter(item => item.kind === "note").length} notes; ${activityOpen ? "expanded" : "collapsed"}`,
      },
      {
        label: "Record details",
        summary: `${recordOpen ? "Expanded" : "Collapsed"}; ${merchant.applications.length} linked Applications`,
      },
    ],
    currentRecord: {
      type: "merchant",
      id: merchant.id,
      title: merchant.displayName,
      summary: merchant.legalName ?? "Legal name unavailable",
      status: merchantStatusLabel(merchant.operations.status),
      href: `/merchants/${merchant.id}`,
      fields: [
        { label: "Email", value: merchant.businessEmail ?? "Not provided" },
        { label: "Phone", value: merchant.businessPhone ?? "Not provided" },
        { label: "Website", value: merchant.website ?? "Not provided" },
        { label: "Owner", value: merchant.ownerName },
        { label: "Status reason", value: merchant.operations.statusReason ?? (merchant.operations.status === null ? "Unavailable" : "None") },
        { label: "Waiting on", value: merchantWaitingLabel(merchant.operations.waitingOn, merchant.operations.recordOrigin, merchant.operations.waitingKnown) },
        { label: "Assignee", value: merchant.operations.assigneeName },
        { label: "MID", value: merchant.operations.mid ?? "Not provided" },
        { label: "Revenue", value: merchant.revenueDisplay },
      ],
    },
    visibleRecords: applications.items.map((application) => ({
      type: "application",
      id: application.id,
      title: application.productName,
      subtitle: application.externalReference ?? application.id,
      status: application.statusLabel,
      package: application.packageLabel,
      lifecycle: application.stageLabel,
      product: application.productName,
      owner: application.ownerName,
      href: application.href,
      actions: [
        { label: "Open application", kind: "open", href: application.href },
        {
          label: "Application documents",
          kind: "open",
          href: `/documents/${application.id}`,
        },
      ],
    })),
    actions: tab === "overview" ? [
      {
        label: merchant.operations.mid ? "Edit MID" : "Add MID",
        kind: "edit",
        disabled: !merchant.operations.canEdit,
        disabledReason: !merchant.operations.canEdit ? "Merchant editing requires Admin, Owner or Assignee access" : undefined,
      },
      {
        label: "Add note",
        kind: "add_note",
        disabled: !merchant.operations.canEdit,
        disabledReason: !merchant.operations.canEdit ? "Merchant editing requires Admin, Owner or Assignee access" : undefined,
      },
      {
        label: "Upload",
        kind: "upload",
        disabled: !merchant.operations.canEdit,
        disabledReason: merchant.operations.canEdit ? undefined : "Merchant documents are read-only for your current access",
      },
    ] : [],
    limits: {
      visibleRecordsLimit: ASSISTANT_VISIBLE_RECORD_LIMIT,
      visibleRecordsTotal: applications.total,
      truncated: applications.truncated,
    },
  });
}
