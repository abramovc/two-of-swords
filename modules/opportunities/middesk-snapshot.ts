import "server-only";
import { acquisitionResumeSql, snapshotStages, stageHash, stageBlocked, stageComplete, invalidQueryErrors, type SnapshotProgress } from "./middesk-acquisition-progress";
import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { activationSql, middeskConnection, type MiddeskAccess } from "./activation";
import { eligibleOpportunityProducer, type OpportunityProducerAuthority } from "./producer-authority";
import type { OpportunityDb } from "./queries";
import { MIDDESK_SELECTION_REVISION, MIDDESK_SNAPSHOT_QUERY_VERSION, snapshotQuery, type BusinessConnection } from "./middesk-snapshot-query";
import { canonicalResponseColumns, type CanonicalPublication, type CanonicalResponse } from "./middesk-evidence";

type Progress = SnapshotProgress;
type Acquisition = { businessId: string | null; orderId: string | null; restComplete: boolean; progress: Progress; queryVersion: number; status: string; diagnostic: string | null };
type Binding = { businessId: string; orderId: string };
export type MiddeskSnapshot = { request: typeof fetch; proven: (binding: Binding) => Promise<void>; outcome: (diagnostic: string) => Promise<void>; finish: () => Promise<void>; publication: () => Promise<CanonicalPublication> };
const object = (v: unknown): Record<string, unknown> | null => v !== null && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : null;
const failure = () => new Error("Middesk snapshot acquisition incomplete");

/** The first provider claim and this insert are one SQL statement. No start-time
 * cutoff or Opportunity enrollment flag.
 */
export function initializeMiddeskAcquisition() {
  return sql`insert into opportunity_middesk_acquisitions
    (id, organization_id, opportunity_id, enrichment_id, account, environment, query_version)
    select id, organization_id, opportunity_id, id, account, environment, ${MIDDESK_SNAPSHOT_QUERY_VERSION} from claimed where send
    returning id`;
}

/** Server-only writer: never exported through an Opportunity read model or AI.
 * Each write rechecks grant -> parent -> execution ownership, matching native locks.
 */
export async function openMiddeskSnapshot({ authority, access, capability, checkId, db, request = fetch }: {
  authority: OpportunityProducerAuthority; access: MiddeskAccess; capability: "enrichment";
  checkId: string; db: OpportunityDb; request?: typeof fetch;
}): Promise<MiddeskSnapshot> {
  let stateUnconfirmed = false, retentionFailed = false;
  const guard = (includeComplete = false) => sql`with ${eligibleOpportunityProducer(authority, access.opportunityId)}, owned as materialized (
    select acquisition.id from opportunity_middesk_acquisitions acquisition
    join opportunity_business_enrichments execution on execution.id = acquisition.id
    join eligible on eligible.id = execution.opportunity_id and eligible.organization_id = execution.organization_id
    where acquisition.id = ${access.executionId}::uuid and execution.check_id = ${checkId}::uuid
      and execution.next_check_at > clock_timestamp()
      and acquisition.organization_id = ${access.organizationId}::uuid and acquisition.opportunity_id = eligible.id
      and acquisition.account = ${access.target.account} and acquisition.environment = ${access.target.environment}
      and execution.account = acquisition.account and execution.environment = acquisition.environment
      and ${acquisitionResumeSql(sql`acquisition`, sql`eligible`)}
      and (${includeComplete} or acquisition.status <> 'complete') and eligible.linked_application_id is null and eligible.archived_at is null
      and ${activationSql(capability, sql`eligible.organization_id`, sql`eligible.id`, !!access.reconciliation)}
    for update of execution, acquisition
  )`;
  const read = async (includeComplete = false) => (await db.execute<Acquisition>(sql`${guard(includeComplete)}
    select business_id as "businessId", order_id as "orderId", rest_complete as "restComplete", progress, query_version as "queryVersion", status, diagnostic
    from opportunity_middesk_acquisitions where id in (select id from owned)`)).rows[0];
  async function publication(): Promise<CanonicalPublication> {
    if (retentionFailed || stateUnconfirmed) throw failure();
    const acquisition = await read(true);
    if (!acquisition?.restComplete || !acquisition.businessId || !acquisition.orderId) throw failure();
    const ids = Object.values(acquisition.progress.restResponses ?? {});
    if (!ids.length) throw failure();
    const { rows } = await db.execute<CanonicalResponse>(sql`${guard(true)}
      select ${canonicalResponseColumns} from opportunity_middesk_responses response
      where response.acquisition_id in (select id from owned)
        and (response.surface = 'graphql' or response.id in (${sql.join(ids.map(id => sql`${id}::uuid`), sql`, `)}))
      order by response.received_at, response.id limit 2001`);
    if (!rows.length || rows.length > 2000 || ids.some(id => !rows.some(r => r.id === id))) throw failure();
    return { pin: { version: 1, acquisitionId: access.executionId, responseIds: rows.map(r => r.id),
      status: acquisition.status, diagnostic: acquisition.diagnostic, queryVersion: acquisition.queryVersion, progress: acquisition.progress }, responses: rows };
  }
  const initial = await read(true);
  if (!initial) throw failure();
  if (initial.status === "complete") {
    // Storage may finish even when the subsequent evidence publication fails.
    // Re-run the unchanged native decoder/projection from the sealed REST reads;
    // do not reopen the snapshot, send another POST, or acquire unretained data.
    return {
      request: async (input, init) => {
        const { endpoint } = middeskConnection(capability, access), url = new URL(String(input));
        if (init?.method !== "GET" || !String(input).startsWith(`${endpoint}/businesses/${initial.businessId}`)) throw failure();
        const responseId = initial.progress.restResponses?.[url.pathname + url.search];
        if (!responseId) throw failure();
        const { rows } = await db.execute<{ body: string }>(sql`${guard(true)}
          select response.body::text as body from opportunity_middesk_responses response
          where response.acquisition_id in (select id from owned) and response.surface = 'rest' and response.method = 'GET'
            and response.id = ${responseId}::uuid
            and response.path = ${url.pathname + url.search} and response.http_status between 200 and 299 and response.diagnostic is null
          limit 1`);
        if (!rows[0]) throw failure();
        return new Response(rows[0].body, { status: 200 });
      },
      proven: async ({ businessId, orderId }) => { if (businessId !== initial.businessId || orderId !== initial.orderId) throw failure(); },
      outcome: async () => {},
      finish: async () => {},
      publication,
    };
  }

  async function state(update: ReturnType<typeof sql>) {
    try {
      const { rows } = await db.execute(sql`${guard()} update opportunity_middesk_acquisitions set ${update}, updated_at = clock_timestamp()
        where id in (select id from owned) returning id`);
      if (!rows[0]) throw failure();
    } catch (error) {
      // Provider failures are independent; lost authority or an unknown durable
      // write outcome is not. Stop this attempt and reconcile persisted progress.
      stateUnconfirmed = true;
      throw error;
    }
  }

  let terminalProven = false, readUnconfirmed = false;
  const restResponses: Record<string, string> = {};
  async function acquire(path: string, init: RequestInit, surface: "rest" | "graphql", query: Record<string, unknown> = {}) {
    // Check current authority before every provider call, not only after capture.
    try { if (retentionFailed || stateUnconfirmed || !await read()) throw failure(); }
    catch (error) { stateUnconfirmed = true; throw error; }
    const startedAt = new Date().toISOString(), responseId = randomUUID();
    let response: Response | undefined, raw: string | null = null, diagnostic: string | null = null, bytes = 0;
    try {
      response = await request(path, init);
      const reader = response.body?.getReader();
      if (!reader) throw failure();
      const chunks: Uint8Array[] = [];
      try {
        for (;;) {
          const { value, done } = await reader.read(); if (done) break;
          bytes += value.byteLength;
          if (bytes > 512 * 1024) { diagnostic = "response_limit"; throw failure(); }
          chunks.push(value);
        }
      } finally { await reader.cancel(); }
      raw = new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks));
      // Validate syntax without using the JS-decoded value for storage: passing
      // the original JSON text to Postgres preserves large numeric values too.
      try { JSON.parse(raw); } catch { raw = null; diagnostic = "invalid_json"; }
      if (!response.ok) diagnostic = "http_error";
    } catch (error) { diagnostic ??= error instanceof Error && ["TimeoutError", "AbortError"].includes(error.name) ? "request_timeout" : "transport_unconfirmed"; }
    const url = new URL(path);
    let stored = false;
    try {
      const { rows } = await db.execute(sql`${guard()}, retained as (
      insert into opportunity_middesk_responses
        (id, acquisition_id, check_id, surface, path, method, request, body, http_status, diagnostic, started_at, byte_length)
      select ${responseId}::uuid, id, ${checkId}::uuid, ${surface}, ${url.pathname + url.search}, ${init.method ?? "GET"},
        ${JSON.stringify(query)}::jsonb, ${raw}::jsonb, ${response?.status ?? null}, ${diagnostic}, ${startedAt}::timestamptz, ${bytes}
      from owned on conflict (id) do nothing returning acquisition_id
    ) update opportunity_middesk_acquisitions set status = 'partial', diagnostic = ${diagnostic}, updated_at = clock_timestamp()
      where id in (select acquisition_id from retained) returning id`);
      stored = !!rows[0];
    } catch { /* A database exception does not establish rollback. */ }
    if (!stored) {
      retentionFailed = true;
      try { await state(sql`status = 'partial', diagnostic = 'retention_unconfirmed'`); } catch { /* stale/frozen/unavailable */ }
      // Do not hide an acknowledged external creation from the existing native
      // identity-only writer when authority expires or a DB response is lost.
      // Only the adapter can validate those IDs. No further reads/projection or
      // completion are allowed by this attempt without durable capture.
      if (surface === "rest" && init.method === "POST" && raw !== null && response) return { raw, response, responseId };
      throw failure();
    }
    // Preserve the native adapter's explicit HTTP rejection classification.
    if (surface === "rest" && response && !response.ok) return { raw: raw ?? "", response, responseId };
    // Some GraphQL servers return validation errors with HTTP 400. Retain and
    // classify that deterministic rejection just as for HTTP-200 error envelopes.
    const invalidGraphql = surface === "graphql" && response?.status === 400 && raw !== null && invalidQueryErrors(object(JSON.parse(raw))?.errors);
    if (raw === null || diagnostic && !invalidGraphql) throw failure();
    if (surface === "rest" && init.method === "GET") restResponses[url.pathname + url.search] = responseId;
    return { raw, response: response!, responseId };
  }

  const retainedRequest: typeof fetch = async (input, init = {}) => {
    // Called only by the native Business/Order adapters. No headers,
    // credentials or POST submission/configuration payload is persisted.
    if (retentionFailed || stateUnconfirmed) throw failure();
    const path = String(input);
    const connection = middeskConnection(capability, access);
    if (!path.startsWith(`${connection.endpoint}/businesses`)) throw failure();
    const { raw, response } = await acquire(path, init, "rest");
    return new Response(raw, { status: response.status });
  };

  async function proven({ businessId, orderId }: Binding) {
    if (retentionFailed || stateUnconfirmed) throw failure();
    const current = await read();
    if (!current || (current.businessId && current.businessId !== businessId) || (current.orderId && current.orderId !== orderId)) throw failure();
    await state(sql`business_id = coalesce(business_id, ${businessId}::uuid), order_id = coalesce(order_id, ${orderId}::uuid),
      rest_complete = true, progress = progress || ${JSON.stringify({ restResponses })}::jsonb, diagnostic = null`);
    terminalProven = true;
  }

  async function outcome(diagnostic: string) {
    if (diagnostic === "retrieved" || terminalProven) return;
    readUnconfirmed = true;
    await state(sql`status = 'partial', diagnostic = ${diagnostic}`);
  }

  async function finish() {
    let interrupted = "acquisition_interrupted";
    try {
      if (retentionFailed || stateUnconfirmed || readUnconfirmed) return;
      const acquisition = await read();
      if (!acquisition?.restComplete || !acquisition.businessId || !acquisition.orderId) return;
      if (![1, MIDDESK_SNAPSHOT_QUERY_VERSION].includes(acquisition.queryVersion)) {
        await state(sql`status = 'partial', diagnostic = 'query_version_unavailable'`); return;
      }
      const progress = acquisition.progress;
      // Preserve the original acquisition version/pin and all successful v1
      // cursors. Existing progress and responses, including website data, remain intact.
      if (acquisition.queryVersion === 1 && progress.recoveryQueryVersion !== MIDDESK_SNAPSHOT_QUERY_VERSION) {
        if (progress.connections?.registrations && !progress.connections.registrations.responseIds) {
          const retained = await publication();
          progress.connections.registrations.responseIds = retained.responses.filter(response => {
            if (response.surface !== "graphql" || response.request.connection !== "registrations" || response.diagnostic || response.httpStatus !== 200) return false;
            const envelope = object(typeof response.body === "string" ? JSON.parse(response.body) : response.body);
            const business = object(object(envelope?.data)?.business);
            return (!envelope?.errors || (Array.isArray(envelope.errors) && !envelope.errors.length)) &&
              business?.id === acquisition.businessId && Array.isArray(object(business.registrations)?.nodes);
          }).map(response => response.id);
        }
        progress.recoveryQueryVersion = MIDDESK_SNAPSHOT_QUERY_VERSION;
        await state(sql`progress = ${JSON.stringify(progress)}::jsonb`);
      }
      if (progress.selectionRevision !== MIDDESK_SELECTION_REVISION) {
        progress.selectionRevision = MIDDESK_SELECTION_REVISION;
        await state(sql`progress = ${JSON.stringify(progress)}::jsonb`);
      }
      const deadline = Date.now() + 60_000;
      const reference = `tennickels-enrichment:${access.executionId}`;
      let pages = 0, lastResponseId = "";
      const page = async (connection?: BusinessConnection, after: string | null = null) => {
        if (Date.now() + 8_000 > deadline) { interrupted = "acquisition_timeout"; throw failure(); }
        if (pages++ >= 50) { interrupted = "page_budget_exhausted"; throw failure(); }
        const { endpoint, key } = middeskConnection(capability, access);
        const query = snapshotQuery(connection), variables = { id: acquisition.businessId, ...(connection ? { after } : {}) };
        const { raw, responseId } = await acquire(`${new URL(endpoint).origin}/graphql`, {
          method: "POST", cache: "no-store", redirect: "error", signal: AbortSignal.timeout(8_000),
          headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify({ query, variables }),
        }, "graphql", { queryVersion: acquisition.queryVersion, selectionRevision: MIDDESK_SELECTION_REVISION, queryHash: stageHash(connection ?? "businessCore"), query, variables, connection: connection ?? null });
        const envelope = object(JSON.parse(raw)), business = object(object(envelope?.data)?.business);
        lastResponseId = responseId;
        if (!envelope || (envelope.errors != null && (!Array.isArray(envelope.errors) || envelope.errors.length > 0))) {
          if (invalidQueryErrors(envelope?.errors)) {
            const stage = connection ?? "businessCore";
            progress.invalidQueries ??= {};
            progress.invalidQueries[stage] = { hash: stageHash(stage), responseId, code: "invalid_query" };
          }
          await state(sql`status = 'partial', diagnostic = 'graphql_errors', progress = ${JSON.stringify(progress)}::jsonb`); return null;
        }
        if (!business || business.id !== acquisition.businessId ||
          [business.externalId, business.uniqueExternalId].some(v => v != null && v !== reference)) {
          await state(sql`status = 'partial', diagnostic = 'identity_unconfirmed'`); return null;
        }
        lastResponseId = responseId;
        return business;
      };
      progress.connections ??= {};
      let stageFailure = false;
      for (const stage of snapshotStages) {
        if (stageComplete(progress, stage)) continue;
        if (stageBlocked(progress, stage)) { stageFailure = true; continue; }
        // A failure in one document cannot prevent independent Owner retrieval.
        try {
          if (stage === "businessCore") {
            if (!await page()) { stageFailure = true; continue; }
            progress.businessCore = true;
            delete progress.invalidQueries?.businessCore;
            await state(sql`progress = ${JSON.stringify(progress)}::jsonb`);
            continue;
          }
          const seen = new Set<string>();
          while (!progress.connections[stage]?.complete) {
            const after = progress.connections[stage]?.after ?? null;
            const business = await page(stage, after);
            if (!business) { stageFailure = true; break; }
            const result = object(business[stage === "peopleCore" ? "people" : stage]), info = object(result?.pageInfo);
            if (!Array.isArray(result?.nodes) || !info || typeof info.hasNextPage !== "boolean" ||
              (info.hasNextPage && (typeof info.endCursor !== "string" || !info.endCursor || info.endCursor === after || seen.has(info.endCursor)))) {
              await state(sql`status = 'partial', diagnostic = 'pagination_unconfirmed'`);
              stageFailure = true; break;
            }
            if (typeof info.endCursor === "string") seen.add(info.endCursor);
            progress.connections[stage] = { after: typeof info.endCursor === "string" ? info.endCursor : null, complete: !info.hasNextPage,
              responseIds: [...(progress.connections[stage]?.responseIds ?? []), lastResponseId] };
            delete progress.invalidQueries?.[stage];
            await state(sql`progress = ${JSON.stringify(progress)}::jsonb`);
          }
        } catch {
          stageFailure = true;
          if (retentionFailed || stateUnconfirmed) throw failure();
        }
      }
      // Preserve the original DB completion contract: Business includes policy,
      // and connections.people still means the full rich People acquisition.
      if (stageComplete(progress, "businessCore") && stageComplete(progress, "policyResults")) progress.business = true;
      if (!stageFailure && snapshotStages.every(stage => stageComplete(progress, stage)))
        await state(sql`progress = ${JSON.stringify(progress)}::jsonb, status = 'complete', diagnostic = null, completed_at = clock_timestamp()`);
      else await state(sql`progress = ${JSON.stringify(progress)}::jsonb, status = 'partial', diagnostic = ${Object.keys(progress.invalidQueries ?? {}).length ? "invalid_query" : interrupted}`);
    } catch {
      // A stopped process leaves prior pages and cursors durable. Never erase
      // them or mark completion when the transport/database result is ambiguous.
      try { if (!retentionFailed && !stateUnconfirmed) await state(sql`status = 'partial', diagnostic = ${interrupted}`); } catch { /* ownership/DB unavailable */ }
    }
  }
  return { request: retainedRequest, proven, outcome, finish, publication };
}
