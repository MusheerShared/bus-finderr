import { and, desc, gte, lte } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/db";
import { searchEvents } from "@/db/schema";
import { adminError, parseRange } from "../shared";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Privacy-safe recent searches: rounded coordinates + H3 cells only. */
export async function GET(request: Request) {
  try {
    const range = parseRange(new URL(request.url));
    const rows = await db
      .select({
        id: searchEvents.id,
        createdAt: searchEvents.createdAt,
        originType: searchEvents.originType,
        originHexId: searchEvents.originHexId,
        originLat: searchEvents.originLat,
        originLng: searchEvents.originLng,
        destType: searchEvents.destType,
        destLabel: searchEvents.destLabel,
        destLabelNorm: searchEvents.destLabelNorm,
        destHexId: searchEvents.destHexId,
        status: searchEvents.status,
        directCount: searchEvents.directCount,
        indirectCount: searchEvents.indirectCount,
        bestTotalMins: searchEvents.bestTotalMins,
        latencyMs: searchEvents.latencyMs,
        isDemo: searchEvents.isDemo,
      })
      .from(searchEvents)
      .where(
        and(
          gte(searchEvents.createdAt, new Date(`${range.from}T00:00:00Z`)),
          lte(searchEvents.createdAt, new Date(`${range.to}T23:59:59Z`)),
        ),
      )
      .orderBy(desc(searchEvents.createdAt))
      .limit(Math.min(range.limit, 100));

    return NextResponse.json({
      searches: rows.map((row) => ({
        ...row,
        createdAt: row.createdAt.toISOString(),
      })),
    });
  } catch (error) {
    return adminError(error);
  }
}
