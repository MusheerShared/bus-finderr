import { and, asc, gte, lte } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/db";
import { dailySearchStats, searchEvents } from "@/db/schema";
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
    const sessionRows = await db
      .selectDistinct({ sessionId: searchEvents.sessionId })
      .from(searchEvents)
      .where(
        and(
          gte(searchEvents.createdAt, new Date(`${range.from}T00:00:00Z`)),
          lte(searchEvents.createdAt, new Date(`${range.to}T23:59:59Z`)),
        ),
      );
    // Daily rollups hold per-day averages/shares; weight them by that day's searches.
    const weighted = (key: keyof (typeof rows)[number]) =>
      searches
        ? rows.reduce(
            (total, row) => total + Number(row[key] ?? 0) * row.searches,
            0,
          ) / searches
        : 0;

    return NextResponse.json({
      totalSearches: searches,
      uniqueSessions: sessionRows.length,
      noRouteRate: searches ? sum("noRoute") / searches : 0,
      errorRate: searches ? sum("errors") / searches : 0,
      avgWalkStartM: weighted("avgWalkStartM"),
      avgWalkEndM: weighted("avgWalkEndM"),
      avgBestTripMins: weighted("avgBestTotalMins"),
      directShare: weighted("directShare"),
      transferShare: weighted("transferShare"),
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
