import { getCurrentAppContext } from "@/lib/app-context";
import { withPartnerDb } from "@/modules/partners/database";
import {
  readOriginal,
  originalBytes,
} from "@/modules/residuals/intake-storage";
import { validMonth } from "@/modules/residuals/intake-contracts";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET(
  _: Request,
  { params }: { params: Promise<{ month: string; artifactId: string }> },
) {
  const p = await params,
    month = p.month + "-01";
  if (!validMonth(month)) return new Response(null, { status: 404 });
  const ctx = await getCurrentAppContext(),
    actor = { organizationId: ctx.organization.id, userId: ctx.user.id };
  return withPartnerDb(async (db) => {
    const row = await readOriginal(db, actor, p.artifactId, month);
    if (!row || row.status !== "committed")
      return new Response(null, { status: 404 });
    try {
      const bytes = await originalBytes(row);
      if (!bytes) return new Response(null, { status: 503 });
      const current = await readOriginal(db, actor, p.artifactId, month);
      if (!current || current.status !== "committed")
        return new Response(null, { status: 404 });
      return new Response(new Uint8Array(bytes), {
        headers: {
          "Cache-Control": "private, no-store",
          "Content-Type": row.mime_type,
          "X-Content-Type-Options": "nosniff",
          "Content-Length": String(bytes.length),
          "Content-Disposition": `attachment; filename="original"; filename*=UTF-8''${encodeURIComponent(row.filename)}`,
        },
      });
    } catch {
      return new Response(null, {
        status: 503,
        headers: { "Cache-Control": "private, no-store" },
      });
    }
  });
}
