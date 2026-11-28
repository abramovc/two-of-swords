import "server-only";

import { canAccessFiservSignedReviewResources } from "./fiserv-signed-review";
import { readVerifiedFiservSignedReviewResource } from "./fiserv-signed-review-resources";

function contentDisposition({
  filename,
  disposition,
}: {
  filename: string;
  disposition: "inline" | "attachment";
}) {
  const safeFilename = filename.replace(/[^a-zA-Z0-9._-]/g, "-");
  return `${disposition}; filename="${safeFilename}"; filename*=UTF-8''${encodeURIComponent(safeFilename)}`;
}

export async function getFiservSignedReviewResourceResponse({
  routeToken,
  resourceId,
  disposition,
}: {
  routeToken: string;
  resourceId: string;
  disposition: "inline" | "attachment";
}, dependencies: {
  canAccess: typeof canAccessFiservSignedReviewResources;
  readResource: typeof readVerifiedFiservSignedReviewResource;
} = {
  canAccess: canAccessFiservSignedReviewResources,
  readResource: readVerifiedFiservSignedReviewResource,
}) {
  if (!(await dependencies.canAccess(routeToken))) {
    return new Response(null, { status: 404 });
  }

  let verified: Awaited<
    ReturnType<typeof readVerifiedFiservSignedReviewResource>
  >;

  try {
    verified = await dependencies.readResource(resourceId);
  } catch {
    return new Response(null, { status: 404 });
  }

  if (!verified) {
    return new Response(null, { status: 404 });
  }

  if (!(await dependencies.canAccess(routeToken))) {
    return new Response(null, { status: 404 });
  }

  return new Response(verified.bytes, {
    headers: {
      "Cache-Control": "private, no-store",
      "Content-Disposition": contentDisposition({
        filename: verified.resource.downloadFilename,
        disposition,
      }),
      "Content-Length": String(verified.bytes.byteLength),
      "Content-Type": "application/pdf",
      "Referrer-Policy": "no-referrer",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
