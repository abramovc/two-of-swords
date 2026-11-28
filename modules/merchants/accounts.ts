import type { ResidualMutation } from "@/modules/residuals/foundation";

export type AccountCreation = {
  operation: "createMerchantAccount";
  merchant:
    | { id: string; expectedRevision: number }
    | { displayName: string; tier: "low" | "moderate" | "high" | null };
  provider: string;
  kind: "processor" | "gateway";
  namespace: string;
  identifier: string;
  reason: string;
  evidence: { source: string };
};
export type AccountFoundationMutation =
  | AccountCreation
  | {
      operation: "linkLegacyAccount";
      merchantId: string;
      accountId: string;
      expectedRevision: number;
      expectedVersion: number;
      reason: string;
      evidence: { source: string };
    }
  | {
      operation: "setAccountReference";
      accountId: string;
      referenceId: string | null;
      expectedVersion: number;
      namespace: string;
      identifier: string;
      reason: string;
      evidence: { source: string };
    };
export type AccountMutation = { requestId: string } & (
  | AccountFoundationMutation
  | Extract<
      ResidualMutation,
      { operation: "correctAccount" | "clearLegacyMid" | "setIntakeRisk" }
    >
);
export type AccountView = {
  id: string;
  merchantId: string;
  productId: string;
  provider: string;
  kind: "processor" | "gateway";
  namespace: string;
  identifier: string;
  version: number;
  references: {
    id: string;
    namespace: string;
    identifier: string;
    version: number;
  }[];
};
export type MerchantAccountsView = {
  accounts: AccountView[];
  canManage: boolean;
  authorityVersion: number;
  legacyAccountId: string | null;
  risk: { source: string; tier: string | null };
  choices: {
    id: string;
    name: string;
    productId: string | null;
    revision: number;
  }[];
};
export const uuid = (v: unknown): v is string =>
  typeof v === "string" &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    v,
  );
const text = (v: unknown, max = 500) =>
  typeof v === "string" && v.trim().length > 0 && v.length <= max;
const revision = (v: unknown) => Number.isSafeInteger(v) && (v as number) >= 0;
const tier = (v: unknown) =>
  v === null || v === "low" || v === "moderate" || v === "high";
/** Validate untrusted action input without normalizing any financial identifier. */
export function validAccountMutation(v: AccountMutation): boolean {
  if (!v || !uuid(v.requestId)) return false;
  if (v.operation === "setIntakeRisk") {
    return uuid(v.merchantId) && revision(v.expectedRevision) && tier(v.tier) &&
      (v.reason === undefined || text(v.reason, 2000));
  }
  if (!text(v.reason, 2000)) return false;
  if (v.operation === "clearLegacyMid")
    return (
      uuid(v.merchantId) &&
      revision(v.expectedRevision)
    );
  if (!v.evidence || !text(v.evidence.source, 2000)) return false;
  if (v.operation === "linkLegacyAccount")
    return (
      uuid(v.merchantId) &&
      uuid(v.accountId) &&
      revision(v.expectedRevision) &&
      revision(v.expectedVersion)
    );
  if (!text(v.identifier) || !text(v.namespace)) return false;
  if (v.operation === "setAccountReference")
    return (
      uuid(v.accountId) &&
      (v.referenceId === null || uuid(v.referenceId)) &&
      revision(v.expectedVersion)
    );
  if (
    v.operation !== "createMerchantAccount" &&
    v.operation !== "correctAccount"
  )
    return false;
  if (!text(v.provider) || (v.kind !== "processor" && v.kind !== "gateway"))
    return false;
  if (v.operation === "correctAccount")
    return (
      uuid(v.accountId) &&
      uuid(v.merchantId) &&
      (v.productId === null || uuid(v.productId)) &&
      revision(v.expectedVersion)
    );
  return (
    !!v.merchant &&
    typeof v.merchant === "object" &&
    !Array.isArray(v.merchant) &&
    ("id" in v.merchant
      ? uuid(v.merchant.id) && revision(v.merchant.expectedRevision)
      : text(v.merchant.displayName) && tier(v.merchant.tier))
  );
}
export const accountSummary = (accounts: AccountView[]) =>
  ["processor", "gateway"]
    .map((kind) => {
      const count = accounts.filter((a) => a.kind === kind).length;
      return `${count} ${kind} account${count === 1 ? "" : "s"}`;
    })
    .join(" · ");
