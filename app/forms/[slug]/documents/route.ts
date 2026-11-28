import { handlePublicSubmissionDocumentUpload } from "@/modules/online-forms/public-document-upload";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type PublicSubmissionDocumentsRouteProps = {
  params: Promise<{
    slug: string;
  }>;
};

export async function POST(
  request: Request,
  { params }: PublicSubmissionDocumentsRouteProps,
) {
  const { slug } = await params;

  return handlePublicSubmissionDocumentUpload({
    request,
    contextKey: slug,
  });
}
