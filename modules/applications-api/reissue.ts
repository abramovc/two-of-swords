import "server-only";
import { randomUUID } from "node:crypto";
import type { PoolClient } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-serverless";
import { and, eq, or, sql } from "drizzle-orm";
import * as schema from "@/db/schema";
import type { PartnerTarget } from "@/modules/partner-access/authority";
import type { PartnerMachineActor } from "@/modules/partner-access/machine-auth";
import { isCanonicalPacketCompletion } from "@/modules/online-forms/canonical-completion";
import { resolveFiservPublicSessionFieldContractVersion } from "@/modules/online-forms/fiserv-public-session-lineage";
import { generatePublicCompletionLinkToken, generatePublicSessionToken, hashPublicCompletionLinkToken, hashPublicSessionToken } from "@/modules/online-forms/session-tokens";
import { encryptSensitiveJsonPayload } from "@/modules/online-forms/sensitive-data";
import { ApiError, UUID, record } from "./input";
import { handoffProjection } from "./service";

export const REISSUE_MAX_BODY_BYTES = 1024;
export function normalizeReissueInput(raw: unknown) {
  const value = record(raw, "request");
  if (Object.keys(value).some(key => !["requestId", "expectedHandoffId"].includes(key))) throw new ApiError(400, "invalid_request");
  for (const key of ["requestId", "expectedHandoffId"] as const) {
    if (typeof value[key] !== "string" || !UUID.test(value[key]) ||
        (key === "requestId" && !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value[key])))
      throw new ApiError(422, "validation_failed", [{ path: key, code: "invalid_value" }]);
  }
  return { requestId: (value.requestId as string).toLowerCase(), expectedHandoffId: (value.expectedHandoffId as string).toLowerCase() };
}

/** Called only within 906's authenticated capability transaction. No external
 * effects and no local commit/retry: receipt, access retirement and session rebind
 * succeed together. A response is released only after the enclosing COMMIT. */
export async function reissueHandoff(client: PoolClient, target: PartnerTarget, actor: PartnerMachineActor,
  applicationId: string, input: ReturnType<typeof normalizeReissueInput>) {
  if (!UUID.test(applicationId)) throw new ApiError(404, "not_found");
  applicationId = applicationId.toLowerCase();
  const db = drizzle(client, { schema });
  const [app] = await db.select().from(schema.applications).where(and(eq(schema.applications.id, applicationId),
    eq(schema.applications.organizationId, target.organizationId), eq(schema.applications.createdByCallerId, target.callerId))).for("update");
  if (!app) throw new ApiError(404, "not_found");
  // This Application lock also owns receipt identity, across replacement keys.
  const [receipt] = await db.select().from(schema.partnerApplicationReissueReceipts).where(and(
    eq(schema.partnerApplicationReissueReceipts.environment, target.environment),
    eq(schema.partnerApplicationReissueReceipts.organizationId, target.organizationId),
    eq(schema.partnerApplicationReissueReceipts.callerId, target.callerId),
    eq(schema.partnerApplicationReissueReceipts.applicationId, applicationId),
    eq(schema.partnerApplicationReissueReceipts.operation, "handoff_reissue"),
    eq(schema.partnerApplicationReissueReceipts.requestId, input.requestId)));
  if (receipt) {
    if (receipt.predecessorLinkId !== input.expectedHandoffId) throw new ApiError(409, "request_conflict");
    return { requestId: input.requestId, disposition: "recovered" as const, ...await handoffProjection(client, target, applicationId) };
  }
  const { rows: [signing] } = await client.query<{ accepted: boolean; locked: boolean }>(`select
    exists(select 1 from application_signing_ceremonies where application_id=$1) as accepted,
    exists(select 1 from application_signing_input_snapshots where application_id=$1 and status in ('building','active')) as locked`, [applicationId]);
  if (signing.accepted) throw new ApiError(409, "already_signed");
  if (signing.locked) throw new ApiError(409, "signing_input_locked");
  if (app.archivedAt || app.merchantId || app.createdByUserId || !["draft", "in_progress"].includes(app.status)) throw new ApiError(409, "reissue_ineligible");

  const links = await db.select().from(schema.individualPacketCompletionLinks)
    .where(eq(schema.individualPacketCompletionLinks.applicationId, applicationId)).for("update");
  const sessions = await db.select({ session: schema.publicSubmissionSessions }).from(schema.publicSubmissionSessions)
    .leftJoin(schema.individualPacketCompletionLinks, eq(schema.individualPacketCompletionLinks.id, schema.publicSubmissionSessions.individualPacketCompletionLinkId))
    .where(or(eq(schema.individualPacketCompletionLinks.applicationId, applicationId), eq(schema.publicSubmissionSessions.convertedApplicationId, applicationId)))
    .for("update", { of: schema.publicSubmissionSessions });
  const session = sessions[0]?.session;
  // Current authority comes from the one durable session, never latest timestamp.
  const predecessor = links.find(link => link.id === session?.individualPacketCompletionLinkId);
  if (sessions.length !== 1 || !session || !predecessor || session.organizationId !== target.organizationId ||
      session.initializedByCallerId !== target.callerId || session.sourceType !== "individual_packet" || session.onlineApplicationFormId ||
      session.submittedAt || session.convertedAt || session.convertedApplicationId || session.convertedMerchantId ||
      !["initialized", "opened", "email_captured", "in_progress"].includes(session.status) ||
      predecessor.organizationId !== target.organizationId || predecessor.createdByCallerId !== target.callerId ||
      predecessor.createdByUserId || !["active", "revoked", "expired"].includes(predecessor.status) ||
      !predecessor.tokenExpiresAt || !/^\/forms\/packet\/[A-Za-z0-9_-]{43}$/.test(predecessor.publicPath ?? "") ||
      hashPublicCompletionLinkToken(predecessor.publicPath!.slice("/forms/packet/".length)) !== predecessor.tokenHash ||
      links.some(link => link.id !== predecessor.id && link.status === "active" && !link.revokedAt) ||
      !isCanonicalPacketCompletion({ applicationDraftData: app.draftData, setupSnapshot: predecessor.setupSnapshot }))
    throw new ApiError(409, "reissue_ineligible");
  if (predecessor.id !== input.expectedHandoffId) throw new ApiError(409, "handoff_changed");
  resolveFiservPublicSessionFieldContractVersion({ applicationId, applicationDraftData: app.draftData,
    formSnapshot: session.formSnapshot, autosaveData: session.autosaveData, setupSnapshot: predecessor.setupSnapshot });
  const [setup] = await db.select().from(schema.applicationPacketSetups).where(and(
    eq(schema.applicationPacketSetups.applicationId, applicationId), eq(schema.applicationPacketSetups.organizationId, target.organizationId))).for("update");
  const [pricing] = await db.select().from(schema.applicationPricing).where(and(
    eq(schema.applicationPricing.applicationId, applicationId), eq(schema.applicationPricing.organizationId, target.organizationId))).for("share");
  if (!setup || setup.packetPackage !== "fiserv" || setup.signatureRequired !== true ||
      predecessor.setupSnapshot.signatureRequired !== true || pricing?.pricingData.pricingContract !== "fiserv_v3") throw new ApiError(409, "reissue_ineligible");
  // Current expiry or revocation is deliberately eligible only for this
  // explicit operation. The final projection must succeed before commit.
  const replacementId = randomUUID(), token = generatePublicCompletionLinkToken();
  const sessionToken = generatePublicSessionToken();
  const credential = encryptSensitiveJsonPayload({ purpose: "reissued_packet_session:v1", applicationId,
    completionLinkId: replacementId, sessionId: session.id, token: sessionToken });
  const { rows: [clock] } = await client.query<{ now: unknown }>("select clock_timestamp() as now");
  // getDb() installs a shared timestamp parser that returns text; raw Pool
  // results must be normalized before Date arithmetic and Drizzle writes.
  const now = clock?.now instanceof Date ? clock.now :
    typeof clock?.now === "string" ? new Date(clock.now) : null;
  if (!now || !Number.isFinite(now.getTime())) throw new ApiError(503, "operation_unconfirmed");
  const expiresAt = new Date(now.getTime() + 30 * 86400_000);
  await db.update(schema.individualPacketCompletionLinks).set({ status: "revoked", revokedAt: predecessor.revokedAt ?? now, updatedAt: now })
    .where(eq(schema.individualPacketCompletionLinks.id, predecessor.id));
  await db.insert(schema.individualPacketCompletionLinks).values({ id: replacementId, organizationId: target.organizationId,
    applicationId, createdByCallerId: target.callerId, assignedAgentUserId: app.ownerUserId,
    tokenHash: hashPublicCompletionLinkToken(token), publicPath: `/forms/packet/${token}`, status: "active",
    tokenExpiresAt: expiresAt, setupSnapshot: predecessor.setupSnapshot, createdAt: now, updatedAt: now });
  await db.insert(schema.partnerApplicationReissueReceipts).values({ environment: target.environment,
    organizationId: target.organizationId, callerId: target.callerId, applicationId, operation: "handoff_reissue",
    requestId: input.requestId, predecessorLinkId: predecessor.id, replacementLinkId: replacementId, sessionId: session.id,
    credentialOperationId: actor.credentialOperationId, providerKeyId: actor.keyId, ...credential, createdAt: now });
  await db.update(schema.publicSubmissionSessions).set({ individualPacketCompletionLinkId: replacementId,
    sessionTokenHash: hashPublicSessionToken(sessionToken), tokenExpiresAt: expiresAt,
    revokedAt: null, updatedAt: now }).where(eq(schema.publicSubmissionSessions.id, session.id));
  // Existing session-change trigger advances signing-write authority; all old
  // route targets additionally fail their predecessor/session relationship.
  await db.execute(sql`set constraints partner_reissue_committed_graph immediate`);
  return { requestId: input.requestId, disposition: "reissued" as const, ...await handoffProjection(client, target, applicationId) };
}
