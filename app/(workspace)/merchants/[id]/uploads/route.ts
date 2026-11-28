import { handleUpload, type HandleUploadBody } from "@vercel/blob/client";
import { getCurrentAppContext } from "@/lib/app-context";
import { getBlobReadWriteToken } from "@/modules/online-forms/document-storage";
import { merchantUploadAttempt } from "@/modules/merchants/documents";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await params;
    const body = (await request.json()) as HandleUploadBody;
    return Response.json(
      await handleUpload({
        body,
        request,
        token: getBlobReadWriteToken(),
        onBeforeGenerateToken: async (pathname, clientPayload, multipart) => {
          if (multipart) throw new Error("Unsupported upload");
          const payload = JSON.parse(clientPayload ?? "null");
          if (!payload || payload.merchantId !== id)
            throw new Error("Invalid scope");
          const context = await getCurrentAppContext();
          const attempt = await merchantUploadAttempt(
            {
              organizationId: context.organization.id,
              userId: context.user.id,
            },
            id,
            payload.attemptId,
          );
          if (!attempt || pathname !== attempt.storageKey)
            throw new Error("Upload unavailable");
          return {
            allowedContentTypes: [attempt.mimeType],
            maximumSizeInBytes: attempt.sizeBytes,
            validUntil: Date.now() + 15 * 60 * 1000,
            addRandomSuffix: false,
            allowOverwrite: false,
          };
        },
      }),
    );
  } catch {
    return Response.json(
      { error: "Upload could not be authorized." },
      { status: 400 },
    );
  }
}
