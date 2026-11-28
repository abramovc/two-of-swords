import { notFound } from "next/navigation";
import { Inter } from "next/font/google";
import { getCurrentAppContext } from "@/lib/app-context";
import { AcknowledgeOpportunityStart } from "@/components/opportunities/acknowledge-start";
import { OpportunityWorkspace } from "@/components/opportunities/workspace";
import { OpportunityLevel2 } from "@/components/opportunities/level2";
import { readOpportunityWorkspace } from "./workspace-data";
import {
  changeOpportunityFieldAction,
  materializeOpportunityAction,
  checkOpportunityApplicationAction,
  readOpportunityWorkspaceAction,
  readOpportunityEvidenceAction,
  changeOpportunityOperationAction,
  createOpportunityNoteAction,
} from "./actions";
const inter = Inter({ subsets: ["latin"], display: "swap" });
export async function OpportunityWorkspaceRoute({
  id,
  details = false,
  activity = false,
}: {
  id: string;
  details?: boolean;
  activity?: boolean;
}) {
  const context = await getCurrentAppContext();
  const actor = {
    organizationId: context.organization.id,
    userId: context.user.id,
  };
  // One bounded retry accommodates publication between the fenced reads.
  const data =
    (await readOpportunityWorkspace(actor, id)) ??
    (await readOpportunityWorkspace(actor, id));
  if (!data) notFound();
  const actions = {
    save: changeOpportunityFieldAction.bind(null, id),
    create: materializeOpportunityAction.bind(null, id),
    check: checkOpportunityApplicationAction.bind(null, id),
    read: readOpportunityWorkspaceAction.bind(null, id),
    evidence: readOpportunityEvidenceAction.bind(null, id),
    operate: changeOpportunityOperationAction.bind(null, id),
    note: createOpportunityNoteAction.bind(null, id),
  };
  return (
    <div className={inter.className}>
      <AcknowledgeOpportunityStart {...actor} opportunityId={id} />
      {details ? (
        <OpportunityLevel2 key={id} initial={data} actions={actions} />
      ) : (
        <OpportunityWorkspace tab={activity ? "activity" : "overview"} key={`${actor.organizationId}:${actor.userId}:${id}`} noteScope={`${actor.organizationId}:${actor.userId}:opportunity:${id}`} initial={data} actions={actions} />
      )}
    </div>
  );
}
