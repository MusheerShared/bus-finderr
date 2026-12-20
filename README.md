# Mangaluru Bus Route Finder

A small research/prototype project for finding intra-city bus routes in Mangaluru, Karnataka. It combines a route dataset, H3 hexagons for nearby-stop snapping, and free geocoding APIs to turn a destination name or GPS coordinate into direct and one-transfer bus options.

## What is in this repo

| File | Purpose |
| --- | --- |
| `routes.json` | 92 city bus routes, each `{ "routeNo": "1", "stops": [...] }` |
| `stops.json` | 166 canonical stops keyed by name, with `lat`, `lng`, `hexId` (H3 res 8) and `routes` |
| `hex_index.json` | H3 cell ID → stop names, used for fast ring-based stop lookup |
| `build-hex-stops.mjs` | Builds `stops.json` + `hex_index.json` from `routes.json` by geocoding every stop |
| `geo_cache.json` | Checkpoint of geocoder results so interrupted builds resume |
| `stop_overrides.json` | Manually verified coordinates for stops the public geocoders miss or misplace |
| `src/lib/busRouteSearch.ts` | The standalone route-finder module (main API) |
| `src/lib/busRouteSearch.test.ts` | Runnable assertion tests |
| `src/lib/example.ts` | Small runnable search example |
| `eta.ts` | Small ETA/headway helper used alongside search results |
| `build-hex-map.mjs` | Generates the offline hexagon coverage map |
| `hex_map.html` | Generated self-contained map (open it in a browser) |
| `tsconfig.json` | Strict TypeScript config for the root project (excludes `my-app`) |

## Requirements

- Node.js 22+ (tested on Node 26; TypeScript type stripping lets Node run `.ts` files directly)
- `npm install` (only `h3-js` is needed at runtime)
- Optional: `typescript` + `@types/node` for `npx tsc -p .` type-checking
- Internet access for place-name geocoding (Photon / Nominatim). Coordinate-only searches work offline.

## Quick start

```powershell
# Install dependencies
npm install

# Run the tests
node src\lib\busRouteSearch.test.ts

# Run the included example search
node src\lib\example.ts
```

Example call:

```ts
import { searchMangaluruBuses } from "./busRouteSearch.ts";

const result = await searchMangaluruBuses({
  currentLat: 12.8627,
  currentLng: 74.8365,
  targetQueryOrCoords: "Kavoor, Mangaluru",
  includeIndirect: true,
});

console.log(result.direct);   // e.g. bus 1, State Bank -> Kavoor
console.log(result.indirect);  // e.g. 9A -> State Bank -> 1
```

`src/lib/package.json` marks that folder as ESM so the `.ts` files can be executed directly by Node.

## API overview

All functions and types are exported from `src/lib/busRouteSearch.ts`.

| Function | What it does |
| --- | --- |
| `resolvePlace(nameOrCoords)` | Geocodes a place name via Photon → Nominatim (Mangaluru-biased) or validates coordinates; returns `{ status, lat, lng, displayName, isInMangalore }`. Outside points return `out_of_area`. |
| `snapToStops({ lat, lng })` | Finds nearest real bus stops using H3 rings `k = 0..3` + great-circle/haversine distance. |
| `findDirectRoutes(start, end)` | All buses containing both stops, with forward/reverse direction, intermediate stops and stop count. |
| `findIndirectRoutes(start, end)` | Valid 1-transfer journeys `start —Bus X→ x —Bus Y→ end`, ranked by total stops. |
| `groupIndirectByTransfer(options)` | Groups transfer options by transfer stop `x`. |
| `toReadableTransfers(options)` | Turns `13 -> Car Street -> 1` into two `{ busNumber, from, to }` legs. |
| `groupTransfersByFirstBus(options)` | Groups readable legs by the first bus boarded. |
| `toCompactDirectRoutes(options)` | Minimal `{ "1": { from, to }, "17": { from, to } }` for direct buses. |
| `toCompactTransfers(options)` | Minimal `[{ "13A": { from, to }, "1": { from, to } }, ...]`, merged per transfer stop. |
| `searchMangaluruBuses(params)` | High-level entry point: area check → geocode → snap → direct + transfer search. Use `maxWalkMeters` (default 1500, `0` disables) to reject endpoints too far from a stop. |
| `loadBusData()` / `setBusData(data)` | Load JSON data (cached) or inject pre-loaded data for bundlers/tests. |
| `isInMangaluru(lat, lng)` | Bounding-box check (lat 12.70–13.15, lng 74.70–75.10). |

Useful exported types: `LatLng`, `BusRoute`, `BusStopRecord`, `BusData`, `PlaceResolution`, `NearbyStop`, `DirectRouteOption`, `IndirectRouteOption`, `SearchMangaluruBusesParams`, `SearchMangaluruBusesResult`.

## Regenerating the stop data

```powershell
node build-hex-stops.mjs          # re-checks unresolved stops, reuses cached results
node build-hex-stops.mjs --refresh # force re-geocoding of every stop
```

The builder tries, in order:

1. `stop_overrides.json` (verified manual coordinates)
2. `geo_cache.json` (previous successful lookups)
3. Google Geocoding API — only if `GOOGLE_MAPS_API_KEY` is set
4. OpenStreetMap Nominatim
5. Photon
6. Keyless Google Maps web lookup (last resort)

Every request has a timeout, retry/backoff and 1 req/sec throttling, and the cache is written after each stop, so network errors no longer abort the whole build. Results are rejected if they fall outside the Mangaluru bounding box.

If a stop is still wrong or missing, add an entry to `stop_overrides.json`:

```json
{
  "Stop Name": { "lat": 12.914, "lng": 74.868, "source": "web: reason" }
}
```

Then re-run `node build-hex-stops.mjs`.

## Hexagon coverage map

```powershell
node build-hex-map.mjs
```

Open `hex_map.html` in a browser. It uses Leaflet + OpenStreetMap tiles from a CDN, so the page needs internet access, but the hexagon/stop data is embedded in the file (no local server or `fetch` needed). It shows:

- all 3,013 H3 resolution-8 hexagons covering the Mangaluru bounding box;
- every stop's own hexagon **plus one extra hexagon on all six sides** (`gridDisk(cell, 1)` — a hexagon has 6 neighbours: top, bottom, left, right and two diagonals);
- a one-stop cell in blue, a cell covered by 2+ stops in orange, and the selected stop's cell in red;
- an OSM basemap, zoom/pan, searchable stop list, toggles for base grid / coverage / markers / neighbours, and hover tooltips with bus numbers.

The map is generated from `stops.json` only — no coordinates or bus numbers are hardcoded in the HTML.

## Testing

```powershell
node src\lib\busRouteSearch.test.ts
```

The suite checks data loading, area validation, Photon geocoding, stop snapping, direct routes, ranked transfers and the high-level search. Skip network checks with:

```powershell
$env:SKIP_NETWORK=1; node src\lib\busRouteSearch.test.ts
```

Type-check the whole project using the root `tsconfig.json`:

```powershell
npm install --save-dev typescript @types/node
npx tsc -p .
```

## Caveats

- Geocoding is best-effort: a few stop names do not exist in OpenStreetMap, which is why `stop_overrides.json` exists. Verify curious results against a map.
- If no stop is within `maxWalkMeters` (default 1500 m) of either endpoint, the search returns `no_stops_near_current` / `no_stops_near_target` instead of routing from an unrelated far-away stop.
- `routes.json` lists stops in route order; reverse-direction rides are reported with `direction: "reverse"` and may not reflect actual return service.
- Public geocoders have rate limits. The builder throttles to 1 request/second; avoid running multiple builds concurrently.
- This is a prototype, not an official KSRTC/Smart City data source.

## Run locally (app + database)

```powershell
cp .env.example .env
bun install
bun run db:up
bun run db:migrate
bun run db:seed
bun run db:demo-events
bun run dev
```

Public app: `http://localhost:3000` · Admin dashboard: `http://localhost:3000/admin`.
There is no admin login in this demo — do not expose `/admin` publicly without adding auth.

Useful scripts:

- `bun run db:refresh-stats` — rebuild analytics rollups from raw events.
- `bun run db:demo-events` — insert 3,000 flagged demo searches (idempotent) and refresh rollups.
- `bun run db:demo-events:clear` — remove demo rows (re-run `db:refresh-stats` after).
- `bun run test`, `bun run lint`, `bun run build` — checks.

See `docs/api.md` for every public/admin endpoint.

Maintained by MusheerShared (musheershared@gmail.com).
