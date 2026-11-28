import { getFiservSignedReviewResourceResponse } from "@/modules/online-forms/fiserv-signed-review-resource-response";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(
  _request: Request,
  {
    params,
  }: {
    params: Promise<{ token: string; resourceId: string }>;
  },
) {
  const { token, resourceId } = await params;

  return getFiservSignedReviewResourceResponse({
    routeToken: token,
    resourceId,
    disposition: "attachment",
  });
}
