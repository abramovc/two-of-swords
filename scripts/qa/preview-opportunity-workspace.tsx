import React from "react";
import { createRoot } from "react-dom/client";
import { OpportunityWorkspace } from "@/components/opportunities/workspace";
import { OpportunityLevel2 } from "@/components/opportunities/level2";
import { OpportunityNotes } from "@/components/opportunities/notes";
import type { WorkspaceActions } from "@/components/opportunities/use-workspace";
import { reportedEvidence, type ReportedEvidence } from "@/modules/opportunities/reported-evidence";
import { reportedEvidenceFixture } from "./reported-evidence-fixture";
import { workspaceFixture } from "./opportunity-workspace-fixture";
import {
  changeOpportunityField,
  isRecoveredWorkingOperation,
} from "@/modules/opportunities/working-state";
declare const __REGISTRATION_RECOVERY_REPORTS__: { complete: ReportedEvidence; partial: ReportedEvidence; next: ReportedEvidence } | null;
const recoveryReports = __REGISTRATION_RECOVERY_REPORTS__;
const previewParams = new URLSearchParams(location.search);
const scenario = previewParams.get("scenario") ?? "settled";
let stored = workspaceFixture(scenario),
  writes = 0,
  lost = false;
const reports = scenario.startsWith("useful") ? reportedEvidenceFixture() : null;
if (reports) {
  if (scenario.startsWith("useful-partial")) {
    reports.limitations.push(scenario === "useful-partial" ? "Industry classification is incomplete" : "Industry classification is malformed");
    if (scenario === "useful-partial") reports.observations = reports.observations.filter(o => o.kind !== "classification");
    reports.observations.unshift(...["alex.one@example.com", "alex.two@example.com"].map(email => ({ kind: "person" as const, attributes: { name: "Alex Example", titles: ["Member"], emails: [email] }, sources: [] })));
  }
  stored.reported = reportedEvidence(reports, "a".repeat(64));
  if (scenario === "useful") {
    delete stored.state.fields.company_structure;
    delete stored.state.fields.business_start_date;
    delete stored.state.fields.products_services_sold;
    for (const id of ["owner_first_name", "owner_last_name", "owner_title", "owner_ownership_pct"] as const) delete stored.state.fields[id];
  }
}
if (scenario.startsWith("registration-recovery") && recoveryReports) {
  stored.reported = scenario.endsWith("partial") ? recoveryReports.partial : recoveryReports.complete;
  stored.research = { enrichment: "partial", settled: true };
  stored.context.research = stored.research;
  stored.context.source = "payline_website";
  stored.enrichment = { outcome: "partial", message: "", evidence: null };
}
// 832: presentation-only inputs for repeatable identity/action width checks.
const previewName = previewParams.get("name");
if (previewName) stored.context.intake = { business_legal_name: previewName };
if (previewParams.has("reviewed"))
  sessionStorage.setItem(
    `opportunity-details-visited:${stored.id}`,
    previewParams.get("reviewed") === "1" ? "1" : "0",
  );
if (stored.application && previewParams.has("wide-history")) {
  stored.application.reference = `APP-${"1234567890".repeat(8)}`;
  stored.application.status = "Synthetic extended historical status for layout QA";
}
let finishPendingSave = () => {};
const actor = {
  id: "22222222-2222-4222-8222-222222222222",
  name: "Casey Brenner",
};
const actions: WorkspaceActions = {
  read: async () => structuredClone(stored),
  evidence: async request => scenario.startsWith("registration-recovery") && recoveryReports
    ? (request.offset ? recoveryReports.next : recoveryReports.complete).groups[request.group]
    : reportedEvidence(reports, request.key, request).groups[request.group],
  save: async (request) => {
    if (scenario === "pending")
      await new Promise<void>((resolve) => {
        finishPendingSave = resolve;
      });
    if (isRecoveredWorkingOperation(stored.state, request, actor.id))
      return {
        ok: true,
        state: stored.state,
        revision: stored.revision,
        editable: stored.editable,
        changed: true,
      };
    if (scenario === "conflict" || request.expectedRevision !== stored.revision)
      return {
        ok: false,
        error: "conflict",
        message: "This Opportunity changed. Reload before saving.",
      };
    const next = changeOpportunityField({
      context: stored.context,
      state: stored.state,
      request,
      actor,
      now: new Date().toISOString(),
      currentRevision: stored.revision,
    });
    stored = {
      ...stored,
      state: next.state,
      revision: stored.revision + Number(next.changed),
    };
    writes++;
    if (scenario === "response-lost" && writes === 2 && !lost) {
      lost = true;
      throw new Error("Synthetic lost response after commit");
    }
    return {
      ok: true,
      state: stored.state,
      revision: stored.revision,
      editable: stored.editable,
      changed: next.changed,
    };
  },
  create: async (revision) => {
    if (scenario === "handoff-uncertain") return { kind: "indeterminate" };
    if (revision !== stored.revision) return { kind: "changed" };
    stored = {
      ...stored,
      editable: false,
      application: workspaceFixture("historical").application,
    };
    return { kind: "linked", application: stored.application! };
  },
  check: async () =>
    stored.application
      ? { kind: "linked", application: stored.application }
      : { kind: "absent" },
  operate: async () => ({
    ok: false,
    error: "unconfirmed",
    message: "Synthetic unconfirmed operation; reload.",
  }),
  note: async (input) => {
    if (scenario === "note-failure")
      return {
        ok: false,
        error: "unconfirmed",
        message: "Synthetic note response unavailable. Check the same save.",
      };
    const note = {
      ...input,
      author: actor.name,
      createdByUserId: actor.id,
      createdAt: new Date().toISOString(),
    };
    stored = {
      ...stored,
      notes: [note, ...stored.notes.filter((n) => n.id !== note.id)],
    };
    return { ok: true, note, editable: stored.editable };
  },
};
// Real components and deterministic in-memory writer; no database/provider imports.
const details = location.pathname.endsWith("/details"),
  notes = location.pathname.endsWith("/notes");
createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <aside className="qa-sidebar">
      payline
      <br />
      <small>Synthetic author fixture</small>
    </aside>
    <header className="qa-header">
      Opportunity author QA ·{" "}
      <label>
        Scenario{" "}
        <select
          value={scenario}
          onChange={(e) => location.assign(`?scenario=${e.target.value}`)}
        >
          {[
            "settled",
            "useful",
            "useful-partial",
            "useful-partial-filled",
            "evidence-history",
            "manual",
            "enriching",
            "taking-longer",
            "failed",
            "unconfirmed",
            "historical",
            "pending",
            "response-lost",
            "conflict",
            "handoff-uncertain",
            "note-failure",
            "registration-recovery",
            "registration-recovery-partial",
            "registration-multiple",
            "registration-active",
            "registration-absent",
            "registration-incomplete",
            "registration-conflict",
            "registration-historical",
          ].map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
      </label>
      <button onClick={() => finishPendingSave()}>Finish pending save</button>
    </header>
    <div className="qa-main">
      {details ? (
        <OpportunityLevel2 initial={stored} actions={actions} />
      ) : notes ? (
        <OpportunityNotes
          opportunityId={stored.id}
          name="Sonoran Shade Co. LLC"
          notes={[]}
          editable
          saveAction={actions.note}
        />
      ) : (
        <OpportunityWorkspace initial={stored} actions={actions} />
      )}
    </div>
  </React.StrictMode>,
);
