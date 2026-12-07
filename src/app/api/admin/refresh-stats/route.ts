import { NextResponse } from "next/server";
import { applyRetention, refreshStats } from "@/lib/stats";
import { adminError } from "../shared";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST() {
  try {
    const result = await refreshStats();
    return NextResponse.json(result);
  } catch (error) {
    return adminError(error);
  }
}

export async function DELETE() {
  try {
    return NextResponse.json(await applyRetention());
  } catch (error) {
    return adminError(error);
  }
}
