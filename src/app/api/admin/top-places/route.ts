import { and, gte, lte } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/db";
import { dailyPlaceStats, stops } from "@/db/schema";
import { adminError, parseRange } from "../shared";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const range = parseRange(new URL(request.url));
    const rows = await db
      .select()
      .from(dailyPlaceStats)
      .where(
        and(
          gte(dailyPlaceStats.day, range.from),
          lte(dailyPlaceStats.day, range.to),
        ),
      );

    const byLabel = new Map<
      string,
      {
        label: string;
        searches: number;
        hexIds: Set<string>;
        stopId: number | null;
      }
    >();
    const byHex = new Map<string, number>();
    for (const row of rows) {
      const entry = byLabel.get(row.destLabelNorm) ?? {
        label: row.destLabelNorm,
        searches: 0,
        hexIds: new Set<string>(),
        stopId: row.nearestStopId,
      };
      entry.searches += row.searches;
      entry.hexIds.add(row.destHexId);
      byLabel.set(row.destLabelNorm, entry);
      byHex.set(row.destHexId, (byHex.get(row.destHexId) ?? 0) + row.searches);
    }

    const stopIds = new Set(
      [...byLabel.values()]
        .map((entry) => entry.stopId)
        .filter((id): id is number => id !== null),
    );
    const stopNames = new Map<number, string>();
    if (stopIds.size) {
      for (const stop of await db.select().from(stops)) {
        if (stopIds.has(stop.id)) stopNames.set(stop.id, stop.name);
      }
    }

    return NextResponse.json({
      byLabel: [...byLabel.values()]
        .map((entry) => ({
          label: entry.label,
          searches: entry.searches,
          hexIds: [...entry.hexIds],
          nearestStop: entry.stopId
            ? (stopNames.get(entry.stopId) ?? null)
            : null,
        }))
        .sort((a, b) => b.searches - a.searches)
        .slice(0, range.limit),
      byHex: [...byHex.entries()]
        .map(([hexId, searches]) => ({ hexId, searches }))
        .sort((a, b) => b.searches - a.searches)
        .slice(0, range.limit),
    });
  } catch (error) {
    return adminError(error);
  }
}
