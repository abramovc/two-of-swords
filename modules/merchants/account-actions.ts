"use server";
import { Pool } from "@neondatabase/serverless";
import { revalidatePath } from "next/cache";
import { getCurrentAppContext } from "@/lib/app-context";
import { runResidualMutation } from "@/modules/residuals/foundation";
import { validAccountMutation, type AccountMutation } from "./accounts";

export async function saveMerchantAccountAction(input: AccountMutation) {
  if (!validAccountMutation(input))
    return { ok: false, error: "invalid" } as const;
  const context = await getCurrentAppContext();
  const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 1 });
  pool.on("error", () => undefined);
  try {
    const db = await pool.connect();
    try {
      const result = await runResidualMutation(
        db,
        { organizationId: context.organization.id, userId: context.user.id },
        input,
      );
      revalidatePath("/merchants", "layout");
      revalidatePath("/dashboard/merchants", "layout");
      if (
        !result.ok &&
        result.error === "conflict" &&
        (input.operation === "createMerchantAccount" ||
          input.operation === "correctAccount")
      ) {
        const matches = await db.query<{
          merchantId: string;
          accountId: string;
        }>(
          `select a.merchant_id as "merchantId",a.id as "accountId" from merchant_accounts a where a.organization_id=$1 and lower(a.provider)=lower($2) and a.kind=$3 and a.namespace=$4 and a.identifier=$5 and exists(select 1 from organization_memberships m where m.organization_id=a.organization_id and m.user_id=$6 and m.status='active' and m.role='admin')`,
          [
            context.organization.id,
            input.provider,
            input.kind,
            input.namespace,
            input.identifier,
            context.user.id,
          ],
        );
        return { ...result, matches: matches.rows };
      }
      return result;
    } finally {
      db.release();
    }
  } catch {
    return { ok: false, error: "unconfirmed" } as const;
  } finally {
    await pool.end().catch(() => undefined);
  }
}
