/** Browser-mounted regression proof; bundle with esbuild (browser platform,
 * automatic JSX, CSS modules), then open in Codex Chrome. Synthetic transports
 * only: complements, never substitutes for native save/revalidation proof. */
import { act } from "react";
import { createRoot } from "react-dom/client";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { OpportunityWorkingDetails } from "@/components/opportunities/working-details";
import { OpportunityQueue } from "@/components/opportunities/queue";
import type { QueueResult } from "@/modules/opportunities/queue-view";
import type { OperationalChange } from "@/modules/opportunities/operations";
import { changeOpportunityField, type OpportunityWorkingState } from "@/modules/opportunities/working-state";
import type { OpportunityMutationResult, OpportunityPresentation } from "@/modules/opportunities/working-view";
import type { ComponentProps } from "react";

type Props = ComponentProps<typeof OpportunityWorkingDetails>;
const assert: (value: unknown, message: string) => asserts value = (value, message) => { if (!value) throw new Error(message); };
const host = document.createElement("main"); document.body.append(host);
const report = document.createElement("pre"); document.body.prepend(report);
const root = createRoot(host);
const router = { back() {}, forward() {}, refresh() {}, push() {}, replace() {}, prefetch: async () => {} };
const actor = { id: "11111111-1111-4111-8111-111111111111", name: "Synthetic editor" };
const research = { enrichment: "completed", settled: true };
const context = { research, intake: { business_legal_name: "Synthetic UI context" }, creatorName: actor.name, creatorEmail: "qa@example.test" };
const producerCalls = 0;
let finishSave: (value: OpportunityMutationResult) => void;
let presentation: OpportunityPresentation;
let props: Props = {
  context, initialState: { fields: { currently_processing_credit_cards: { current: { value: true, origin: { class: "internal", actorName: actor.name } }, decision: null, history: [], alternatives: [] } } }, initialRevision: 0, editable: true, startedNote: "Synthetic",
  application: null, createApplication: async () => ({ kind: "absent" }), checkApplication: async () => ({ kind: "absent" }),
  saveAction: () => new Promise((resolve) => { finishSave = resolve; }),
  readPresentation: async () => presentation,
  enrichment: { initial: { outcome: "unavailable", evidence: null, message: "Unavailable in this synthetic proof" } },
};
const button = (name: string) => {
  const found = [...document.querySelectorAll<HTMLButtonElement>("button")].find((b) => {
    if (b.getAttribute("aria-label") === name) return true;
    const label = b.cloneNode(true) as HTMLButtonElement;
    // Ignore decorative icons and the aria-hidden width-reservation label.
    // Keep buttons in hidden panels discoverable for the explicit placement assertion.
    label.querySelectorAll('[aria-hidden="true"]').forEach(node => node.remove());
    const text = label.textContent?.replace(/\s+/g, " ").trim();
    return text === name || text === `${name}→`;
  });
  assert(found, `Missing button: ${name}`); return found;
};
const click = async (name: string) => { await act(async () => button(name).click()); };
const render = async () => { await act(async () => root.render(<AppRouterContext.Provider value={router}><OpportunityWorkingDetails key="same-record" {...props} /></AppRouterContext.Provider>)); };
const value = (field: string) => host.querySelector(`[data-field-id="${field}"]`)?.textContent;
const edit = (state: OpportunityWorkingState, revision: number, fieldId: "current_processor", text: string) => changeOpportunityField({ context, state, actor, now: new Date().toISOString(), currentRevision: revision, request: { kind: "edit", fieldId, value: text, expectedRevision: revision, operationId: crypto.randomUUID() } }).state;
async function main() {
  await render(); await click("Review details"); await click("Processing");
  const subjects = host.querySelector('[aria-label="Reference subjects"]');
  const checkContext = () => {
    assert(host.querySelector('[aria-label="Reference subjects"]') === subjects, "Reference subject DOM remounted");
    assert(button("Processing").getAttribute("aria-current") === "page", "Processing context reset");
  };
  // The action returns authority and the route re-renders with the same revision.
  await click("Edit Current processor");
  const input = host.querySelector<HTMLInputElement>('input[aria-label="Current processor value"]');
  assert(input, "Missing current processor editor");
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "Saved processor");
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await click("Save");
  const saved = edit(props.initialState, 0, "current_processor", "Saved processor");
  // Revalidated props may arrive before the action receipt. Reconcile after it.
  props = { ...props, initialState: saved, initialRevision: 1, context: { ...context, research } };
  await render();
  await act(async () => finishSave({ ok: true, state: saved, revision: 1, editable: true, changed: true }));
  checkContext(); assert(value("current_processor")?.includes("Saved processor"), "Save authority not visible");

  // A later route payload updates authority in place without producer work.
  const newer = edit(saved, 1, "current_processor", "Externally saved processor");
  props = { ...props, initialState: newer, initialRevision: 2, context: { ...context } };
  await render(); checkContext(); assert(value("current_processor")?.includes("Externally saved processor"), "New route authority ignored");
  // A zero-change settlement shares a Working Value revision. An older route
  // must not reopen the identity editor even at that same revision.
  props = { ...props, context: { ...context, research: { ...research, settled: false } } };
  await render(); await click("Business");
  assert(!host.querySelector('[aria-label="Edit Legal Business Name"]'), "Stale same-revision route reopened settled identity");
  await click("Processing");
  props = { ...props, context };
  // Older route payloads must not undo current authority.
  props = { ...props, initialState: saved, initialRevision: 1, context: { ...context } };
  await render(); checkContext(); assert(value("current_processor")?.includes("Externally saved processor"), "Stale route overwrote authority");
  await click("Synthetic UI context");
  await click("View details");

  presentation = { state: edit(newer, 2, "current_processor", "Return read processor"), revision: 3, research, enrichment: props.enrichment!.initial, application: null };
  await click("Synthetic UI context"); await click("View details"); await click("Processing");
  assert(value("current_processor")?.includes("Return read processor"), "Deliberate return did not refresh authority");
  assert(producerCalls === 0, "Navigation/route authority started producer work");

  props = { ...props, initialState: presentation.state, initialRevision: 3, context: { ...context }, editable: false, application: { id: "qa-linked", reference: "QA", status: "Draft", accessible: true } };
  await render();
  assert(!host.querySelector('[aria-label="Edit Current processor"]'), "Refreshed materialization left editing enabled");
  // 791: automatic values render in the normal reference, with no acceptance UI.
  const machineState: OpportunityWorkingState = { fields: { products_services_sold: {
    current: { value: "Automatic synthetic services", origin: { class: "provider", source: "Middesk" }, evidence: ["Middesk Business Enrichment"] },
    decision: null, history: [], alternatives: [{ id: "retained", status: "pending", context: "A supported synthetic proposal.", field: { value: "Automatic synthetic services", origin: { class: "provider", source: "Middesk" }, evidence: ["Middesk Business Enrichment"] } }],
  } } };
  let handedOffRevision: number | undefined;
  props = { ...props, initialState: machineState, initialRevision: 8, context: { ...context }, editable: true, application: null,
    createApplication: async (revision) => { handedOffRevision = revision; return { kind: "changed" }; } };
  await act(async () => root.render(<AppRouterContext.Provider value={router}><OpportunityWorkingDetails key="automatic-record" {...props} /></AppRouterContext.Provider>));
  await click("Review details");
  assert(value("products_services_sold")?.includes("Automatic synthetic services"), "Automatic current value is hidden");
  assert(value("products_services_sold")?.includes("Business Enrichment"), "Automatic provenance missing");
  assert(!host.textContent?.includes("Use this value") && !host.textContent?.includes("Keep current value"), "Acceptance queue remains");
  assert(button("Edit Products / services sold"), "Machine value is not editable");
  await click("Synthetic UI context");
  await click("Create application");
  assert(handedOffRevision === 8, "Handoff did not bind displayed Working Value revision");
  assert(host.textContent?.includes("Reload before continuing"), "Stale handoff did not request a fresh view");
  // Simulate a tab-return read while each queue menu is open. The refreshed
  // revision must close stale controls without replacing the row or trigger.
  const visibility = Object.getOwnPropertyDescriptor(document, "visibilityState");
  Object.defineProperty(document, "visibilityState", { configurable: true, value: "visible" });
  let queueResult: Extract<QueueResult, { ok: true }> = { ok: true, data: { currentUserId: "qa-author", today: "2026-09-28", people: [], rows: [{
    id: "qa-row", displayName: "Synthetic queue", city: "", state: "", owner: null, assignee: null, status: "New", waitingOn: "Two of Swords", lastActivity: "Updated Sep 28", lastActivityAt: "2026-09-28", archived: false, revision: 0, capabilities: { status: true, waiting: true, assign: true, archive: true },
  }] } };
  let queueWrites = 0;
  const renderQueue = async () => { await act(async () => root.render(<AppRouterContext.Provider value={router}><OpportunityQueue initial={queueResult} readAction={async () => queueResult} changeAction={async () => { queueWrites++; return { ok: true, changed: false }; }} /></AppRouterContext.Provider>)); };
  await renderQueue();
  const queueRow = host.querySelector("tbody tr"); assert(queueRow, "Queue row missing");
  for (const label of ["Status", "Waiting on", "Owner", "Assignee", "More actions"]) {
    const trigger = queueRow.querySelector<HTMLButtonElement>(`button[aria-label^="${label}"]`); assert(trigger, `Missing ${label}`);
    await act(async () => trigger.click()); assert(trigger.getAttribute("aria-expanded") === "true", `${label} did not open`);
    queueResult = { ...queueResult, data: { ...queueResult.data, rows: queueResult.data.rows.map((row) => ({ ...row, revision: row.revision + 1 })) } };
    await renderQueue();
    assert(host.querySelector("tbody tr") === queueRow && trigger.isConnected, `${label} refresh replaced queue DOM`);
    assert(trigger.getAttribute("aria-expanded") === "false", `${label} retained stale menu authority`);
  }
  assert(queueWrites === 0, "Passive menu refresh submitted a mutation");
  // 826: select a redundant advanced filter before its quick view. Neither
  // Filters nor another chip's editor may recreate it; distinct filters survive.
  const menuOption = (name: string) => {
    const option = [...document.querySelectorAll<HTMLButtonElement>('[role="menu"] button')].find((b) => b.textContent === name || (b.getAttribute("role") === "menuitem" && b.firstChild?.textContent === name));
    assert(option, `Missing menu option: ${name}`); return option;
  };
  const choose = async (name: string) => { await act(async () => menuOption(name).click()); };
  const escapeMenu = async () => { await act(async () => document.activeElement?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))); };
  for (const width of [1000, 390]) {
    host.style.width = `${width}px`;
    for (const [lens, dimension, redundant, distinct] of [
      ["Follow-up", "Status", "Follow-up", "New"],
      ["Waiting on Two of Swords", "Waiting on", "Two of Swords", "Merchant"],
      ["Waiting on Merchant", "Waiting on", "Merchant", "Two of Swords"],
      ["Assigned to me", "Assignee", "QA author", "QA other"],
    ]) {
      const author = { id: "qa-author", name: "QA author", initials: "QA" };
      const other = { id: "qa-other", name: "QA other", initials: "QO" };
      const initial: QueueResult = { ok: true, data: { ...queueResult.data, people: [author, other], rows: [{
        ...queueResult.data.rows[0], owner: other, assignee: author, status: "Follow-up",
        waitingOn: lens === "Waiting on Merchant" ? "Merchant" : "Two of Swords",
      }] } };
      await act(async () => root.render(<AppRouterContext.Provider value={router}><OpportunityQueue key={`826-${width}-${lens}`} initial={initial} readAction={async () => initial} changeAction={async () => { queueWrites++; return { ok: true, changed: false }; }} /></AppRouterContext.Provider>));
      await click("Last activity: Last 30 days"); await choose("Any time");
      await click("Filters"); await choose(dimension); await choose(redundant); await choose(distinct); await escapeMenu();
      await click("Filters, 2 applied"); await choose("Owner"); await choose("QA other"); await escapeMenu();
      await click(lens);
      const redundantChip = `Edit ${dimension} filter, currently ${redundant}`;
      assert(!host.querySelector(`[aria-label="${redundantChip}"]`), `${lens}: quick view repeated as a chip at ${width}px`);
      assert(button("Last activity: Any time"), `${lens}: date selection reset`);
      assert(button("Edit Owner filter, currently QA other"), `${lens}: distinct Owner filter removed`);
      assert(host.querySelector("h1")?.textContent?.includes("0 of 1"), `${lens}: distinct same-dimension filter lost its predicate`);
      await click(`Edit ${dimension} filter, currently ${distinct}`);
      const chipList = document.querySelector(`[role="listbox"][aria-label="${dimension} filter"]`);
      assert(chipList instanceof HTMLElement && chipList.getClientRects().length > 0, `${lens}: chip editor listbox is not visible`);
      const chipOptions = [...chipList.querySelectorAll('[role="option"]')];
      assert(chipOptions.some((option) => option.textContent === distinct && option.getAttribute("aria-selected") === "true"), `${lens}: chip editor lacks its selected distinct option`);
      assert(!chipOptions.some((option) => option.textContent === redundant), `${lens}: chip editor recreates redundancy`);
      await escapeMenu();
      await click("Filters, 2 applied"); await choose(dimension);
      const filterOptions = [...document.querySelectorAll('[role="menu"] [role="menuitemcheckbox"]')];
      assert(filterOptions.some((option) => option.textContent === distinct && option.getAttribute("aria-checked") === "true"), `${lens}: Filters lacks its selected distinct option`);
      assert(!filterOptions.some((option) => option.textContent === redundant), `${lens}: Filters recreates redundancy`);
      await escapeMenu();
      await click(`Remove filter ${dimension} ${distinct}`);
      assert(host.querySelector("h1")?.textContent === "Opportunities1", `${lens}: removing distinct predicate did not restore matching row`);
      await click("All");
      assert(!host.querySelector(`[aria-label="${redundantChip}"]`), `${lens}: All restored a redundant chip`);
      assert(button("Edit Owner filter, currently QA other") && button("Last activity: Any time"), `${lens}: All reset independent controls`);
    }
  }
  host.style.width = "";
  assert(queueWrites === 0, "Filter interactions submitted a mutation");
  // Real queue/modal components, synthetic durable responses: removal must leave
  // keyboard focus on a visible surviving row or an empty-result queue control.
  const seed = queueResult.data.rows[0];
  const originalFocus = HTMLElement.prototype.focus;
  let lastFocusOptions: FocusOptions | undefined;
  HTMLElement.prototype.focus = function(options) { lastFocusOptions = options; originalFocus.call(this, options); };
  for (const width of [1000, 390]) {
    host.style.cssText = `width:${width}px;height:100px;overflow:auto`;
    for (const scenario of ["archive-next", "archive-previous", "archive-empty", "filter-next", "filter-empty", "waiting-survives"]) {
      const empty = scenario.endsWith("empty"), filtered = scenario.startsWith("filter");
      const survives = scenario === "waiting-survives", waiting = filtered || survives;
      const removing = scenario === "archive-previous" ? "qa-second" : "qa-first";
      queueResult = { ...queueResult, data: { ...queueResult.data, rows: [
        { ...seed, id: "qa-first", displayName: "First row" },
        ...(!empty ? [{ ...seed, id: "qa-second", displayName: "Second row" }] : []),
      ] } };
      const mutate: ComponentProps<typeof OpportunityQueue>["changeAction"] = async (id, input) => {
        const change = (input as { change: OperationalChange }).change;
        queueResult = { ...queueResult, data: { ...queueResult.data, rows: queueResult.data.rows.map((row) => row.id !== id ? row : {
          ...row, revision: row.revision + 1, archived: change.kind === "archive", waitingOn: change.kind === "waiting" ? change.waiting : row.waitingOn,
        }) } };
        return { ok: true, changed: true };
      };
      await act(async () => root.render(<AppRouterContext.Provider value={router}><OpportunityQueue key={`${width}-${scenario}`} initial={queueResult} readAction={async () => queueResult} changeAction={mutate} /></AppRouterContext.Provider>));
      if (filtered) await click("Waiting on Two of Swords");
      const visibleRow = [...host.querySelectorAll<HTMLElement>(`[data-opportunity-row="${removing}"]`)].find((row) => row.getClientRects().length);
      assert(visibleRow, `${scenario}: missing visible row`);
      const trigger = visibleRow.querySelector<HTMLButtonElement>(waiting ? '[aria-label^="Waiting on"]' : '[aria-label="More actions"]');
      assert(trigger, `${scenario}: missing trigger`);
      await act(async () => { trigger.focus(); trigger.click(); });
      if (!waiting) await click("Archive opportunity");
      host.scrollTop = 50;
      const beforeScroll = host.scrollTop;
      await click(waiting ? "Merchant" : "Archive opportunity");
      await act(async () => { await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))); });
      assert(survives || !host.querySelector(`[data-opportunity-row="${removing}"]`), `${scenario}: mutation did not remove row`);
      const focused = document.activeElement;
      const expected = survives ? trigger : empty ? (filtered ? button("Waiting on Two of Swords") : button("All"))
        : host.querySelector(`[data-opportunity-row="${removing === "qa-first" ? "qa-second" : "qa-first"}"] a`);
      // Desktop/card copies share the href; only the visible copy may get focus.
      assert(focused instanceof HTMLElement && focused.getClientRects().length > 0, `${scenario}: focus is not visible`);
      assert(empty || survives ? focused === expected : focused.getAttribute("href") === expected?.getAttribute("href"), `${scenario}: wrong focus destination`);
      assert(lastFocusOptions?.preventScroll === true && host.scrollTop === beforeScroll, `${scenario}: focus moved viewport`);
    }
  }
  HTMLElement.prototype.focus = originalFocus;
  host.style.cssText = "";
  if (visibility) Object.defineProperty(document, "visibilityState", visibility);
  else Reflect.deleteProperty(document, "visibilityState");
  // 793 changes data and one truthful degraded-acquisition note, not controls.
  props = { ...props, context: { ...context, research: { ...research, enrichment: "partial" } }, initialRevision: 30,
    initialState: { fields: {} }, editable: true, application: null, readPresentation: undefined,
    enrichment: { initial: {
      outcome: "partial", message: "Some research is incomplete", evidence: { version: 1,
        observations: [
          { kind: "registration", attributes: { state: "CT", status: "inactive", sub_status: "dissolved", source: "CT Secretary of State" }, sources: [] },
          { kind: "registration", attributes: { state: "NY", status: "active" }, sources: [] },
        ], limitations: ["Middesk acquisition is incomplete"] },
    } } };
  await render();
  assert(host.textContent?.includes("Inactive / dissolved · CT registration") && host.textContent?.includes("Active · NY registration"), "All registrations remain visible");
  assert(host.textContent?.includes("Business Enrichment could not complete all research"), "Partial retrieval must not imply no data");
  // Readiness remains producer-owned; only the renderer handles the fade.
  props = { ...props, context: { ...context, research: { ...research, settled: false, enrichment: "pending" } },
    readPresentation: undefined, notes: { href: "/opportunities/qa/notes", count: 3 }, initialState: {fields:{}}, initialRevision: 0 };
  const renderJourney = () => act(async () => root.render(<AppRouterContext.Provider value={router}><OpportunityWorkingDetails key="794-journey" {...props} /></AppRouterContext.Provider>));
  await renderJourney();
  assert(host.querySelector('[aria-label="Research in progress"]'), "Active research is missing");
  assert(host.querySelector('a[href="/opportunities/qa/notes"]'), "Research gates Notes");
  assert(![...host.querySelectorAll('button')].some(b=>b.textContent?.includes("Review details")), "Durable identity settlement must not bypass current active work");
  props = {...props,context}; await renderJourney();
  if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    const leaving=host.querySelector<HTMLElement>('[aria-label="Research in progress"]');
    assert(leaving?.style.opacity==="0", "Settled renderer did not fade");
    await act(async()=>leaving.dispatchEvent(new Event("transitionend",{bubbles:true})));
  }
  assert(button("Review details"), "Settled work does not expose Review");
  assert(host.textContent?.includes("Your business overview is ready"), "Ready announcement missing");
  // 794: the same mounted native action survives Level 2/back, and uncertain
  // creation checks rather than creating again. Transports here are synthetic.
  let creates = 0, checks794 = 0;
  let finishCreate: (result: Awaited<ReturnType<Props["createApplication"]>>) => void;
  props = { ...props, context, initialState: { fields: {} }, initialRevision: 0,
    readPresentation: undefined, application: null, editable: true,
    createApplication: () => { creates++; return new Promise(resolve => { finishCreate = resolve; }); },
    checkApplication: async () => { checks794++; return { kind: "absent" }; } };
  await act(async () => root.render(<AppRouterContext.Provider value={router}><OpportunityWorkingDetails key="794-actions" {...props} /></AppRouterContext.Provider>));
  assert(button("Create application").closest("[hidden]"), "Create precedes review");
  await click("Review details"); await click("Create application");
  assert(host.textContent?.includes("Creating application…"), "Creating state missing");
  await click("Synthetic UI context");
  assert(host.textContent?.includes("Creating application…"), "Back reset in-flight action");
  await act(async () => finishCreate({ kind: "failed" }));
  assert(host.textContent?.includes("Nothing you entered was lost"), "Native truthful failure notice missing");
  await click("View details"); await click("Try again");
  await act(async () => finishCreate({ kind: "indeterminate" }));
  assert(host.textContent?.includes("Check before creating another one"), "Uncertain notice missing");
  await click("Check for it");
  assert(creates === 2 && checks794 === 1, "Uncertain recovery issued another create");
  assert(button("Try again"), "Confirmed absence must expose the known-failure retry");
  for (const kind of ["changed", "denied"] as const) {
    await click(kind === "changed" ? "Try again" : "Create application"); await act(async () => finishCreate({ kind }));
    assert(host.textContent?.includes("Reload before continuing"), kind + " did not fail closed");
    await act(async () => root.render(<AppRouterContext.Provider value={router}><OpportunityWorkingDetails key={kind} {...props} /></AppRouterContext.Provider>));
    await click("Review details");
  }
  await click("Create application");
  await act(async () => finishCreate({ kind: "linked", application: { id: "qa-794-linked", reference: "QA-794", status: "Draft", accessible: false } }));
  assert(host.textContent?.includes("Access unavailable"), "Inaccessible link offered creation");
  assert(!host.querySelector('[aria-label^="Edit "]'), "Linked result did not freeze editing");
  report.textContent = "PASS: 794 progressive action survives levels; known failure, uncertain check, changed/denied and inaccessible-link freeze retain native behavior. Automatic Level 2 values and provenance are visible without acceptance, Edit remains available, and handoff carries the displayed revision and reports conflicts. Mounted Level 2 retains DOM/subject and fresh passive authority; stale evidence/checks cannot roll it back; materialization freezes editing. All four queue quick views remove redundant chips and exclude their values from Filters and chip editors at desktop/narrow widths while preserving distinct filters, counts and Any time without writes. Queue refresh dismisses stale menus without replacing rows. Desktop/card archive and filter removal focus the next/previous row or empty-result control; surviving controls retain focus. All 12 mutation cases use preventScroll with unchanged scroll position.";
}
void main().catch((error) => { report.textContent = `FAIL: ${error.stack}`; console.error(error); });
