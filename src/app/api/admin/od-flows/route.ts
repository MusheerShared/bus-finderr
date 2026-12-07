import { and, gte, lte } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/db";
import { dailyOdFlows, hexCells, stops } from "@/db/schema";
import { adminError, parseRange } from "../shared";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const range = parseRange(new URL(request.url));
    const rows = await db
      .select()
      .from(dailyOdFlows)
      .where(
        and(gte(dailyOdFlows.day, range.from), lte(dailyOdFlows.day, range.to)),
      );

    const counts = new Map<string, number>();
    const hexIds = new Set<string>();
    for (const row of rows) {
      const key = `${row.originHexId}>${row.destHexId}`;
      counts.set(key, (counts.get(key) ?? 0) + row.searches);
      hexIds.add(row.originHexId);
      hexIds.add(row.destHexId);
    }

    const centres = new Map<string, { lat: number; lng: number }>();
    const stopNames = new Map<string, string[]>();
    if (hexIds.size) {
      for (const cell of await db.select().from(hexCells)) {
        if (hexIds.has(cell.hexId))
          centres.set(cell.hexId, { lat: cell.centerLat, lng: cell.centerLng });
      }
      for (const row of await db
        .select({ hexId: stops.hexId, name: stops.name })
        .from(stops)) {
        if (!row.hexId || !hexIds.has(row.hexId)) continue;
        const list = stopNames.get(row.hexId) ?? [];
        list.push(row.name);
        stopNames.set(row.hexId, list);
      }
    }

    const flows = [...counts.entries()]
      .map(([key, searches]) => {
        const [originHexId, destHexId] = key.split(">");
        return {
          originHexId,
          destHexId,
          searches,
          origin: centres.get(originHexId) ?? null,
          destination: centres.get(destHexId) ?? null,
          originStops: stopNames.get(originHexId) ?? [],
          destStops: stopNames.get(destHexId) ?? [],
        };
      })
      .sort((a, b) => b.searches - a.searches)
      .slice(0, range.limit);

    return NextResponse.json({ flows });
  } catch (error) {
    return adminError(error);
  }
}
