import fs from "node:fs/promises";
import path from "node:path";
import { asc, eq } from "drizzle-orm";

/** "1", "1A", "2", "10A" instead of lexicographic "1", "10A", "1A". */
function naturalCompare(a: string, b: string): number {
  const am = /^(\d+)(.*)$/.exec(a);
  const bm = /^(\d+)(.*)$/.exec(b);
  if (am && bm)
    return Number(am[1]) - Number(bm[1]) || am[2].localeCompare(bm[2]);
  return a.localeCompare(b);
}

import { db } from "../src/db";
import { hexStopCoverage, routeStops, routes, stops } from "../src/db/schema";
import type { BusRoute, BusStopRecord } from "../src/lib/busRouteSearch";

const outDir = process.argv[2]
  ? path.resolve(process.cwd(), process.argv[2])
  : path.resolve(process.cwd(), "..");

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

const stopsOut: Record<string, BusStopRecord & { source: string }> = {};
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

await fs.mkdir(outDir, { recursive: true });
const write = async (name: string, data: unknown) => {
  await fs.writeFile(
    path.join(outDir, name),
    `${JSON.stringify(data, null, 2)}\n`,
    "utf8",
  );
};
await write("routes.json", routesOut);
await write("stops.json", stopsOut);
await write("hex_index.json", hexIndex);

console.log(
  `Exported ${routesOut.length} routes, ${Object.keys(stopsOut).length} stops and ${Object.keys(hexIndex).length} hex cells to ${outDir}`,
);
