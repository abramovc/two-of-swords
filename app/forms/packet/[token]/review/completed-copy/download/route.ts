import { cookies } from "next/headers";
import type { NextRequest } from "next/server";

import { downloadFiservCompletedCopy } from "@/modules/online-forms/fiserv-completed-copy-access";
import { COMPLETED_COPY_COOKIE_NAME } from "@/modules/online-forms/session-tokens";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const PRIVATE_HEADERS = {
  "Cache-Control": "private, no-store",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
};

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ token: string }> },
) {
  const { token: routeToken } = await params;
  const cookieStore = await cookies();
  const rawToken = cookieStore.get(COMPLETED_COPY_COOKIE_NAME)?.value;
  if (!rawToken) {
    return new Response(null, { status: 404, headers: PRIVATE_HEADERS });
  }

  const completedCopy = await downloadFiservCompletedCopy({
    rawToken,
    routeToken,
  }).catch(() => null);
  if (!completedCopy) {
    return new Response(null, { status: 404, headers: PRIVATE_HEADERS });
  }

  return new Response(completedCopy.bytes, {
    headers: {
      ...PRIVATE_HEADERS,
      "Content-Disposition":
        "attachment; filename=\"Full-Standard-Application.pdf\"; filename*=UTF-8''Full-Standard-Application.pdf",
      "Content-Length": String(completedCopy.bytes.byteLength),
      "Content-Type": "application/pdf",
    },
  });
}
