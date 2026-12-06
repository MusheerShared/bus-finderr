import { NextResponse } from "next/server";
import { budgetStatus } from "@/lib/ors/budget";
import { getOrsEnv } from "@/lib/ors/env";

export const runtime = "nodejs";

/** Reports configuration and budget only — never the key or user data. */
export async function GET() {
  const env = getOrsEnv();
  const budget = budgetStatus();
  return NextResponse.json({
    enabled: env.enabled,
    keyConfigured: env.keyConfigured,
    baseUrl: env.baseUrl,
    budget,
  });
}
