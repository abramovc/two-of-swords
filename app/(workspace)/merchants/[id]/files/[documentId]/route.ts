import { notFound } from "next/navigation";
import { getCurrentAppContext } from "@/lib/app-context";
import { readMerchantDocumentFile } from "@/modules/merchants/documents";
import {
  getPrivateDocumentAttachment,
  sanitizeDocumentFilename,
} from "@/modules/online-forms/document-storage";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string; documentId: string }> },
) {
  const { id, documentId } = await params;
  const context = await getCurrentAppContext();
  const file = await readMerchantDocumentFile(
    { organizationId: context.organization.id, userId: context.user.id },
    id,
    documentId,
  );
  if (!file) notFound();
  const blob = await getPrivateDocumentAttachment(file.storageKey);
  if (!blob || blob.statusCode !== 200) notFound();
  const name = sanitizeDocumentFilename(file.filename).replace(/"/g, "");
  return new Response(blob.stream, {
    headers: {
      "Cache-Control": "private, no-store",
      "Content-Disposition": `attachment; filename="${name}"; filename*=UTF-8''${encodeURIComponent(name)}`,
      "Content-Type": file.mimeType,
      "Content-Length": String(file.sizeBytes),
      "X-Content-Type-Options": "nosniff",
    },
  });
}
