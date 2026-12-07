import { NextResponse } from "next/server";
import { applyRetention, refreshStats } from "@/lib/stats";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("x-cron-secret") !== secret) {
    return NextResponse.json(
      { error: { code: "unauthorized", message: "Invalid cron secret." } },
      { status: 401 },
    );
  }
  try {
    const result = await refreshStats();
    await applyRetention();
    return NextResponse.json(result);
  } catch (error) {
    return NextResponse.json(
      {
        error: {
          code: "internal",
          message:
            error instanceof Error ? error.message.slice(0, 200) : "Failed",
        },
      },
      { status: 500 },
    );
  }
}
