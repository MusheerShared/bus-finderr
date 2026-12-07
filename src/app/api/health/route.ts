import { sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/db";
import { getOrsEnv } from "@/lib/ors/env";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  let database: "ok" | "unavailable" = "unavailable";
  try {
    await db.execute(sql`select 1`);
    database = "ok";
  } catch {
    // Reported without exposing the connection string.
  }
  const ors = getOrsEnv();
  return NextResponse.json(
    {
      status: database === "ok" ? "ok" : "degraded",
      database,
      navigation: ors.enabled ? "enabled" : "disabled",
    },
    { status: database === "ok" ? 200 : 503 },
  );
}
