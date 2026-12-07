import { and, eq, gte, lte } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/db";
import { dailyStopUsage, stops } from "@/db/schema";
import { adminError, parseRange } from "../shared";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const range = parseRange(new URL(request.url));
    const rows = await db
      .select({
        stopId: dailyStopUsage.stopId,
        name: stops.name,
        boardings: dailyStopUsage.boardings,
        alightings: dailyStopUsage.alightings,
        nearestSearches: dailyStopUsage.nearestSearches,
      })
      .from(dailyStopUsage)
      .innerJoin(stops, eq(dailyStopUsage.stopId, stops.id))
      .where(
        and(
          gte(dailyStopUsage.day, range.from),
          lte(dailyStopUsage.day, range.to),
        ),
      );

    const byStop = new Map<
      number,
      {
        stopId: number;
        name: string;
        boardings: number;
        alightings: number;
        nearestSearches: number;
      }
    >();
    for (const row of rows) {
      const entry = byStop.get(row.stopId) ?? { ...row };
      entry.boardings += row.boardings;
      entry.alightings += row.alightings;
      entry.nearestSearches += row.nearestSearches;
      byStop.set(row.stopId, entry);
    }
    return NextResponse.json({
      stops: [...byStop.values()]
        .sort((a, b) => b.nearestSearches - a.nearestSearches)
        .slice(0, range.limit),
    });
  } catch (error) {
    return adminError(error);
  }
}
