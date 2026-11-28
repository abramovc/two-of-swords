import "server-only";
import { and, eq, inArray, sql } from "drizzle-orm";
import { getDb } from "@/db/client";
import {
  merchants,
  merchantAccounts,
  accountCrosswalks,
  merchantProducts,
} from "@/db/schema";
import type { AppContext } from "@/lib/visibility";
import { merchantVisibility } from "./access";
import { merchantDisplayName } from "./identity";
import type { MerchantAccountsView } from "./accounts";

/** Workspace authority is independent of earnings or Partner association. */
export async function readMerchantAccounts(
  merchantId: string,
  context: AppContext,
): Promise<MerchantAccountsView | null> {
  const db = getDb();
  const [merchant] = await db
    .select({
      id: merchants.id,
      authorityVersion: merchants.accountAuthorityVersion,
      legacyAccountId: merchants.legacyAccountId,
      // Keep the outer table explicit: Drizzle unqualifies interpolated columns
      // in single-table selections, which would bind the inner organization_id.
      canManage: sql<boolean>`exists(select 1 from organization_memberships m where m.organization_id=merchants.organization_id and m.user_id=${context.user.id}::uuid and m.role='admin' and m.status='active')`,
      risk: sql<{
        source: string;
        tier: string | null;
      }>`(select jsonb_build_object('source',r.source_kind,'tier',r.risk_tier) from residual_merchant_risk(${context.organization.id}::uuid) r where r.merchant_id=${merchants.id})`,
    })
    .from(merchants)
    .where(and(eq(merchants.id, merchantId), merchantVisibility(context)));
  if (!merchant) return null;
  const accounts = await db
    .select({
      id: merchantAccounts.id,
      merchantId: merchantAccounts.merchantId,
      productId: merchantAccounts.productId,
      provider: merchantAccounts.provider,
      kind: merchantAccounts.kind,
      namespace: merchantAccounts.namespace,
      identifier: merchantAccounts.identifier,
      version: merchantAccounts.version,
    })
    .from(merchantAccounts)
    .where(
      and(
        eq(merchantAccounts.merchantId, merchantId),
        eq(merchantAccounts.organizationId, context.organization.id),
      ),
    )
    .orderBy(
      merchantAccounts.provider,
      merchantAccounts.kind,
      merchantAccounts.identifier,
    );
  const references = accounts.length
    ? await db
        .select({
          id: accountCrosswalks.id,
          accountId: accountCrosswalks.accountId,
          namespace: accountCrosswalks.namespace,
          identifier: accountCrosswalks.identifier,
          version: accountCrosswalks.version,
        })
        .from(accountCrosswalks)
        .where(
          and(
            eq(accountCrosswalks.organizationId, context.organization.id),
            inArray(
              accountCrosswalks.accountId,
              accounts.map((a) => a.id),
            ),
          ),
        )
        .orderBy(accountCrosswalks.namespace, accountCrosswalks.identifier)
    : [];
  const choices = merchant.canManage
    ? await db
        .select({
          id: merchants.id,
          displayName: merchants.displayName,
          legalName: merchants.legalName,
          dbaName: merchants.dbaName,
          productId: merchantProducts.id,
          revision: merchants.operationalRevision,
        })
        .from(merchants)
        .leftJoin(
          merchantProducts,
          and(
            eq(merchantProducts.merchantId, merchants.id),
            eq(merchantProducts.organizationId, merchants.organizationId),
            eq(merchantProducts.productType, "payment_processing"),
          ),
        )
        .where(merchantVisibility(context))
        .orderBy(merchants.createdAt, merchants.id)
    : [];
  return {
    ...merchant,
    accounts: accounts.map((a) => ({
      ...a,
      kind: a.kind as "processor" | "gateway",
      references: references.filter((r) => r.accountId === a.id),
    })),
    choices: choices.map((m) => ({
      id: m.id,
      name: merchantDisplayName(m),
      productId: m.productId,
      revision: m.revision,
    })),
  };
}
