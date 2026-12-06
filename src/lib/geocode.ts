/**
 * Turn free text like "town hall mangalore" into coordinates.
 *
 * - Default: OpenStreetMap Nominatim (free, no key). Public usage policy: low volume,
 *   no hammering, so callers must debounce. For production use your own instance or a paid host.
 * - If NEXT_PUBLIC_GOOGLE_MAPS_KEY is set: Google Geocoding API (better for shops/landmarks).
 *   Enable "Geocoding API" for the key in Google Cloud Console.
 */

import type { LatLng } from "./itinerary";

export interface Place {
  label: string;
  sub: string;
  coords: LatLng;
}

// Rough box around Mangaluru city + suburbs; results are biased/limited to it.
const BOX = { south: 12.75, west: 74.7, north: 13.1, east: 75.05 };
const GOOGLE_KEY = process.env.NEXT_PUBLIC_GOOGLE_MAPS_KEY;

/** Fix common spellings and make sure the city is in the query. */
function normalise(q: string): string {
  const fixed = q
    .trim()
    .replace(/\bmangl?(?:o|a)re\b/gi, "Mangaluru")
    .replace(/\bmangaluru\b/gi, "Mangaluru");
  return /mangaluru/i.test(fixed) ? fixed : `${fixed}, Mangaluru`;
}

async function viaGoogle(q: string, signal?: AbortSignal): Promise<Place[]> {
  const url =
    "https://maps.googleapis.com/maps/api/geocode/json" +
    `?address=${encodeURIComponent(q)}` +
    `&bounds=${BOX.south},${BOX.west}|${BOX.north},${BOX.east}` +
    `&components=country:IN&key=${GOOGLE_KEY}`;
  const json = await (await fetch(url, { signal })).json();
  if (json.status !== "OK") return [];
  return (json.results as any[]).slice(0, 6).map((r) => ({
    label: String(r.formatted_address).split(",")[0],
    sub: r.formatted_address,
    coords: [r.geometry.location.lat, r.geometry.location.lng] as LatLng,
  }));
}

async function viaNominatim(q: string, signal?: AbortSignal): Promise<Place[]> {
  const url =
    "https://nominatim.openstreetmap.org/search?format=jsonv2&limit=6&countrycodes=in" +
    `&viewbox=${BOX.west},${BOX.north},${BOX.east},${BOX.south}&bounded=1` +
    `&q=${encodeURIComponent(q)}`;
  const rows = (await (
    await fetch(url, { signal, headers: { Accept: "application/json" } })
  ).json()) as any[];
  return rows.map((r) => ({
    label: r.name || String(r.display_name).split(",")[0],
    sub: r.display_name as string,
    coords: [Number(r.lat), Number(r.lon)] as LatLng,
  }));
}

export async function searchPlaces(
  query: string,
  signal?: AbortSignal,
): Promise<Place[]> {
  const q = normalise(query);
  if (query.trim().length < 3) return [];
  try {
    return GOOGLE_KEY
      ? await viaGoogle(q, signal)
      : await viaNominatim(q, signal);
  } catch (err) {
    if ((err as Error).name === "AbortError") throw err;
    return [];
  }
}
