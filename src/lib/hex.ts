import "server-only";

/** H3 helpers shared by the seed/export scripts and later admin features. */

import { and, eq, notInArray, sql } from "drizzle-orm";
import { cellToLatLng, gridDisk, latLngToCell } from "h3-js";
import { db } from "@/db";
import { hexCells, hexStopCoverage, stops } from "@/db/schema";
import type { LatLng } from "@/lib/itinerary";

export const H3_RESOLUTION = 8;

/** H3 cell containing a [lat, lng] point. */
export function cellForPoint(
  lat: number,
  lng: number,
  resolution = H3_RESOLUTION,
): string {
  return latLngToCell(lat, lng, resolution);
}

/** Cell centre as [lat, lng]. */
export function cellCenter(hexId: string): LatLng {
  const [lat, lng] = cellToLatLng(hexId);
  return [lat, lng];
}

/**
 * A stop covers its own cell plus all six neighbours (one H3 ring).
 * `own` is always first so callers can distinguish the containing cell.
 */
export function coverageForStop(
  lat: number,
  lng: number,
  resolution = H3_RESOLUTION,
) {
  const own = cellForPoint(lat, lng, resolution);
  const cells = [own, ...gridDisk(own, 1).filter((cell) => cell !== own)];
  return { own, cells };
}

/**
 * Recompute a stop's `hex_id` and `hex_stop_coverage` rows. Returns null when
 * the stop does not exist; returns an empty cell list for a stop without coords.
 */
export async function recomputeCoverage(stopId: number) {
  const [stop] = await db.select().from(stops).where(eq(stops.id, stopId));
  if (!stop) return null;

  if (stop.lat == null || stop.lng == null) {
    await db.transaction(async (tx) => {
      await tx
        .delete(hexStopCoverage)
        .where(eq(hexStopCoverage.stopId, stopId));
      await tx
        .update(stops)
        .set({ hexId: null, updatedAt: new Date() })
        .where(eq(stops.id, stopId));
    });
    return { own: null, cells: [] as string[] };
  }

  const { own, cells } = coverageForStop(stop.lat, stop.lng);
  await db.transaction(async (tx) => {
    await tx
      .update(stops)
      .set({ hexId: own, updatedAt: new Date() })
      .where(eq(stops.id, stopId));

    for (const cell of cells) {
      const [centerLat, centerLng] = cellToLatLng(cell);
      await tx
        .insert(hexCells)
        .values({
          hexId: cell,
          resolution: H3_RESOLUTION,
          centerLat,
          centerLng,
          stopCount: 0,
        })
        .onConflictDoNothing();
      await tx
        .insert(hexStopCoverage)
        .values({ hexId: cell, stopId, isOwn: cell === own })
        .onConflictDoUpdate({
          target: [hexStopCoverage.hexId, hexStopCoverage.stopId],
          set: { isOwn: cell === own },
        });
    }

    await tx
      .delete(hexStopCoverage)
      .where(
        and(
          eq(hexStopCoverage.stopId, stopId),
          notInArray(hexStopCoverage.hexId, cells),
        ),
      );

    for (const cell of cells) {
      const [row] = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(hexStopCoverage)
        .where(eq(hexStopCoverage.hexId, cell));
      await tx
        .update(hexCells)
        .set({ stopCount: row?.count ?? 0, updatedAt: new Date() })
        .where(eq(hexCells.hexId, cell));
    }
  });

  return { own, cells };
}
