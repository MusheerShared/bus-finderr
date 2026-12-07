import { and, gte, lte, sql } from "drizzle-orm";
import { cellToBoundary, isValidCell } from "h3-js";
import { NextResponse } from "next/server";
import { db } from "@/db";
import { searchEvents, unmetDemandCells } from "@/db/schema";
import { adminError, parseRange } from "../shared";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type CellCount = { hexId: string; count: number };

function toFeature(cell: CellCount) {
  if (!isValidCell(cell.hexId)) return null;
  const ring = cellToBoundary(cell.hexId).map(([lat, lng]) => [lng, lat]);
  const first = ring[0];
  if (first) ring.push([first[0], first[1]]);
  return {
    type: "Feature" as const,
    geometry: { type: "Polygon" as const, coordinates: [ring] },
    properties: { hexId: cell.hexId, count: cell.count },
  };
}

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const range = parseRange(url);
    const kind = url.searchParams.get("kind") ?? "destination";
    let cells: CellCount[] = [];

    if (kind === "unmet") {
      const rows = await db
        .select({
          hexId: unmetDemandCells.hexId,
          count: unmetDemandCells.searches,
        })
        .from(unmetDemandCells);
      cells = rows;
    } else {
      const column =
        kind === "origin" ? searchEvents.originHexId : searchEvents.destHexId;
      const rows = await db
        .select({ hexId: column, count: sql<number>`count(*)::int` })
        .from(searchEvents)
        .where(
          and(
            gte(searchEvents.createdAt, new Date(`${range.from}T00:00:00Z`)),
            lte(searchEvents.createdAt, new Date(`${range.to}T23:59:59Z`)),
          ),
        )
        .groupBy(column);
      cells = rows.filter((row): row is CellCount => row.hexId !== null);
    }

    return NextResponse.json({
      type: "FeatureCollection",
      features: cells.map(toFeature).filter((feature) => feature !== null),
    });
  } catch (error) {
    return adminError(error);
  }
}
