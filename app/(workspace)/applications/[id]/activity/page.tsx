import { ApplicationOverview } from "@/components/applications/application-overview";
import { loadApplicationDetail } from "@/modules/applications/application-detail-data";
export default async function ApplicationActivityPage({ params }: { params: Promise<{ id: string }> }) {
  const { application } = await loadApplicationDetail((await params).id);
  return <ApplicationOverview application={application} tab="activity" />;
}
