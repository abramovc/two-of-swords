import { getCurrentAppContext } from "@/lib/app-context";
import { OpportunityEntry } from "@/components/opportunities/entry";

export const metadata = { title: "New opportunity · Two of Swords" };

export default async function OpportunitiesPage() {
  const context = await getCurrentAppContext();
  return <OpportunityEntry key={`${context.organization.id}:${context.user.id}`}
    organizationId={context.organization.id} userId={context.user.id} />;
}
