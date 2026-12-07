import { and, gte, lte } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/db";
import { dailyRouteStats } from "@/db/schema";
import { adminError, parseRange } from "../shared";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const range = parseRange(new URL(request.url));
    const rows = await db
      .select()
      .from(dailyRouteStats)
      .where(
        and(
          gte(dailyRouteStats.day, range.from),
          lte(dailyRouteStats.day, range.to),
        ),
      );

    const byRoute = new Map<
      string,
      { routeNo: string; views: number; selections: number; hours: number[] }
    >();
    for (const row of rows) {
      if (range.hourFrom !== undefined && row.hour < range.hourFrom) continue;
      if (range.hourTo !== undefined && row.hour > range.hourTo) continue;
      if (range.weekday !== undefined && row.weekday !== range.weekday)
        continue;
      const entry = byRoute.get(row.routeNo) ?? {
        routeNo: row.routeNo,
        views: 0,
        selections: 0,
        hours: [],
      };
      entry.views += row.views;
      entry.selections += row.selections;
      entry.hours.push(row.hour);
      byRoute.set(row.routeNo, entry);
    }

    const hourMatrix = new Map<string, number[]>();
    for (const route of byRoute.values()) {
      const buckets = Array.from({ length: 24 }, () => 0);
      for (const hour of route.hours) buckets[hour] += 1;
      hourMatrix.set(route.routeNo, buckets);
    }

    return NextResponse.json({
      routes: [...byRoute.values()]
        .map(({ hours: _hours, ...rest }) => ({
          ...rest,
          total: rest.views + rest.selections,
        }))
        .sort((a, b) => b.total - a.total)
        .slice(0, range.limit),
      byHour: Object.fromEntries(hourMatrix),
    });
  } catch (error) {
    return adminError(error);
  }
}
