import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { sql } from "drizzle-orm";
import { getDb } from "@/db/client";
import { opportunityMiddeskTarget, productionActivationEnabled } from "./activation";
import { isOpportunityUuid } from "./intake";
import { eligibleOpportunityProducer, reconcilableOpportunities, type OpportunityProducerAuthority } from "./producer-authority";
import { notificationEligibility, notificationTable, type NotificationTarget } from "./provider-notifications";
import type { OpportunityDb } from "./queries";

type Signal = { businessId: string; orderId?: string; capability?: NotificationTarget["capability"] };
const object = (value: unknown): Record<string, unknown> | null => value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
const response = (status: number) => new Response(null, { status, headers: { "Cache-Control": "no-store" } });

/** No raw payload, status, signature or correlation header is persisted/logged.
 * A missing mapping may be a creation acknowledgement race: return retryable,
 * never silently accept it or manufacture a new execution/recovery authority. */
export async function receiveMiddeskWebhook(request: Request, options: {
  db?: OpportunityDb; dispatch: (target: NotificationTarget) => void;
}): Promise<Response> {
  const target = opportunityMiddeskTarget();
  const secret = process.env[`MIDDESK_WEBHOOK_${target.environment === "live" ? "LIVE" : "TEST"}_SECRET`];
  if (!secret?.trim() || process.env.MIDDESK_WEBHOOK_ACCOUNT !== target.account || !productionActivationEnabled("reconciliation")) return response(503);
  const signature = request.headers.get("x-middesk-signature-256");
  if (!signature || !/^[a-fA-F0-9]{64}$/.test(signature)) return response(401);
  let raw: Buffer;
  try {
    const reader = request.body?.getReader(); if (!reader) return response(400);
    const chunks: Uint8Array[] = []; let bytes = 0;
    try {
      for (;;) {
        const { value, done } = await reader.read(); if (done) break;
        bytes += value.byteLength; if (bytes > 512 * 1024) return response(413);
        chunks.push(value);
      }
    } finally { await reader.cancel(); }
    raw = Buffer.concat(chunks);
  } catch { return response(400); }
  const digest = createHmac("sha256", secret).update(raw).digest();
  if (!timingSafeEqual(digest, Buffer.from(signature, "hex"))) return response(401);
  let signal: Signal;
  try {
    const event = object(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(raw)));
    if (event?.object !== "event" || !isOpportunityUuid(event.id)) return response(400);
    if (event.type !== "order.updated" && event.type !== "business.updated") return response(204);
    const resource = object(object(event.data)?.object);
    if (event.type === "order.updated") {
      if (resource?.object !== "order" || !isOpportunityUuid(resource.id) || !isOpportunityUuid(resource.business_id)) return response(400);
      if (resource.product !== "business_enrichment") return response(204);
      signal = { businessId: resource.business_id.toLowerCase(), orderId: resource.id.toLowerCase(),
        capability: "enrichment" };
    } else {
      if (resource?.object !== "business" || !isOpportunityUuid(resource.id)) return response(400);
      signal = { businessId: resource.id.toLowerCase() };
    }
  } catch { return response(400); }
  try {
    const db = options.db ?? getDb();
    const match = sql`execution.account = ${target.account} and execution.environment = ${target.environment}
      and execution.business_id = ${signal.businessId}::uuid and execution.started_at is not null
      and (${signal.orderId ?? null}::uuid is null or execution.order_id is null or execution.order_id = ${signal.orderId ?? null}::uuid)`;
    const { rows } = await db.execute<NotificationTarget>(sql`
      select 'enrichment' as capability, execution.id, execution.opportunity_id as "opportunityId"
      from opportunity_business_enrichments execution where ${match}`);
    if (rows.length !== 1) return response(503);
    const execution = rows[0];
    const grants = await db.execute<{ authority: OpportunityProducerAuthority }>(sql`with ${reconcilableOpportunities(execution.opportunityId)}
      select authority from eligible`);
    if (!grants.rows[0]) return response(204);
    const accepted = await db.execute(sql`with ${eligibleOpportunityProducer(grants.rows[0].authority, execution.opportunityId)}
      update ${notificationTable()} execution set webhook_generation = webhook_generation + 1
      from eligible where execution.id = ${execution.id}::uuid and ${match} and ${notificationEligibility(execution.capability)}
      returning execution.id`);
    if (!accepted.rows.length) return response(204);
    // A failed dispatch is safe only because the notification is now durable.
    try { options.dispatch(execution); } catch { /* Cron will recover. */ }
    return response(202);
  } catch { return response(503); /* Includes committed-but-response-lost acceptance. */ }
}
