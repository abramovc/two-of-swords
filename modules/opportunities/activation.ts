import "server-only";
import { sql, type SQL } from "drizzle-orm";
import { isOpportunityUuid } from "./intake";

export type ProductionCapability = "autocomplete" | "enrichment" | "reconciliation";
export type ExecutionScope = { organizationId: string; opportunityId: string; reconciliation?: boolean };
type ApprovedOpportunity = { organizationId: string; opportunityId: string; enrichment?: boolean; reconciliation?: boolean };
type Approval = { expiresAt: string; opportunities: ApprovedOpportunity[]; autocomplete: { organizationId: string; userId: string; queries: string[] }[] };
const flags: Record<ProductionCapability, string> = {
  autocomplete: "OPPORTUNITY_PRODUCTION_AUTOCOMPLETE_ENABLED",
  enrichment: "OPPORTUNITY_PRODUCTION_ENRICHMENT_ENABLED",
  reconciliation: "OPPORTUNITY_PRODUCTION_RECONCILIATION_ENABLED",
};
export const isOpportunityProduction = () => process.env.VERCEL_ENV === "production";
// Presence explicitly opts into operational containment. Empty, malformed or
// expired scope must stay contained, never fall through to ordinary execution.
const containmentConfigured = () => process.env.OPPORTUNITY_PRODUCTION_SCOPE !== undefined;

/** Server-owned, expiring approval scope. Missing/malformed scope never grants access.
 * Configuration is populated only under separately scoped operational authority. */
function approval(): Approval | null {
  try {
    const raw = process.env.OPPORTUNITY_PRODUCTION_SCOPE;
    if (!raw || raw.length > 16000) return null;
    const value = JSON.parse(raw);
    if (!value || typeof value.expiresAt !== "string" || !(Date.parse(value.expiresAt) > Date.now()) ||
      !Array.isArray(value.opportunities) || value.opportunities.length > 100 ||
      !Array.isArray(value.autocomplete) || value.autocomplete.length > 100) return null;
    if (!value.opportunities.every((v: ApprovedOpportunity) => v && isOpportunityUuid(v.organizationId) && isOpportunityUuid(v.opportunityId)) ||
      !value.autocomplete.every((v: Approval["autocomplete"][number]) => v && isOpportunityUuid(v.organizationId) && isOpportunityUuid(v.userId) &&
        Array.isArray(v.queries) && v.queries.length <= 100 && v.queries.every(q => typeof q === "string" && q.length >= 3 && q.length <= 2000))) return null;
    return value;
  } catch { return null; }
}
export function productionActivationEnabled(capability: ProductionCapability) {
  if (!isOpportunityProduction()) return true;
  if (process.env.OPPORTUNITY_PRODUCTION_STOPPED === "1") return false;
  // All capabilities are normal Product functionality. Legacy enable flags
  // narrow explicit canary containment only; they are not Product switches.
  return !containmentConfigured() || (process.env[flags[capability]] === "1" && approval() !== null);
}
function approvedOpportunities(capability: Exclude<ProductionCapability, "autocomplete">, reconciliation = false) {
  if (!productionActivationEnabled(capability) || (reconciliation && !productionActivationEnabled("reconciliation"))) return [];
  return (approval()?.opportunities ?? []).filter(v => (!reconciliation || v.reconciliation === true) &&
    (capability === "enrichment" ? v.enrichment === true : v.reconciliation === true));
}
export function executionAllowed(capability: Exclude<ProductionCapability, "autocomplete">, scope?: ExecutionScope) {
  if (!isOpportunityProduction()) return true;
  if (!scope || !productionActivationEnabled(capability) || (scope.reconciliation && !productionActivationEnabled("reconciliation"))) return false;
  if (!containmentConfigured()) return true;
  return approvedOpportunities(capability, scope.reconciliation).some(v => v.organizationId === scope.organizationId && v.opportunityId === scope.opportunityId);
}
/** Included in native locked claims/selection; scope does not replace native authority. */
export function activationSql(capability: Exclude<ProductionCapability, "autocomplete">, organization: SQL, opportunity: SQL, reconciliation = false): SQL {
  if (!isOpportunityProduction()) return sql`true`;
  if (!productionActivationEnabled(capability) || (reconciliation && !productionActivationEnabled("reconciliation"))) return sql`false`;
  if (!containmentConfigured()) return sql`true`;
  const scopes = approvedOpportunities(capability, reconciliation).map(v => sql`(${organization} = ${v.organizationId}::uuid and ${opportunity} = ${v.opportunityId}::uuid)`);
  const expiresAt = approval()?.expiresAt;
  return scopes.length && expiresAt ? sql`(clock_timestamp() < ${expiresAt}::timestamptz and (${sql.join(scopes, sql` or `)}))` : sql`false`;
}

/** Legacy acquisition recovery is a separately authorized operation. Unlike
 * ordinary Product execution, absence of containment does not authorize it. */
export function legacyMiddeskRecoverySql(organization: SQL, opportunity: SQL) {
  if (!isOpportunityProduction()) return sql`true`;
  return process.env.OPPORTUNITY_PRODUCTION_MIDDESK_RECOVERY_ENABLED === "1" && containmentConfigured()
    ? activationSql("enrichment", organization, opportunity, true) : sql`false`;
}
export function autocompleteAllowed(actor: { organizationId: string; userId: string } | undefined, query: string) {
  if (!isOpportunityProduction()) return true;
  return !!actor && productionActivationEnabled("autocomplete") && (!containmentConfigured() || !!approval()?.autocomplete.some(v =>
    v.organizationId === actor.organizationId && v.userId === actor.userId && v.queries.includes(query)));
}

export type MiddeskTarget = { account: string; environment: string };
export type MiddeskAccess = ExecutionScope & { target: MiddeskTarget; executionId: string };
export function opportunityMiddeskTarget(): MiddeskTarget {
  return { account: "payline-data", environment: isOpportunityProduction() ? "live" : "sandbox" };
}
export function matchesMiddeskTarget(target: MiddeskTarget) {
  const selected = opportunityMiddeskTarget();
  return target.account === selected.account && target.environment === selected.environment;
}
const prefixes = { autocomplete: "MIDDESK_AUTOCOMPLETE", enrichment: "MIDDESK_BUSINESS_ENRICHMENT" } as const;
export function middeskConfiguration(capability: keyof typeof prefixes) {
  const target = opportunityMiddeskTarget(), live = target.environment === "live", prefix = prefixes[capability];
  const key = process.env[`${prefix}_${live ? "LIVE" : "TEST"}_KEY`];
  if (!productionActivationEnabled(capability) || !key?.startsWith(`${capability === "autocomplete" ? "pk" : "mk"}_${live ? "live" : "test"}_`) ||
    (capability !== "autocomplete" && process.env[`${prefix}_ACCOUNT`] !== target.account)) return null;
  return { ...target, key, endpoint: `https://${live ? "api" : "api-sandbox"}.middesk.com/v1` };
}
/** Recheck the Business target and execution authority for every HTTP request. */
export function middeskConnection(capability: "enrichment", access?: MiddeskAccess) {
  const connection = middeskConfiguration(capability);
  if (!connection || (access && !matchesMiddeskTarget(access.target)) || !executionAllowed(capability, access)) throw new Error("Provider unavailable");
  return connection;
}
