import { desc, eq, inArray } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/db";
import { hexStopCoverage, stops, unmetDemandCells } from "@/db/schema";
import { adminError, parseRange } from "../shared";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const range = parseRange(new URL(request.url));
    const cells = await db
      .select()
      .from(unmetDemandCells)
      .orderBy(desc(unmetDemandCells.priorityScore))
      .limit(range.limit);

    const hexIds = cells.map((cell) => cell.hexId);
    const nearby = new Map<string, string[]>();
    if (hexIds.length) {
      const rows = await db
        .select({ hexId: hexStopCoverage.hexId, name: stops.name })
        .from(hexStopCoverage)
        .innerJoin(stops, eq(hexStopCoverage.stopId, stops.id))
        .where(inArray(hexStopCoverage.hexId, hexIds));
      for (const row of rows) {
        const list = nearby.get(row.hexId) ?? [];
        if (!list.includes(row.name)) list.push(row.name);
        nearby.set(row.hexId, list);
      }
    }

    return NextResponse.json({
      cells: cells.map((cell) => ({
        hexId: cell.hexId,
        searches: cell.searches,
        noRouteShare: cell.noRouteShare,
        transferShare: cell.transferShare,
        avgEndWalkM: cell.avgEndWalkM,
        priorityScore: cell.priorityScore,
        nearestStops: nearby.get(cell.hexId) ?? [],
      })),
    });
  } catch (error) {
    return adminError(error);
  }
}
