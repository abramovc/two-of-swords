import { notFound } from "next/navigation";
import { getCurrentAppContext } from "@/lib/app-context";
import { OpportunityNotes } from "@/components/opportunities/notes";
import { getOpportunityForActor } from "@/modules/opportunities/queries";
import { readOpportunityNotes } from "@/modules/opportunities/notes";
import { createOpportunityNoteAction } from "@/modules/opportunities/actions";
import { checkOpportunityApplication } from "@/modules/opportunities/materialization";
import { workingOpportunityReference, parseOpportunityWorkingState } from "@/modules/opportunities/working-state";
import { correlatedOpportunityName } from "@/modules/opportunities/correlation";

export const metadata = { title: "Opportunity Notes · Two of Swords" };

export default async function OpportunityNotesPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const context = await getCurrentAppContext();
  const actor = { organizationId: context.organization.id, userId: context.user.id };
  const opportunity = await getOpportunityForActor(actor, id);
  if (!opportunity) notFound();
  const notes = await readOpportunityNotes(actor, id);
  const application = opportunity.linkedApplicationId ? await checkOpportunityApplication(actor, id) : null;
  if (application?.kind === "denied") notFound();
  const state = parseOpportunityWorkingState(opportunity.workingState);
  const reference = workingOpportunityReference(opportunity, state);
  const name = correlatedOpportunityName(reference.Business.find((row) => row.id === "business_legal_name")?.value, !!state.fields.business_legal_name, opportunity.correlation);
  return <OpportunityNotes key={`${actor.organizationId}:${actor.userId}:${id}`} noteScope={`${actor.organizationId}:${actor.userId}:opportunity:${id}`} opportunityId={id} name={name} notes={notes}
    editable={!opportunity.linkedApplicationId}
    applicationHref={application?.kind === "linked" && application.application.accessible ? `/applications/${application.application.id}` : undefined}
    saveAction={createOpportunityNoteAction.bind(null, id)} />;
}
