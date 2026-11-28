"use client";

import { WebsiteEditor } from "./website";
import { normalizeWebsite } from "@/modules/opportunities/website-state";
import { immutableOpportunityField, researchPresentation, unavailableResearch } from "@/modules/opportunities/research";
import { ActiveResearch } from "./active-research";
import { evidenceLabel } from "@/modules/opportunities/evidence-label";
import { learnedOpportunityFacts } from "@/modules/opportunities/learned-facts";
import type { EnrichmentView } from "@/modules/opportunities/enrichment-view";
import { useRouter } from "next/navigation";
import { useOpportunityApplicationAction } from "./application-action";
import type { LinkedOpportunityApplication, MaterializationResult } from "@/modules/opportunities/materialization-result";
import { useEffect, useRef, useState } from "react";
import { projectOpportunityRow, type OpportunityFieldId, type OpportunityReferenceRow } from "@/modules/opportunities/reference";
import { currentWorkingField, effectiveOpportunityFields, OPPORTUNITY_RECEIPT_MS, workingOpportunityReference, type FieldRequest, type OpportunityWorkingState, type WorkingContext, type WorkingField } from "@/modules/opportunities/working-state";
import type { OpportunityMutationResult, OpportunityPresentation } from "@/modules/opportunities/working-view";
import { OpportunityDetails, OpportunityValueRow } from "./reference";
import { OpportunityFieldEditor } from "./field-editor";
import styles from "./reference.module.css";
import { correlatedOpportunityName, type BusinessCorrelation } from "@/modules/opportunities/correlation";

type Intent = { fieldId: OpportunityFieldId } & ({ kind: "edit"; value: string } | { kind: "no_website" } | { kind: "accept" | "reject"; alternativeId: string } | { kind: "undo"; undoOperationId: string });
const actionStyle = "rounded-sm text-[12.5px] font-medium text-[#0F766E] hover:text-[#0B5E59] focus-visible:outline-[#0F766E] disabled:opacity-40";

function FieldHistory({ id, field }: { id: OpportunityFieldId; field: WorkingField }) {
  const latest = field.history.at(-1);
  if (!latest?.after.decision) return null;
  const before = projectOpportunityRow(id, "", latest.before.current);
  const decision = latest.after.decision;
  const prior = latest.before.decision?.kind === "no_website" ? "No website" : before.value;
  // A quiet relevant note, not a timestamped audit trail on every edited row.
  if (!prior && !decision.alternativeId && decision.kind !== "undo") return null;
  const action = decision.kind === "reject" ? "Kept by" : decision.kind === "undo" ? "Restored by" : "Changed by";
  return <p className="mt-1 text-[12px] leading-snug text-[#98A2AE]">{prior && decision.kind !== "reject" ? `Previously ${prior} · ` : ""}{action} {decision.actor.name}.</p>;
}

function FieldSupport({ field }: { field: WorkingField }) {
  const proposal = field.alternatives.find(a => JSON.stringify(a.field) === JSON.stringify(field.current));
  return proposal ? <p className="mt-1 break-words">{evidenceLabel(proposal.context)}</p> : null;
}
function Alternatives({ row, field }: { row: OpportunityReferenceRow; field: WorkingField }) {
  return <div className="mt-2 space-y-3 text-[12px] text-[#8994A1]">{field.alternatives.filter(a => JSON.stringify(a.field) !== JSON.stringify(field.current)).map(alternative => {
    const proposed = projectOpportunityRow(row.id, row.label, alternative.field);
    return <div key={alternative.id}>{proposed.value !== row.value ? <p className="text-[13px] text-[#25313E]">{proposed.value || "Unset"} · {proposed.provenance.label}</p> : null}<p>{evidenceLabel(alternative.context)}</p><p>{proposed.evidence.join(" · ")}</p></div>;
  })}</div>;
}

export function OpportunityWorkingDetails({ context, initialState, initialRevision, editable: initiallyEditable, saveAction, application, createApplication, checkApplication, notes, correlation, enrichment, readPresentation }: {
  readPresentation?: () => Promise<OpportunityPresentation | null>;
  context: WorkingContext; initialState: OpportunityWorkingState; initialRevision: number; editable: boolean; startedNote: string;
  saveAction: (input: FieldRequest) => Promise<OpportunityMutationResult>;
  application: LinkedOpportunityApplication | null;
  createApplication: (expectedWorkingRevision: number) => Promise<MaterializationResult>;
  checkApplication: () => Promise<MaterializationResult>;
  notes?: { href: string; count: number };
  correlation?: BusinessCorrelation | null;
  enrichment?: { initial: EnrichmentView };
}) {
  const router = useRouter();
  const [state, setState] = useState(initialState), [revision, setRevision] = useState(initialRevision);
  const [locallyEditable, setEditable] = useState(initiallyEditable);
  const [materialized, setMaterialized] = useState(Boolean(application));
  const [routeEvidence, setRouteEvidence] = useState({ enrichment: enrichment?.initial });
  // A late successful field response cannot reopen a completed handoff.
  const editable = initiallyEditable && locallyEditable && !materialized && !application;
  const checkedEnrichment = routeEvidence.enrichment;
  const [refreshed, setRefreshed] = useState<OpportunityPresentation | null>(null);
  const enrichmentView = refreshed?.enrichment ?? checkedEnrichment;
  const linkedApplication = application ?? refreshed?.application ?? null;
  const [research, setResearch] = useState(context.research ?? unavailableResearch);
  const [editing, setEditing] = useState<OpportunityFieldId | null>(null);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<{ fieldId: OpportunityFieldId; message: string; kind: string } | null>(null);
  const [receipt, setReceipt] = useState<{ fieldId: OpportunityFieldId; operationId: string; revision: number; at: string } | null>(null);
  const editingTrigger = useRef<HTMLElement | null>(null);
  const inFlight = useRef(false), uncertain = useRef<FieldRequest | null>(null);
  const liveAuthority = useRef({ revision, editable, editing, settled: research.settled });
  liveAuthority.current = { revision, editable, editing, settled: research.settled };
  const reading = useRef(false);
  // Revalidation replaces authority, not the user's reference/navigation state.
  // Defer route reconciliation until the save receipt has settled, and never
  // replace newer local/return-read authority with an older route payload.
  useEffect(() => {
    if (inFlight.current || initialRevision < liveAuthority.current.revision || (liveAuthority.current.settled && !context.research?.settled)) return;
    setState(initialState); setRevision(initialRevision);
    setResearch(context.research ?? unavailableResearch);
    setRouteEvidence({ enrichment: enrichment?.initial });
    setRefreshed(null);
    if (!initiallyEditable || application) {
      setEditable(false); setEditing(null); setReceipt(null);
      if (application) setMaterialized(true);
    }
  }, [initialState, initialRevision, initiallyEditable, application, enrichment?.initial, busy, context.research]);
  async function refreshPresentation() {
    if (!readPresentation || reading.current || inFlight.current || !editable) return;
    const before = liveAuthority.current;
    reading.current = true;
    try {
      const next = await readPresentation();
      const live = liveAuthority.current;
      if (!next || inFlight.current || !live.editable || live.editing !== before.editing || live.revision !== before.revision || next.revision < live.revision || (live.settled && !next.research?.settled)) return;
      setRefreshed(next); setState(next.state); setRevision(next.revision);
      setResearch(next.research ?? unavailableResearch);
      if (next.application) { setMaterialized(true); setEditable(false); setEditing(null); setReceipt(null); }
    } catch { /* Retain the last supported view; no retry or producer work. */ }
    finally { reading.current = false; }
  }
  useEffect(() => {
    if (!receipt) return;
    const timeout = setTimeout(() => setReceipt(null), Math.max(0, OPPORTUNITY_RECEIPT_MS - (Date.now() - Date.parse(receipt.at))));
    return () => clearTimeout(timeout);
  }, [receipt]);
  const fields = effectiveOpportunityFields(context, state);
  const reference = workingOpportunityReference(context, state);
  const name = correlatedOpportunityName(reference.Business.find((row) => row.id === "business_legal_name")?.value, !!state.fields.business_legal_name, correlation);
  // Locality is a display projection, never a new canonical address. Do not
  // resurrect candidate context after a deliberate location edit or clear.
  const locality = ["business_city", "business_state"].map((id) => reference.Business.find((row) => row.id === id)?.value).filter(Boolean).join(", ");
  const hasWorkingLocation = (["business_address", "business_city", "business_state", "business_zip"] as const).some((id) => !!state.fields[id]?.decision || fields[id]?.value != null);
  const displayLocality = locality || (!hasWorkingLocation ? [correlation?.selectedCandidate.city, correlation?.selectedCandidate.state].filter(Boolean).join(", ") : "");
  const blocked = busy || !editable || failure?.kind === "conflict" || failure?.kind === "denied" || !!uncertain.current;

  async function change(intent: Intent) {
    if (inFlight.current || !editable || immutableOpportunityField(intent.fieldId) || failure?.kind === "conflict" || failure?.kind === "denied") return;
    const request: FieldRequest = uncertain.current ?? { ...intent, expectedRevision: revision, operationId: crypto.randomUUID() };
    inFlight.current = true; setBusy(true); setFailure(null);
    let result: OpportunityMutationResult;
    try { result = await saveAction(request); } catch { result = { ok: false, error: "unconfirmed", message: "Couldn’t confirm this change. Try again to check the same save." }; }
    inFlight.current = false; setBusy(false);
    if (!result.ok) {
      uncertain.current = result.error === "unconfirmed" ? request : null;
      setFailure({ fieldId: request.fieldId, message: result.message, kind: result.error });
      return;
    }
    uncertain.current = null;
    // A route/return read can advance while a response is on its way back.
    // The receipt may close the editor, but must not roll authority backward.
    if (result.revision < liveAuthority.current.revision) {
      setEditing(null); setReceipt(null);
      if (!result.editable) setEditable(false);
      return;
    }
    setRefreshed(null);
    setState(result.state); setRevision(result.revision); setEditable(result.editable); setEditing(null);
    const saved = result.state.fields[request.fieldId]?.history.at(-1);
    if (request.fieldId !== "business_website" && request.kind !== "undo" && result.changed && result.editable && saved?.request.operationId === request.operationId && saved.revision === result.revision && saved.after.decision) setReceipt({ fieldId: request.fieldId, operationId: request.operationId, revision: result.revision, at: saved.after.decision.at });
    else setReceipt(null);
  }
  function startEditing(row: OpportunityReferenceRow) {
    editingTrigger.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setDraft(fields[row.id]?.value == null ? "" : String(fields[row.id]!.value));
    setEditing(row.id); setFailure(null);
  }
  function editor(row: OpportunityReferenceRow, presentation: "row" | "ticket" = "row") {
    if (row.id === "business_website") return <WebsiteEditor presentation={presentation} allowClear={presentation === "row"} current={row.value} value={draft} onChange={setDraft}
      onSave={() => void change({ fieldId: row.id, kind: "edit", value: draft })} onCancel={() => { setEditing(null); setFailure(null); requestAnimationFrame(() => { const trigger = editingTrigger.current; if (trigger?.isConnected) trigger.focus(); else document.querySelector<HTMLButtonElement>(`[data-website-edit="${trigger?.getAttribute("data-website-edit")}"]`)?.focus(); }); }}
      onNone={() => void change({ fieldId: row.id, kind: "no_website" })} busy={busy} locked={!!uncertain.current || failure?.kind === "conflict" || failure?.kind === "denied"} error={failure?.message} />;
    return <OpportunityFieldEditor presentation={presentation} key={row.id} id={row.id} label={row.label} value={draft} onDraftChange={setDraft} busy={busy} locked={!!uncertain.current || failure?.kind === "conflict" || failure?.kind === "denied"} error={failure?.fieldId === row.id ? failure.message : undefined} onSave={(value) => void change({ fieldId: row.id, kind: "edit", value })} onCancel={() => { setEditing(null); setFailure(null); }} />;
  }
  function renderRow(row: OpportunityReferenceRow, ownerKey?: string) {
    const field = currentWorkingField(context, state, row.id);
    if (row.id === "legal_address_same_as_business" && editable) return <div className="border-b border-[#F1F5F8] py-3" data-field-id={row.id}>
      <label className="flex items-center gap-2 text-[13px] text-[#25313E]">
        <input type="checkbox" disabled={blocked || field.current.addressSource !== "legal" && field.current.value === true} checked={field.current.addressSource === "legal" && field.current.value === true}
          onChange={event => void change({ fieldId: row.id, kind: "edit", value: String(event.target.checked) })} />
        Business address is the same as legal address
      </label>
      <p className="mt-1 text-[12px] text-[#8994A1]">{row.provenance.label}</p>
      {field.current.addressSource !== "legal" && field.current.value === true ? <p className="mt-1 text-[12px] text-[#8994A1]">Existing choice: Legal Address inherits Business Address. <button disabled={blocked} className="text-[#0F766E] underline" onClick={() => void change({ fieldId: row.id, kind: "edit", value: "false" })}>Use separate addresses</button> before choosing Legal Address as the source.</p> : null}
      {failure?.fieldId === row.id ? <p role="alert" className="mt-1 text-[12px] text-[#B4472E]">{failure.message}</p> : null}
      <FieldHistory id={row.id} field={field} />
    </div>;
    const mirrored = !!row.relationship;
    const displayRow = row.id === "business_website" && field.decision?.kind === "no_website" ? { ...row, value: "No website", provenance: { class: "internal" as const, label: field.decision?.actor.name ?? "No website established" } } : row;
    return <OpportunityValueRow row={displayRow} editor={editing === row.id ? editor(row) : undefined} controls={editable && !immutableOpportunityField(row.id) && !mirrored && (!ownerKey || ownerKey === "primary") ? <button disabled={blocked} data-website-edit={row.id === "business_website" ? "level2" : undefined} aria-label={`Edit ${row.label}`} className={`shrink-0 rounded-sm text-left text-[12px] font-medium text-[#0F766E] hover:text-[#0B5E59] focus-visible:outline-[#0F766E] disabled:opacity-40 ${styles.edit}`} onClick={() => startEditing(row)}>Edit</button> : undefined} evidence={<>
      <FieldSupport field={field} />
      <Alternatives row={row} field={field} /></>} history={<>
      <FieldHistory id={row.id} field={field} />
    </>} />;
  }
  const websiteRow = reference.Business.find((row) => row.id === "business_website")!;
  const websiteField = currentWorkingField(context, state, "business_website");
  const websiteKnown = !!websiteRow.value || websiteField.decision?.kind === "no_website";
  const websiteUrl = normalizeWebsite(websiteRow.value)?.url;
  const websiteContent = websiteUrl ? <a href={websiteUrl} target="_blank" rel="noopener noreferrer" className="inline-block w-fit break-all text-[15px] leading-snug text-[#25313E] underline decoration-[#C9D3DC] underline-offset-[3px] transition-colors hover:text-[#0F766E] hover:decoration-[#0F766E]">{websiteRow.value}</a> : null;
  const websiteSources = websiteField.history.length ? ["Working value", ...websiteRow.evidence] : websiteRow.evidence;
  const learnedFacts = learnedOpportunityFacts({ enrichment: enrichmentView, business: reference.Business });
  const journey = researchPresentation(research);
  const [reviewed, setReviewed] = useState(false);
  // Only this open page may retain progression during ordinary corrections. The
  // durable Business publication receipt owns readiness across visits.
  const ready = materialized || reviewed || journey.ready;
  const [showResearch, setShowResearch] = useState(!ready);
  const lastResearch = useRef(journey);
  if (!ready) lastResearch.current = journey;
  useEffect(() => {
    if (!ready) setShowResearch(true);
    else if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) setShowResearch(false);
  }, [ready]);
  // Observe persisted state only. This cadence never decides readiness or runs
  // a producer. Existing revision checks protect accepted editor/save authority.
  const refresh = useRef(refreshPresentation);
  refresh.current = refreshPresentation;
  useEffect(() => {
    if (!readPresentation || !editable || ready) return;
    const observe = () => { if (document.visibilityState === "visible") void refresh.current(); };
    const interval = window.setInterval(observe, 3000);
    window.addEventListener("focus", observe);
    return () => { window.clearInterval(interval); window.removeEventListener("focus", observe); };
  }, [readPresentation, editable, ready]);
  const receiptField = receipt ? currentWorkingField(context, state, receipt.fieldId) : null;
  const receiptRow = receipt ? [...reference.Business, ...reference.Processing, ...reference.Owners.flatMap((owner) => owner.rows)].find((row) => row.id === receipt.fieldId) : null;
  const receiptText = receiptRow && receiptField ? receiptField.decision?.kind === "reject" ? `Kept ${receiptRow.value || "the current value"}.` : receiptField.decision?.kind === "no_website" ? "No website recorded." : receiptRow.value ? `${receiptRow.label} updated to ${receiptRow.value}.` : `${receiptRow.label} cleared.` : "";
  const savedNotice = receipt ? <div role="status" className="flex flex-wrap items-baseline gap-x-3 gap-y-1 border-b border-[#EDF1F5] py-4 text-[13px] text-[#6B7684]">
    <p>{receiptText}</p><button className={actionStyle} disabled={blocked || receipt.revision !== revision} onClick={() => void change({ fieldId: receipt.fieldId, kind: "undo", undoOperationId: receipt.operationId })}>Undo</button>
  </div> : null;
  const failureNotice = failure && (editing !== failure.fieldId || failure.kind === "conflict" || failure.kind === "denied") ? <div role="alert" className="py-3 text-[13px] text-[#B4472E]">{failure.message}{failure.kind === "unconfirmed" && uncertain.current ? <button className={`${actionStyle} ml-3`} disabled={busy} onClick={() => void change(uncertain.current!)}>Try again</button> : null}{failure.kind === "conflict" || failure.kind === "denied" ? <button className={`${actionStyle} ml-3`} onClick={() => window.location.reload()}>Reload Opportunity</button> : null}</div> : null;
  const notice = <>{savedNotice}{failureNotice}</>;
  const applicationAction = useOpportunityApplicationAction({ initialApplication: linkedApplication, create: () => createApplication(revision), check: checkApplication,
    blocked: !ready || busy || !!uncertain.current || editing !== null,
    onLinked: () => { setMaterialized(true); setEditable(false); setEditing(null); setReceipt(null); }, onOpen: href => router.push(href) });
  return <OpportunityDetails reference={reference} name={name} renderRow={renderRow} notice={notice} notes={notes}
    locality={!ready ? websiteRow.value : displayLocality}
    resolved={ready && !showResearch} historical={materialized} reviewed={reviewed} onReview={() => setReviewed(true)}
    onReturn={() => void refreshPresentation()}
    action={applicationAction.action} actionNotice={applicationAction.notice}>
    {failureNotice}
    {showResearch ? <ActiveResearch businessName={name} {...lastResearch.current} leaving={ready} onLeft={() => setShowResearch(false)} /> : <>
      {journey.acknowledgement ? <p className="mt-6 text-[13px] leading-relaxed text-[#7A8794]">{journey.acknowledgement}</p> : null}
      <div aria-label="Opportunity characterization" className="mt-7">
        <div className="space-y-[13px]">{learnedFacts.map((fact,index) => <p key={fact.id} className={index === 0 && fact.id.startsWith("registration:") ? "text-pretty text-[17.5px] leading-snug text-[#16212E]" : "text-pretty text-[15px] leading-snug text-[#25313E]"}>{fact.value}</p>)}{websiteKnown ? websiteContent : null}</div>
        {learnedFacts.length || websiteKnown ? <p className="mt-5 text-[12px] leading-relaxed text-[#8994A1]">From {[...new Set([...learnedFacts.map(f => evidenceLabel(f.source)), ...websiteSources.map(evidenceLabel)])].join(", ")}.{websiteField.decision?.kind === "no_website" ? " No website recorded." : ""}</p> : null}
      </div>
    </>}
  </OpportunityDetails>;
}
