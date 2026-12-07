import { and, eq, gte, lte } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/db";
import {
  dailyOdFlows,
  dailyPlaceStats,
  dailyRouteStats,
  dailySearchStats,
  dailyStopUsage,
  stops,
  unmetDemandCells,
} from "@/db/schema";
import { adminError, csv, parseRange } from "../shared";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const range = parseRange(url);
    const dataset = url.searchParams.get("dataset") ?? "overview";
    let rows: Array<Record<string, string | number | null>> = [];

    if (dataset === "overview") {
      const data = await db
        .select()
        .from(dailySearchStats)
        .where(
          and(
            gte(dailySearchStats.day, range.from),
            lte(dailySearchStats.day, range.to),
          ),
        );
      rows = data.map((row) => ({
        day: row.day,
        searches: row.searches,
        sessions: row.uniqueSessions,
        no_route: row.noRoute,
        avg_walk_start_m: row.avgWalkStartM,
        avg_walk_end_m: row.avgWalkEndM,
      }));
    } else if (dataset === "places") {
      const data = await db
        .select()
        .from(dailyPlaceStats)
        .where(
          and(
            gte(dailyPlaceStats.day, range.from),
            lte(dailyPlaceStats.day, range.to),
          ),
        );
      rows = data.map((row) => ({
        day: row.day,
        label: row.destLabelNorm,
        hex: row.destHexId,
        searches: row.searches,
      }));
    } else if (dataset === "routes") {
      const data = await db
        .select()
        .from(dailyRouteStats)
        .where(
          and(
            gte(dailyRouteStats.day, range.from),
            lte(dailyRouteStats.day, range.to),
          ),
        );
      rows = data.map((row) => ({
        day: row.day,
        route: row.routeNo,
        hour: row.hour,
        weekday: row.weekday,
        views: row.views,
        selections: row.selections,
      }));
    } else if (dataset === "od") {
      const data = await db
        .select()
        .from(dailyOdFlows)
        .where(
          and(
            gte(dailyOdFlows.day, range.from),
            lte(dailyOdFlows.day, range.to),
          ),
        );
      rows = data.map((row) => ({
        day: row.day,
        origin_hex: row.originHexId,
        dest_hex: row.destHexId,
        searches: row.searches,
      }));
    } else if (dataset === "stops") {
      const data = await db
        .select({
          name: stops.name,
          day: dailyStopUsage.day,
          boardings: dailyStopUsage.boardings,
          alightings: dailyStopUsage.alightings,
          nearestSearches: dailyStopUsage.nearestSearches,
        })
        .from(dailyStopUsage)
        .innerJoin(stops, eq(stops.id, dailyStopUsage.stopId))
        .where(
          and(
            gte(dailyStopUsage.day, range.from),
            lte(dailyStopUsage.day, range.to),
          ),
        );
      rows = data.map((row) => ({
        day: row.day,
        stop: row.name,
        boardings: row.boardings,
        alightings: row.alightings,
        nearest_searches: row.nearestSearches,
      }));
    } else if (dataset === "unmet") {
      const data = await db.select().from(unmetDemandCells);
      rows = data.map((row) => ({
        hex: row.hexId,
        searches: row.searches,
        no_route_share: row.noRouteShare,
        transfer_share: row.transferShare,
        avg_end_walk_m: row.avgEndWalkM,
        priority: row.priorityScore,
      }));
    }

    return new NextResponse(csv(rows), {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${dataset}.csv"`,
      },
    });
  } catch (error) {
    return adminError(error);
  }
}
