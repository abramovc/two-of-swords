import "server-only";
import { randomUUID } from "node:crypto";
import type { PoolClient } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-serverless";
import { and, eq, sql } from "drizzle-orm";
import * as schema from "@/db/schema";
import type { PartnerTarget } from "@/modules/partner-access/authority";
import { initializeMerchantPrefill } from "@/modules/applications/merchant-prefill-write";
import { fullStandardInitialDraft } from "@/modules/applications/full-standard-draft-write";
import { getAcceptedFiservExecutionExistsSql } from "@/modules/applications/fiserv-accepted-execution-authority";
import { buildPackageDefaultRows } from "@/modules/online-forms/document-request-rows";
import { generatePublicCompletionLinkToken, hashPublicCompletionLinkToken } from "@/modules/online-forms/session-tokens";
import { isCanonicalPacketCompletion } from "@/modules/online-forms/canonical-completion";
import { getAcceptedFiservSignedExecutionState } from "@/modules/online-forms/fiserv-signed-execution";
import { encryptSensitiveJsonPayload, decryptSensitiveJsonPayload, assertSensitiveDataEncryptionMetadata } from "@/modules/online-forms/sensitive-data";
import { ApiError, canonicalJson, resolveCreatePricing, UUID, type CreateInput } from "./input";

function database(client: PoolClient) { return drizzle(client, { schema }); }
function publicOrigin() {
  // Existing deployment-owned setting. Never construct credential URLs from Host.
  const value = process.env.APP_BASE_URL;
  if (!value) throw new Error("Application origin unavailable.");
  const url = new URL(value);
  if (url.username || url.password || url.search || url.hash || url.pathname !== "/" ||
      (url.protocol !== "https:" && !(process.env.NODE_ENV !== "production" && url.hostname === "localhost" && url.protocol === "http:")))
    throw new Error("Application origin unavailable.");
  return url.origin;
}
export async function handoffProjection(client: PoolClient, target: PartnerTarget, applicationId: string) {
  if (!UUID.test(applicationId)) throw new ApiError(404, "not_found");
  const db = database(client);
  const [app] = await db.select().from(schema.applications).where(and(eq(schema.applications.id, applicationId),
    eq(schema.applications.organizationId, target.organizationId), eq(schema.applications.createdByCallerId, target.callerId))).for("share");
  if (!app) throw new ApiError(404, "not_found");
  const links = await db.select().from(schema.individualPacketCompletionLinks)
    .where(and(eq(schema.individualPacketCompletionLinks.applicationId, applicationId),
      eq(schema.individualPacketCompletionLinks.organizationId, target.organizationId))).for("share");
  links.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || b.id.localeCompare(a.id));
  const link = links.find(l => l.status === "active" && !l.revokedAt) ?? links[0];
  const { rows: [facts] } = await client.query<{ sessions: number; ceremonies: number; sessionId: string | null; pricing: boolean }>(`
    select (select count(*)::integer from public_submission_sessions s
      left join individual_packet_completion_links l on l.id = s.individual_packet_completion_link_id
      where s.converted_application_id = $1 or l.application_id = $1) as sessions,
      (select count(*)::integer from application_signing_ceremonies c where c.application_id = $1) as ceremonies,
      (select s.id::text from public_submission_sessions s where s.individual_packet_completion_link_id = $3
        and s.organization_id = $2 order by s.id limit 1) as "sessionId",
      exists(select 1 from application_pricing p where p.application_id = $1 and p.organization_id = $2
        and p.pricing_data ->> 'pricingContract' = 'fiserv_v3') as pricing`,
  [applicationId, target.organizationId, link?.id ?? null]);
  const accepted = facts.ceremonies > 0 && facts.sessions === 1 && link && facts.sessionId
    ? await getAcceptedFiservSignedExecutionState({ database: db, target: { applicationId,
      organizationId: target.organizationId, completionLinkId: link.id, publicSubmissionSessionId: facts.sessionId } }) : null;
  const historicalAcceptance = facts.ceremonies > 0 ? (await db.execute<{ accepted: boolean }>(sql`
    select ${getAcceptedFiservExecutionExistsSql({ applicationId, organizationId: target.organizationId })} as accepted
  `)).rows[0]?.accepted === true : false;
  const purpose = historicalAcceptance ? "confirmation" : "completion_or_signing";
  let state: "pending" | "active" | "expired" | "revoked" | "unavailable" = "pending";
  let url: string | null = null;
  const now = new Date();
  if (app.archivedAt || !facts.pricing || facts.sessions > 1 || facts.ceremonies > 1 ||
      (facts.ceremonies === 0 && (!["draft", "in_progress"].includes(app.status) || app.merchantId !== null)) ||
      links.filter(l => l.status === "active" && !l.revokedAt).length > 1) state = "unavailable";
  else if (link) {
    if (link.createdByCallerId !== target.callerId || !isCanonicalPacketCompletion({ applicationDraftData: app.draftData, setupSnapshot: link.setupSnapshot }) ||
        !link.tokenExpiresAt || !/^\/forms\/packet\/[A-Za-z0-9_-]{43}$/.test(link.publicPath ?? "")) state = "unavailable";
    else if (link.revokedAt || link.status === "revoked") state = "revoked";
    else if (link.tokenExpiresAt <= now) state = "expired";
    else if (link.status !== "active" || (facts.ceremonies > 0 && !accepted)) state = "unavailable";
    else { state = "active"; url = `${publicOrigin()}${link.publicPath}`; }
  }
  return { applicationId: app.id, status: app.status, handoff: { id: link?.id ?? null, state, url,
    issuedAt: link?.createdAt.toISOString() ?? null, expiresAt: link?.tokenExpiresAt?.toISOString() ?? null, purpose } };
}

export async function createOrRecover(client: PoolClient, target: PartnerTarget, input: CreateInput) {
  const db = database(client);
  // Rate-counter lock serializes this caller already. The explicit identity lock
  // keeps receipt ownership correct if rate transport changes in a later story.
  await client.query("select pg_advisory_xact_lock(hashtextextended($1, 0))", [
    canonicalJson([target.environment, target.organizationId, target.callerId, input.requestId]),
  ]);
  const [receipt] = await db.select().from(schema.partnerApplicationCreateReceipts).where(and(
    eq(schema.partnerApplicationCreateReceipts.environment, target.environment),
    eq(schema.partnerApplicationCreateReceipts.organizationId, target.organizationId),
    eq(schema.partnerApplicationCreateReceipts.callerId, target.callerId),
    eq(schema.partnerApplicationCreateReceipts.requestId, input.requestId),
  ));
  if (receipt) {
    if (receipt.normalizationVersion !== 1) throw new ApiError(503, "operation_unconfirmed");
    const protectedValues = decryptSensitiveJsonPayload(assertSensitiveDataEncryptionMetadata(receipt));
    if (canonicalJson(receipt.originalIntent) !== canonicalJson(input.intent) || canonicalJson(protectedValues) !== canonicalJson(input.protectedValues))
      throw new ApiError(409, "request_conflict");
    return { requestId: input.requestId, disposition: "recovered" as const, ...await handoffProjection(client, target, receipt.applicationId) };
  }
  // Current allocation eligibility applies to new work only, independently.
  const ids = [...new Set([input.ownerUserId, input.assigneeUserId].filter((id): id is string => id !== null))].sort();
  const { rows: eligible } = await client.query<{ user_id: string }>(`select m.user_id from organization_memberships m
    join users u on u.id = m.user_id where m.organization_id = $1 and m.user_id = any($2::uuid[])
      and m.status = 'active' order by m.user_id for share of m, u`, [target.organizationId, ids]);
  const fields = (["ownerUserId", "assigneeUserId"] as const).filter(key => input[key] && !eligible.some(row => row.user_id === input[key]))
    .map(path => ({ path, code: "invalid_value" }));
  if (fields.length) throw new ApiError(422, "validation_failed", fields);
  const pricing = resolveCreatePricing(input);
  publicOrigin(); // Validate deployment prerequisite before any durable graph write.
  const encrypted = encryptSensitiveJsonPayload(input.protectedValues);
  const applicationId = randomUUID(), completionLinkId = randomUUID();
  const token = generatePublicCompletionLinkToken(), now = new Date();
  const expiresAt = new Date(now.getTime() + 30 * 86400_000);
  await db.insert(schema.applications).values({ id: applicationId, organizationId: target.organizationId,
    createdByCallerId: target.callerId, ownerUserId: input.ownerUserId, assigneeUserId: input.assigneeUserId,
    productType: "payment_processing", processorTarget: "fiserv", status: "draft", waitingOn: null,
    draftData: fullStandardInitialDraft(), createdAt: now, updatedAt: now });
  await db.insert(schema.applicationPacketSetups).values({ organizationId: target.organizationId, applicationId,
    packetPackage: "fiserv", signatureRequired: true, assignedAgentUserId: input.ownerUserId });
  await db.insert(schema.applicationPricing).values({ organizationId: target.organizationId, applicationId, ...pricing });
  const documents = buildPackageDefaultRows({ organizationId: target.organizationId, packetPackage: "fiserv", now,
    scope: { scopeType: "application", scopeId: applicationId, applicationId } });
  if (documents.length) await db.insert(schema.documentRequestRows).values(documents);
  await db.insert(schema.individualPacketCompletionLinks).values({ id: completionLinkId, organizationId: target.organizationId,
    applicationId, createdByCallerId: target.callerId, assignedAgentUserId: input.ownerUserId,
    tokenHash: hashPublicCompletionLinkToken(token), publicPath: `/forms/packet/${token}`, status: "active",
    tokenExpiresAt: expiresAt, createdAt: now, updatedAt: now,
    setupSnapshot: { sourceType: "individual_packet", sourceLabel: "Full Standard Application packet",
      productType: "payment_processing", packetPackage: "fiserv", processorTarget: "fiserv", signatureRequired: true,
      fiservApplicationFieldContractVersion: 3, applicationAccessContractVersion: 1,
      sourceMetadata: { createdFrom: "partner_api", mode: "individual_packet" },
      business: { businessLegalName: input.intent.merchantData.business_legal_name },
    } });
  await initializeMerchantPrefill({ database: db, actor: target, applicationId, completionLinkId, merchantData: input.merchantData });
  await db.insert(schema.partnerApplicationCreateReceipts).values({ environment: target.environment,
    organizationId: target.organizationId, callerId: target.callerId, requestId: input.requestId, normalizationVersion: 1,
    originalIntent: input.intent, ...encrypted, resolvedPricing: pricing.pricingData, applicationId, initialLinkId: completionLinkId });
  return { requestId: input.requestId, disposition: "created" as const, ...await handoffProjection(client, target, applicationId) };
}

export async function eligibleUsers(client: PoolClient, target: PartnerTarget, url: URL) {
  if ([...url.searchParams.keys()].some(key => !["limit", "cursor"].includes(key)) ||
      url.searchParams.getAll("limit").length > 1 || url.searchParams.getAll("cursor").length > 1 || url.search.length > 2048)
    throw new ApiError(400, "invalid_request");
  const rawLimit = url.searchParams.get("limit") ?? "50";
  if (!/^\d{1,3}$/.test(rawLimit) || +rawLimit < 1 || +rawLimit > 100) throw new ApiError(400, "invalid_request");
  const limit = +rawLimit;
  let after: string | null = null;
  const cursor = url.searchParams.get("cursor");
  if (cursor !== null) {
    try {
      const decoded = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"));
      if (!Array.isArray(decoded) || decoded.length !== 4 || decoded[0] !== 1 || decoded[1] !== target.environment ||
          decoded[2] !== target.organizationId || typeof decoded[3] !== "string" || !UUID.test(decoded[3]) ||
          Buffer.from(JSON.stringify(decoded)).toString("base64url") !== cursor) throw new Error();
      after = decoded[3];
    } catch { throw new ApiError(400, "invalid_request"); }
  }
  const { rows } = await client.query<{ userId: string; name: string | null; email: string }>(`
    select u.id as "userId", u.name, u.email from organization_memberships m join users u on u.id = m.user_id
    where m.organization_id = $1 and m.status = 'active' and ($2::uuid is null or u.id > $2::uuid)
    order by u.id limit $3`, [target.organizationId, after, limit + 1]);
  const users = rows.slice(0, limit).map(row => ({ ...row, eligibleFor: ["owner", "assignee"] }));
  return { users, nextCursor: rows.length > limit ? Buffer.from(JSON.stringify([1, target.environment, target.organizationId, users.at(-1)!.userId])).toString("base64url") : null };
}
