import "server-only";

/**
 * Server-only ORS client. Every public function takes and returns [lat, lng].
 * Conversion to ORS's [lng, lat] happens only in coords.ts.
 */

import { checkBudget, type OrsEndpoint, recordRequest } from "./budget";
import { CACHE_TTL, cached, createLruCache, type OrsCache } from "./cache";
import { fromLngLat, type LatLng, pathKey, pointKey, toLngLat } from "./coords";
import { getOrsEnv, requireOrsKey } from "./env";
import { OrsError, type OrsErrorCode, toOrsError } from "./errors";
import {
  type DirectionsGeoJson,
  DirectionsGeoJsonSchema,
  type IsochroneResponse,
  IsochroneSchema,
  type MatrixResponse,
  MatrixSchema,
  type PeliasResponse,
  PeliasSchema,
} from "./schemas";

export interface RouteStep {
  text: string;
  meters: number;
  seconds: number;
}

export interface RouteResult {
  path: LatLng[];
  meters: number;
  seconds: number;
  steps: RouteStep[];
}

export interface Place {
  label: string;
  sub: string;
  coords: LatLng;
}

export interface WalkMatrixResult {
  distances: (number | null)[][];
  durations: (number | null)[][];
}

export interface IsochroneResult {
  ranges: number[];
  /** One entry per feature; each entry holds its rings in [lat, lng]. */
  polygons: LatLng[][][];
}

const caches: Record<string, OrsCache> = {
  walk: createLruCache(300),
  drive: createLruCache(300),
  matrix: createLruCache(300),
  isochrone: createLruCache(100),
  geocode: createLruCache(500),
};

/** Test-only helper to clear in-memory caches between cases. */
export function resetOrsCachesForTests(): void {
  for (const cache of Object.values(caches)) cache.clear();
}

const BOX = { minLon: 74.7, minLat: 12.75, maxLon: 75.05, maxLat: 13.1 };
const TIMEOUT_MS = 8_000;
const WAYPOINT_RADIUS_M = 1000;

function jitter(baseMs: number): number {
  return baseMs + Math.floor(Math.random() * (baseMs / 2));
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function errorMessage(
  status: number,
  body: unknown,
): { code: OrsErrorCode; message: string } {
  const text = JSON.stringify(body ?? "");
  if (status === 429) {
    return /quota|daily/i.test(text)
      ? { code: "quota_exceeded", message: "ORS daily quota exceeded" }
      : { code: "rate_limited", message: "ORS rate limit reached" };
  }
  if (status === 2010 || /2010|could not find routable point/i.test(text)) {
    return { code: "no_route", message: "No routable point near a waypoint" };
  }
  if (status >= 500) return { code: "upstream", message: "ORS upstream error" };
  return { code: "invalid_request", message: "ORS rejected the request" };
}

interface RequestOptions<T> {
  endpoint: OrsEndpoint;
  path: string;
  method?: "GET" | "POST";
  body?: unknown;
  schema: {
    safeParse(data: unknown): { success: true; data: T } | { success: false };
  };
  cache: OrsCache;
  cacheKey: string;
  ttlMs: number;
}

async function request<T>(options: RequestOptions<T>): Promise<T> {
  checkBudget(options.endpoint);
  const result = await cached(
    options.cache,
    options.cacheKey,
    options.ttlMs,
    async () => {
      const apiKey = requireOrsKey();
      const { baseUrl } = getOrsEnv();
      const isGeocode = options.path.startsWith("/geocode/");
      const url = isGeocode
        ? `${baseUrl}${options.path}${options.path.includes("?") ? "&" : "?"}api_key=${encodeURIComponent(apiKey)}`
        : `${baseUrl}${options.path}`;

      for (let attempt = 0; attempt < 2; attempt++) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
        const started = Date.now();
        try {
          const response = await fetch(url, {
            method: options.method ?? "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: apiKey, // HeiGIT keys are sent raw — no "Bearer".
            },
            body:
              options.body === undefined
                ? undefined
                : JSON.stringify(options.body),
            signal: controller.signal,
          });

          if (!response.ok) {
            let body: unknown = null;
            try {
              body = await response.json();
            } catch {
              // Keep the generic message.
            }
            const { code, message } = errorMessage(response.status, body);
            if (
              (code === "rate_limited" || code === "upstream") &&
              attempt === 0
            ) {
              await sleep(jitter(150));
              continue;
            }
            throw new OrsError(code, message, {
              status: response.status,
              endpoint: options.endpoint,
            });
          }

          const json = await response.json();
          const parsed = options.schema.safeParse(json);
          if (!parsed.success) {
            throw new OrsError("upstream", "Unexpected ORS response shape", {
              endpoint: options.endpoint,
            });
          }
          recordRequest(options.endpoint);
          if (process.env.NODE_ENV !== "test") {
            console.info("ors_request", {
              endpoint: options.endpoint,
              status: response.status,
              latencyMs: Date.now() - started,
              retry: attempt,
            });
          }
          return parsed.data;
        } catch (error) {
          if (error instanceof OrsError) throw error;
          const typed = toOrsError(error, options.endpoint);
          if (
            (typed.code === "timeout" || typed.code === "upstream") &&
            attempt === 0
          ) {
            await sleep(jitter(150));
            continue;
          }
          throw typed;
        } finally {
          clearTimeout(timer);
        }
      }
      throw new OrsError("upstream", "ORS request failed after retry", {
        endpoint: options.endpoint,
      });
    },
  );
  return result.value;
}

function normaliseRoute(geojson: DirectionsGeoJson): RouteResult {
  const feature = geojson.features[0];
  const steps: RouteStep[] = feature.properties.segments.flatMap((segment) =>
    segment.steps.map((step) => ({
      text: step.instruction,
      meters: Math.round(step.distance),
      seconds: Math.round(step.duration),
    })),
  );
  return {
    path: feature.geometry.coordinates.map(fromLngLat),
    meters: Math.round(feature.properties.summary.distance),
    seconds: Math.round(feature.properties.summary.duration),
    steps,
  };
}

async function directions(
  profile: "foot-walking" | "driving-car",
  points: LatLng[],
  cacheKey: string,
  radii: number | number[] = WAYPOINT_RADIUS_M,
): Promise<RouteResult> {
  const body = {
    coordinates: points.map(toLngLat),
    instructions: true,
    radiuses: Array.isArray(radii) ? radii : points.map(() => radii),
  };
  const json = await request<DirectionsGeoJson>({
    endpoint: "directions",
    path: `/v2/directions/${profile}/geojson`,
    method: "POST",
    body,
    schema: DirectionsGeoJsonSchema,
    cache: profile === "foot-walking" ? caches.walk : caches.drive,
    cacheKey: `${profile}:${cacheKey}`,
    ttlMs: CACHE_TTL.route,
  });
  return normaliseRoute(json);
}

/** Split long waypoint lists into ORS-sized chunks that overlap by one point. */
export function chunkWaypoints(points: LatLng[], max = 50): LatLng[][] {
  if (points.length === 0) return [];
  if (points.length <= max) return [points];
  const chunks: LatLng[][] = [];
  const step = max - 1; // overlap one point so geometries join
  for (let i = 0; i < points.length; i += step) {
    chunks.push(points.slice(i, Math.min(i + max, points.length)));
    if (i + max >= points.length) break;
  }
  return chunks;
}

function joinRoutes(parts: RouteResult[]): RouteResult {
  const path: LatLng[] = [];
  const steps: RouteStep[] = [];
  let meters = 0;
  let seconds = 0;
  for (const part of parts) {
    const start =
      path.length > 0 &&
      pathKey([path[path.length - 1]]) === pathKey([part.path[0]])
        ? 1
        : 0;
    path.push(...part.path.slice(start));
    steps.push(...part.steps);
    meters += part.meters;
    seconds += part.seconds;
  }
  return { path, meters, seconds, steps };
}

async function directionsWithFallback(
  profile: "foot-walking" | "driving-car",
  points: LatLng[],
  key: string,
) {
  try {
    return await directions(profile, points, key);
  } catch (error) {
    if (!(error instanceof OrsError) || error.code !== "no_route") throw error;
    // Off-road stops: retry with unlimited search radius.
    try {
      return await directions(profile, points, `${key}:unlimited`, -1);
    } catch (second) {
      if (
        !(second instanceof OrsError) ||
        second.code !== "no_route" ||
        points.length <= 2
      )
        throw second;
      // Last resort: keep only endpoints so one bad waypoint cannot block the leg.
      return directions(
        profile,
        [points[0], points[points.length - 1]],
        `${key}:endpoints`,
        -1,
      );
    }
  }
}

/** Real walking route between two points. */
export async function walkRoute(
  from: LatLng,
  to: LatLng,
): Promise<RouteResult> {
  return directionsWithFallback(
    "foot-walking",
    [from, to],
    `walk:${pointKey(from)}>${pointKey(to)}`,
  );
}

/** Real driving route through bus stops; waypoints are chunked and stitched. */
export async function driveRoute(points: LatLng[]): Promise<RouteResult> {
  if (points.length < 2)
    return { path: points, meters: 0, seconds: 0, steps: [] };
  const chunks = chunkWaypoints(points);
  const parts: RouteResult[] = [];
  for (let i = 0; i < chunks.length; i++) {
    parts.push(
      await directionsWithFallback(
        "driving-car",
        chunks[i],
        `drive:${i}:${pathKey(chunks[i])}`,
      ),
    );
  }
  return joinRoutes(parts);
}

/** One-to-many walking times/distances in seconds and metres. */
export async function walkMatrix(
  sources: LatLng[],
  destinations: LatLng[],
): Promise<WalkMatrixResult> {
  const locations = [...sources, ...destinations].map(toLngLat);
  const json = await request<MatrixResponse>({
    endpoint: "matrix",
    path: "/v2/matrix/foot-walking",
    method: "POST",
    body: {
      locations,
      sources: sources.map((_, i) => i),
      destinations: destinations.map((_, i) => sources.length + i),
      metrics: ["distance", "duration"],
    },
    schema: MatrixSchema,
    cache: caches.matrix,
    cacheKey: `matrix:${pathKey(sources)}>${pathKey(destinations)}`,
    ttlMs: CACHE_TTL.matrix,
  });
  return { distances: json.distances, durations: json.durations };
}

/** Walking-range polygons around a point. */
export async function isochrone(
  point: LatLng,
  ranges: number[] = [300, 600],
): Promise<IsochroneResult> {
  const json = await request<IsochroneResponse>({
    endpoint: "isochrones",
    path: "/v2/isochrones/foot-walking",
    method: "POST",
    body: { locations: [toLngLat(point)], range: ranges, range_type: "time" },
    schema: IsochroneSchema,
    cache: caches.isochrone,
    cacheKey: `iso:${pointKey(point)}:${ranges.join(",")}`,
    ttlMs: CACHE_TTL.isochrone,
  });
  const polygons: LatLng[][][] = [];
  for (const feature of json.features) {
    const rings =
      feature.geometry.type === "Polygon"
        ? feature.geometry.coordinates
        : feature.geometry.coordinates.flat();
    polygons.push(rings.map((ring) => ring.map(fromLngLat)));
  }
  return { ranges: json.features.map((f) => f.properties.range), polygons };
}

function peliasParams(extra: Record<string, string>): string {
  const params = new URLSearchParams({
    "boundary.country": "IN",
    "boundary.rect.min_lon": String(BOX.minLon),
    "boundary.rect.min_lat": String(BOX.minLat),
    "boundary.rect.max_lon": String(BOX.maxLon),
    "boundary.rect.max_lat": String(BOX.maxLat),
    size: "6",
    ...extra,
  });
  return `?${params.toString()}`;
}

function mapPlaces(json: PeliasResponse): Place[] {
  return json.features.map((feature) => {
    const p = feature.properties;
    const full =
      p.label ?? [p.name, p.street, p.city].filter(Boolean).join(", ");
    return {
      label: p.name ?? p.street ?? full.split(",")[0],
      sub: full,
      coords: fromLngLat(feature.geometry.coordinates),
    };
  });
}

async function pelias(path: string, cacheKey: string): Promise<Place[]> {
  const json = await request<PeliasResponse>({
    endpoint: "geocode",
    path,
    method: "GET",
    schema: PeliasSchema,
    cache: caches.geocode,
    cacheKey: `geocode:${cacheKey}`,
    ttlMs: CACHE_TTL.geocode,
  });
  return mapPlaces(json);
}

export function geocodeSearch(text: string): Promise<Place[]> {
  return pelias(
    `/geocode/search${peliasParams({ text })}`,
    `search:${text.toLowerCase()}`,
  );
}

export function geocodeAutocomplete(text: string): Promise<Place[]> {
  return pelias(
    `/geocode/autocomplete${peliasParams({ text })}`,
    `auto:${text.toLowerCase()}`,
  );
}

export function reverseGeocode(point: LatLng): Promise<Place[]> {
  const [lng, lat] = toLngLat(point);
  return pelias(
    `/geocode/reverse${peliasParams({ "point.lon": String(lng), "point.lat": String(lat) })}`,
    `reverse:${pointKey(point)}`,
  );
}

export { budgetStatus } from "./budget";
