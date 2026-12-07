import { greatCircleDistance, UNITS } from "h3-js";
import { NextResponse } from "next/server";
import { db } from "@/db";
import { routeStops, stops } from "@/db/schema";
import { adminError } from "../../shared";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Server-side version of audit-stops.mjs: flag null coords or >3 km from a route neighbour. */
export async function POST() {
  try {
    const rows = await db.select().from(stops);
    const links = await db.select().from(routeStops);
    const flagged: Array<{
      id: number;
      name: string;
      reason: string;
      lat: number | null;
      lng: number | null;
    }> = [];

    for (const stop of rows) {
      if (stop.lat == null || stop.lng == null) {
        flagged.push({
          id: stop.id,
          name: stop.name,
          reason: "missing coordinates",
          lat: stop.lat,
          lng: stop.lng,
        });
        continue;
      }
      const routeIds = new Set(
        links
          .filter((link) => link.stopId === stop.id)
          .map((link) => link.routeId),
      );
      let nearest = Number.POSITIVE_INFINITY;
      for (const link of links) {
        if (!routeIds.has(link.routeId)) continue;
        const other = rows.find((row) => row.id === link.stopId);
        if (!other?.lat || !other.lng || other.id === stop.id) continue;
        nearest = Math.min(
          nearest,
          greatCircleDistance(
            [stop.lat, stop.lng],
            [other.lat, other.lng],
            UNITS.m,
          ),
        );
      }
      if (nearest > 3000) {
        flagged.push({
          id: stop.id,
          name: stop.name,
          reason: `nearest route neighbour is ${Math.round(nearest / 1000)} km away`,
          lat: stop.lat,
          lng: stop.lng,
        });
      }
    }
    return NextResponse.json({ flagged });
  } catch (error) {
    return adminError(error);
  }
}
