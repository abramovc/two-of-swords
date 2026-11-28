"use server";
import { getCurrentAppContext } from "@/lib/app-context";
import { revalidatePath } from "next/cache";
import { runResidualMutation } from "@/modules/residuals/foundation";
import { uuid } from "@/modules/merchants/accounts";
import { validPartnerInput, type PartnerFormInput } from "./contracts";
import { withPartnerDb } from "./database";
export async function savePartnerAction(input: PartnerFormInput) {
  if (
    !input ||
    ![
      "createPartner",
      "editPartner",
      "linkPartnerUser",
      "savePartnerTerms",
      "extendPartnerAgreement",
    ].includes(input.operation) ||
    !validPartnerInput(input)
  )
    return { ok: false, error: "invalid" } as const;
  const ctx = await getCurrentAppContext();
  try {
    const result = await withPartnerDb(async (db) => {
      const result = await runResidualMutation(
        db,
        { organizationId: ctx.organization.id, userId: ctx.user.id },
        input,
      );
      if (
        !result.ok &&
        result.error === "conflict" &&
        (input.operation === "createPartner" ||
          input.operation === "editPartner") &&
        input.email
      ) {
        const matches = (
          await db.query<{ id: string; name: string }>(
            `select p.id,coalesce(p.business_name,p.name) as name from earnings_payees p where p.organization_id=$1 and lower(btrim(p.email))=lower(btrim($2)) and exists(select 1 from organization_memberships m where m.organization_id=p.organization_id and m.user_id=$3 and m.role='admin' and m.status='active')`,
            [ctx.organization.id, input.email, ctx.user.id],
          )
        ).rows;
        return { ...result, matches };
      }
      return result;
    });
    revalidatePath("/partners", "layout");
    revalidatePath("/merchants", "layout");
    revalidatePath("/residuals", "layout");
    return result;
  } catch {
    return { ok: false, error: "unconfirmed" } as const;
  }
}
export async function cancelPartnerTermAction(input: {
  requestId: string;
  payeeId: string;
  scheduleId: string;
  termVersionId: string;
  expectedGeneration: number;
  reason: string;
}) {
  if (
    !input ||
    ![
      input.requestId,
      input.payeeId,
      input.scheduleId,
      input.termVersionId,
    ].every(uuid) ||
    !Number.isSafeInteger(input.expectedGeneration) ||
    input.expectedGeneration < 0 ||
    typeof input.reason !== "string" ||
    !input.reason.trim() ||
    input.reason.length > 2000
  )
    return { ok: false, error: "invalid" } as const;
  const ctx = await getCurrentAppContext();
  try {
    const result = await withPartnerDb(async (db) => {
      if (
        !(
          await db.query(
            `select 1 from residual_term_schedules s where s.organization_id=$1 and s.payee_id=$2 and s.id=$3 and s.merchant_id is null`,
            [ctx.organization.id, input.payeeId, input.scheduleId],
          )
        ).rows.length
      )
        return { ok: false, error: "denied" } as const;
      const mutation = {
        requestId: input.requestId,
        scheduleId: input.scheduleId,
        termVersionId: input.termVersionId,
        expectedGeneration: input.expectedGeneration,
        reason: input.reason,
      };
      return runResidualMutation(
        db,
        { organizationId: ctx.organization.id, userId: ctx.user.id },
        { ...mutation, operation: "cancelTerm" },
      );
    });
    revalidatePath("/partners", "layout");
    revalidatePath("/merchants", "layout");
    revalidatePath("/residuals", "layout");
    return result;
  } catch {
    return { ok: false, error: "unconfirmed" } as const;
  }
}
