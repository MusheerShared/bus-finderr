import { inArray } from "drizzle-orm";
import { latLngToCell } from "h3-js";
import { db } from "../src/db";
import {
  analyticsSessions,
  clientEvents,
  itineraryEvents,
  searchEvents,
  stops,
} from "../src/db/schema";
import { normaliseLabel, round3 } from "../src/lib/events";
import { refreshStats } from "../src/lib/stats";
import stopsJson from "../stops.json";

/** Synthetic, clearly flagged analytics so the admin dashboard can be reviewed. */
const DAYS = 30;
const PER_DAY = 100;
const SESSION_COUNT = 12;

const sessionIds = Array.from(
  { length: SESSION_COUNT },
  (_, i) => `00000000-0000-4000-8000-${String(i + 1).padStart(12, "0")}`,
);

const stopRows = (await db.select().from(stops)).filter(
  (stop) => stop.lat != null && stop.lng != null,
);
if (stopRows.length < 2)
  throw new Error("Seed network data first: bun run db:seed");
const routesByStop = new Map<string, string[]>(
  Object.values(stopsJson).map((stop) => [stop.name, stop.routes]),
);

// Replace previous demo rows so the script is idempotent.
await db
  .delete(itineraryEvents)
  .where(inArray(itineraryEvents.sessionId, sessionIds));
await db
  .delete(clientEvents)
  .where(inArray(clientEvents.sessionId, sessionIds));
await db
  .delete(searchEvents)
  .where(inArray(searchEvents.sessionId, sessionIds));
await db
  .delete(analyticsSessions)
  .where(inArray(analyticsSessions.id, sessionIds));

await db.insert(analyticsSessions).values(
  sessionIds.map((id, i) => ({
    id,
    deviceType: (i % 3 === 0 ? "mobile" : "desktop") as "mobile" | "desktop",
    userAgentFamily: "DemoBrowser/1.0",
  })),
);

const searchRows: Array<typeof searchEvents.$inferInsert> = [];
const itineraryRows: Array<typeof itineraryEvents.$inferInsert> = [];
const clientRows: Array<typeof clientEvents.$inferInsert> = [];

function pick<T>(items: T[]): T {
  return items[Math.floor(Math.random() * items.length)] as T;
}

for (let day = 0; day < DAYS; day++) {
  const date = new Date(Date.now() - day * 24 * 60 * 60 * 1000);
  for (let i = 0; i < PER_DAY; i++) {
    const origin = pick(stopRows);
    const destination = pick(stopRows);
    const createdAt = new Date(
      date.getTime() + Math.floor(Math.random() * 24 * 60 * 60 * 1000),
    );
    const roll = Math.random();
    const status =
      roll < 0.8
        ? "ok"
        : roll < 0.92
          ? "no_route"
          : roll < 0.97
            ? "error"
            : "not_found";
    const directCount = status === "ok" ? (Math.random() < 0.35 ? 1 : 0) : 0;
    const indirectCount = status === "ok" ? Math.floor(Math.random() * 6) : 0;
    const bestWalk = 120 + Math.floor(Math.random() * 900);
    const id = crypto.randomUUID();
    const sessionId = pick(sessionIds);

    searchRows.push({
      id,
      sessionId,
      createdAt,
      originType: "stop",
      originHexId: latLngToCell(origin.lat as number, origin.lng as number, 8),
      originLat: round3(origin.lat as number),
      originLng: round3(origin.lng as number),
      destType: "stop",
      destLabel: destination.name,
      destLabelNorm: normaliseLabel(destination.name),
      destHexId: latLngToCell(
        destination.lat as number,
        destination.lng as number,
        8,
      ),
      destLat: round3(destination.lat as number),
      destLng: round3(destination.lng as number),
      destNearestStopId: destination.id,
      status,
      directCount,
      indirectCount,
      bestTotalMins:
        status === "ok" ? 12 + Math.floor(Math.random() * 45) : null,
      bestWalkStartM: bestWalk,
      bestWalkEndM: 80 + Math.floor(Math.random() * 600),
      latencyMs: 20 + Math.floor(Math.random() * 300),
      isDemo: true,
    });

    if (status === "ok") {
      const buses = (routesByStop.get(destination.name) ?? []).slice(0, 2);
      itineraryRows.push({
        id: crypto.randomUUID(),
        searchId: id,
        sessionId,
        createdAt,
        kind: Math.random() < 0.6 ? "viewed" : "selected",
        transfers: indirectCount > 0 ? 1 : 0,
        routeNos: buses.length ? buses : ["1"],
        boardStopId: origin.id,
        alightStopId: destination.id,
        transferStopId: null,
        totalMins: 12 + Math.floor(Math.random() * 45),
        walkStartM: bestWalk,
        walkEndM: 80 + Math.floor(Math.random() * 600),
        isDemo: true,
      });
    }
    if (status === "not_found") {
      clientRows.push({
        id: crypto.randomUUID(),
        sessionId,
        createdAt,
        type: "geocode_empty",
        payload: { query: destination.name },
        isDemo: true,
      });
    }
  }
}

for (let i = 0; i < searchRows.length; i += 500) {
  await db.insert(searchEvents).values(searchRows.slice(i, i + 500));
}
for (let i = 0; i < itineraryRows.length; i += 500) {
  await db.insert(itineraryEvents).values(itineraryRows.slice(i, i + 500));
}
if (clientRows.length) await db.insert(clientEvents).values(clientRows);

const refreshed = await refreshStats();
console.log(
  JSON.stringify(
    {
      demoSessions: sessionIds.length,
      searchEvents: searchRows.length,
      itineraryEvents: itineraryRows.length,
      clientEvents: clientRows.length,
      rollupsRefreshedAt: refreshed.refreshedAt,
    },
    null,
    2,
  ),
);
