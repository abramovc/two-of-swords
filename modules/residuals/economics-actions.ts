"use server";
import { getCurrentAppContext } from "@/lib/app-context";
import { revalidatePath } from "next/cache";
import { withPartnerDb } from "@/modules/partners/database";
import { uuid } from "@/modules/merchants/accounts";
import { runResidualMutation, residualDigest } from "./foundation";
import {
  validEconomicsMutation,
  emptyTerms,
  type EconomicsMutation,
} from "./economics-contracts";
import { validAccountSetup, type AccountSetup } from "./account-setup";
import { calculateDraft } from "./calculation-service";
export async function saveEconomicsAction(input: EconomicsMutation) {
  if (!validEconomicsMutation(input))
    return { ok: false, error: "invalid" } as const;
  const ctx = await getCurrentAppContext();
  const result = await withPartnerDb((db) =>
    runResidualMutation(
      db,
      { organizationId: ctx.organization.id, userId: ctx.user.id },
      input,
    ),
  ).catch(() => ({ ok: false, error: "unconfirmed" }) as const);
  revalidatePath("/merchants", "layout");
  revalidatePath("/partners", "layout");
  revalidatePath("/residuals", "layout");
  return result;
}
export async function adjustDraftEarningsAction(input: {
  requestId: string;
  revisionId: string;
  expectedGeneration: number;
  merchantId: string;
  payeeId: string;
  cents: string;
  reason: string;
}) {
  if (
    !input ||
    ![input.requestId, input.revisionId, input.merchantId, input.payeeId].every(
      uuid,
    ) ||
    !Number.isSafeInteger(input.expectedGeneration) ||
    input.expectedGeneration < 0 ||
    typeof input.cents !== "string" ||
    !/^\-?\d{1,18}$/.test(input.cents) ||
    typeof input.reason !== "string" ||
    !input.reason.trim() ||
    input.reason.length > 2000
  )
    return { ok: false, error: "invalid" } as const;
  const ctx = await getCurrentAppContext();
  const result = await withPartnerDb((db) =>
    runResidualMutation(
      db,
      { organizationId: ctx.organization.id, userId: ctx.user.id },
      { ...input, operation: "adjustment" },
    ),
  ).catch(() => ({ ok: false, error: "unconfirmed" }) as const);
  revalidatePath("/residuals", "layout");
  return result;
}
export async function cancelMerchantTermAction(input: {
  requestId: string;
  merchantId: string;
  scheduleId: string;
  termVersionId: string;
  expectedGeneration: number;
  reason: string;
}) {
  if (
    !input ||
    ![
      input.requestId,
      input.merchantId,
      input.scheduleId,
      input.termVersionId,
    ].every(uuid) ||
    !Number.isSafeInteger(input.expectedGeneration) ||
    typeof input.reason !== "string" ||
    !input.reason.trim()
  )
    return { ok: false, error: "invalid" } as const;
  const ctx = await getCurrentAppContext();
  const result = await withPartnerDb(async (db) => {
    if (
      !(
        await db.query(
          `select 1 from residual_term_schedules where organization_id=$1 and merchant_id=$2 and id=$3`,
          [ctx.organization.id, input.merchantId, input.scheduleId],
        )
      ).rows.length
    )
      return { ok: false, error: "denied" } as const;
    return runResidualMutation(
      db,
      { organizationId: ctx.organization.id, userId: ctx.user.id },
      {
        operation: "cancelTerm",
        requestId: input.requestId,
        scheduleId: input.scheduleId,
        termVersionId: input.termVersionId,
        expectedGeneration: input.expectedGeneration,
        reason: input.reason,
      },
    );
  }).catch(() => ({ ok: false, error: "unconfirmed" }) as const);
  revalidatePath("/merchants", "layout");
  return result;
}
export async function calculateDraftAction(input: {
  requestId: string;
  preparationRequestId: string;
  revisionId: string;
  expectedGeneration: number;
}) {
  if (
    !input ||
    ![input.requestId, input.preparationRequestId, input.revisionId].every(
      uuid,
    ) ||
    !Number.isSafeInteger(input.expectedGeneration)
  )
    return { ok: false, error: "invalid" } as const;
  const ctx = await getCurrentAppContext(),
    actor = { organizationId: ctx.organization.id, userId: ctx.user.id };
  const result = await withPartnerDb(async (db) => {
    return calculateDraft(db, actor, input);
  }).catch(() => ({ ok: false, error: "unconfirmed" }) as const);
  revalidatePath("/residuals", "layout");
  return result;
}

/** Initial setup cannot replace an existing scope or recorded recipient rights. */
export async function initializeCompanyTreatmentAction(
  input: Pick<
    AccountSetup,
    "requestId" | "merchantId" | "accountId" | "effectiveMonth" | "reason"
  >,
) {
  const command: AccountSetup = {
    operation: "configureAccountTerms",
    requestId: input?.requestId,
    merchantId: input?.merchantId,
    accountId: input?.accountId,
    effectiveMonth: input?.effectiveMonth,
    reason: input?.reason,
    kind: "company",
    payeeId: null,
    preserveFromMonth: null,
    terms: emptyTerms("no_residual"),
    expectedScheduleId: null,
    expectedGeneration: 0,
    expectedTimelineDigest: residualDigest([]),
  };
  if (!validAccountSetup(command))
    return { ok: false, error: "invalid" } as const;
  const ctx = await getCurrentAppContext();
  const result = await withPartnerDb((db) =>
    runResidualMutation(
      db,
      { organizationId: ctx.organization.id, userId: ctx.user.id },
      command,
    ),
  ).catch(() => ({ ok: false, error: "unconfirmed" }) as const);
  revalidatePath("/merchants", "layout");
  revalidatePath("/residuals", "layout");
  return result;
}

/** Admin continuation uses the existing audited account-term command. */
export async function continueCompanyTreatmentAction(input: AccountSetup) {
  if (
    !validAccountSetup(input) ||
    input.kind !== "company" ||
    input.terms.mode !== "no_residual" ||
    input.preserveFromMonth !== null ||
    input.expectedScheduleId === null
  )
    return { ok: false, error: "invalid" } as const;
  const ctx = await getCurrentAppContext();
  const result = await withPartnerDb((db) =>
    runResidualMutation(
      db,
      { organizationId: ctx.organization.id, userId: ctx.user.id },
      { ...input, continueExisting: true },
    ),
  ).catch(() => ({ ok: false, error: "unconfirmed" }) as const);
  revalidatePath("/merchants", "layout");
  revalidatePath("/residuals", "layout");
  return result;
}
