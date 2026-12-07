/** Turns raw search results into a Google-Maps-style list of legs: walk -> bus -> (transfer) -> bus -> walk. */

import { greatCircleDistance, UNITS } from "h3-js";
import type {
  BusStopRecord,
  DirectRouteOption,
  IndirectRouteOption,
} from "@/lib/busRouteSearch";

export type LatLng = [number, number];

export interface WalkLeg {
  kind: "walk";
  fromLabel: string;
  toLabel: string;
  from: LatLng;
  to: LatLng;
  meters: number;
  mins: number;
}

export interface StopPoint {
  name: string;
  p: LatLng;
}

export interface BusLeg {
  kind: "bus";
  bus: string;
  board: string;
  alight: string;
  /** Every stop name from board to alight, in order. */
  stops: string[];
  /** Stops that have usable coordinates (used for drawing). */
  points: StopPoint[];
  /** Stops left off the map because their coordinates look wrong. */
  dropped: string[];
  mins: number;
}

export type Leg = WalkLeg | BusLeg;

export interface Itinerary {
  id: string;
  legs: Leg[];
  totalMins: number;
  transfers: number;
  /** Straight-line estimate of the walk at each end (for analytics). */
  walkStartMeters: number;
  walkEndMeters: number;
}

type StopDb = Record<string, BusStopRecord>;

const WALK_M_PER_MIN = 80;
const DETOUR = 1.3; // straight line -> real streets
const MINS_PER_STOP = 2.5;
const TRANSFER_WAIT_MINS = 8;
const FIRST_WAIT_MINS = 6;

const dist = (a: LatLng, b: LatLng) => greatCircleDistance(a, b, UNITS.m);

function stopPoint(db: StopDb, name: string): LatLng | null {
  const s = db[name];
  return s?.lat != null && s.lng != null ? [s.lat, s.lng] : null;
}

/**
 * Drops "spike" stops: ones that force the line to go far away and come straight back,
 * which almost always means the stop was geocoded to the wrong place.
 * First and last stop (board / get off) are always kept.
 */
function removeSpikes(all: StopPoint[]): {
  kept: StopPoint[];
  dropped: string[];
} {
  if (all.length < 3) return { kept: all, dropped: [] };
  const kept: StopPoint[] = [all[0]];
  const dropped: string[] = [];
  for (let i = 1; i < all.length - 1; i++) {
    const prev = kept[kept.length - 1];
    const cur = all[i];
    const next = all[i + 1];
    const detour =
      dist(prev.p, cur.p) + dist(cur.p, next.p) - dist(prev.p, next.p);
    if (detour > 3000) dropped.push(cur.name);
    else kept.push(cur);
  }
  kept.push(all[all.length - 1]);
  return { kept, dropped };
}

function walk(
  fromLabel: string,
  from: LatLng,
  toLabel: string,
  to: LatLng,
): WalkLeg {
  const meters = Math.round(dist(from, to) * DETOUR);
  return {
    kind: "walk",
    fromLabel,
    toLabel,
    from,
    to,
    meters,
    mins: Math.max(1, Math.round(meters / WALK_M_PER_MIN)),
  };
}

function bus(db: StopDb, busNumber: string, stops: string[]): BusLeg {
  const withCoords = stops
    .map((name) => ({ name, p: stopPoint(db, name) }))
    .filter((x): x is StopPoint => x.p !== null);
  const { kept, dropped } = removeSpikes(withCoords);
  if (dropped.length)
    console.warn(`Bus ${busNumber}: stop coordinates look wrong for`, dropped);
  return {
    kind: "bus",
    bus: busNumber,
    board: stops[0],
    alight: stops[stops.length - 1],
    stops,
    points: kept,
    dropped,
    mins: Math.max(3, Math.round((stops.length - 1) * MINS_PER_STOP)),
  };
}

function assemble(
  id: string,
  db: StopDb,
  origin: LatLng,
  originLabel: string,
  destination: LatLng,
  busLegs: BusLeg[],
): Itinerary | null {
  const first = busLegs[0];
  const last = busLegs[busLegs.length - 1];
  const firstPoint = stopPoint(db, first.board);
  const lastPoint = stopPoint(db, last.alight);
  if (!firstPoint || !lastPoint) return null;

  const legs: Leg[] = [
    walk(originLabel, origin, first.board, firstPoint),
    ...busLegs,
    walk(last.alight, lastPoint, "Destination", destination),
  ];

  const moving = legs.reduce((sum, leg) => sum + leg.mins, 0);
  const waiting = FIRST_WAIT_MINS + (busLegs.length - 1) * TRANSFER_WAIT_MINS;
  const walkLegs = legs.filter((leg): leg is WalkLeg => leg.kind === "walk");
  return {
    id,
    legs,
    totalMins: moving + waiting,
    transfers: busLegs.length - 1,
    walkStartMeters: walkLegs[0]?.meters ?? 0,
    walkEndMeters: walkLegs[walkLegs.length - 1]?.meters ?? 0,
  };
}

export function buildItineraries(
  db: StopDb,
  origin: LatLng,
  originLabel: string,
  destination: LatLng,
  direct: DirectRouteOption[],
  indirect: IndirectRouteOption[],
): Itinerary[] {
  const out: Itinerary[] = [];

  direct.forEach((o, i) => {
    const it = assemble(
      `d-${i}-${o.busNumber}`,
      db,
      origin,
      originLabel,
      destination,
      [bus(db, o.busNumber, o.stops)],
    );
    if (it) out.push(it);
  });

  indirect.forEach((o, i) => {
    const it = assemble(
      `i-${i}-${o.leg1Bus}-${o.leg2Bus}`,
      db,
      origin,
      originLabel,
      destination,
      [bus(db, o.leg1Bus, o.leg1.stops), bus(db, o.leg2Bus, o.leg2.stops)],
    );
    if (it) out.push(it);
  });

  return out.sort(
    (a, b) => a.transfers - b.transfers || a.totalMins - b.totalMins,
  );
}
