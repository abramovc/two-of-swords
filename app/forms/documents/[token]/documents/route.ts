import { handleDocumentPublicUploadRequest } from "@/modules/online-forms/document-public-upload";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type PublicDocumentUploadDocumentsRouteProps = {
  params: Promise<{
    token: string;
  }>;
};

export async function POST(
  request: Request,
  { params }: PublicDocumentUploadDocumentsRouteProps,
) {
  const { token } = await params;

  return handleDocumentPublicUploadRequest({
    request,
    token,
  });
}
