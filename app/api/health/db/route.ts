import { sql } from "drizzle-orm";
import { NextResponse } from "next/server";

import { getDb } from "@/db/client";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET() {
  try {
    const db = getDb();

    await db.execute(sql`select 1`);

    return NextResponse.json({
      status: "ok",
      database: "connected"
    });
  } catch (error) {
    console.error("Database health check failed", error);

    return NextResponse.json(
      {
        status: "error",
        database: "unavailable"
      },
      { status: 500 }
    );
  }
}
