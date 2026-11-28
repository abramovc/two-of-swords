import { isSandboxWorkspace } from "@/lib/sandbox-workspace";
import { notFound } from "next/navigation";
import { ApplicationInspection } from "@/components/partner-access/application-inspection";
import { UUID } from "@/modules/applications-api/input";
export const dynamic = "force-dynamic";
export default async function InspectionPage({ params, searchParams }: {
  params: Promise<{ callerId: string; record?: string[] }>; searchParams: Promise<Record<string,string | string[] | undefined>>;
}) {
  const { callerId, record = [] } = await params;
  const query = await searchParams;
  if (!UUID.test(callerId) || record.length > 2 || (record[0] && !UUID.test(record[0])) ||
      (record.length === 2 && record[1] !== "details") || Object.keys(query).some(key => key !== "inspection") ||
      (query.inspection !== undefined && query.inspection !== "1")) notFound();
  // No record data in SSR/RSC. Each tab authenticates its own scoped API reads.
  return <ApplicationInspection sandboxWorkspace={isSandboxWorkspace()} callerId={callerId} applicationId={record[0]} details={record[1] === "details"}
    mode={query.inspection === "1" ? "inspection" : "partner"} />;
}
