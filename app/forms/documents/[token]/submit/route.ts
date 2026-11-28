import { handleDocumentPublicUploadSubmit } from "@/modules/online-forms/document-public-upload";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type PublicDocumentUploadSubmitRouteProps = {
  params: Promise<{
    token: string;
  }>;
};

export async function POST(
  _request: Request,
  { params }: PublicDocumentUploadSubmitRouteProps,
) {
  const { token } = await params;

  return handleDocumentPublicUploadSubmit({ token });
}
