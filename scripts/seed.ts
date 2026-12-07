import fs from "node:fs/promises";
import { eq, sql } from "drizzle-orm";
import { db } from "../src/db";
import {
  dataVersions,
  hexCells,
  hexStopCoverage,
  routeStops,
  routes,
  stops,
} from "../src/db/schema";
import type { BusRoute, BusStopRecord } from "../src/lib/busRouteSearch";
import { cellCenter, coverageForStop } from "../src/lib/hex";

type Source = string;

const DEFAULT_SOURCES = {
  override: "override",
  cache: "cache",
  manual: "manual",
} as const;

const root = new URL("../", import.meta.url);
const readJson = async (name: string) =>
  JSON.parse(await fs.readFile(new URL(name, root), "utf8")) as unknown;

const routesJson = (await readJson("routes.json")) as BusRoute[];
const stopsJson = (await readJson("stops.json")) as Record<
  string,
  BusStopRecord & { source?: string }
>;
const hexIndexJson = (await readJson("hex_index.json")) as Record<
  string,
  string[]
>;
const overrides = (await readJson("stop_overrides.json")) as Record<
  string,
  unknown
>;
const cache = (await readJson("geo_cache.json")) as Record<string, unknown>;

const stopIds = new Map<string, number>();
const needsReview: string[] = [];
const sourceCounts: Record<string, number> = {};

await db.transaction(async (tx) => {
  // 1. Stops (upsert by exact name).
  for (const [name, stop] of Object.entries(stopsJson)) {
    const source: Source =
      stop.source ??
      (overrides[name]
        ? DEFAULT_SOURCES.override
        : cache[name]
          ? DEFAULT_SOURCES.cache
          : DEFAULT_SOURCES.manual);
    sourceCounts[source] = (sourceCounts[source] ?? 0) + 1;
    const missingCoords = stop.lat == null || stop.lng == null;
    if (missingCoords) needsReview.push(name);

    const [row] = await tx
      .insert(stops)
      .values({
        name,
        lat: stop.lat,
        lng: stop.lng,
        hexId: stop.hexId,
        geocodeSource: source,
        needsReview: missingCoords,
        isActive: true,
      })
      .onConflictDoUpdate({
        target: stops.name,
        set: {
          lat: stop.lat,
          lng: stop.lng,
          hexId: stop.hexId,
          geocodeSource: source,
          needsReview: missingCoords,
          updatedAt: new Date(),
        },
      })
      .returning({ id: stops.id });
    stopIds.set(name, row.id);
  }

  // 2. Routes and their ordered stops.
  for (const route of routesJson) {
    const [row] = await tx
      .insert(routes)
      .values({ routeNo: route.routeNo, isActive: true })
      .onConflictDoUpdate({
        target: routes.routeNo,
        set: { updatedAt: new Date(), isActive: true },
      })
      .returning({ id: routes.id });

    await tx.delete(routeStops).where(eq(routeStops.routeId, row.id));
    const entries = route.stops
      .map((name, index) => ({
        routeId: row.id,
        seq: index,
        stopId: stopIds.get(name),
      }))
      .filter(
        (entry): entry is { routeId: number; seq: number; stopId: number } =>
          entry.stopId != null,
      );
    if (entries.length)
      await tx.insert(routeStops).values(entries).onConflictDoNothing();
  }
});

// 3. Rebuild H3 coverage (own cell + 6 neighbours) from the stop coordinates.
const coverageRows: Array<{ hexId: string; stopId: number; isOwn: boolean }> =
  [];
const cellRows = new Map<
  string,
  { hexId: string; centerLat: number; centerLng: number; resolution: number }
>();
const actualIndex = new Map<string, Set<string>>();

for (const [name, stop] of Object.entries(stopsJson)) {
  const id = stopIds.get(name);
  if (!id || stop.lat == null || stop.lng == null) continue;
  const { own, cells } = coverageForStop(stop.lat, stop.lng);
  await db
    .update(stops)
    .set({ hexId: own, updatedAt: new Date() })
    .where(eq(stops.id, id));

  for (const cell of cells) {
    coverageRows.push({ hexId: cell, stopId: id, isOwn: cell === own });
    if (!cellRows.has(cell)) {
      const [centerLat, centerLng] = cellCenter(cell);
      cellRows.set(cell, { hexId: cell, centerLat, centerLng, resolution: 8 });
    }
    const names = actualIndex.get(cell) ?? new Set<string>();
    names.add(name);
    actualIndex.set(cell, names);
  }
}

await db.delete(hexStopCoverage);
if (cellRows.size) {
  await db
    .insert(hexCells)
    .values([...cellRows.values()])
    .onConflictDoUpdate({
      target: hexCells.hexId,
      set: {
        centerLat: sql`excluded.center_lat`,
        centerLng: sql`excluded.center_lng`,
        resolution: 8,
        updatedAt: new Date(),
      },
    });
}
if (coverageRows.length)
  await db.insert(hexStopCoverage).values(coverageRows).onConflictDoNothing();
await db.execute(sql`
  update hex_cells
  set stop_count = (select count(*) from hex_stop_coverage c where c.hex_id = hex_cells.hex_id),
      updated_at = now()
`);

// 4. Compare with the generated hex_index.json and report differences.
const expectedIndex = new Map<string, Set<string>>(
  Object.entries(hexIndexJson).map(([cell, names]) => [cell, new Set(names)]),
);
const allCells = new Set([...expectedIndex.keys(), ...actualIndex.keys()]);
let mismatchCells = 0;
for (const cell of allCells) {
  const expected = expectedIndex.get(cell) ?? new Set<string>();
  const actual = actualIndex.get(cell) ?? new Set<string>();
  if (
    expected.size !== actual.size ||
    [...expected].some((name) => !actual.has(name))
  )
    mismatchCells += 1;
}

if (!(await db.select().from(dataVersions).limit(1)).length) {
  await db.insert(dataVersions).values({
    version: 1,
    note: "Initial seed from routes.json / stops.json / hex_index.json",
  });
}

console.log(
  JSON.stringify(
    {
      stops: stopIds.size,
      routes: routesJson.length,
      routeStops: routesJson.reduce((sum, r) => sum + r.stops.length, 0),
      hexCells: cellRows.size,
      coverageLinks: coverageRows.length,
      hexIndexMismatches: mismatchCells,
      needsReview: needsReview.length,
      needsReviewSample: needsReview.slice(0, 10),
      sources: sourceCounts,
    },
    null,
    2,
  ),
);
