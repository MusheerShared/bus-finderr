import "server-only";

/** Build the exact object `setBusData()` expects, read from PostgreSQL. */

import { asc, desc, eq } from "drizzle-orm";
import { db } from "@/db";
import {
  dataVersions,
  hexStopCoverage,
  routeStops,
  routes,
  stops,
} from "@/db/schema";
import type { BusRoute, BusStopRecord } from "../../../src/lib/busRouteSearch";

function naturalCompare(a: string, b: string): number {
  const am = /^(\d+)(.*)$/.exec(a);
  const bm = /^(\d+)(.*)$/.exec(b);
  if (am && bm)
    return Number(am[1]) - Number(bm[1]) || am[2].localeCompare(bm[2]);
  return a.localeCompare(b);
}

export interface PublicBusData {
  version: number;
  routes: BusRoute[];
  stops: Record<string, BusStopRecord & { source: string }>;
  hexIndex: Record<string, string[]>;
}

export async function loadPublicBusData(): Promise<PublicBusData> {
  const [versionRow] = await db
    .select({ version: dataVersions.version })
    .from(dataVersions)
    .orderBy(desc(dataVersions.version))
    .limit(1);

  const stopRows = await db
    .select()
    .from(stops)
    .where(eq(stops.isActive, true))
    .orderBy(asc(stops.id));
  const routeRows = (
    await db.select().from(routes).where(eq(routes.isActive, true))
  ).sort((a, b) => naturalCompare(a.routeNo, b.routeNo));
  const routeStopRows = await db
    .select({
      routeId: routeStops.routeId,
      seq: routeStops.seq,
      stopName: stops.name,
    })
    .from(routeStops)
    .innerJoin(stops, eq(routeStops.stopId, stops.id))
    .orderBy(asc(routeStops.routeId), asc(routeStops.seq));

  const stopsByRoute = new Map<number, string[]>();
  for (const entry of routeStopRows) {
    const list = stopsByRoute.get(entry.routeId) ?? [];
    list.push(entry.stopName);
    stopsByRoute.set(entry.routeId, list);
  }

  const routesOut: BusRoute[] = routeRows.map((route) => ({
    routeNo: route.routeNo,
    stops: stopsByRoute.get(route.id) ?? [],
  }));

  const stopsOut: PublicBusData["stops"] = {};
  for (const stop of stopRows) {
    const serving = routesOut
      .filter((route) => route.stops.includes(stop.name))
      .map((route) => route.routeNo)
      .sort(naturalCompare);
    stopsOut[stop.name] = {
      name: stop.name,
      lat: stop.lat,
      lng: stop.lng,
      hexId: stop.hexId,
      routes: serving,
      source: stop.geocodeSource ?? "manual",
    };
  }

  const coverageRows = await db
    .select({ hexId: hexStopCoverage.hexId, stopName: stops.name })
    .from(hexStopCoverage)
    .innerJoin(stops, eq(hexStopCoverage.stopId, stops.id));
  const hexIndex: Record<string, string[]> = {};
  for (const row of coverageRows) {
    const list = hexIndex[row.hexId] ?? [];
    if (!list.includes(row.stopName)) list.push(row.stopName);
    hexIndex[row.hexId] = list;
  }

  return {
    version: versionRow?.version ?? 0,
    routes: routesOut,
    stops: stopsOut,
    hexIndex,
  };
}
