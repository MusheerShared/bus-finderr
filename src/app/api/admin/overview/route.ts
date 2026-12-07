import { and, asc, gte, lte } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/db";
import { dailySearchStats } from "@/db/schema";
import { adminError, parseRange } from "../shared";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const range = parseRange(new URL(request.url));
    const rows = await db
      .select()
      .from(dailySearchStats)
      .where(
        and(
          gte(dailySearchStats.day, range.from),
          lte(dailySearchStats.day, range.to),
        ),
      )
      .orderBy(asc(dailySearchStats.day));

    const sum = (key: keyof (typeof rows)[number]) =>
      rows.reduce((total, row) => total + Number(row[key] ?? 0), 0);
    const searches = sum("searches");
    const direct = sum("directShare") * searches;
    const transfer = sum("transferShare") * searches;

    return NextResponse.json({
      totalSearches: searches,
      uniqueSessions: sum("uniqueSessions"),
      noRouteRate: searches ? sum("noRoute") / searches : 0,
      errorRate: searches ? sum("errors") / searches : 0,
      avgWalkStartM: searches ? sum("avgWalkStartM") / searches : 0,
      avgWalkEndM: searches ? sum("avgWalkEndM") / searches : 0,
      avgBestTripMins: searches ? sum("avgBestTotalMins") / searches : 0,
      directShare: searches ? direct / searches : 0,
      transferShare: searches ? transfer / searches : 0,
      series: rows.map((row) => ({
        day: row.day,
        searches: row.searches,
        noRoute: row.noRoute,
      })),
    });
  } catch (error) {
    return adminError(error);
  }
}
