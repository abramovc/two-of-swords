import { getPacketCompletionContextKey } from "@/modules/online-forms/public-paths";
import { handlePublicSubmissionDocumentUpload } from "@/modules/online-forms/public-document-upload";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type PublicPacketSubmissionDocumentsRouteProps = {
  params: Promise<{
    token: string;
  }>;
};

export async function POST(
  request: Request,
  { params }: PublicPacketSubmissionDocumentsRouteProps,
) {
  const { token } = await params;

  return handlePublicSubmissionDocumentUpload({
    request,
    contextKey: getPacketCompletionContextKey(token),
  });
}
