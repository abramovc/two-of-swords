import { OpportunityQueue } from "@/components/opportunities/queue";
import { readOpportunityQueueAction, changeOpportunityOperationAction } from "@/modules/opportunities/actions";

export const metadata = { title: "Opportunities · Two of Swords" };

export default async function OpportunitiesPage() {
  return <div className="min-h-full min-w-0 bg-white"><OpportunityQueue initial={await readOpportunityQueueAction()} readAction={readOpportunityQueueAction} changeAction={changeOpportunityOperationAction} /></div>;
}
