import {
  NextRequest,
  NextResponse,
} from "next/server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  // Retired completion credentials never resolve or restore a session.
  return NextResponse.redirect(new URL("/forms/unavailable", request.url));
}
