import { OpportunityWorkspaceRoute } from "@/modules/opportunities/workspace-route";
export const maxDuration = 300;
export const metadata = { title: "Opportunity Details · Two of Swords" };
export default async function OpportunityDetailsPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return <OpportunityWorkspaceRoute id={(await params).id} details />;
}
