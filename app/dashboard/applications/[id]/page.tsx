import { AcknowledgeApplicationStart } from "@/components/applications/acknowledge-start";
import { ApplicationOverview } from "@/components/applications/application-overview";
import { loadApplicationDetail } from "@/modules/applications/application-detail-data";

export default async function ApplicationDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { application, organizationId, userId } = await loadApplicationDetail(
    (await params).id,
  );
  return (
    <>
      <AcknowledgeApplicationStart
        organizationId={organizationId}
        userId={userId}
        applicationId={application.id}
        recoveryRevision={`${application.completionLinkLabel}:${application.signatureRequired}`}
      />
      <ApplicationOverview application={application} />
    </>
  );
}
