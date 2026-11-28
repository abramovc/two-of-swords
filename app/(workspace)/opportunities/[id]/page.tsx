import { OpportunityWorkspaceRoute } from "@/modules/opportunities/workspace-route";
export const maxDuration = 300;
export const metadata = { title: "Opportunity · Two of Swords" };
export default async function OpportunityPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return <OpportunityWorkspaceRoute id={(await params).id} />;
}
