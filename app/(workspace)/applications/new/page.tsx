import { ApplicationEntry } from "@/components/applications/application-entry";
import { getCurrentAppContext } from "@/lib/app-context";
import { applicationEntryQuery } from "@/modules/applications/new-application-entry";

export const metadata = { title: "New application · Applications" };

export default async function NewApplicationPage({ searchParams }: {
  searchParams: Promise<{ name?: string | string[]; signature?: string | string[] }>;
}) {
  const [context, query] = await Promise.all([getCurrentAppContext(), searchParams]);
  const initial = applicationEntryQuery(query);
  return <ApplicationEntry key={`${context.organization.id}:${context.user.id}:${initial.name}:${initial.signature}`}
    organizationId={context.organization.id} userId={context.user.id}
    initialName={initial.name} initialSignature={initial.signature} />;
}
