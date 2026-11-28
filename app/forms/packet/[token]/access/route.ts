import { NextRequest, NextResponse } from "next/server";
import { getReissuedPacketSessionCredential } from "@/modules/online-forms/reissued-packet-access";
import { getPublicSessionCookieName } from "@/modules/online-forms/session-tokens";
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const query = request.nextUrl.searchParams;
  const validQuery = [...query.keys()].every(k => k === "view") && query.getAll("view").length <= 1 &&
    [null, "review"].includes(query.get("view"));
  const credential = validQuery ? await getReissuedPacketSessionCredential(token).catch(() => null) : null;
  const path = `/forms/packet/${encodeURIComponent(token)}`;
  const response = NextResponse.redirect(new URL(credential ? path + (query.get("view") === "review" ? "/review" : "") : "/forms/unavailable", request.url));
  response.headers.set("Cache-Control", "no-store");
  response.headers.set("Referrer-Policy", "no-referrer");
  if (credential) response.cookies.set({ name: getPublicSessionCookieName(`packet/${token}`), value: credential.token,
    httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path, expires: credential.expiresAt });
  return response;
}
