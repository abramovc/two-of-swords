import "server-only";
import { readRegistrationRecovery } from "./registration-recovery-read";
import { createHash } from "node:crypto";
import { sql } from "drizzle-orm";
import { getDb } from "@/db/client";
import {
  getOpportunityForActor,
  opportunityVisibility,
  type OpportunityActor,
  type OpportunityDb,
} from "./queries";
import {
  canonicalResponseColumns,
  parseCanonicalPin,
  projectCanonicalReports,
  type CanonicalResponse,
} from "./middesk-evidence";
import { readEnrichmentEvidence, type EnrichmentObservation } from "./enrichment-view";
import {
  reportedEvidence,
  validEvidenceRequest,
  type EvidenceRequest,
} from "./reported-evidence";

/** Passive view of the exact publication, including historical Opportunities.
 * No producer/activation/recovery calls; raw bodies never leave this module. */
export async function readReportedEvidence(
  actor: OpportunityActor,
  id: string,
  db: OpportunityDb = getDb(),
  request?: EvidenceRequest,
) {
  if (request !== undefined && !validEvidenceRequest(request)) return null;
  const before = await getOpportunityForActor(actor, id, db);
  if (!before) return null;
  const { rows } = await db.execute<{
    id: string;
    evidence: unknown;
    businessId: string | null;
  }>(sql`
    select execution.id, execution.evidence, execution.business_id as "businessId"
    from opportunities opportunity
    join opportunity_business_enrichments execution on execution.opportunity_id = opportunity.id and execution.organization_id = opportunity.organization_id
    where opportunity.id = ${id}::uuid and ${opportunityVisibility(actor)}`);
  const publication = rows[0];
  let recoveryChecked = false;
  let recovery: Awaited<ReturnType<typeof readRegistrationRecovery>> = null;
  let registrationSupplement: ReturnType<typeof projectCanonicalReports> | null = null;
  let recoveredAt: Record<string, string> = {};
  let evidence = readEnrichmentEvidence(publication?.evidence);
  let displayLimitedKinds: EnrichmentObservation["kind"][] = [];
  const raw = publication?.evidence as { canonical?: unknown } | null;
  if (raw?.canonical != null) {
    const pin = parseCanonicalPin(raw.canonical);
    if (
      pin.acquisitionId !== publication.id ||
      pin.responseIds.length > 2000 ||
      !publication.businessId
    )
      throw new Error("Business reports unavailable");
    if (pin.status === "partial" && before.research?.settled && !before.linkedApplicationId) {
      recoveryChecked = true;
      recovery = await readRegistrationRecovery(actor, id, publication.id, db);
    }
    const responseIds = [...new Set([...pin.responseIds, ...(recovery?.responseIds ?? [])])];
    if (responseIds.length > 2000) throw new Error("Business reports unavailable");
    const responses = await db.execute<CanonicalResponse>(sql`
      select ${canonicalResponseColumns}
      from opportunities opportunity
      join opportunity_business_enrichments execution on execution.opportunity_id = opportunity.id and execution.organization_id = opportunity.organization_id
      join opportunity_middesk_acquisitions acquisition on acquisition.id = execution.id
        and acquisition.enrichment_id = execution.id and acquisition.opportunity_id = opportunity.id
        and acquisition.organization_id = opportunity.organization_id and acquisition.account = execution.account
        and acquisition.environment = execution.environment and acquisition.business_id = execution.business_id
      join opportunity_middesk_responses response on response.acquisition_id = acquisition.id
      where opportunity.id = ${id}::uuid and ${opportunityVisibility(actor)}
        and execution.id = ${pin.acquisitionId}::uuid and execution.published_at is not null
        and execution.evidence = ${JSON.stringify(publication.evidence)}::jsonb
        and response.id in (${sql.join(
          responseIds.map((responseId) => sql`${responseId}::uuid`),
          sql`, `,
        )})
      order by response.received_at, response.id`);
    if (
      responses.rows.length !== responseIds.length ||
      responseIds.some(
        (responseId) => !responses.rows.some((r) => r.id === responseId),
      )
    )
      throw new Error("Business reports unavailable");
    ({ evidence, displayLimitedKinds } = projectCanonicalReports(
      { pin, responses: responses.rows.filter(r => pin.responseIds.includes(r.id)) },
      publication.businessId,
    ));
    const registrationResponses = responses.rows.filter(r => recovery?.responseIds.includes(r.id));
    const supplemental = registrationResponses.filter(r => !pin.responseIds.includes(r.id));
    if (registrationResponses.length) {
      // Restrict the exception to registration pages of this exact Business.
      // No recovered formation/address/person/website facts enter other groups.
      if (registrationResponses.some(r => r.surface !== "graphql" || r.request.connection !== "registrations" ||
        r.httpStatus !== 200 || r.diagnostic) || supplemental.some(r =>
          !Number.isFinite(Date.parse(r.receivedAt)) || Date.parse(r.receivedAt) < Date.parse(recovery!.publishedAt))) throw new Error("Registration recovery unavailable");
      registrationSupplement = projectCanonicalReports({
        pin: { ...pin, status: recovery!.complete ? "complete" : "partial", diagnostic: null,
          responseIds: registrationResponses.map(r => r.id) }, responses: registrationResponses,
      }, publication.businessId);
      recoveredAt = Object.fromEntries(supplemental.map(r => [r.id, r.receivedAt]));
    }
  }
  const key = createHash("sha256").update(JSON.stringify([publication ?? null, recovery])).digest("hex");
  if (request && request.key !== key) return null;
  if (recoveryChecked && JSON.stringify(await readRegistrationRecovery(actor, id, publication.id, db)) !== JSON.stringify(recovery)) return null;
  const after = await getOpportunityForActor(actor, id, db);
  if (
    !after ||
    after.workingRevision !== before.workingRevision ||
    after.operationalRevision !== before.operationalRevision ||
    after.linkedApplicationId !== before.linkedApplicationId ||
    JSON.stringify(after.research) !== JSON.stringify(before.research)
  )
    return null;
  const result = reportedEvidence(evidence, key, request, displayLimitedKinds);
  if (registrationSupplement) {
    const registrationEvidence = {
      version: 2 as const,
      observations: [...(evidence?.observations ?? []), ...registrationSupplement.evidence.observations].filter(o => ["registration", "registered_role"].includes(o.kind)),
      // Recovery completeness applies only to registration pagination. Other
      // categories keep the original publication's limitations and values.
      limitations: [...registrationSupplement.evidence.limitations,
        ...(evidence?.limitations.filter(l => ["Registration evidence is malformed", "Registered role evidence is malformed"].includes(l)) ?? [])],
    };
    const supplement = reportedEvidence(registrationEvidence, key, request,
      [...displayLimitedKinds, ...registrationSupplement.displayLimitedKinds], recoveredAt);
    result.groups.registrations = supplement.groups.registrations;
    result.standingConcern = supplement.standingConcern;
  }
  if (
    request &&
    request.offset >= Math.max(1, result.groups[request.group].total)
  )
    return null;
  return result;
}
