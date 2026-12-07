/**
 * Mangaluru intra-city bus route finder.
 *
 * Standalone, dependency-light module built on:
 *  - `routes.json`   : array of `{ routeNo, stops }`
 *  - `stops.json`    : record keyed by canonical stop name with coordinates/hexId
 *  - `hex_index.json`: H3 resolution-8 cell id -> canonical stop names
 *
 * The data files are looked up from `../../data`, `../..`, the current working
 * directory and its `data/` subfolder (so both the root-level files in this
 * project and a conventional `data/` folder work). You can also inject data
 * with `setBusData()` — useful for bundlers or tests.
 *
 * All network lookups (Photon / Nominatim) are dynamic and biased to
 * Mangaluru. No place names, aliases or coordinates are hardcoded beyond the
 * city bounding box used for validation.
 */

import { greatCircleDistance, gridDisk, latLngToCell, UNITS } from "h3-js";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/** A WGS84 coordinate pair. */
export interface LatLng {
  lat: number;
  lng: number;
}

/** One bus route as stored in `routes.json`. */
export interface BusRoute {
  routeNo: string;
  stops: string[];
}

/** One stop record as stored in `stops.json`. */
export interface BusStopRecord {
  name: string;
  lat: number | null;
  lng: number | null;
  hexId: string | null;
  routes: string[];
}

/** Loaded dataset used by every search function. */
export interface BusData {
  routes: BusRoute[];
  stops: Record<string, BusStopRecord>;
  hexIndex: Record<string, string[]>;
}

/** Status of a place resolution / area check. */
export type PlaceStatus =
  | "ok"
  | "out_of_area"
  | "not_found"
  | "invalid"
  | "error";

/** Result of resolving a place name or coordinate pair. */
export interface PlaceResolution {
  /** "ok" when the place is usable for routing. */
  status: PlaceStatus;
  lat: number | null;
  lng: number | null;
  /** Human-readable name returned by the geocoder / reverse geocoder. */
  displayName: string | null;
  /** True when the point is inside the Mangaluru service area. */
  isInMangalore: boolean;
  /** Where the coordinates came from. */
  source?: "input" | "photon" | "nominatim" | "reverse";
  /** Explanation for non-"ok" statuses. */
  message?: string;
}

/** A stop snapped to a user/target location. */
export interface NearbyStop {
  stop: BusStopRecord;
  distanceMeters: number;
  /** H3 cell of the stop (from data or recomputed). */
  hexId: string;
  /** H3 ring distance from the query cell. */
  ring: number;
}

/** A forward or reverse ride on a single bus. */
interface OrderedSegment {
  direction: "forward" | "reverse";
  /** Full segment including boarding and alighting stops. */
  stops: string[];
  stopCount: number;
  /** Stops strictly between boarding and alighting. */
  intermediateStops: string[];
}

/** A direct (no-transfer) ride option. */
export interface DirectRouteOption extends OrderedSegment {
  busNumber: string;
  boardingStop: string;
  alightingStop: string;
}

/** A one-transfer ride: start --Bus X--> x --Bus Y--> end. */
export interface IndirectRouteOption {
  leg1Bus: string;
  transferStop: string;
  leg2Bus: string;
  boardingStop: string;
  alightingStop: string;
  leg1: OrderedSegment;
  leg2: OrderedSegment;
  leg1StopCount: number;
  leg2StopCount: number;
  totalStopCount: number;
}

/** Options accepted by `snapToStops`. */
export interface SnapOptions {
  limit?: number;
  /** Expand H3 rings k = 0..maxRings around the query cell. */
  maxRings?: number;
  /** Discard stops farther away than this. */
  maxDistanceMeters?: number;
  data?: BusData;
}

/** Options accepted by `findDirectRoutes`. */
export interface DirectSearchOptions {
  data?: BusData;
}

/** Options accepted by `findIndirectRoutes`. */
export interface IndirectSearchOptions {
  data?: BusData;
  maxResults?: number;
}

/** Input to the high-level entry point. */
export interface SearchMangaluruBusesParams {
  currentLat: number;
  currentLng: number;
  /** Place name, "lat,lng" string, or coordinate object. */
  targetQueryOrCoords: string | LatLng;
  /** Compute transfers even when a direct bus exists. */
  includeIndirect?: boolean;
  /** Candidate start/end stops to consider. */
  maxNearbyStops?: number;
  /**
   * Maximum walking distance (metres) from either endpoint to a bus stop.
   * Defaults to 1500 m. Pass 0 to disable the distance limit.
   */
  maxWalkMeters?: number;
  maxIndirectResults?: number;
  data?: BusData;
}

/** Structured result returned by `searchMangaluruBuses`. */
export interface SearchMangaluruBusesResult {
  status:
    | "ok"
    | "out_of_area"
    | "no_stops_near_current"
    | "no_stops_near_target"
    | "error";
  message?: string;
  current: PlaceResolution;
  target: PlaceResolution;
  nearbyStartStops: NearbyStop[];
  nearbyEndStops: NearbyStop[];
  selectedStartStop?: string;
  selectedEndStop?: string;
  direct: DirectRouteOption[];
  indirect: IndirectRouteOption[];
  /** Same as `indirect`, keyed by transfer stop `x`. */
  indirectByTransfer: Record<string, IndirectRouteOption[]>;
}

// ---------------------------------------------------------------------------
// Configuration / data loading
// ---------------------------------------------------------------------------

/** Rough service area of Mangaluru city buses. */
export const MANGALURU_BOUNDS = Object.freeze({
  minLat: 12.7,
  maxLat: 13.15,
  minLng: 74.7,
  maxLng: 75.1,
});

const H3_RESOLUTION = 8;
const DEFAULT_MAX_RINGS = 3;
const GEOCODE_TIMEOUT_MS = 10_000;
const USER_AGENT = "MangaluruBusRouteFinder/1.0 (student transit project)";

let cachedData: BusData | null = null;

/** Inject pre-loaded data (e.g. from JSON imports in a bundler). */
export function setBusData(data: BusData): void {
  cachedData = data;
}

/**
 * Lazily load and cache the three JSON files. Uses dynamic `node:` imports so
 * importing this module in a browser bundle does not eagerly require Node.
 */
export async function loadBusData(): Promise<BusData> {
  if (cachedData) return cachedData;

  // Variable specifiers + webpackIgnore keep browsers from trying to resolve
  // these Node-only modules. This branch never runs when setBusData() was used.
  const fsSpecifier = "node:fs/promises";
  const pathSpecifier = "node:path";
  const urlSpecifier = "node:url";
  const fs = (await import(/* webpackIgnore: true */ fsSpecifier)) as {
    readFile(path: string, encoding: string): Promise<string>;
  };
  const path = (await import(/* webpackIgnore: true */ pathSpecifier))
    .default as {
    dirname(p: string): string;
    resolve(...parts: string[]): string;
    join(...parts: string[]): string;
  };
  const nodeUrl = (await import(/* webpackIgnore: true */ urlSpecifier))
    .default as {
    fileURLToPath(url: string): string;
  };
  const moduleDir = path.dirname(nodeUrl.fileURLToPath(import.meta.url));
  const cwd = typeof process !== "undefined" ? process.cwd() : ".";

  const candidates = [
    path.resolve(moduleDir, "../../data"),
    path.resolve(moduleDir, "../.."),
    path.resolve(cwd, "data"),
    path.resolve(cwd),
  ];

  for (const dir of candidates) {
    try {
      const [routesRaw, stopsRaw] = await Promise.all([
        fs.readFile(path.join(dir, "routes.json"), "utf8"),
        fs.readFile(path.join(dir, "stops.json"), "utf8"),
      ]);
      const routes = JSON.parse(routesRaw) as BusRoute[];
      const stops = JSON.parse(stopsRaw) as Record<string, BusStopRecord>;
      let hexIndex: Record<string, string[]> = {};
      try {
        hexIndex = JSON.parse(
          await fs.readFile(path.join(dir, "hex_index.json"), "utf8"),
        ) as Record<string, string[]>;
      } catch {
        // Rebuild the index from stops.json when hex_index.json is unavailable.
        for (const stop of Object.values(stops)) {
          if (!stop.hexId) continue;
          const list = hexIndex[stop.hexId] ?? [];
          list.push(stop.name);
          hexIndex[stop.hexId] = list;
        }
      }
      cachedData = { routes, stops, hexIndex };
      return cachedData;
    } catch {
      // Try the next candidate directory.
    }
  }

  throw new Error(
    "Could not find routes.json / stops.json (and optionally hex_index.json). " +
      "Call setBusData() with pre-loaded data if these files are not on disk.",
  );
}

// ---------------------------------------------------------------------------
// Geo helpers
// ---------------------------------------------------------------------------

/** True when a coordinate falls inside the Mangaluru bounding box. */
export function isInMangaluru(lat: number, lng: number): boolean {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= MANGALURU_BOUNDS.minLat &&
    lat <= MANGALURU_BOUNDS.maxLat &&
    lng >= MANGALURU_BOUNDS.minLng &&
    lng <= MANGALURU_BOUNDS.maxLng
  );
}

/** Haversine distance in metres (works without h3-js). */
export function haversineMeters(a: LatLng, b: LatLng): number {
  const toRad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * toRad;
  const dLng = (b.lng - a.lng) * toRad;
  const lat1 = a.lat * toRad;
  const lat2 = b.lat * toRad;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** h3-js great-circle distance, with haversine as a safety net. */
function distanceMeters(a: LatLng, b: LatLng): number {
  try {
    const value = greatCircleDistance([a.lat, a.lng], [b.lat, b.lng], UNITS.m);
    if (Number.isFinite(value)) return value;
  } catch {
    // Fall through to haversine.
  }
  return haversineMeters(a, b);
}

/**
 * Reverse-geocode a coordinate and decide whether the area name mentions
 * Mangaluru (Mangalore) or Dakshina Kannada.
 */
async function reverseGeocodeArea(
  lat: number,
  lng: number,
): Promise<{
  displayName: string;
  isMangaluru: boolean;
} | null> {
  const url = new URL("https://nominatim.openstreetmap.org/reverse");
  url.searchParams.set("format", "jsonv2");
  url.searchParams.set("lat", String(lat));
  url.searchParams.set("lon", String(lng));
  url.searchParams.set("zoom", "10");
  url.searchParams.set("addressdetails", "1");

  const res = await fetch(url, {
    headers: { "User-Agent": USER_AGENT },
    signal: AbortSignal.timeout(GEOCODE_TIMEOUT_MS),
  });
  if (!res.ok) return null;

  const body = (await res.json()) as {
    display_name?: string;
    address?: Record<string, string>;
  };
  const displayName = body.display_name ?? "";
  const combined = `${displayName} ${Object.values(body.address ?? {}).join(" ")}`;
  return {
    displayName,
    isMangaluru: /mangal(?:uru|ore)|dakshina\s*kannada/i.test(combined),
  };
}

/** Validate a coordinate, using reverse geocoding only outside the bbox. */
async function assessCoordinates(
  lat: number,
  lng: number,
  source: PlaceResolution["source"],
): Promise<PlaceResolution> {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    return {
      status: "invalid",
      lat: null,
      lng: null,
      displayName: null,
      isInMangalore: false,
      message: "Latitude and longitude must be finite numbers.",
    };
  }

  if (isInMangaluru(lat, lng)) {
    return {
      status: "ok",
      lat,
      lng,
      displayName: null,
      isInMangalore: true,
      source,
    };
  }

  let reverse: Awaited<ReturnType<typeof reverseGeocodeArea>> = null;
  try {
    reverse = await reverseGeocodeArea(lat, lng);
  } catch {
    // Network failure must not turn into a wrong "ok".
  }
  if (reverse?.isMangaluru) {
    return {
      status: "ok",
      lat,
      lng,
      displayName: reverse.displayName,
      isInMangalore: true,
      source: "reverse",
    };
  }

  return {
    status: "out_of_area",
    lat,
    lng,
    displayName: reverse?.displayName ?? null,
    isInMangalore: false,
    source,
    message: `Coordinates (${lat}, ${lng}) are outside the Mangaluru bus service area.`,
  };
}

/**
 * Resolve a place name, a "lat,lng" string, or a coordinate object to a point
 * inside Mangaluru. Uses Photon first, then Nominatim (both free, no API key).
 */
export async function resolvePlace(
  query: string | LatLng,
): Promise<PlaceResolution> {
  if (typeof query !== "string") {
    return assessCoordinates(query?.lat, query?.lng, "input");
  }

  const trimmed = query.trim();
  const coordMatch = trimmed.match(
    /^(-?\d{1,2}(?:\.\d+)?)\s*,\s*(-?\d{1,3}(?:\.\d+)?)$/,
  );
  if (coordMatch) {
    return assessCoordinates(
      Number(coordMatch[1]),
      Number(coordMatch[2]),
      "input",
    );
  }
  if (!trimmed) {
    return {
      status: "invalid",
      lat: null,
      lng: null,
      displayName: null,
      isInMangalore: false,
      message: "Empty place query.",
    };
  }

  let outsideMangaluru: {
    lat: number;
    lng: number;
    displayName: string | null;
    source: "photon" | "nominatim";
  } | null = null;

  // 1. Photon (biased towards central Mangaluru).
  try {
    const url = new URL("https://photon.komoot.io/api/");
    url.searchParams.set("q", trimmed);
    url.searchParams.set("lat", "12.91");
    url.searchParams.set("lon", "74.85");
    url.searchParams.set("limit", "5");

    const res = await fetch(url, {
      signal: AbortSignal.timeout(GEOCODE_TIMEOUT_MS),
    });
    if (res.ok) {
      const body = (await res.json()) as {
        features?: Array<{
          geometry?: { coordinates?: [number, number] };
          properties?: Record<string, string | undefined>;
        }>;
      };
      for (const feature of body.features ?? []) {
        const coordinates = feature.geometry?.coordinates;
        if (!coordinates || coordinates.length < 2) continue;
        const lng = coordinates[0];
        const lat = coordinates[1];
        if (typeof lat !== "number" || typeof lng !== "number") continue;
        if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;

        const props = feature.properties ?? {};
        const displayName =
          [
            props.name,
            props.street,
            props.city ?? props.town ?? props.village,
            props.state,
            props.country,
          ]
            .filter(Boolean)
            .join(", ") || null;
        if (isInMangaluru(lat, lng)) {
          return {
            status: "ok",
            lat,
            lng,
            displayName,
            isInMangalore: true,
            source: "photon",
          };
        }
        outsideMangaluru ??= { lat, lng, displayName, source: "photon" };
      }
    }
  } catch {
    // Try the next geocoder.
  }

  // 2. Nominatim, explicitly bounded to Mangaluru.
  try {
    const url = new URL("https://nominatim.openstreetmap.org/search");
    url.searchParams.set("q", `${trimmed}, Mangaluru, Karnataka, India`);
    url.searchParams.set("format", "jsonv2");
    url.searchParams.set("addressdetails", "1");
    url.searchParams.set("limit", "5");
    url.searchParams.set("viewbox", "74.70,13.15,75.10,12.70");
    url.searchParams.set("bounded", "1");

    const res = await fetch(url, {
      headers: { "User-Agent": USER_AGENT },
      signal: AbortSignal.timeout(GEOCODE_TIMEOUT_MS),
    });
    if (res.ok) {
      const hits = (await res.json()) as Array<{
        lat: string;
        lon: string;
        display_name?: string;
      }>;
      for (const hit of hits) {
        const lat = Number(hit.lat);
        const lng = Number(hit.lon);
        if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
        if (isInMangaluru(lat, lng)) {
          return {
            status: "ok",
            lat,
            lng,
            displayName: hit.display_name ?? trimmed,
            isInMangalore: true,
            source: "nominatim",
          };
        }
        outsideMangaluru ??= {
          lat,
          lng,
          displayName: hit.display_name ?? trimmed,
          source: "nominatim",
        };
      }
    }
  } catch {
    // Reported as not_found below.
  }

  if (outsideMangaluru) {
    return {
      status: "out_of_area",
      ...outsideMangaluru,
      isInMangalore: false,
      message: `"${trimmed}" resolved outside the Mangaluru service area.`,
    };
  }

  return {
    status: "not_found",
    lat: null,
    lng: null,
    displayName: null,
    isInMangalore: false,
    message: `Could not geocode "${trimmed}" in Mangaluru.`,
  };
}

// ---------------------------------------------------------------------------
// Nearest stop snapping
// ---------------------------------------------------------------------------

/**
 * Snap a coordinate to the closest bus stops that appear in `routes.json`.
 * Uses expanding H3 rings (k = 0..3) from `hex_index.json` / `stops.json`,
 * then falls back to a great-circle / haversine scan of every geocoded stop.
 */
export async function snapToStops(
  location: LatLng,
  options: SnapOptions = {},
): Promise<NearbyStop[]> {
  const {
    limit = 5,
    maxRings = DEFAULT_MAX_RINGS,
    maxDistanceMeters,
    data: provided,
  } = options;
  const data = provided ?? (await loadBusData());
  if (!Number.isFinite(location.lat) || !Number.isFinite(location.lng))
    return [];

  const point: LatLng = { lat: location.lat, lng: location.lng };
  const usable = Object.values(data.stops).filter(
    (stop) => Number.isFinite(stop.lat) && Number.isFinite(stop.lng),
  );
  if (usable.length === 0) return [];

  const stopByName = new Map(usable.map((stop) => [stop.name, stop]));
  const byHex = new Map<string, BusStopRecord[]>();
  const addToHex = (cell: string, stop: BusStopRecord) => {
    const list = byHex.get(cell) ?? [];
    if (!list.some((existing) => existing.name === stop.name)) list.push(stop);
    byHex.set(cell, list);
  };

  for (const stop of usable) {
    const lat = stop.lat as number;
    const lng = stop.lng as number;
    if (stop.hexId) addToHex(stop.hexId, stop);
    try {
      addToHex(latLngToCell(lat, lng, H3_RESOLUTION), stop);
    } catch {
      // Invalid hex input is ignored; the record's own hexId may still work.
    }
  }
  for (const [cell, names] of Object.entries(data.hexIndex ?? {})) {
    for (const name of names) {
      const stop = stopByName.get(name);
      if (stop) addToHex(cell, stop);
    }
  }

  const center = latLngToCell(point.lat, point.lng, H3_RESOLUTION);
  const result: NearbyStop[] = [];
  const seen = new Set<string>();
  let maxRingSeen = 0;

  for (let ring = 0; ring <= Math.max(0, maxRings); ring++) {
    for (const cell of gridDisk(center, ring)) {
      for (const stop of byHex.get(cell) ?? []) {
        if (seen.has(stop.name)) continue;
        seen.add(stop.name);
        result.push({
          stop,
          distanceMeters: distanceMeters(point, {
            lat: stop.lat as number,
            lng: stop.lng as number,
          }),
          hexId: stop.hexId ?? cell,
          ring,
        });
      }
    }
    if (result.length > 0) maxRingSeen = ring;
  }

  // Fallback: scan all geocoded stops when the H3 rings did not yield enough.
  if (result.length < limit) {
    for (const stop of usable) {
      if (seen.has(stop.name)) continue;
      seen.add(stop.name);
      result.push({
        stop,
        distanceMeters: haversineMeters(point, {
          lat: stop.lat as number,
          lng: stop.lng as number,
        }),
        hexId:
          stop.hexId ??
          latLngToCell(stop.lat as number, stop.lng as number, H3_RESOLUTION),
        ring: maxRingSeen + 1,
      });
    }
  }

  result.sort((a, b) => a.distanceMeters - b.distanceMeters);
  return (
    maxDistanceMeters == null
      ? result
      : result.filter(
          (candidate) => candidate.distanceMeters <= maxDistanceMeters,
        )
  ).slice(0, Math.max(0, limit));
}

// ---------------------------------------------------------------------------
// Route search helpers
// ---------------------------------------------------------------------------

/**
 * Ordered segment between two stops on one route. Returns `null` when the
 * stops are not both on the route. A reversed index order is reported as a
 * `reverse` ride (return/direction service may differ in practice).
 */
function orderedSegment(
  routeStops: string[],
  from: string,
  to: string,
): OrderedSegment | null {
  const fromIndex = routeStops.indexOf(from);
  const toIndex = routeStops.indexOf(to);
  if (fromIndex < 0 || toIndex < 0 || fromIndex === toIndex) return null;

  if (fromIndex < toIndex) {
    const stops = routeStops.slice(fromIndex, toIndex + 1);
    return {
      direction: "forward",
      stops,
      stopCount: toIndex - fromIndex,
      intermediateStops: stops.slice(1, -1),
    };
  }

  const stops = routeStops.slice(toIndex, fromIndex + 1).reverse();
  return {
    direction: "reverse",
    stops,
    stopCount: fromIndex - toIndex,
    intermediateStops: stops.slice(1, -1),
  };
}

/** All buses connecting two stops without a transfer. */
export async function findDirectRoutes(
  startStop: string,
  endStop: string,
  options: DirectSearchOptions = {},
): Promise<DirectRouteOption[]> {
  const data = options.data ?? (await loadBusData());
  if (startStop === endStop) return [];

  const results: DirectRouteOption[] = [];
  for (const route of data.routes) {
    const segment = orderedSegment(route.stops, startStop, endStop);
    if (!segment) continue;
    results.push({
      busNumber: route.routeNo,
      boardingStop: startStop,
      alightingStop: endStop,
      ...segment,
    });
  }
  return results.sort(
    (a, b) =>
      a.stopCount - b.stopCount || a.busNumber.localeCompare(b.busNumber),
  );
}

/**
 * All valid one-transfer journeys: start --Bus X--> x --Bus Y--> end.
 * `x` must be a stop on both buses, and both legs must be ordered correctly.
 * Results are ranked by total number of stops.
 */
export async function findIndirectRoutes(
  startStop: string,
  endStop: string,
  options: IndirectSearchOptions = {},
): Promise<IndirectRouteOption[]> {
  const { maxResults = 20 } = options;
  const data = options.data ?? (await loadBusData());
  if (startStop === endStop) return [];

  const routesAtStop = new Map<string, BusRoute[]>();
  for (const route of data.routes) {
    for (const stop of new Set(route.stops)) {
      const list = routesAtStop.get(stop) ?? [];
      list.push(route);
      routesAtStop.set(stop, list);
    }
  }

  const optionsByKey = new Map<string, IndirectRouteOption>();

  // Leg 1: every bus from startStop to a candidate transfer stop x.
  for (const firstBus of data.routes) {
    if (!firstBus.stops.includes(startStop)) continue;
    for (const transferStop of new Set(firstBus.stops)) {
      if (transferStop === startStop || transferStop === endStop) continue;
      const leg1 = orderedSegment(firstBus.stops, startStop, transferStop);
      if (!leg1) continue;

      // Leg 2: a different bus from x to endStop.
      for (const secondBus of routesAtStop.get(transferStop) ?? []) {
        if (secondBus.routeNo === firstBus.routeNo) continue;
        const leg2 = orderedSegment(secondBus.stops, transferStop, endStop);
        if (!leg2) continue;

        const option: IndirectRouteOption = {
          leg1Bus: firstBus.routeNo,
          transferStop,
          leg2Bus: secondBus.routeNo,
          boardingStop: startStop,
          alightingStop: endStop,
          leg1,
          leg2,
          leg1StopCount: leg1.stopCount,
          leg2StopCount: leg2.stopCount,
          totalStopCount: leg1.stopCount + leg2.stopCount,
        };
        const key = `${option.leg1Bus}|${transferStop}|${option.leg2Bus}`;
        const existing = optionsByKey.get(key);
        if (!existing || option.totalStopCount < existing.totalStopCount) {
          optionsByKey.set(key, option);
        }
      }
    }
  }

  return [...optionsByKey.values()]
    .sort(
      (a, b) =>
        a.totalStopCount - b.totalStopCount ||
        a.leg1Bus.localeCompare(b.leg1Bus) ||
        a.leg2Bus.localeCompare(b.leg2Bus),
    )
    .slice(0, Math.max(0, maxResults));
}

/** Group transfer options by the transfer stop `x`. */
export function groupIndirectByTransfer(
  options: IndirectRouteOption[],
): Record<string, IndirectRouteOption[]> {
  const grouped: Record<string, IndirectRouteOption[]> = {};
  for (const option of options) {
    const list = grouped[option.transferStop] ?? [];
    list.push(option);
    grouped[option.transferStop] = list;
  }
  return grouped;
}

/** One bus leg rendered in plain language. */
export interface ReadableBusLeg {
  busNumber: string;
  from: string;
  to: string;
  stopCount: number;
  intermediateStops: string[];
}

/** A whole one-transfer journey rendered in plain language. */
export interface ReadableTransfer {
  leg1Bus: string;
  transferStop: string;
  leg2Bus: string;
  firstLeg: ReadableBusLeg;
  secondLeg: ReadableBusLeg;
  totalStopCount: number;
  /** "1A: State Bank -> Urva Stores | 1: Urva Stores -> Kavoor" */
  label: string;
}

/**
 * Convert raw transfer options into `{ busNumber, from, to }` legs so callers
 * never have to show strings like "13 -> Car Street -> 1" to a user.
 */
export function toReadableTransfers(
  options: IndirectRouteOption[],
): ReadableTransfer[] {
  return options.map((option) => {
    const firstLeg: ReadableBusLeg = {
      busNumber: option.leg1Bus,
      from: option.boardingStop,
      to: option.transferStop,
      stopCount: option.leg1.stopCount,
      intermediateStops: option.leg1.intermediateStops,
    };
    const secondLeg: ReadableBusLeg = {
      busNumber: option.leg2Bus,
      from: option.transferStop,
      to: option.alightingStop,
      stopCount: option.leg2.stopCount,
      intermediateStops: option.leg2.intermediateStops,
    };
    return {
      leg1Bus: option.leg1Bus,
      transferStop: option.transferStop,
      leg2Bus: option.leg2Bus,
      firstLeg,
      secondLeg,
      totalStopCount: option.totalStopCount,
      label: `${firstLeg.busNumber}: ${firstLeg.from} -> ${firstLeg.to} | ${secondLeg.busNumber}: ${secondLeg.from} -> ${secondLeg.to}`,
    };
  });
}

/**
 * Group readable legs by the bus you board first:
 * `{ "13": [{ from: "State Bank", to: "Car Street", thenBus: "1" }, ...] }`.
 * Multiple transfer stops for the same bus are kept as separate entries.
 */
export function groupTransfersByFirstBus(
  options: IndirectRouteOption[],
): Record<
  string,
  Array<{ busNumber: string; from: string; to: string; thenBus: string }>
> {
  const grouped: Record<
    string,
    Array<{ busNumber: string; from: string; to: string; thenBus: string }>
  > = {};
  for (const transfer of toReadableTransfers(options)) {
    const list = grouped[transfer.leg1Bus] ?? [];
    list.push({
      busNumber: transfer.leg1Bus,
      from: transfer.firstLeg.from,
      to: transfer.firstLeg.to,
      thenBus: transfer.leg2Bus,
    });
    grouped[transfer.leg1Bus] = list;
  }
  return grouped;
}

/** One compact leg: a string, or several stops when buses are merged. */
export interface CompactTransferLeg {
  from: string | string[];
  to: string | string[];
}

/** `{ "13": { from, to }, "13A": { from, to }, "1": { from, to } }` */
export type CompactTransfer = Record<string, CompactTransferLeg>;

/** Merge another from/to pair into a compact leg (arrays when values differ). */
function mergeCompactLeg(
  leg: CompactTransferLeg,
  from: string,
  to: string,
): void {
  const merge = (
    existing: string | string[],
    value: string,
  ): string | string[] => {
    if (existing === value) return existing;
    const list = Array.isArray(existing) ? existing : [existing];
    return list.includes(value) ? list : [...list, value];
  };
  leg.from = merge(leg.from, from);
  leg.to = merge(leg.to, to);
}

/** Direct routes as `{ "17": { from, to }, "47": { from, to } }`. */
export type CompactDirectRoutes = Record<string, CompactTransferLeg>;

/** Minimal, display-ready direct routes, keyed by bus number. */
export function toCompactDirectRoutes(
  options: DirectRouteOption[],
): CompactDirectRoutes {
  const compact: CompactDirectRoutes = {};
  for (const option of options) {
    const current = compact[option.busNumber];
    if (!current) {
      compact[option.busNumber] = {
        from: option.boardingStop,
        to: option.alightingStop,
      };
    } else {
      mergeCompactLeg(current, option.boardingStop, option.alightingStop);
    }
  }
  return compact;
}

/**
 * Minimal, display-ready indirect results. Options sharing a transfer stop
 * are merged into one object, so several first buses (13, 13A, 1B, ...) appear
 * together with the bus taken after the transfer. No extra metadata fields.
 */
export function toCompactTransfers(
  options: IndirectRouteOption[],
): CompactTransfer[] {
  const byTransfer = new Map<string, IndirectRouteOption[]>();
  for (const option of options) {
    const key = `${option.transferStop}|${option.alightingStop}`;
    const list = byTransfer.get(key) ?? [];
    list.push(option);
    byTransfer.set(key, list);
  }

  return [...byTransfer.values()].map((group) => {
    const compact: CompactTransfer = {};
    const add = (bus: string, from: string, to: string) => {
      const current = compact[bus];
      if (!current) {
        compact[bus] = { from, to };
      } else {
        mergeCompactLeg(current, from, to);
      }
    };

    // First-leg buses first, then the bus taken after the transfer.
    for (const option of group) {
      add(option.leg1Bus, option.boardingStop, option.transferStop);
    }
    for (const option of group) {
      add(option.leg2Bus, option.transferStop, option.alightingStop);
    }
    return compact;
  });
}

// ---------------------------------------------------------------------------
// High-level entry point
// ---------------------------------------------------------------------------

/**
 * Resolve a target, snap both endpoints to nearby real bus stops, then search
 * direct and (when needed / requested) one-transfer bus journeys.
 */
export async function searchMangaluruBuses(
  params: SearchMangaluruBusesParams,
): Promise<SearchMangaluruBusesResult> {
  const {
    currentLat,
    currentLng,
    targetQueryOrCoords,
    includeIndirect = false,
    maxNearbyStops = 3,
    maxWalkMeters = 1500,
    maxIndirectResults = 20,
  } = params;

  const maxDistanceMeters = maxWalkMeters > 0 ? maxWalkMeters : undefined;

  const data = params.data ?? (await loadBusData());
  const current = await assessCoordinates(currentLat, currentLng, "input");
  if (current.status !== "ok") {
    return {
      status: "out_of_area",
      message: "Current location is outside the Mangaluru bus service area.",
      current,
      target: {
        status: "not_found",
        lat: null,
        lng: null,
        displayName: null,
        isInMangalore: false,
      },
      nearbyStartStops: [],
      nearbyEndStops: [],
      direct: [],
      indirect: [],
      indirectByTransfer: {},
    };
  }

  const target = await resolvePlace(targetQueryOrCoords);
  if (target.status !== "ok" || target.lat == null || target.lng == null) {
    return {
      status: target.status === "out_of_area" ? "out_of_area" : "error",
      message:
        target.message ?? "Target could not be resolved inside Mangaluru.",
      current,
      target,
      nearbyStartStops: [],
      nearbyEndStops: [],
      direct: [],
      indirect: [],
      indirectByTransfer: {},
    };
  }

  const from: LatLng = {
    lat: current.lat as number,
    lng: current.lng as number,
  };
  const to: LatLng = { lat: target.lat, lng: target.lng };
  const nearbyStartStops = await snapToStops(from, {
    limit: maxNearbyStops,
    maxDistanceMeters,
    data,
  });
  const nearbyEndStops = await snapToStops(to, {
    limit: maxNearbyStops,
    maxDistanceMeters,
    data,
  });

  if (nearbyStartStops.length === 0) {
    return {
      status: "no_stops_near_current",
      message: `No bus stop within ${maxDistanceMeters ?? "a reasonable distance"} m of the current location.`,
      current,
      target,
      nearbyStartStops,
      nearbyEndStops,
      direct: [],
      indirect: [],
      indirectByTransfer: {},
    };
  }
  if (nearbyEndStops.length === 0) {
    return {
      status: "no_stops_near_target",
      message: `No bus stop within ${maxDistanceMeters ?? "a reasonable distance"} m of the target location.`,
      current,
      target,
      nearbyStartStops,
      nearbyEndStops,
      direct: [],
      indirect: [],
      indirectByTransfer: {},
    };
  }

  // Try every nearby pair; keep unique direct options ordered by quality.
  const directByKey = new Map<string, DirectRouteOption>();
  let bestStart = nearbyStartStops[0].stop.name;
  let bestEnd = nearbyEndStops[0].stop.name;
  let foundDirect = false;

  for (const startCandidate of nearbyStartStops) {
    for (const endCandidate of nearbyEndStops) {
      if (startCandidate.stop.name === endCandidate.stop.name) continue;
      const options = await findDirectRoutes(
        startCandidate.stop.name,
        endCandidate.stop.name,
        { data },
      );
      for (const option of options) {
        const key = `${option.busNumber}|${option.direction}|${option.boardingStop}|${option.alightingStop}`;
        if (!directByKey.has(key)) {
          directByKey.set(key, option);
          if (!foundDirect) {
            bestStart = option.boardingStop;
            bestEnd = option.alightingStop;
            foundDirect = true;
          }
        }
      }
    }
  }

  const direct = [...directByKey.values()].sort(
    (a, b) =>
      a.stopCount - b.stopCount || a.busNumber.localeCompare(b.busNumber),
  );

  let indirect: IndirectRouteOption[] = [];
  if (includeIndirect || direct.length === 0) {
    indirect = await findIndirectRoutes(bestStart, bestEnd, {
      data,
      maxResults: maxIndirectResults,
    });
  }

  return {
    status: "ok",
    current,
    target,
    nearbyStartStops,
    nearbyEndStops,
    selectedStartStop: bestStart,
    selectedEndStop: bestEnd,
    direct,
    indirect,
    indirectByTransfer: groupIndirectByTransfer(indirect),
  };
}

// ---------------------------------------------------------------------------
// Example (uncomment or run with a TS loader / Node 22+ type stripping)
// ---------------------------------------------------------------------------

// const result = await searchMangaluruBuses({
//   currentLat: 12.8627,
//   currentLng: 74.8365, // State Bank area
//   targetQueryOrCoords: "Kavoor, Mangaluru",
//   includeIndirect: true,
// });
// console.log(JSON.stringify(result, null, 2));
