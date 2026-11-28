import "server-only";
import { randomUUID } from "node:crypto";
import { and, eq, sql, type ExtractTablesWithRelations } from "drizzle-orm";
import type { PgTransaction } from "drizzle-orm/pg-core";
import type { NeonQueryResultHKT } from "drizzle-orm/neon-serverless";
import * as schema from "@/db/schema";
import type { PartnerTarget } from "@/modules/partner-access/authority";
import { prepareBankAccountWrite } from "@/modules/online-forms/bank-account-records";
import { prepareOwnerIdentityFieldWrite } from "@/modules/online-forms/owner-identity-records";
import { generatePublicSessionToken, hashPublicSessionToken } from "@/modules/online-forms/session-tokens";
import { isCanonicalPacketCompletion } from "@/modules/online-forms/canonical-completion";
import { getFiservDraftData } from "./fiserv-draft";
import { ownerOneRecipientWriteCtes } from "./owner-one-recipient-write";
import { prepareMerchantPrefill } from "./merchant-prefill";

type PrefillTransaction = Pick<PgTransaction<NeonQueryResultHKT, typeof schema, ExtractTablesWithRelations<typeof schema>>,
  "execute" | "select" | "insert" | "update">;
export class MerchantPrefillUnavailable extends Error {
  constructor() { super("Merchant prefill is unavailable."); }
}

/** Called inside the authenticated creator's transaction. Never commit/retry here.
 * 909 owns creation identity and recovery; this one-shot initializer cannot update
 * an already initialized Application. All ordinary/protected writes roll back together.
 */
export async function initializeMerchantPrefill({ database, actor, applicationId, completionLinkId, merchantData }: {
  database: PrefillTransaction; actor: PartnerTarget; applicationId: string;
  completionLinkId: string; merchantData: unknown;
}) {
  const prepared = prepareMerchantPrefill(merchantData); // All validation before any writes.
  const authority = await database.execute(sql`select c.id from partner_callers c
    join partner_bindings b on b.id = c.binding_id
    where c.id = ${actor.callerId} and b.id = ${actor.bindingId} and b.organization_id = ${actor.organizationId}
      and b.environment = ${actor.environment} and b.clerk_issuer = ${actor.clerkIssuer}
      and b.clerk_organization_id = ${actor.clerkOrganizationId} and c.enabled and b.enabled
      and 'applications:create' = any(c.capabilities)
      and (b.environment = 'sandbox' or b.production_approved_at is not null)
    for share of c, b`);
  if (authority.rows.length !== 1) throw new MerchantPrefillUnavailable();
  const [application] = await database.select().from(schema.applications).where(and(
    eq(schema.applications.id, applicationId), eq(schema.applications.organizationId, actor.organizationId),
  )).for("update");
  if (!application || application.createdByCallerId !== actor.callerId || application.createdByUserId ||
      application.status !== "draft" || application.archivedAt || application.merchantId) throw new MerchantPrefillUnavailable();
  const links = await database.select().from(schema.individualPacketCompletionLinks)
    .where(eq(schema.individualPacketCompletionLinks.applicationId, applicationId)).for("update");
  const link = links[0];
  const now = new Date();
  if (links.length !== 1 || link.id !== completionLinkId || link.organizationId !== actor.organizationId ||
      link.createdByCallerId !== actor.callerId || link.status !== "active" || link.revokedAt || link.lastOpenedAt ||
      !link.tokenExpiresAt || link.tokenExpiresAt <= now || !isCanonicalPacketCompletion({
        applicationDraftData: application.draftData, setupSnapshot: link.setupSnapshot,
      }) || link.setupSnapshot.signatureRequired !== true) throw new MerchantPrefillUnavailable();
  const history = await database.execute(sql`select 1 from public_submission_sessions s
    left join individual_packet_completion_links l on l.id = s.individual_packet_completion_link_id
    where s.converted_application_id = ${applicationId} or l.application_id = ${applicationId}
    union all select 1 from application_signing_input_snapshots where application_id = ${applicationId}
    union all select 1 from application_signing_ceremonies where application_id = ${applicationId}`);
  if (history.rows.length) throw new MerchantPrefillUnavailable();
  const [setup] = await database.select().from(schema.applicationPacketSetups).where(and(
    eq(schema.applicationPacketSetups.applicationId, applicationId),
    eq(schema.applicationPacketSetups.organizationId, actor.organizationId),
  )).for("update");
  if (!setup || setup.packetPackage !== "fiserv" || !setup.signatureRequired) throw new MerchantPrefillUnavailable();
  const draft = prepared.ordinaryDraft(application.draftData);
  const owner = getFiservDraftData(draft).owners[0];
  const ownerWrite = await database.execute(sql`with owner_write_target as materialized (
    select id as application_id, organization_id from applications
    where id = ${applicationId} and organization_id = ${actor.organizationId}
  ), ${ownerOneRecipientWriteCtes({ firstName: owner.firstName, lastName: owner.lastName, email: owner.email,
    signerTitle: owner.title || null }, now)} select * from owner_identity_written`);
  if (ownerWrite.rows.length !== 1) throw new MerchantPrefillUnavailable();
  const sessionId = randomUUID();
  // An inaccessible hash reserves the protected owner. A real Start creates the
  // first browser credential; no merchant cookie/contact/activity exists yet.
  await database.insert(schema.publicSubmissionSessions).values({ id: sessionId,
    organizationId: actor.organizationId, individualPacketCompletionLinkId: completionLinkId,
    sourceType: "individual_packet", status: "initialized", initializedByCallerId: actor.callerId,
    sessionTokenHash: hashPublicSessionToken(generatePublicSessionToken()), tokenExpiresAt: link.tokenExpiresAt,
    formSnapshot: link.setupSnapshot, autosaveData: { fiservApplicationFieldContractVersion: 3 },
  });
  if (prepared.bank) {
    const bank = prepareBankAccountWrite(prepared.bank);
    await database.insert(schema.publicSubmissionBankAccounts).values({ organizationId: actor.organizationId,
      publicSubmissionSessionId: sessionId, maskedSummary: bank.maskedSummary, ...bank.encryptedBankPayload });
  }
  for (const field of prepared.ownerIdentity) {
    const value = prepareOwnerIdentityFieldWrite({ ownerIndex: 0, fieldKey: field.fieldKey,
      normalizedValue: field.value, updatedByUserId: null });
    await database.insert(schema.publicSubmissionOwnerIdentityRecords).values({ organizationId: actor.organizationId,
      publicSubmissionSessionId: sessionId, ownerIndex: 0, fieldKey: field.fieldKey,
      maskedSummary: value.maskedSummary, ...value.encryptedOwnerIdentityPayload });
  }
  await database.update(schema.applications).set({ draftData: draft, updatedAt: now })
    .where(eq(schema.applications.id, applicationId));
  return { applicationId, publicSubmissionSessionId: sessionId };
}
