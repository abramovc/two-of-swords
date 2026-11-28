import { partnerInspectionApi } from "@/modules/applications-api/inspection";
import { listInspectionApplications, inspectionDocuments } from "@/modules/applications-api/inspection-queries";
import { apiResponse } from "@/modules/applications-api/transport";
export const dynamic = "force-dynamic";
export async function GET(request: Request, { params }: { params: Promise<{ callerId: string; applicationId: string }> }) {
  const { callerId, applicationId } = await params;
  return partnerInspectionApi(request, callerId, async (db, target) => {
    const [application] = await listInspectionApplications(db, target, applicationId);
    return apiResponse({ application, documents: await inspectionDocuments(db, target, applicationId) });
  });
}
