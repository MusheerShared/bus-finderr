import { createHash } from "node:crypto";
import { greatCircleDistance, UNITS } from "h3-js";
import { NextResponse } from "next/server";
import { db } from "@/db";
import {
  analyticsSessions,
  clientEvents,
  itineraryEvents,
  searchEvents,
  stops,
} from "@/db/schema";
import {
  EventsBatchSchema,
  hexForPoint,
  normaliseLabel,
  round3,
} from "@/lib/events";
import { rateLimiter } from "@/lib/rate-limit";

export const runtime = "nodejs";

function sessionFromRequest(request: Request): string | null {
  const cookie = request.headers.get("cookie") ?? "";
  const value = /(?:^|;\s*)mb_session=([0-9a-f-]{36})(?:;|$)/i.exec(
    cookie,
  )?.[1];
  return value?.toLowerCase() ?? null;
}

/** Analytics must never affect the user's journey — every failure returns 204. */
const ok = () => new NextResponse(null, { status: 204 });

export async function POST(request: Request) {
  const sessionId = sessionFromRequest(request);
  if (!sessionId) return ok();

  const ip =
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
  if (rateLimiter.check(`${ip}:${sessionId}`, 40, 60_000)) return ok();

  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return ok();
  }
  const parsed = EventsBatchSchema.safeParse(json);
  if (!parsed.success) return ok();

  try {
    const salt = process.env.ANALYTICS_SALT;
    const storedSessionId = salt
      ? createHash("sha256").update(`${sessionId}:${salt}`).digest("hex")
      : sessionId;
    const userAgent = request.headers.get("user-agent") ?? "";
    const deviceType = /mobile|android|iphone|ipad/i.test(userAgent)
      ? "mobile"
      : "desktop";

    await db
      .insert(analyticsSessions)
      .values({
        id: storedSessionId,
        deviceType,
        userAgentFamily: userAgent.slice(0, 100) || "unknown",
      })
      .onConflictDoUpdate({
        target: analyticsSessions.id,
        set: { lastSeenAt: new Date() },
      });

    const stopRows = (await db.select().from(stops)).filter(
      (stop) => stop.lat != null && stop.lng != null,
    );
    const stopIdByName = new Map(stopRows.map((s) => [s.name, s.id]));

    const nearestStop = (lat: number, lng: number): number | null => {
      let best: (typeof stopRows)[number] | null = null;
      let bestDistance = Number.POSITIVE_INFINITY;
      for (const stop of stopRows) {
        const distance = greatCircleDistance(
          [lat, lng],
          [stop.lat as number, stop.lng as number],
          UNITS.m,
        );
        if (distance < bestDistance) {
          bestDistance = distance;
          best = stop;
        }
      }
      return best?.id ?? null;
    };

    for (const event of parsed.data.events) {
      if (event.type === "search") {
        await db.insert(searchEvents).values({
          sessionId: storedSessionId,
          originType: event.originType,
          originHexId: hexForPoint(event.origin[0], event.origin[1]),
          originLat: round3(event.origin[0]),
          originLng: round3(event.origin[1]),
          destType: event.destType,
          destLabel: event.destLabel.slice(0, 200),
          destLabelNorm: normaliseLabel(event.destLabel),
          destHexId: hexForPoint(event.dest[0], event.dest[1]),
          destLat: round3(event.dest[0]),
          destLng: round3(event.dest[1]),
          destNearestStopId: nearestStop(event.dest[0], event.dest[1]),
          status: event.status,
          directCount: event.directCount,
          indirectCount: event.indirectCount,
          bestTotalMins: event.bestTotalMins ?? null,
          bestWalkStartM: event.bestWalkStartM ?? null,
          bestWalkEndM: event.bestWalkEndM ?? null,
          latencyMs: event.latencyMs ?? null,
        });
      } else if (
        event.type === "itinerary_view" ||
        event.type === "itinerary_select"
      ) {
        await db.insert(itineraryEvents).values({
          sessionId: storedSessionId,
          kind: event.type === "itinerary_view" ? "viewed" : "selected",
          transfers: event.transfers,
          routeNos: event.routeNos,
          boardStopId: stopIdByName.get(event.boardStop) ?? null,
          alightStopId: stopIdByName.get(event.alightStop) ?? null,
          transferStopId: event.transferStop
            ? (stopIdByName.get(event.transferStop) ?? null)
            : null,
          totalMins: event.totalMins ?? null,
          walkStartM: event.walkStartM ?? null,
          walkEndM: event.walkEndM ?? null,
        });
      } else if (event.type === "client_event") {
        await db.insert(clientEvents).values({
          sessionId: storedSessionId,
          type: event.name,
          payload: event.payload ?? null,
        });
      }
    }
  } catch {
    // Analytics is best-effort by design.
  }

  return ok();
}
