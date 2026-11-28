import { ApplicationLevel2 } from "@/components/applications/application-level2";
import { loadApplicationDetail } from "@/modules/applications/application-detail-data";
import { toApplicationLevel2Data } from "@/modules/applications/application-level2";

export default async function ApplicationDetailsPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { application } = await loadApplicationDetail((await params).id);
  return (
    <ApplicationLevel2
      record={application}
      title={application.displayName}
      application={toApplicationLevel2Data(application)}
    />
  );
}
