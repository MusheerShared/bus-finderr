import { and, eq, gte, lte } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/db";
import { dailyRouteStats, routes } from "@/db/schema";
import { adminError, parseRange } from "../shared";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const range = parseRange(new URL(request.url));
    const rows = await db
      .select({
        routeNo: dailyRouteStats.routeNo,
        hour: dailyRouteStats.hour,
        views: dailyRouteStats.views,
        selections: dailyRouteStats.selections,
        peakHeadway: routes.peakHeadwayMin,
        offpeakHeadway: routes.offpeakHeadwayMin,
      })
      .from(dailyRouteStats)
      .leftJoin(routes, eq(dailyRouteStats.routeNo, routes.routeNo))
      .where(
        and(
          gte(dailyRouteStats.day, range.from),
          lte(dailyRouteStats.day, range.to),
        ),
      );

    const byRoute = new Map<
      string,
      {
        routeNo: string;
        views: number;
        selections: number;
        peakHeadway: number | null;
        offpeakHeadway: number | null;
        hourly: number[];
      }
    >();
    for (const row of rows) {
      if (range.hourFrom !== undefined && row.hour < range.hourFrom) continue;
      if (range.hourTo !== undefined && row.hour > range.hourTo) continue;
      const entry = byRoute.get(row.routeNo) ?? {
        routeNo: row.routeNo,
        views: 0,
        selections: 0,
        peakHeadway: row.peakHeadway,
        offpeakHeadway: row.offpeakHeadway,
        hourly: Array.from({ length: 24 }, () => 0),
      };
      entry.views += row.views;
      entry.selections += row.selections;
      entry.hourly[row.hour] += row.views + row.selections;
      byRoute.set(row.routeNo, entry);
    }

    return NextResponse.json({
      routes: [...byRoute.values()]
        .map((entry) => {
          const busiestHour = entry.hourly.indexOf(Math.max(...entry.hourly));
          const isPeak =
            (busiestHour >= 8 && busiestHour <= 10) ||
            (busiestHour >= 17 && busiestHour <= 19);
          const headway = isPeak ? entry.peakHeadway : entry.offpeakHeadway;
          return {
            ...entry,
            busiestHour,
            headway,
            suggestIncreaseFrequency:
              headway === null && entry.views + entry.selections > 20,
          };
        })
        .sort((a, b) => b.views + b.selections - (a.views + a.selections))
        .slice(0, range.limit),
    });
  } catch (error) {
    return adminError(error);
  }
}
